import {byId,byteHash,bytes,compare,fields,id,integer,option,requireThat,sha} from '../common.js';
import type {Actor,Attachment,State} from '../model.js';
import {canReview,currentReviews} from './review.js';

function csvFields(value:string){
  const out:string[]=[];
  let inside=false;
  let pending='';
  for (let i=0;i<value.length;i++){
    const mark=value[i];
    if (mark==='"'){
      if (inside&&value[i+1]==='"'){
        pending+='"';
        i++;
      } else {
        inside=!inside;
      }
    } else if (mark===','&&!inside){
      out.push(pending);
      pending='';
    } else {
      pending+=mark;
    }
  }
  if (inside) return null;
  return [...out,pending];
}
function describe(row:Attachment){
  const buffer=bytes(row.base64);
  requireThat(byteHash(buffer)===row.sha256,'integrity','材料校验失败',500);
  const text=buffer.toString('utf8');
  const first=text.split(/\r?\n/,1)[0];
  const lines=text.split(/\r?\n/).filter(v=>v.trim()).length;
  switch (row.media){
    case 'text/csv':{
      const columns=csvFields(first);
      const duplicate=columns?columns.some((name,i)=>columns.indexOf(name)!==i):false;
      return {id:row.id,type:'table',columns,duplicate,nonEmptyLines:lines};
    }
    case 'application/json':{
      const body=JSON.parse(text) as unknown;
      const top=body===null?'null':Array.isArray(body)?'array':typeof body;
      return {id:row.id,type:'json',top,parts:Array.isArray(body)?body.length:top==='object'?Object.keys(body as object).length:null};
    }
    default:
      return {id:row.id,type:'text',nonEmptyLines:lines};
  }
}

export function inspectDraft(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['deposit'],['kind','limit']);
  const row=byId(state.deposits,id(q.deposit),'入库稿');
  requireThat(row.owner===actor.id||canReview(actor,row),'inspection-role','无权检查此稿件',403);
  const kind=option(q.kind??'all',['all','measurements','protocol','dictionary','notes']);
  const limit=integer(q.limit??25,1,25);
  const files=row.artifacts.filter(item=>kind==='all'||kind===item.kind).sort((a,b)=>compare(a.id,b.id));
  const flags=[];
  for (const item of files){
    const same=files.filter(v=>v.sha256===item.sha256&&v.id!==item.id);
    if (same.length) flags.push({id:item.id,sameContent:same.map(v=>v.id)});
  }
  return {deposit:row.id,status:row.status,seal:row.seal,kind,total:files.length,flags,
    items:files.slice(0,limit).map(describe)};
}
export function curatorMaterial(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['deposit','file','seal']);
  const row=byId(state.deposits,id(q.deposit),'入库稿');
  requireThat(row.owner===actor.id||canReview(actor,row),'inspection-role','无权检查此稿件',403);
  requireThat(row.status==='submitted'||row.status==='approved','inspection-state','只有待核对或已批准的稿件可读',409);
  const seal=sha(q.seal);
  requireThat(row.seal===seal,'inspection-version','需要当前稿件摘要',409);
  if (actor.role==='reviewer'){
    requireThat(currentReviews(state,row).some(v=>v.role==='curator'&&v.decision==='pass'),'inspection-order','先完成初核',409);
  }
  const file=byId(row.artifacts,id(q.file),'审阅材料');
  const buffer=bytes(file.base64);
  requireThat(byteHash(buffer)===file.sha256&&buffer.length===file.size,'material-integrity','材料内容损坏',500);
  return {deposit:row.id,seal,file};
}
