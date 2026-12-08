import {compare,digest,fields,id,integer,option,requireThat} from '../common.js';
import type {Actor,State} from '../model.js';
import {checkState} from './invariants.js';
import {checkAudit} from './store.js';

export function verifyState(state:State,actor:Actor,raw:unknown){
  fields(raw,[]);
  requireThat(actor.role==='curator','integrity-role','仅资料管理员可查询存档完整性',403);
  checkState(state);
  const head=checkAudit(state.audit);
  const report={
    schema:state.schema,
    revision:state.revision,
    head,
    totals:{
      datasets:state.datasets.length,deposits:state.deposits.length,
      releases:state.releases.length,applications:state.applications.length,
      receipts:state.reads.length,referenceLists:state.lists.length,
      archives:state.listExports.length,reportedIssues:state.issues.length
    },
    valid:true
  };
  return {...report,proof:digest(report)};
}
export function versionReferences(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['release'],['kind','limit']);
  requireThat(actor.role==='curator','integrity-role','引用存档范围只对管理员开放',403);
  const release=id(q.release);
  requireThat(state.releases.some(row=>row.id===release),'not-found','指定版本不存在',404);
  const kind=option(q.kind??'all',['all','lists','exports','relations','applications']);
  const size=integer(q.limit??100,1,300);
  const rows=[];
  if (kind==='all'||kind==='lists'){
    for (const v of state.lists){
      if (v.citations.some(r=>r.release===release)){
        rows.push({id:v.id,kind:'list',at:v.updated,status:'working'});
      }
    }
  }
  if (kind==='all'||kind==='exports'){
    for (const v of state.listExports){
      if (v.citations.some(r=>r.release===release)){
        rows.push({id:v.id,kind:'export',at:v.at,status:'archived'});
      }
    }
  }
  if (kind==='all'||kind==='relations'){
    for (const v of state.relations){
      if (v.to===release||v.from===release){
        rows.push({id:v.id,kind:'relation',at:v.at,status:v.retired?'retired':'recorded'});
      }
    }
  }
  if (kind==='all'||kind==='applications'){
    for (const v of state.applications){
      if (v.release===release) rows.push({id:v.id,kind:'application',at:v.requested,status:v.status});
    }
  }
  rows.sort((a,b)=>compare(a.at,b.at)||compare(a.kind,b.kind)||compare(a.id,b.id));
  return {release,total:rows.length,items:rows.slice(0,size)};
}
