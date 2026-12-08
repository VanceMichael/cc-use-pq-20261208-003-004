import {byId,compare,digest,fields,id,integer,list,option,requireThat,unique} from '../common.js';
import type {Actor,Kind,State} from '../model.js';
import {artifactKinds,purposes} from '../model.js';
import {source} from '../release/publication.js';

function readTarget(raw:unknown){
  const r=fields(raw,['dataset','kinds','editions']);
  return {dataset:id(r.dataset),kinds:unique(list(r.kinds,1,4,m=>option(m,artifactKinds)),m=>m).sort(compare),
    editions:integer(r.editions,1,20)};
}
function alternatives(state:State,dataset:string,kind:Kind,ranges:Set<string>){
  return state.releases.filter(row=>row.dataset===dataset&&!ranges.has(row.id)&&row.status==='current')
    .flatMap(row=>{
      const ids=source(state,row).artifacts.filter(a=>a.kind===kind).map(v=>v.id);
      return ids.length?[{release:row.id,artifacts:ids}]:[];
    });
}
export function coverageOf(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['export','purpose','targets']);
  const record=byId(state.listExports,id(q.export),'引用材料');
  requireThat(record.creator===actor.id||actor.role==='curator','coverage-role','仅所有者和管理员可查询',403);
  requireThat(record.purpose===option(q.purpose,purposes),'coverage-purpose','使用目的与原目录不一致');
  const targets=unique(list(q.targets,1,80,readTarget),v=>v.dataset);
  const rows=targets.map(target=>{
    const dataset=byId(state.datasets,target.dataset,'资料集');
    const cited=record.citations.filter(row=>row.dataset===dataset.id);
    const versions=new Set(cited.map(v=>v.release));
    const wanted=target.kinds.map(kind=>{
      const rows=cited.flatMap(item=>{
        const release=byId(state.releases,item.release,'发布版本');
        const d=source(state,release);
        const files=d.artifacts.filter(v=>v.kind===kind&&item.artifacts.includes(v.id)).map(v=>v.id);
        return files.length?[{release:item.release,files,status:release.status}]:[];
      });
      const active=rows.filter(v=>v.status!=='withdrawn');
      return {kind,target:target.editions,active:active.length,met:active.length>=target.editions,
        citations:rows,suggestions:alternatives(state,dataset.id,kind,versions)};
    });
    return {dataset:dataset.id,title:dataset.title,wanted,met:wanted.every(v=>v.met)};
  });
  const report={id:record.id,purpose:record.purpose,source:record.seal,rows,met:rows.every(v=>v.met)};
  return {...report,check:digest(report)};
}
