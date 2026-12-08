import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Store} from './storage/store.js';
import {application} from './http/server.js';
import {integer} from './common.js';

import {verifier} from './http/auth.js';

async function start(){
  const path=resolve(process.env.DEPOSIT_STATE??'work/deposit.json');
  const setup=resolve(process.env.DEPOSIT_ACTORS??'sample/actors.json');
  const data=JSON.parse(await readFile(setup,'utf8')) as unknown;
  const port=integer(Number(process.env.PORT??'4175'),0,65535);
  const store=await Store.connect(path,data);
  const credentialFile=process.env.DEPOSIT_CREDENTIALS;
  let authenticate;
  try {
    if (credentialFile){
      authenticate=verifier(JSON.parse(await readFile(resolve(credentialFile),'utf8')),store.view().actors);
    }
  } catch(error){
    await store.close();
    throw error;
  }
  const server=application(store,undefined,authenticate);
  server.once('error',async error=>{
    console.error(error.message);
    await store.close();
    process.exitCode=1;
  });
  server.listen(port,'127.0.0.1',()=>{
    const address=server.address();
    console.log(JSON.stringify({service:'field-data-deposit',port:typeof address==='object'?address?.port:port}));
  });
  function stop(){
    server.close(error=>{
      store.close().then(()=>{if(error) process.exitCode=1;}).catch(failed=>{
        console.error(failed.message);
        process.exitCode=1;
      });
    });
  }
  let closing=false;
  for (const signal of ['SIGINT','SIGTERM'] as const){
    process.once(signal,()=>{
      if (closing) return;
      closing=true;
      stop();
    });
  }
}
start().catch(error=>{
  console.error(error instanceof Error?error.message:String(error));
  process.exitCode=1;
});
