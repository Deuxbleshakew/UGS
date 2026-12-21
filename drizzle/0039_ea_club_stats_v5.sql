-- EA Pro Clubs stats v5: standing, playoff achievements, idle time, archetype, defender clean
-- sheets, estimated event stats, and admin-uploaded roster photos. Still display-only:
-- nothing here is read by fixtures, standings, playoffs or Elo.
ALTER TABLE ea_club_snapshots ADD COLUMN standing_json TEXT;
ALTER TABLE ea_club_snapshots ADD COLUMN trophies_json TEXT;
ALTER TABLE ea_club_match_players ADD COLUMN idle_seconds INTEGER;
ALTER TABLE ea_club_match_players ADD COLUMN game_seconds INTEGER;
ALTER TABLE ea_club_match_players ADD COLUMN archetype INTEGER;
ALTER TABLE ea_club_match_players ADD COLUMN clean_sheet_def INTEGER;
ALTER TABLE ea_club_match_players ADD COLUMN events_json TEXT;
ALTER TABLE ea_club_match_players ADD COLUMN events_complete INTEGER;
-- Re-read every saved match once so the new columns are filled.
UPDATE ea_club_matches SET indexed=0;
-- Photos for RB Tiquicia roster players, uploaded by the organizer only.
CREATE TABLE tiquicia_player_photos (
  player_id TEXT PRIMARY KEY NOT NULL REFERENCES tiquicia_players(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
