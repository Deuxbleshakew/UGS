'use client';
import {useEffect,useState} from 'react';
import {Upload} from 'lucide-react';
import {api} from './ui';

type Tag={gamertag:string;matches:number;playerId:string|null;counted:number;bonus:number};
type Claim={gamertag:string;playerId:string;playerName:string};
type State={claims:Claim[];startedAt:string|null;cap:number;matchCount:number;gamertags:Tag[]};

/** Organizer-only: upload the Club Report export, link gamertags to players and switch the bonus on. */
export function ProClubsPanel({tid,players,onChanged}:{tid:string;players:{id:string;name:string}[];onChanged:()=>unknown}){
  const [state,setState]=useState<State|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState(''),[date,setDate]=useState('');
  async function load(){try{setState(await api<State>(`tournament/${tid}/proclubs`));}catch(e){setError((e as Error).message);}}
  useEffect(()=>{void load();},[tid]);
  async function run(path:string,body:unknown,done?:(r:Record<string,unknown>)=>string){
    setBusy(true);setError('');setNote('');
    try{const r=await api<Record<string,unknown>>(`tournament/${tid}/proclubs/${path}`,body);if(done)setNote(done(r));await load();await onChanged();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function upload(file:File|undefined){
    if(!file)return;
    let json:unknown;try{json=JSON.parse(await file.text());}catch{setError('That file is not valid JSON.');return;}
    await run('import',json,r=>`Imported ${r.matches} matches: ${r.added} new player rows, ${r.skipped} already stored. ${Number(r.autoLinked)+Number(r.fileLinked)} gamertags linked automatically.${(r.unknownNames as string[]).length?` No single player found named: ${(r.unknownNames as string[]).join(', ')}.`:''}${r.turnedOn?' The bonus is now on: only matches from now on count.':''}`);
  }
  if(!state)return error?<p className="inline-error" role="alert">{error}</p>:null;
  const on=!!state.startedAt;
  return <section className="panel proclubs-panel">
    <div><h3>Pro Clubs bonus (RB Tiquicia)</h3>
      <p className="muted">Each linked player earns or loses a few Elo per Pro Clubs match, from the result, match rating, goals and assists, and man of the match. Only games of 45+ minutes count, total capped at ±{state.cap}. Status: <b>{on?`on, counting matches from ${new Date(state.startedAt!).toLocaleString()}`:'off'}</b>.</p></div>
    <div className="filterbar">
      <label className="btn secondary"><Upload size={16}/>Upload Club Report export<input type="file" accept="application/json,.json" hidden disabled={busy} onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/></label>
      {!on&&<button className="btn primary" disabled={busy} onClick={()=>void run('start',{startedAt:date?new Date(date).toISOString():new Date().toISOString()})}>Turn on{date?' from date':' from now'}</button>}
      {!on&&<label className="field">Start date (optional)<input type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/></label>}
      {on&&<button className="btn secondary" disabled={busy} onClick={()=>void run('start',{startedAt:null})}>Turn off</button>}
    </div>
    {state.claims.length>0&&<div className="notice"><b>Players asking to link their gamertag</b>{state.claims.map(c=><div key={c.gamertag} className="filterbar"><span><b>{c.playerName}</b> says <b>{c.gamertag}</b> is theirs</span><button className="btn primary" disabled={busy} onClick={()=>void run('link',{gamertag:c.gamertag,playerId:c.playerId})}>Approve</button><button className="btn secondary" disabled={busy} onClick={()=>void run('link',{gamertag:c.gamertag,playerId:null})}>Reject</button></div>)}</div>}
    {note&&<p className="notice">{note}</p>}{error&&<p className="inline-error" role="alert">{error}</p>}
    {state.gamertags.length?<div className="table-scroll"><table><thead><tr><th>Gamertag</th><th>Matches stored</th><th>Linked player</th><th>Counted</th><th>Bonus</th></tr></thead><tbody>
      {state.gamertags.map(t=><tr key={t.gamertag}><td><b>{t.gamertag}</b></td><td>{t.matches}</td>
        <td><select aria-label={`Player for ${t.gamertag}`} value={t.playerId??''} disabled={busy} onChange={e=>void run('link',{gamertag:t.gamertag,playerId:e.target.value||null})}><option value="">Not linked</option>{players.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
        <td>{t.counted}</td><td>{t.bonus>0?'+':''}{t.bonus.toFixed(1)}</td></tr>)}
    </tbody></table></div>:<p className="muted">No matches imported yet. Double-click Export-ProClubs.bat in the club-report folder, then upload proclubs-export.json from your Desktop. Gamertags that match a player's name link themselves; link the rest here.</p>}
  </section>;
}
