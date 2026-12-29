import assert from 'node:assert/strict';
import http from 'node:http';
import {checkEa,EA_CHECK_URL} from '../lib/ea-check.ts';

// Never contacts EA: requests are redirected to a local server that plays each case.
let mode='ok',seen=null;
const server=http.createServer((request,response)=>{
  seen=request;
  if(mode==='hang')return;
  if(mode==='stall'){response.writeHead(200);response.write('{');return;}
  if(mode==='redirect'){response.writeHead(302,{Location:'http://127.0.0.1:1/'});return response.end();}
  if(typeof mode==='number'){response.writeHead(mode);return response.end('no');}
  response.writeHead(200);
  response.end(mode==='html'?'<html>':mode==='empty'?'{}':mode==='null'?'null':mode==='huge'?'x'.repeat(300*1024):JSON.stringify({483712:{name:'RB Tiquicia',clubId:483712}}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const local=`http://127.0.0.1:${server.address().port}/`;
const run=(next,timeout=1000)=>{mode=next;return checkEa((url,init)=>{assert.equal(url,EA_CHECK_URL);return fetch(local,init);},timeout);};
try{
  const ok=await run('ok');
  assert.equal(ok.outcome,'success');assert.equal(ok.httpStatus,200);assert.equal(ok.clubName,'RB Tiquicia');
  assert.equal(seen.method,'GET');assert.equal(seen.headers.cookie,undefined);
  assert.match(seen.headers['user-agent'],/^UGS-Matchroom/);
  for(const code of [403,404,429,500,503]){const r=await run(code);assert.equal(r.outcome,'http_error');assert.equal(r.httpStatus,code);}
  const redirect=await run('redirect');assert.equal(redirect.outcome,'http_error');assert.equal(redirect.httpStatus,302);
  const hang=await run('hang',200);assert.equal(hang.outcome,'timeout');assert.equal(hang.httpStatus,null);
  const stall=await run('stall',200);assert.equal(stall.outcome,'timeout');assert.equal(stall.httpStatus,200);
  for(const bad of ['html','empty','null','huge'])assert.equal((await run(bad)).outcome,'bad_response',bad);
  const down=await checkEa(()=>fetch('http://127.0.0.1:1/'),1000);assert.equal(down.outcome,'unreachable');assert.equal(down.httpStatus,null);
  console.log('EA connectivity check: all cases passed.');
}finally{server.closeAllConnections();server.close();}
