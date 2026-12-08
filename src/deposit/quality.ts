import {byId,bytes,compare,digest,fields,id,integer,list,option,requireThat,sha,text,unique} from '../common.js';
import type {Actor,Attachment,State} from '../model.js';
import {canReview} from './review.js';

function characters(body:string){
  return Array.from(body).length;
}
function lines(body:string){
  let quoted=false;
  let field='';
  let row:string[]=[];
  const output:string[][]=[];
  for (let i=0;i<body.length;i++){
    const char=body[i];
    if (char==='"'){
      if (quoted&&body[i+1]==='"'){
        field+='"';
        i++;
      } else if (!quoted&&field.length!==0){
        return {rows:output,error:'quote-position'};
      } else if (quoted&&i+1<body.length&&![',','\r','\n'].includes(body[i+1])){
        return {rows:output,error:'quote-trailing'};
      } else {
        quoted=!quoted;
      }
    } else if (!quoted&&char===','){
      row.push(field);
      field='';
    } else if (!quoted&&(char==='\r'||char==='\n')){
      if (char==='\r'&&body[i+1]==='\n') i++;
      row.push(field);
      if (row.length>1||row[0].length) output.push(row);
      row=[];
      field='';
    } else {
      field+=char;
    }
  }
  if (quoted) return {rows:output,error:'unclosed-quote'};
  if (field.length||row.length) output.push([...row,field]);
  return {rows:output,error:null};
}
function fieldsUsed(rows:string[][],column:number){
  const values=rows.map(row=>row[column]??'');
  return {empty:values.filter(v=>v.trim()==='').length,
    values:new Set(values).size,
    maximum:values.reduce((largest,v)=>Math.max(largest,characters(v)),0)};
}
function tabularSearch(row:Attachment){
  const {rows,error}=lines(bytes(row.base64).toString('utf8'));
  const names=rows[0]??[];
  const actual=rows.slice(1);
  const wrong=actual.flatMap((row,i)=>row.length!==names.length?[i+2]:[]);
  return {
    kind:'table',error,columns:names.map((name,i)=>({position:i+1,name,...fieldsUsed(actual,i)})),
    dataRows:actual.length,unexpectedRows:wrong.slice(0,150),unexpectedLength:wrong.length
  };
}
function jsonShape(row:Attachment){
  const value=JSON.parse(bytes(row.base64).toString('utf8')) as unknown;
  const entries=Array.isArray(value)?value:[value];
  const appearances=new Map<string,{found:number;types:Set<string>}>();
  let other=0;
  for (const item of entries){
    if (item===null||typeof item!=='object'||Array.isArray(item)){
      other++;
      continue;
    }
    for (const [key,content] of Object.entries(item)){
      const current=appearances.get(key)??{found:0,types:new Set()};
      current.found++;
      current.types.add(content===null?'null':Array.isArray(content)?'array':typeof content);
      appearances.set(key,current);
    }
  }
  return {kind:'json',entries:entries.length,nonObjects:other,
    fields:[...appearances].sort(([a],[b])=>compare(a,b)).slice(0,200)
      .map(([key,v])=>({key,found:v.found,types:[...v.types].sort(compare)})),
    totalFields:appearances.size};
}
export function profileFiles(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['deposit'],['files','only']);
  const d=byId(state.deposits,id(q.deposit),'入库稿');
  requireThat(d.owner===actor.id||canReview(actor,d),'profile-role','无权读取此稿件的材料梗概',403);
  const files=unique(list(q.files??[],0,25,id),v=>v);
  const kind=option(q.only??'all',['all','table','json']);
  requireThat(files.every(id=>d.artifacts.some(v=>v.id===id)),'profile-file','指定材料不存在');
  type Profile={file:string;sha256:string;result:ReturnType<typeof tabularSearch>|ReturnType<typeof jsonShape>};
  const table=d.artifacts.flatMap<Profile>(row=>{
    if (files.length&&!files.includes(row.id)) return [];
    if (row.media==='text/csv'&&kind!=='json') return [{file:row.id,sha256:row.sha256,result:tabularSearch(row)}];
    if (row.media==='application/json'&&kind!=='table') return [{file:row.id,sha256:row.sha256,result:jsonShape(row)}];
    return [];
  });
  return {deposit:d.id,seal:d.seal,files:table,digest:digest(table)};
}
interface Specification {file:string;required:string[]}
export function checkSpecification(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['deposit','seal','specs'],['maxErrors']);
  const deposit=byId(state.deposits,id(q.deposit),'入库稿');
  requireThat(deposit.owner===actor.id||canReview(actor,deposit),'profile-role','无权检查稿件',403);
  requireThat(deposit.seal===sha(q.seal),'spec-version','请使用当前提交摘要',409);
  const max=integer(q.maxErrors??0,0,10000);
  const specs=unique(list(q.specs,1,25,v=>{
    const row=fields(v,['file','required']);
    return {file:id(row.file),required:unique(list(row.required,1,80,k=>text(k,100)),k=>k)} satisfies Specification;
  }),row=>row.file);
  const records=specs.map(spec=>{
    const row=byId(deposit.artifacts,spec.file,'材料');
    if (row.media==='text/csv'){
      const table=tabularSearch(row);
      const missing=spec.required.filter(key=>!table.columns.some(v=>v.name===key));
      return {file:row.id,missing,formatIssue:table.error,nonconforming:table.unexpectedLength,
        valid:!missing.length&&table.unexpectedLength<=max&&!table.error};
    }
    requireThat(row.media==='application/json','spec-media','仅支持 CSV 与 JSON 材料字段核验');
    const report=jsonShape(row);
    const missing=spec.required.filter(key=>!report.fields.some(v=>v.key===key));
    const partial=report.fields.filter(x=>spec.required.includes(x.key)&&x.found!==report.entries);
    return {file:row.id,missing,formatIssue:null,nonconforming:report.nonObjects,
      valid:!missing.length&&!partial.length&&report.nonObjects<=max,partial};
  });
  return {deposit:deposit.id,seal:deposit.seal,files:records,valid:records.every(v=>v.valid)};
}
