-- EA Pro Clubs stats v4: automatic updates, career stats, saved-match index, roster import.
-- Still display-only: nothing here is read by fixtures, standings, playoffs or Elo.
ALTER TABLE ea_club_snapshots ADD COLUMN career_json TEXT;
ALTER TABLE ea_club_settings ADD COLUMN auto_enabled INTEGER NOT NULL DEFAULT 1 CHECK(auto_enabled IN (0,1));
ALTER TABLE ea_club_settings ADD COLUMN auto_slot TEXT;
ALTER TABLE ea_club_settings ADD COLUMN auto_done INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ea_club_settings ADD COLUMN auto_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ea_club_settings ADD COLUMN auto_next_try INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ea_club_settings ADD COLUMN last_attempt_by TEXT;
-- Summary columns so history totals do not re-read every saved match. Filled by the app.
ALTER TABLE ea_club_matches ADD COLUMN result TEXT;
ALTER TABLE ea_club_matches ADD COLUMN goals_for INTEGER;
ALTER TABLE ea_club_matches ADD COLUMN goals_against INTEGER;
ALTER TABLE ea_club_matches ADD COLUMN opponent TEXT;
ALTER TABLE ea_club_matches ADD COLUMN dnf INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ea_club_matches ADD COLUMN indexed INTEGER NOT NULL DEFAULT 0;
-- EA sends no stats for AI teammates (bots). The only bot number that can be worked out is goals
-- the club scored that no human player is credited with: bot goals or own goals.
ALTER TABLE ea_club_matches ADD COLUMN other_goals INTEGER;
-- One row per RB Tiquicia pro character per saved match: that player's own numbers only.
CREATE TABLE ea_club_match_players (
  club_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  name TEXT NOT NULL,
  played_at TEXT NOT NULL,
  pos TEXT NOT NULL,
  rating REAL,
  goals INTEGER,
  assists INTEGER,
  seconds INTEGER,
  saves INTEGER,
  goals_conceded INTEGER,
  clean_sheet INTEGER,
  PRIMARY KEY (club_id, match_id, name)
);
CREATE INDEX ea_club_match_players_name ON ea_club_match_players(club_id, lower(name), played_at DESC);
-- EA squad members already offered to the roster, so a removed player is never re-added.
CREATE TABLE ea_club_roster_imports (
  gamertag TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  player_id TEXT,
  outcome TEXT NOT NULL CHECK(outcome IN ('added','existing','skipped')),
  imported_at TEXT NOT NULL
);
