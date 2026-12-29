// Run bundled: npx esbuild tests/tiquicia-photos.mjs --bundle --platform=node --format=esm --alias:@=. --outfile=<temp>/t.mjs && node <temp>/t.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {setTiquiciaPhoto,getTiquiciaPhoto,tiquiciaPhotoVersions} from '../lib/tiquicia-photos.ts';

const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const file of fs.readdirSync('drizzle').filter(n=>/^\d+_.*\.sql$/.test(n)).sort())db.exec(fs.readFileSync(`drizzle/${file}`,'utf8'));
globalThis[Symbol.for('matchroom.sqlite')]=db;
db.exec("INSERT INTO accounts(id,email,name,password_hash,owner,created_at) VALUES('owner','','Owner','x',1,'now')");
db.exec("INSERT INTO tiquicia_players(id,name,position,gamertag,shirt_number,created_by,created_at) VALUES('p1','One','ST','GamerOne',9,'owner','now')");
const owner={isOwner:true},member={isOwner:false};
// A minimal valid 64x64 PNG header, padded; the server checks the real signature and size.
const png=new Uint8Array(200);png.set([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,13,0x49,0x48,0x44,0x52,0,0,0,64,0,0,0,64]);

assert.throws(()=>setTiquiciaPhoto(member,'p1',png),/Only the organizer/);
assert.throws(()=>setTiquiciaPhoto(owner,'nobody',png),/Player not found/);
assert.throws(()=>setTiquiciaPhoto(owner,'p1',new Uint8Array(200).fill(1)),/JPEG, PNG or WebP/);
assert.throws(()=>setTiquiciaPhoto(owner,'p1',new Uint8Array(10)),/smaller picture/);
assert.deepEqual(setTiquiciaPhoto(owner,'p1',png),{version:1});
assert.deepEqual(setTiquiciaPhoto(owner,'p1',png),{version:2});
assert.equal(getTiquiciaPhoto('p1').mime,'image/png');assert.deepEqual(tiquiciaPhotoVersions(),{p1:2});
assert.throws(()=>setTiquiciaPhoto(member,'p1',null),/Only the organizer/);
assert.deepEqual(setTiquiciaPhoto(owner,'p1',null),{version:null});assert.equal(getTiquiciaPhoto('p1'),null);
// Removing a roster player removes their photo too.
setTiquiciaPhoto(owner,'p1',png);db.exec("DELETE FROM tiquicia_players WHERE id='p1'");assert.equal(getTiquiciaPhoto('p1'),null);
console.log('Tiquicia photos: all cases passed.');
