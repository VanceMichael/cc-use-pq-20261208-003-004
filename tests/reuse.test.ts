import test from 'node:test';
import assert from 'node:assert/strict';
import {baseline,controlled,openPolicy,sandbox} from './fixtures.js';
import {RuleError} from '../src/common.js';

test('面向再验证的引用清单只使用用途匹配的授权，回查明确受限材料',()=>sandbox(async desk=>{
  await desk.release('r1',controlled);
  const reference={release:'r1',artifacts:['observations'],context:'验证观察报告的两条样本'};
  const saved=await desk.write('set-list','chen',{id:'mine',title:'研究引用',purpose:'replication',
    citations:[reference],expected:null});
  const plan={id:'export-one',list:'mine',expected:saved.version};
  assert.equal(desk.read('reading-list','chen',{id:'mine'}).usable,false);
  await desk.permission('r1',['observations'],'other','teaching');
  await assert.rejects(desk.write('freeze-list','chen',plan),(e:RuleError)=>e.code==='reuse-scope');
  await desk.permission('r1',['observations'],'same','replication');
  const file=await desk.write('freeze-list','chen',plan);
  assert.equal(file.citations[0].release,'r1');
  assert.equal(desk.read('archived-list','chen',{id:'export-one'}).data.seal,file.seal);
  assert.throws(()=>desk.read('reading-list','lu',{id:'mine'}),(e:RuleError)=>e.code==='list-owner');
}));
test('引用目录可以稳定回查旧证据，撤回后报告哪些资料已不可用',()=>sandbox(async desk=>{
  await desk.release('v1');
  const key='mine';
  const reference={release:'v1',artifacts:['observations'],context:'第一批观察'};
  const list=await desk.write('set-list','chen',{id:key,title:'查阅',purpose:'replication',
    citations:[reference],expected:null});
  await desk.write('freeze-list','chen',{id:'cit-v1',list:key,expected:list.version});
  await desk.release('v2',openPolicy,'v1');
  await desk.write('withdraw','fang',{release:'v1',reason:'历史材料撤下'});
  const frozen=desk.read('archived-list','chen',{id:'cit-v1'});
  assert.equal(frozen.later[0].status,'withdrawn');
  assert.equal(frozen.data.citations[0].context,'第一批观察');
  const report=desk.read('coverage-of','chen',{export:'cit-v1',purpose:'replication',
    targets:[{dataset:'samples',kinds:['measurements'],editions:1}]});
  assert.equal(report.met,false);
  assert.equal(report.rows[0].wanted[0].suggestions[0].release,'v2');
  const updated=await desk.write('set-list','chen',{id:key,title:'查阅',purpose:'replication',
    citations:[{...reference,release:'v2'}],expected:list.version});
  await desk.write('freeze-list','chen',{id:'cit-v2',list:key,expected:updated.version});
  const delta=desk.read('list-changes','chen',{before:'cit-v1',after:'cit-v2'});
  assert.deepEqual(delta.amendment.map(v=>v.change),['removed','added']);
}));
test('来源关系不允许派生回路并在其中版本撤回后隐藏相应关系',()=>sandbox(async desk=>{
  await desk.release('a');
  await desk.release('b',openPolicy,null,'another',baseline(),'qi');
  const row={id:'edge',from:'b',to:'a',kind:'derived-from',explanation:'第二批记录在同一观察规程基础上制作'};
  await desk.write('relate','qi',row);
  assert.equal(desk.read('sources-of','chen',{release:'b'}).layers[0].added[0],'a');
  await assert.rejects(desk.write('relate','lin',{...row,id:'circle',from:'a',to:'b'}),
    (e:RuleError)=>e.code==='lineage-cycle');
  const inverse=desk.read('relations','chen',{release:'a',direction:'used-by'});
  assert.equal(inverse.items[0].row.author,'qi');
  await desk.write('withdraw','fang',{release:'a',reason:'撤下资料'});
  assert.equal(desk.read('relations','chen',{release:'b'}).total,0);
  assert.equal(desk.read('version-references','fang',{release:'a',kind:'relations'}).total,1);
}));
test('纠错接手需要当前记录，其他人不能替接手者完结',()=>sandbox(async desk=>{
  await desk.release('v1');
  await desk.write('report-issue','chen',{id:'issue',release:'v1',artifact:'observations',category:'material',notes:'希望补充单位来源'});
  const initial=desk.read('issues','fang',{}).items[0];
  const current=await desk.write('decide-issue','fang',{issue:'issue',expected:initial.version,step:'triaged',note:'核对材料说明'});
  assert.equal(current.item.steward,'fang');
  assert.equal(desk.read('issues','lu',{}).total,0);
  await assert.rejects(desk.write('decide-issue','fang',{issue:'issue',expected:initial.version,step:'resolved',note:'使用旧版本'}),
    (e:RuleError)=>e.code==='issue-changed');
  await assert.rejects(desk.write('decide-issue','sun',{issue:'issue',expected:current.version,step:'resolved',note:'另一个岗位'}),
    (e:RuleError)=>e.code==='issue-state');
  const finished=await desk.write('decide-issue','fang',{issue:'issue',expected:current.version,step:'resolved',note:'确认改稿并完成复核'});
  assert.equal(finished.item.status,'resolved');
  assert.equal(desk.read('unanswered','fang',{release:'v1'}).outstanding,0);
}));
test('引用条目输出登记编号，撤下会在当前引文里显示状态',()=>sandbox(async desk=>{
  await desk.release('v1');
  const input={releases:['v1'],format:'plain'};
  const reference=desk.read('bibliography','lu',input);
  assert.match(String(reference.rendered),/资料标识 v1/);
  assert.equal(desk.read('verify-bibliography','lu',{...input,proof:reference.proof}).same,true);
  await desk.write('withdraw','fang',{release:'v1',reason:'不再公开'});
  assert.equal(desk.read('verify-bibliography','lu',{...input,proof:reference.proof}).same,false);
  assert.match(String(desk.read('bibliography','lu',input).rendered),/资料已撤下/);
  const act=desk.read('activity','fang',{from:'2026-12-08',through:'2026-12-09'});
  assert.deepEqual([act.summary.published,act.summary.withdrawn],[1,1]);
}));
