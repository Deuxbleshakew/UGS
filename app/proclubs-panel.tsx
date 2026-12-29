'use client';
import {useEffect,useState} from 'react';
import {api} from './ui';

type Tag={gamertag:string;matches:number;playerId:string|null;source:'manual'|'automatic'|'blocked'|null;counted:number;bonus:number};
type Claim={gamertag:string;playerId:string;playerName:string};
type State={claims:Claim[];startedAt:string|null;cap:number;matchCount:number;gamertags:Tag[]};

/** Organizer-only: review saved RB Tiquicia players, link them and switch the bonus on. */
export function ProClubsPanel({tid,players,onChanged}:{tid:string;players:{id:string;name:string}[];onChanged:()=>unknown}){
  const [state,setState]=useState<State|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[date,setDate]=useState('');
  async function load(){try{setState(await api<State>('tournament/'+tid+'/proclubs'));}catch(e){setError((e as Error).message);}}
  useEffect(()=>{void load();},[tid]);
  async function run(path:string,body:unknown){
    setBusy(true);setError('');
    try{await api('tournament/'+tid+'/proclubs/'+path,body);await load();await onChanged();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  if(!state)return error?<p className="inline-error" role="alert">{error}</p>:null;
  const on=!!state.startedAt,automatic=state.gamertags.filter(t=>t.source==='automatic').length;
  return <section className="panel proclubs-panel">
    <div><h3>Pro Clubs bonus (RB Tiquicia)</h3>
      <p className="muted">Uses the RB Tiquicia matches already saved on this site. Only games of 45+ minutes count; forfeits do not. Each linked player gets a small Elo bonus or penalty, capped at ±{state.cap}. Status: <b>{on?'on, counting matches from '+new Date(state.startedAt!).toLocaleString():'off'}</b>.</p></div>
    <div className="notice"><b>Review player links before turning on.</b> {automatic} gamertag{automatic===1?'':'s'} matched automatically by player name or RB Tiquicia roster. Use the dropdown to correct or exclude a match.</div>
    <div className="filterbar">
      {!on&&<button className="btn primary" disabled={busy} onClick={()=>void run('start',{startedAt:date?new Date(date).toISOString():new Date().toISOString()})}>Turn on{date?' from date':' from now'}</button>}
      {!on&&<label className="field">Start date (optional)<input type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/></label>}
      {on&&<button className="btn secondary" disabled={busy} onClick={()=>void run('start',{startedAt:null})}>Turn off</button>}
    </div>
    {state.claims.length>0&&<div className="notice"><b>Players asking to link their gamertag</b>{state.claims.map(c=><div key={c.gamertag} className="filterbar"><span><b>{c.playerName}</b> says <b>{c.gamertag}</b> is theirs</span><button className="btn primary" disabled={busy} onClick={()=>void run('link',{gamertag:c.gamertag,playerId:c.playerId})}>Approve</button><button className="btn secondary" disabled={busy} onClick={()=>void run('link',{gamertag:c.gamertag,playerId:null})}>Reject</button></div>)}</div>}
    {error&&<p className="inline-error" role="alert">{error}</p>}
    {state.gamertags.length?<div className="table-scroll"><table><thead><tr><th>Gamertag</th><th>Saved matches</th><th>Linked player</th><th>Counted</th><th>Bonus</th></tr></thead><tbody>
      {state.gamertags.map(t=><tr key={t.gamertag}><td><b>{t.gamertag}</b></td><td>{t.matches}</td>
        <td><select aria-label={'Player for '+t.gamertag} value={t.playerId??''} disabled={busy} onChange={e=>void run('link',{gamertag:t.gamertag,playerId:e.target.value||null})}><option value="">Not linked</option>{players.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><small>{t.source==='automatic'?'Matched automatically':t.source==='manual'?'Set by organizer':t.source==='blocked'?'Excluded by organizer':'Needs a link'}</small></td>
        <td>{t.counted}</td><td>{t.bonus>0?'+':''}{t.bonus.toFixed(1)}</td></tr>)}
    </tbody></table></div>:<p className="muted">No saved RB Tiquicia player matches yet. Refresh the club's EA stats first.</p>}
  </section>;
}
