import {notFound, redirect} from 'next/navigation';
import {getCurrentUser} from '@/lib/auth';
import BotTournamentPage from '../bot-tournament-page';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Props = {params: Promise<{slug: string[]}>};

export default async function Page({params}: Props) {
  if (!await getCurrentUser()) redirect('/login');
  const slug = (await params).slug;
  if (slug.length === 1 && ['standings', 'matches', 'bracket', 'players'].includes(slug[0])) {
    return <BotTournamentPage section={slug[0] as 'standings' | 'matches' | 'bracket' | 'players'} apiBase={process.env.TOURNAMENT_API_URL ?? ''} />;
  }
  if (slug.length === 2 && slug[0] === 'players' && slug[1]) {
    return <BotTournamentPage section="profile" discordId={slug[1]} apiBase={process.env.TOURNAMENT_API_URL ?? ''} />;
  }
  notFound();
}
