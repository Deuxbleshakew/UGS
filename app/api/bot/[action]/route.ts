import { handleBot } from "@/lib/server";
// Server-to-server connection for the UGS Discord bot. Authenticated with BOT_API_TOKEN, not a browser session.
// One path part per call (status, standings, fixtures, bracket, results, me, report, respond).
export const dynamic="force-dynamic";
export const runtime="nodejs";
type Context={params:Promise<{action:string}>};
export async function GET(request:Request,context:Context){return handleBot(request,[(await context.params).action]);}
export async function POST(request:Request,context:Context){return handleBot(request,[(await context.params).action]);}
