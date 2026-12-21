// EA Pro Clubs stats for RB Tiquicia. Display-only by design: this module reads and
// writes only the ea_club_* tables and never touches fixtures, standings or Elo.
// Page visits read saved data; only the organizer's "Refresh now" contacts EA.
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {database} from '@/scripts/local-store.mjs';
import {AccountAccessError} from './account-access';

export const EA_CLUB_ID='483712';
const BASE='https://proclubs.ea.com/api/fc/';
const TIMEOUT_MS=10_000,GAP_MS=1_000,MAX_BYTES=1024*1024,COOLDOWN_MS=60_000,KEEP_MATCHES=200;
const MATCH_TYPES=['leagueMatch','friendlyMatch'] as const;
type MatchType=typeof MATCH_TYPES[number];
type Actor={userId:string;isOwner:boolean};
type Fetcher=typeof fetch;
const db=()=>database() as DatabaseSync;
function fail(m:string,s=400):never{throw new AccountAccessError(m,s);}

export type EaOutcome='success'|'http_error'|'timeout'|'unreachable'|'bad_response'|'error';
class EaFetchError extends Error{
  readonly outcome:EaOutcome;readonly httpStatus:number|null;
  constructor(outcome:EaOutcome,httpStatus:number|null,message:string){super(message);this.outcome=outcome;this.httpStatus=httpStatus;}
}

type Raw=Record<string,unknown>;
const obj=(v:unknown):Raw=>v&&typeof v==='object'&&!Array.isArray(v)?v as Raw:{};
const str=(v:unknown,max=80)=>typeof v==='string'||typeof v==='number'?String(v).trim().slice(0,max):'';
/** EA sends most numbers as strings. Missing or non-numeric values stay null ("No data"). */
function num(v:unknown):number|null{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null;}

async function readLimited(response:Response){
  const reader=response.body?.getReader();if(!reader)return '';
  const decoder=new TextDecoder();let text='',length=0;
  for(;;){const {done,value}=await reader.read();if(done)return text+decoder.decode();
    length+=value.byteLength;if(length>MAX_BYTES){await reader.cancel();throw new EaFetchError('bad_response',response.status,'EA sent more data than expected.');}
    text+=decoder.decode(value,{stream:true});}
}
/** One honest, read-only GET. Identifies itself; an EA refusal is reported, never worked around. */
async function getEa(fetcher:Fetcher,endpoint:string,params:Record<string,string>,timeoutMs:number):Promise<unknown>{
  const url=BASE+endpoint+'?'+new URLSearchParams({platform:'common-gen5',...params});
  const signal=AbortSignal.timeout(timeoutMs);let status:number|null=null;
  try{
    const response=await fetcher(url,{method:'GET',redirect:'manual',cache:'no-store',signal,headers:{Accept:'application/json','User-Agent':'UGS-Matchroom-Club-Stats/1.0'}});
    status=response.status;
    if(status!==200){void response.body?.cancel().catch(()=>undefined);throw new EaFetchError('http_error',status,status===403?'EA refused this server (HTTP 403).':`EA answered with HTTP ${status}.`);}
    const text=await readLimited(response);
    try{return JSON.parse(text);}catch{throw new EaFetchError('bad_response',status,'EA sent data that could not be read.');}
  }catch(e){
    if(e instanceof EaFetchError)throw e;
    if(signal.aborted)throw new EaFetchError('timeout',status,`EA did not finish answering within ${timeoutMs/1000} seconds.`);
    throw new EaFetchError('unreachable',status,'This server could not complete a connection to EA.');
  }
}

type Fetched={info:Raw;overall:Raw;members:Raw[];matches:{type:MatchType;raw:Raw}[]};
const bad=(m:string)=>new EaFetchError('bad_response',200,m);
/** Checks every payload is about our club before anything is saved. */
function validate(info:unknown,overall:unknown,members:unknown,matches:{type:MatchType;list:unknown}[]):Fetched{
  const i=obj(obj(info)[EA_CLUB_ID]);if(!str(i.name))throw bad('EA did not send RB Tiquicia’s club details.');
  const o=Array.isArray(overall)?obj(overall.find(x=>str(obj(x).clubId)===EA_CLUB_ID)):{};if(!str(o.clubId))throw bad('EA did not send RB Tiquicia’s club record.');
  const m=obj(members).members;if(!Array.isArray(m))throw bad('EA did not send the squad.');
  const out:Fetched['matches']=[];
  for(const {type,list} of matches){
    if(!Array.isArray(list))throw bad('EA did not send the match list.');
    for(const x of list){const r=obj(x);if(!str(r.matchId)||!obj(r.clubs)[EA_CLUB_ID]||num(r.timestamp)==null)throw bad('EA sent a match that is not RB Tiquicia’s.');out.push({type,raw:r});}
  }
  return {info:i,overall:o,members:m.map(obj).slice(0,60),matches:out};
}

