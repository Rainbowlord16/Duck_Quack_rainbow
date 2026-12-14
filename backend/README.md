# Trusted backend foundation

Cloudflare Worker + D1 + Durable Objects. The backend provides anonymous player identity, recovery, custom usernames, rate-limited chat, and a server-authoritative progression ledger for leaderboard scoring.

## Anonymous identity

- `POST /api/session` creates a cryptographically random `PLY-...` ID, a 256-bit recovery key, and a 30-day session token.
- The existing Base64 recovery UI should export the returned `recoveryCode`. It is standard Base64-encoded JSON, not encryption. The high-entropy recovery key is a bearer credential: anyone holding it can recover the player.
- `POST /api/session/recover` restores the same ID and issues a new session. No signup, email, password, or ordinary player login.
- `GET/POST /api/me` reads/changes a 2-22 character custom username. Reserved privileged names are blocked.
- Session and recovery values must never enter MQTT, ntfy, chat, logs, or public roster packets.

## Routes

- GET /api/health
- POST /api/session
- POST /api/session/recover with { "recoveryCode": "..." }
- GET /api/me with bearer session
- POST /api/me with { "username": "..." } and bearer session
- POST /api/me/avatar with an optimized JPEG, PNG, or WebP data URL (authenticated, maximum 64 KB, rate-limited)
- GET /api/me/gifts (authenticated inbox of server-applied Creator gifts)
- GET/POST /api/chat with bearer session
- GET /api/leaderboard (public top 100; includes each player's stored profile image as `profile_pic`)
- GET /api/game/state (authenticated; accrues at most 30 seconds of server-timed idle income)
- POST /api/game/click (authenticated; server-calculated click score, rate-limited to 12 per second)
- POST /api/game/upgrade with { "upgrade": "beak" } (server checks the balance and fixed upgrade catalogue)
- POST /api/game/rebirth (server checks the threshold and awards Skill Points and Feathers)
- POST /api/game/void-ascension (server requires 10 verified Rebirths and awards Void Shards and Skill Points)
- POST /api/game/economy (idempotent server transactions for eggs, pets, promo codes, arcade rewards, wheel spins, worlds, cosmetics, skills, potions, and excavation)

## Deploy

1. Create a Cloudflare D1 database named `duck-quack`.
2. Replace `database_id` in wrangler.toml with its ID.
3. Set `FRONTEND_ORIGIN` to the comma-separated, exact approved origins for the GitHub Pages site and Cloudflare Pages site. Keep the allowlist explicit; never use a wildcard.
4. Apply every SQL migration from `0001_initial.sql` through `0011_origin_bound_admin_sessions.sql` in order to the remote D1 database. With Wrangler, run `npx wrangler d1 migrations apply duck-quack --remote`. Confirm the migration command completes successfully before deploying.
5. Deploy using `npx wrangler deploy`.

No secret or account-specific ID is committed. The public MQTT/ntfy relays remain untrusted presentation transports.

## Server-authoritative economy

D1 now owns Quacks, Gems, Feathers, Void Shards, Relics, Skill Points, Rebirths, Void Ascensions, upgrades, skills, potion timers, pets, equipped pets, unlocked worlds and cosmetics, promo redemption history, and arcade cooldowns. The browser only displays the latest Worker response.

- All economy actions require an authenticated player session.
- Reward rolls and promo-code checks happen in the Worker. The 100 POND2026 codes have explicit reward definitions and only valid, unused codes can redeem; Creator accounts are told when their capped inventory makes codes inapplicable.
- Economy writes use a version-checked D1 transaction and a unique request ID in `game_transactions`. A retry with the same request ID cannot grant twice.
- Purchases validate server-owned balances, fixed catalogues, and owned inventory.
- Clicks and passive income are calculated from server-owned upgrades, world, pets, skills, rebirths, ascensions, weather, and potion state. Gem drops are server-rolled.
- Rebirth awards Skill Points and Feathers on the server. Void Ascension requires 10 verified Rebirths and awards Shards and Skill Points.
- Arcade bread claims are server-rate-limited. They do not trust a client-supplied reward amount.
- Creator balances and inventory are supplied by the passkey-bound Worker identity, never by browser flags. Creator gifts are ledgered server-side, applied once per unique gift ID, and surfaced to recipients through their authenticated gift inbox.

Existing local-only economy values are not imported into D1 because they cannot be verified. Existing players receive the migration defaults (including 50 Gems); the Worker becomes the source of truth after migration and deployment. Local save files and public MQTT/ntfy packets are not accepted as balance or inventory writes.

## Creator passkey and admin abuse events

Creator access is separate from anonymous player sessions. The Worker uses WebAuthn passkeys (ES256/P-256, user verification required) for two explicitly approved origins: GitHub Pages (`https://rainbowlord16.github.io`, RP ID `rainbowlord16.github.io`) and Cloudflare Pages (`https://duck-quack.pages.dev`, RP ID `duck-quack.pages.dev`). Each origin has its own passkey credential and origin-bound eight-hour admin session. A passkey or session from one site cannot authenticate on the other.

- Configure the Worker secret `CREATOR_ENROLLMENT_SECRET` before first enrollment. Never put it in source code, GitHub Pages, or a public relay.
- Open Profile → Creator Admin Vault → First-time Creator passkey setup, paste the secret, and register a passkey on the Creator device. The database permits one Creator credential per approved origin and keeps the Creator player identity shared across those credentials.
- After the first enrollment, open the other approved site and use **Register this site's Creator passkey** with the same Worker enrollment secret to create its separate credential. Then use Unlock with Passkey on either site. The Worker verifies the WebAuthn challenge, exact origin, matching RP ID hash, user-presence/user-verification flags, ES256 signature, and authenticator counter. Creator sessions are origin-bound, expire after 8 hours, and can be revoked by locking the vault.
- Admin commands are accepted only with a valid Creator session, validated against a fixed command allowlist, rate limited, and written to the D1 admin event ledger. Clients poll that server-owned ledger; public MQTT/ntfy event topics are not trusted.
- Apply `migrations/0003_creator_admin.sql` after the previous migrations.
- The passkey implementation currently supports ES256/P-256 authenticators. The relying-party ID and origin must be updated in the Worker if the public frontend hostname changes.

This passkey authorizes the existing local visual/effect command engine and the dedicated server-side Creator Quack grant route. It does not turn other client-only currencies or imported local saves into verified server balances. Gems, Eggs, pets, and other inventory grants still require dedicated server-side handlers and trusted inventory state.


## Creator infinite server-side game stats

The passkey-bound Creator player is identified only by the D1 `creator_passkeys.player_id` association written after successful Creator passkey authentication. The game API returns the maximum safe integer for Quacks, lifetime Quacks, Gems, Feathers, Shards, Relics, Skill Points, Rebirths, Void Ascensions, click power, passive income, and economy counters, plus maximum upgrade levels and Creator-owned inventory/cosmetics. Creator click, upgrade, rebirth, Void Ascension, and economy requests preserve those maximum stats and do not spend or reset them. Other players continue through the normal rate-limited, server-validated progression path. The leaderboard separately pins the verified Creator player above ordinary entries; it does not accept a client-supplied score.


## Leaderboard score labels

Player profile images are stored on the authenticated `players` row by `POST /api/me/avatar`. The Worker accepts only bounded JPEG, PNG, or WebP data URLs and rate-limits updates. Existing local profile pictures synchronize when each player next opens the updated game; until then, that player uses the duck fallback. The Worker keeps an avatar-free query fallback during migration rollout, preserving leaderboard scores before migration 0007 is applied.

The leaderboard API returns both current server-verified Quacks from `player_game_state.quacks` and lifetime Quacks from `leaderboard.lifetime_quacks`. The frontend labels current balance as "Current Quacks" and shows lifetime total separately, avoiding confusion between spendable balance and cumulative earned Quacks.


## Creator Gift Plaza and audited Quack grants

- Apply `migrations/0005_creator_gifting.sql` after migrations 0001-0004.
- `GET /api/admin/gifts` returns the latest 50 grants and requires a live Creator passkey session.
- `POST /api/admin/gifts` accepts `targetPlayerId`, `resource: "quacks"`, an integer `amount` from 1 to 1,000,000,000, and a unique `requestId`.
- The Worker resolves the Creator from the D1 passkey binding, rejects banned or missing recipients and self-gifts, rate-limits grants, and applies the balance update with an idempotent D1 batch.
- Every grant is recorded in `gift_transactions`; retries with the same request ID cannot apply the grant twice.
- The Gift Plaza currently grants Quacks only. The ordinary player economy now has server-owned Gems, Eggs, pets, and inventory, but gifting those resources remains disabled until dedicated Creator grant actions are added. Local browser values are never trusted for gifting.
All the best!


## Creator multi-resource gifts and promo codes

- Migration `0008_creator_multi_gifts.sql` creates the dedicated Creator gift ledger for Quacks, Gems, Feathers, Void Shards, Relics, and collectible pet grants.
- Creator gifts require the passkey-bound admin session, reject self-gifts and unavailable recipients, and are recorded with an idempotent request ID.
- The game includes 100 additional `POND2026001` through `POND2026100` promo codes. Rewards are calculated and granted by the Worker; each code can be redeemed once per player account.
- Pet grants are added to the recipient's server-owned pet inventory. The frontend renders pets as illustrated SVG characters rather than flat color dots.
