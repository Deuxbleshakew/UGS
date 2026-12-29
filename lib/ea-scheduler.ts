// Starts the RB Tiquicia EA stats auto-update inside the existing web service (no extra
// Render service). Checks every five minutes; the work itself only runs at 4 AM and 4 PM
// New York time, and only while the organizer has both switches on.
import {runScheduledEaRefresh} from './ea-club';

let started=false,running=false;
export function startEaScheduler(){
  if(started||process.env.EA_AUTO_REFRESH==='off')return;
  started=true;
  const tick=()=>{
    if(running)return;running=true;
    runScheduledEaRefresh().catch(error=>console.error('EA automatic update failed',error instanceof Error?error.message:'Unknown error')).finally(()=>{running=false;});
  };
  setTimeout(tick,60_000).unref();
  setInterval(tick,5*60_000).unref();
}
