import {byId,compare,digest,fields,id,integer,option,requireThat,sha,text} from '../common.js';
import type {Actor,Relation,State} from '../model.js';

type Context={state:State;actor:Actor;at:string};
const kinds=['reuses','describes','derived-from'] as const;

function visible(state:State,edge:Relation){
  const first=byId(state.releases,edge.from,'来源发布');
  const second=byId(state.releases,edge.to,'目标发布');
  return edge.retired===null&&first.status!=='withdrawn'&&second.status!=='withdrawn';
}
function permission(state:State,actor:Actor,release:string){
  const item=byId(state.releases,release,'发布记录');
  const dataset=byId(state.datasets,item.dataset,'资料集');
  requireThat(dataset.owner===actor.id||actor.role==='curator','link-role','仅所有者或管理员可编辑相关资料',403);
  return item;
}
function ancestry(edges:Relation[],from:string,target:string){
  const visited=new Set<string>();
  const remaining=[from];
  const byStart=new Map<string,Relation[]>();
  for (const e of edges){
    if (e.kind!=='derived-from') continue;
    const group=byStart.get(e.from)??[];
    group.push(e);
    byStart.set(e.from,group);
  }
  while (remaining.length){
    const current=remaining.pop()!;
    if (current===target) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    remaining.push(...(byStart.get(current)??[]).map(v=>v.to));
  }
  return false;
}
export function relate(ctx:Context,raw:unknown){
  const q=fields(raw,['id','from','to','kind','explanation']);
  const key=id(q.id);
  requireThat(!ctx.state.relations.some(v=>v.id===key),'link-exists','关系编号已使用',409);
  const from=permission(ctx.state,ctx.actor,id(q.from));
  const to=byId(ctx.state.releases,id(q.to),'另一发布版本');
  requireThat(from.id!==to.id&&from.status!=='withdrawn'&&to.status!=='withdrawn','relation-scope','请选择两个可用发布版本');
  const kind=option(q.kind,kinds);
  const links=ctx.state.relations.filter(v=>visible(ctx.state,v));
  requireThat(!links.some(v=>v.from===from.id&&v.to===to.id&&v.kind===kind),'duplicate-link','已登记同一关系',409);
  requireThat(kind!=='derived-from'||!ancestry(links,to.id,from.id),'lineage-cycle','派生关系不能组成回路',409);
  const row:Relation={id:key,from:from.id,to:to.id,kind,author:ctx.actor.id,explanation:text(q.explanation,1200),
    at:ctx.at,retired:null};
  ctx.state.relations.push(row);
  return row;
}
export function retire(ctx:Context,raw:unknown){
  const q=fields(raw,['id','expected']);
  const row=byId(ctx.state.relations,id(q.id),'资料关系');
  permission(ctx.state,ctx.actor,row.from);
  requireThat(row.retired===null&&sha(q.expected)===digest(row),'link-changed','资料关系已更新',409);
  row.retired=ctx.at;
  return row;
}
export function relatives(state:State,raw:unknown){
  const q=fields(raw,['release'],['direction','kind','limit']);
  const chosen=byId(state.releases,id(q.release),'发布版本');
  const direction=option(q.direction??'both',['both','uses','used-by']);
  const kind=option(q.kind??'all',['all',...kinds] as const);
  const limit=integer(q.limit??50,1,150);
  const matches=state.relations.filter(row=>visible(state,row)&&(kind==='all'||row.kind===kind)&&
    ((direction!=='used-by'&&row.from===chosen.id)||(direction!=='uses'&&row.to===chosen.id)))
    .sort((a,b)=>compare(a.at,b.at)||compare(a.id,b.id));
  return {release:chosen.id,total:matches.length,items:matches.slice(0,limit).map(row=>({row,stamp:digest(row)}))};
}

export function sourcesOf(state:State,raw:unknown){
  const q=fields(raw,['release'],['depth']);
  const from=byId(state.releases,id(q.release),'发布版本');
  const depth=integer(q.depth??4,1,20);
  const edges=state.relations.filter(row=>row.kind==='derived-from'&&visible(state,row));
  const found=new Set([from.id]);
  const layers=[];
  let current=[from.id];
  for (let i=0;i<depth&&current.length;i++){
    const allowed=new Set(current);
    const links=edges.filter(row=>allowed.has(row.from));
    const next=[...new Set(links.map(row=>row.to))].filter(v=>!found.has(v)).sort(compare);
    next.forEach(v=>found.add(v));
    if (links.length) layers.push({depth:i+1,added:next,links:links.map(row=>({from:row.from,to:row.to}))});
    current=next;
  }
  return {release:from.id,layers,truncated:edges.some(row=>current.includes(row.from)&&!found.has(row.to))};
}
