import {byId,compare,digest,fields,id,integer,option,requireThat,sha,time} from '../common.js';
import type {Release,State} from '../model.js';
import {accessLabel,source} from './publication.js';

type Change={release:string;dataset:string;at:string;type:'publication'|'supersession'|'withdrawal';position:string};
function chain(state:State){
  const events:Change[]=[];
  const latest=new Map<string,Release>();
  for (const version of state.releases){
    const earlier=latest.get(version.dataset);
    if (earlier&&earlier.status!=='current'&&(!earlier.withdrawn||earlier.withdrawn>version.published)){
      events.push({release:earlier.id,dataset:earlier.dataset,at:version.published,type:'supersession',
        position:version.id+'/supersession'});
    }
    events.push({release:version.id,dataset:version.dataset,at:version.published,type:'publication',
      position:version.id+'/publication'});
    latest.set(version.dataset,version);
    if (version.withdrawn){
      events.push({release:version.id,dataset:version.dataset,at:version.withdrawn,type:'withdrawal',
        position:version.id+'/withdrawal'});
    }
  }
  return events.sort((a,b)=>compare(a.at,b.at)||compare(a.position,b.position));
}

export function changesFeed(state:State,raw:unknown){
  const q=fields(raw,[],['from','through','dataset','kind','size','cursor']);
  const from=q.from===undefined?null:time(q.from);
  const to=q.through===undefined?null:time(q.through);
  const dataset=q.dataset===undefined?null:id(q.dataset);
  const kind=option(q.kind??'all',['all','publication','supersession','withdrawal']);
  const size=integer(q.size??100,1,240);
  requireThat(!from||!to||from<=to,'feed-time','结束时间早于开始时间');
  const items=chain(state).filter(v=>(!from||from<=v.at)&&(!to||v.at<=to)&&
    (!dataset||dataset===v.dataset)&&(kind==='all'||kind===v.type));
  const seal=digest({from,to,dataset,kind,items});
  let start=0;
  if (q.cursor!==undefined){
    const cur=fields(q.cursor,['seal','position']);
    requireThat(seal===sha(cur.seal),'feed-changed','发布记录在翻页时发生变化',409);
    start=items.findIndex(v=>v.position===cur.position)+1;
    requireThat(start>0,'feed-position','上一页记录不存在');
  }
  const page=items.slice(start,start+size);
  return {total:items.length,items:page,next:start+page.length<items.length?{seal,position:page.at(-1)!.position}:null};
}
export function soon(state:State,raw:unknown,at:string){
  const q=fields(raw,['through'],['limit']);
  const to=time(q.through);
  const count=integer(q.limit??50,1,200);
  requireThat(at<=to,'embargo-range','截止时间早于当前时间');
  const candidates=state.releases.filter(row=>row.status==='current').flatMap(row=>{
    const d=source(state,row);
    const on=d.policy.publicAfter;
    return on&&on<=to&&accessLabel(d,at)==='embargo'?[{release:row.id,dataset:row.dataset,expected:on}]:[];
  }).sort((a,b)=>compare(a.expected,b.expected)||compare(a.release,b.release));
  const result=candidates.slice(0,count).map(row=>({
    ...row,title:byId(state.datasets,row.dataset,'资料集').title
  }));
  return {at,through:to,total:candidates.length,items:result};
}
