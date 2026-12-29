// EA Pro Clubs stats for RB Tiquicia. Display-only by design: this module reads and
// writes the ea_club_* tables, and only adds rows to the RB Tiquicia roster. It never
// touches fixtures, standings or Elo. Page visits read saved data; EA is contacted only
// by the organizer's "Refresh now" and by the 4 AM / 4 PM automatic update.
import type {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {database} from '@/scripts/local-store.mjs';
import {AccountAccessError} from './account-access';
import {parseEvents,decodeEvents,eventsComplete,EVENT_KEYS} from './ea-events';
import {buildInsights,type InsightMatch,type InsightPlayer} from './ea-insights';

export const EA_CLUB_ID='483712';
const BASE='https://proclubs.ea.com/api/fc/';
const TIMEOUT_MS=10_000,GAP_MS=1_000,MAX_BYTES=1024*1024,COOLDOWN_MS=60_000;
const MATCH_TYPES=['leagueMatch','friendlyMatch'] as const;
const AUTO_ACTOR='system:auto',AUTO_HOURS=[4,16],AUTO_RETRY_MS=60*60_000,AUTO_TIMEZONE='America/New_York';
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
const pct=(part:number|null,whole:number|null)=>part==null||!whole?null:Math.round(part/whole*100);
const round1=(n:number|null)=>n==null?null:Math.round(n*10)/10;
const POSITIONS:Record<string,string>={goalkeeper:'GK',defender:'DEF',midfielder:'MID',forward:'FWD'};
const ROSTER_POSITION:Record<string,string>={goalkeeper:'GK',defender:'CB',midfielder:'CM',forward:'ST'};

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

type Result='win'|'draw'|'loss'|'unknown';
function resultOf(us:Raw,them:Raw):Result{
  // A result is only shown alongside a score: without both scores it is unknown, whatever else EA sent.
  const f=num(us.goals),a=num(us.goalsAgainst)??num(them.goals);
  if(f==null||a==null)return 'unknown';
  // League matches set wins/ties/losses; friendlies leave them at 0, so the score decides.
  if(str(us.wins)==='1')return 'win';if(str(us.losses)==='1')return 'loss';if(str(us.ties)==='1')return 'draw';
  return f>a?'win':f<a?'loss':'draw';
}
function sides(raw:Raw){
  const clubs=obj(raw.clubs),us=obj(clubs[EA_CLUB_ID]),oppId=Object.keys(clubs).find(k=>k!==EA_CLUB_ID)??'';
  return {us,them:obj(clubs[oppId]),oppId};
}
function summary(raw:Raw){
  const {us,them}=sides(raw);
  return {result:resultOf(us,them),goalsFor:num(us.goals),goalsAgainst:num(us.goalsAgainst)??num(them.goals),
    opponent:str(obj(them.details).name)||'Unknown club',dnf:str(us.winnerByDnf)==='1'||str(them.winnerByDnf)==='1',
    // winnerByDnf marks the side that won because the other side quit.
    quitBy:str(them.winnerByDnf)==='1'?'us':str(us.winnerByDnf)==='1'?'them':null,crestId:/^\d{1,12}$/.test(str(us.TEAM))?str(us.TEAM):null};
}
/** RB Tiquicia's own pro characters in one match. EA copies team-wide numbers (goals conceded,
 *  clean sheets) onto every player, so those only count for whoever actually played in goal. */
function ownPlayers(raw:Raw){
  return Object.values(obj(obj(raw.players)[EA_CLUB_ID])).map(obj).map(p=>{
    const keeper=str(p.pos)==='goalkeeper';
    return {name:str(p.playername,40)||'Unknown',pos:str(p.pos,20),keeper,rating:num(p.rating),goals:num(p.goals),assists:num(p.assists),seconds:num(p.secondsPlayed),
      shots:num(p.shots),passesMade:num(p.passesmade),passAttempts:num(p.passattempts),tacklesMade:num(p.tacklesmade),tackleAttempts:num(p.tackleattempts),
      manOfTheMatch:str(p.mom)==='1',redCards:num(p.redcards),
      saves:keeper?num(p.saves):null,goalsConceded:keeper?num(p.goalsconceded):null,cleanSheet:keeper?(num(p.cleansheetsgk)==null?null:num(p.cleansheetsgk)!>0):null,
      saveTypes:keeper?{reflex:num(p.reflexSaves),dive:num(p.ballDiveSaves),parry:num(p.parrySaves),punch:num(p.punchSaves),cross:num(p.crossSaves)}:null,
      // Defender clean sheets are also copied onto everyone by EA, so they only count for defenders.
      cleanSheetDef:str(p.pos)==='defender'?(num(p.cleansheetsdef)==null?null:num(p.cleansheetsdef)!>0):null,
      idleSeconds:num(p.realtimeidle),gameSeconds:num(p.realtimegame),archetype:num(p.archetypeid),
      ...(()=>{const c=parseEvents(p);return {events:decodeEvents(c),eventsComplete:eventsComplete(c,num(p.passesmade))};})()};
  });
}
/** Goals RB Tiquicia scored that no human player is credited with (bot goals or own goals).
 *  EA's team totals are only the sum of the human players, so this is the one bot number available. */
function otherGoals(raw:Raw){
  const f=summary(raw).goalsFor,players=ownPlayers(raw);
  if(f==null||players.some(p=>p.goals==null))return null;
  return Math.max(0,f-players.reduce((a,p)=>a+(p.goals??0),0));
}
function teamTotals(t:Raw){
  return {shots:num(t.shots),passes:num(t.passesmade),passPct:pct(num(t.passesmade),num(t.passattempts)),tackles:num(t.tacklesmade),tacklePct:pct(num(t.tacklesmade),num(t.tackleattempts)),redCards:num(t.redcards)};
}

/** Fills the summary columns and the per-player rows for saved matches not indexed yet. */
function indexMatches(d:DatabaseSync){
  const rows=d.prepare('SELECT match_id,played_at,raw_json FROM ea_club_matches WHERE club_id=? AND indexed=0').all(EA_CLUB_ID) as {match_id:string;played_at:string;raw_json:string}[];
  if(!rows.length)return;
  const setSummary=d.prepare('UPDATE ea_club_matches SET result=?,goals_for=?,goals_against=?,opponent=?,dnf=?,other_goals=?,quit_by=?,crest_id=?,indexed=1 WHERE club_id=? AND match_id=?');
  const clear=d.prepare('DELETE FROM ea_club_match_players WHERE club_id=? AND match_id=?');
  const addPlayer=d.prepare('INSERT OR REPLACE INTO ea_club_match_players(club_id,match_id,name,played_at,pos,rating,goals,assists,seconds,saves,goals_conceded,clean_sheet,idle_seconds,game_seconds,archetype,clean_sheet_def,events_json,events_complete,motm) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const own=!d.isTransaction;if(own)d.exec('BEGIN IMMEDIATE');
  try{
    for(const r of rows){
      const raw=obj(JSON.parse(r.raw_json)),s=summary(raw);
      setSummary.run(s.result,s.goalsFor,s.goalsAgainst,s.opponent,s.dnf?1:0,otherGoals(raw),s.quitBy,s.crestId,EA_CLUB_ID,r.match_id);
      clear.run(EA_CLUB_ID,r.match_id);
      const b=(v:boolean|null)=>v==null?null:v?1:0;
      for(const p of ownPlayers(raw))addPlayer.run(EA_CLUB_ID,r.match_id,p.name,r.played_at,p.pos,p.rating,p.goals,p.assists,p.seconds,p.saves,p.goalsConceded,b(p.cleanSheet),
        p.idleSeconds,p.gameSeconds,p.archetype,b(p.cleanSheetDef),JSON.stringify(p.events),p.eventsComplete?1:0,p.manOfTheMatch?1:0);
    }
    if(own)d.exec('COMMIT');
  }catch(e){if(own&&d.isTransaction)d.exec('ROLLBACK');throw e;}
}

/** Adds new EA squad members to the RB Tiquicia roster. Never edits or removes roster players,
 *  never re-adds someone the organizer removed, and skips names the organizer has hidden. */
function syncRoster(d:DatabaseSync,members:Raw[],hidden:Set<string>,at:string){
  const owner=d.prepare('SELECT id FROM accounts WHERE owner=1 LIMIT 1').get() as {id:string}|undefined;
  if(!owner)return 0;
  const seen=d.prepare('SELECT 1 FROM ea_club_roster_imports WHERE gamertag=?'),record=d.prepare('INSERT INTO ea_club_roster_imports(gamertag,player_id,outcome,imported_at) VALUES(?,?,?,?)');
  const byTag=d.prepare('SELECT id FROM tiquicia_players WHERE lower(gamertag)=lower(?)'),byName=d.prepare('SELECT 1 FROM tiquicia_players WHERE lower(name)=lower(?)');
  const insert=d.prepare('INSERT INTO tiquicia_players(id,name,position,gamertag,shirt_number,created_by,created_at) VALUES(?,?,?,?,NULL,?,?)');
  let added=0;
  for(const m of members){
    const tag=str(m.name,40);if(!tag||hidden.has(tag.toLowerCase())||seen.get(tag))continue;
    const existing=byTag.get(tag) as {id:string}|undefined;
    if(existing){record.run(tag,existing.id,'existing',at);continue;}
    const name=[str(m.proName,60),tag].find(n=>n&&!byName.get(n));
    if(!name){record.run(tag,null,'skipped',at);continue;}
    const id=randomUUID();insert.run(id,name,ROSTER_POSITION[str(m.favoritePosition)]??'CM',tag,owner.id,at);record.run(tag,id,'added',at);added++;
  }
  return added;
}

export type RefreshOptions={fetcher?:Fetcher;timeoutMs?:number;gapMs?:number;now?:()=>number;sleep?:(ms:number)=>Promise<void>};
/** Organizer or the scheduled update only. Nine requests, one at a time, at least a second apart.
 *  Saves only if the required five succeed; the four extras are optional and keep their last copy. */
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
    const data=validate(info,overall,members,lists);
    // Optional extras: if one fails, everything else still saves and its last copy is kept.
    const missing:string[]=[];
    const optional=async<T,>(label:string,endpoint:string,params:Record<string,string>,pick:(x:unknown)=>T|null):Promise<T|null>=>{
      try{const v=pick(await get(endpoint,params));if(v==null)missing.push(label);return v;}
      catch(e){if(!(e instanceof EaFetchError))throw e;missing.push(label);return null;}
    };
    const career=await optional('career stats','members/career/stats',{clubId:EA_CLUB_ID},x=>{const c=obj(x).members;return Array.isArray(c)?c.map(obj).slice(0,60):null;});
    const standing=await optional('division and points','currentSeasonLeaderboard/search',{clubName:str(data.info.name,80)},x=>Array.isArray(x)?(x.map(obj).find(r=>str(r.clubId)===EA_CLUB_ID)??null):null);
    const alltime=await optional('all-time totals','allTimeLeaderboard/search',{clubName:str(data.info.name,80)},x=>Array.isArray(x)?(x.map(obj).find(r=>str(r.clubId)===EA_CLUB_ID)??null):null);
    const trophies=await optional('playoff achievements','club/playoffAchievements',{clubId:EA_CLUB_ID},x=>Array.isArray(x)?x.map(obj).slice(0,50):null);
    const careerNote=missing.length?` Not available this time: ${missing.join(', ')}; the last saved copy was kept.`:'';
    const at=new Date(now()).toISOString(),hidden=hiddenNames(d);let added=0;
    d.exec('BEGIN IMMEDIATE');
    try{
      d.prepare('INSERT INTO ea_club_snapshots(club_id,info_json,overall_json,members_json,career_json,standing_json,trophies_json,alltime_json,fetched_at,fetched_by) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(club_id) DO UPDATE SET info_json=excluded.info_json,overall_json=excluded.overall_json,members_json=excluded.members_json,career_json=COALESCE(excluded.career_json,ea_club_snapshots.career_json),standing_json=COALESCE(excluded.standing_json,ea_club_snapshots.standing_json),trophies_json=COALESCE(excluded.trophies_json,ea_club_snapshots.trophies_json),alltime_json=COALESCE(excluded.alltime_json,ea_club_snapshots.alltime_json),fetched_at=excluded.fetched_at,fetched_by=excluded.fetched_by')
        .run(EA_CLUB_ID,JSON.stringify(data.info),JSON.stringify(data.overall),JSON.stringify(data.members),career?JSON.stringify(career):null,standing?JSON.stringify(standing):null,trophies?JSON.stringify(trophies):null,alltime?JSON.stringify(alltime):null,at,actor.userId);
      // Every match is kept: EA only ever shares the newest 10 of each type.
      const upsert=d.prepare('INSERT INTO ea_club_matches(club_id,match_id,match_type,played_at,raw_json,first_seen_at) VALUES(?,?,?,?,?,?) ON CONFLICT(club_id,match_id) DO UPDATE SET raw_json=excluded.raw_json,indexed=0');
      for(const {type,raw} of data.matches)upsert.run(EA_CLUB_ID,str(raw.matchId,40),type,new Date(num(raw.timestamp)!*1000).toISOString(),JSON.stringify(raw),at);
      indexMatches(d);
      added=syncRoster(d,data.members,hidden,at);
      d.exec('COMMIT');
    }catch(e){if(d.isTransaction)d.exec('ROLLBACK');throw e;}
    outcome='success';httpStatus=200;
    message=`Saved ${data.members.length} squad members and ${data.matches.length} recent matches.`+(added?` Added ${added} new player${added===1?'':'s'} to the roster.`:'')+careerNote;
  }catch(e){
    if(!(e instanceof EaFetchError))throw e;
    outcome=e.outcome;httpStatus=e.httpStatus;message=e.message+' The previously saved stats were kept.';
  }finally{
    d.prepare('UPDATE ea_club_settings SET last_attempt_at=?,last_outcome=?,last_http_status=?,last_message=?,last_attempt_by=? WHERE id=1').run(new Date(now()).toISOString(),outcome,httpStatus,message||'The refresh did not finish.',actor.userId===AUTO_ACTOR?'auto':'manual');
  }
  return readEaClub(actor);
}

