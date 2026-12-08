import {byId,day as calendarDay,digest,fields,id,integer,requireThat,sha,time} from '../common.js';
import type {Actor,State} from '../model.js';
import {checkAudit} from '../storage/store.js';

export function audit(state:State,actor:Actor,raw:unknown){
  requireThat(actor.role==='curator','audit-role','仅资料管理员可以查审核记录',403);
  const q=fields(raw,[],['actor','from','through','after','limit','head']);
  const who=q.actor===undefined?null:id(q.actor);
  const from=q.from===undefined?null:time(q.from);
  const through=q.through===undefined?null:time(q.through);
  requireThat(!from||!through||from<=through,'audit-time','起止顺序有误');
  const start=integer(q.after??0,0,state.revision);
  const limit=integer(q.limit??50,1,300);
  const end=checkAudit(state.audit);
  requireThat(q.head===undefined||sha(q.head)===end,'audit-changed','审计日志已经新增，请重新读取',409);
  const eligible=state.audit.filter(v=>v.seq>start&&(!who||who===v.actor)&&(!from||from<=v.at)&&(!through||through>=v.at));
  const items=eligible.slice(0,limit);
  return {head:end,total:eligible.length,items,after:eligible.length>items.length?items.at(-1)!.seq:null};
}

export function usage(state:State,actor:Actor,raw:unknown){
  const q=fields(raw,['release'],['day']);
  const release=byId(state.releases,id(q.release),'发布版本');
  const owner=byId(state.datasets,release.dataset,'资料集');
  requireThat(actor.role==='curator'||owner.owner===actor.id,'report-role','仅资料所有者或管理员可见统计',403);
  const day=q.day===undefined?null:calendarDay(q.day);
  const matches=state.reads.filter(v=>v.release===release.id&&(day===null||v.at.slice(0,10)===day));
  const byArtifact=new Map<string,{count:number;distinct:Set<string>;permitted:number}>();
  for (const row of matches){
    const entry=byArtifact.get(row.artifact)??{count:0,distinct:new Set(),permitted:0};
    entry.count++;
    entry.distinct.add(row.reader);
    if (row.permission) entry.permitted++;
    byArtifact.set(row.artifact,entry);
  }
  const counts=new Map<string,number>();
  for (const row of state.applications.filter(v=>v.release===release.id)){
    counts.set(row.status,(counts.get(row.status)??0)+1);
  }
  const body={release:release.id,day,status:release.status,reads:matches.length,
    artifacts:[...byArtifact].sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>({
      id:key,downloads:v.count,distinct:v.distinct.size,withPermission:v.permitted})),
    applications:Object.fromEntries(counts)};
  return {...body,digest:digest(body)};
}
