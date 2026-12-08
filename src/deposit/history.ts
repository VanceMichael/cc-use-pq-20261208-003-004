import {byId,compare,digest,fields,id,integer,requireThat,sha} from '../common.js';
import type {Actor,Deposit,Review,State} from '../model.js';
import {manifest} from './material.js';
import {canReview} from './review.js';

function permissions(row:Deposit,actor:Actor){
  requireThat(row.owner===actor.id||canReview(actor,row),'history-role','没有资料稿件的查阅权限',403);
}
function summary(row:Deposit){
  return {id:row.id,version:row.revisions,status:row.status,start:row.submitted,
    digest:row.seal,files:row.artifacts.length,summary:row.summary};
}
function groups(checks:Review[]){
  const answer=new Map<string,Review[]>();
  for (const row of checks){
    const group=answer.get(row.seal)??[];
    group.push(row);
    answer.set(row.seal,group);
  }
  return [...answer].map(([seal,reviews])=>({seal,reviews}));
}
export function depositHistory(state:State,actor:Actor,raw:unknown){
  const req=fields(raw,['dataset'],['limit','scope']);
  const dataset=byId(state.datasets,id(req.dataset),'资料集');
  const max=integer(req.limit??50,1,150);
  const chosen=req.scope===undefined?null:id(req.scope);
  const records=state.deposits.filter(row=>row.dataset===dataset.id&&(!chosen||row.id===chosen));
  const releases=new Map(state.releases.map(row=>[row.deposit,row]));
  for (const row of records) permissions(row,actor);
  requireThat(records.length>0,'deposit-history','没有指定的入库稿',404);
  return {dataset:dataset.id,total:records.length,items:records.slice(-max).reverse().map(row=>({
    ...summary(row),
    release:releases.get(row.id)?.id??null,
    reviews:groups(state.reviews.filter(review=>review.deposit===row.id))
  }))};
}

function mapFiles(row:Deposit){
  return new Map(manifest(row).map(v=>[v.id,v]));
}
export function compareDeposits(state:State,actor:Actor,raw:unknown){
  const req=fields(raw,['previous','current','previousSeal','currentSeal']);
  const before=byId(state.deposits,id(req.previous),'早期资料');
  const after=byId(state.deposits,id(req.current),'当前资料');
  permissions(before,actor);
  permissions(after,actor);
  requireThat(sha(req.previousSeal)===before.seal&&sha(req.currentSeal)===after.seal,
    'compare-changed','其中一份稿件已变更',409);
  requireThat(before.dataset===after.dataset&&before.id!==after.id,'deposit-pair','请选择同一资料集的不同稿件');
  const left=mapFiles(before);
  const right=mapFiles(after);
  const values=[...new Set([...left.keys(),...right.keys()])].sort(compare).map(key=>{
    const a=left.get(key)??null;
    const b=right.get(key)??null;
    const status=!a?'added':!b?'removed':digest(a)===digest(b)?'same':'changed';
    return {id:key,status,original:a,next:b};
  });
  return {dataset:before.dataset,before:summary(before),after:summary(after),
    changes:values,modifiedPolicy:digest(before.policy)!==digest(after.policy)};
}
