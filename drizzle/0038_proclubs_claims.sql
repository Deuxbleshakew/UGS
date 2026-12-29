-- A player can say which EA gamertag is theirs (for example when creating their account).
-- It stays pending until the organizer approves it in the Pro Clubs panel, so nobody can take someone else's bonus.
CREATE TABLE IF NOT EXISTS proclubs_claims(
  owner_id TEXT NOT NULL,
  gamertag TEXT NOT NULL COLLATE NOCASE,
  player_id TEXT NOT NULL,
  claimed_at TEXT NOT NULL,
  PRIMARY KEY(owner_id,gamertag)
);
