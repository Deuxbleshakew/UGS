import {getCurrentUser,sameOrigin} from '@/lib/auth';
import {checkEa,EA_CHECK_COOLDOWN_MS} from '@/lib/ea-check';
export const runtime='nodejs';
export const dynamic='force-dynamic';

// Kept in memory on purpose: this check never writes to the database.
let nextAllowedAt=0;
function reply(data:unknown,status=200,headers:Record<string,string>={}){return Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});}

export async function POST(request:Request){
  try{
    const user=await getCurrentUser();
    if(!user)return reply({error:'Sign in to use your tournament workspace.'},401);
    if(!user.isOwner)return reply({error:'Only the organizer can run this check.'},403);
    if(!sameOrigin(request))return reply({error:'Cross-origin requests are not allowed.'},403);
    const now=Date.now(),wait=Math.ceil((nextAllowedAt-now)/1000);
    if(wait>0)return reply({error:`Please wait ${wait} seconds before checking again.`},429,{'Retry-After':String(wait)});
    nextAllowedAt=now+EA_CHECK_COOLDOWN_MS;
    return reply(await checkEa());
  }catch(error){
    console.error('EA connectivity check failed',error instanceof Error?error.message:'Unknown error');
    return reply({error:'The check could not run. Please retry.'},500);
  }
}
