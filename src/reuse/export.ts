import {byId,compare,digest,fields,id,integer,requireThat,sha} from '../common.js';
import type {Actor,ExportedList,State} from '../model.js';
import {editingIdentity,readiness} from './reading-list.js';

type Context={state:State;actor:Actor;at:string};
export function freeze(ctx:Context,raw:unknown){
  const q=fields(raw,['id','list','expected']);
  const row=byId(ctx.state.lists,id(q.list),'引用清单');
  requireThat(row.creator===ctx.actor.id,'list-owner','无法导出他人的引用清单',403);
  const key=id(q.id);
  requireThat(!ctx.state.listExports.some(v=>v.id===key),'list-export-exists','引用材料编号已使用',409);
  requireThat(sha(q.expected)===editingIdentity(row),'list-changed','清单已经变化，请核对当前内容',409);
  const check=readiness(ctx.state,ctx.actor,row,ctx.at);
  const failed=check.flatMap(v=>v.state==='withdrawn'?[v.release]:v.artifacts.filter(x=>!x.usable).map(x=>v.release+'/'+x.id));
  requireThat(!failed.length,'reuse-scope','部分引用材料不可使用：'+failed.slice(0,8).join('、'),409);
  const outcome={
    id:key,list:row.id,creator:row.creator,title:row.title,at:ctx.at,purpose:row.purpose,citations:structuredClone(row.citations)
  };
  const record={...outcome,seal:digest(outcome)};
  ctx.state.listExports.push(record);
  return {id:key,seal:record.seal,citations:record.citations};
}
function readExport(state:State,actor:Actor,key:string){
  const data=byId(state.listExports,key,'已导出的引用目录');
  requireThat(data.creator===actor.id||actor.role==='curator','list-export-owner','此记录仅对所有者和管理员开放',403);
  const {seal,...body}=data;
  requireThat(seal===digest(body),'list-export-integrity','引用目录校验未通过',500);
  return data;
}
export function archived(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['id']);
  const data=readExport(state,actor,id(q.id));
  const releases=new Map(state.releases.map(v=>[v.id,v]));
  const later=data.citations.map(ref=>{
    const current=releases.get(ref.release)!;
    return {release:ref.release,status:current.status,sealMatches:current.seal===ref.seal,withdrawn:current.withdrawn};
  });
  return {data,later};
}
function atom(doc:ExportedList){
  return new Map(doc.citations.map(v=>[v.release,v]));
}
export function listChanges(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['before','after'],['limit']);
  const before=readExport(state,actor,id(q.before));
  const after=readExport(state,actor,id(q.after));
  requireThat(before.list===after.list&&before.id!==after.id,'export-pair','请选择同一清单下的两个版本');
  const max=integer(q.limit??80,1,200);
  const left=atom(before);
  const right=atom(after);
  const amendment=[...new Set([...left.keys(),...right.keys()])].sort(compare).flatMap(key=>{
    const a=left.get(key)??null;
    const b=right.get(key)??null;
    if (a&&b&&digest(a)===digest(b)) return [];
    return [{id:key,change:!a?'added':!b?'removed':'edited',before:a,after:b}];
  });
  return {list:before.list,before:before.id,after:after.id,total:amendment.length,amendment:amendment.slice(0,max)};
}
