export type BotTournament = {id: number; name: string; format: string; status: string};
export type BotPlayerRef = {discord_id: string; player: string; team: string} | null;
export type BotMatch = {
  id: number; stage: string; group?: string | null; round?: number | string | null;
  home: BotPlayerRef; away: BotPlayerRef;
  home_score: number | null; away_score: number | null;
  pens_winner_discord_id: string | null;
  status: 'scheduled' | 'pending' | 'confirmed' | 'disputed' | 'void';
};
export type BotStanding = {
  rank: number; discord_id: string; player: string; team: string;
  p: number; w: number; d: number; l: number; gf: number; ga: number; gd: number; pts: number;
};
export type BotStandings = {tournament: BotTournament; groups: {label: string | null; rows: BotStanding[]}[]};
export type BotPlayer = {discord_id: string; player: string; psn: string; team: string; group: string | null; status: string};
export type BotProfile = BotPlayer & {record: {p: number; w: number; d: number; l: number; gf: number; ga: number}; matches: BotMatch[]};
export type BotBracket = {rounds: {name: string; matches: BotMatch[]}[]};
