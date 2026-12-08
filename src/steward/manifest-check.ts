import {byId,byteHash,bytes,compare,digest,fields,id,list,requireThat,sha,unique} from '../common.js';
import type {Actor,State} from '../model.js';
import {depositSeal,manifest} from '../deposit/material.js';
import {source} from '../release/publication.js';

function expected(raw:unknown){
  const q=fields(raw,['id','sha256']);
  return {id:id(q.id),sha256:sha(q.sha256)};
}
export function matchManifest(state:State,raw:unknown){
  const q=fields(raw,['release','seal','items']);
  const release=byId(state.releases,id(q.release),'发布记录');
  requireThat(release.status!=='withdrawn','manifest-unavailable','此版本的材料目录已撤下',410);
  const seal=sha(q.seal);
  const deposit=source(state,release);
  const input=unique(list(q.items,1,25,expected),v=>v.id).sort((a,b)=>compare(a.id,b.id));
  const files=manifest(deposit);
  const chosen=new Set(input.map(row=>row.id));
  const stored=new Map(files.map(v=>[v.id,v]));
  const missing=files.filter(v=>!chosen.has(v.id)).map(v=>v.id);
  const extra=input.filter(v=>!stored.has(v.id)).map(v=>v.id);
  const changed=input.filter(v=>stored.has(v.id)&&stored.get(v.id)!.sha256!==v.sha256).map(v=>v.id);
  const valid=seal===release.seal&&seal===depositSeal(deposit)&&!missing.length&&!extra.length&&!changed.length;
  return {id:release.id,valid,sealMatches:seal===release.seal,status:release.status,missing,extra,changed};
}
export function checkStored(state:State,actor:Actor,raw:unknown){
  requireThat(actor.role==='curator','integrity-role','仅资料管理员可读库内校验报告',403);
  const q=fields(raw,['deposit']);
  const record=byId(state.deposits,id(q.deposit),'入库稿');
  const status=record.artifacts.map(v=>{
    const data=bytes(v.base64);
    return {id:v.id,kind:v.kind,correct:data.length===v.size&&byteHash(data)===v.sha256};
  });
  return {deposit:record.id,seal:record.seal,formula:digest(manifest(record)),items:status,
    valid:status.every(v=>v.correct)&&(record.seal===null||record.seal===depositSeal(record))};
}
