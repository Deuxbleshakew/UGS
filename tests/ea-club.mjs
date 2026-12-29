// Run bundled, like the other tests that import '@/' paths:
//   npx esbuild tests/ea-club.mjs --bundle --platform=node --format=esm --alias:@=. --outfile=<temp>/ea-club-test.mjs && node <temp>/ea-club-test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readEaClub,refreshEaClub,setEaClubEnabled,setEaClubAuto,setEaClubPlayerHidden,runScheduledEaRefresh,eaAutoSlot,EA_CLUB_ID} from '../lib/ea-club.ts';

// Never contacts EA: a fake fetcher plays EA's answers. In-memory database with every migration.
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const file of fs.readdirSync('drizzle').filter(n=>/^\d+_.*\.sql$/.test(n)).sort())db.exec(fs.readFileSync(`drizzle/${file}`,'utf8'));
globalThis[Symbol.for('matchroom.sqlite')]=db;
db.exec("INSERT INTO accounts(id,email,name,password_hash,owner,created_at) VALUES('owner','','Owner','x',1,'now'),('m','','Member','x',0,'now')");
db.exec("INSERT INTO tournaments(id,name,owner_id,config,created_at) VALUES('t','Cup','owner','{}','now')");
db.exec("INSERT INTO fixtures(id,tournament_id,home,away,stage,matchday,status) VALUES('f','t','a','b','league',1,'finalized')");
db.exec("INSERT INTO tiquicia_players(id,name,position,gamertag,shirt_number,created_by,created_at) VALUES('r1','Captain','ST','GamerTwo',9,'owner','now')");
const owner={userId:'owner',isOwner:true},member={userId:'m',isOwner:false};
// Fingerprint every table that is not ours (the roster is checked separately), to prove nothing else changes.
const others=()=>{const h=createHash('sha256');for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'ea_club_%' AND name NOT IN ('tiquicia_players','tiquicia_player_photos') ORDER BY name").all())h.update(name+JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all()));return h.digest('hex');};
const before=others();

const club=(goals,against,extra={})=>({goals:String(goals),goalsAgainst:String(against),wins:'0',losses:'0',ties:'0',winnerByDnf:'0',...extra});
const outfield=(name,extra={})=>({playername:name,pos:'forward',rating:'8.4',goals:'2',assists:'1',shots:'4',passesmade:'9',passattempts:'10',tacklesmade:'1',tackleattempts:'4',mom:'1',secondsPlayed:'5400',goalsconceded:'3',cleansheetsany:'0',cleansheetsdef:'1',saves:'0',
  realtimeidle:'6',realtimegame:'900',archetypeid:'11',match_event_aggregate_0:'215:8,30:3,6:2',match_event_aggregate_1:'109:1,bad,4:x',...extra});
const keeper=(name,saves,conceded,cs)=>({playername:name,pos:'goalkeeper',rating:'7.0',goals:'0',assists:'0',secondsPlayed:'5400',saves:String(saves),goalsconceded:String(conceded),cleansheetsgk:cs?'1':'0',reflexSaves:'2',ballDiveSaves:'1'});
const match=(id,t,us,them,oppName='Rivals FC',players={'1':outfield('Tiquicia One')})=>({matchId:id,timestamp:t,
  clubs:{[EA_CLUB_ID]:{...us,TEAM:'689',details:{name:'RB Tiquicia'}},'999':{...them,details:{name:oppName}}},
  players:{[EA_CLUB_ID]:players,'999':{'2':{playername:'Opponent Secret',rating:'6.0'}}},
  aggregate:{[EA_CLUB_ID]:{shots:'12',passesmade:'100',passattempts:'120',tacklesmade:'10',tackleattempts:'30'},'999':{shots:'5',passesmade:'80',passattempts:'100',tacklesmade:'8',tackleattempts:'20'}}});
let league=[match('m1',1797600000,club(3,1,{wins:'1'}),club(1,3),'Rivals FC',{'1':outfield('Tiquicia One'),'3':keeper('Keeper Kev',4,1,false)}),
  match('m2',1797500000,club(2,2,{ties:'1'}),club(2,2),'Rivals FC',{'1':outfield('Tiquicia One',{pos:'midfielder'}),'3':keeper('Keeper Kev',3,0,true)})];
let friendly=[match('m3',1797700000,club(1,0),club(0,1),'<script>x</script>'),match('m4',1797400000,club(0,2),club(2,0,{winnerByDnf:'1'})),
  match('m6',1797300000,{wins:'0',losses:'0',ties:'0'},{}),match('m7',1797200000,{ties:'1'},{ties:'1'},'Old Club',{'9':outfield('Former Fred',{pos:'defender',passesmade:'30',match_event_aggregate_0:'215:2'})})];
let plan={},career=true;const calls=[];
let trophies=[];
const answer={
  'clubs/info':()=>({[EA_CLUB_ID]:{name:'RB Tiquicia',clubId:Number(EA_CLUB_ID),customKit:{stadName:'Estadio de nive'}}}),
  'clubs/overallStats':()=>[{clubId:EA_CLUB_ID,gamesPlayed:'279',wins:'135',ties:'36',losses:'108',goals:'938',goalsAgainst:'871',skillRating:'1950',wstreak:'0',unbeatenstreak:'4',bestDivision:'2',promotions:'3',relegations:'1'}],
  'members/stats':()=>({members:[
    {name:'GamerOne',proName:'One',favoritePosition:'forward',proOverall:'84',gamesPlayed:'28',goals:'18',assists:'12',ratingAve:'7.9',manOfTheMatch:'7',passSuccessRate:'89',tackleSuccessRate:'',winRate:'57',shotSuccessRate:'60',passesMade:'500',tacklesMade:'40',redCards:'1',cleanSheetsGK:'0'},
    {name:'GamerTwo',proName:'Two',favoritePosition:'defender',gamesPlayed:'10'},
    {name:'Keeper Kev',proName:'Kev',favoritePosition:'goalkeeper',gamesPlayed:'5',cleanSheetsGK:'2'},
    {name:'NewKid',proName:'Captain',favoritePosition:'midfielder',gamesPlayed:'1'}]}),
  'members/career/stats':()=>({members:[{name:'GamerOne',gamesPlayed:'200',goals:'150',assists:'90',ratingAve:'7.5',manOfTheMatch:'40'}]}),
  'clubs/matches':u=>u.searchParams.get('matchType')==='leagueMatch'?league:friendly,
  'currentSeasonLeaderboard/search':u=>{assert.equal(u.searchParams.get('clubName'),'RB Tiquicia');return [{clubId:'777',points:'99'},{clubId:EA_CLUB_ID,points:'42',currentDivision:'3',reputationtier:'2',gamesPlayed:'16',wins:'9',ties:'2',losses:'5',goals:'40',goalsAgainst:'30',cleanSheets:'4'}];},
  'club/playoffAchievements':()=>trophies,
  'allTimeLeaderboard/search':u=>{assert.equal(u.searchParams.get('clubName'),'RB Tiquicia');return [{clubId:EA_CLUB_ID,points:'310',gamesPlayed:'120',wins:'70',ties:'20',losses:'30',goals:'300',goalsAgainst:'200',cleanSheets:'25',promotions:'3',relegations:'1',bestDivision:'2'}];},
};
const fetcher=async(url,init)=>{
  const u=new URL(url);const ep=u.pathname.replace('/api/fc/','');calls.push(ep);
  assert.equal(u.origin,'https://proclubs.ea.com');assert.equal(u.searchParams.get('platform'),'common-gen5');
  assert.equal(init.method,'GET');assert.match(init.headers['User-Agent'],/^UGS-Matchroom/);assert.equal(init.headers.Cookie,undefined);
  const p=plan[ep];
  if(ep==='members/career/stats'&&!career)return new Response('no',{status:404});
  if(p==='hang')return new Promise((_,r)=>init.signal.addEventListener('abort',()=>r(init.signal.reason)));
  if(typeof p==='number')return new Response('no',{status:p});
  if(p==='junk')return new Response('<html>',{status:200});
  if(p==='wrong')return Response.json({123:{name:'Other club'}});
  return Response.json(answer[ep](u));
};
// AbortSignal.timeout does not keep Node alive on its own; a real socket would.
const keepAlive=setInterval(()=>{},1000);
let clock=Date.parse('2026-12-20T12:00:00Z');
const gaps=[];
const opts=()=>({fetcher,timeoutMs:100,now:()=>clock,sleep:async ms=>{gaps.push(ms);}});
const later=(ms=61_000)=>{clock+=ms;};
const roster=()=>db.prepare('SELECT name,position,gamertag,shirt_number FROM tiquicia_players ORDER BY name').all().map(r=>({...r}));

// Off by default: members see nothing, and only the organizer can refresh or switch anything.
assert.deepEqual(readEaClub(member),{enabled:false,canManage:false,status:null,data:null});
await assert.rejects(refreshEaClub(member,opts()),/Only the organizer/);
assert.throws(()=>setEaClubEnabled(member,{enabled:true}),/Only the organizer/);
assert.throws(()=>setEaClubAuto(member,{enabled:false}),/Only the organizer/);
assert.equal(calls.length,0);

// Successful refresh: nine requests, one at a time, a second apart.
let v=await refreshEaClub(owner,opts());
assert.deepEqual(calls,['clubs/info','clubs/overallStats','members/stats','clubs/matches','clubs/matches','members/career/stats','currentSeasonLeaderboard/search','allTimeLeaderboard/search','club/playoffAchievements']);
assert.deepEqual(gaps,[1000,1000,1000,1000,1000,1000,1000,1000]);
assert.equal(v.status.lastOutcome,'success');assert.equal(v.status.lastAttemptBy,'manual');assert.equal(v.enabled,false);
let d=v.data;
assert.deepEqual(d.standing,{currentDivision:3,points:42,reputationTier:2,games:16,wins:9,draws:2,losses:5,goalsFor:40,goalsAgainst:30,cleanSheets:4});
assert.deepEqual(d.trophies,[]);
assert.equal(d.club.wins,135);assert.equal(d.club.goalsPerGame,3.4);assert.equal(d.club.concededPerGame,3.1);assert.equal(d.club.promotions,3);

// History: newest first, results never guessed from missing scores, team totals kept separate.
assert.deepEqual(d.history.items.map(m=>[m.matchId,m.type,m.result,m.goalsFor,m.goalsAgainst,m.dnf]),[
  ['m3','Friendly','win',1,0,false],['m1','League','win',3,1,false],['m2','League','draw',2,2,false],['m4','Friendly','loss',0,2,true],
  ['m6','Friendly','unknown',null,null,false],['m7','Friendly','unknown',null,null,false]]);
assert.deepEqual(d.history.totals,{played:6,wins:2,draws:1,losses:1,unknown:2,goalsFor:6,goalsAgainst:5,otherGoals:1,cleanSheets:1,cleanSheetPct:25,
  biggestWin:{opponent:'Rivals FC',goalsFor:3,goalsAgainst:1,playedAt:'2026-12-18T13:20:00.000Z'}});
assert.deepEqual(d.history.items[0].team,{us:{shots:12,passes:100,passPct:83,tackles:10,tacklePct:33,redCards:null},them:{shots:5,passes:80,passPct:80,tackles:8,tacklePct:40,redCards:null}});
assert.equal(d.history.items[0].opponent,'<script>x</script>');// rendered as text by React, never as HTML
assert.ok(!JSON.stringify(v).includes('Opponent Secret'),'opponent players are never returned');

// v6: club images (loaded by the browser from EA's image servers) and all-time totals.
assert.deepEqual(d.images,{crest:'https://eafc24.content.easports.com/fifa/fltOnlineAssets/24B23FDE-7835-41C2-87A2-F453DFDB2E82/2024/fcweb/crests/256x256/l689.png',
  division:'https://media.contentapi.ea.com/content/dam/eacom/fc/pro-clubs/divisioncrest3.png',reputation:'https://media.contentapi.ea.com/content/dam/eacom/fc/pro-clubs/reputation-tier2.png'});
assert.deepEqual(d.alltime,{points:310,games:120,wins:70,draws:20,losses:30,goalsFor:300,goalsAgainst:200,cleanSheets:25,promotions:3,relegations:1,bestDivision:2});

// v6 insights, as of Sunday 20 Dec 2026, 7 AM New York time. This week runs Mon 14 – Sun 20 Dec.
const ins=readEaClub(owner,{now:()=>clock}).data.insights;
assert.equal(ins.today,'2026-12-20');
const week=ins.awards.find(a=>a.kind==='week'),thisWeek=week.periods[0];
assert.equal(thisWeek.key,'2026-12-14');assert.equal(thisWeek.label,'Dec 14 – 20, 2026');assert.equal(thisWeek.inProgress,true);
assert.deepEqual(thisWeek.record,{played:5,wins:2,draws:1,losses:1,goalsFor:6,goalsAgainst:5});// m7 fell on Sun 13 Dec, New York time
const award=(p,id)=>p.awards.find(a=>a.id===id);
assert.deepEqual(award(thisWeek,'player').winners.map(w=>w.name),['Tiquicia One']);assert.equal(award(thisWeek,'player').value,'8.4 average rating · 5 matches');// Kev has 2 matches: below the minimum of 3
assert.equal(award(thisWeek,'goals').value,'10 goals');
assert.deepEqual(award(thisWeek,'motm').winners.map(w=>w.name),['Tiquicia One']);
assert.deepEqual(award(thisWeek,'glove').winners.map(w=>w.name),['Keeper Kev']);assert.equal(award(thisWeek,'glove').value,'88% saves · 2 matches in goal');
assert.deepEqual(award(thisWeek,'minutes').winners.map(w=>w.name),['Tiquicia One']);
assert.equal(award(thisWeek,'wall').value,null);// no defender clean sheet this week
assert.deepEqual(award(thisWeek,'match').match.map(m=>[m.opponent,m.goalsFor,m.goalsAgainst]),[['Rivals FC',3,1]]);
assert.equal(week.periods[1].key,'2026-12-07');assert.equal(week.periods[1].inProgress,false);
assert.deepEqual(award(week.periods[1],'wall').winners.map(w=>w.name),['Former Fred']);
assert.equal(award(week.periods[1],'player').value,null);// one match is not enough
// Ties share an award: two players with the same goals both win the Golden Boot.
const month=ins.awards.find(a=>a.kind==='month').periods[0];assert.equal(month.label,'December 2026');assert.equal(month.record.played,6);
assert.equal(ins.awards.find(a=>a.kind==='year').periods[0].key,'2026');
assert.deepEqual(ins.recap.map(r=>[r.title,r.record.played]),[['This week',5],['Last week',1]]);
assert.equal(ins.recap[0].bestRating.name,'Tiquicia One');assert.deepEqual(ins.recap[0].motm.map(m=>[m.name,m.count]),[['Tiquicia One',5]]);
// Records and streaks (known results only, oldest first: m4 L, m2 D, m1 W, m3 W).
assert.deepEqual(ins.records.streaks.wins&&[ins.records.streaks.wins.length,ins.records.streaks.unbeaten.length],[2,3]);
assert.deepEqual([ins.records.biggestWin.goalsFor,ins.records.biggestWin.goalsAgainst],[3,1]);assert.deepEqual([ins.records.biggestLoss.goalsFor,ins.records.biggestLoss.goalsAgainst],[0,2]);
assert.equal(ins.records.mostGoals[0].value,2);assert.deepEqual(ins.records.hatTricks,[]);assert.equal(ins.records.highestRating[0].value,8.4);
// Head-to-head, quits, score patterns, with/without, combos, calendar.
assert.deepEqual(ins.headToHead.map(h=>[h.opponent,h.played,h.wins,h.draws,h.losses]),[['Rivals FC',4,1,1,1],['<script>x</script>',1,1,0,0],['Old Club',1,0,0,0]]);
assert.equal(ins.toughest,'Rivals FC');
assert.deepEqual(ins.quits,{matches:6,us:1,them:0});// in m4 the opponent won because RB Tiquicia quit
assert.deepEqual(ins.patterns,{winBy1:1,winBy2:1,winBy3:0,draws:1,lossBy1:0,lossBy2:1,lossBy3:0,scored:4});
assert.deepEqual(ins.withWithout.map(r=>[r.name,r.withMatches,r.withPct,r.withoutMatches,r.withoutPct]),[['Tiquicia One',4,50,0,null]]);
assert.deepEqual(ins.combos,{pairs:[],trios:[]});// Kev and One only played 2 together
assert.equal(ins.calendar.start,'2026-06-22');assert.equal(ins.calendar.days.reduce((a,x)=>a+x.played,0),6);
assert.equal(ins.timeOfDay.reduce((a,x)=>a+x.played,0),6);

// Bots: EA has no bot stats; goals not credited to a human player are shown as "bot or own goals".
assert.equal(d.history.items.find(m=>m.matchId==='m1').otherGoals,1);// 3 scored, 2 by Tiquicia One
assert.equal(d.history.items.find(m=>m.matchId==='m3').otherGoals,0);
// Filters and Show more.
const lg=readEaClub(owner,{type:'league'}).data.history;assert.deepEqual(lg.items.map(m=>m.matchId),['m1','m2']);assert.equal(lg.totals.played,2);assert.equal(lg.hasMore,false);
const fr=readEaClub(owner,{type:'friendly',limit:2}).data.history;assert.deepEqual(fr.items.map(m=>m.matchId),['m3','m4']);assert.equal(fr.total,4);assert.equal(fr.hasMore,true);
assert.equal(readEaClub(owner,{type:'nonsense',limit:-5}).data.history.items.length,1);

// Per player: each pro character's own numbers only. Goals conceded and clean sheets
// that EA copies onto every player only count for the player who was in goal.
const one=d.history.items[1].players.find(p=>p.name==='Tiquicia One');
assert.equal(one.idleSeconds,6);assert.equal(one.archetype,11);assert.equal(one.cleanSheetDef,null);// a forward never gets a defender clean sheet
assert.equal(one.saves,null);assert.equal(one.goalsConceded,null);assert.equal(one.cleanSheet,null);assert.equal(one.minutes,90);assert.equal(one.passPct,90);
const kev=d.history.items[1].players.find(p=>p.name==='Keeper Kev');
assert.equal(kev.keeper,true);assert.equal(kev.saves,4);assert.equal(kev.goalsConceded,1);assert.equal(kev.savePct,80);assert.equal(kev.cleanSheet,false);assert.equal(kev.saveTypes.reflex,2);
assert.deepEqual(d.keepers.map(k=>({...k})),[{name:'Keeper Kev',hidden:false,photo:null,matches:2,saves:7,goalsConceded:1,savePct:88,cleanSheets:1}]);
const formOne=d.form.find(p=>p.name==='Tiquicia One');
// In m1, m2 (as a midfielder), m3, m4 and m6; m7 was played by a former player instead.
assert.equal(formOne.matches,5);assert.equal(formOne.minutes,450);assert.equal(formOne.goals,10);assert.equal(formOne.gaPer90,3);assert.equal(formOne.averageRating,8.4);
assert.deepEqual(formOne.mostPlayedAll,{position:'FWD',count:4,of:5});assert.deepEqual(formOne.mostPlayedLast10,{position:'FWD',count:4,of:5});
assert.equal(d.form.find(p=>p.name==='Former Fred').matches,1);
assert.equal(d.form.find(p=>p.name==='Former Fred').defenderCleanSheets,1);
assert.deepEqual([d.estimates.find(e=>e.name==='Former Fred').rowsUsed,d.estimates.find(e=>e.name==='Former Fred').rowsTotal],[0,1]);
assert.equal(formOne.idleSeconds,30);assert.equal(formOne.idlePct,0.7);assert.equal(formOne.archetype,11);assert.equal(formOne.defenderCleanSheets,0);
// Estimates: decoded from events; bad pairs ignored; incomplete rows left out.
const est=d.estimates.find(e=>e.name==='Tiquicia One');
assert.equal(est.rowsUsed,5);assert.equal(est.totals.passFwd,15);assert.equal(est.totals.interceptions,10);assert.equal(est.totals.wonMid,5);assert.equal(est.totals.fouled,0);

// Squad with season and career; missing values stay "No data".
const g1=d.squad.find(p=>p.name==='GamerOne');
assert.equal(g1.tacklePct,null);assert.equal(g1.shotPct,60);assert.equal(g1.passes,500);assert.equal(g1.redCards,1);assert.deepEqual(g1.career,{games:200,goals:150,assists:90,averageRating:7.5,manOfTheMatch:40});
assert.equal(d.squad.find(p=>p.name==='Keeper Kev').cleanSheetsGK,2);assert.equal(d.hasCareer,true);

// Roster: new squad members added once; existing gamertags and name clashes respected; edits never overwritten.
assert.deepEqual(roster(),[
  {name:'Captain',position:'ST',gamertag:'GamerTwo',shirt_number:9},// already there: untouched
  {name:'Kev',position:'GK',gamertag:'Keeper Kev',shirt_number:null},
  {name:'NewKid',position:'CM',gamertag:'NewKid',shirt_number:null},// pro name "Captain" was taken, so the gamertag is used
  {name:'One',position:'ST',gamertag:'GamerOne',shirt_number:null}]);
assert.match(v.status.lastMessage,/Added 3 new players to the roster/);
db.prepare("UPDATE tiquicia_players SET shirt_number=10 WHERE gamertag='GamerOne'").run();
db.prepare("DELETE FROM tiquicia_players WHERE gamertag='NewKid'").run();

// Photos: matched by gamertag; members never get a hidden player's photo.
const one_id=db.prepare("SELECT id FROM tiquicia_players WHERE gamertag='GamerOne'").get().id;
db.prepare("INSERT INTO tiquicia_player_photos(player_id,mime,data,width,height,version,updated_at) VALUES(?,?,?,64,64,3,'now')").run(one_id,'image/jpeg',new Uint8Array(100));
assert.deepEqual(readEaClub(owner).data.squad.find(p=>p.name==='GamerOne').photo,{id:one_id,version:3});
// Members: hidden until switched on; then see data, never organizer status or the former-players list.
assert.equal(readEaClub(member).data,null);
setEaClubEnabled(owner,{enabled:true});
const mv=readEaClub(member);assert.equal(mv.data.history.items.length,6);assert.equal(mv.status,null);assert.deepEqual(mv.data.otherNames,[]);
assert.deepEqual(readEaClub(owner).data.otherNames,[{name:'Former Fred',hidden:false},{name:'Tiquicia One',hidden:false}]);

// Hiding names reaches every list members see.
setEaClubPlayerHidden(owner,{name:'keeper kev',hidden:true});setEaClubPlayerHidden(owner,{name:'Former Fred',hidden:true});
const hm=JSON.stringify(readEaClub(member));
assert.ok(!hm.includes('Keeper Kev')&&!hm.includes('Kev"')&&!hm.includes('Former Fred'),'hidden names never reach members');
assert.equal(readEaClub(member).data.keepers[0].name,'Hidden player');assert.equal(readEaClub(member).data.keepers[0].hidden,false);// members don't see the hidden marker
assert.equal(readEaClub(owner).data.keepers[0].hidden,true);
setEaClubPlayerHidden(owner,{name:'GamerOne',hidden:true});
assert.equal(readEaClub(member).data.squad.find(p=>p.name==='Hidden player'&&p.games===28).photo,null);
assert.deepEqual(readEaClub(owner).data.squad.find(p=>p.name==='GamerOne').photo,{id:one_id,version:3});
setEaClubPlayerHidden(owner,{name:'GamerOne',hidden:false});

// Second refresh: no duplicate matches, kept history grows, roster edits and removals respected, hidden names not imported.
later();calls.length=0;
answer['members/stats']=(prev=>()=>({members:[...prev().members,{name:'Hidden Hal',proName:'Hal',favoritePosition:'forward'},{name:'Late Larry',proName:'Larry',favoritePosition:'defender'}]}))(answer['members/stats']);
setEaClubPlayerHidden(owner,{name:'Hidden Hal',hidden:true});
league=[match('m5',1797800000,club(4,0,{wins:'1'}),club(0,4)),...league];
v=await refreshEaClub(owner,opts());
assert.equal(v.data.savedMatches,7);assert.equal(db.prepare('SELECT count(*) n FROM ea_club_matches').get().n,7);
assert.deepEqual(roster().map(r=>[r.gamertag,r.shirt_number]),[['GamerTwo',9],['Keeper Kev',null],['Late Larry',null],['GamerOne',10]]);
assert.match(v.status.lastMessage,/Added 1 new player to the roster/);

// Trophies: shown field by field as EA sends them.
later();trophies=[{seasonId:'3',division:'2',title:'Champions',nested:{x:1}}];await refreshEaClub(owner,opts());
assert.deepEqual(readEaClub(owner).data.trophies,[[['seasonId','3'],['division','2'],['title','Champions']]]);
// No match limit: 250 extra matches are all kept.
later();const many=[];for(let i=0;i<250;i++)many.push(match('x'+i,1790000000+i*100,club(1,0),club(0,1)));
const saveLeague=league;league=many;await refreshEaClub(owner,opts());league=saveLeague;
assert.equal(db.prepare('SELECT count(*) n FROM ea_club_matches').get().n,257);

// Career is optional: if EA refuses it, everything else still saves and the last career copy is kept.
later();career=false;v=await refreshEaClub(owner,opts());career=true;
assert.equal(v.status.lastOutcome,'success');assert.match(v.status.lastMessage,/Not available this time: career stats/);assert.equal(v.data.hasCareer,true);

// Cooldown.
calls.length=0;await assert.rejects(refreshEaClub(owner,opts()),/Try again in 60 seconds/);assert.equal(calls.length,0);

// Failures keep the saved stats and report what happened.
const saved=JSON.stringify(readEaClub(owner).data);
for(const [ep,how,outcome,status] of [['members/stats',403,'http_error',403],['clubs/matches',503,'http_error',503],['clubs/info','hang','timeout',null],['clubs/overallStats','junk','bad_response',200],['clubs/info','wrong','bad_response',200]]){
  later();plan={[ep]:how};
  v=await refreshEaClub(owner,opts());
  assert.equal(v.status.lastOutcome,outcome,ep+' '+how);assert.equal(v.status.lastHttpStatus,status,ep+' '+how);
  assert.match(v.status.lastMessage,/previously saved stats were kept/);
  assert.equal(JSON.stringify(v.data),saved,'saved data unchanged after '+how);
}
plan={};later();
v=await refreshEaClub(owner,{...opts(),fetcher:()=>Promise.reject(new TypeError('fetch failed'))});assert.equal(v.status.lastOutcome,'unreachable');

// Scheduled slots: 4 AM and 4 PM New York time, through daylight saving.
assert.equal(eaAutoSlot(Date.parse('2026-12-20T08:59:00Z')),'2026-12-19T16');// 3:59 AM EST
assert.equal(eaAutoSlot(Date.parse('2026-12-20T09:00:00Z')),'2026-12-20T04');// 4:00 AM EST
assert.equal(eaAutoSlot(Date.parse('2026-12-20T21:00:00Z')),'2026-12-20T16');// 4:00 PM EST
assert.equal(eaAutoSlot(Date.parse('2026-07-01T08:00:00Z')),'2026-07-01T04');// 4:00 AM EDT
assert.equal(eaAutoSlot(Date.parse('2026-07-01T07:59:00Z')),'2026-06-30T16');

// Scheduled run: once per slot, one retry an hour later, then it waits for the next slot.
clock=Date.parse('2026-12-21T09:05:00Z');calls.length=0;
assert.equal(await runScheduledEaRefresh(opts()),'refreshed');assert.equal(calls.length,9);
assert.equal(readEaClub(owner).status.lastAttemptBy,'auto');
later(5*60_000);assert.equal(await runScheduledEaRefresh(opts()),'done');assert.equal(calls.length,9);
clock=Date.parse('2026-12-21T21:01:00Z');plan={'clubs/info':503};
assert.equal(await runScheduledEaRefresh(opts()),'retry_later');
later(30*60_000);assert.equal(await runScheduledEaRefresh(opts()),'waiting');
later(31*60_000);assert.equal(await runScheduledEaRefresh(opts()),'gave_up');
later(10*60_000);assert.equal(await runScheduledEaRefresh(opts()),'done');plan={};
// Off when members can't see the stats, or when the organizer turns automatic updates off.
setEaClubAuto(owner,{enabled:false});clock=Date.parse('2026-12-22T09:05:00Z');assert.equal(await runScheduledEaRefresh(opts()),'off');
setEaClubAuto(owner,{enabled:true});setEaClubEnabled(owner,{enabled:false});assert.equal(await runScheduledEaRefresh(opts()),'off');

assert.equal(others(),before,'no table outside ea_club_*, the roster and roster photos changed');
assert.equal(db.prepare("SELECT status FROM fixtures WHERE id='f'").get().status,'finalized');
clearInterval(keepAlive);
console.log('EA club stats: all cases passed.');
