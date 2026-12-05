'use client';

import {useEffect, useState} from 'react';
import {ArrowLeft, BarChart3, CalendarDays, GitBranch, Menu, Users} from 'lucide-react';
import UgsBrand from '../ugs-brand';
import ThemeToggle from '../theme-toggle';
import type {BotBracket, BotMatch, BotPlayer, BotProfile, BotStandings} from '@/lib/tournament-bot-types';
import './tournament.css';

type Section = 'standings' | 'matches' | 'bracket' | 'players' | 'profile';
type Props = {section: Section; discordId?: string; apiBase: string};
const links = [
  {id: 'standings', label: 'Standings', icon: BarChart3},
  {id: 'matches', label: 'Matches', icon: CalendarDays},
  {id: 'bracket', label: 'Bracket', icon: GitBranch},
  {id: 'players', label: 'Players', icon: Users},
] as const;
const names: Record<Section, string> = {standings: 'Standings', matches: 'Matches', bracket: 'Knockout bracket', players: 'Players', profile: 'Player profile'};

function useBotData<T>(base: string, endpoint: string, refresh: boolean) {
  const [data, setData] = useState<T | null>(null);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        if (!base.trim()) throw new Error('Tournament API is not configured');
        const origin = new URL(base);
        if (!['http:', 'https:'].includes(origin.protocol)) throw new Error('Invalid tournament API URL');
        const url = new URL(`api/${endpoint}`, `${base.replace(/\/+$/, '')}/`);
        const response = await fetch(url, {signal: controller.signal, cache: 'no-store'});
        if (!response.ok) throw new Error(`Tournament API returned ${response.status}`);
        const result: T = await response.json();
        if (active) {setData(result); setOffline(false);}
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === 'AbortError')) setOffline(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const timer = refresh ? window.setInterval(() => void load(), 60_000) : undefined;
    return () => {active = false; controller?.abort(); if (timer) window.clearInterval(timer);};
  }, [base, endpoint, refresh]);
  return {data, offline, loading};
}

function DataState({loading, offline, children}: {loading: boolean; offline: boolean; children: React.ReactNode}) {
  return <>
    {offline && <div className="notice bot-offline" role="status">Tournament data is offline right now. Please try again later.</div>}
    {loading ? <div className="panel bot-empty" role="status">Loading tournament data…</div> : children}
  </>;
}

function PlayerLink({id, name}: {id?: string | null; name?: string | null}) {
  return id ? <a className="bot-player-link" href={`/tournament/players/${encodeURIComponent(id)}`}>{name || 'Unknown player'}</a> : <span>TBD</span>;
}

function MatchCard({match}: {match: BotMatch}) {
  const confirmed = match.status === 'confirmed' && match.home_score !== null && match.away_score !== null;
  const winner = [match.home, match.away].find(player => player?.discord_id === match.pens_winner_discord_id);
  return <article className="bot-match-card">
    <div className="bot-match-side"><PlayerLink id={match.home?.discord_id} name={match.home?.player}/><small>{match.home?.team ?? 'Team TBD'}</small></div>
    <div className="bot-match-result"><strong>{confirmed ? `${match.home_score}–${match.away_score}` : 'vs'}</strong><span className={`bot-badge bot-status-${match.status}`}>{match.status}</span></div>
    <div className="bot-match-side bot-away"><PlayerLink id={match.away?.discord_id} name={match.away?.player}/><small>{match.away?.team ?? 'Team TBD'}</small></div>
    {confirmed && winner && <p className="bot-pens">{winner.player} wins on pens</p>}
  </article>;
}

