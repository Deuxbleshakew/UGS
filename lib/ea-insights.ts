// Records, awards, head-to-head and other insights for RB Tiquicia, worked out from saved EA
// matches only. Pure functions: no EA requests and no database writes. Because saved matches
// are kept forever, a finished week, month or year always gives the same winners.
export type InsightMatch={match_id:string;match_type:string;played_at:string;result:string|null;goals_for:number|null;goals_against:number|null;opponent:string|null;quit_by:string|null};
export type InsightPlayer={match_id:string;name:string;played_at:string;pos:string;rating:number|null;goals:number|null;assists:number|null;seconds:number|null;
  saves:number|null;goals_conceded:number|null;clean_sheet_def:number|null;motm:number|null};
export type Named={name:string;hidden:boolean;photo:{id:string;version:number}|null};
type Namer=(raw:string)=>Named;

export const TIMEZONE='America/New_York';
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const FULL_MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
/** Calendar date and hour in New York time. */
export function nyParts(at:string|number|Date){
  const p=Object.fromEntries(fmt.formatToParts(new Date(at)).map(x=>[x.type,x.value]));
  return {date:`${p.year}-${p.month}-${p.day}`,y:Number(p.year),m:Number(p.month),d:Number(p.day),hour:Number(p.hour)%24};
}
const isoDay=(t:number)=>new Date(t).toISOString().slice(0,10);
const utcDay=(date:string)=>Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7))-1,Number(date.slice(8,10)));
/** Monday of the week (Monday to Sunday, New York time) that a date belongs to. */
export function weekStart(date:string){const t=utcDay(date),dow=new Date(t).getUTCDay();return isoDay(t-((dow+6)%7)*86400_000);}

export type PeriodKind='week'|'month'|'year';
export function periodKey(kind:PeriodKind,date:string){return kind==='week'?weekStart(date):kind==='month'?date.slice(0,7):date.slice(0,4);}
export function periodLabel(kind:PeriodKind,key:string){
  if(kind==='year')return key;
  if(kind==='month')return `${FULL_MONTHS[Number(key.slice(5,7))-1]} ${key.slice(0,4)}`;
  const a=new Date(utcDay(key)),b=new Date(utcDay(key)+6*86400_000);
  const left=`${MONTHS[a.getUTCMonth()]} ${a.getUTCDate()}`,right=a.getUTCMonth()===b.getUTCMonth()?`${b.getUTCDate()}`:`${MONTHS[b.getUTCMonth()]} ${b.getUTCDate()}`;
  return `${left} – ${right}, ${b.getUTCFullYear()}`;
}
/** Fewest matches to win an average-based award, so one great game can't win it. */
export const MIN_MATCHES:Record<PeriodKind,number>={week:3,month:8,year:30};
export const MIN_KEEPER:Record<PeriodKind,number>={week:1,month:3,year:10};
const TITLES:Record<PeriodKind,string>={week:'Week',month:'Month',year:'Year'};

const round1=(n:number)=>Math.round(n*10)/10;
const pct=(a:number,b:number)=>b?Math.round(a/b*100):null;
type Rec={played:number;wins:number;draws:number;losses:number;goalsFor:number;goalsAgainst:number};
function record(ms:InsightMatch[]):Rec{
  const r={played:ms.length,wins:0,draws:0,losses:0,goalsFor:0,goalsAgainst:0};
  for(const m of ms){if(m.result==='win')r.wins++;else if(m.result==='draw')r.draws++;else if(m.result==='loss')r.losses++;r.goalsFor+=m.goals_for??0;r.goalsAgainst+=m.goals_against??0;}
  return r;
}
const known=(m:InsightMatch)=>m.result==='win'||m.result==='draw'||m.result==='loss';
const matchRef=(m:InsightMatch)=>({opponent:m.opponent||'Unknown club',goalsFor:m.goals_for,goalsAgainst:m.goals_against,playedAt:m.played_at,type:m.match_type==='friendlyMatch'?'Friendly':'League'});

