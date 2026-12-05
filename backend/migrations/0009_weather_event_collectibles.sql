CREATE TABLE IF NOT EXISTS weather_event_claims (
  event_id TEXT NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(player_id),
  drop_id INTEGER NOT NULL CHECK(drop_id >= 0 AND drop_id <= 55),
  claim_token TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(event_id, player_id, drop_id)
);
CREATE INDEX IF NOT EXISTS weather_event_claims_player_idx
  ON weather_event_claims(player_id, created_at DESC);
CREATE INDEX IF NOT EXISTS weather_event_claims_event_idx
  ON weather_event_claims(event_id, player_id);
