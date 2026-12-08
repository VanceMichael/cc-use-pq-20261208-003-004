import {byId,compare,digest,fields,id,integer,list,option,requireThat,sha,time,unique} from '../common.js';
import {purposes,type Actor,type Release,type State} from '../model.js';
import {effectiveGrant} from './applications.js';
import {accessLabel,source} from '../release/publication.js';

function consider(state:State,actor:Actor,release:Release,key:string,at:string,purpose:typeof purposes[number]){
  if (release.status==='withdrawn') return {file:key,state:'withdrawn',allowed:false,grant:null};
  const d=source(state,release);
  const access=accessLabel(d,at);
  if (access==='open') return {file:key,state:'open',allowed:true,grant:null};
  if (access==='embargo') return {file:key,state:'embargo',allowed:false,grant:null};
  const grant=effectiveGrant(state,release,actor,key,at,purpose);
  if (grant) return {file:key,state:'granted',allowed:true,grant:grant.id};
  const canApply=release.status==='current'&&d.policy.purposes.includes(purpose)&&
    ['reader','researcher'].includes(actor.role);
  return {file:key,state:canApply?'needs-application':'ineligible',allowed:false,grant:null};
}

export function accessPlan(state:State,actor:Actor,raw:unknown,at:string){
  const q=fields(raw,['purpose','references'],['until']);
  const purpose=option(q.purpose,purposes);
  const until=q.until===undefined?null:time(q.until);
  requireThat(until===null||until>=at,'plan-time','检查日期不能早于当前');
  const requests=unique(list(q.references,1,150,item=>{
    const v=fields(item,['release','artifacts']);
    return {release:id(v.release),artifacts:unique(list(v.artifacts,1,25,id),v=>v).sort(compare)};
  }),v=>v.release);
  const items=requests.map(row=>{
    const release=byId(state.releases,row.release,'发布版本');
    const d=source(state,release);
    requireThat(row.artifacts.every(key=>d.artifacts.some(v=>v.id===key)),'plan-files','申请规划含未知材料');
    const files=row.artifacts.map(key=>{
      const now=consider(state,actor,release,key,at,purpose);
      const future=until?consider(state,actor,release,key,until,purpose):null;
      return {...now,projection:future?.state??null,projectionGrant:future?.grant??null};
    });
    return {release:row.release,seal:release.seal,status:release.status,files};
  });
  const result={actor:actor.id,purpose,at,until,items,
    available:items.every(row=>row.files.every(file=>file.allowed))};
  return {...result,stamp:digest(result)};
}
export function approvalTimeline(state:State,actor:Actor,raw:unknown,at:string){
  const q=fields(raw,['release'],['size','cursor']);
  requireThat(actor.role==='curator'||actor.role==='reviewer','request-role','授权期限只对维护人员可见',403);
  const release=byId(state.releases,id(q.release),'发布版本');
  const size=integer(q.size??75,1,250);
  const rows=state.applications.filter(v=>v.release===release.id&&v.expiry!==null)
    .sort((a,b)=>compare(a.expiry!,b.expiry!)||compare(a.id,b.id)).map(v=>({
      id:v.id,expiry:v.expiry,status:v.status,
      usable:v.status==='approved'&&release.status!=='withdrawn'&&v.expiry!>at,
      purpose:v.purpose,fileCount:v.artifacts.length
    }));
  const stamp=digest({release:release.id,rows});
  let offset=0;
  if (q.cursor!==undefined){
    const value=fields(q.cursor,['stamp','after']);
    requireThat(sha(value.stamp)===stamp,'approval-changed','审批状态已变化',409);
    offset=rows.findIndex(v=>v.id===value.after)+1;
    requireThat(offset>0,'approval-cursor','审批位置不存在');
  }
  const items=rows.slice(offset,offset+size);
  return {release:release.id,total:rows.length,items,
    next:offset+items.length<rows.length?{stamp,after:items.at(-1)!.id}:null};
}