function Standings({base}: {base: string}) {
  const {data, offline, loading} = useBotData<BotStandings>(base, 'standings', true);
  return <DataState loading={loading} offline={offline}>{data?.groups?.length ? <>
    <p className="bot-subtitle">{data.tournament?.name} · Updated every 60 seconds</p>
    {data.groups.map((group, index) => <section className="panel bot-panel" key={`${group.label ?? 'league'}-${index}`}>
      <h2>{group.label ? `Group ${group.label}` : 'League standings'}</h2>
      <div className="bot-table-scroll"><table className="bot-table"><thead><tr>{['Rank','Player','Team','P','W','D','L','GF','GA','GD','Pts'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead><tbody>
        {group.rows.map(row => <tr key={row.discord_id}><td>{row.rank}</td><td><PlayerLink id={row.discord_id} name={row.player}/></td><td>{row.team}</td><td>{row.p}</td><td>{row.w}</td><td>{row.d}</td><td>{row.l}</td><td>{row.gf}</td><td>{row.ga}</td><td>{row.gd}</td><td><strong>{row.pts}</strong></td></tr>)}
      </tbody></table></div>
    </section>)}
  </> : !offline && <div className="panel bot-empty">No standings are available yet.</div>}</DataState>;
}

function Matches({base}: {base: string}) {
  const {data, offline, loading} = useBotData<BotMatch[]>(base, 'matches', true);
  const [filter, setFilter] = useState<'all' | 'played' | 'upcoming'>('all');
  const filtered = (Array.isArray(data) ? data : []).filter(match => filter === 'all' || (filter === 'played' ? match.status === 'confirmed' : ['scheduled', 'pending', 'disputed'].includes(match.status)));
  const groups = new Map<string, BotMatch[]>();
  for (const match of filtered) {
    const label = `${match.stage === 'group' ? `Group ${match.group ?? '—'} · ` : ''}${typeof match.round === 'string' ? match.round : `Round ${match.round ?? '—'}`}`;
    groups.set(label, [...(groups.get(label) ?? []), match]);
  }
  return <DataState loading={loading} offline={offline}>
    <div className="bot-filters" role="group" aria-label="Filter matches">{(['all','played','upcoming'] as const).map(option => <button className={filter === option ? 'active' : ''} type="button" aria-pressed={filter === option} onClick={() => setFilter(option)} key={option}>{option[0].toUpperCase() + option.slice(1)}</button>)}</div>
    {groups.size ? [...groups].map(([label, items]) => <section className="panel bot-panel" key={label}><h2>{label}</h2><div className="bot-match-list">{items.map(match => <MatchCard key={match.id} match={match}/>)}</div></section>) : !offline && <div className="panel bot-empty">No matches in this view yet.</div>}
  </DataState>;
}

function Bracket({base}: {base: string}) {
  const {data, offline, loading} = useBotData<BotBracket>(base, 'bracket', false);
  return <DataState loading={loading} offline={offline}>{data?.rounds?.length ? <div className="bot-bracket-scroll" role="region" aria-label="Knockout bracket" tabIndex={0}><div className="bot-bracket">{data.rounds.map(round => <section className="bot-bracket-round" key={round.name}><h2>{round.name}</h2><div className="bot-bracket-matches">{round.matches.map(match => <MatchCard key={match.id} match={match}/>)}</div></section>)}</div></div> : !offline && <div className="panel bot-empty">The knockout bracket is not available yet.</div>}</DataState>;
}

function Players({base}: {base: string}) {
  const {data, offline, loading} = useBotData<BotPlayer[]>(base, 'players', false);
  return <DataState loading={loading} offline={offline}>{Array.isArray(data) && data.length ? <div className="bot-player-grid">{data.map(player => <a className="panel bot-player-card" key={player.discord_id} href={`/tournament/players/${encodeURIComponent(player.discord_id)}`}><span className="avatar">{player.player.slice(0, 1).toUpperCase()}</span><span><strong>{player.player}</strong><small>{player.team} · {player.group ? `Group ${player.group}` : 'League'}</small></span><span className="bot-card-arrow">→</span></a>)}</div> : !offline && <div className="panel bot-empty">No players are listed yet.</div>}</DataState>;
}

function Profile({base, id}: {base: string; id: string}) {
  const {data, offline, loading} = useBotData<BotProfile>(base, `players/${encodeURIComponent(id)}`, false);
  return <DataState loading={loading} offline={offline}>{data ? <>
    <a className="bot-back" href="/tournament/players"><ArrowLeft size={16}/> All players</a>
    <section className="panel bot-panel"><div className="bot-profile-heading"><span className="avatar">{data.player.slice(0, 1).toUpperCase()}</span><div><h2>{data.player}</h2><span>{data.team}</span></div></div>
      <dl className="bot-details"><div><dt>PSN ID</dt><dd>{data.psn || '—'}</dd></div><div><dt>Group</dt><dd>{data.group || 'League'}</dd></div><div><dt>Record</dt><dd>{data.record.w}–{data.record.d}–{data.record.l}</dd></div><div><dt>Goals</dt><dd>{data.record.gf} scored · {data.record.ga} conceded</dd></div></dl>
    </section>
    <section className="panel bot-panel"><h2>Match history</h2>{data.matches?.length ? <div className="bot-match-list">{data.matches.map(match => <MatchCard key={match.id} match={match}/>)}</div> : <p>No matches yet.</p>}</section>
  </> : !offline && <div className="panel bot-empty">This player is not available.</div>}</DataState>;
}

export default function BotTournamentPage({section, discordId, apiBase}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const active = section === 'profile' ? 'players' : section;
  return <div className="app-shell ugs-app bot-app">
    <a className="ugs-skip-link" href="#bot-main">Skip to content</a>
    <aside id="bot-sidebar" className={`sidebar ${menuOpen ? 'is-open' : ''}`}><a className="ugs-brand-link" href="/#matchroom" aria-label="Union Gaming Society home"><UgsBrand/></a><nav aria-label="Main navigation"><a className="ugs-nav-link" href="/#matchroom">Competitions</a><p className="ugs-nav-heading">Discord tournament</p>{links.map(({id,label,icon: Icon}) => <a className={`ugs-nav-link ${active === id ? 'active' : ''}`} aria-current={active === id ? 'page' : undefined} href={`/tournament/${id}`} key={id}><Icon size={18}/><span>{label}</span></a>)}</nav></aside>
    {menuOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)}/>}
    <div className="main-shell"><header className="topbar"><button className="icon-btn mobile-menu" type="button" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-controls="bot-sidebar" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Menu/></button><div className="breadcrumb"><a href="/#matchroom">UGS</a><span>/</span><a href="/tournament/standings">Discord tournament</a><span>/</span><strong>{names[section]}</strong></div><div className="topbar-right"><ThemeToggle/></div></header>
      <main id="bot-main" className="ugs-main" tabIndex={-1}><div className="page-heading"><div><div className="eyebrow">UGS / DISCORD TOURNAMENT</div><h1>{names[section]}</h1><p>Live tournament information from the community bot.</p></div></div>
        {section === 'standings' && <Standings base={apiBase}/>}
        {section === 'matches' && <Matches base={apiBase}/>}
        {section === 'bracket' && <Bracket base={apiBase}/>}
        {section === 'players' && <Players base={apiBase}/>}
        {section === 'profile' && discordId && <Profile base={apiBase} id={discordId}/>}
        <footer className="app-footer"><strong>UNION GAMING</strong><span>UGS · Union Gaming Society</span></footer>
      </main>
    </div>
  </div>;
}
