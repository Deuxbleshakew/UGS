import type {DatabaseSync,SQLInputValue} from 'node:sqlite';
import {database} from '@/scripts/local-store.mjs';
import {z} from 'zod';
import {CompetitionError} from './competition-server';
import {EA_CLUB_ID} from './ea-club';
import {proclubsAdjustments as compute,PROCLUBS_CAP,type EloAdjustment,type ProRow} from './proclubs-score';

const db=()=>database() as DatabaseSync;
const rows=<T>(sql:string,...a:SQLInputValue[])=>db().prepare(sql).all(...a) as T[];
const one=<T>(sql:string,...a:SQLInputValue[])=>db().prepare(sql).get(...a) as T|undefined;
type Actor={userId:string;displayName:string};
function fail(message:string,status=400):never{throw new CompetitionError(message,status);}

type SavedRow={match_id:string;name:string;played_at:string;result:'win'|'draw'|'loss';rating:number;goals:number|null;assists:number|null;motm:number|null;seconds:number};
/** Use the RB Tiquicia match index already populated by the EA stats feature. */
export function savedProclubsRows(connection:DatabaseSync):ProRow[]{
  const saved=connection.prepare(
    "SELECT p.match_id,p.name,p.played_at,m.result,p.rating,p.goals,p.assists,p.motm,p.seconds "+
    "FROM ea_club_match_players p JOIN ea_club_matches m ON m.club_id=p.club_id AND m.match_id=p.match_id "+
    "WHERE p.club_id=? AND m.dnf=0 AND m.quit_by IS NULL "+
    "AND m.result IN ('win','draw','loss') AND p.rating IS NOT NULL AND p.seconds IS NOT NULL "+
    "AND p.name<>'' AND lower(p.name)<>'unknown' ORDER BY p.played_at,p.match_id,p.name"
  ).all(EA_CLUB_ID) as SavedRow[];
  return saved.filter(r=>Number.isFinite(r.rating)&&r.rating>=0&&r.rating<=10&&Number.isFinite(r.seconds)&&r.seconds>=0)
    .map(r=>({matchId:r.match_id,gamertag:r.name,playedAt:r.played_at,
      result:r.result==='win'?'W':r.result==='loss'?'L':'D',rating:r.rating,
      goals:r.goals??0,assists:r.assists??0,mom:r.motm===1,secondsPlayed:r.seconds}));
}

