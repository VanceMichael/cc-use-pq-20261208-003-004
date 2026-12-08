import {byId,compare,day,digest,fields,id,integer,requireThat} from '../common.js';
import type {Actor,Release,State} from '../model.js';
import {accessLabel,source} from '../release/publication.js';

function aDay(instant:string){
  return instant.slice(0,10);
}
function inRange(date:string,start:string,end:string){
  const on=aDay(date);
  return start<=on&&on<=end;
}
type Totals={deposits:number;published:number;withdrawn:number;applications:number;reads:number};
function empty():Totals{
  return {deposits:0,published:0,withdrawn:0,applications:0,reads:0};
}
export function activity(state:State,actor:Actor,raw:unknown){
  requireThat(actor.role==='curator','report-role','仅资料管理员可查看办理量',403);
  const q=fields(raw,['from','through'],['team','limit']);
  const from=day(q.from);
  const through=day(q.through);
  requireThat(from<=through&&(Date.parse(through)-Date.parse(from))/86400000<=365,'report-period','只支持一年内的报告区间');
  const team=q.team===undefined?null:id(q.team);
  const limit=integer(q.limit??80,1,366);
  const datasets=new Map(state.datasets.map(row=>[row.id,row]));
  const releases=new Map(state.releases.map(row=>[row.id,row]));
  const calendar=new Map<string,Totals>();
  function record(date:string,dataset:string,key:keyof Totals){
    if (!inRange(date,from,through)) return;
    if (team&&datasets.get(dataset)?.team!==team) return;
    const on=aDay(date);
    const values=calendar.get(on)??empty();
    values[key]++;
    calendar.set(on,values);
  }
  for (const row of state.deposits) record(row.submitted,row.dataset,'deposits');
  for (const row of state.releases){
    record(row.published,row.dataset,'published');
    if (row.withdrawn) record(row.withdrawn,row.dataset,'withdrawn');
  }
  for (const row of state.applications) record(row.requested,releases.get(row.release)!.dataset,'applications');
  for (const row of state.reads) record(row.at,releases.get(row.release)!.dataset,'reads');
  const days=[...calendar].sort(([a],[b])=>compare(a,b));
  const summary=empty();
  for (const [,row] of days){
    for (const k of Object.keys(summary) as Array<keyof Totals>) summary[k]+=row[k];
  }
  const view={from,through,team,summary,totalDays:days.length,days:days.slice(0,limit).map(([day,counts])=>({day,...counts}))};
  return {...view,fingerprint:digest(view)};
}
function releaseCounts(rows:Release[]){
  const result={current:0,superseded:0,withdrawn:0};
  for (const row of rows) result[row.status]++;
  return result;
}
export function exposure(state:State,raw:unknown,at:string){
  const q=fields(raw,['dataset']);
  const dataset=byId(state.datasets,id(q.dataset),'资料集');
  const releases=state.releases.filter(row=>row.dataset===dataset.id);
  const version=releases.find(row=>row.status==='current');
  const later=version?source(state,version):null;
  return {id:dataset.id,title:dataset.title,versions:releaseCounts(releases),current:version?.id??null,
    access:later?accessLabel(later,at):null,license:later?.policy.license??null};
}
