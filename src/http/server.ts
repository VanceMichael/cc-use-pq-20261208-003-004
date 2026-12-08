import {createServer,type IncomingMessage,type ServerResponse} from 'node:http';
import {RuleError,fields,id,requireThat} from '../common.js';
import {Store} from '../storage/store.js';
import {reads,writes} from './routes.js';

function respond(res:ServerResponse,status:number,value:unknown){
  const payload=Buffer.from(JSON.stringify(value),'utf8');
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':payload.length,
    'Cache-Control':'no-store'});
  res.end(payload);
}

async function payload(req:IncomingMessage){
  requireThat(req.headers['content-type']?.split(';')[0].trim()==='application/json',
    'media','需要 application/json',415);
  const max=4*1024*1024;
  const size=req.headers['content-length'];
  requireThat(size===undefined||Number(size)<=max,'request-size','请求内容过大',413);
  const chunks:Buffer[]=[];
  let received=0;
  for await (const chunk of req){
    const buffer=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    received+=buffer.length;
    requireThat(received<=max,'request-size','请求内容过大',413);
    chunks.push(buffer);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))) as unknown;
  } catch {
    throw new RuleError('json','请求不是合法的 UTF-8 JSON',400);
  }
}

function routeIndex(){
  return {
    service:'field-data-deposit',
    web:{
      query:{method:'POST',path:'/api/read/{operation}',operations:Object.keys(reads).sort()},
      change:{method:'POST',path:'/api/write/{operation}',operations:Object.keys(writes).sort()}
    },
    contentType:'application/json',
    requiredHeaders:{
      read:['X-Actor'],
      write:['X-Actor','Idempotency-Key'],
      authenticated:['Authorization']
    }
  };
}
function select(path:string){
  const match=/^\/api\/(write|read)\/([a-z-]+)$/.exec(path);
  requireThat(match,'route','找不到接口',404);
  return {mode:match[1],action:match[2]};
}

export function application(store:Store,clock=()=>new Date().toISOString(),authenticate?:(actor:string,token:string|undefined)=>void){
  return createServer((req,res)=>{
    const call=async()=>{
      const path=req.url??'';
      if (req.method==='GET'&&(path==='/health'||path==='/')){
        respond(res,200,{ok:true,service:'field-data-deposit'});
        return;
      }
      if (req.method==='GET'&&path==='/api'){
        respond(res,200,routeIndex());
        return;
      }
      const route=select(path);
      requireThat(req.method==='POST','method','此接口用 POST 提交 JSON',405);
      const data=await payload(req);
      const actor=id(req.headers['x-actor']);
      authenticate?.(actor,req.headers.authorization);
      const at=clock();
      if (route.mode==='read'){
        requireThat(Object.hasOwn(reads,route.action),'route','找不到操作',404);
        const state=store.view();
        const result=reads[route.action as keyof typeof reads]({state,actor:store.actor(state,actor),at},data);
        respond(res,200,{ok:true,result});
        return;
      }
      requireThat(Object.hasOwn(writes,route.action),'route','找不到操作',404);
      const token=id(req.headers['idempotency-key']);
      const result=await store.transact(actor,token,route.action,data,at,writes[route.action as keyof typeof writes]);
      respond(res,200,{ok:true,...result});
    };
    call().catch((error:unknown)=>{
      if (res.headersSent||res.destroyed) return;
      const known=error instanceof RuleError;
      respond(res,known?error.status:500,{ok:false,error:known?error.code:'internal',
        message:known?error.message:'操作未完成'});
    });
  });
}
