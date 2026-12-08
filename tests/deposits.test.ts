import test from 'node:test';
import assert from 'node:assert/strict';
import {baseline,controlled,file,openPolicy,sandbox,actors} from './fixtures.js';
import {RuleError} from '../src/common.js';
import {Store} from '../src/storage/store.js';
import {readFile,writeFile} from 'node:fs/promises';

test('所有者、初核和复核按照顺序走到发布，目录只列已发布版本',()=>sandbox(async desk=>{
  await desk.dataset();
  await desk.draft();
  assert.equal(desk.read('catalog','chen',{}).total,0);
  const d=await desk.write('submit','lin',{deposit:'d1'});
  assert.equal(desk.read('inbox','fang',{}).total,1);
  assert.equal(desk.read('inbox','sun',{}).total,0);
  const args={deposit:'d1',seal:d.seal,decision:'pass',reason:'合成材料完整'};
  await assert.rejects(desk.write('verdict','sun',args),(e:RuleError)=>e.code==='review-order');
  await assert.rejects(desk.write('publish','fang',{id:'v1',deposit:'d1',seal:d.seal}),
    (e:RuleError)=>e.code==='publish-review');
  await desk.write('verdict','fang',args);
  assert.equal(desk.read('inbox','fang',{}).total,0);
  assert.equal(desk.read('inbox','sun',{}).items[0].seal,d.seal);
  await desk.write('verdict','sun',args);
  const complete=await desk.write('publish','fang',{id:'v1',deposit:'d1',seal:d.seal});
  assert.equal(complete.state,'current');
  const publicPage=desk.read('catalog','chen',{});
  assert.equal(publicPage.total,1);
  assert.equal(publicPage.items[0].id,'v1');
  assert.ok(!JSON.stringify(publicPage).includes('base64'));
  assert.throws(()=>desk.read('deposit','chen',{id:'d1'}),(e:RuleError)=>e.code==='deposit-view');
}));
test('退回、修改、重新提交绑定新封存摘要并保留原审阅意见',()=>sandbox(async desk=>{
  await desk.dataset();
  await desk.draft();
  const earlier=await desk.write('submit','lin',{deposit:'d1'});
  await desk.write('verdict','fang',{deposit:'d1',seal:earlier.seal,decision:'return',reason:'需要补一下方法定义'});
  await assert.rejects(desk.write('submit','lin',{deposit:'d1'}),(e:RuleError)=>e.code==='needs-amendment');
  await desk.write('amend','lin',{deposit:'d1',summary:'已经补上定义',policy:openPolicy,artifacts:baseline(true)});
  const newer=await desk.write('submit','lin',{deposit:'d1'});
  assert.notEqual(newer.seal,earlier.seal);
  await assert.rejects(desk.write('verdict','fang',{deposit:'d1',seal:earlier.seal,decision:'pass',reason:'读的是旧稿'}),
    (e:RuleError)=>e.code==='review-version');
  await desk.write('verdict','fang',{deposit:'d1',seal:newer.seal,decision:'pass',reason:'三份材料均已核对'});
  const history=desk.read('deposit-history','lin',{dataset:'samples'});
  assert.equal(history.items[0].version,1);
  assert.equal(history.items[0].reviews.length,2);
  assert.equal(history.items[0].reviews[0].reviews[0].decision,'return');
  assert.equal(history.items[0].reviews[1].seal,newer.seal);
}));
test('提交者不能代替资料员，复核岗位只有初核通过后才能读材料正文',()=>sandbox(async desk=>{
  await desk.dataset();
  await assert.rejects(desk.draft('foreign',openPolicy,null,'samples',baseline(),'qi'),
    (e:RuleError)=>e.code==='owner');
  await desk.draft();
  const d=await desk.write('submit','lin',{deposit:'d1'});
  const request={deposit:'d1',seal:d.seal,file:'methods'};
  assert.throws(()=>desk.read('review-file','chen',request),(e:RuleError)=>e.code==='inspection-role');
  assert.throws(()=>desk.read('review-file','sun',request),(e:RuleError)=>e.code==='inspection-order');
  await assert.rejects(desk.write('verdict','lin',{deposit:'d1',seal:d.seal,decision:'pass',reason:'自核'}),
    (e:RuleError)=>e.code==='review-role');
  await desk.write('verdict','fang',{deposit:'d1',seal:d.seal,decision:'pass',reason:'初步完备'});
  const visible=desk.read('review-file','sun',request);
  assert.equal(visible.file.sha256,baseline()[1].sha256);
  assert.equal(visible.deposit,'d1');
}));
test('校验入库材料的大小、摘要、类型和提交时最低种类',()=>sandbox(async desk=>{
  await desk.dataset();
  const bad=baseline();
  bad[0].size++;
  await assert.rejects(desk.draft('d1',openPolicy,null,'samples',bad),(e:RuleError)=>e.code==='file-digest');
  const wrong=baseline();
  wrong[0].name='../bad.csv';
  await assert.rejects(desk.draft('d1',openPolicy,null,'samples',wrong),(e:RuleError)=>e.code==='name');
  await desk.draft('d1',openPolicy,null,'samples',[baseline()[0]]);
  const prev=desk.store.view().revision;
  await assert.rejects(desk.write('submit','lin',{deposit:'d1'}),(e:RuleError)=>e.code==='protocol');
  assert.equal(desk.store.view().revision,prev);
  assert.equal(desk.read('deposit','lin',{id:'d1'}).status,'draft');
}));
test('字段核对报告按实际数据表和 JSON 材料给出缺项',()=>sandbox(async desk=>{
  await desk.dataset();
  const csv=file('observations','measurements','text/csv','"zone,unit",run,value\nA,1,15\nB,2\n');
  const json=file('labels','dictionary','application/json','[{"key":"zone","name":"样带"},{"key":"run"}]');
  await desk.draft('d1',openPolicy,null,'samples',[csv,baseline()[1],json]);
  const d=await desk.write('submit','lin',{deposit:'d1'});
  const details=desk.read('profile-files','fang',{deposit:'d1',only:'table'});
  assert.equal(details.files.length,1);
  assert.equal(details.files[0].result.kind,'table');
  assert.match(JSON.stringify(details.files[0]),/zone,unit/);
  const specs=desk.read('check-specification','fang',{deposit:'d1',seal:d.seal,specs:[
    {file:'observations',required:['zone,unit','run']},{file:'labels',required:['key','name']}
  ]});
  assert.equal(specs.valid,false);
  assert.equal(specs.files[0].nonconforming,1);
  assert.equal(specs.files[1].partial?.[0].key,'name');
}));
test('幂等重放和并发新建只提交一份持久记录',()=>sandbox(async desk=>{
  const raw={id:'samples',title:'溪岸',description:'观察采样点',tags:[]};
  const both=await Promise.all([
    desk.execute('dataset','lin',raw,'same-key'),desk.execute('dataset','lin',raw,'same-key')
  ]);
  assert.deepEqual(both.map(v=>v.replayed),[false,true]);
  assert.equal(desk.store.view().datasets.length,1);
  assert.equal(desk.store.view().revision,1);
  await assert.rejects(desk.execute('dataset','lin',{...raw,title:'另一名称'},'same-key'),
    (e:RuleError)=>e.code==='idempotency-conflict');
  await assert.rejects(Store.connect(desk.path,actors),(error:NodeJS.ErrnoException)=>error.code==='EEXIST');
  await desk.store.close();
  desk.store=await Store.connect(desk.path,actors);
  assert.equal((await desk.execute('dataset','lin',raw,'same-key')).replayed,true);
  assert.equal(desk.read('verify-state','fang',{}).totals.datasets,1);
}));
test('状态篡改会在载入时报错，曾经写入的数据不会被初始化覆盖',()=>sandbox(async desk=>{
  await desk.dataset();
  const old=await readFile(desk.path,'utf8');
  await desk.store.close();
  const edited=JSON.parse(old);
  edited.value.datasets[0].title='不应接受的改写';
  await writeFile(desk.path,JSON.stringify(edited),'utf8');
  await assert.rejects(Store.connect(desk.path,actors),(e:RuleError)=>e.code==='store-integrity');
  assert.match(await readFile(desk.path,'utf8'),/不应接受的改写/);
  await writeFile(desk.path,old,'utf8');
  desk.store=await Store.connect(desk.path,actors);
  assert.equal(desk.store.view().datasets.length,1);
}));
