import type {DatabaseSync,SQLInputValue} from 'node:sqlite';
import {database} from '@/scripts/local-store.mjs';
import {z} from 'zod';
import {timingSafeEqual} from 'node:crypto';
import {CompetitionError} from './competition-server';
import {proclubsAdjustments as compute,PROCLUBS_CAP,type EloAdjustment,type ProRow} from './proclubs-score';

const db=()=>database() as DatabaseSync;
const rows=<T>(sql:string,...a:SQLInputValue[])=>db().prepare(sql).all(...a) as T[];
const one=<T>(sql:string,...a:SQLInputValue[])=>db().prepare(sql).get(...a) as T|undefined;
type Actor={userId:string;displayName:string};
function fail(message:string,status=400):never{throw new CompetitionError(message,status);}

type Raw={match_id:string;gamertag:string;played_at:string;result:'W'|'D'|'L';rating:number;goals:number;assists:number;mom:number;seconds_played:number};
const toRow=(r:Raw):ProRow=>({matchId:r.match_id,gamertag:r.gamertag,playedAt:r.played_at,result:r.result,rating:r.rating,goals:r.goals,assists:r.assists,mom:r.mom,secondsPlayed:r.seconds_played});
function load(ownerId:string){
  const startedAt=one<{started_at:string}>('SELECT started_at FROM proclubs_start WHERE owner_id=?',ownerId)?.started_at??null;
  const links=new Map(rows<{gamertag:string;player_id:string}>('SELECT gamertag,player_id FROM proclubs_links WHERE owner_id=?',ownerId).map(l=>[l.gamertag.toLowerCase(),l.player_id]));
  const matches=rows<Raw>('SELECT match_id,gamertag,played_at,result,rating,goals,assists,mom,seconds_played FROM proclubs_matches WHERE owner_id=?',ownerId).map(toRow);
  return {startedAt,links,matches};
}

/** Dated Elo adjustments for one organizer's community table. Empty until the bonus is switched on. */
export function proclubsAdjustments(ownerId:string):EloAdjustment[]{
  const {startedAt,links,matches}=load(ownerId);
  return compute(matches,links,startedAt);
}

function ownerOnly(tid:string,user:Actor){
  const t=one<{owner_id:string}>('SELECT owner_id FROM tournaments WHERE id=?',tid);
  if(!t)fail('Tournament not found.',404);
  if(t.owner_id!==user.userId)fail('Only the organizer can manage the Pro Clubs bonus.',403);
  return t.owner_id;
}
function audit(tid:string,user:Actor,action:string,before:unknown,after:unknown){
  db().prepare('INSERT INTO audit(id,tournament_id,actor_id,actor_name,at,action,reason,"before","after") VALUES(?,?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),tid,user.userId,user.displayName,new Date().toISOString(),action,'Organizer updated the Pro Clubs Elo bonus.',JSON.stringify(before),JSON.stringify(after));
}
function atomic<T>(work:()=>T):T{const c=db();c.exec('BEGIN IMMEDIATE');try{const v=work();c.exec('COMMIT');return v;}catch(e){c.exec('ROLLBACK');throw e;}}

export function proclubsState(tid:string,user:Actor){
  const owner=ownerOnly(tid,user),{startedAt,links,matches}=load(owner);
  const counted=new Map<string,number>(),bonus=new Map<string,number>();
  for(const a of compute(matches,links,startedAt)){const tag=a.id.split(':')[2];counted.set(tag,(counted.get(tag)??0)+1);bonus.set(tag,Math.round(((bonus.get(tag)??0)+a.delta)*1e4)/1e4);}
  const tags=new Map<string,{gamertag:string;matches:number}>();
  for(const m of matches){const k=m.gamertag.toLowerCase(),t=tags.get(k)??{gamertag:m.gamertag,matches:0};t.matches++;tags.set(k,t);}
  for(const k of links.keys())if(!tags.has(k))tags.set(k,{gamertag:k,matches:0});
  const claims=rows<{gamertag:string;player_id:string;name:string}>('SELECT c.gamertag,c.player_id,p.name FROM proclubs_claims c JOIN community_players p ON p.id=c.player_id WHERE c.owner_id=? ORDER BY c.claimed_at',owner).map(c=>({gamertag:c.gamertag,playerId:c.player_id,playerName:c.name}));
  return {startedAt,cap:PROCLUBS_CAP,claims,matchCount:new Set(matches.map(m=>m.matchId)).size,
    gamertags:[...tags.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,t])=>({...t,playerId:links.get(k)??null,counted:counted.get(k)??0,bonus:bonus.get(k)??0}))};
}