type Totals={key:string;raw:string;matches:number;rated:number;ratingSum:number;goals:number;assists:number;motm:number;seconds:number;inGoal:number;saves:number;conceded:number;defCleanSheets:number};
function perPlayer(rows:InsightPlayer[]){
  const map=new Map<string,Totals>();
  for(const r of rows){
    const key=r.name.toLowerCase();let t=map.get(key);
    if(!t){t={key,raw:r.name,matches:0,rated:0,ratingSum:0,goals:0,assists:0,motm:0,seconds:0,inGoal:0,saves:0,conceded:0,defCleanSheets:0};map.set(key,t);}
    t.matches++;if(r.rating!=null){t.rated++;t.ratingSum+=r.rating;}
    t.goals+=r.goals??0;t.assists+=r.assists??0;t.motm+=r.motm===1?1:0;t.seconds+=r.seconds??0;
    if(r.pos==='goalkeeper'){t.inGoal++;t.saves+=r.saves??0;t.conceded+=r.goals_conceded??0;}
    if(r.clean_sheet_def===1)t.defCleanSheets++;
  }
  return [...map.values()];
}
/** The best value wins; ties share the award. A count award needs at least 1. */
function best(list:Totals[],value:(t:Totals)=>number|null,minimum=0.0001){
  let top:number|null=null,winners:Totals[]=[];
  for(const t of list){const v=value(t);if(v==null||v<minimum)continue;
    const r=Math.round(v*100)/100;if(top==null||r>top){top=r;winners=[t];}else if(r===top)winners.push(t);}
  return {top,winners};
}

export type Award={id:string;title:string;winners:Named[];value:string|null;match?:ReturnType<typeof matchRef>[]};
function awardsFor(kind:PeriodKind,ms:InsightMatch[],ps:InsightPlayer[],named:Namer):Award[]{
  const list=perPlayer(ps),T=TITLES[kind],out:Award[]=[];
  const add=(id:string,title:string,r:{top:number|null;winners:Totals[]},value:(top:number,w:Totals)=>string)=>
    out.push({id,title,winners:r.winners.map(w=>named(w.raw)),value:r.top==null?null:value(r.top,r.winners[0])});
  const plural=(n:number,w:string)=>`${n} ${n===1?w:w.endsWith('ch')?w+'es':w+'s'}`;
  add('player',`Player of the ${T}`,best(list.filter(t=>t.matches>=MIN_MATCHES[kind]&&t.rated),t=>t.ratingSum/t.rated),(v,w)=>`${v.toFixed(1)} average rating · ${plural(w.matches,'match')}`);
  add('goals','Golden Boot',best(list,t=>t.goals),v=>plural(v,'goal'));
  add('assists','Playmaker',best(list,t=>t.assists),v=>plural(v,'assist'));
  add('motm','MOTM King',best(list,t=>t.motm),v=>plural(v,'man of the match award'));
  add('minutes','Iron Man',best(list,t=>t.seconds),v=>`${Math.round(v/60)} minutes`);
  add('glove','Golden Glove',best(list.filter(t=>t.inGoal>=MIN_KEEPER[kind]&&t.saves+t.conceded>0),t=>t.saves/(t.saves+t.conceded)*100,0),(v,w)=>`${Math.round(v)}% saves · ${plural(w.inGoal,'match')} in goal`);
  add('wall','The Wall',best(list,t=>t.defCleanSheets),v=>plural(v,'clean sheet')+' in defense');
  // Match of the period: the biggest win; ties share it.
  const wins=ms.filter(m=>m.result==='win'&&m.goals_for!=null&&m.goals_against!=null);
  const margin=(m:InsightMatch)=>m.goals_for!-m.goals_against!;
  const top=wins.length?Math.max(...wins.map(margin)):null;
  const tied=top==null?[]:wins.filter(m=>margin(m)===top).sort((a,b)=>b.goals_for!-a.goals_for!||b.played_at.localeCompare(a.played_at));
  const most=tied.length?tied[0].goals_for:null;
  out.push({id:'match',title:`Match of the ${T}`,winners:[],value:top==null?null:`Won by ${top}`,match:tied.filter(m=>m.goals_for===most).slice(0,3).map(matchRef)});
  return out;
}

