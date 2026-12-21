'use client';
import {useState,type ReactNode} from 'react';
import {Award,CalendarRange,Crown,Flame,Medal,Users} from 'lucide-react';
import type {EaClubView} from '@/lib/ea-club';
import {SortTable,type Col} from './tiquicia-sort';

type Data=NonNullable<EaClubView['data']>;
type I=Data['insights'];
type Person={name:string;hidden:boolean;photo:{id:string;version:number}|null};
type Ref={opponent:string;goalsFor:number|null;goalsAgainst:number|null;playedAt:string;type:string};
const NO='No data';
const day=(iso:string)=>new Date(iso).toLocaleDateString(undefined,{dateStyle:'medium'});
const score=(m:Ref)=>`${m.goalsFor??'?'}–${m.goalsAgainst??'?'}`;
const vs=(m:Ref)=>`${score(m)} vs ${m.opponent}, ${day(m.playedAt)}`;
const rec=(r:{wins:number;draws:number;losses:number})=>`${r.wins}W ${r.draws}D ${r.losses}L`;
const pctText=(n:number|null)=>n==null?NO:`${n}%`;
const hourText=(h:number)=>`${h%12||12} ${h<12?'AM':'PM'}`;

function Face({p,size=26}:{p:Person;size?:number}){
  const [failed,setFailed]=useState(false);
  const init=p.name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
  return <span className="tq-ea-face" style={{width:size,height:size}}>{p.photo&&!failed?<img src={`/api/tiquicia-photo/${encodeURIComponent(p.photo.id)}?v=${p.photo.version}`} alt="" width={size} height={size} onError={()=>setFailed(true)}/>:<span aria-hidden="true">{init}</span>}</span>;
}
const Who=({p,extra}:{p:Person;extra?:string})=><span className="tq-ea-who"><Face p={p}/><span>{p.name}{p.hidden&&<span className="tq-ea-hidden"> (hidden)</span>}{extra&&<small>{extra}</small>}</span></span>;
const People=({list}:{list:Person[]})=>list.length?<span className="tq-ea-people">{list.map((p,i)=><Who key={p.name+i} p={p}/>)}</span>:<>{NO}</>;

/** Awards, records and other insights, all worked out from saved EA matches. Display only. */
export default function EaInsights({data,part}:{data:Data;part:'overview'|'players'|'records'}){
  const i=data.insights;
  if(part==='overview')return <><Recap recap={i.recap}/><Awards awards={i.awards}/></>;
  if(part==='players')return <HallOfFame data={data}/>;
  return <><Records r={i.records}/><HeadToHead i={i}/><WithWithout rows={i.withWithout}/><Combos c={i.combos}/><TimeOfDay rows={i.timeOfDay}/><Patterns i={i}/><Calendar c={i.calendar}/></>;
}

function Recap({recap}:{recap:I['recap']}){
  return <div className="tq-ea-section"><h3><CalendarRange size={16}/> Weekly recap</h3>
    <div className="tq-ea-cards">{recap.map(w=><div key={w.title} className="tq-ea-card">
      <p className="tq-ea-card-title"><b>{w.title}</b> <small>{w.label}</small></p>
      {w.record.played===0?<p className="tq-empty">No saved matches.</p>:<dl className="tq-ea-mini">
        <div><dt>Games</dt><dd>{w.record.played} · {rec(w.record)}</dd></div>
        <div><dt>Goals</dt><dd>{w.record.goalsFor}–{w.record.goalsAgainst}</dd></div>
        <div><dt>Top scorer</dt><dd>{w.topGoals==null?NO:<><People list={w.topScorers}/> <small>({w.topGoals})</small></>}</dd></div>
        <div><dt>Best rating</dt><dd>{w.bestRating?<><Who p={w.bestRating}/> <small>{w.bestRating.rating.toFixed(1)} vs {w.bestRating.opponent}</small></>:NO}</dd></div>
        <div><dt>Man of the match</dt><dd>{w.motm.length?<span className="tq-ea-people">{w.motm.map((m,k)=><Who key={m.name+k} p={m} extra={`${m.count}×`}/>)}</span>:NO}</dd></div>
      </dl>}</div>)}</div>
  </div>;
}