export type RefreshOptions={fetcher?:Fetcher;timeoutMs?:number;gapMs?:number;now?:()=>number;sleep?:(ms:number)=>Promise<void>};
/** Organizer only. Five requests, one at a time, at least a second apart. Saves only if all succeed. */
export async function refreshEaClub(actor:Actor,options:RefreshOptions={}){
  if(!actor.isOwner)fail('Only the organizer can refresh EA stats.',403);
  const {fetcher=fetch,timeoutMs=TIMEOUT_MS,gapMs=GAP_MS,now=Date.now,sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms))}=options;
  const d=db(),started=now();
  // One refresh at a time, also across workers; the lock doubles as a cooldown.
  if(d.prepare('UPDATE ea_club_settings SET refresh_lock_until=? WHERE id=1 AND refresh_lock_until<=?').run(started+COOLDOWN_MS,started).changes!==1){
    const until=(d.prepare('SELECT refresh_lock_until AS u FROM ea_club_settings WHERE id=1').get() as {u:number}).u;
    fail(`A refresh ran recently. Try again in ${Math.max(1,Math.ceil((until-started)/1000))} seconds.`,429);
  }
  let outcome:EaOutcome='error',httpStatus:number|null=null,message='';
  try{
    let first=true;
    const get=async(endpoint:string,params:Record<string,string>)=>{if(!first)await sleep(gapMs);first=false;return getEa(fetcher,endpoint,params,timeoutMs);};
    const info=await get('clubs/info',{clubIds:EA_CLUB_ID});
    const overall=await get('clubs/overallStats',{clubIds:EA_CLUB_ID});
    const members=await get('members/stats',{clubId:EA_CLUB_ID});
    const lists=[];for(const type of MATCH_TYPES)lists.push({type,list:await get('clubs/matches',{clubIds:EA_CLUB_ID,matchType:type,maxResultCount:'10'})});
    const data=validate(info,overall,members,lists),at=new Date(now()).toISOString();
    d.exec('BEGIN IMMEDIATE');
    try{
      d.prepare('INSERT INTO ea_club_snapshots(club_id,info_json,overall_json,members_json,fetched_at,fetched_by) VALUES(?,?,?,?,?,?) ON CONFLICT(club_id) DO UPDATE SET info_json=excluded.info_json,overall_json=excluded.overall_json,members_json=excluded.members_json,fetched_at=excluded.fetched_at,fetched_by=excluded.fetched_by')
        .run(EA_CLUB_ID,JSON.stringify(data.info),JSON.stringify(data.overall),JSON.stringify(data.members),at,actor.userId);
      const upsert=d.prepare('INSERT INTO ea_club_matches(club_id,match_id,match_type,played_at,raw_json,first_seen_at) VALUES(?,?,?,?,?,?) ON CONFLICT(club_id,match_id) DO UPDATE SET raw_json=excluded.raw_json');
      for(const {type,raw} of data.matches)upsert.run(EA_CLUB_ID,str(raw.matchId,40),type,new Date(num(raw.timestamp)!*1000).toISOString(),JSON.stringify(raw),at);
      d.prepare('DELETE FROM ea_club_matches WHERE club_id=? AND match_id NOT IN (SELECT match_id FROM ea_club_matches WHERE club_id=? ORDER BY played_at DESC LIMIT ?)').run(EA_CLUB_ID,EA_CLUB_ID,KEEP_MATCHES);
      d.exec('COMMIT');
    }catch(e){if(d.isTransaction)d.exec('ROLLBACK');throw e;}
    outcome='success';httpStatus=200;message=`Saved ${data.members.length} squad members and ${data.matches.length} recent matches.`;
  }catch(e){
    if(!(e instanceof EaFetchError))throw e;
    outcome=e.outcome;httpStatus=e.httpStatus;message=e.message+' The previously saved stats were kept.';
  }finally{
    d.prepare('UPDATE ea_club_settings SET last_attempt_at=?,last_outcome=?,last_http_status=?,last_message=? WHERE id=1').run(new Date(now()).toISOString(),outcome,httpStatus,message||'The refresh did not finish.');
  }
  return readEaClub(actor);
}

