-- EA Pro Clubs stats for RB Tiquicia only. Display-only: nothing here is read by
-- fixtures, standings, playoffs or Elo, and nothing here writes to those tables.
-- Off by default. No foreign keys to accounts, so account deletion is unaffected.
CREATE TABLE ea_club_settings (
  id INTEGER PRIMARY KEY NOT NULL CHECK(id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  updated_by TEXT,
  updated_at TEXT,
  refresh_lock_until INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TEXT,
  last_outcome TEXT,
  last_http_status INTEGER,
  last_message TEXT
);
INSERT INTO ea_club_settings(id, enabled) VALUES(1, 0);
-- The latest successful refresh, kept as EA sent it so the page can be rebuilt.
CREATE TABLE ea_club_snapshots (
  club_id TEXT PRIMARY KEY NOT NULL,
  info_json TEXT NOT NULL,
  overall_json TEXT NOT NULL,
  members_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  fetched_by TEXT
);
-- EA only returns the 10 newest matches per type, so matches are kept across refreshes.
CREATE TABLE ea_club_matches (
  club_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  match_type TEXT NOT NULL CHECK(match_type IN ('leagueMatch','friendlyMatch')),
  played_at TEXT NOT NULL,
  raw_json TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  PRIMARY KEY (club_id, match_id)
);
CREATE INDEX ea_club_matches_played ON ea_club_matches(club_id, played_at DESC);
-- Squad members the organizer has hidden; members see "Hidden player" instead of the name.
CREATE TABLE ea_club_hidden_players (
  name TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  hidden_by TEXT,
  hidden_at TEXT NOT NULL
);
