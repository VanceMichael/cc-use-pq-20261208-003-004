import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/storage/store.js';
import {byteHash} from '../src/common.js';
import type {Attachment,Policy} from '../src/model.js';
import {writes,reads} from '../src/http/routes.js';

const NOW='2026-12-08T02:00:00.000Z';
export const actors=[
  {id:'lin',role:'researcher',team:'river'},
  {id:'qi',role:'researcher',team:'park'},
  {id:'fang',role:'curator',team:'library'},
  {id:'sun',role:'reviewer',team:'methods'},
  {id:'chen',role:'reader',team:'college'},
  {id:'lu',role:'reader',team:'college'}
];
export function file(id:string,kind:Attachment['kind'],media:Attachment['media'],body:string,name?:string){
  const content=Buffer.from(body);
  return {id,kind,media,name:name??id+'.txt',base64:content.toString('base64'),size:content.length,sha256:byteHash(content)};
}
export function baseline(extra=false){
  const files=[
    file('observations','measurements','text/csv','zone,run,value\nA,1,15\nA,2,16\n','observations.csv'),
    file('methods','protocol','text/plain','合成观察记录。用于验证研究资料的存档流程。')
  ];
  if (extra) files.push(file('headings','dictionary','application/json','[{"key":"zone","name":"样带"}]','headings.json'));
  return files;
}
export const openPolicy:Policy={access:'open',license:'CC-BY',publicAfter:null,purposes:[]};
export const controlled:Policy={access:'approval',license:'internal-review',publicAfter:null,purposes:['replication','teaching']};
export async function sandbox(action:(s:Desk)=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'field-deposit-'));
  const path=join(dir,'state.json');
  const desk=new Desk(await Store.connect(path,actors),path);
  try {
    await action(desk);
  } finally {
    await desk.store.close();
    await rm(dir,{recursive:true,force:true});
  }
}
export class Desk{
  private step=0;
  at=NOW;
  constructor(public store:Store,readonly path:string){}
  async execute<K extends keyof typeof writes>(action:K,actor:string,value:unknown,key='action-'+(++this.step)){
    return await this.store.transact(actor,key,action,value,this.at,writes[action]) as {
      replayed:boolean;result:ReturnType<typeof writes[K]>
    };
  }
  async write<K extends keyof typeof writes>(action:K,actor:string,value:unknown,key?:string){
    return (await this.execute(action,actor,value,key)).result;
  }
  read<K extends keyof typeof reads>(action:K,actor:string,value:unknown){
    const state=this.store.view();
    return reads[action]({state,actor:this.store.actor(state,actor),at:this.at},value) as ReturnType<typeof reads[K]>;
  }
  async dataset(id='samples',owner='lin'){
    return this.write('dataset',owner,{id,title:'溪岸观察记录 '+id,description:'用于验证的合成观察记录',tags:['city','water']});
  }
  async draft(id='d1',selected=openPolicy,previous:string|null=null,dataset='samples',attach=baseline(),owner='lin'){
    return this.write('deposit',owner,{id,dataset,previous,summary:'记录观察点和测量方法',policy:selected,artifacts:attach});
  }
  async review(id='d1',owner='lin'){
    const entry=await this.write('submit',owner,{deposit:id});
    const args={deposit:id,seal:entry.seal,decision:'pass',reason:'范围、原始记录及方法说明齐全'};
    await this.write('verdict','fang',args);
    await this.write('verdict','sun',args);
    return entry.seal;
  }
  async release(id='edition-one',which=openPolicy,previous:string|null=null,dataset='samples',attach=baseline(),owner='lin'){
    if (previous===null) await this.dataset(dataset,owner);
    const deposit='draft-'+id;
    await this.draft(deposit,which,previous,dataset,attach,owner);
    const seal=await this.review(deposit,owner);
    return this.write('publish','fang',{id,deposit,seal});
  }
  async permission(release='edition-one',files=['observations'],id='application-one',purpose='replication'){
    await this.write('apply','chen',{release,artifacts:files,id,purpose,statement:'复查报告里的样带记录及测量过程'});
    return this.write('decide','sun',{application:id,decision:'approved',reason:'符合许可用途',expiry:'2026-12-28T02:00:00.000Z'});
  }
}
