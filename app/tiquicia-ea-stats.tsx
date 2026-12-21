'use client';
import {useEffect,useState} from 'react';
import {Activity,CalendarDays,RefreshCw,Trophy} from 'lucide-react';
import {api} from './ui';
import type {EaClubView,EaHistoryType} from '@/lib/ea-club';
import {EVENT_GROUPS} from '@/lib/ea-events';
import './tiquicia-ea.css';

type Data=NonNullable<EaClubView['data']>;
type Match=Data['history']['items'][number];
type Busy=''|'refresh'|'toggle'|'auto'|'hide'|'load';
const NO='No data';
const show=(n:number|null|undefined,suffix='')=>n==null?NO:`${n}${suffix}`;
const dec=(n:number|null|undefined)=>n==null?NO:n.toFixed(1);
const when=(iso:string|null|undefined)=>iso?new Date(iso).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'Never';
const day=(iso:string|null|undefined)=>iso?new Date(iso).toLocaleDateString(undefined,{dateStyle:'medium'}):'';
const letter={win:'W',draw:'D',loss:'L',unknown:'?'} as const;
const label={win:'Win',draw:'Draw',loss:'Loss',unknown:'Result unknown'} as const;
const FILTERS:[EaHistoryType,string][]=[['all','All'],['league','League'],['friendly','Friendly']];
const STEP=10;

/** RB Tiquicia's EA Pro Clubs stats. Reads saved data only; EA is contacted solely by the organizer's
 *  Refresh now and by the scheduled 4 AM / 4 PM update. Never affects tournament results or Elo. */
