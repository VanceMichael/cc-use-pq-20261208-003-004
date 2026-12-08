import {dirname,basename,resolve} from 'node:path';
import {open,rename,mkdir,unlink,readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {actorRoles,type Actor,type State} from '../model.js';
import {digest,fields,id,list,option,requireThat,time,unique} from '../common.js';

import {checkState} from './invariants.js';

const max=120*1024*1024;
type Context={state:State;actor:Actor;at:string};
function enoent(error:unknown){
  return error instanceof Error&&'code' in error&&error.code==='ENOENT';
}
function readActors(data:unknown):Actor[]{
  return unique(list(data,1,400,raw=>{
    const q=fields(raw,['id','role','team']);
    return {id:id(q.id),role:option(q.role,actorRoles),team:id(q.team)};
  }),v=>v.id);
}
export function empty(actors:unknown):State{
  return {schema:1,revision:0,actors:readActors(actors),
    datasets:[],deposits:[],reviews:[],releases:[],applications:[],reads:[],lists:[],listExports:[],issues:[],relations:[],audit:[],replays:[]};
}
export function checkAudit(rows:State['audit']){
  let prior:string|null=null;
  for (const [i,row] of rows.entries()){
    const {hash, ...body}=row;
    requireThat(body.seq===i+1&&body.previous===prior&&digest(body)===hash,'audit-integrity','审计序列有缺损',500);
    prior=hash;
  }
  return prior;
}
function parse(text:string):State{
  const root=fields(JSON.parse(text),['value','fingerprint']);
  requireThat(root.fingerprint===digest(root.value),'store-integrity','状态文件摘要不一致',500);
  const state=root.value as State;
  requireThat(state.schema===1&&Number.isSafeInteger(state.revision)&&state.revision>=0&&state.revision===state.audit.length,
    'store-version','存储文件格式错误',500);
  checkAudit(state.audit);
  checkState(state);
  return state;
}
async function persist(path:string,state:State){
  const home=dirname(path);
  const name='.'+basename(path)+'-'+randomUUID()+'.tmp';
  const pending=resolve(home,name);
  const data=JSON.stringify({value:state,fingerprint:digest(state)});
  requireThat(Buffer.byteLength(data)<=max,'store-full','数据超过本地存储上限',507);
  const file=await open(pending,'wx',0o600);
  try {
    try {
      await file.writeFile(data);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(pending,path);
  } catch (error) {
    await unlink(pending).catch(failed=>{if(!enoent(failed)) throw failed;});
    throw error;
  }
}

export class Store {
  private closed=false;
  private tail:Promise<unknown>=Promise.resolve();
  private constructor(private state:State, private readonly path:string, private readonly handle:Awaited<ReturnType<typeof open>>){}
  static async connect(file:string,actors:unknown){
    const path=resolve(file);
    await mkdir(dirname(path),{recursive:true});
    const use=await open(path+'.lock','wx',0o600);
    try {
      await use.writeFile(String(process.pid));
      let state:State;
      try {
        state=parse(await readFile(path,'utf8'));
      } catch (error) {
        if (!enoent(error)) throw error;
        state=empty(actors);
        await persist(path,state);
      }
      return new Store(state,path,use);
    } catch (error) {
      await use.close();
      await unlink(path+'.lock');
      throw error;
    }
  }
  view(){
    return structuredClone(this.state);
  }
  actor(state:State,key:string){
    const actor=state.actors.find(a=>a.id===key);
    requireThat(actor,'actor','未知的本地操作人',403);
    return actor;
  }
  transact(actorId:string,keyValue:string,command:string,raw:unknown,atValue:string,
      mutate:(ctx:Context,raw:unknown)=>unknown){
    requireThat(!this.closed,'store-closed','存档服务正在退出',503);
    const key=id(keyValue);
    const request=digest(raw);
    const at=time(atValue);
    const operation=this.tail.then(async()=>{
      const actor=this.actor(this.state,actorId);
      const prior=this.state.replays.find(v=>v.actor===actorId&&v.key===key);
      if (prior){
        requireThat(prior.command===command&&prior.request===request,'idempotency-conflict',
          '同一操作编号对应了不同内容',409);
        return {replayed:true,result:structuredClone(prior.result)};
      }
      const next=structuredClone(this.state);
      const result=mutate({state:next,actor,at},raw);
      next.revision++;
      const entity=raw&&typeof raw==='object'?String(
        Object.entries(raw).find(([k,v])=>['id','dataset','deposit','release','application'].includes(k)&&typeof v==='string')?.[1]??key
      ):key;
      const event={seq:next.revision,actor:actorId,event:command,entity,at,previous:next.audit.at(-1)?.hash??null};
      next.audit.push({...event,hash:digest(event)});
      if (command!=='download') next.replays.push({actor:actorId,key,command,request,result});
      checkState(next);
      await persist(this.path,next);
      this.state=next;
      return {replayed:false,result:structuredClone(result)};
    });
    this.tail=operation.catch(()=>undefined);
    return operation;
  }
  async close(){
    if (this.closed) return;
    this.closed=true;
    await this.tail;
    await this.handle.close();
    await unlink(this.path+'.lock');
  }
}
