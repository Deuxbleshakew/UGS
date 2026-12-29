// Photos for RB Tiquicia roster players. Only the organizer can add, change or remove them;
// every signed-in member can view them. The server re-checks the real file type and size.
import type {DatabaseSync} from 'node:sqlite';
import {database} from '@/scripts/local-store.mjs';
import {AccountAccessError} from './account-access';
import {imageInfo,AVATAR_STORED_LIMIT,AVATAR_MIN_SIDE,AVATAR_MAX_SIDE} from './avatar-server';

const db=()=>database() as DatabaseSync;
function fail(m:string,s=400):never{throw new AccountAccessError(m,s);}

/** Photo version per roster player who has one. */
export function tiquiciaPhotoVersions():Record<string,number>{
  return Object.fromEntries((db().prepare('SELECT player_id AS id,version FROM tiquicia_player_photos').all() as {id:string;version:number}[]).map(r=>[r.id,r.version]));
}
export function getTiquiciaPhoto(playerId:string){
  const r=db().prepare('SELECT mime,data,version FROM tiquicia_player_photos WHERE player_id=?').get(playerId) as {mime:string;data:Uint8Array;version:number}|undefined;
  return r?{mime:r.mime,data:r.data,version:r.version,size:r.data.byteLength}:null;
}
export function setTiquiciaPhoto(actor:{isOwner:boolean},playerId:string,bytes:Uint8Array|null){
  if(!actor.isOwner)fail('Only the organizer can change player photos.',403);
  if(!db().prepare('SELECT id FROM tiquicia_players WHERE id=?').get(playerId))fail('Player not found.',404);
  if(bytes===null){db().prepare('DELETE FROM tiquicia_player_photos WHERE player_id=?').run(playerId);return {version:null};}
  if(bytes.byteLength<64||bytes.byteLength>AVATAR_STORED_LIMIT)fail('Choose a smaller picture (under 512 KB after resizing).');
  const info=imageInfo(bytes);
  if(!info)fail('Use a JPEG, PNG or WebP picture.');
  if(info.width<AVATAR_MIN_SIDE||info.height<AVATAR_MIN_SIDE||info.width>AVATAR_MAX_SIDE||info.height>AVATAR_MAX_SIDE)fail('The picture size is not supported.');
  db().prepare('INSERT INTO tiquicia_player_photos(player_id,mime,data,width,height,version,updated_at) VALUES(?,?,?,?,?,1,?) ON CONFLICT(player_id) DO UPDATE SET mime=excluded.mime,data=excluded.data,width=excluded.width,height=excluded.height,version=tiquicia_player_photos.version+1,updated_at=excluded.updated_at')
    .run(playerId,info.mime,bytes,info.width,info.height,new Date().toISOString());
  return {version:(db().prepare('SELECT version FROM tiquicia_player_photos WHERE player_id=?').get(playerId) as {version:number}).version};
}