function streaks(ms:InsightMatch[]){
  const chrono=[...ms].filter(known).sort((a,b)=>a.played_at.localeCompare(b.played_at));
  const run=(ok:(m:InsightMatch)=>boolean)=>{
    let bestLen=0,bestFrom='',bestTo='',len=0,from='';
    for(const m of chrono){if(ok(m)){if(!len)from=m.played_at;len++;if(len>bestLen){bestLen=len;bestFrom=from;bestTo=m.played_at;}}else len=0;}
    return bestLen?{length:bestLen,from:bestFrom,to:bestTo}:null;
  };
  return {wins:run(m=>m.result==='win'),unbeaten:run(m=>m.result!=='loss')};
}

function combos(byMatch:Map<string,string[]>,results:Map<string,string>,size:2|3,raw:Map<string,string>,named:Namer){
  const counts=new Map<string,{played:number;wins:number;draws:number;losses:number}>();
  for(const [id,players] of byMatch){
    const res=results.get(id);if(res!=='win'&&res!=='draw'&&res!=='loss')continue;
    const p=[...new Set(players)].sort();
    const visit=(start:number,pick:string[])=>{
      if(pick.length===size){const k=pick.join('\u0000');const c=counts.get(k)??{played:0,wins:0,draws:0,losses:0};c.played++;
        if(res==='win')c.wins++;else if(res==='draw')c.draws++;else c.losses++;counts.set(k,c);return;}
      for(let i=start;i<p.length;i++)visit(i+1,[...pick,p[i]]);
    };
    if(p.length<=14)visit(0,[]);
  }
  return [...counts].filter(([,c])=>c.played>=3).map(([k,c])=>({players:k.split('\u0000').map(n=>named(raw.get(n)??n)),...c,winPct:pct(c.wins,c.played)!}))
    .sort((a,b)=>b.winPct-a.winPct||b.played-a.played).slice(0,8);
}

