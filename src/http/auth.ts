import {timingSafeEqual} from 'node:crypto';
import {requireThat,fields,id,list,sha,unique,byteHash} from '../common.js';
import type {Actor} from '../model.js';

export function verifier(raw:unknown,actors:Actor[]){
  const entries=unique(list(raw,1,400,input=>{
    const row=fields(input,['id','digest']);
    return {id:id(row.id),digest:sha(row.digest)};
  }),row=>row.id);
  const digests=new Map(entries.map(row=>[row.id,Buffer.from(row.digest,'hex')]));
  requireThat(entries.length===actors.length&&actors.every(row=>digests.has(row.id)),
    'actor-credentials','操作人和凭据的登记不完整',500);
  return (actor:string,header:string|undefined)=>{
    const expected=digests.get(actor);
    const value=header?.startsWith('Bearer ')?header.slice(7):'';
    const valid=value.length>=24&&value.length<=160&&/^[a-zA-Z0-9_-]+$/.test(value);
    const calculated=Buffer.from(byteHash(Buffer.from(valid?value:'')),'hex');
    if (!valid||!expected||!timingSafeEqual(expected,calculated)){
      requireThat(false,'actor-credentials','身份验证未通过',401);
    }
  };
}
