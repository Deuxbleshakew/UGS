import assert from 'node:assert/strict';
import {eloRankings,inactivityPenalty} from '../lib/competition.ts';
assert.equal(inactivityPenalty(14),0);assert.equal(inactivityPenalty(14.5),10);assert.equal(inactivityPenalty(21),20);assert.equal(inactivityPenalty(400),100);
const P=[{id:'a',name:'A',created_at:''},{id:'b',name:'B',created_at:''}];
const m=(id,at,score)=>({id,home:'a',away:'b',score,at,order:1});
const W=[1,2,3,4,5,6].map(i=>m(String(i),`2026-12-0${i}T00:00:00.000Z`,1));
const fresh=eloRankings(P,W,[],'2026-12-20T00:00:00.000Z');
const a0=fresh.find(r=>r.id==='a').rating;assert.ok(a0>1000);
const idle=eloRankings(P,W,[],'2027-01-03T00:00:00.000Z');
assert.equal(Math.round((a0-idle.find(r=>r.id==='a').rating)*1e6)/1e6,30,'28 days idle: 3 steps');
const loser=eloRankings(P,W,[],'2027-12-01T00:00:00.000Z').find(r=>r.id==='b').rating;
assert.ok(loser<1000,'rating below start never decays further');
assert.equal(eloRankings(P,W,[],'2027-12-01T00:00:00.000Z').find(r=>r.id==='a').rating,Math.max(1000,a0-100));
// a bonus counts as activity
const adj=[{id:'x',player:'a',delta:5,at:'2026-12-25T00:00:00.000Z'}];
const act=eloRankings(P,W,adj,'2027-01-03T00:00:00.000Z').find(r=>r.id==='a').rating;
assert.equal(Math.round((act-a0)*1e6)/1e6,-5,'19-day gap costs 10, bonus +5, then fresh');
console.log('inactivity ok');
