import {byId,compare,fields,id,integer,option,requireThat} from '../common.js';
import type {Actor,State} from '../model.js';
import {accessLabel,source} from '../release/publication.js';
import {currentReviews} from '../deposit/review.js';

function daysAgo(at:string,when:string){
  return Math.max(0,Math.floor((Date.parse(at)-Date.parse(when))/86400000));
}
export function workload(state:State,actor:Actor,raw:unknown,at:string){
  const query=fields(raw,[],['kind','older','limit','team']);
  requireThat(['curator','reviewer'].includes(actor.role),'operation-role','仅维护或审核人员可以查看办理队列',403);
  const kind=option(query.kind??'all',['all','deposit','access','embargo']);
  const older=integer(query.older??0,0,366);
  const limit=integer(query.limit??50,1,300);
  const scope=query.team===undefined?null:id(query.team);
  const teams=new Map(state.datasets.map(v=>[v.id,v.team]));
  const releases=new Map(state.releases.map(row=>[row.id,row]));
  const deposit=state.deposits.filter(row=>row.status==='submitted'||row.status==='approved').map(row=>{
    const deadline=currentReviews(state,row);
    const passed=deadline.find(row=>row.role==='curator'&&row.decision==='pass');
    const step=row.status==='approved'?'publish':passed?'reviewer':'curator';
    return {id:row.id,kind:'deposit',step,team:teams.get(row.dataset)!,age:daysAgo(at,row.submitted),since:row.submitted};
  });
  const access=state.applications.filter(row=>row.status==='pending').map(row=>{
    const r=releases.get(row.release)!;
    return {id:row.id,kind:'access',step:r.status==='current'?'reviewer':'superseded',team:teams.get(r.dataset)!,
      age:daysAgo(at,row.requested),since:row.requested};
  });
  const embargo=state.releases.filter(row=>row.status==='current'&&accessLabel(source(state,row),at)==='embargo')
    .map(row=>({id:row.id,kind:'embargo',step:'wait',team:teams.get(row.dataset)!,
      age:daysAgo(at,row.published),since:row.published}));
  const selected=[...deposit,...access,...embargo].filter(row=>(kind==='all'||row.kind===kind)&&
    (scope===null||row.team===scope)&&older<=row.age)
    .sort((a,b)=>compare(a.since,b.since)||compare(a.kind,b.kind)||compare(a.id,b.id));
  return {at,total:selected.length,items:selected.slice(0,limit)};
}
export function dashboard(state:State,actor:Actor,raw:unknown,at:string){
  const q=fields(raw,['dataset']);
  const data=byId(state.datasets,id(q.dataset),'资料集');
  requireThat(actor.role==='curator'||data.owner===actor.id,'report-role','需要资料所有者或管理员身份',403);
  const versions=state.releases.filter(r=>r.dataset===data.id);
  const ids=new Set(versions.map(v=>v.id));
  const reading=state.reads.filter(v=>ids.has(v.release));
  const deposits=state.deposits.filter(r=>r.dataset===data.id).map(row=>({
    id:row.id,status:row.status,revision:row.revisions,submitted:row.submitted,fileCount:row.artifacts.length
  }));
  return {dataset:data,at,deposits,versions:versions.map(row=>{
    const req=state.applications.filter(v=>v.release===row.id);
    return {id:row.id,status:row.status,published:row.published,label:accessLabel(source(state,row),at),
      applicants:new Set(req.map(v=>v.reader)).size,downloads:reading.filter(v=>v.release===row.id).length};
  })};
}
