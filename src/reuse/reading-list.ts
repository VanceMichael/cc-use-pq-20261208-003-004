import {byId,compare,digest,fields,id,list,option,requireThat,sha,text,unique} from '../common.js';
import {purposes,type Actor,type Citation,type ReadingList,type State} from '../model.js';
import {accessLabel,source} from '../release/publication.js';
import {effectiveGrant} from '../access/applications.js';

type Context={state:State;actor:Actor;at:string};
function citation(state:State,raw:unknown):Citation{
  const q=fields(raw,['release','artifacts','context']);
  const release=byId(state.releases,id(q.release),'发布版本');
  requireThat(release.status!=='withdrawn','citation-withdrawn','无法收录已撤下的发布',410);
  const bank=new Set(source(state,release).artifacts.map(row=>row.id));
  const artifacts=unique(list(q.artifacts,1,25,id),v=>v).sort(compare);
  requireThat(artifacts.every(v=>bank.has(v)),'citation-scope','清单含未登记的材料');
  return {release:release.id,dataset:release.dataset,seal:release.seal,artifacts,context:text(q.context,600)};
}
export function editingIdentity(row:ReadingList){
  return digest(row);
}
function canEdit(row:ReadingList,actor:Actor){
  requireThat(row.creator===actor.id,'list-owner','此引用清单不属于当前用户',403);
}
export function setList(ctx:Context,raw:unknown){
  const q=fields(raw,['id','title','purpose','citations','expected']);
  const name=id(q.id);
  const exists=ctx.state.lists.find(v=>v.id===name);
  if (exists){
    canEdit(exists,ctx.actor);
    requireThat(editingIdentity(exists)===sha(q.expected),'list-changed','清单已更改，请先读取新版',409);
  } else {
    requireThat(q.expected===null,'list-changed','只能使用空基准新建清单',409);
  }
  const references=unique(list(q.citations,1,100,raw=>citation(ctx.state,raw)),row=>row.release);
  const content:ReadingList={
    id:name,creator:ctx.actor.id,title:text(q.title),purpose:option(q.purpose,purposes),citations:references,updated:ctx.at
  };
  if (exists) Object.assign(exists,content);
  else ctx.state.lists.push(content);
  return {id:name,version:editingIdentity(content),items:references.length,updated:content.updated};
}

export function readiness(state:State,actor:Actor,row:ReadingList,at:string){
  return row.citations.map(item=>{
    const release=byId(state.releases,item.release,'发布版本');
    if (release.status==='withdrawn'){
      return {release:item.release,state:'withdrawn',artifacts:[],substitute:null};
    }
    const d=source(state,release);
    const access=accessLabel(d,at);
    const artifacts=item.artifacts.map(v=>{
      const grant=effectiveGrant(state,release,actor,v,at,row.purpose);
      const allowed=access==='open'||grant?.purpose===row.purpose;
      return {id:v,usable:allowed,reason:access==='open'?'open':allowed?'granted':access==='embargo'?'embargo':'restricted'};
    });
    const substitute=state.releases.find(v=>v.dataset===item.dataset&&v.status==='current'&&v.id!==item.release);
    return {release:item.release,state:release.status,artifacts,substitute:substitute?.id??null};
  });
}
export function readList(state:State,actor:Actor,raw:unknown,at:string){
  const q=fields(raw,['id']);
  const row=byId(state.lists,id(q.id),'引用清单');
  canEdit(row,actor);
  const access=readiness(state,actor,row,at);
  return {list:row,version:editingIdentity(row),access,
    usable:access.every(v=>v.state!=='withdrawn'&&v.artifacts.every(x=>x.usable))};
}
export function myLists(state:State,actor:Actor){
  const lists=state.lists.filter(v=>v.creator===actor.id).map(row=>({
    id:row.id,title:row.title,purpose:row.purpose,updated:row.updated,count:row.citations.length
  })).sort((a,b)=>compare(b.updated,a.updated)||compare(a.id,b.id));
  return {total:lists.length,lists};
}
