-- Pro Clubs (RB Tiquicia) performance bonus for the community Elo table.
-- Imported from an admin-uploaded Club Report export; the site never contacts EA.
CREATE TABLE IF NOT EXISTS proclubs_matches(
  owner_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  gamertag TEXT NOT NULL COLLATE NOCASE,
  played_at TEXT NOT NULL,
  result TEXT NOT NULL CHECK(result IN('W','D','L')),
  rating REAL NOT NULL,
  goals INTEGER NOT NULL,
  assists INTEGER NOT NULL,
  mom INTEGER NOT NULL,
  seconds_played INTEGER NOT NULL,
  imported_at TEXT NOT NULL,
  PRIMARY KEY(owner_id,match_id,gamertag)
);
CREATE TABLE IF NOT EXISTS proclubs_links(
  owner_id TEXT NOT NULL,
  gamertag TEXT NOT NULL COLLATE NOCASE,
  player_id TEXT NOT NULL,
  PRIMARY KEY(owner_id,gamertag)
);
-- No row = the bonus is off. Only matches played at or after started_at count.
CREATE TABLE IF NOT EXISTS proclubs_start(
  owner_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL
);