const KINDS=[['week','Week'],['month','Month'],['year','Year']] as const;
const ICONS:Record<string,typeof Award>={player:Crown,goals:Medal,assists:Users,motm:Award,minutes:Flame,glove:Medal,wall:Medal,match:Award};
function Awards({awards}:{awards:I['awards']}){
  const [kind,setKind]=useState<'week'|'month'|'year'>('month'),[picked,setPicked]=useState<Record<string,string>>({});
  const set=awards.find(a=>a.kind===kind)!,key=picked[kind]??set.periods[0]?.key,period=set.periods.find(p=>p.key===key)??set.periods[0];
  return <div className="tq-ea-section"><div className="tq-ea-subhead"><h3><Award size={16}/> Awards</h3>
    <div className="tq-ea-filters" role="group" aria-label="Award period">{KINDS.map(([k,t])=><button key={k} type="button" className={'tq-ea-filter'+(kind===k?' active':'')} aria-pressed={kind===k} onClick={()=>setKind(k)}>{t}</button>)}</div></div>
    {period&&<label className="tq-ea-period">{kind==='week'?'Week of':kind==='month'?'Month':'Year'}{' '}
      <select value={period.key} onChange={e=>setPicked({...picked,[kind]:e.target.value})}>{set.periods.map(p=><option key={p.key} value={p.key}>{p.label}{p.inProgress?' · now':''}</option>)}</select></label>}
    {period&&<p className="fine-print">{period.inProgress&&<span className="tq-ea-live">In progress</span>} {period.record.played} saved match{period.record.played===1?'':'es'}{period.record.played>0&&` · ${rec(period.record)} · goals ${period.record.goalsFor}–${period.record.goalsAgainst}`}</p>}
    {!period||period.awards.length===0?<p className="tq-empty">No saved matches in this {kind} yet.</p>
      :<><ul className="tq-ea-awards">{period.awards.filter(a=>a.value).map(a=>{const Icon=ICONS[a.id]??Award;return <li key={a.id}>
        <span className="tq-ea-award-title"><Icon size={15}/> {a.title}</span>
        {a.id==='match'?(a.match?.length?a.match.map((m,k)=><span key={k} className="tq-ea-award-match">{vs(m)} <small>({m.type})</small></span>):<span className="tq-empty">No win yet</span>)
          :a.winners.length?<People list={a.winners}/>:<span className="tq-empty">No winner yet</span>}
        {a.value&&<small>{a.value}{a.winners.length>1&&' each (shared)'}</small>}</li>;})}</ul>
        {period.awards.some(a=>!a.value)&&<p className="tq-ea-nowinner">No winner yet: {period.awards.filter(a=>!a.value).map(a=>a.title).join(', ')}</p>}</>}
    <p className="fine-print">Weeks run Monday to Sunday, New York time. Player of the {kind} needs at least {set.minMatches} matches and Golden Glove at least {set.minKeeper} in goal, so one great game can’t win it. Ties share the award. Awards come only from saved EA matches, never from tournament results or Elo.</p>
  </div>;
}

function Records({r}:{r:I['records']}){
  type Row={k:string;v:ReactNode};
  const rows=(list:(Person&Ref&{value:number})[],fmt:(v:number)=>string)=>list.length?<span className="tq-ea-people">{list.map((x,k)=><Who key={x.name+k} p={x} extra={`${fmt(x.value)} · ${vs(x)}`}/>)}</span>:NO;
  const s=r.streaks,span=(x:{length:number;from:string;to:string}|null)=>x?`${x.length} match${x.length===1?'':'es'} (${day(x.from)} – ${day(x.to)})`:NO;
  const items:Row[]=[
    {k:'Most goals in a match',v:rows(r.mostGoals,v=>`${v} goal${v===1?'':'s'}`)},
    {k:'Most assists in a match',v:rows(r.mostAssists,v=>`${v} assist${v===1?'':'s'}`)},
    {k:'Highest match rating',v:rows(r.highestRating,v=>v.toFixed(1))},
    {k:'Hat-tricks',v:r.hatTricks.length?<span className="tq-ea-people">{r.hatTricks.map((h,k)=><Who key={h.name+k} p={h} extra={`${h.count}×`}/>)}</span>:'None yet'},
    {k:'Biggest win',v:r.biggestWin?vs(r.biggestWin):NO},{k:'Biggest loss',v:r.biggestLoss?vs(r.biggestLoss):NO},
    {k:'Highest-scoring match',v:r.mostGoalsInGame?vs(r.mostGoalsInGame):NO},
    {k:'Longest win streak',v:span(s.wins)},{k:'Longest unbeaten streak',v:span(s.unbeaten)}];
  return <div className="tq-ea-section"><h3><Medal size={16}/> Records</h3>
    <dl className="tq-ea-records">{items.map(x=><div key={x.k}><dt>{x.k}</dt><dd>{x.v}</dd></div>)}</dl>
    <p className="fine-print">From every saved match, league and friendly. Streaks only count saved matches, so a gap in saved history can cut one short.</p>
  </div>;
}

