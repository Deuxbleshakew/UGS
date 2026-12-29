// Decodes EA's undocumented per-player match event counters into named stats.
// Mapping ported from fc-clubs-api's events.py (MIT), which uses only the mappings that the
// community research at https://github.com/Interactive-63/eafc-pro-clubs-api-research rates
// confirmed / high confidence. These are estimates: EA sometimes sends incomplete counters.
type Counts=Map<number,number>;
type Stat={key:string;label:string;add:number[];minus?:number[]};
export const EVENT_GROUPS:{group:string;stats:Stat[]}[]=[
  {group:'Passing',stats:[
    {key:'passFwd',label:'Forward passes',add:[30]},{key:'passBack',label:'Backward passes',add:[32]},{key:'passSide',label:'Sideways passes',add:[34]},
    {key:'passShort',label:'Short passes',add:[24]},{key:'passMedium',label:'Medium passes',add:[26]},{key:'passLong',label:'Long passes',add:[28]},
    {key:'crossesDone',label:'Crosses completed',add:[36]},{key:'crossesFailed',label:'Crosses failed',add:[37]},
    {key:'throughBalls',label:'Through balls',add:[152]},{key:'firstTime',label:'First-time passes',add:[143]},{key:'switches',label:'Switches of play',add:[144]}]},
  {group:'Attacking',stats:[
    {key:'shotsOn',label:'Shots on target',add:[217]},{key:'shotsOff',label:'Shots off target',add:[218]},
    {key:'onInBox',label:'On target, inside box',add:[13]},{key:'onOutBox',label:'On target, outside box',add:[18]},
    {key:'secondAssists',label:'Second assists',add:[115]},{key:'dribbles',label:'Dribbles completed',add:[174]},
    {key:'beaten',label:'Players beaten',add:[112],minus:[38]},{key:'skillBeaten',label:'Beaten with a skill move',add:[38]},
    {key:'weakFoot',label:'Weak-foot goals',add:[131]},{key:'firstTimeGoals',label:'First-time goals',add:[128]}]},
  {group:'Defending',stats:[
    {key:'tacklesWon',label:'Tackles won',add:[0]},{key:'tacklesLost',label:'Tackles lost',add:[1]},
    {key:'standing',label:'Standing tackles won',add:[229]},{key:'sliding',label:'Sliding tackles won',add:[230]},
    {key:'interceptions',label:'Interceptions',add:[6]},{key:'dispossessed',label:'Opponents dispossessed',add:[158]},
    {key:'crossesBlocked',label:'Crosses blocked',add:[156]},{key:'aerialAtt',label:'Aerial duels won (attacking)',add:[265]},{key:'aerialDef',label:'Aerial duels won (defending)',add:[266]}]},
  {group:'Possession',stats:[
    {key:'wonDef',label:'Won, defensive third',add:[108]},{key:'wonMid',label:'Won, middle third',add:[109]},{key:'wonAtt',label:'Won, attacking third',add:[110]},
    {key:'lostDef',label:'Lost, defensive third',add:[105]},{key:'lostMid',label:'Lost, middle third',add:[106]},{key:'lostAtt',label:'Lost, attacking third',add:[107]}]},
  {group:'Discipline',stats:[
    {key:'fouls',label:'Fouls conceded',add:[2,3]},{key:'fouled',label:'Times fouled',add:[4]},{key:'yellows',label:'Yellow cards',add:[95,213]},
    {key:'penalties',label:'Penalties conceded',add:[94]},{key:'offside',label:'Passes caught offside',add:[153]},
    {key:'inPosition',label:'Praised for positioning',add:[111]},{key:'outOfPosition',label:'Out of position',add:[219]}]},
];
export const EVENT_KEYS=EVENT_GROUPS.flatMap(g=>g.stats.map(s=>s.key));

/** Merges match_event_aggregate_0..3 ("215:21,216:5") into event id -> count. Bad pairs are ignored. */
export function parseEvents(player:Record<string,unknown>):Counts{
  const counts:Counts=new Map();
  for(const [key,value] of Object.entries(player)){
    if(!key.startsWith('match_event_aggregate_')||typeof value!=='string')continue;
    for(const pair of value.split(',')){
      const [a,b]=pair.split(':');if(b===undefined)continue;
      const id=Number(a),n=Number(b);if(!Number.isInteger(id)||!Number.isInteger(n))continue;
      counts.set(id,(counts.get(id)??0)+n);
    }
  }
  return counts;
}
export function decodeEvents(counts:Counts){
  const get=(ids:number[])=>ids.reduce((a,id)=>a+(counts.get(id)??0),0);
  const out:Record<string,number>={};
  for(const g of EVENT_GROUPS)for(const s of g.stats)out[s.key]=s.minus?Math.max(0,get(s.add)-get(s.minus)):get(s.add);
  return out;
}
/** The library's completeness check: when EA reports 10+ passes but the events account for
 *  fewer than half of them, the counters are incomplete and the row is left out. */
export function eventsComplete(counts:Counts,passesMade:number|null){
  if(passesMade==null||passesMade<10)return true;
  return (counts.get(215)??0)+(counts.get(153)??0)>=passesMade/2;
}
