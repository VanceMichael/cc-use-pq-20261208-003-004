import {byId,compare,digest,fields,id,integer,list,option,requireThat,sha,text,unique} from '../common.js';
import type {Dataset,Release,State} from '../model.js';
import {accessLabel,source} from './publication.js';
import {manifest} from '../deposit/material.js';

function listed(state:State,dataset:Dataset,row:Release,at:string){
  const deposit=source(state,row);
  return {
    id:row.id,dataset:dataset.id,title:dataset.title,description:dataset.description,summary:deposit.summary,
    tags:dataset.tags,published:row.published,status:row.status,license:deposit.policy.license,
    access:accessLabel(deposit,at),publicAfter:deposit.policy.publicAfter,
    materials:row.status==='withdrawn'?[]:manifest(deposit)
  };
}

export function cite(state:State,key:string,at:string){
  const row=byId(state.releases,id(key),'发布记录');
  const data=byId(state.datasets,row.dataset,'资料集');
  const published=listed(state,data,row,at);
  const versions=state.releases.filter(item=>item.dataset===data.id).map(v=>({
    id:v.id,published:v.published,status:v.status
  }));
  return {...published,proof:row.seal,withdrawn:row.withdrawn,
    replacing:versions.find(item=>item.status==='current'&&item.id!==key)?.id??null,
    versions};
}

export function browse(state:State,raw:unknown,at:string){
  const q=fields(raw,[],['contains','tags','access','size','cursor']);
  const query={contains:q.contains===undefined?'':text(q.contains,90).toLowerCase(),
    tags:unique(list(q.tags??[],0,12,tag=>text(tag,32)),v=>v).sort(),
    access:option(q.access??'all',['all','open','approval','embargo'])};
  const size=integer(q.size??25,1,200);
  const own=new Map(state.datasets.map(v=>[v.id,v]));
  const rows=state.releases.filter(r=>r.status==='current').map(row=>listed(state,own.get(row.dataset)!,row,at))
    .filter(row=>(!query.contains||[row.title,row.description,row.summary].join(' ').toLowerCase().includes(query.contains))&&
      query.tags.every(v=>row.tags.includes(v))&&(query.access==='all'||query.access===row.access))
    .sort((a,b)=>compare(b.published,a.published)||compare(a.id,b.id));
  const stamp=digest({query,rows:rows.map(v=>[v.id,v.access])});
  let start=0;
  if (q.cursor!==undefined){
    const value=fields(q.cursor,['stamp','after']);
    requireThat(sha(value.stamp)===stamp,'catalog-changed','目录已变化，请从第一页重新查看',409);
    start=rows.findIndex(row=>row.id===id(value.after))+1;
    requireThat(start>0,'cursor','上一页引用无效');
  }
  const picked=rows.slice(start,start+size);
  return {total:rows.length,items:picked,cursor:start+picked.length<rows.length?
    {stamp,after:picked.at(-1)!.id}:null};
}
