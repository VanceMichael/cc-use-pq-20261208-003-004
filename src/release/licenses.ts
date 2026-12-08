import {byId,compare,digest,fields,id,list,requireThat,unique} from '../common.js';
import type {State} from '../model.js';
import {accessLabel,source} from './publication.js';

const terms={
  CC0:{attribution:false,publicReuse:true,label:'公共领域贡献'},
  'CC-BY':{attribution:true,publicReuse:true,label:'署名后按许可使用'},
  'internal-review':{attribution:true,publicReuse:false,label:'仅供已批准的限定用途'}
} as const;
export function licenseView(state:State,raw:unknown,at:string){
  const q=fields(raw,['releases']);
  const ids=unique(list(q.releases,1,120,id),v=>v).sort(compare);
  const rows=ids.map(key=>{
    const version=byId(state.releases,key,'发布版本');
    const d=source(state,version);
    const dataset=byId(state.datasets,version.dataset,'资料集');
    const status=version.status==='withdrawn'?'withdrawn':accessLabel(d,at);
    return {
      release:key,dataset:dataset.id,title:dataset.title,credit:dataset.team,
      status,license:d.policy.license,terms:terms[d.policy.license],
      purposes:d.policy.purposes,stamp:version.seal,
      canDistribute:status==='open'&&terms[d.policy.license].publicReuse
    };
  });
  const summary={allShareable:rows.every(v=>v.canDistribute),
    attribution:rows.filter(v=>v.canDistribute&&v.terms.attribution).map(v=>({title:v.title,release:v.release,credit:v.credit})),
    withheld:rows.filter(v=>!v.canDistribute).map(v=>v.release)};
  return {rows,summary,seal:digest({rows,summary})};
}
export function recommend(state:State,raw:unknown,at:string){
  const q=fields(raw,['release']);
  const old=byId(state.releases,id(q.release),'发布版本');
  const dataset=byId(state.datasets,old.dataset,'资料集');
  const current=state.releases.find(row=>row.dataset===old.dataset&&row.status==='current');
  requireThat(current,'not-found','该资料集没有现行版本',404);
  const a=source(state,old);
  const b=source(state,current);
  const added=b.artifacts.filter(v=>!a.artifacts.some(item=>item.id===v.id)).map(v=>v.id);
  const removed=a.artifacts.filter(v=>!b.artifacts.some(item=>item.id===v.id)).map(v=>v.id);
  return {dataset:dataset.id,requested:old.id,current:current.id,
    license:{previous:a.policy.license,current:b.policy.license},
    status:{previous:old.status,current:accessLabel(b,at)},
    material:{added,removed}};
}
