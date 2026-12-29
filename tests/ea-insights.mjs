// Run bundled, like the other tests that import '@/' paths:
//   npx esbuild tests/ea-insights.mjs --bundle --platform=node --format=esm --alias:@=. --outfile=<temp>/ea-insights-test.mjs && node <temp>/ea-insights-test.mjs
import assert from 'node:assert/strict';
import {buildInsights,weekStart,nyParts,periodLabel} from '../lib/ea-insights.ts';

// Weeks run Monday to Sunday in New York time, also across daylight saving changes.
assert.equal(weekStart('2026-12-20'),'2026-12-14');assert.equal(weekStart('2026-12-21'),'2026-12-21');assert.equal(weekStart('2026-11-01'),'2026-10-26');
assert.equal(nyParts('2026-12-21T04:30:00Z').date,'2026-12-20');assert.equal(nyParts('2026-12-21T04:30:00Z').hour,23);
assert.equal(nyParts('2026-07-01T03:30:00Z').date,'2026-06-30');// EDT is UTC-4
assert.equal(periodLabel('week','2026-12-28'),'Dec 28 – Jan 3, 2027');assert.equal(periodLabel('month','2026-02'),'February 2026');

const named=n=>({name:n.toLowerCase().startsWith('hidden')?'Hidden player':n,hidden:false,photo:null});
let id=0;const ms=[],ps=[];
function game(at,gf,ga,players){
  const match_id='g'+(++id),result=gf>ga?'win':gf<ga?'loss':'draw';
  ms.push({match_id,match_type:'leagueMatch',played_at:at,result,goals_for:gf,goals_against:ga,opponent:'Opp '+(id%2),quit_by:null});
  for(const [name,goals,rating,extra] of players)ps.push({match_id,name,played_at:at,pos:'forward',rating,goals,assists:0,seconds:5400,saves:null,goals_conceded:null,clean_sheet_def:null,motm:0,...extra});
}
// Three matches in one week: Ana and Ben tie on goals and share the Golden Boot.
game('2026-12-14T23:00:00Z',3,0,[['Ana',3,9.0],['Ben',0,7.0],['Cal',0,6.0,{pos:'goalkeeper',saves:5,goals_conceded:0}]]);
game('2026-12-15T23:00:00Z',2,1,[['Ana',0,8.0],['Ben',2,8.0],['Cal',0,6.0,{pos:'goalkeeper',saves:2,goals_conceded:1}]]);
game('2026-12-16T23:00:00Z',1,2,[['Ana',0,6.0],['Ben',1,8.0],['Cal',0,6.0,{pos:'goalkeeper',saves:1,goals_conceded:2}]]);
const i=buildInsights(ms,ps,named,Date.parse('2026-12-17T15:00:00Z'));
const wk=i.awards.find(a=>a.kind==='week').periods[0],a=id=>wk.awards.find(x=>x.id===id);
assert.deepEqual(a('goals').winners.map(w=>w.name),['Ana','Ben']);assert.equal(a('goals').value,'3 goals');
assert.deepEqual(a('player').winners.map(w=>w.name),['Ana','Ben']);// both average 7.7
assert.equal(a('glove').value,'73% saves · 3 matches in goal');
assert.deepEqual(a('motm').winners,[]);assert.equal(a('motm').value,null);// nobody won one
assert.deepEqual(i.records.hatTricks,[{name:'Ana',hidden:false,photo:null,count:1}]);
// Combos need 3 matches together; the trio has a 2W 1L record.
assert.deepEqual(i.combos.trios.map(c=>[c.players.map(p=>p.name),c.played,c.winPct]),[[['Ana','Ben','Cal'],3,67]]);
assert.equal(i.combos.pairs.length,3);
// The month award list exists even with no matches yet in a new period.
const next=buildInsights(ms,ps,named,Date.parse('2027-01-02T15:00:00Z'));
const m=next.awards.find(x=>x.kind==='month');assert.equal(m.periods[0].key,'2027-01');assert.equal(m.periods[0].inProgress,true);assert.deepEqual(m.periods[0].awards,[]);
assert.equal(m.periods[1].key,'2026-12');assert.equal(m.periods[1].inProgress,false);
// Hidden names come through the namer, so members never see them.
const h=buildInsights(ms,ps.map(p=>p.name==='Ana'?{...p,name:'Hidden Ana'}:p),named,Date.parse('2026-12-17T15:00:00Z'));
assert.ok(!JSON.stringify(h).includes('Ana"')&&!JSON.stringify(h).includes('Hidden Ana'));
console.log('EA insights: all cases passed.');
