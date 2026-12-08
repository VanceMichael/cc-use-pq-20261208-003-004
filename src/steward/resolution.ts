import {byId,compare,digest,fields,id,integer,requireThat} from '../common.js';
import type {Actor,State} from '../model.js';
import {source} from '../release/publication.js';

export function followCorrections(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['release'],['limit']);
  const first=byId(state.releases,id(q.release),'发布版本');
  const dataset=byId(state.datasets,first.dataset,'资料集');
  requireThat(actor.role==='curator'||actor.id===dataset.owner,'correction-role','历史纠错仅对所有者和经理人员开放',403);
  const max=integer(q.limit??50,1,150);
  const all=state.releases.filter(row=>row.dataset===dataset.id);
  const at=all.findIndex(row=>row.id===first.id);
  const successor=all.slice(at+1);
  const registry=new Map<string,Array<{release:string;sha256:string}>>();
  for (const row of successor){
    for (const item of source(state,row).artifacts){
      const list=registry.get(item.id)??[];
      list.push({release:row.id,sha256:item.sha256});
      registry.set(item.id,list);
    }
  }
  const baseline=source(state,first);
  const changes=baseline.artifacts.map(v=>{
    const found=registry.get(v.id)??[];
    const old=state.issues.filter(issue=>issue.release===first.id&&issue.artifact===v.id);
    return {file:v.id,found:found.slice(0,max),total:found.length,
      changed:found.some(row=>row.sha256!==v.sha256),issues:old.map(x=>({id:x.id,status:x.status}))};
  });
  const result={release:first.id,current:all.find(v=>v.status==='current')?.id??null,
    versions:successor.slice(0,max).map(v=>({id:v.id,status:v.status})),changes};
  return {...result,digest:digest(result)};
}

export function unanswered(state:State,actor:Actor,raw:unknown){
  const request=fields(raw,['release'],['size']);
  const first=byId(state.releases,id(request.release),'发布版本');
  requireThat(actor.role==='curator'||actor.role==='reviewer','request-role','仅管理员或审核员可以查阅到期任务',403);
  const max=integer(request.size??60,1,180);
  const all=state.applications.filter(v=>v.release===first.id&&v.status==='pending').sort((a,b)=>compare(a.requested,b.requested));
  const read=state.issues.filter(v=>v.release===first.id&&v.status!=='resolved').sort((a,b)=>compare(a.created,b.created));
  return {release:first.id,acceptingRequests:first.status==='current',unanswered:all.length,
    outstanding:read.length,requests:all.slice(0,max).map(v=>({id:v.id,purpose:v.purpose,at:v.requested})),
    issues:read.slice(0,max).map(v=>({id:v.id,category:v.category,at:v.created}))};
}
