import {byId,compare,digest,fields,id,list,option,requireThat,text,unique} from '../common.js';
import type {Release,State} from '../model.js';
import {source} from '../release/publication.js';

function year(date:string){
  return date.slice(0,4);
}
function names(state:State,release:Release){
  const dataset=byId(state.datasets,release.dataset,'资料集');
  const v=source(state,release);
  return {
    key:release.id,
    dataset:dataset.id,
    title:dataset.title,
    publisher:dataset.team,
    year:year(release.published),
    published:release.published,
    license:v.policy.license,
    edition:v.revisions+1,
    stamp:release.seal,
    withdrawn:release.status==='withdrawn',
    format:'Dataset'
  };
}
type Metadata=ReturnType<typeof names>;
function plain(row:Metadata){
  const status=row.withdrawn?'（资料已撤下）':'';
  return row.publisher+'（'+row.year+'）。'+row.title+'。资料标识 '+row.key+status+'。';
}
function csl(row:Metadata){
  return {
    id:row.key,
    type:'dataset',
    title:row.title,
    publisher:row.publisher,
    issued:{'date-parts':[row.published.slice(0,10).split('-').map(Number)]},
    archive_location:row.key,
    note:row.withdrawn?'记录已撤下':undefined
  };
}
function bibLiteral(value:string){
  const map:Record<string,string>={'\\':'\\textbackslash{}','{':'\\{','}':'\\}','&':'\\&','%':'\\%','#':'\\#','_':'\\_'};
  return value.replace(/[\\{}&%#_]/g,c=>map[c]);
}
function bib(row:Metadata){
  const fields={title:bibLiteral(row.title),organization:bibLiteral(row.publisher),
    year:row.year,number:row.key,note:row.withdrawn?'资料已撤下':'资料集'};
  return '@dataset{'+row.key+',\n'+Object.entries(fields).map(([k,v])=>'  '+k+' = {'+v+'}').join(',\n')+'\n}';
}
export function bibliography(state:State,raw:unknown){
  const q=fields(raw,['releases','format'],['title']);
  const ids=unique(list(q.releases,1,200,id),v=>v);
  const format=option(q.format,['plain','csl-json','bib']);
  const title=q.title===undefined?null:text(q.title);
  const rows=ids.map(key=>names(state,byId(state.releases,key,'发布版本')))
    .sort((a,b)=>compare(a.dataset,b.dataset)||compare(a.published,b.published)||compare(a.key,b.key));
  const rendered=format==='plain'?rows.map(plain):format==='bib'?rows.map(bib).join('\n\n'):rows.map(csl);
  const result={title,format,ids:rows.map(v=>v.key),stamps:rows.map(v=>v.stamp),rendered};
  return {...result,proof:digest(result)};
}
export function verifyBibliography(state:State,raw:unknown){
  const q=fields(raw,['releases','format','proof'],['title']);
  const next=bibliography(state,{releases:q.releases,format:q.format,...(q.title===undefined?{}:{title:q.title})});
  requireThat(typeof q.proof==='string','bibliography-proof','缺少引文清单摘要');
  return {same:q.proof===next.proof,now:next.proof,ids:next.ids};
}
