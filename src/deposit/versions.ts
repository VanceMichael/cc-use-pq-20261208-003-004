import {byId,fields,id,list,requireThat,text,unique} from '../common.js';
import type {Actor,Dataset,Deposit,State} from '../model.js';
import {artifacts,depositSeal,fileRequirements,manifest,policy} from './material.js';

type Context={state:State;actor:Actor;at:string};
function researcher(actor:Actor){
  requireThat(actor.role==='researcher','role','仅登记研究人员可以归档资料',403);
}
export function owner(data:Dataset,actor:Actor){
  return data.owner===actor.id&&data.team===actor.team;
}
export function register(ctx:Context,raw:unknown){
  researcher(ctx.actor);
  const v=fields(raw,['id','title','description','tags']);
  const key=id(v.id);
  requireThat(!ctx.state.datasets.some(row=>row.id===key),'dataset-exists','资料集编号已使用',409);
  const item={
    id:key,owner:ctx.actor.id,team:ctx.actor.team,title:text(v.title),description:text(v.description,1500),
    tags:unique(list(v.tags,0,12,tag=>text(tag,32)),v=>v).sort(),created:ctx.at
  };
  ctx.state.datasets.push(item);
  return item;
}
function editable(ctx:Context,key:string){
  researcher(ctx.actor);
  const current=byId(ctx.state.deposits,key,'入库稿');
  requireThat(current.owner===ctx.actor.id,'owner','只能修改自己提交的资料',403);
  requireThat(['draft','returned'].includes(current.status),'deposit-state','该稿件目前不能改动',409);
  return current;
}
export function draft(ctx:Context,raw:unknown){
  researcher(ctx.actor);
  const v=fields(raw,['id','dataset','previous','summary','policy','artifacts']);
  const key=id(v.id);
  const dataset=byId(ctx.state.datasets,id(v.dataset),'资料集');
  requireThat(owner(dataset,ctx.actor),'owner','不能在此资料集提交',403);
  requireThat(!ctx.state.deposits.some(row=>row.id===key),'deposit-exists','入库稿编号已使用',409);
  requireThat(!ctx.state.deposits.some(row=>row.dataset===dataset.id&&row.status!=='released'),
    'draft-exists','同一资料集还有正在办理的稿件',409);
  const previous=v.previous===null?null:id(v.previous);
  const last=ctx.state.releases.filter(row=>row.dataset===dataset.id).at(-1);
  requireThat((last?.id??null)===previous,'predecessor','新稿需基于最近一份正式版本',409);
  const item:Deposit={
    id:key,dataset:dataset.id,previous,owner:ctx.actor.id,submitted:ctx.at,
    status:'draft',summary:text(v.summary,1500),policy:policy(v.policy),artifacts:artifacts(v.artifacts),
    revisions:0,seal:null
  };
  ctx.state.deposits.push(item);
  return {...item,artifacts:manifest(item)};
}
export function amend(ctx:Context,raw:unknown){
  const v=fields(raw,['deposit','summary','policy','artifacts']);
  const current=editable(ctx,id(v.deposit));
  const changed={summary:text(v.summary,1500),policy:policy(v.policy),artifacts:artifacts(v.artifacts)};
  Object.assign(current,changed,{status:'draft',seal:null,revisions:current.revisions+1});
  return {...current,artifacts:manifest(current)};
}
export function submit(ctx:Context,raw:unknown){
  const v=fields(raw,['deposit']);
  const current=editable(ctx,id(v.deposit));
  requireThat(current.status==='draft','needs-amendment','退回后须先修订材料');
  fileRequirements(current);
  current.status='submitted';
  current.submitted=ctx.at;
  current.seal=depositSeal(current);
  return {id:current.id,seal:current.seal,submitted:ctx.at,status:current.status};
}
