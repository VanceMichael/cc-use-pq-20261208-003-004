import {byId,compare,day,digest,fields,id,integer,option,requireThat} from '../common.js';
import type {Actor,State} from '../model.js';
import {source} from '../release/publication.js';

function csv(raw:unknown){
  const value=String(raw??'');
  const safe=/^[\s]*[=+@-]/.test(value)?"'"+value:value;
  return '"'+safe.replaceAll('"','""')+'"';
}
function row(values:unknown[]){
  return values.map(csv).join(',');
}
export function registerExport(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['kind'],['team','start','end','limit']);
  requireThat(actor.role==='curator','export-role','仅库房维护人员可以导出目录台账',403);
  const kind=option(q.kind,['releases','applications','receipts']);
  const team=q.team===undefined?null:id(q.team);
  const start=q.start===undefined?null:day(q.start);
  const end=q.end===undefined?null:day(q.end);
  const limit=integer(q.limit??1000,1,5000);
  requireThat(!start||!end||start<=end,'report-range','起止日期有误');
  const bank=new Map(state.datasets.map(v=>[v.id,v]));
  const visible=(event:string,dataset:string)=>{
    const date=event.slice(0,10);
    return (!start||start<=date)&&(!end||date<=end)&&(!team||bank.get(dataset)?.team===team);
  };
  const releases=new Map(state.releases.map(v=>[v.id,v]));
  let title:string[];
  let data:unknown[][];
  switch (kind){
    case 'releases':
      title=['version','dataset','date','status','access','license','materials'];
      data=state.releases.filter(r=>visible(r.published,r.dataset)).map(r=>{
        const d=source(state,r);
        return [r.id,r.dataset,r.published,r.status,d.policy.access,d.policy.license,d.artifacts.length];
      });
      break;
    case 'applications':
      title=['application','version','date','status','purpose','file_count'];
      data=state.applications.filter(r=>visible(r.requested,releases.get(r.release)!.dataset))
        .map(r=>[r.id,r.release,r.requested,r.status,r.purpose,r.artifacts.length]);
      break;
    default:
      title=['receipt','version','date','artifact','approval_used'];
      data=state.reads.filter(r=>visible(r.at,releases.get(r.release)!.dataset))
        .map(r=>[r.id,r.release,r.at,r.artifact,r.permission!==null]);
  }
  data.sort((a,b)=>compare(String(a[2]),String(b[2]))||compare(String(a[0]),String(b[0])));
  const output=[row(title),...data.slice(0,limit).map(row)].join('\r\n')+'\r\n';
  return {kind,team,total:data.length,exported:Math.min(data.length,limit),output,sha256:digest(output)};
}

export function officeView(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['team'],['size']);
  requireThat(actor.role==='curator','export-role','此统计仅供资料管理员查看',403);
  const team=id(q.team);
  const size=integer(q.size??100,1,200);
  const list=state.datasets.filter(v=>v.team===team);
  const current=new Map(state.releases.filter(r=>r.status==='current').map(r=>[r.dataset,r]));
  const result=list.map(d=>{
    const x=current.get(d.id);
    const issues=x?state.issues.filter(v=>v.release===x.id&&v.status!=='resolved').length:0;
    const pending=x?state.applications.filter(v=>v.release===x.id&&v.status==='pending').length:0;
    const draft=state.deposits.find(v=>v.dataset===d.id&&v.status!=='released');
    return {dataset:d.id,title:d.title,release:x?.id??null,pending,issues,deposit:draft?.status??null};
  }).sort((a,b)=>b.issues-a.issues||b.pending-a.pending||compare(a.dataset,b.dataset));
  return {team,total:result.length,items:result.slice(0,size)};
}
