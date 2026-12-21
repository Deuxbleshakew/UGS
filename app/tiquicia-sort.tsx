'use client';
import {useState,type ReactNode} from 'react';

/** One column of a sortable stats table. `value` is what it sorts by; `cell` is what it shows. */
export type Col<T>={id:string;label:ReactNode;value:(row:T)=>number|string|null|undefined;cell?:(row:T)=>ReactNode;sortable?:boolean};
type Sort={id:string;dir:'desc'|'asc'};
// Each table's sort choice is kept while the page stays open, also when the data reloads.
const remembered=new Map<string,Sort>();

const empty=(v:unknown)=>v==null||v==='';
/** Numbers sort highest to lowest first; names sort A to Z first. Missing values always go last. */
export function sortRows<T>(rows:T[],col:Col<T>|undefined,dir:'desc'|'asc'){
  if(!col)return rows;
  return rows.map((r,i)=>({r,i,v:col.value(r)})).sort((a,b)=>{
    if(empty(a.v)||empty(b.v))return empty(a.v)===empty(b.v)?a.i-b.i:empty(a.v)?1:-1;
    const c=typeof a.v==='number'&&typeof b.v==='number'?a.v-b.v:String(a.v).localeCompare(String(b.v),undefined,{numeric:true,sensitivity:'base'});
    return (dir==='desc'?-c:c)||a.i-b.i;
  }).map(x=>x.r);
}
function firstDir<T>(rows:T[],col:Col<T>):'desc'|'asc'{
  const v=rows.map(col.value).find(x=>!empty(x));return typeof v==='string'?'asc':'desc';
}

export function SortTable<T>({id,rows,cols,defaultSort,rowKey,caption}:{id:string;rows:T[];cols:Col<T>[];defaultSort:string;rowKey:(row:T,i:number)=>string;caption?:ReactNode}){
  const [sort,setSort]=useState<Sort>(()=>remembered.get(id)??{id:defaultSort,dir:'desc'});
  const active=cols.find(c=>c.id===sort.id)??cols.find(c=>c.id===defaultSort);
  const sorted=sortRows(rows,active,sort.dir);
  function choose(col:Col<T>){
    const next:Sort=sort.id===col.id?{id:col.id,dir:sort.dir==='desc'?'asc':'desc'}:{id:col.id,dir:firstDir(rows,col)};
    remembered.set(id,next);setSort(next);
  }
  // The caption is shown above the scroll area so it never gets cut off on a phone.
  return <>{caption&&<p className="tq-ea-cap" aria-hidden="true">{caption}</p>}<div className="tq-ea-table-wrap"><table className="tq-ea-table tq-sort">{caption&&<caption className="tq-sr">{caption}</caption>}
    <thead><tr>{cols.map(c=>{
      const on=active?.id===c.id,can=c.sortable!==false;
      return <th key={c.id} scope="col" aria-sort={on?(sort.dir==='desc'?'descending':'ascending'):undefined}>
        {can?<button type="button" className={'tq-sort-btn'+(on?' on':'')} onClick={()=>choose(c)} title="Sort">{c.label}<span aria-hidden="true">{on?(sort.dir==='desc'?' ▼':' ▲'):''}</span></button>:c.label}</th>;})}</tr></thead>
    <tbody>{sorted.map((r,i)=><tr key={rowKey(r,i)}>{cols.map((c,j)=>{const body=c.cell?c.cell(r):(()=>{const v=c.value(r);return empty(v)?'No data':v;})();
      return j===0?<th key={c.id} scope="row">{body}</th>:<td key={c.id}>{body}</td>;})}</tr>)}</tbody></table></div></>;
}
