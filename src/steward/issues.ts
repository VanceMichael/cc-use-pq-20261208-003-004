import {byId,compare,digest,fields,id,integer,option,requireThat,sha,text} from '../common.js';
import type {Actor,ReferenceIssue,State} from '../model.js';
import {source} from '../release/publication.js';

type Context={state:State;actor:Actor;at:string};
function staff(actor:Actor){
  return actor.role==='curator'||actor.role==='reviewer';
}
export function reportIssue(ctx:Context,raw:unknown){
  const row=fields(raw,['id','release','artifact','category','notes']);
  const key=id(row.id);
  const release=byId(ctx.state.releases,id(row.release),'发布版本');
  const deposit=source(ctx.state,release);
  requireThat(!ctx.state.issues.some(v=>v.id===key),'issue-exists','纠错编号已使用',409);
  const artifact=row.artifact===null?null:id(row.artifact);
  requireThat(artifact===null||deposit.artifacts.some(v=>v.id===artifact),'artifact','指定材料不存在');
  const category=option(row.category,['citation','material','description']);
  requireThat(category!=='material'||artifact,'issue-scope','请选出需要复核的材料');
  const item:ReferenceIssue={id:key,release:release.id,artifact,reporter:ctx.actor.id,
    category,notes:text(row.notes,1600),created:ctx.at,status:'open',disposition:null,steward:null,closed:null};
  ctx.state.issues.push(item);
  return item;
}
export function issueSeal(row:ReferenceIssue){
  return digest(row);
}
export function decideIssue(ctx:Context,raw:unknown){
  requireThat(staff(ctx.actor),'issue-role','仅资料管理或审阅人员可办理纠错',403);
  const r=fields(raw,['issue','expected','step','note']);
  const row=byId(ctx.state.issues,id(r.issue),'纠错记录');
  requireThat(issueSeal(row)===sha(r.expected),'issue-changed','已有人修改此纠错记录',409);
  const step=option(r.step,['triaged','resolved']);
  requireThat(step==='triaged'?row.status==='open':row.status==='triaged'&&row.steward===ctx.actor.id,
    'issue-state','可先接手未办理事项，之后由接手人结案',409);
  row.status=step;
  row.disposition=text(r.note,1600);
  row.steward=ctx.actor.id;
  row.closed=step==='resolved'?ctx.at:null;
  return {item:row,version:issueSeal(row)};
}
export function issues(state:State,actor:Actor,raw:unknown){
  const v=fields(raw,[],['release','state','after','size']);
  const release=v.release===undefined?null:id(v.release);
  const status=v.state===undefined?null:option(v.state,['open','triaged','resolved']);
  const size=integer(v.size??30,1,200);
  const items=state.issues.filter(row=>(staff(actor)||row.reporter===actor.id)&&
    (!release||row.release===release)&&(!status||row.status===status))
    .sort((a,b)=>compare(a.created,b.created)||compare(a.id,b.id));
  const from=v.after===undefined?0:items.findIndex(row=>row.id===id(v.after))+1;
  requireThat(v.after===undefined||from>0,'issue-cursor','上一页问题不在查阅范围');
  const page=items.slice(from,from+size);
  return {total:items.length,items:page.map(item=>({item,version:issueSeal(item)})),
    after:from+page.length<items.length?page.at(-1)!.id:null};
}
