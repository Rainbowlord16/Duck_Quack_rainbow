CREATE TABLE IF NOT EXISTS creator_gift_items (
  gift_id TEXT PRIMARY KEY,
  actor_player_id TEXT NOT NULL REFERENCES players(player_id),
  target_player_id TEXT NOT NULL REFERENCES players(player_id),
  resource TEXT NOT NULL CHECK(resource IN ('quacks','gems','feathers','shards','relics','pet')),
  amount INTEGER NOT NULL CHECK(amount > 0 AND amount <= 1000000000),
  payload_json TEXT,
  created_at INTEGER NOT NULL,
  applied INTEGER NOT NULL DEFAULT 0 CHECK(applied IN (0,1))
);
CREATE INDEX IF NOT EXISTS creator_gift_items_target_idx ON creator_gift_items(target_player_id,created_at DESC);
CREATE INDEX IF NOT EXISTS creator_gift_items_actor_idx ON creator_gift_items(actor_player_id,created_at DESC);