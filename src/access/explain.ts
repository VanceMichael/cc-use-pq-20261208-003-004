import {byId,fields,id,requireThat} from '../common.js';
import type {Actor,State} from '../model.js';
import {accessLabel,source} from '../release/publication.js';
import {effectiveGrant,scopeHash} from './applications.js';

export function accessGuide(state:State,actor:Actor,raw:unknown,at:string){
  const q=fields(raw,['release']);
  const release=byId(state.releases,id(q.release),'发布版本');
  const data=source(state,release);
  if (release.status==='withdrawn') return {release:release.id,state:'withdrawn',artifacts:[],path:null};
  const access=accessLabel(data,at);
  const list=data.artifacts.map(file=>{
    const grant=effectiveGrant(state,release,actor,file.id,at);
    const items=state.applications.filter(row=>row.reader===actor.id&&row.release===release.id&&row.artifacts.includes(file.id));
    const wait=items.filter(row=>row.status==='pending');
    const ended=items.filter(row=>row.status==='approved'&&row.expiry!==null&&row.expiry<=at);
    return {id:file.id,available:access==='open'||grant!==null,grant:grant?.id??null,expiry:grant?.expiry??null,
      pending:wait.map(row=>row.id),expired:ended.map(row=>row.id),
      reason:access==='open'?'public':grant?'granted':access==='embargo'?'embargo':wait.length?'pending':'unavailable'};
  });
  const roleOk=actor.role==='reader'||actor.role==='researcher';
  return {release:release.id,state:access,artifacts:list,path:roleOk&&access==='approval'&&release.status==='current'?
    {purposes:data.policy.purposes,scope:scopeHash(state,release)}:null};
}
export function reviewRequest(state:State,actor:Actor,raw:unknown,at:string){
  const q=fields(raw,['id']);
  requireThat(actor.role==='curator'||actor.role==='reviewer','request-role','仅资料管理人员可查看审批材料',403);
  const app=byId(state.applications,id(q.id),'使用申请');
  const release=byId(state.releases,app.release,'发布版本');
  const data=source(state,release);
  const sealMatches=app.policySeal===scopeHash(state,release);
  return {application:app,deposit:data.id,license:data.policy.license,state:release.status,sealMatches,
    decisionPossible:actor.role==='reviewer'&&app.status==='pending'&&release.status==='current'&&sealMatches,
    stillEffective:app.status==='approved'&&release.status!=='withdrawn'&&sealMatches&&
      app.expiry!==null&&app.expiry>at,
    scope:data.artifacts.filter(row=>app.artifacts.includes(row.id)).map(row=>({
      id:row.id,kind:row.kind,name:row.name,sha256:row.sha256
    }))};
}
