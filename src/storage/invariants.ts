import {digest,requireThat} from '../common.js';
import type {State} from '../model.js';
import {depositSeal} from '../deposit/material.js';

function uniqueKeys<T>(items:T[],key:(row:T)=>string){
  const found=new Map<string,T>();
  for (const row of items){
    const name=key(row);
    requireThat(!found.has(name),'state-duplicate','持久化记录存在重复主键',500);
    found.set(name,row);
  }
  return found;
}
function link<T>(rows:Map<string,T>,key:string){
  const row=rows.get(key);
  requireThat(row,'state-reference','持久化记录有缺失引用',500);
  return row;
}
export function checkState(state:State){
  const actors=uniqueKeys(state.actors,v=>v.id);
  const datasets=uniqueKeys(state.datasets,v=>v.id);
  const deposits=uniqueKeys(state.deposits,v=>v.id);
  const releases=uniqueKeys(state.releases,v=>v.id);
  const apps=uniqueKeys(state.applications,v=>v.id);
  const lists=uniqueKeys(state.lists,v=>v.id);
  uniqueKeys(state.reads,v=>v.id);
  uniqueKeys(state.reviews,v=>[v.deposit,v.seal,v.role].join('/'));
  uniqueKeys(state.listExports,v=>v.id);
  uniqueKeys(state.issues,v=>v.id);
  uniqueKeys(state.relations,v=>v.id);
  uniqueKeys(state.replays,v=>[v.actor,v.key].join('/'));
  for (const row of datasets.values()){
    const owner=link(actors,row.owner);
    requireThat(owner.role==='researcher'&&owner.team===row.team,'state-owner','资料所有者身份不一致',500);
  }
  const drafts=new Set<string>();
  for (const row of deposits.values()){
    const dataset=link(datasets,row.dataset);
    requireThat(dataset.owner===row.owner,'state-owner','入库提交人和资料所有者不一致',500);
    if (row.previous!==null){
      const release=link(releases,row.previous);
      requireThat(release.dataset===row.dataset,'state-predecessor','最近版本来自不同资料集',500);
    }
    if (row.status!=='released'){
      requireThat(!drafts.has(row.dataset),'state-open-drafts','一个资料集存在多份待办稿件',500);
      drafts.add(row.dataset);
    }
    if (row.status==='draft'){
      requireThat(row.seal===null,'state-draft','草稿不应持有提交回执',500);
    } else {
      requireThat(row.seal===depositSeal(row),'state-seal','已有回执与版本材料不同',500);
    }
  }
  const current=new Set<string>();
  const published=new Set<string>();
  for (const row of releases.values()){
    const deposit=link(deposits,row.deposit);
    requireThat(!published.has(row.deposit)&&deposit.status==='released'&&row.dataset===deposit.dataset&&
      row.seal===deposit.seal,'state-release','公开记录与封存稿件不一致',500);
    published.add(row.deposit);
    if (row.status==='current'){
      requireThat(!current.has(row.dataset),'state-live-releases','一个资料集存在多个当前版本',500);
      current.add(row.dataset);
    }
    requireThat((row.withdrawn!==null)===(row.status==='withdrawn'),'state-withdrawal','撤下时间与公开状态不符',500);
  }
  for (const row of state.reviews){
    const deposit=link(deposits,row.deposit);
    const actor=link(actors,row.auditor);
    requireThat(actor.role===row.role&&actor.id!==deposit.owner,'state-review','审阅决定角色不一致',500);
  }
  for (const row of apps.values()){
    const release=link(releases,row.release);
    const d=link(deposits,release.deposit);
    requireThat(d.policy.access==='approval'&&row.artifacts.every(key=>d.artifacts.some(v=>v.id===key)),
      'state-approval-scope','授权记录与材料范围不一致',500);
    link(actors,row.reader);
    if (row.reviewer!==null) link(actors,row.reviewer);
  }
  for (const x of state.reads){
    const release=link(releases,x.release);
    const d=link(deposits,release.deposit);
    requireThat(d.artifacts.some(v=>v.id===x.artifact&&v.sha256===x.sha256),
      'state-receipt','下载凭据与封存材料不同',500);
    if (x.permission) link(apps,x.permission);
    link(actors,x.reader);
  }
  for (const row of [...state.lists,...state.listExports]){
    link(actors,row.creator);
    for (const v of row.citations){
      const cited=link(releases,v.release);
      requireThat(cited.dataset===v.dataset&&cited.seal===v.seal,'state-citation','引用对应到另一发布版本',500);
    }
  }
  for (const row of state.listExports){
    link(lists,row.list);
    const {seal,...body}=row;
    requireThat(seal===digest(body),'state-export','引用目录摘要错误',500);
  }
  for (const row of state.issues){
    link(releases,row.release);
    link(actors,row.reporter);
    if (row.steward) link(actors,row.steward);
  }
  for (const edge of state.relations){
    link(releases,edge.from);
    link(releases,edge.to);
    link(actors,edge.author);
  }
}