function HallOfFame({data}:{data:Data}){
  const career=data.hasCareer;
  const pick=(f:(p:Data['squad'][number])=>number|null|undefined)=>data.squad.map(p=>({p,v:f(p)??0})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v).slice(0,5);
  const lists:[string,ReturnType<typeof pick>][]=[
    ['Top scorers',pick(p=>career?p.career?.goals:p.goals)],['Top assisters',pick(p=>career?p.career?.assists:p.assists)],
    ['Most man of the match',pick(p=>career?p.career?.manOfTheMatch:p.manOfTheMatch)],['Most games',pick(p=>career?p.career?.games:p.games)]];
  if(lists.every(([,l])=>!l.length))return null;
  return <div className="tq-ea-section"><h3><Crown size={16}/> Hall of Fame</h3>
    <div className="tq-ea-cards">{lists.map(([title,l])=><div key={title} className="tq-ea-card"><p className="tq-ea-card-title"><b>{title}</b></p>
      {l.length?<ol className="tq-ea-hof">{l.map(({p,v},k)=><li key={p.name+k}><Who p={p}/><b>{v}</b></li>)}</ol>:<p className="tq-empty">{NO}</p>}</div>)}</div>
    <p className="fine-print">{career?'Career totals at RB Tiquicia, as EA reports them.':'Season totals as EA reports them (career totals load with the next update).'} Current squad members only.</p>
  </div>;
}

function Calendar({c}:{c:I['calendar']}){
  const byDate=new Map(c.days.map(d=>[d.date,d]));
  const start=Date.UTC(+c.start.slice(0,4),+c.start.slice(5,7)-1,+c.start.slice(8,10));
  const weeks=Array.from({length:26},(_,w)=>Array.from({length:7},(_,d)=>new Date(start+(w*7+d)*86400_000).toISOString().slice(0,10)));
  const total=c.days.reduce((a,d)=>a+d.played,0),active=c.days.length;
  const level=(n:number)=>n===0?0:n<=2?1:n<=4?2:n<=7?3:4;
  return <div className="tq-ea-section"><h3><CalendarRange size={16}/> Activity, last 26 weeks</h3>
    <div className="tq-ea-cal-wrap"><div className="tq-ea-cal" role="img" aria-label={`${total} saved matches on ${active} days in the last 26 weeks`}>
      {weeks.map((w,k)=><div key={k} className="tq-ea-cal-week">{w.map(date=>{const x=byDate.get(date),future=date>c.end;
        return <span key={date} className={`tq-ea-cal-day l${future?'x':level(x?.played??0)}`} title={future?'':x?`${day(date+'T12:00:00Z')}: ${x.played} match${x.played===1?'':'es'} · ${rec(x)}`:`${day(date+'T12:00:00Z')}: no matches`}/>;})}</div>)}
    </div></div>
    <p className="fine-print">{total} saved match{total===1?'':'es'} on {active} day{active===1?'':'s'}. Each column is a week, Monday at the top. Darker means more matches; hover or tap a day for its results.</p>
  </div>;
}

type H=I['headToHead'][number];
function HeadToHead({i}:{i:I}){
  if(!i.headToHead.length)return null;
  const cols:Col<H>[]=[{id:'opp',label:'Opponent',value:h=>h.opponent},{id:'played',label:'Played',value:h=>h.played},{id:'w',label:'W',value:h=>h.wins},{id:'d',label:'D',value:h=>h.draws},{id:'l',label:'L',value:h=>h.losses},
    {id:'gf',label:'Goals for',value:h=>h.goalsFor},{id:'ga',label:'Goals against',value:h=>h.goalsAgainst},{id:'winPct',label:'Win %',value:h=>h.winPct,cell:h=>pctText(h.winPct)},
    {id:'ppg',label:'Points per game',value:h=>h.points,cell:h=>h.points==null?NO:h.points.toFixed(1)},{id:'last',label:'Last played',value:h=>h.lastPlayed,cell:h=>day(h.lastPlayed)}];
  return <div className="tq-ea-section"><h3>Head-to-head</h3>
    {(i.toughest||i.easiest)&&<p className="tq-ea-note">{i.toughest&&<>Toughest opponent: <b>{i.toughest}</b>. </>}{i.easiest&&i.easiest!==i.toughest&&<>Easiest: <b>{i.easiest}</b>.</>}</p>}
    <SortTable id="h2h" rows={i.headToHead} cols={cols} defaultSort="played" rowKey={h=>h.opponent}/>
    <p className="fine-print">By opponent club name, from saved matches. Toughest and easiest need at least 2 games and use points per game (3 for a win, 1 for a draw).</p>
  </div>;
}