export function setEaClubPlayerHidden(actor:Actor,raw:unknown){
  if(!actor.isOwner)fail('Only the organizer can hide player names.',403);
  const {name,hidden}=z.object({name:z.string().trim().min(1).max(40),hidden:z.boolean()}).parse(raw);
  if(hidden)db().prepare('INSERT INTO ea_club_hidden_players(name,hidden_by,hidden_at) VALUES(?,?,?) ON CONFLICT(name) DO NOTHING').run(name,actor.userId,new Date().toISOString());
  else db().prepare('DELETE FROM ea_club_hidden_players WHERE name=?').run(name);
  return readEaClub(actor);
}

export function setEaClubEnabled(actor:Actor,raw:unknown){
  if(!actor.isOwner)fail('Only the organizer can change this setting.',403);
  const {enabled}=z.object({enabled:z.boolean()}).parse(raw);
  db().prepare('UPDATE ea_club_settings SET enabled=?,updated_by=?,updated_at=? WHERE id=1').run(enabled?1:0,actor.userId,new Date().toISOString());
  return readEaClub(actor);
}

function resultOf(us:Raw,them:Raw):'win'|'draw'|'loss'|'unknown'{
  // A result is only shown alongside a score: without both scores it is unknown, whatever else EA sent.
  const f=num(us.goals),a=num(us.goalsAgainst)??num(them.goals);
  if(f==null||a==null)return 'unknown';
  // League matches set wins/ties/losses; friendlies leave them at 0, so the score decides.
  if(str(us.wins)==='1')return 'win';if(str(us.losses)==='1')return 'loss';if(str(us.ties)==='1')return 'draw';
  return f>a?'win':f<a?'loss':'draw';
}
const HIDDEN='Hidden player';
type Names={hidden:Set<string>;owner:boolean};
/** Hidden names are replaced for members; the organizer still sees them, marked as hidden. */
function nameOf(raw:string,names:Names){
  const hidden=names.hidden.has(raw.toLowerCase());
  return {name:hidden&&!names.owner?HIDDEN:raw,hidden};
}
const POSITIONS:Record<string,string>={goalkeeper:'GK',defender:'DEF',midfielder:'MID',forward:'FWD'};
const pct=(made:number|null,attempts:number|null)=>made==null||!attempts?null:Math.round(made/attempts*100);
function matchView(type:string,raw:Raw,names:Names){
  const clubs=obj(raw.clubs),us=obj(clubs[EA_CLUB_ID]),oppId=Object.keys(clubs).find(k=>k!==EA_CLUB_ID)??'',them=obj(clubs[oppId]);
  // Only RB Tiquicia's own players are returned; opponents appear by club name only.
  const players=Object.values(obj(obj(raw.players)[EA_CLUB_ID])).map(obj).map(p=>({
    ...nameOf(str(p.playername,40)||'Unknown',names),position:POSITIONS[str(p.pos)]??str(p.pos,20),rating:num(p.rating),goals:num(p.goals),assists:num(p.assists),
    shots:num(p.shots),passPct:pct(num(p.passesmade),num(p.passattempts)),tacklePct:pct(num(p.tacklesmade),num(p.tackleattempts)),
    manOfTheMatch:str(p.mom)==='1',minutes:num(p.secondsPlayed)==null?null:Math.round(num(p.secondsPlayed)!/60),
  })).sort((a,b)=>(b.rating??-1)-(a.rating??-1));
  return {matchId:str(raw.matchId,40),type:type==='friendlyMatch'?'Friendly':'League',playedAt:new Date(num(raw.timestamp)!*1000).toISOString(),
    opponent:str(obj(them.details).name)||'Unknown club',goalsFor:num(us.goals),goalsAgainst:num(us.goalsAgainst)??num(them.goals),
    result:resultOf(us,them),dnf:str(us.winnerByDnf)==='1'||str(them.winnerByDnf)==='1',players};
}