/** The scheduled slot that "now" belongs to: 4 AM or 4 PM New York time, as a stable key. */
export function eaAutoSlot(now:number){
  const parts=(t:number)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:AUTO_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t)).map(p=>[p.type,p.value]));
  const p=parts(now),hour=Number(p.hour);
  const slotHour=[...AUTO_HOURS].reverse().find(h=>hour>=h);
  if(slotHour!=null)return `${p.year}-${p.month}-${p.day}T${String(slotHour).padStart(2,'0')}`;
  const y=parts(now-(hour+1)*3600_000);// before the first slot: yesterday's last one
  return `${y.year}-${y.month}-${y.day}T${String(AUTO_HOURS.at(-1)).padStart(2,'0')}`;
}
/** Called every few minutes by the server. Runs one refresh per slot, retries once an hour later. */
export async function runScheduledEaRefresh(options:RefreshOptions={}){
  const d=db(),now=(options.now??Date.now)();
  const s=d.prepare('SELECT enabled,auto_enabled,auto_slot,auto_done,auto_attempts,auto_next_try FROM ea_club_settings WHERE id=1').get() as {enabled:number;auto_enabled:number;auto_slot:string|null;auto_done:number;auto_attempts:number;auto_next_try:number};
  if(!s.enabled||!s.auto_enabled)return 'off';
  const slot=eaAutoSlot(now);
  if(s.auto_slot!==slot){d.prepare('UPDATE ea_club_settings SET auto_slot=?,auto_done=0,auto_attempts=0,auto_next_try=0 WHERE id=1').run(slot);s.auto_done=0;s.auto_attempts=0;s.auto_next_try=0;}
  if(s.auto_done)return 'done';
  if(now<s.auto_next_try)return 'waiting';
  let ok=false;
  try{ok=(await refreshEaClub({userId:AUTO_ACTOR,isOwner:true},options)).status?.lastOutcome==='success';}
  catch(e){if(e instanceof AccountAccessError&&e.status===429)ok=true;else throw e;}// a refresh just ran: data is fresh
  const attempts=s.auto_attempts+1;
  if(ok||attempts>=2)d.prepare('UPDATE ea_club_settings SET auto_done=1,auto_attempts=? WHERE id=1').run(attempts);
  else d.prepare('UPDATE ea_club_settings SET auto_attempts=?,auto_next_try=? WHERE id=1').run(attempts,now+AUTO_RETRY_MS);
  return ok?'refreshed':attempts>=2?'gave_up':'retry_later';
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
export function setEaClubAuto(actor:Actor,raw:unknown){
  if(!actor.isOwner)fail('Only the organizer can change this setting.',403);
  const {enabled}=z.object({enabled:z.boolean()}).parse(raw);
  db().prepare('UPDATE ea_club_settings SET auto_enabled=?,updated_by=?,updated_at=? WHERE id=1').run(enabled?1:0,actor.userId,new Date().toISOString());
  return readEaClub(actor);
}

// EA's image servers. The browser loads these pictures directly; this server never contacts them.
const CREST_URL='https://eafc24.content.easports.com/fifa/fltOnlineAssets/24B23FDE-7835-41C2-87A2-F453DFDB2E82/2024/fcweb/crests/256x256/l';
const PRO_CLUBS_IMAGES='https://media.contentapi.ea.com/content/dam/eacom/fc/pro-clubs/';
const divisionImage=(n:number|null)=>n!=null&&Number.isInteger(n)&&n>=1&&n<=6?`${PRO_CLUBS_IMAGES}divisioncrest${n}.png`:null;
const reputationImage=(n:number|null)=>n!=null&&Number.isInteger(n)&&n>=0&&n<=3?`${PRO_CLUBS_IMAGES}reputation-tier${n}.png`:null;
const HIDDEN='Hidden player';
function hiddenNames(d:DatabaseSync){return new Set((d.prepare('SELECT name FROM ea_club_hidden_players').all() as {name:string}[]).map(r=>r.name.toLowerCase()));}
type Photo={id:string;version:number};
type Names={hidden:Set<string>;owner:boolean;photos:Map<string,Photo>};
/** Hidden names are replaced for members; the organizer still sees them, marked as hidden. */
function nameOf(raw:string,names:Names){
  const hidden=names.hidden.has(raw.toLowerCase());
  // A hidden player's photo is never shown to members either.
  return {name:hidden&&!names.owner?HIDDEN:raw,hidden:hidden&&names.owner,photo:hidden&&!names.owner?null:names.photos.get(raw.toLowerCase())??null};
}
/** Roster photos, matched to EA players by gamertag. */
function photoMap(d:DatabaseSync){
  const rows=d.prepare("SELECT lower(p.gamertag) AS tag,p.id,ph.version FROM tiquicia_players p JOIN tiquicia_player_photos ph ON ph.player_id=p.id WHERE p.gamertag<>''").all() as {tag:string;id:string;version:number}[];
  return new Map(rows.map(r=>[r.tag,{id:r.id,version:r.version}]));
}

function matchView(type:string,raw:Raw,names:Names){
  const s=summary(raw),agg=obj(raw.aggregate),{oppId}=sides(raw);
  const players=ownPlayers(raw).map(p=>({...nameOf(p.name,names),position:POSITIONS[p.pos]??p.pos,keeper:p.keeper,rating:p.rating,goals:p.goals,assists:p.assists,
    minutes:p.seconds==null?null:Math.round(p.seconds/60),shots:p.shots,passPct:pct(p.passesMade,p.passAttempts),tacklePct:pct(p.tacklesMade,p.tackleAttempts),
    manOfTheMatch:p.manOfTheMatch,idleSeconds:p.idleSeconds,archetype:p.archetype,cleanSheetDef:p.cleanSheetDef,saves:p.saves,goalsConceded:p.goalsConceded,savePct:p.keeper?pct(p.saves,(p.saves??0)+(p.goalsConceded??0)):null,cleanSheet:p.cleanSheet,saveTypes:p.saveTypes}))
    .sort((a,b)=>(b.rating??-1)-(a.rating??-1));
  // EA's team totals add up the human players only; AI teammates (bots) are not in EA's data.
  return {matchId:str(raw.matchId,40),type:type==='friendlyMatch'?'Friendly':'League',playedAt:new Date(num(raw.timestamp)!*1000).toISOString(),
    opponent:s.opponent,goalsFor:s.goalsFor,goalsAgainst:s.goalsAgainst,result:s.result,dnf:s.dnf,players,
    team:{us:teamTotals(obj(agg[EA_CLUB_ID])),them:teamTotals(obj(agg[oppId]))},otherGoals:otherGoals(raw)};
}

export type EaHistoryType='all'|'league'|'friendly';
export type EaReadQuery={type?:EaHistoryType;limit?:number;now?:()=>number};
const TYPE_SQL:Record<EaHistoryType,string>={all:"match_type IN ('leagueMatch','friendlyMatch')",league:"match_type='leagueMatch'",friendly:"match_type='friendlyMatch'"};
function mostCommon(values:(number|null)[]){
  const c=new Map<number,number>();for(const v of values)if(v!=null)c.set(v,(c.get(v)??0)+1);
  return c.size?[...c].sort((a,b)=>b[1]-a[1])[0][0]:null;
}
function topPosition(rows:{pos:string}[]){
  if(!rows.length)return null;
  const count=new Map<string,number>();for(const r of rows)count.set(r.pos,(count.get(r.pos)??0)+1);
  const [pos,n]=[...count].sort((a,b)=>b[1]-a[1])[0];return {position:POSITIONS[pos]??pos,count:n,of:rows.length};
}

export type EaClubView=ReturnType<typeof readEaClub>;
/** Saved data only; never contacts EA. Members see nothing until the organizer turns it on. */
export function readEaClub(actor:Actor,query:EaReadQuery={}){
  const d=db();
  const s=d.prepare('SELECT enabled,auto_enabled,last_attempt_at,last_outcome,last_http_status,last_message,last_attempt_by FROM ea_club_settings WHERE id=1').get() as {enabled:number;auto_enabled:number;last_attempt_at:string|null;last_outcome:EaOutcome|null;last_http_status:number|null;last_message:string|null;last_attempt_by:string|null};
  const enabled=s.enabled===1;
  const status=actor.isOwner?{lastAttemptAt:s.last_attempt_at,lastOutcome:s.last_outcome,lastHttpStatus:s.last_http_status,lastMessage:s.last_message,lastAttemptBy:s.last_attempt_by,autoEnabled:s.auto_enabled===1}:null;
  if(!enabled&&!actor.isOwner)return {enabled,canManage:false,status,data:null};
  const snap=d.prepare('SELECT info_json,overall_json,members_json,career_json,standing_json,trophies_json,alltime_json,fetched_at FROM ea_club_snapshots WHERE club_id=?').get(EA_CLUB_ID) as {info_json:string;overall_json:string;members_json:string;career_json:string|null;standing_json:string|null;trophies_json:string|null;alltime_json:string|null;fetched_at:string}|undefined;
  if(!snap)return {enabled,canManage:actor.isOwner,status,data:null};
  indexMatches(d);
  const names:Names={owner:actor.isOwner,hidden:hiddenNames(d),photos:photoMap(d)};
  const info=obj(JSON.parse(snap.info_json)),o=obj(JSON.parse(snap.overall_json)),members=(JSON.parse(snap.members_json) as unknown[]).map(obj);
  const career=new Map((snap.career_json?(JSON.parse(snap.career_json) as unknown[]).map(obj):[]).map(c=>[str(c.name,40).toLowerCase(),c]));

  // Match history for the chosen filter.
  const type:EaHistoryType=query.type&&query.type in TYPE_SQL?query.type:'all',limit=Math.min(Math.max(Math.trunc(query.limit??10),1),500),where=TYPE_SQL[type];
  const items=(d.prepare(`SELECT match_type,raw_json FROM ea_club_matches WHERE club_id=? AND ${where} ORDER BY played_at DESC LIMIT ?`).all(EA_CLUB_ID,limit) as {match_type:string;raw_json:string}[])
    .map(r=>matchView(r.match_type,obj(JSON.parse(r.raw_json)),names));
  const t=d.prepare(`SELECT count(*) played,sum(result='win') wins,sum(result='draw') draws,sum(result='loss') losses,sum(result='unknown') unknown,
      sum(goals_for) goals_for,sum(goals_against) goals_against,sum(other_goals) other_goals,sum(goals_against=0) clean_sheets,count(goals_against) scored,min(played_at) since
      FROM ea_club_matches WHERE club_id=? AND ${where}`).get(EA_CLUB_ID) as Record<string,number|string|null>;
  const big=d.prepare(`SELECT opponent,goals_for,goals_against,played_at FROM ea_club_matches WHERE club_id=? AND ${where} AND result='win' AND goals_for IS NOT NULL AND goals_against IS NOT NULL ORDER BY goals_for-goals_against DESC,goals_for DESC,played_at DESC LIMIT 1`).get(EA_CLUB_ID) as {opponent:string;goals_for:number;goals_against:number;played_at:string}|undefined;
  const played=Number(t.played)||0,scored=Number(t.scored)||0;
  const history={type,items,total:played,hasMore:played>items.length,since:t.since as string|null,totals:{played,wins:Number(t.wins)||0,draws:Number(t.draws)||0,losses:Number(t.losses)||0,unknown:Number(t.unknown)||0,
    goalsFor:Number(t.goals_for)||0,goalsAgainst:Number(t.goals_against)||0,otherGoals:Number(t.other_goals)||0,cleanSheets:Number(t.clean_sheets)||0,cleanSheetPct:pct(Number(t.clean_sheets)||0,scored),
    biggestWin:big?{opponent:big.opponent,goalsFor:big.goals_for,goalsAgainst:big.goals_against,playedAt:big.played_at}:null}};

  // Per-player numbers over saved matches: each player's own pro character only.
  const recentIds=new Set((d.prepare("SELECT match_id FROM ea_club_matches WHERE club_id=? ORDER BY played_at DESC LIMIT 10").all(EA_CLUB_ID) as {match_id:string}[]).map(r=>r.match_id));
  const pRows=d.prepare('SELECT match_id,name,played_at,pos,rating,goals,assists,seconds,saves,goals_conceded,clean_sheet,idle_seconds,game_seconds,archetype,clean_sheet_def,events_json,events_complete,motm FROM ea_club_match_players WHERE club_id=? ORDER BY played_at').all(EA_CLUB_ID) as (InsightPlayer&{clean_sheet:number|null;idle_seconds:number|null;game_seconds:number|null;archetype:number|null;events_json:string|null;events_complete:number|null})[];
  const byPlayer=new Map<string,typeof pRows>();for(const r of pRows){const k=r.name.toLowerCase();if(!byPlayer.has(k))byPlayer.set(k,[]);byPlayer.get(k)!.push(r);}
  const sum=(rows:typeof pRows,f:(r:typeof pRows[number])=>number|null)=>rows.reduce((a,r)=>a+(f(r)??0),0);
  const form=[...byPlayer.values()].map(rows=>{
    const seconds=sum(rows,r=>r.seconds),ga=sum(rows,r=>r.goals)+sum(rows,r=>r.assists),rated=rows.filter(r=>r.rating!=null);
    return {...nameOf(rows[0].name,names),matches:rows.length,minutes:Math.round(seconds/60),goals:sum(rows,r=>r.goals),assists:sum(rows,r=>r.assists),
      gaPer90:seconds>=5400?round1(ga/seconds*5400):null,averageRating:rated.length?round1(rated.reduce((a,r)=>a+r.rating!,0)/rated.length):null,
      ratingTrend:rated.slice(-10).map(r=>r.rating!),mostPlayedLast10:topPosition(rows.filter(r=>recentIds.has(r.match_id))),mostPlayedAll:topPosition(rows),
      idleSeconds:sum(rows,r=>r.idle_seconds),idlePct:(()=>{const g=sum(rows,r=>r.game_seconds);return g?round1(sum(rows,r=>r.idle_seconds)/g*100):null;})(),
      archetype:mostCommon(rows.map(r=>r.archetype)),defenderCleanSheets:rows.filter(r=>r.clean_sheet_def===1).length};
  }).sort((a,b)=>b.matches-a.matches||a.name.localeCompare(b.name));
  // Estimated stats: summed over each player's complete rows only.
  const estimates=[...byPlayer.values()].map(rows=>{
    const ok=rows.filter(r=>r.events_complete===1&&r.events_json),totals=Object.fromEntries(EVENT_KEYS.map(k=>[k,0]));
    for(const r of ok){const e=JSON.parse(r.events_json!) as Record<string,number>;for(const k of EVENT_KEYS)totals[k]+=Number(e[k])||0;}
    return {...nameOf(rows[0].name,names),rowsUsed:ok.length,rowsTotal:rows.length,minutes:Math.round(sum(ok,r=>r.seconds)/60),totals};
  }).filter(e=>e.rowsTotal>0).sort((a,b)=>b.rowsUsed-a.rowsUsed||a.name.localeCompare(b.name));
  const keepers=[...byPlayer.values()].map(rows=>rows.filter(r=>r.pos==='goalkeeper')).filter(rows=>rows.length).map(rows=>{
    const saves=sum(rows,r=>r.saves),conceded=sum(rows,r=>r.goals_conceded);
    return {...nameOf(rows[0].name,names),matches:rows.length,saves,goalsConceded:conceded,savePct:pct(saves,saves+conceded),cleanSheets:rows.filter(r=>r.clean_sheet===1).length};
  }).sort((a,b)=>b.matches-a.matches);

  const squadNames=new Set(members.map(m=>str(m.name,40).toLowerCase()));
  const otherNames=actor.isOwner?[...byPlayer.values()].map(rows=>rows[0].name).filter(n=>!squadNames.has(n.toLowerCase())).sort((a,b)=>a.localeCompare(b)).map(n=>({name:n,hidden:names.hidden.has(n.toLowerCase())})):[];
  const saved=d.prepare('SELECT count(*) AS n,min(played_at) AS since FROM ea_club_matches WHERE club_id=?').get(EA_CLUB_ID) as {n:number;since:string|null};
  const games=num(o.gamesPlayed);
  // Records, awards and the rest are worked out from every saved match, whatever the filter.
  const allMatches=d.prepare('SELECT match_id,match_type,played_at,result,goals_for,goals_against,opponent,quit_by FROM ea_club_matches WHERE club_id=? ORDER BY played_at').all(EA_CLUB_ID) as InsightMatch[];
  const insights=buildInsights(allMatches,pRows,raw=>nameOf(raw,names),query.now?.()??Date.now());
  const crest=(d.prepare('SELECT crest_id FROM ea_club_matches WHERE club_id=? AND crest_id IS NOT NULL ORDER BY played_at DESC LIMIT 1').get(EA_CLUB_ID) as {crest_id:string}|undefined)?.crest_id
    ??[str(info.teamId),str(obj(info.customKit).crestAssetId)].find(x=>/^\d{1,12}$/.test(x))??null;
  const standing=snap.standing_json?obj(JSON.parse(snap.standing_json)):null,alltime=snap.alltime_json?obj(JSON.parse(snap.alltime_json)):null;
  return {enabled,canManage:actor.isOwner,status,data:{
    fetchedAt:snap.fetched_at,savedMatches:saved.n,savedSince:saved.since,otherNames,history,form,keepers,estimates,hasCareer:career.size>0,
    insights,
    images:{crest:crest?CREST_URL+crest+'.png':null,division:divisionImage(standing?num(standing.currentDivision):null),reputation:reputationImage(standing?num(standing.reputationtier):null)},
    alltime:alltime&&{points:num(alltime.points),games:num(alltime.gamesPlayed),wins:num(alltime.wins),draws:num(alltime.ties),losses:num(alltime.losses),goalsFor:num(alltime.goals),goalsAgainst:num(alltime.goalsAgainst),
      cleanSheets:num(alltime.cleanSheets),promotions:num(alltime.promotions),relegations:num(alltime.relegations),bestDivision:num(alltime.bestDivision)},
    standing:(()=>{if(!standing)return null;const t=standing;return {currentDivision:num(t.currentDivision),points:num(t.points),reputationTier:num(t.reputationtier),
      games:num(t.gamesPlayed),wins:num(t.wins),draws:num(t.ties),losses:num(t.losses),goalsFor:num(t.goals),goalsAgainst:num(t.goalsAgainst),cleanSheets:num(t.cleanSheets)};})(),
    // EA has never been seen to send a populated playoff list, so items are shown field by field as sent.
    trophies:snap.trophies_json==null?null:(JSON.parse(snap.trophies_json) as unknown[]).map(obj).map(t=>Object.entries(t).filter(([,v])=>typeof v==='string'||typeof v==='number').slice(0,12).map(([k,v])=>[str(k,40),str(v,80)] as [string,string])),
    club:{name:str(info.name)||'RB Tiquicia',stadium:str(obj(info.customKit).stadName),skillRating:num(o.skillRating),bestDivision:num(o.bestDivision),
      games,wins:num(o.wins),draws:num(o.ties),losses:num(o.losses),goalsFor:num(o.goals),goalsAgainst:num(o.goalsAgainst),
      goalsPerGame:games&&num(o.goals)!=null?round1(num(o.goals)!/games):null,concededPerGame:games&&num(o.goalsAgainst)!=null?round1(num(o.goalsAgainst)!/games):null,
      winStreak:num(o.wstreak),unbeatenStreak:num(o.unbeatenstreak),promotions:num(o.promotions),relegations:num(o.relegations)},
    squad:members.map(m=>{
      const n=nameOf(str(m.name,40)||'Unknown',names),c=career.get(str(m.name,40).toLowerCase());
      return {...n,proName:!names.owner&&names.hidden.has(str(m.name,40).toLowerCase())?'':str(m.proName,40),position:POSITIONS[str(m.favoritePosition)]??'',overall:num(m.proOverall),
        games:num(m.gamesPlayed),goals:num(m.goals),assists:num(m.assists),averageRating:num(m.ratingAve),manOfTheMatch:num(m.manOfTheMatch),
        passPct:num(m.passSuccessRate),tacklePct:num(m.tackleSuccessRate),shotPct:num(m.shotSuccessRate),passes:num(m.passesMade),tackles:num(m.tacklesMade),
        winRate:num(m.winRate),redCards:num(m.redCards),cleanSheetsGK:num(m.cleanSheetsGK),cleanSheetsDef:num(m.cleanSheetsDef),
        career:c?{games:num(c.gamesPlayed),goals:num(c.goals),assists:num(c.assists),averageRating:num(c.ratingAve),manOfTheMatch:num(c.manOfTheMatch)}:null};
    }).sort((a,b)=>(b.games??0)-(a.games??0)||a.name.localeCompare(b.name)),
  }};
}