type WW=I['withWithout'][number];
function WithWithout({rows}:{rows:I['withWithout']}){
  if(!rows.length)return null;
  const cols:Col<WW>[]=[{id:'name',label:'Player',value:r=>r.name,cell:r=><Who p={r}/>},{id:'withN',label:'Matches with',value:r=>r.withMatches},{id:'withPct',label:'Win % with',value:r=>r.withPct,cell:r=>pctText(r.withPct)},
    {id:'woN',label:'Matches without',value:r=>r.withoutMatches},{id:'woPct',label:'Win % without',value:r=>r.withoutPct,cell:r=>pctText(r.withoutPct)},
    {id:'diff',label:'Difference',value:r=>r.difference,cell:r=>r.difference==null?NO:<span className={r.difference>0?'tq-up':r.difference<0?'tq-down':''}>{r.difference>0?'+':''}{r.difference} pts</span>}];
  return <div className="tq-ea-section"><h3>With and without</h3>
    <SortTable id="with-without" rows={rows} cols={cols} defaultSort="diff" rowKey={(r,k)=>r.name+k}/>
    <p className="fine-print">Team win % in saved matches each player played, compared with the ones they didn’t. Players with at least 3 matches. It shows a pattern, not cause and effect.</p>
  </div>;
}

function Combos({c}:{c:I['combos']}){
  if(!c.pairs.length&&!c.trios.length)return null;
  const list=(title:string,l:I['combos']['pairs'])=><div className="tq-ea-card"><p className="tq-ea-card-title"><b>{title}</b></p>
    {l.length?<ol className="tq-ea-combos">{l.map((x,k)=><li key={k}>
      <span className="tq-ea-stack" aria-hidden="true">{x.players.map((p,j)=><Face key={p.name+j} p={p} size={24}/>)}</span>
      <span className="tq-ea-combo-names">{x.players.map(p=>p.name).join(' + ')}<small>{rec(x)} · {x.played} matches</small></span>
      <span className="tq-ea-combo-pct"><b>{x.winPct}%</b><span className="tq-ea-bar"><i style={{width:`${x.winPct}%`}}/></span></span></li>)}</ol>:<p className="tq-empty">Not enough matches together yet.</p>}</div>;
  return <div className="tq-ea-section"><h3><Users size={16}/> Best combos</h3>
    <div className="tq-ea-cards">{list('Pairs',c.pairs)}{list('Trios',c.trios)}</div>
    <p className="fine-print">Players who played together in at least 3 saved matches, best win % first.</p>
  </div>;
}

type TD=I['timeOfDay'][number];
function TimeOfDay({rows}:{rows:I['timeOfDay']}){
  if(!rows.length)return null;
  const cols:Col<TD>[]=[{id:'hour',label:'Hour',value:r=>r.hour,cell:r=>hourText(r.hour)},{id:'played',label:'Played',value:r=>r.played},{id:'w',label:'W',value:r=>r.wins},{id:'d',label:'D',value:r=>r.draws},{id:'l',label:'L',value:r=>r.losses},
    {id:'winPct',label:'Win %',value:r=>r.winPct,cell:r=>pctText(r.winPct)},{id:'gf',label:'Goals for',value:r=>r.goalsFor},{id:'ga',label:'Goals against',value:r=>r.goalsAgainst}];
  return <div className="tq-ea-section"><h3>Time of day</h3>
    <SortTable id="time-of-day" rows={rows} cols={cols} defaultSort="played" rowKey={r=>String(r.hour)}/>
    <p className="fine-print">When each saved match ended, in New York time.</p>
  </div>;
}

function Patterns({i}:{i:I}){
  const p=i.patterns,q=i.quits;
  if(!q.matches)return null;
  const share=(n:number)=>p.scored?` (${Math.round(n/p.scored*100)}%)`:'';
  const items:[string,string][]=[['Won by 1',`${p.winBy1}${share(p.winBy1)}`],['Won by 2',`${p.winBy2}${share(p.winBy2)}`],['Won by 3+',`${p.winBy3}${share(p.winBy3)}`],['Draws',`${p.draws}${share(p.draws)}`],
    ['Lost by 1',`${p.lossBy1}${share(p.lossBy1)}`],['Lost by 2',`${p.lossBy2}${share(p.lossBy2)}`],['Lost by 3+',`${p.lossBy3}${share(p.lossBy3)}`],
    ['We quit early',`${q.us} of ${q.matches} (${Math.round(q.us/q.matches*100)}%)`],['Opponent quit early',`${q.them} of ${q.matches} (${Math.round(q.them/q.matches*100)}%)`]];
  return <div className="tq-ea-section"><h3>Score patterns and quit rate</h3>
    <dl className="tq-ea-summary tq-ea-three">{items.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <p className="fine-print">From saved matches with a known score. “Quit early” uses EA’s flag for a match won because the other side left.</p>
  </div>;
}
