-- Allow one Creator passkey per explicitly approved frontend origin.
-- Existing GitHub Pages credentials remain bound to their original RP ID.
ALTER TABLE creator_passkeys RENAME TO creator_passkeys_legacy;
CREATE TABLE creator_passkeys (
  credential_id TEXT PRIMARY KEY,
  slot INTEGER NOT NULL DEFAULT 1 CHECK(slot=1),
  public_key_json TEXT NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  player_id TEXT REFERENCES players(player_id),
  origin TEXT NOT NULL,
  rp_id TEXT NOT NULL
);
INSERT INTO creator_passkeys(credential_id,slot,public_key_json,sign_count,created_at,player_id,origin,rp_id)
SELECT credential_id,slot,public_key_json,sign_count,created_at,player_id,
       'https://rainbowlord16.github.io','rainbowlord16.github.io'
FROM creator_passkeys_legacy;
DROP TABLE creator_passkeys_legacy;
CREATE INDEX IF NOT EXISTS creator_passkeys_player_idx ON creator_passkeys(player_id);
ALTER TABLE admin_challenges ADD COLUMN origin TEXT NOT NULL DEFAULT 'https://rainbowlord16.github.io';
