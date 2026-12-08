import assert from 'node:assert/strict';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {baseline,controlled} from './fixtures.js';

async function listening(process:ChildProcessWithoutNullStreams){
  const timeout=AbortSignal.timeout(8000);
  const result=await Promise.race([
    once(process.stdout,'data',{signal:timeout}).then(([bytes])=>JSON.parse(String(bytes))),
    once(process,'exit',{signal:timeout}).then(([code])=>{throw Error('资料服务意外退出 '+code);})
  ]);
  return 'http://127.0.0.1:'+result.port;
}
async function scenario(base:string){
  let serial=0;
  async function invoke(kind:string,operation:string,actor:string,body:unknown,expect=200){
    const result=await fetch(base+'/api/'+kind+'/'+operation,{
      method:'POST',headers:{'Content-Type':'application/json','X-Actor':actor,'Idempotency-Key':'demo-'+(++serial)},
      body:JSON.stringify(body),signal:AbortSignal.timeout(5000)
    });
    const data=await result.json();
    assert.equal(result.status,expect,JSON.stringify(data));
    return data;
  }
  function query(op:string,who:string,data:unknown){
    return invoke('read',op,who,data).then(v=>v.result);
  }
  function change(op:string,who:string,data:unknown){
    return invoke('write',op,who,data).then(v=>v.result);
  }
  assert.equal((await fetch(base+'/health')).status,200);
  await change('dataset','lin',{id:'river',title:'河流观测资料',description:'纯合成记录',tags:['samples']});
  const draft=await change('deposit','lin',{id:'draft',dataset:'river',previous:null,summary:'测试两个观察点',
    policy:controlled,artifacts:baseline(true)});
  assert.equal(draft.status,'draft');
  assert.equal((await query('catalog','chen',{})).total,0);
  const entry=await change('submit','lin',{deposit:'draft'});
  const review={deposit:'draft',seal:entry.seal,decision:'pass',reason:'核对许可、观测和方法'};
  await change('verdict','fang',review);
  assert.equal((await query('inbox','sun',{})).items[0].id,'draft');
  await change('verdict','sun',review);
  const edition=await change('publish','fang',{deposit:'draft',id:'edition',seal:entry.seal});
  assert.equal(edition.state,'current');
  assert.equal((await query('catalog','chen',{})).items[0].id,'edition');
  const rejected=await invoke('write','download','chen',{release:'edition',artifact:'observations'},403);
  assert.equal(rejected.error,'permission');
  const selected=await change('apply','chen',{id:'approval',release:'edition',artifacts:['observations'],
    purpose:'replication',statement:'复核两条演示观察数据'});
  assert.equal(selected.status,'pending');
  await change('decide','sun',{application:'approval',decision:'approved',reason:'属于允许的验证用途',
    expiry:new Date(Date.now()+86400000).toISOString()});
  const downloaded=await change('download','chen',{release:'edition',artifact:'observations'});
  assert.equal(downloaded.receipt.permission,'approval');
  assert.equal(downloaded.file.sha256,baseline()[0].sha256);
  assert.equal((await query('verify-reads','chen',{receipts:[
    {id:downloaded.receipt.id,sha256:downloaded.file.sha256}
  ]})).valid,true);
  await change('withdraw','fang',{release:'edition',reason:'演示撤下资料'});
  assert.equal((await invoke('write','download','chen',{release:'edition',artifact:'observations'},410)).error,'unavailable');
  assert.equal((await query('cite','chen',{id:'edition'})).status,'withdrawn');
  assert.equal((await query('verify-state','fang',{})).totals.receipts,1);
  console.log(JSON.stringify({ok:true,edition:edition.id,verified:downloaded.file.sha256,withdrawn:true}));
}
const temp=await mkdtemp(join(tmpdir(),'field-deposit-acceptance-'));
const child=spawn(process.execPath,['dist/src/server.js'],{
  env:{...process.env,PORT:'0',DEPOSIT_STATE:join(temp,'state.json')},
  stdio:'pipe'
});
try {
  await scenario(await listening(child));
} finally {
  if (child.exitCode===null){
    const ended=once(child,'exit');
    child.kill('SIGTERM');
    await ended;
  }
  await rm(temp,{recursive:true,force:true});
}
