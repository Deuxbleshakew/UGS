'use client';
import {useState} from 'react';
import {api} from './ui';
import type {EaCheckResult} from '@/lib/ea-check';

const headings:Record<EaCheckResult['outcome'],string>={
  success:'Success',http_error:'Refused or failed',timeout:'Timed out',unreachable:'Could not connect',bad_response:'Unexpected answer',
};

/** Owner only. Asks the server to contact EA once; nothing is saved. */
export default function EaCheckPanel(){
  const [busy,setBusy]=useState(false),[result,setResult]=useState<EaCheckResult|null>(null),[error,setError]=useState('');
  async function run(){
    setBusy(true);setError('');setResult(null);
    try{setResult(await api<EaCheckResult>('admin/ea-check',{}));}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <section className="panel ugs-admin-actions" style={{marginTop:20}} aria-labelledby="ea-check-heading">
    <h2 id="ea-check-heading">EA connection check</h2>
    <p>Tests whether this server can read RB Tiquicia’s Pro Clubs data from EA. It saves nothing and does not affect results, standings or Elo.</p>
    <div className="ugs-actions"><button type="button" className="btn secondary" disabled={busy} onClick={()=>void run()}>{busy?'Checking EA…':'Check EA connection'}</button></div>
    <div aria-live="polite">
      {result&&<p className={'notice'+(result.outcome==='success'?'':' warning')}><span><b>{headings[result.outcome]}.</b> {result.message}{result.clubName&&` Club: ${result.clubName}.`} HTTP status: {result.httpStatus??'none'}. Time: {(result.durationMs/1000).toFixed(1)} s.</span></p>}
      {error&&<p className="notice error" role="alert">{error}</p>}
    </div>
  </section>;
}