type LinkSource='manual'|'automatic'|'blocked';
type Player={id:string;name:string};
function effectiveLinks(ownerId:string,matches:ProRow[]){
  const stored=rows<{gamertag:string;player_id:string}>('SELECT gamertag,player_id FROM proclubs_links WHERE owner_id=?',ownerId);
  const explicit=new Map(stored.map(r=>[r.gamertag.toLowerCase(),r.player_id]));
  const pending=new Set(rows<{gamertag:string}>('SELECT gamertag FROM proclubs_claims WHERE owner_id=?',ownerId).map(r=>r.gamertag.toLowerCase()));
  const links=new Map<string,string>(),sources=new Map<string,LinkSource>();
  for(const [tag,playerId] of explicit){sources.set(tag,playerId?'manual':'blocked');if(playerId)links.set(tag,playerId);}
  const players=rows<Player>("SELECT id,name FROM community_players WHERE owner_id=? AND COALESCE(in_tournament,1)<>0",ownerId);
  const byName=new Map<string,Set<string>>();
  for(const p of players){const key=p.name.trim().toLowerCase(),ids=byName.get(key)??new Set<string>();ids.add(p.id);byName.set(key,ids);}
  const roster=rows<{name:string;gamertag:string}>("SELECT name,gamertag FROM tiquicia_players WHERE trim(gamertag)<>''");
  const rosterNames=new Map<string,Set<string>>();
  for(const p of roster){const key=p.gamertag.trim().toLowerCase(),names=rosterNames.get(key)??new Set<string>();names.add(p.name.trim().toLowerCase());rosterNames.set(key,names);}
  for(const match of matches){
    const tag=match.gamertag.trim().toLowerCase();
    if(explicit.has(tag)||sources.has(tag)||pending.has(tag))continue;
    const candidates=new Set(byName.get(tag)??[]);
    for(const name of rosterNames.get(tag)??[])for(const id of byName.get(name)??[])candidates.add(id);
    if(candidates.size===1){links.set(tag,[...candidates][0]);sources.set(tag,'automatic');}
  }
  return {links,sources};
}
function load(ownerId:string){
  const startedAt=one<{started_at:string}>('SELECT started_at FROM proclubs_start WHERE owner_id=?',ownerId)?.started_at??null;
  const matches=savedProclubsRows(db()),{links,sources}=effectiveLinks(ownerId,matches);
  return {startedAt,links,sources,matches};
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
  const owner=ownerOnly(tid,user),{startedAt,links,sources,matches}=load(owner);
  const counted=new Map<string,number>(),bonus=new Map<string,number>();
  for(const a of compute(matches,links,startedAt)){const tag=a.id.split(':')[2];counted.set(tag,(counted.get(tag)??0)+1);bonus.set(tag,Math.round(((bonus.get(tag)??0)+a.delta)*1e4)/1e4);}
  const tags=new Map<string,{gamertag:string;matches:number}>();
  for(const m of matches){const k=m.gamertag.toLowerCase(),t=tags.get(k)??{gamertag:m.gamertag,matches:0};t.matches++;tags.set(k,t);}
  for(const k of sources.keys())if(!tags.has(k))tags.set(k,{gamertag:k,matches:0});
  const claims=rows<{gamertag:string;player_id:string;name:string}>('SELECT c.gamertag,c.player_id,p.name FROM proclubs_claims c JOIN community_players p ON p.id=c.player_id WHERE c.owner_id=? ORDER BY c.claimed_at',owner).map(c=>({gamertag:c.gamertag,playerId:c.player_id,playerName:c.name}));
  return {startedAt,cap:PROCLUBS_CAP,claims,matchCount:new Set(matches.map(m=>m.matchId)).size,
    gamertags:[...tags.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,t])=>({...t,playerId:links.get(k)??null,source:sources.get(k)??null,counted:counted.get(k)??0,bonus:bonus.get(k)??0}))};
}

export function linkGamertag(tid:string,user:Actor,input:unknown){
  const data=z.object({gamertag:z.string().trim().min(1).max(60),playerId:z.string().nullable()}).parse(input);
  return atomic(()=>{
    const owner=ownerOnly(tid,user),before=one('SELECT gamertag,player_id FROM proclubs_links WHERE owner_id=? AND gamertag=?',owner,data.gamertag)??null;
    if(data.playerId!==null&&!one('SELECT 1 FROM community_players WHERE id=? AND owner_id=?',data.playerId,owner))fail('Unknown player.');
    // An empty player_id is an explicit "Not linked" choice; it blocks automatic matching.
    db().prepare('INSERT INTO proclubs_links(owner_id,gamertag,player_id) VALUES(?,?,?) ON CONFLICT(owner_id,gamertag) DO UPDATE SET player_id=excluded.player_id').run(owner,data.gamertag,data.playerId??'');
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

export function claimGamertag(ownerId:string,playerId:string,gamertag:unknown){
  const tag=z.string().trim().min(1).max(60).safeParse(gamertag);
  if(!tag.success)return {ok:false as const};
  if(!one('SELECT 1 FROM community_players WHERE id=? AND owner_id=?',playerId,ownerId))return {ok:false as const};
  if(one('SELECT 1 FROM proclubs_links WHERE owner_id=? AND gamertag=?',ownerId,tag.data))return {ok:false as const,taken:true};
  db().prepare('INSERT INTO proclubs_claims(owner_id,gamertag,player_id,claimed_at) VALUES(?,?,?,?) ON CONFLICT(owner_id,gamertag) DO UPDATE SET player_id=excluded.player_id,claimed_at=excluded.claimed_at').run(ownerId,tag.data,playerId,new Date().toISOString());
  return {ok:true as const};
}