export default function TiquiciaEaStats(){
  const [view,setView]=useState<EaClubView|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState<Busy>('');
  const [type,setType]=useState<EaHistoryType>('all'),[limit,setLimit]=useState(STEP);
  const path=(t:EaHistoryType,l:number)=>`tiquicia/ea?type=${t}&limit=${l}`;
  useEffect(()=>{
    let live=true;
    api<EaClubView>(path('all',STEP)).then(v=>{if(live)setView(v);},(e:Error)=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[]);
  async function load(t:EaHistoryType,l:number){
    setBusy('load');setError('');
    try{setView(await api<EaClubView>(path(t,l)));setType(t);setLimit(l);}catch(e){setError((e as Error).message);}finally{setBusy('');}
  }
  async function send(kind:Busy,body:object){
    setBusy(kind);setError('');
    try{await api<EaClubView>('tiquicia/ea',body);setView(await api<EaClubView>(path(type,limit)));}catch(e){setError((e as Error).message);}finally{setBusy('');}
  }
  const data=view?.data??null,showStats=!!data&&(view?.enabled||view?.canManage);
  const manage=view?.canManage?{busy:!!busy,toggle:(name:string,hidden:boolean)=>void send('hide',{action:'setHidden',name,hidden})}:null;
  return <>
    {showStats?<Matches data={data} preview={!view?.enabled} type={type} busy={busy==='load'} onType={t=>void load(t,STEP)} onMore={()=>void load(type,limit+STEP)}/>
      :<section className="panel"><CalendarDays size={24}/><h2>Fixtures & results</h2><p>No RB Tiquicia fixtures or results have been published here yet.</p>{error&&!view&&<p className="inline-error" role="alert">EA stats could not load: {error}</p>}</section>}
    {(view?.canManage||showStats)&&<section className="panel tq-ea" aria-labelledby="tq-ea-heading">
      <div className="tq-ea-head"><Activity size={24}/><div><h2 id="tq-ea-heading">EA Pro Clubs stats</h2>
        <p>{data?`From EA, last refreshed ${when(data.fetchedAt)}.`:'Nothing has been saved from EA yet.'} These stats are for display only and never change tournament results, standings or Elo.</p></div></div>
      {view?.canManage&&<div className="tq-ea-admin">
        <label className="tq-ea-switch"><input type="checkbox" checked={view.enabled} disabled={!!busy} onChange={e=>void send('toggle',{action:'setEnabled',enabled:e.target.checked})}/> Show these stats to members</label>
        <label className="tq-ea-switch"><input type="checkbox" checked={!!view.status?.autoEnabled} disabled={!!busy} onChange={e=>void send('auto',{action:'setAuto',enabled:e.target.checked})}/> Update automatically at 4 AM and 4 PM (New York)</label>
        <button type="button" className="btn secondary" disabled={!!busy} onClick={()=>void send('refresh',{action:'refresh'})}><RefreshCw size={15} className={busy==='refresh'?'spin':''}/> {busy==='refresh'?'Refreshing from EA…':'Refresh now'}</button>
        {!view.enabled&&<p className="notice warning">Hidden from members. Only you can see this preview. Automatic updates start once members can see the stats.</p>}
        {view.status?.lastAttemptAt&&<p className={'notice'+(view.status.lastOutcome==='success'?'':' warning')} aria-live="polite">Last {view.status.lastAttemptBy==='auto'?'automatic update':'refresh'} {when(view.status.lastAttemptAt)}: {view.status.lastMessage}{view.status.lastHttpStatus!=null&&view.status.lastOutcome!=='success'&&` HTTP status: ${view.status.lastHttpStatus}.`}</p>}
      </div>}
      {error&&view&&<p className="inline-error" role="alert">{error}</p>}
      {view==null&&!error&&<p className="fine-print">Loading…</p>}
      {data&&showStats&&<>
        <ClubSummary club={data.club} standing={data.standing}/>
        <Trophies trophies={data.trophies}/>
        <Squad data={data} manage={manage}/>
        <Form form={data.form}/>
        <Keepers keepers={data.keepers}/>
        <Estimates estimates={data.estimates}/>
        {manage&&data.otherNames.length>0&&<Others others={data.otherNames} manage={manage}/>}
      </>}
    </section>}
  </>;
}

function Matches({data,preview,type,busy,onType,onMore}:{data:Data;preview:boolean;type:EaHistoryType;busy:boolean;onType:(t:EaHistoryType)=>void;onMore:()=>void}){
  const h=data.history,t=h.totals;
  return <section className="panel tq-ea-recent"><CalendarDays size={24}/><h2>EA matches</h2>
    <p>RB Tiquicia’s Pro Clubs games from EA{preview&&' (preview)'}. These are not Club Champions results.</p>
    <div className="tq-ea-filters" role="group" aria-label="Match type">{FILTERS.map(([value,text])=><button key={value} type="button" className={'tq-ea-filter'+(type===value?' active':'')} aria-pressed={type===value} disabled={busy} onClick={()=>onType(value)}>{text}</button>)}</div>
    {t.played>0&&<dl className="tq-ea-totals">
      <div><dt>Played</dt><dd>{t.played}</dd></div>
      <div><dt>W · D · L</dt><dd><span className="win">{t.wins}</span> · {t.draws} · <span className="loss">{t.losses}</span>{t.unknown>0&&<small> ({t.unknown} unknown)</small>}</dd></div>
      <div><dt>Goals</dt><dd>{t.goalsFor}–{t.goalsAgainst}</dd></div>
      <div><dt>Bot or own goals</dt><dd>{t.otherGoals}</dd></div>
      <div><dt>Clean sheets</dt><dd>{t.cleanSheets}{t.cleanSheetPct!=null&&<small> ({t.cleanSheetPct}%)</small>}</dd></div>
      <div className="wide"><dt>Biggest win</dt><dd>{t.biggestWin?`${t.biggestWin.goalsFor}–${t.biggestWin.goalsAgainst} vs ${t.biggestWin.opponent}, ${day(t.biggestWin.playedAt)}`:NO}</dd></div>
    </dl>}
    {h.items.length===0?<p className="tq-empty">No saved {type==='all'?'':type+' '}matches yet.</p>
      :<ul className="tq-ea-matches">{h.items.map(m=><MatchRow key={m.matchId} m={m}/>)}</ul>}
    {h.hasMore&&<button type="button" className="btn secondary tq-ea-more" disabled={busy} onClick={onMore}>{busy?'Loading…':`Show more (${h.total-h.items.length} older)`}</button>}
    <p className="fine-print">Totals cover {t.played} saved match{t.played===1?'':'es'}{h.since&&` since ${day(h.since)}`}. EA records no stats for AI teammates (bots); “bot or own goals” are goals no RB Tiquicia player is credited with. EA only shares the 10 newest of each type, so every update adds to this history.</p>
  </section>;
}

function MatchRow({m}:{m:Match}){
  const keepers=m.players.filter(p=>p.keeper);
  return <li><details className={'tq-ea-match '+m.result}><summary>
    <span className={`tq-ea-chip ${m.result}`} role="img" aria-label={label[m.result]}>{letter[m.result]}</span>
    <span className="tq-ea-opp"><b>{m.opponent}</b><small>{m.type} · {when(m.playedAt)}{m.dnf&&' · Someone quit early'}</small></span>
    <strong className="tq-ea-score">{m.goalsFor??'?'}–{m.goalsAgainst??'?'}</strong></summary>
    <div className="tq-ea-table-wrap"><table className="tq-ea-table tq-ea-team"><caption>Human players’ totals (EA sends no bot stats)</caption><thead><tr><th scope="col">Players of</th><th scope="col">Shots</th><th scope="col">Passes</th><th scope="col">Pass %</th><th scope="col">Tackles</th><th scope="col">Tackle %</th></tr></thead>
      <tbody>{([['RB Tiquicia',m.team.us],[m.opponent,m.team.them]] as const).map(([n,x])=><tr key={n}><th scope="row">{n}</th><td>{show(x.shots)}</td><td>{show(x.passes)}</td><td>{show(x.passPct,'%')}</td><td>{show(x.tackles)}</td><td>{show(x.tacklePct,'%')}</td></tr>)}</tbody></table></div>
    {m.players.length===0?<p className="fine-print">EA sent no player stats for this match.</p>
      :<div className="tq-ea-table-wrap"><table className="tq-ea-table"><caption>RB Tiquicia players (each player’s own character)</caption><thead><tr><th scope="col">Player</th><th scope="col">Pos</th><th scope="col">Archetype</th><th scope="col">Rating</th><th scope="col">G</th><th scope="col">A</th><th scope="col">Min</th><th scope="col">Shots</th><th scope="col">Pass %</th><th scope="col">Tackle %</th><th scope="col">DEF clean sheet</th><th scope="col">Idle</th></tr></thead>
        <tbody>{m.players.map((p,i)=><tr key={p.name+i}><th scope="row"><span className="tq-ea-who"><Face name={p.name} photo={p.photo}/><span>{p.name}{p.hidden&&<span className="tq-ea-hidden"> (hidden)</span>}{p.manOfTheMatch&&<span className="tq-ea-motm" title="Man of the match"> ★</span>}</span></span></th><td>{p.position||NO}</td><td>{arch(p.archetype)}</td><td>{dec(p.rating)}</td><td>{show(p.goals)}</td><td>{show(p.assists)}</td><td>{show(p.minutes)}</td><td>{show(p.shots)}</td><td>{show(p.passPct,'%')}</td><td>{show(p.tacklePct,'%')}</td><td>{p.cleanSheetDef==null?'–':p.cleanSheetDef?'Yes':'No'}</td><td>{idle(p.idleSeconds)}</td></tr>)}</tbody></table></div>}
    {m.otherGoals!=null&&m.otherGoals>0&&<p className="tq-ea-keeper"><b>Bots or own goals:</b> {m.otherGoals} goal{m.otherGoals===1?'':'s'} not credited to an RB Tiquicia player.</p>}
    {keepers.map((k,i)=>{const st=k.saveTypes;const types=st?Object.entries({Reflex:st.reflex,Diving:st.dive,Parry:st.parry,Punch:st.punch,Cross:st.cross}).filter(([,v])=>v).map(([n,v])=>`${n} ${v}`).join(' · '):'';
      return <p key={k.name+i} className="tq-ea-keeper"><b>Goalkeeper {k.name}:</b> {show(k.saves)} saves · {show(k.goalsConceded)} conceded · save rate {show(k.savePct,'%')} · {k.cleanSheet==null?'clean sheet: no data':k.cleanSheet?'clean sheet':'no clean sheet'}{types&&` · ${types}`}</p>;})}
  </details></li>;
}

function ClubSummary({club,standing}:{club:Data['club'];standing:Data['standing']}){
  const items:[string,string][]=[['Record',club.wins==null?NO:`${club.wins}W ${show(club.draws)}D ${show(club.losses)}L`],['Games',show(club.games)],['Goals',club.goalsFor==null?NO:`${club.goalsFor} for · ${show(club.goalsAgainst)} against`],
    ['Goals per game',dec(club.goalsPerGame)],['Conceded per game',dec(club.concededPerGame)],['Skill rating',show(club.skillRating)],['Best division',show(club.bestDivision)],
    ['Promotions · relegations',club.promotions==null&&club.relegations==null?NO:`${show(club.promotions)} · ${show(club.relegations)}`],['Current division',show(standing?.currentDivision)],['Season points',show(standing?.points)],['Reputation tier',standing?.reputationTier==null?NO:`${standing.reputationTier} of 3`],
    ['This season',standing?.wins==null?NO:`${standing.wins}W ${show(standing.draws)}D ${show(standing.losses)}L · ${show(standing.goalsFor)}–${show(standing.goalsAgainst)}`],['Win streak',show(club.winStreak)],['Unbeaten streak',show(club.unbeatenStreak)],['Stadium',club.stadium||NO]];
  return <dl className="tq-ea-summary">{items.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

type Manage={busy:boolean;toggle:(name:string,hidden:boolean)=>void}|null;
function HideButton({name,hidden,manage}:{name:string;hidden:boolean;manage:NonNullable<Manage>}){
  return <button type="button" className="btn secondary tq-ea-hide" disabled={manage.busy} onClick={()=>manage.toggle(name,!hidden)} aria-label={(hidden?'Show ':'Hide ')+name+' to members'}>{hidden?'Show':'Hide'}</button>;
}
type Photo={id:string;version:number}|null;
function Face({name,photo,size=26}:{name:string;photo?:Photo;size?:number}){
  const [failed,setFailed]=useState(false);
  const init=name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
  return <span className="tq-ea-face" style={{width:size,height:size}}>{photo&&!failed?<img src={`/api/tiquicia-photo/${encodeURIComponent(photo.id)}?v=${photo.version}`} alt="" width={size} height={size} onError={()=>setFailed(true)}/>:<span aria-hidden="true">{init}</span>}</span>;
}
const Name=({p}:{p:{name:string;hidden:boolean;proName?:string;photo?:Photo}})=><span className="tq-ea-who"><Face name={p.name} photo={p.photo}/><span>{p.name}{p.hidden&&<span className="tq-ea-hidden"> (hidden)</span>}{p.proName&&<small>{p.proName}</small>}</span></span>;
const idle=(s:number|null|undefined)=>s==null?NO:s<60?`${s}s`:`${Math.floor(s/60)}m ${s%60}s`;
const arch=(n:number|null|undefined)=>n==null?NO:`#${n}`;

function Squad({data,manage}:{data:Data;manage:Manage}){
  const [career,setCareer]=useState(false),squad=data.squad;
  return <div className="tq-ea-squad"><div className="tq-ea-subhead"><h3>Squad</h3>
    {data.hasCareer&&<div className="tq-ea-filters" role="group" aria-label="Squad totals"><button type="button" className={'tq-ea-filter'+(!career?' active':'')} aria-pressed={!career} onClick={()=>setCareer(false)}>This season</button><button type="button" className={'tq-ea-filter'+(career?' active':'')} aria-pressed={career} onClick={()=>setCareer(true)}>Career at club</button></div>}</div>
    {squad.length===0?<p className="tq-empty">EA sent no squad stats.</p>:career
      ?<div className="tq-ea-table-wrap"><table className="tq-ea-table"><thead><tr><th scope="col">Player</th><th scope="col">Pos</th><th scope="col">Games</th><th scope="col">G</th><th scope="col">A</th><th scope="col">Avg rating</th><th scope="col">MOTM</th>{manage&&<th scope="col">Name</th>}</tr></thead>
        <tbody>{squad.map((p,i)=><tr key={p.name+i}><th scope="row"><Name p={p}/></th><td>{p.position||NO}</td><td>{show(p.career?.games)}</td><td>{show(p.career?.goals)}</td><td>{show(p.career?.assists)}</td><td>{dec(p.career?.averageRating)}</td><td>{show(p.career?.manOfTheMatch)}</td>{manage&&<td><HideButton name={p.name} hidden={p.hidden} manage={manage}/></td>}</tr>)}</tbody></table></div>
      :<div className="tq-ea-table-wrap"><table className="tq-ea-table"><thead><tr><th scope="col">Player</th><th scope="col">Pos</th><th scope="col">OVR</th><th scope="col">Games</th><th scope="col">G</th><th scope="col">A</th><th scope="col">Avg rating</th><th scope="col">MOTM</th><th scope="col">Shot %</th><th scope="col">Passes</th><th scope="col">Pass %</th><th scope="col">Tackles</th><th scope="col">Tackle %</th><th scope="col">GK clean sheets</th><th scope="col">DEF clean sheets</th><th scope="col">Red cards</th><th scope="col">Win %</th>{manage&&<th scope="col">Name</th>}</tr></thead>
        <tbody>{squad.map((p,i)=><tr key={p.name+i}><th scope="row"><Name p={p}/></th><td>{p.position||NO}</td><td>{show(p.overall)}</td><td>{show(p.games)}</td><td>{show(p.goals)}</td><td>{show(p.assists)}</td><td>{dec(p.averageRating)}</td><td>{show(p.manOfTheMatch)}</td><td>{show(p.shotPct,'%')}</td><td>{show(p.passes)}</td><td>{show(p.passPct,'%')}</td><td>{show(p.tackles)}</td><td>{show(p.tacklePct,'%')}</td><td>{show(p.cleanSheetsGK)}</td><td>{show(p.cleanSheetsDef)}</td><td>{show(p.redCards)}</td><td>{show(p.winRate,'%')}</td>{manage&&<td><HideButton name={p.name} hidden={p.hidden} manage={manage}/></td>}</tr>)}</tbody></table></div>}
    <p className="fine-print">{career?'Career totals at RB Tiquicia, as EA reports them.':'Season totals as EA reports them.'} Ratings and percentages come from EA, not from Club Champions match reports.{manage&&' Hide replaces a gamertag with “Hidden player” for members everywhere on this page, and keeps it out of the roster.'}</p>
  </div>;
}

function Trend({values}:{values:number[]}){
  if(values.length<2)return <>{values.length?values[0].toFixed(1):NO}</>;
  const w=80,h=22,lo=Math.min(...values,5),hi=Math.max(...values,9),x=(i:number)=>i*(w/(values.length-1)),y=(v:number)=>h-2-(v-lo)/(hi-lo||1)*(h-4);
  return <svg className="tq-ea-trend" width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`Ratings, oldest to newest: ${values.map(v=>v.toFixed(1)).join(', ')}`}>
    <polyline fill="none" stroke="currentColor" strokeWidth="2" points={values.map((v,i)=>`${x(i)},${y(v)}`).join(' ')}/><circle cx={x(values.length-1)} cy={y(values.at(-1)!)} r="2.5" fill="currentColor"/></svg>;
}
const pos=(p:{position:string;count:number;of:number}|null)=>p?`${p.position} (${p.count} of ${p.of})`:NO;

function Form({form}:{form:Data['form']}){
  if(!form.length)return null;
  return <div className="tq-ea-squad"><h3>Player form in saved matches</h3>
    <div className="tq-ea-table-wrap"><table className="tq-ea-table"><thead><tr><th scope="col">Player</th><th scope="col">Matches</th><th scope="col">Minutes</th><th scope="col">G</th><th scope="col">A</th><th scope="col">G+A per 90</th><th scope="col">Avg rating</th><th scope="col">Rating trend</th><th scope="col">Most played, last 10</th><th scope="col">Most played, all saved</th><th scope="col">Archetype</th><th scope="col">DEF clean sheets</th><th scope="col">Idle</th></tr></thead>
      <tbody>{form.map((p,i)=><tr key={p.name+i}><th scope="row"><Name p={p}/></th><td>{p.matches}</td><td>{p.minutes}</td><td>{p.goals}</td><td>{p.assists}</td><td>{dec(p.gaPer90)}</td><td>{dec(p.averageRating)}</td><td><Trend values={p.ratingTrend}/></td><td>{pos(p.mostPlayedLast10)}</td><td>{pos(p.mostPlayedAll)}</td><td>{arch(p.archetype)}</td><td>{p.defenderCleanSheets}</td><td>{idle(p.idleSeconds)}{p.idlePct!=null&&p.idlePct>0&&<small> ({p.idlePct}%)</small>}</td></tr>)}</tbody></table></div>
    <p className="fine-print">Each player’s own pro character only; nothing from teammates or bots is added to a player. “Last 10” means RB Tiquicia’s last 10 saved matches. G+A per 90 needs at least 90 minutes. EA only gives broad positions (GK, DEF, MID, FWD) and archetypes as numbers. Idle is time the player stood still without input.</p>
  </div>;
}

function Keepers({keepers}:{keepers:Data['keepers']}){
  return <div className="tq-ea-squad"><h3>Goalkeepers</h3>
    {keepers.length===0?<p className="tq-empty">No RB Tiquicia player has played in goal in a saved match yet. EA doesn’t give stats for an AI goalkeeper.</p>
      :<div className="tq-ea-table-wrap"><table className="tq-ea-table"><thead><tr><th scope="col">Goalkeeper</th><th scope="col">Matches in goal</th><th scope="col">Saves</th><th scope="col">Conceded</th><th scope="col">Save %</th><th scope="col">Clean sheets</th></tr></thead>
        <tbody>{keepers.map((k,i)=><tr key={k.name+i}><th scope="row"><Name p={k}/></th><td>{k.matches}</td><td>{k.saves}</td><td>{k.goalsConceded}</td><td>{show(k.savePct,'%')}</td><td>{k.cleanSheets}</td></tr>)}</tbody></table></div>}
    <p className="fine-print">Only matches where the player was in goal count. Save % = saves ÷ (saves + goals conceded).</p>
  </div>;
}

function Others({others,manage}:{others:Data['otherNames'];manage:NonNullable<Manage>}){
  return <div className="tq-ea-others"><h3>Other players in saved matches</h3>
    <p className="fine-print">Not in the current squad, but named in saved match details. Only you see this list.</p>
    <ul>{others.map(o=><li key={o.name}><span>{o.name}{o.hidden&&<span className="tq-ea-hidden"> (hidden)</span>}</span><HideButton name={o.name} hidden={o.hidden} manage={manage}/></li>)}</ul></div>;
}

function Trophies({trophies}:{trophies:Data['trophies']}){
  return <div className="tq-ea-squad"><h3><Trophy size={16} className="tq-ea-icon"/> Trophies and playoffs</h3>
    {trophies==null?<p className="tq-empty">Not loaded yet. It appears after the next update.</p>
      :trophies.length===0?<p className="tq-empty">EA lists no playoff achievements for RB Tiquicia yet.</p>
      :<ul className="tq-ea-trophies">{trophies.map((t,i)=><li key={i}>{t.map(([k,v])=><span key={k}><small>{k}</small> {v}</span>)}</li>)}</ul>}
    <p className="fine-print">Shown exactly as EA sends it; EA hasn’t documented this list.</p>
  </div>;
}

function Estimates({estimates}:{estimates:Data['estimates']}){
  const [group,setGroup]=useState(EVENT_GROUPS[0].group);
  if(!estimates.length)return null;
  const g=EVENT_GROUPS.find(x=>x.group===group)!;
  return <div className="tq-ea-squad"><div className="tq-ea-subhead"><h3>Estimated stats <span className="tq-ea-est">Estimate</span></h3>
    <div className="tq-ea-filters" role="group" aria-label="Estimated stat group">{EVENT_GROUPS.map(x=><button key={x.group} type="button" className={'tq-ea-filter'+(group===x.group?' active':'')} aria-pressed={group===x.group} onClick={()=>setGroup(x.group)}>{x.group}</button>)}</div></div>
    <div className="tq-ea-table-wrap"><table className="tq-ea-table"><thead><tr><th scope="col">Player</th><th scope="col">Matches used</th>{g.stats.map(st=><th key={st.key} scope="col">{st.label}</th>)}</tr></thead>
      <tbody>{estimates.map((e,i)=><tr key={e.name+i}><th scope="row"><Name p={e}/></th><td>{e.rowsUsed} of {e.rowsTotal}</td>{g.stats.map(st=><td key={st.key}>{e.rowsUsed?e.totals[st.key]:NO}</td>)}</tr>)}</tbody></table></div>
    <p className="fine-print">Decoded from EA’s undocumented match events, so treat these as estimates. Matches where EA’s event data looks incomplete are left out, which is why “matches used” can be lower than matches played.</p>
  </div>;
}
