import type {Attachment,Policy,Deposit} from '../model.js';
import {accessKinds,artifactKinds,licenses,purposes} from '../model.js';
import {byteHash,bytes,digest,fields,id,integer,list,option,requireThat,sha,text,time,unique} from '../common.js';

const mediaTypes=['text/plain','text/csv','application/json'] as const;
const expected={
  measurements:['text/csv','application/json'],
  protocol:['text/plain','application/json'],
  dictionary:['text/csv','application/json'],
  notes:['text/plain','application/json']
} as const;
function content(media:Attachment['media'],data:Buffer){
  let decoded:string;
  try {
    decoded=new TextDecoder('utf-8',{fatal:true}).decode(data);
  } catch {
    requireThat(false,'encoding','材料内容应为 UTF-8');
  }
  requireThat(decoded.trim().length&&!decoded.includes('\0'),'content','材料正文无效');
  if (media==='application/json'){
    try {
      JSON.parse(decoded);
    } catch {
      requireThat(false,'content','JSON 材料无法解析');
    }
  }
  if (media==='text/csv'){
    const first=decoded.split(/\r?\n/,1)[0];
    requireThat(first.includes(','),'csv-header','CSV 应有多列标题');
  }
}

function artifact(raw:unknown):Attachment{
  const row=fields(raw,['id','name','kind','media','base64','size','sha256']);
  const key=id(row.id);
  const name=text(row.name,100);
  requireThat(!/[\\/:*?"<>|]/.test(name)&&!name.startsWith('.'),'name','材料名称不可包含路径或隐藏文件');
  const kind=option(row.kind,artifactKinds);
  const media=option(row.media,mediaTypes);
  requireThat(expected[kind].some(v=>v===media),'media','材料用途与文件类型不符');
  const data=bytes(row.base64);
  const size=integer(row.size,1,250000);
  const hash=sha(row.sha256);
  requireThat(size===data.length&&byteHash(data)===hash,'file-digest','材料大小或摘要与实际字节不符');
  content(media,data);
  return {id:key,name,kind,media,base64:row.base64 as string,size,sha256:hash};
}
export function artifacts(raw:unknown){
  const rows=unique(list(raw,1,25,artifact),row=>row.id);
  unique(rows,row=>row.name.toLowerCase());
  requireThat(rows.reduce((total,row)=>total+row.size,0)<=2_500_000,'deposit-size','单次存档的材料过大');
  return rows.sort((a,b)=>a.id.localeCompare(b.id,'en'));
}
export function policy(raw:unknown):Policy{
  const row=fields(raw,['access','license','publicAfter','purposes']);
  const access=option(row.access,accessKinds);
  const license=option(row.license,licenses);
  const publicAfter=row.publicAfter===null?null:time(row.publicAfter);
  const purpose=unique(list(row.purposes,0,3,v=>option(v,purposes)),v=>v).sort();
  requireThat(access==='open'?license!=='internal-review'&&!purpose.length:
    license==='internal-review'&&publicAfter===null&&purpose.length>0,
    'policy','开放材料需要开放许可；审批材料需要用途且不能自动开放');
  return {access,license,publicAfter,purposes:purpose};
}
export function manifest(row:Deposit){
  return row.artifacts.map(({base64,...item})=>item);
}
export function depositSeal(row:Deposit){
  return digest({id:row.id,dataset:row.dataset,previous:row.previous,summary:row.summary,
    revisions:row.revisions,policy:row.policy,manifest:manifest(row)});
}
export function fileRequirements(row:Deposit){
  requireThat(row.artifacts.some(v=>v.kind==='measurements'),'measurements','需存入观测资料');
  requireThat(row.artifacts.some(v=>v.kind==='protocol'),'protocol','需存入采集方法说明');
}
