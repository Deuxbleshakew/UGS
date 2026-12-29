import type {BotBracket, BotMatch, BotPlayer, BotProfile, BotStandings, BotTournament} from './tournament-bot-types';

export const tournaments: BotTournament[] = [{id: 1, name: 'UGS Winter Cup', format: 'groups_knockout', status: 'active'}];
export const players: BotPlayer[] = [
  {discord_id: '111', player: 'Max', psn: 'MaxR_PS', team: 'Real Madrid', group: 'A', status: 'active'},
  {discord_id: '222', player: 'Leo', psn: 'Leo_PS', team: 'Arsenal', group: 'A', status: 'active'},
  {discord_id: '333', player: 'Sofi', psn: 'Sofi_PS', team: 'Barcelona', group: 'B', status: 'active'},
];
const ref = (id: string) => {const p = players.find(item => item.discord_id === id)!; return {discord_id: id, player: p.player, team: p.team};};
export const matches: BotMatch[] = [
  {id: 10, stage: 'group', group: 'A', round: 1, home: ref('111'), away: ref('222'), home_score: 2, away_score: 2, pens_winner_discord_id: null, status: 'confirmed'},
  {id: 11, stage: 'group', group: 'B', round: 2, home: ref('333'), away: ref('111'), home_score: null, away_score: null, pens_winner_discord_id: null, status: 'scheduled'},
  {id: 12, stage: 'group', group: 'A', round: 2, home: ref('222'), away: ref('333'), home_score: null, away_score: null, pens_winner_discord_id: null, status: 'disputed'},
  {id: 30, stage: 'knockout', round: 'Semi-finals', home: ref('111'), away: ref('222'), home_score: 2, away_score: 2, pens_winner_discord_id: '111', status: 'confirmed'},
];
export const standings: BotStandings = {tournament: tournaments[0], groups: [
  {label: 'A', rows: [
    {rank: 1, discord_id: '111', player: 'Max', team: 'Real Madrid', p: 3, w: 2, d: 1, l: 0, gf: 7, ga: 3, gd: 4, pts: 7},
    {rank: 2, discord_id: '222', player: 'Leo', team: 'Arsenal', p: 3, w: 1, d: 1, l: 1, gf: 5, ga: 5, gd: 0, pts: 4},
  ]},
  {label: 'B', rows: [{rank: 1, discord_id: '333', player: 'Sofi', team: 'Barcelona', p: 2, w: 1, d: 1, l: 0, gf: 4, ga: 2, gd: 2, pts: 4}]},
]};
export const bracket: BotBracket = {rounds: [
  {name: 'Semi-finals', matches: [matches[3], {id: 31, stage: 'knockout', round: 'Semi-finals', home: ref('333'), away: null, home_score: null, away_score: null, pens_winner_discord_id: null, status: 'scheduled'}]},
  {name: 'Final', matches: [{id: 32, stage: 'knockout', round: 'Final', home: null, away: null, home_score: null, away_score: null, pens_winner_discord_id: null, status: 'scheduled'}]},
]};
export function profile(id: string): BotProfile | null {
  const player = players.find(item => item.discord_id === id);
  if (!player) return null;
  const ownMatches = matches.filter(match => match.home?.discord_id === id || match.away?.discord_id === id);
  const confirmed = ownMatches.filter(match => match.status === 'confirmed' && match.home_score !== null && match.away_score !== null);
  const goals = confirmed.reduce((n, match) => n + (match.home?.discord_id === id ? match.home_score! : match.away_score!), 0);
  const against = confirmed.reduce((n, match) => n + (match.home?.discord_id === id ? match.away_score! : match.home_score!), 0);
  return {...player, record: {p: confirmed.length, w: 0, d: confirmed.length, l: 0, gf: goals, ga: against}, matches: ownMatches};
}