export type EaClubView=ReturnType<typeof readEaClub>;
/** Saved data only; never contacts EA. Members see nothing until the organizer turns it on. */
export function readEaClub(actor:Actor){
  const d=db();
  const s=d.prepare('SELECT enabled,last_attempt_at,last_outcome,last_http_status,last_message FROM ea_club_settings WHERE id=1').get() as {enabled:number;last_attempt_at:string|null;last_outcome:EaOutcome|null;last_http_status:number|null;last_message:string|null};
  const enabled=s.enabled===1;
  const status=actor.isOwner?{lastAttemptAt:s.last_attempt_at,lastOutcome:s.last_outcome,lastHttpStatus:s.last_http_status,lastMessage:s.last_message}:null;
  if(!enabled&&!actor.isOwner)return {enabled,canManage:false,status,data:null};
  const snap=d.prepare('SELECT info_json,overall_json,members_json,fetched_at FROM ea_club_snapshots WHERE club_id=?').get(EA_CLUB_ID) as {info_json:string;overall_json:string;members_json:string;fetched_at:string}|undefined;
  if(!snap)return {enabled,canManage:actor.isOwner,status,data:null};
  const names:Names={owner:actor.isOwner,hidden:new Set((d.prepare('SELECT name FROM ea_club_hidden_players').all() as {name:string}[]).map(r=>r.name.toLowerCase()))};
  const info=obj(JSON.parse(snap.info_json)),o=obj(JSON.parse(snap.overall_json)),members=(JSON.parse(snap.members_json) as unknown[]).map(obj);
  const matches=(d.prepare('SELECT match_type,raw_json FROM ea_club_matches WHERE club_id=? ORDER BY played_at DESC LIMIT 10').all(EA_CLUB_ID) as {match_type:string;raw_json:string}[]).map(r=>matchView(r.match_type,obj(JSON.parse(r.raw_json)),names));
  // Organizer only: everyone named in any saved match who is not in the current squad,
  // so former players can be hidden too.
  let otherNames:{name:string;hidden:boolean}[]=[];
  if(actor.isOwner){
    const squadNames=new Set(members.map(m=>str(m.name,40).toLowerCase())),seen=new Map<string,string>();
    for(const r of d.prepare('SELECT raw_json FROM ea_club_matches WHERE club_id=?').all(EA_CLUB_ID) as {raw_json:string}[])
      for(const p of Object.values(obj(obj(obj(JSON.parse(r.raw_json)).players)[EA_CLUB_ID])).map(obj)){
        const n=str(p.playername,40);if(n&&!squadNames.has(n.toLowerCase())&&!seen.has(n.toLowerCase()))seen.set(n.toLowerCase(),n);
      }
    otherNames=[...seen.values()].sort((a,b)=>a.localeCompare(b)).map(n=>({name:n,hidden:names.hidden.has(n.toLowerCase())}));
  }
  const saved=d.prepare("SELECT count(*) AS n,min(played_at) AS since FROM ea_club_matches WHERE club_id=?").get(EA_CLUB_ID) as {n:number;since:string|null};
  return {enabled,canManage:actor.isOwner,status,data:{
    fetchedAt:snap.fetched_at,savedMatches:saved.n,savedSince:saved.since,otherNames,
    club:{name:str(info.name)||'RB Tiquicia',stadium:str(obj(info.customKit).stadName),skillRating:num(o.skillRating),bestDivision:num(o.bestDivision),
      games:num(o.gamesPlayed),wins:num(o.wins),draws:num(o.ties),losses:num(o.losses),goalsFor:num(o.goals),goalsAgainst:num(o.goalsAgainst),
      winStreak:num(o.wstreak),unbeatenStreak:num(o.unbeatenstreak),promotions:num(o.promotions),relegations:num(o.relegations)},
    recent:matches,
    squad:members.map(m=>{const n=nameOf(str(m.name,40)||'Unknown',names);return {...n,proName:n.hidden&&!names.owner?'':str(m.proName,40),position:POSITIONS[str(m.favoritePosition)]??'',overall:num(m.proOverall),
      games:num(m.gamesPlayed),goals:num(m.goals),assists:num(m.assists),averageRating:num(m.ratingAve),manOfTheMatch:num(m.manOfTheMatch),
      passPct:num(m.passSuccessRate),tacklePct:num(m.tackleSuccessRate),shotPct:num(m.shotSuccessRate),winRate:num(m.winRate),redCards:num(m.redCards)};})
      .sort((a,b)=>(b.games??0)-(a.games??0)||a.name.localeCompare(b.name)),
  }};
}
