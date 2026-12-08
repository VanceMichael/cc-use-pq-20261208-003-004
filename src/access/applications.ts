import {byId,digest,fields,id,list,option,requireThat,text,time,unique} from '../common.js';
import {purposes,type Actor,type Application,type Release,type State} from '../model.js';
import {source} from '../release/publication.js';

type Context={state:State;actor:Actor;at:string};
export function scopeHash(state:State,release:Release){
  const d=source(state,release);
  return digest({release:release.id,seal:release.seal,policy:d.policy});
}
export function requestAccess(ctx:Context,raw:unknown){
  const row=fields(raw,['id','release','artifacts','purpose','statement']);
  const key=id(row.id);
  requireThat(ctx.actor.role==='reader'||ctx.actor.role==='researcher','request-role','该岗位无法申请资料使用',403);
  requireThat(!ctx.state.applications.some(v=>v.id===key),'application-exists','申请编号已经使用',409);
  const release=byId(ctx.state.releases,id(row.release),'发布记录');
  const d=source(ctx.state,release);
  requireThat(release.status==='current'&&d.policy.access==='approval','request-state','当前材料不走使用申请流程',409);
  const purpose=option(row.purpose,purposes);
  requireThat(d.policy.purposes.includes(purpose),'purpose','所选用途不在材料许可的范围',403);
  const items=unique(list(row.artifacts,1,25,id),v=>v).sort();
  const bank=new Set(d.artifacts.map(v=>v.id));
  requireThat(items.every(v=>bank.has(v)),'scope','申请范围含未知材料');
  const application:Application={
    id:key,release:release.id,reader:ctx.actor.id,artifacts:items,purpose,statement:text(row.statement,1200),
    status:'pending',requested:ctx.at,decided:null,reviewer:null,reason:null,expiry:null,
    policySeal:scopeHash(ctx.state,release)
  };
  ctx.state.applications.push(application);
  return application;
}

export function decideAccess(ctx:Context,raw:unknown){
  const row=fields(raw,['application','decision','reason','expiry']);
  requireThat(ctx.actor.role==='reviewer','request-role','仅审阅岗位可以判断申请',403);
  const application=byId(ctx.state.applications,id(row.application),'使用申请');
  requireThat(application.status==='pending'&&application.reader!==ctx.actor.id,'application-state','当前不能受理该申请',409);
  const release=byId(ctx.state.releases,application.release,'发布记录');
  requireThat(release.status==='current'&&application.policySeal===scopeHash(ctx.state,release),
    'release-changed','原发布版本不再受理新的申请',409);
  const decision=option(row.decision,['approved','denied']);
  const expiry=row.expiry===null?null:time(row.expiry);
  const duration=expiry?Date.parse(expiry)-Date.parse(ctx.at):null;
  requireThat(decision==='approved'?duration!==null&&duration>0&&duration<=366*86400000:expiry===null,
    'expiry','通过申请须明确一年内到期时间，拒绝无需期限');
  application.status=decision;
  application.reviewer=ctx.actor.id;
  application.decided=ctx.at;
  application.reason=text(row.reason,1200);
  application.expiry=expiry;
  return application;
}

export function revoke(ctx:Context,raw:unknown){
  const v=fields(raw,['application','reason']);
  requireThat(ctx.actor.role==='curator'||ctx.actor.role==='reviewer','request-role','仅资料管理或审阅人员可以取消授权',403);
  const item=byId(ctx.state.applications,id(v.application),'使用申请');
  requireThat(item.status==='approved'||item.status==='pending','application-state','此申请不能取消',409);
  item.status='revoked';
  item.reason=text(v.reason,1200);
  return item;
}
export function effectiveGrant(state:State,release:Release,actor:Actor,artifact:string,at:string,purpose?:Application['purpose']){
  return state.applications.find(row=>row.release===release.id&&row.reader===actor.id&&row.status==='approved'&&
    row.expiry!==null&&row.expiry>at&&(!purpose||row.purpose===purpose)&&row.policySeal===scopeHash(state,release)&&row.artifacts.includes(artifact))??null;
}
export function applications(state:State,actor:Actor,raw:unknown){
  const request=fields(raw,[],['release','state']);
  const key=request.release===undefined?null:id(request.release);
  const status=request.state===undefined?null:option(request.state,['pending','approved','denied','revoked']);
  const managed=actor.role==='curator'||actor.role==='reviewer';
  const items=state.applications.filter(row=>(managed||row.reader===actor.id)&&(!key||key===row.release)&&(!status||status===row.status));
  return {total:items.length,items};
}
