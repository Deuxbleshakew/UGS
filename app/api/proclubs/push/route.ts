import {NextResponse} from 'next/server';
import {pushProclubs} from '@/lib/proclubs-server';

export const dynamic='force-dynamic';

/** Called by the Club Report tool on the organizer's PC. Header: Authorization: Bearer <PROCLUBS_PUSH_KEY>. */
export async function POST(request:Request){
  try{
    const key=/^Bearer (.+)$/.exec(request.headers.get('authorization')??'')?.[1]??null;
    const body=await request.json().catch(()=>null);
    return NextResponse.json(pushProclubs(key,body));
  }catch(error){
    const status=typeof (error as {status?:number}).status==='number'?(error as {status:number}).status:400;
    return NextResponse.json({error:status===401?'Not allowed.':(error as Error).message},{status});
  }
}
