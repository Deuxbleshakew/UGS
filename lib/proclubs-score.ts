/** Pure Pro Clubs bonus maths (no database), so it can be tested on its own. */
export const PROCLUBS_WEIGHT=0.5;
export const PROCLUBS_MIN_SECONDS=2700;
export const PROCLUBS_CAP=100;
export type ProRow={matchId:string;gamertag:string;playedAt:string;result:'W'|'D'|'L';rating:number;goals:number;assists:number;mom:boolean|number;secondsPlayed:number};
export type EloAdjustment={id:string;player:string;delta:number;at:string};
const clamp=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v));
const r4=(v:number)=>Math.round(v*1e4)/1e4;

/** One player in one match: result ±3, rating vs 6.5 (±4 max), goals+assists (2 max), man of the match 1, all halved. */
export function matchPoints(row:Pick<ProRow,'result'|'rating'|'goals'|'assists'|'mom'>){
  const result=row.result==='W'?3:row.result==='L'?-3:0;
  const performance=clamp((row.rating-6.5)*2,-4,4);
  const contribution=Math.min(2,0.5*(Math.max(0,row.goals)+Math.max(0,row.assists)));
  return r4(PROCLUBS_WEIGHT*(result+performance+contribution+(row.mom?1:0)));
}

/**
 * Turns saved RB Tiquicia rows into dated Elo adjustments. Safe to recompute any time: rows are de-duplicated by
 * match + gamertag, short games are ignored, and each player's running total stays within ±PROCLUBS_CAP.
 */
export function proclubsAdjustments(rows:ProRow[],links:Map<string,string>,startedAt:string|null):EloAdjustment[]{
  if(!startedAt)return [];
  const seen=new Set<string>(),usable:ProRow[]=[];
  for(const r of rows){
    const key=`${r.matchId}|${r.gamertag.toLowerCase()}`;
    if(seen.has(key))continue;seen.add(key);
    if(r.playedAt<startedAt||r.secondsPlayed<PROCLUBS_MIN_SECONDS||!links.has(r.gamertag.toLowerCase()))continue;
    usable.push(r);
  }
  usable.sort((a,b)=>a.playedAt.localeCompare(b.playedAt)||a.matchId.localeCompare(b.matchId)||a.gamertag.localeCompare(b.gamertag));
  const total=new Map<string,number>(),out:EloAdjustment[]=[];
  for(const r of usable){
    const player=links.get(r.gamertag.toLowerCase())!,before=total.get(player)??0;
    const after=clamp(before+matchPoints(r),-PROCLUBS_CAP,PROCLUBS_CAP),delta=r4(after-before);
    total.set(player,after);
    if(delta!==0)out.push({id:`proclubs:${r.matchId}:${r.gamertag.toLowerCase()}`,player,delta,at:r.playedAt});
  }
  return out;
}
