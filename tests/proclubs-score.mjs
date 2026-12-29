import assert from 'node:assert/strict';
import {matchPoints,proclubsAdjustments} from '../lib/proclubs-score.ts';
const row=(o={})=>({matchId:'1',gamertag:'Deuxbleshake',playedAt:'2026-12-19T07:04:28.000Z',result:'W',rating:9.7,goals:3,assists:1,mom:1,secondsPlayed:5618,...o});
// win 3 + perf min(4,6.4)=4 + contribution min(2,2)=2 + mom 1 = 10, halved
assert.equal(matchPoints(row()),5);
// draw, 6.5 rating, nothing else = 0
assert.equal(matchPoints(row({result:'D',rating:6.5,goals:0,assists:0,mom:0})),0);
// loss, rating 4.0 -> -3 + -4 = -7 halved
assert.equal(matchPoints(row({result:'L',rating:4,goals:0,assists:0,mom:0})),-3.5);
const links=new Map([['deuxbleshake','p1']]);
assert.deepEqual(proclubsAdjustments([row()],links,null),[]);
assert.equal(proclubsAdjustments([row()],links,'2026-12-19T00:00:00.000Z').length,1);
assert.equal(proclubsAdjustments([row()],links,'2026-12-20T00:00:00.000Z').length,0,'before start date');
assert.equal(proclubsAdjustments([row({secondsPlayed:2699})],links,'2026-01-01T00:00:00.000Z').length,0,'short game');
assert.equal(proclubsAdjustments([row(),row({gamertag:'DEUXBLESHAKE'})],links,'2026-01-01T00:00:00.000Z').length,1,'duplicate');
assert.equal(proclubsAdjustments([row({gamertag:'Stranger'})],links,'2026-01-01T00:00:00.000Z').length,0,'unlinked');
const many=Array.from({length:40},(_,i)=>row({matchId:String(i)}));
const sum=proclubsAdjustments(many,links,'2026-01-01T00:00:00.000Z').reduce((s,a)=>s+a.delta,0);
assert.equal(Math.round(sum*1e4)/1e4,100,'cap');
assert.deepEqual(proclubsAdjustments(many,links,'2026-01-01T00:00:00.000Z'),proclubsAdjustments([...many].reverse(),links,'2026-01-01T00:00:00.000Z'),'idempotent / order independent');
console.log('proclubs-score ok');
