import {byId,byteHash,bytes,fields,id,list,requireThat,sha,unique} from '../common.js';
import type {Actor,State} from '../model.js';
import {source} from '../release/publication.js';

export function verifyReads(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['receipts']);
  const requests=unique(list(q.receipts,1,100,input=>{
    const row=fields(input,['id','sha256']);
    return {id:id(row.id),sha256:sha(row.sha256)};
  }),row=>row.id);
  const result=requests.map(row=>{
    const record=byId(state.reads,row.id,'下载回执');
    requireThat(record.reader===actor.id||actor.role==='curator','receipt-reader','非本人回执',403);
    const release=byId(state.releases,record.release,'发布版本');
    const file=byId(source(state,release).artifacts,record.artifact,'材料');
    const sourceMatches=byteHash(bytes(file.base64))===record.sha256;
    return {id:record.id,version:record.release,file:record.artifact,requestedAt:record.at,
      statusAtRead:'available',currentStatus:release.status,providedMatches:record.sha256===row.sha256,sourceMatches};
  });
  return {items:result,total:result.length,valid:result.every(v=>v.providedMatches&&v.sourceMatches)};
}
