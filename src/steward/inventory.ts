import {byId,byteHash,bytes,compare,digest,fields,id,integer,option,requireThat} from '../common.js';
import type {Actor,Deposit,Release,State} from '../model.js';

function aggregate(rows:Deposit[]){
  const items=new Map<string,{uses:number;bytes:number;types:Set<string>}>();
  let materialBytes=0;
  for (const record of rows){
    for (const row of record.artifacts){
      const item=items.get(row.sha256)??{uses:0,bytes:row.size,types:new Set()};
      item.uses++;
      item.types.add(row.kind);
      items.set(row.sha256,item);
      materialBytes+=row.size;
    }
  }
  return {
    uniqueMaterials:items.size,materialBytes,
    uniqueBytes:[...items.values()].reduce((a,v)=>a+v.bytes,0),
    repeated:[...items].filter(([,v])=>v.uses>1).sort(([a],[b])=>compare(a,b))
      .map(([sha256,v])=>({sha256,uses:v.uses,bytes:v.bytes,types:[...v.types].sort(compare)}))
  };
}
function pick(rows:Release[],scope:string){
  if (scope==='all') return rows;
  return rows.filter(row=>row.status===scope);
}
export function inventory(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,[],['scope','team','size']);
  requireThat(actor.role==='curator','inventory-role','仅管理员可查看库房材料存放情况',403);
  const scope=option(q.scope??'all',['all','current','superseded','withdrawn']);
  const max=integer(q.size??50,1,200);
  const team=q.team===undefined?null:id(q.team);
  const allowed=new Set(state.datasets.filter(d=>team===null||d.team===team).map(row=>row.id));
  const selections=pick(state.releases.filter(row=>allowed.has(row.dataset)),scope);
  const choice=new Set(selections.map(row=>row.deposit));
  const records=state.deposits.filter(row=>choice.has(row.id));
  const {repeated,...stats}=aggregate(records);
  return {scope,team,versions:selections.length,...stats,repeatedCount:repeated.length,repeated:repeated.slice(0,max)};
}
export function occurrence(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['release']);
  const current=byId(state.releases,id(q.release),'发布版本');
  const owner=byId(state.datasets,current.dataset,'资料集');
  requireThat(actor.role==='curator'||actor.id===owner.owner,'inventory-role','仅管理员或所有者可查看材料使用',403);
  const focus=byId(state.deposits,current.deposit,'存档资料');
  const sources=state.releases.filter(row=>row.dataset===current.dataset);
  const result=focus.artifacts.map(item=>{
    const reused=state.deposits.filter(row=>row.dataset===current.dataset&&
      row.artifacts.some(file=>file.sha256===item.sha256)).map(v=>v.id);
    const check=byteHash(bytes(item.base64))===item.sha256;
    return {id:item.id,sha256:item.sha256,size:item.size,verified:check,
      versions:sources.filter(row=>reused.includes(row.deposit)).map(row=>({release:row.id,status:row.status}))};
  });
  return {release:current.id,items:result,stamp:digest(result)};
}
