'use client';
import {useEffect,useState} from 'react';
import {Activity,CalendarDays,RefreshCw} from 'lucide-react';
import {api} from './ui';
import type {EaClubView} from '@/lib/ea-club';
import './tiquicia-ea.css';

type Data=NonNullable<EaClubView['data']>;
const NO='No data';
const show=(n:number|null|undefined,suffix='')=>n==null?NO:`${n}${suffix}`;
const when=(iso:string|null|undefined)=>iso?new Date(iso).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'Never';
const letter={win:'W',draw:'D',loss:'L',unknown:'?'} as const;
const label={win:'Win',draw:'Draw',loss:'Loss',unknown:'Result unknown'} as const;

/** RB Tiquicia's EA Pro Clubs stats. Reads saved data only; EA is contacted solely by the organizer's Refresh now. */
export default function TiquiciaEaStats(){
  const [view,setView]=useState<EaClubView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState<''|'refresh'|'toggle'|'hide'>('');
  useEffect(()=>{
    let live=true;
    api<EaClubView>('tiquicia/ea').then(v=>{if(live)setView(v);},(e:Error)=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[]);
  async function send(kind:'refresh'|'toggle'|'hide',body:object){
    setBusy(kind);setError('');
    try{setView(await api<EaClubView>('tiquicia/ea',body));}catch(e){setError((e as Error).message);}finally{setBusy('');}
  }
  const data=view?.data??null,showStats=!!data&&(view?.enabled||view?.canManage);
  return <>
    {showStats?<RecentMatches data={data} preview={!view?.enabled}/>
      :<section className="panel"><CalendarDays size={24}/><h2>Fixtures & results</h2><p>No RB Tiquicia fixtures or results have been published here yet.</p>{error&&!view&&<p className="inline-error" role="alert">EA stats could not load: {error}</p>}</section>}
    {(view?.canManage||showStats)&&<section className="panel tq-ea" aria-labelledby="tq-ea-heading">
      <div className="tq-ea-head"><Activity size={24}/><div><h2 id="tq-ea-heading">EA Pro Clubs stats</h2>
        <p>{data?`From EA, last refreshed ${when(data.fetchedAt)}.`:'Nothing has been saved from EA yet.'} These stats are for display only and never change tournament results, standings or Elo.</p></div></div>
      {view?.canManage&&<div className="tq-ea-admin">
        <label className="tq-ea-switch"><input type="checkbox" checked={view.enabled} disabled={!!busy} onChange={e=>void send('toggle',{action:'setEnabled',enabled:e.target.checked})}/> Show these stats to members</label>
        <button type="button" className="btn secondary" disabled={!!busy} onClick={()=>void send('refresh',{action:'refresh'})}><RefreshCw size={15} className={busy==='refresh'?'spin':''}/> {busy==='refresh'?'Refreshing from EA…':'Refresh now'}</button>
        {!view.enabled&&<p className="notice warning">Hidden from members. Only you can see this preview.</p>}
        {view.status?.lastAttemptAt&&<p className={'notice'+(view.status.lastOutcome==='success'?'':' warning')} aria-live="polite">Last refresh {when(view.status.lastAttemptAt)}: {view.status.lastMessage}{view.status.lastHttpStatus!=null&&view.status.lastOutcome!=='success'&&` HTTP status: ${view.status.lastHttpStatus}.`}</p>}
      </div>}
      {error&&<p className="inline-error" role="alert">{error}</p>}
      {view==null&&!error&&<p className="fine-print">Loading…</p>}
      {data&&showStats&&<><ClubSummary club={data.club}/><Squad squad={data.squad} others={data.otherNames} manage={view?.canManage?{busy:!!busy,toggle:(name,hidden)=>void send('hide',{action:'setHidden',name,hidden})}:null}/></>}
    </section>}
  </>;
}

function RecentMatches({data,preview}:{data:Data;preview:boolean}){
  return <section className="panel tq-ea-recent"><CalendarDays size={24}/><h2>Recent EA matches</h2>
    <p>RB Tiquicia’s latest Pro Clubs games from EA{preview&&' (preview)'}. These are not Club Champions results.</p>
    {data.recent.length===0?<p className="tq-empty">EA has no recent league or friendly matches for RB Tiquicia.</p>
      :<ul className="tq-ea-matches">{data.recent.map(m=><li key={m.matchId}><details><summary>
        <span className={`tq-ea-chip ${m.result}`} role="img" aria-label={label[m.result]}>{letter[m.result]}</span>
        <span className="tq-ea-opp"><b>{m.opponent}</b><small>{m.type} · {when(m.playedAt)}{m.dnf&&' · Someone quit early'}</small></span>
        <strong className="tq-ea-score">{show(m.goalsFor)}–{show(m.goalsAgainst)}</strong></summary>
        {m.players.length===0?<p className="fine-print">EA sent no player stats for this match.</p>
          :<div className="tq-ea-table-wrap"><table className="tq-ea-table"><thead><tr><th scope="col">Player</th><th scope="col">Pos</th><th scope="col">Rating</th><th scope="col">G</th><th scope="col">A</th><th scope="col">Shots</th><th scope="col">Pass %</th><th scope="col">Tackle %</th></tr></thead>
            <tbody>{m.players.map((p,i)=><tr key={p.name+i}><th scope="row">{p.name}{p.hidden&&<span className="tq-ea-hidden"> (hidden)</span>}{p.manOfTheMatch&&<span className="tq-ea-motm" title="Man of the match"> ★</span>}</th><td>{p.position||NO}</td><td>{p.rating==null?NO:p.rating.toFixed(1)}</td><td>{show(p.goals)}</td><td>{show(p.assists)}</td><td>{show(p.shots)}</td><td>{show(p.passPct,'%')}</td><td>{show(p.tacklePct,'%')}</td></tr>)}</tbody></table></div>}
      </details></li>)}</ul>}
    <p className="fine-print">{data.savedMatches} match{data.savedMatches===1?'':'es'} saved{data.savedSince&&` since ${when(data.savedSince)}`}. EA only shares the 10 newest of each type, so regular refreshes keep a longer history.</p>
  </section>;
}

function ClubSummary({club}:{club:Data['club']}){
  const items:[string,string][]=[['Record',club.wins==null?NO:`${club.wins}W ${show(club.draws)}D ${show(club.losses)}L`],['Games',show(club.games)],['Goals',club.goalsFor==null?NO:`${club.goalsFor} for · ${show(club.goalsAgainst)} against`],
    ['Skill rating',show(club.skillRating)],['Best division',show(club.bestDivision)],['Win streak',show(club.winStreak)],['Unbeaten streak',show(club.unbeatenStreak)],['Stadium',club.stadium||NO]];
  return <dl className="tq-ea-summary">{items.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

type Manage={busy:boolean;toggle:(name:string,hidden:boolean)=>void}|null;
function Squad({squad,others,manage}:{squad:Data['squad'];others:Data['otherNames'];manage:Manage}){
  return <div className="tq-ea-squad"><h3>Squad this season</h3>
    {squad.length===0?<p className="tq-empty">EA sent no squad stats.</p>
      :<div className="tq-ea-table-wrap"><table className="tq-ea-table"><thead><tr><th scope="col">Player</th><th scope="col">Pos</th><th scope="col">OVR</th><th scope="col">Games</th><th scope="col">G</th><th scope="col">A</th><th scope="col">Avg rating</th><th scope="col">MOTM</th><th scope="col">Pass %</th><th scope="col">Tackle %</th><th scope="col">Win %</th>{manage&&<th scope="col">Name</th>}</tr></thead>
        <tbody>{squad.map((p,i)=><tr key={p.name+i}><th scope="row">{p.name}{p.hidden&&<span className="tq-ea-hidden"> (hidden)</span>}{p.proName&&<small>{p.proName}</small>}</th><td>{p.position||NO}</td><td>{show(p.overall)}</td><td>{show(p.games)}</td><td>{show(p.goals)}</td><td>{show(p.assists)}</td><td>{p.averageRating==null?NO:p.averageRating.toFixed(1)}</td><td>{show(p.manOfTheMatch)}</td><td>{show(p.passPct,'%')}</td><td>{show(p.tacklePct,'%')}</td><td>{show(p.winRate,'%')}</td>{manage&&<td><button type="button" className="btn secondary tq-ea-hide" disabled={manage.busy} onClick={()=>manage.toggle(p.name,!p.hidden)} aria-label={(p.hidden?'Show ':'Hide ')+p.name+' to members'}>{p.hidden?'Show':'Hide'}</button></td>}</tr>)}</tbody></table></div>}
    {manage&&others.length>0&&<div className="tq-ea-others"><h3>Other players in saved matches</h3>
      <p className="fine-print">Not in the current squad, but named in saved match details. Only you see this list.</p>
      <ul>{others.map(o=><li key={o.name}><span>{o.name}{o.hidden&&<span className="tq-ea-hidden"> (hidden)</span>}</span><button type="button" className="btn secondary tq-ea-hide" disabled={manage.busy} onClick={()=>manage.toggle(o.name,!o.hidden)} aria-label={(o.hidden?'Show ':'Hide ')+o.name+' to members'}>{o.hidden?'Show':'Hide'}</button></li>)}</ul></div>}
    <p className="fine-print">Season totals as EA reports them.{manage&&' Hide replaces a gamertag with “Hidden player” for members, here and in match details.'} Ratings and percentages come from EA, not from Club Champions match reports.</p>
  </div>;
}
