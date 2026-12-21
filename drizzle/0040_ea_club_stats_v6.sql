-- EA Pro Clubs stats v6: all-time leaderboard totals, the club crest id, and who quit a match
-- early. Awards, records and head-to-head are worked out from saved matches when the page
-- loads, so they need no tables of their own. Still display-only: nothing here is read by
-- fixtures, standings, playoffs or Elo.
ALTER TABLE ea_club_snapshots ADD COLUMN alltime_json TEXT;
-- 'us' when RB Tiquicia quit, 'them' when the opponent quit, NULL otherwise.
ALTER TABLE ea_club_matches ADD COLUMN quit_by TEXT;
ALTER TABLE ea_club_matches ADD COLUMN crest_id TEXT;
-- Man of the match per player row, for awards.
ALTER TABLE ea_club_match_players ADD COLUMN motm INTEGER;
-- Re-read every saved match once so the new columns are filled.
UPDATE ea_club_matches SET indexed=0;
