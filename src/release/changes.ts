import {byId,compare,digest,fields,id,requireThat} from '../common.js';
import type {Release,State} from '../model.js';
import {manifest} from '../deposit/material.js';
import {accessLabel,source} from './publication.js';

type File=ReturnType<typeof manifest>[number];
function edits(before:File[],after:File[]){
  const a=new Map(before.map(row=>[row.id,row]));
  const b=new Map(after.map(row=>[row.id,row]));
  return [...new Set([...a.keys(),...b.keys()])].sort(compare).flatMap(id=>{
    const old=a.get(id)??null;
    const next=b.get(id)??null;
    if (old&&next&&digest(old)===digest(next)) return [];
    const reason=!old?'added':!next?'removed':old.sha256!==next.sha256?'content':'metadata';
    return [{id,reason,old,next}];
  });
}
function identity(row:Release){
  return {id:row.id,published:row.published,status:row.status,seal:row.seal};
}
export function versionChange(state:State,raw:unknown,at:string){
  const q=fields(raw,['before','after']);
  const before=byId(state.releases,id(q.before),'旧版本');
  const after=byId(state.releases,id(q.after),'新版');
  requireThat(before.dataset===after.dataset&&before.id!==after.id,'version-pair','请选择同一资料集的两个版本');
  const a=source(state,before);
  const b=source(state,after);
  const versions=state.releases.filter(v=>v.dataset===before.dataset);
  const x=versions.findIndex(v=>v.id===before.id);
  const y=versions.findIndex(v=>v.id===after.id);
  requireThat(x<y,'version-order','旧版本必须早于新版');
  const left=before.status==='withdrawn'?[]:manifest(a);
  const right=after.status==='withdrawn'?[]:manifest(b);
  const changes=before.status==='withdrawn'||after.status==='withdrawn'?[]:edits(left,right);
  return {dataset:before.dataset,before:identity(before),after:identity(after),
    access:{before:accessLabel(a,at),after:accessLabel(b,at)},
    policyChanged:digest(a.policy)!==digest(b.policy),
    redacted:before.status==='withdrawn'||after.status==='withdrawn',changes};
}