const ImportFile=z.object({version:z.literal(1),links:z.record(z.string().trim().min(1).max(80)).optional(),matches:z.array(z.object({
  matchId:z.string().min(1).max(40),
  playedAt:z.string().refine(v=>!Number.isNaN(Date.parse(v)),'Bad match date.'),
  result:z.enum(['W','D','L']),
  players:z.array(z.object({gamertag:z.string().trim().min(1).max(60),rating:z.number().min(0).max(10),goals:z.number().int().min(0).max(99),assists:z.number().int().min(0).max(99),mom:z.boolean(),secondsPlayed:z.number().int().min(0).max(20000)})).max(11)
})).max(2000)});

/** Shared by the organizer's file upload and the automatic push. Safe to repeat: rows already stored are kept and skipped. */
function applyImport(owner:string,data:z.infer<typeof ImportFile>){
  const stamp=new Date().toISOString();
  const insert=db().prepare('INSERT OR IGNORE INTO proclubs_matches(owner_id,match_id,gamertag,played_at,result,rating,goals,assists,mom,seconds_played,imported_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  let added=0,skipped=0;
  for(const m of data.matches)for(const p of m.players){
    const res=insert.run(owner,m.matchId,p.gamertag,new Date(m.playedAt).toISOString(),m.result,p.rating,p.goals,p.assists,p.mom?1:0,p.secondsPlayed,stamp);
    if(Number(res.changes)>0)added++;else skipped++;
  }
  // Optional "links" say gamertag -> the player's name on the site, e.g. {"Deuxbleshake":"Jorge"}.
  let fileLinked=0;const unknownNames:string[]=[];
  const people=rows<{id:string;name:string}>('SELECT id,name FROM community_players WHERE owner_id=?',owner);
  for(const [tag,name] of Object.entries(data.links??{})){
    const hits=people.filter(p=>p.name.trim().toLowerCase()===name.toLowerCase());
    if(hits.length!==1){unknownNames.push(name);continue;}
    db().prepare('INSERT INTO proclubs_links(owner_id,gamertag,player_id) VALUES(?,?,?) ON CONFLICT(owner_id,gamertag) DO UPDATE SET player_id=excluded.player_id').run(owner,tag,hits[0].id);
    db().prepare('DELETE FROM proclubs_claims WHERE owner_id=? AND gamertag=?').run(owner,tag);fileLinked++;
  }
  // Gamertags that exactly match one site player's name (ignoring case) are linked automatically; existing links are never changed.
  let autoLinked=0;
  for(const tag of new Set(data.matches.flatMap(m=>m.players.map(p=>p.gamertag)))){
    if(one('SELECT 1 FROM proclubs_links WHERE owner_id=? AND gamertag=?',owner,tag))continue;
    const hits=people.filter(p=>p.name.trim().toLowerCase()===tag.toLowerCase());
    if(hits.length===1){db().prepare('INSERT INTO proclubs_links(owner_id,gamertag,player_id) VALUES(?,?,?)').run(owner,tag,hits[0].id);autoLinked++;}
  }
  // The first import switches the bonus on from now, so earlier matches never change anyone's Elo. Turn it off in the panel any time.
  let turnedOn=false;
  if(!one('SELECT 1 FROM proclubs_start WHERE owner_id=?',owner)){db().prepare('INSERT INTO proclubs_start(owner_id,started_at) VALUES(?,?)').run(owner,stamp);turnedOn=true;}
  return {ok:true,matches:data.matches.length,added,skipped,autoLinked,fileLinked,unknownNames,turnedOn};
}

export function importProclubs(tid:string,user:Actor,input:unknown){
  const data=ImportFile.parse(input);
  return atomic(()=>{
    const result=applyImport(ownerOnly(tid,user),data);
    audit(tid,user,'proclubs-import',null,result);
    return result;
  });
}

/**
 * Automatic sync from the Club Report tool on the organizer's PC. Protected by the secret PROCLUBS_PUSH_KEY
 * (set on the host, at least 24 characters). Without that variable the endpoint is switched off.
 */
export function pushProclubs(key:string|null,input:unknown){
  const expected=process.env.PROCLUBS_PUSH_KEY??'';
  const a=Buffer.from(key??''),b=Buffer.from(expected);
  if(expected.length<24||a.length!==b.length||!timingSafeEqual(a,b))fail('Not allowed.',401);
  const data=ImportFile.parse(input);
  return atomic(()=>{
    const owner=one<{id:string}>('SELECT id FROM accounts WHERE owner=1 ORDER BY rowid LIMIT 1')?.id;
    if(!owner)fail('No organizer account found.',409);
    return applyImport(owner,data);
  });
}

export function linkGamertag(tid:string,user:Actor,input:unknown){
  const data=z.object({gamertag:z.string().trim().min(1).max(60),playerId:z.string().nullable()}).parse(input);
  return atomic(()=>{
    const owner=ownerOnly(tid,user),before=one('SELECT gamertag,player_id FROM proclubs_links WHERE owner_id=? AND gamertag=?',owner,data.gamertag)??null;
    if(data.playerId===null)db().prepare('DELETE FROM proclubs_links WHERE owner_id=? AND gamertag=?').run(owner,data.gamertag);
    else{
      if(!one('SELECT 1 FROM community_players WHERE id=? AND owner_id=?',data.playerId,owner))fail('Unknown player.');
      db().prepare('INSERT INTO proclubs_links(owner_id,gamertag,player_id) VALUES(?,?,?) ON CONFLICT(owner_id,gamertag) DO UPDATE SET player_id=excluded.player_id').run(owner,data.gamertag,data.playerId);
    }
    db().prepare('DELETE FROM proclubs_claims WHERE owner_id=? AND gamertag=?').run(owner,data.gamertag);
    audit(tid,user,'proclubs-link',before,data);
    return {ok:true};
  });
}

/** startedAt null switches the bonus off. Only matches played at or after this moment count. */
export function setProclubsStart(tid:string,user:Actor,input:unknown){
  const data=z.object({startedAt:z.string().refine(v=>!Number.isNaN(Date.parse(v)),'Bad date.').nullable()}).parse(input);
  return atomic(()=>{
    const owner=ownerOnly(tid,user),before=one('SELECT started_at FROM proclubs_start WHERE owner_id=?',owner)??null;
    if(data.startedAt===null)db().prepare('DELETE FROM proclubs_start WHERE owner_id=?').run(owner);
    else db().prepare('INSERT INTO proclubs_start(owner_id,started_at) VALUES(?,?) ON CONFLICT(owner_id) DO UPDATE SET started_at=excluded.started_at').run(owner,new Date(data.startedAt).toISOString());
    audit(tid,user,'proclubs-start',before,data);
    return {ok:true};
  });
}

/**
 * Called by the account-creation / join code with ids it already trusts (not from a raw request body).
 * Saves the player's own gamertag as a pending claim; the organizer approves it in the Pro Clubs panel.
 */
export function claimGamertag(ownerId:string,playerId:string,gamertag:unknown){
  const tag=z.string().trim().min(1).max(60).safeParse(gamertag);
  if(!tag.success)return {ok:false as const};
  if(!one('SELECT 1 FROM community_players WHERE id=? AND owner_id=?',playerId,ownerId))return {ok:false as const};
  if(one('SELECT 1 FROM proclubs_links WHERE owner_id=? AND gamertag=?',ownerId,tag.data))return {ok:false as const,taken:true};
  db().prepare('INSERT INTO proclubs_claims(owner_id,gamertag,player_id,claimed_at) VALUES(?,?,?,?) ON CONFLICT(owner_id,gamertag) DO UPDATE SET player_id=excluded.player_id,claimed_at=excluded.claimed_at').run(ownerId,tag.data,playerId,new Date().toISOString());
  return {ok:true as const};
}
