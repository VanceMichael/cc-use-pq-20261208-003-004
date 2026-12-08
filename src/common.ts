import {createHash} from 'node:crypto';

export class RuleError extends Error {
  constructor(readonly code:string,message:string,readonly status=422){ super(message); }
}
export function requireThat(value: unknown,code:string,message:string,status=422): asserts value {
  if (!value) throw new RuleError(code,message,status);
}
export function fields(value:unknown,required:string[],optional:string[]=[]){
  requireThat(value!==null&&typeof value==='object'&&!Array.isArray(value),'object','需要 JSON 对象');
  const row=value as Record<string,unknown>;
  for (const key of required) requireThat(Object.hasOwn(row,key),'required','缺少 '+key);
  for (const key of Object.keys(row)){
    requireThat(required.includes(key)||optional.includes(key),'unknown','不支持 '+key);
  }
  return row;
}
export function id(value:unknown){
  requireThat(typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value),'identifier','编号格式错误');
  return value;
}
export function text(value:unknown,max=200){
  requireThat(typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value),
    'string','文字不能为空或含控制字符');
  return value.trim();
}
export function integer(value:unknown,min:number,max:number){
  requireThat(typeof value==='number'&&Number.isSafeInteger(value)&&value>=min&&value<=max,'range','数值超出范围');
  return value;
}
export function option<T extends string>(value:unknown,items:readonly T[]):T{
  requireThat(items.some(item=>item===value),'option','不支持所选值');
  return value as T;
}
export function time(value:unknown){
  requireThat(typeof value==='string'&&/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value),
    'instant','时间须是精确到毫秒的 UTC 时间');
  const d=new Date(value);
  requireThat(Number.isFinite(+d)&&d.toISOString()===value,'instant','时间不存在');
  return value;
}
export function list<T>(value:unknown,min:number,max:number,read:(value:unknown)=>T){
  requireThat(Array.isArray(value)&&value.length>=min&&value.length<=max,'list','条数超出范围');
  return value.map(read);
}
export function unique<T>(items:T[],key:(item:T)=>string){
  const seen=new Set<string>();
  for (const item of items){
    const v=key(item);
    requireThat(!seen.has(v),'duplicate','重复条目 '+v);
    seen.add(v);
  }
  return items;
}
export function compare(a:string,b:string){
  return a<b?-1:a>b?1:0;
}
export const byId=<T extends {id:string}>(items:T[],key:string,what:string)=>{
  const v=items.find(row=>row.id===key);
  requireThat(v,'not-found','找不到'+what,404);
  return v;
};
function canonical(value:unknown):unknown{
  if (Array.isArray(value)) return value.map(canonical);
  if (value===null||typeof value!=='object') return value;
  const row=value as Record<string,unknown>;
  return Object.fromEntries(Object.keys(row).sort().map(key=>[key,canonical(row[key])]));
}
export const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
export function sha(value:unknown){
  requireThat(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value),'sha256','摘要格式错误');
  return value;
}
export function bytes(value:unknown,max=250000){
  requireThat(typeof value==='string'&&value.length<=Math.ceil(max/3)*4,'file-size','材料大小超出范围');
  const data=Buffer.from(value,'base64');
  requireThat(data.length>0&&data.length<=max&&data.toString('base64')===value,'base64','材料必须是规范的 Base64');
  return data;
}
export const byteHash=(value:Uint8Array)=>createHash('sha256').update(value).digest('hex');
export function day(value:unknown){
  requireThat(typeof value==='string'&&/^20\d\d-\d\d-\d\d$/.test(value),'day','日期格式错误');
  const d=new Date(value+'T00:00:00Z');
  requireThat(Number.isFinite(+d)&&d.toISOString().slice(0,10)===value,'day','日期不存在');
  return value;
}
