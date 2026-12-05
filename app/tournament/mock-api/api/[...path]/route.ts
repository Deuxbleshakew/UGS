import {NextResponse} from 'next/server';
import {bracket, matches, players, profile, standings, tournaments} from '@/lib/tournament-mock';

export const dynamic = 'force-dynamic';
type Context = {params: Promise<{path: string[]}>};

export async function GET(request: Request, {params}: Context) {
  if (process.env.NODE_ENV !== 'development') return new Response(null, {status: 404});
  const path = (await params).path;
  const url = new URL(request.url);
  if (path.length === 1) {
    if (path[0] === 'health') return NextResponse.json({ok: true});
    if (path[0] === 'tournaments') return NextResponse.json(tournaments);
    if (path[0] === 'standings') return NextResponse.json(standings);
    if (path[0] === 'bracket') return NextResponse.json(bracket);
    if (path[0] === 'players') return NextResponse.json(players);
    if (path[0] === 'matches') {
      const status = url.searchParams.get('status');
      const round = url.searchParams.get('round');
      const player = url.searchParams.get('player');
      return NextResponse.json(matches.filter(match =>
        (!status || match.status === status) && (!round || String(match.round) === round) &&
        (!player || match.home?.discord_id === player || match.away?.discord_id === player)));
    }
  }
  if (path.length === 2 && path[0] === 'players') {
    const result = profile(path[1]);
    return result ? NextResponse.json(result) : NextResponse.json({error: 'Player not found'}, {status: 404});
  }
  return new Response(null, {status: 404});
}
