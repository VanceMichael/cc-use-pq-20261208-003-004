import test from 'node:test';
import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import {once} from 'node:events';
import {application} from '../src/http/server.js';
import {verifier} from '../src/http/auth.js';
import {byteHash} from '../src/common.js';
import {actors,sandbox} from './fixtures.js';

test('提供凭据时 HTTP 校验操作人身份并给出一致的出错响应',()=>sandbox(async desk=>{
  const localToken='synthetic-only-token-for-test-';
  const digests=actors.map(row=>({id:row.id,digest:byteHash(Buffer.from(localToken+row.id))}));
  const server=application(desk.store,()=>desk.at,verifier(digests,desk.store.view().actors));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  try {
    const route=await fetch(address+'/api');
    assert.equal(route.status,200);
    assert.ok((await route.json()).web.query.operations.includes('audit'));
    const query=(token?:string,actor='fang',value='{}',media='application/json')=>fetch(address+'/api/read/audit',{
      method:'POST',headers:{'content-type':media,'x-actor':actor,...(token?{Authorization:'Bearer '+token}:{})},body:value
    });
    const missing=await query();
    assert.equal(missing.status,401);
    assert.equal((await missing.json()).error,'actor-credentials');
    assert.equal((await query(localToken+'chen')).status,401);
    assert.equal((await query(localToken+'chen','chen')).status,403);
    assert.equal((await query(localToken+'fang')).status,200);
    assert.equal((await query(localToken+'fang','fang','{')).status,400);
    assert.equal((await query(localToken+'fang','fang','{}','text/plain')).status,415);
  } finally {
    const stopped=once(server,'close');
    server.close();
    await stopped;
  }
}));