/** Everything on the Records, Awards and Insights parts of the page. */
export function buildInsights(matches:InsightMatch[],players:InsightPlayer[],named:Namer,now=Date.now()){
  const today=nyParts(now).date;
  const dateOf=new Map(matches.map(m=>[m.match_id,nyParts(m.played_at)]));
  const results=new Map(matches.map(m=>[m.match_id,m.result??'unknown']));
  const byMatch=new Map<string,string[]>(),raw=new Map<string,string>();
  for(const p of players){const k=p.name.toLowerCase();raw.set(k,p.name);if(!byMatch.has(p.match_id))byMatch.set(p.match_id,[]);byMatch.get(p.match_id)!.push(k);}
  const matchById=new Map(matches.map(m=>[m.match_id,m]));

  // Awards for every week, month and year. The current one is "in progress".
  const awards=(['week','month','year'] as PeriodKind[]).map(kind=>{
    const current=periodKey(kind,today),groups=new Map<string,{ms:InsightMatch[];ps:InsightPlayer[]}>();
    const g=(k:string)=>{let x=groups.get(k);if(!x){x={ms:[],ps:[]};groups.set(k,x);}return x;};
    g(current);
    for(const m of matches)g(periodKey(kind,dateOf.get(m.match_id)!.date)).ms.push(m);
    for(const p of players){const d=dateOf.get(p.match_id);if(d)g(periodKey(kind,d.date)).ps.push(p);}
    const keep=kind==='week'?12:kind==='month'?12:10;
    const periods=[...groups].filter(([k,x])=>k===current||x.ms.length).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,keep+1)
      .map(([key,x])=>({key,label:periodLabel(kind,key),inProgress:key===current,record:record(x.ms),awards:x.ms.length?awardsFor(kind,x.ms,x.ps,named):[]}));
    return {kind,minMatches:MIN_MATCHES[kind],minKeeper:MIN_KEEPER[kind],periods};
  });

  // Weekly recap: this week and last week.
  const recap=[weekStart(today),weekStart(isoDay(utcDay(today)-7*86400_000))].map((key,i)=>{
    const ms=matches.filter(m=>weekStart(dateOf.get(m.match_id)!.date)===key),ids=new Set(ms.map(m=>m.match_id));
    const ps=players.filter(p=>ids.has(p.match_id)),list=perPlayer(ps);
    const topRating=ps.filter(p=>p.rating!=null).sort((a,b)=>b.rating!-a.rating!)[0];
    const scorers=best(list,t=>t.goals);
    return {title:i===0?'This week':'Last week',label:periodLabel('week',key),record:record(ms),
      topScorers:scorers.winners.map(w=>named(w.raw)),topGoals:scorers.top,
      bestRating:topRating?{...named(topRating.name),rating:topRating.rating!,opponent:matchById.get(topRating.match_id)?.opponent||'Unknown club'}:null,
      motm:list.filter(t=>t.motm>0).sort((a,b)=>b.motm-a.motm).map(t=>({...named(t.raw),count:t.motm}))};
  });

  // Records across all saved matches.
  const rowRef=(p:InsightPlayer,value:number)=>({...named(p.name),value,...matchRef(matchById.get(p.match_id)??{match_id:'',match_type:'',played_at:p.played_at,result:null,goals_for:null,goals_against:null,opponent:null,quit_by:null})});
  const topRows=(f:(p:InsightPlayer)=>number|null)=>{
    const vals=players.map(p=>[p,f(p)] as const).filter(([,v])=>v!=null&&v>0) as [InsightPlayer,number][];
    if(!vals.length)return [];const top=Math.max(...vals.map(([,v])=>v));
    return vals.filter(([,v])=>v===top).sort((a,b)=>b[0].played_at.localeCompare(a[0].played_at)).slice(0,3).map(([p,v])=>rowRef(p,v));
  };
  const hatTricks=new Map<string,number>();for(const p of players)if((p.goals??0)>=3)hatTricks.set(p.name.toLowerCase(),(hatTricks.get(p.name.toLowerCase())??0)+1);
  const scored=matches.filter(m=>m.goals_for!=null&&m.goals_against!=null);
  const extreme=(res:string,sign:1|-1)=>{
    const list=scored.filter(m=>m.result===res);if(!list.length)return null;
    return list.sort((a,b)=>sign*((b.goals_for!-b.goals_against!)-(a.goals_for!-a.goals_against!))||(sign>0?b.goals_for!-a.goals_for!:b.goals_against!-a.goals_against!)||b.played_at.localeCompare(a.played_at)).map(matchRef)[0];
  };
  const records={
    mostGoals:topRows(p=>p.goals),mostAssists:topRows(p=>p.assists),highestRating:topRows(p=>p.rating),
    hatTricks:[...hatTricks].map(([k,n])=>({...named(raw.get(k)??k),count:n})).sort((a,b)=>b.count-a.count),
    biggestWin:extreme('win',1),biggestLoss:extreme('loss',-1),
    mostGoalsInGame:scored.length?[...scored].sort((a,b)=>(b.goals_for!+b.goals_against!)-(a.goals_for!+a.goals_against!)||b.played_at.localeCompare(a.played_at)).map(matchRef)[0]:null,
    streaks:streaks(matches),
  };

  // Head-to-head by opponent club name.
  const opp=new Map<string,InsightMatch[]>();for(const m of matches){const k=(m.opponent||'Unknown club');if(!opp.has(k))opp.set(k,[]);opp.get(k)!.push(m);}
  const headToHead=[...opp].map(([opponent,ms])=>{const r=record(ms),k=ms.filter(known).length;
    return {opponent,...r,points:k?round1((r.wins*3+r.draws)/k):null,winPct:pct(r.wins,k),lastPlayed:ms.map(m=>m.played_at).sort().at(-1)!};}).sort((a,b)=>b.played-a.played||a.opponent.localeCompare(b.opponent));
  const rated=headToHead.filter(h=>h.played>=2&&h.points!=null);
  const toughest=rated.length?[...rated].sort((a,b)=>a.points!-b.points!||b.played-a.played)[0].opponent:null;
  const easiest=rated.length?[...rated].sort((a,b)=>b.points!-a.points!||b.played-a.played)[0].opponent:null;

  // Team win % with and without each player (matches with a known result only).
  const knownIds=matches.filter(known).map(m=>m.match_id);
  const inMatch=new Map<string,Set<string>>();for(const [id,ps] of byMatch)for(const p of ps){if(!inMatch.has(p))inMatch.set(p,new Set());inMatch.get(p)!.add(id);}
  const withWithout=[...inMatch].map(([k,ids])=>{
    const w=knownIds.filter(id=>ids.has(id)),wo=knownIds.filter(id=>!ids.has(id));
    const wins=(l:string[])=>l.filter(id=>results.get(id)==='win').length;
    const withPct=pct(wins(w),w.length),withoutPct=pct(wins(wo),wo.length);
    return {...named(raw.get(k)??k),withMatches:w.length,withPct,withoutMatches:wo.length,withoutPct,difference:withPct!=null&&withoutPct!=null?withPct-withoutPct:null};
  }).filter(r=>r.withMatches>=3).sort((a,b)=>(b.difference??-999)-(a.difference??-999));

  // Results by hour of the day (New York time).
  const hours=new Map<number,InsightMatch[]>();for(const m of matches){const h=dateOf.get(m.match_id)!.hour;if(!hours.has(h))hours.set(h,[]);hours.get(h)!.push(m);}
  const timeOfDay=[...hours].sort((a,b)=>a[0]-b[0]).map(([hour,ms])=>{const r=record(ms);return {hour,...r,winPct:pct(r.wins,ms.filter(known).length)};});

  const quits={matches:matches.length,us:matches.filter(m=>m.quit_by==='us').length,them:matches.filter(m=>m.quit_by==='them').length};

  const margin=(m:InsightMatch)=>m.goals_for!-m.goals_against!;
  const patterns={winBy1:0,winBy2:0,winBy3:0,draws:0,lossBy1:0,lossBy2:0,lossBy3:0,scored:scored.length};
  for(const m of scored){const d=margin(m);if(d===0)patterns.draws++;else if(d>0)patterns[d===1?'winBy1':d===2?'winBy2':'winBy3']++;else patterns[d===-1?'lossBy1':d===-2?'lossBy2':'lossBy3']++;}

  // Activity calendar: the last 26 weeks, Monday to Sunday.
  const calendarStart=isoDay(utcDay(weekStart(today))-25*7*86400_000);
  const days=new Map<string,{date:string;played:number;wins:number;draws:number;losses:number}>();
  for(const m of matches){const date=dateOf.get(m.match_id)!.date;if(date<calendarStart||date>today)continue;
    const x=days.get(date)??{date,played:0,wins:0,draws:0,losses:0};x.played++;if(m.result==='win')x.wins++;else if(m.result==='draw')x.draws++;else if(m.result==='loss')x.losses++;days.set(date,x);}

  return {today,awards,recap,records,headToHead,toughest,easiest,withWithout,
    combos:{pairs:combos(byMatch,results,2,raw,named),trios:combos(byMatch,results,3,raw,named)},
    timeOfDay,quits,patterns,calendar:{start:calendarStart,end:today,days:[...days.values()].sort((a,b)=>a.date.localeCompare(b.date))}};
}
