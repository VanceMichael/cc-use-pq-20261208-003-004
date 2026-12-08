import test from 'node:test';
import assert from 'node:assert/strict';
import {baseline,controlled,file,openPolicy,sandbox} from './fixtures.js';
import {RuleError} from '../src/common.js';

test('禁发日期到达之前可以引用但无法下载，到点后同一版本可用',()=>sandbox(async desk=>{
  const start='2026-12-11T12:00:00.000Z';
  const record=await desk.release('v1',{...openPolicy,publicAfter:start});
  const guide=desk.read('access-guide','chen',{release:'v1'});
  assert.equal(record.access,'embargo');
  assert.equal(guide.artifacts[0].available,false);
  assert.equal(desk.read('soon','chen',{through:start}).items[0].expected,start);
  await assert.rejects(desk.write('download','chen',{release:'v1',artifact:'observations'}),
    (e:RuleError)=>e.code==='permission');
  desk.at=start;
  const item=await desk.write('download','chen',{release:'v1',artifact:'observations'});
  assert.equal(item.file.sha256,baseline()[0].sha256);
  assert.equal(item.receipt.permission,null);
  assert.equal(desk.read('license-view','chen',{releases:['v1']}).summary.allShareable,true);
  assert.equal(desk.read('verify-reads','chen',{receipts:[{id:item.receipt.id,sha256:item.file.sha256}]}).valid,true);
}));
test('许可证只允许所批准的目的、本人以及指定文件',()=>sandbox(async desk=>{
  await desk.release('v1',controlled);
  await assert.rejects(desk.write('apply','chen',{id:'bad',release:'v1',artifacts:['observations'],
    purpose:'method-study',statement:'不在范围'}),(e:RuleError)=>e.code==='purpose');
  const permitted=await desk.permission('v1');
  const use=await desk.write('download','chen',{release:'v1',artifact:'observations'});
  assert.equal(use.receipt.permission,permitted.id);
  await assert.rejects(desk.write('download','lu',{release:'v1',artifact:'observations'}),
    (e:RuleError)=>e.code==='permission');
  await assert.rejects(desk.write('download','chen',{release:'v1',artifact:'methods'}),
    (e:RuleError)=>e.code==='permission');
  const future=desk.read('access-plan','chen',{purpose:'replication',until:'2026-12-30T00:00:00.000Z',
    references:[{release:'v1',artifacts:['observations']}]});
  assert.equal(future.items[0].files[0].projection,'needs-application');
  assert.equal(desk.read('access-guide','lu',{release:'v1'}).artifacts.some(v=>v.available),false);
  desk.at='2026-12-28T02:00:00.000Z';
  await assert.rejects(desk.write('download','chen',{release:'v1',artifact:'observations'}),
    (e:RuleError)=>e.code==='permission');
}));
test('新版不继承旧版授权，撤下使旧版不可下载但保留记录',()=>sandbox(async desk=>{
  const before=await desk.release('v1',controlled);
  await desk.permission('v1');
  const old=await desk.write('download','chen',{release:'v1',artifact:'observations'});
  desk.at='2026-12-09T00:00:00.000Z';
  const current=await desk.release('v2',controlled,'v1','samples',baseline(true));
  assert.notEqual(current.seal,before.seal);
  assert.equal(desk.read('cite','chen',{id:'v1'}).status,'superseded');
  assert.equal(desk.read('cite','chen',{id:'v1'}).replacing,'v2');
  await assert.rejects(desk.write('download','chen',{release:'v2',artifact:'observations'}),
    (e:RuleError)=>e.code==='permission');
  assert.equal((await desk.write('download','chen',{release:'v1',artifact:'observations'})).file.sha256,old.file.sha256);
  const changed=desk.read('compare','chen',{before:'v1',after:'v2'});
  assert.deepEqual(changed.changes.map(v=>[v.id,v.reason]),[['headings','added']]);
  const off=await desk.write('withdraw','fang',{release:'v1',reason:'旧稿存在公开问题'});
  assert.deepEqual(off.invalidated,['application-one']);
  assert.equal(desk.read('cite','chen',{id:'v1'}).materials.length,0);
  await assert.rejects(desk.write('download','chen',{release:'v1',artifact:'observations'}),
    (e:RuleError)=>e.code==='unavailable');
  const past=desk.read('verify-reads','chen',{receipts:[{id:old.receipt.id,sha256:old.file.sha256}]});
  assert.equal(past.items[0].currentStatus,'withdrawn');
  assert.equal(past.valid,true);
}));
test('公开清单的文件读取校验能分别报告少文件、额外文件和错误数据',()=>sandbox(async desk=>{
  const complete=await desk.release('v1');
  const samples=baseline();
  const check={release:'v1',seal:complete.seal,items:samples.map(row=>({id:row.id,sha256:row.sha256}))};
  assert.equal(desk.read('manifest','lu',check).valid,true);
  const mixed=desk.read('manifest','lu',{...check,items:[
    {id:'observations',sha256:'0'.repeat(64)},{id:'other',sha256:'0'.repeat(64)}
  ]});
  assert.deepEqual(mixed.changed,['observations']);
  assert.deepEqual(mixed.missing,['methods']);
  assert.deepEqual(mixed.extra,['other']);
  assert.equal(mixed.sealMatches,true);
}));
test('改稿不能跳过最新版本，下载回执统计只向适用角色开放',()=>sandbox(async desk=>{
  await desk.release('v1');
  await assert.rejects(desk.draft('old',openPolicy,null),(e:RuleError)=>e.code==='predecessor');
  const revised=file('observations','measurements','text/csv','zone,run,value\nA,1,18\n','observations.csv');
  await desk.release('v2',openPolicy,'v1','samples',[revised,baseline()[1]]);
  await desk.write('download','chen',{release:'v2',artifact:'observations'});
  await desk.write('download','lu',{release:'v2',artifact:'methods'});
  assert.equal(desk.read('usage','lin',{release:'v2',day:'2026-12-08'}).reads,2);
  assert.throws(()=>desk.read('usage','lu',{release:'v2'}),(e:RuleError)=>e.code==='report-role');
  assert.equal(desk.read('receipts','lu',{release:'v2'}).total,1);
  const trace=desk.read('inventory','fang',{});
  assert.equal(trace.uniqueMaterials,3);
  assert.equal(trace.repeated[0].uses,2);
  const summary=desk.read('dashboard','lin',{dataset:'samples'});
  assert.equal(summary.versions[1].downloads,2);
}));
test('目录与发布事件的续页能检测其数据已经变化',()=>sandbox(async desk=>{
  await desk.release('v1');
  desk.at='2026-12-09T00:00:00.000Z';
  await desk.release('p1',openPolicy,null,'park',baseline(),'qi');
  const page=desk.read('catalog','chen',{size:1});
  const history=desk.read('changes-feed','chen',{size:1});
  assert.equal(page.items[0].id,'p1');
  assert.equal(desk.read('catalog','chen',{cursor:page.cursor}).items[0].id,'v1');
  assert.equal(history.items[0].release,'v1');
  desk.at='2026-12-10T00:00:00.000Z';
  await desk.write('withdraw','fang',{release:'v1',reason:'研究材料完成撤回'});
  assert.throws(()=>desk.read('catalog','chen',{cursor:page.cursor}),(e:RuleError)=>e.code==='catalog-changed');
  assert.throws(()=>desk.read('changes-feed','chen',{cursor:history.next}),(e:RuleError)=>e.code==='feed-changed');
  const current=desk.read('changes-feed','chen',{dataset:'samples'});
  assert.deepEqual(current.items.map(v=>v.type),['publication','withdrawal']);
}));
