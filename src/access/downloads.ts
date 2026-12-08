import {byId,byteHash,bytes,digest,fields,id,requireThat} from '../common.js';
import type {Actor,State} from '../model.js';
import {effectiveOpen,source} from '../release/publication.js';
import {effectiveGrant} from './applications.js';

type Context={state:State;actor:Actor;at:string};
export function retrieve(ctx:Context,raw:unknown){
  const row=fields(raw,['release','artifact']);
  const release=byId(ctx.state.releases,id(row.release),'发布版本');
  requireThat(release.status!=='withdrawn','unavailable','此发布版本已撤下',410);
  const d=source(ctx.state,release);
  const artifact=byId(d.artifacts,id(row.artifact),'材料');
  const grant=effectiveOpen(d,ctx.at)?null:effectiveGrant(ctx.state,release,ctx.actor,artifact.id,ctx.at);
  requireThat(effectiveOpen(d,ctx.at)||grant,'permission','目前没有这份材料的使用许可',403);
  requireThat(byteHash(bytes(artifact.base64))===artifact.sha256,'material-integrity','材料摘要校验未通过',500);
  const receiptId=digest([ctx.actor.id,release.id,artifact.id,ctx.at,ctx.state.revision]).slice(0,28);
  const receipt={
    id:receiptId,release:release.id,artifact:artifact.id,reader:ctx.actor.id,
    permission:grant?.id??null,sha256:artifact.sha256,at:ctx.at
  };
  ctx.state.reads.push(receipt);
  return {receipt,file:artifact};
}
export function receipts(state:State,actor:Actor,raw:unknown){
  const scope=fields(raw,[],['release','artifact']);
  const release=scope.release===undefined?null:id(scope.release);
  const artifact=scope.artifact===undefined?null:id(scope.artifact);
  const visible=state.reads.filter(v=>(actor.role==='curator'||v.reader===actor.id)&&
    (!release||v.release===release)&&(!artifact||v.artifact===artifact));
  return {total:visible.length,items:visible.slice(-300).reverse()};
}
