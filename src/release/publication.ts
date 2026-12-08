import {byId,fields,id,requireThat,sha,text} from '../common.js';
import type {Actor,Deposit,Release,State} from '../model.js';
import {depositSeal,manifest} from '../deposit/material.js';
import {currentReviews} from '../deposit/review.js';

type Context={state:State;actor:Actor;at:string};
export function currentRelease(state:State,dataset:string){
  return state.releases.find(row=>row.dataset===dataset&&row.status==='current')??null;
}
export function source(state:State,row:Release){
  return byId(state.deposits,row.deposit,'冻结资料');
}
export function effectiveOpen(deposit:Deposit,at:string){
  return deposit.policy.access==='open'&&(deposit.policy.publicAfter===null||deposit.policy.publicAfter<=at);
}
export function accessLabel(deposit:Deposit,at:string){
  return effectiveOpen(deposit,at)?'open':deposit.policy.access==='approval'?'approval':'embargo';
}
export function publish(ctx:Context,raw:unknown){
  const v=fields(raw,['deposit','id','seal']);
  requireThat(ctx.actor.role==='curator','publish-role','仅管理员可以发布',403);
  const item=byId(ctx.state.deposits,id(v.deposit),'入库稿');
  const key=id(v.id);
  const seal=sha(v.seal);
  requireThat(!ctx.state.releases.some(row=>row.id===key),'release-exists','发布编号已存在',409);
  const reviews=currentReviews(ctx.state,item);
  requireThat(item.status==='approved'&&item.seal===seal&&depositSeal(item)===seal&&
    reviews.filter(v=>v.decision==='pass').length===2,'publish-review','需要与当前材料一致的两级通过记录',409);
  const latest=ctx.state.releases.filter(row=>row.dataset===item.dataset).at(-1);
  requireThat((latest?.id??null)===item.previous,'release-parent','已有更新的发布记录',409);
  const old=currentRelease(ctx.state,item.dataset);
  if (old) old.status='superseded';
  const result:Release={
    id:key,deposit:item.id,dataset:item.dataset,status:'current',
    seal,published:ctx.at,withdrawn:null,reason:null,by:ctx.actor.id
  };
  ctx.state.releases.push(result);
  item.status='released';
  return {id:key,dataset:item.dataset,seal,state:result.status,previous:latest?.id??null,
    access:accessLabel(item,ctx.at),list:manifest(item)};
}

export function withdraw(ctx:Context,raw:unknown){
  const v=fields(raw,['release','reason']);
  requireThat(ctx.actor.role==='curator','publish-role','仅管理员可以撤下已发布资料',403);
  const row=byId(ctx.state.releases,id(v.release),'发布记录');
  requireThat(row.status!=='withdrawn','withdrawn','该版本已撤下',409);
  row.status='withdrawn';
  row.withdrawn=ctx.at;
  row.reason=text(v.reason,1000);
  const invalidated=[];
  for (const app of ctx.state.applications){
    if (app.release!==row.id||!['pending','approved'].includes(app.status)) continue;
    app.status='revoked';
    invalidated.push(app.id);
  }
  return {release:row.id,status:row.status,at:row.withdrawn,invalidated};
}
