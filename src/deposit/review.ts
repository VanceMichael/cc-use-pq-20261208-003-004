import {byId,fields,id,option,requireThat,sha,text} from '../common.js';
import type {Actor,Deposit,Review,State} from '../model.js';
import {manifest} from './material.js';

type Context={state:State;actor:Actor;at:string};
export function currentReviews(state:State,deposit:Deposit){
  return state.reviews.filter(row=>row.deposit===deposit.id&&row.seal===deposit.seal);
}
export function canReview(actor:Actor,deposit:Deposit){
  return (actor.role==='curator'||actor.role==='reviewer')&&actor.id!==deposit.owner;
}
export function verdict(ctx:Context,raw:unknown){
  const r=fields(raw,['deposit','seal','decision','reason']);
  const row=byId(ctx.state.deposits,id(r.deposit),'入库稿');
  const actor=ctx.actor;
  requireThat(canReview(actor,row),'review-role','需要与提交人不同的资料管理员或审核员',403);
  requireThat(row.status==='submitted'&&row.seal===sha(r.seal),'review-version','材料已更换或当前不接受核对',409);
  const assigned=actor.role as Review['role'];
  const previous=currentReviews(ctx.state,row);
  requireThat(!previous.some(v=>v.role===assigned),'review-taken','此审阅岗位已经有决定',409);
  if (assigned==='reviewer'){
    requireThat(previous.some(v=>v.role==='curator'&&v.decision==='pass'),'review-order','先由资料管理员初核',409);
  }
  const decision=option(r.decision,['pass','return']);
  const result:Review={deposit:row.id,seal:row.seal!,auditor:actor.id,role:assigned,decision,
    reason:text(r.reason,1000),at:ctx.at};
  ctx.state.reviews.push(result);
  row.status=decision==='return'?'returned':assigned==='reviewer'?'approved':'submitted';
  return {result,status:row.status};
}
export function depositView(state:State,actor:Actor,key:string){
  const row=byId(state.deposits,id(key),'入库稿');
  requireThat(row.owner===actor.id||canReview(actor,row),'deposit-view','资料草稿仅对提交人和审阅岗位开放',403);
  return {...row,artifacts:manifest(row),reviews:state.reviews.filter(item=>item.deposit===row.id)};
}
export function reviewInbox(state:State,actor:Actor){
  requireThat(actor.role==='curator'||actor.role==='reviewer','review-role','只有审阅人员能查看待办',403);
  const items=state.deposits.filter(row=>row.status==='submitted'&&canReview(actor,row)).flatMap(row=>{
    const checks=currentReviews(state,row);
    if (checks.some(v=>v.role===actor.role)) return [];
    if (actor.role==='reviewer'&&!checks.some(v=>v.role==='curator'&&v.decision==='pass')) return [];
    const dataset=byId(state.datasets,row.dataset,'资料集');
    return [{id:row.id,dataset:row.dataset,title:dataset.title,seal:row.seal,
      submitted:row.submitted,materials:row.artifacts.length,revision:row.revisions,policy:row.policy}];
  }).sort((a,b)=>a.submitted.localeCompare(b.submitted)||a.id.localeCompare(b.id));
  return {total:items.length,items};
}
