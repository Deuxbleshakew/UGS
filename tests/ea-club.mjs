// Run bundled, like the other tests that import '@/' paths:
//   npx esbuild tests/ea-club.mjs --bundle --platform=node --format=esm --alias:@=. --outfile=<temp>/ea-club-test.mjs && node <temp>/ea-club-test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readEaClub,refreshEaClub,setEaClubEnabled,setEaClubPlayerHidden,EA_CLUB_ID} from '../lib/ea-club.ts';

// Never contacts EA: a fake fetcher plays EA's answers. In-memory database with every migration.
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const file of fs.readdirSync('drizzle').filter(n=>/^\d+_.*\.sql$/.test(n)).sort())db.exec(fs.readFileSync(`drizzle/${file}`,'utf8'));
globalThis[Symbol.for('matchroom.sqlite')]=db;
db.exec("INSERT INTO accounts(id,email,name,password_hash,owner,created_at) VALUES('owner','','Owner','x',1,'now'),('m','','Member','x',0,'now')");
db.exec("INSERT INTO tournaments(id,name,owner_id,config,created_at) VALUES('t','Cup','owner','{}','now')");
db.exec("INSERT INTO fixtures(id,tournament_id,home,away,stage,matchday,status) VALUES('f','t','a','b','league',1,'finalized')");
const owner={userId:'owner',isOwner:true},member={userId:'m',isOwner:false};
// Fingerprint every table that is not ours, to prove refreshes change nothing else.
const others=()=>{const h=createHash('sha256');for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'ea_club_%' ORDER BY name").all())h.update(name+JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all()));return h.digest('hex');};
const before=others();

const club=(goals,against,extra={})=>({goals:String(goals),goalsAgainst:String(against),wins:'0',losses:'0',ties:'0',winnerByDnf:'0',...extra});
const match=(id,t,us,them,oppName='Rivals FC')=>({matchId:id,timestamp:t,clubs:{[EA_CLUB_ID]:{...us,details:{name:'RB Tiquicia'}},'999':{...them,details:{name:oppName}}},
  players:{[EA_CLUB_ID]:{'1':{playername:'Tiquicia One',pos:'forward',rating:'8.4',goals:'2',assists:'1',shots:'4',passesmade:'9',passattempts:'10',tacklesmade:'1',tackleattempts:'4',mom:'1',secondsPlayed:'5400'}},
    '999':{'2':{playername:'Opponent Secret',rating:'6.0'}}}});
let league=[match('m1',1797600000,club(3,1,{wins:'1'}),club(1,3)),match('m2',1797500000,club(2,2,{ties:'1'}),club(2,2))];
let friendly=[match('m3',1797700000,club(1,0),club(0,1),'<script>x</script>'),match('m6',1797300000,{wins:'0',losses:'0',ties:'0'},{}),match('m7',1797200000,{ties:'1'},{ties:'1'}),match('m4',1797400000,club(0,2,{winnerByDnf:'0'}),club(2,0,{winnerByDnf:'1'}))];
let plan={};const calls=[];
const answer={
  'clubs/info':()=>({[EA_CLUB_ID]:{name:'RB Tiquicia',clubId:Number(EA_CLUB_ID),customKit:{stadName:'Estadio de nive'}}}),
  'clubs/overallStats':()=>[{clubId:EA_CLUB_ID,gamesPlayed:'279',wins:'135',ties:'36',losses:'108',goals:'938',goalsAgainst:'871',skillRating:'1950',wstreak:'0',unbeatenstreak:'4',bestDivision:'2'}],
  'members/stats':()=>({members:[{name:'GamerOne',proName:'One',favoritePosition:'forward',proOverall:'84',gamesPlayed:'28',goals:'18',assists:'12',ratingAve:'7.9',manOfTheMatch:'7',passSuccessRate:'89',tackleSuccessRate:'',winRate:'57'}]}),
  'clubs/matches':u=>u.searchParams.get('matchType')==='leagueMatch'?league:friendly,
};
const fetcher=async(url,init)=>{
  const u=new URL(url);const ep=u.pathname.replace('/api/fc/','');calls.push(ep);
  assert.equal(u.origin,'https://proclubs.ea.com');assert.equal(u.searchParams.get('platform'),'common-gen5');
  assert.equal(init.method,'GET');assert.match(init.headers['User-Agent'],/^UGS-Matchroom/);assert.equal(init.headers.Cookie,undefined);
  const p=plan[ep];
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
const later=()=>{clock+=61_000;};

// Off by default: members see nothing, and only the organizer can refresh or switch it on.
assert.deepEqual(readEaClub(member),{enabled:false,canManage:false,status:null,data:null});
assert.equal(readEaClub(owner).data,null);
await assert.rejects(refreshEaClub(member,opts()),/Only the organizer/);
assert.throws(()=>setEaClubEnabled(member,{enabled:true}),/Only the organizer/);
assert.equal(calls.length,0);

// Successful refresh: five requests, one at a time, a second apart.
let v=await refreshEaClub(owner,opts());
assert.deepEqual(calls,['clubs/info','clubs/overallStats','members/stats','clubs/matches','clubs/matches']);
assert.deepEqual(gaps,[1000,1000,1000,1000]);
assert.equal(v.status.lastOutcome,'success');assert.equal(v.enabled,false);
const d=v.data;
assert.equal(d.club.name,'RB Tiquicia');assert.equal(d.club.wins,135);assert.equal(d.club.skillRating,1950);assert.equal(d.club.stadium,'Estadio de nive');
assert.deepEqual(d.recent.map(m=>[m.matchId,m.type,m.result,m.goalsFor,m.goalsAgainst,m.dnf]),[
  ['m3','Friendly','win',1,0,false],['m1','League','win',3,1,false],['m2','League','draw',2,2,false],['m4','Friendly','loss',0,2,true],['m6','Friendly','unknown',null,null,false],['m7','Friendly','unknown',null,null,false]]);
assert.equal(d.recent[0].opponent,'<script>x</script>');// rendered as text by React, never as HTML
assert.equal(d.squad[0].tacklePct,null);// missing value -> "No data", not 0
assert.equal(d.squad[0].goals,18);
const p=d.recent[1].players[0];assert.equal(p.name,'Tiquicia One');assert.equal(p.passPct,90);assert.equal(p.tacklePct,25);assert.equal(p.minutes,90);
assert.ok(!JSON.stringify(v).includes('Opponent Secret'),'opponent players are never returned');
// Still hidden from members until switched on.
assert.equal(readEaClub(member).data,null);
assert.equal(setEaClubEnabled(owner,{enabled:true}).enabled,true);
const mv=readEaClub(member);assert.equal(mv.data.recent.length,6);
// Former players named only in match history get a hide control too, and only the organizer sees that list.
assert.deepEqual(readEaClub(owner).data.otherNames,[{name:'Tiquicia One',hidden:false}]);
assert.deepEqual(mv.data.otherNames,[]);
// Hiding a name: members see "Hidden player" everywhere; the organizer still sees it, marked hidden.
assert.throws(()=>setEaClubPlayerHidden(member,{name:'GamerOne',hidden:true}),/Only the organizer/);
setEaClubPlayerHidden(owner,{name:'gamerone',hidden:true});setEaClubPlayerHidden(owner,{name:'Tiquicia One',hidden:true});
assert.deepEqual(readEaClub(owner).data.otherNames,[{name:'Tiquicia One',hidden:true}]);
const hm=readEaClub(member),ho=readEaClub(owner);
assert.equal(hm.data.squad[0].name,'Hidden player');assert.equal(hm.data.squad[0].proName,'');assert.equal(hm.data.recent[1].players[0].name,'Hidden player');
assert.ok(!JSON.stringify(hm).includes('GamerOne')&&!JSON.stringify(hm).includes('Tiquicia One'),'hidden names never reach members');
assert.equal(ho.data.squad[0].name,'GamerOne');assert.equal(ho.data.squad[0].hidden,true);
setEaClubPlayerHidden(owner,{name:'GamerOne',hidden:false});setEaClubPlayerHidden(owner,{name:'Tiquicia One',hidden:false});
assert.equal(readEaClub(member).data.squad[0].name,'GamerOne');assert.equal(mv.status,null);assert.equal(mv.canManage,false);

// Cooldown: a second refresh within a minute is refused without contacting EA.
calls.length=0;
await assert.rejects(refreshEaClub(owner,opts()),/Try again in 60 seconds/);assert.equal(calls.length,0);

// Re-fetching the same matches does not duplicate them; new ones are added to the history.
later();league=[match('m5',1797800000,club(4,0,{wins:'1'}),club(0,4)),...league];
v=await refreshEaClub(owner,opts());
assert.equal(v.data.savedMatches,7);assert.equal(db.prepare('SELECT count(*) n FROM ea_club_matches').get().n,7);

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
v=await refreshEaClub(owner,{...opts(),fetcher:()=>Promise.reject(new TypeError('fetch failed'))});
assert.equal(v.status.lastOutcome,'unreachable');

// A match that is not RB Tiquicia's is rejected and nothing is saved.
later();friendly=[{matchId:'x',timestamp:1,clubs:{'5':{}}}];
v=await refreshEaClub(owner,opts());assert.equal(v.status.lastOutcome,'bad_response');assert.equal(JSON.stringify(v.data),saved);

assert.equal(others(),before,'no table outside ea_club_* changed');
assert.equal(db.prepare("SELECT status FROM fixtures WHERE id='f'").get().status,'finalized');
clearInterval(keepAlive);
console.log('EA club stats: all cases passed.');
