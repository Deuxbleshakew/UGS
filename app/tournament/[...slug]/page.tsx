import {notFound, redirect} from 'next/navigation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Props = {params: Promise<{slug: string[]}>};

// The Discord tournament and Club Champions are one tournament. Old /tournament/... links
// (for example ones the bot already posted in Discord) open the matching Club Champions page.
// Signing in is handled there, as for every other page.
const TARGETS: Record<string, string> = {
  standings: '/#matchroom/club-champions/table',
  matches: '/#matchroom/club-champions/fixtures',
  bracket: '/#matchroom/club-champions/bracket',
  players: '/#matchroom/club-champions/clubs',
};

export default async function Page({params}: Props) {
  const slug = (await params).slug;
  const target = TARGETS[slug[0]];
  // /tournament/players/<discord id> opens the clubs and managers list.
  if (target && (slug.length === 1 || (slug.length === 2 && slug[0] === 'players' && slug[1]))) redirect(target);
  notFound();
}

