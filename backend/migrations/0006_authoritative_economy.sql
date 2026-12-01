-- Server-owned economy, progression rewards, inventory and idempotent game transactions.
ALTER TABLE player_game_state ADD COLUMN gems INTEGER NOT NULL DEFAULT 50 CHECK(gems >= 0);
ALTER TABLE player_game_state ADD COLUMN feathers INTEGER NOT NULL DEFAULT 0 CHECK(feathers >= 0);
ALTER TABLE player_game_state ADD COLUMN shards INTEGER NOT NULL DEFAULT 0 CHECK(shards >= 0);
ALTER TABLE player_game_state ADD COLUMN relics INTEGER NOT NULL DEFAULT 0 CHECK(relics >= 0);
ALTER TABLE player_game_state ADD COLUMN skill_points INTEGER NOT NULL DEFAULT 0 CHECK(skill_points >= 0);
ALTER TABLE player_game_state ADD COLUMN void_ascensions INTEGER NOT NULL DEFAULT 0 CHECK(void_ascensions >= 0);
ALTER TABLE player_game_state ADD COLUMN eggs_hatched INTEGER NOT NULL DEFAULT 0 CHECK(eggs_hatched >= 0);
ALTER TABLE player_game_state ADD COLUMN digs_done INTEGER NOT NULL DEFAULT 0 CHECK(digs_done >= 0);
ALTER TABLE player_game_state ADD COLUMN skills_json TEXT NOT NULL DEFAULT '{"clickMult":0,"cpsMult":0,"critChance":0,"gemFind":0}';
ALTER TABLE player_game_state ADD COLUMN potions_json TEXT NOT NULL DEFAULT '{"quack2x":0,"gem2x":0}';
ALTER TABLE player_game_state ADD COLUMN pets_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE player_game_state ADD COLUMN equipped_pet_ids_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE player_game_state ADD COLUMN unlocked_worlds_json TEXT NOT NULL DEFAULT '[1]';
ALTER TABLE player_game_state ADD COLUMN unlocked_skins_json TEXT NOT NULL DEFAULT '["classic"]';
ALTER TABLE player_game_state ADD COLUMN unlocked_hats_json TEXT NOT NULL DEFAULT '["none"]';
ALTER TABLE player_game_state ADD COLUMN unlocked_visors_json TEXT NOT NULL DEFAULT '["none"]';
ALTER TABLE player_game_state ADD COLUMN redeemed_codes_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE player_game_state ADD COLUMN current_world INTEGER NOT NULL DEFAULT 1 CHECK(current_world >= 1 AND current_world <= 21);
ALTER TABLE player_game_state ADD COLUMN skin TEXT NOT NULL DEFAULT 'classic';
ALTER TABLE player_game_state ADD COLUMN hat TEXT NOT NULL DEFAULT 'none';
ALTER TABLE player_game_state ADD COLUMN visor TEXT NOT NULL DEFAULT 'none';
ALTER TABLE player_game_state ADD COLUMN arcade_claimed_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE player_game_state ADD COLUMN version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0);

CREATE TABLE IF NOT EXISTS game_transactions (
  request_id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(player_id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  outcome_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  applied INTEGER NOT NULL DEFAULT 0 CHECK(applied IN (0,1))
);
CREATE INDEX IF NOT EXISTS game_transactions_player_idx
  ON game_transactions(player_id, created_at DESC);
