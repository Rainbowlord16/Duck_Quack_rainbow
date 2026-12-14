# Duck Quack Simulator 🦆

A browser-based duck-clicking and progression game with a shared world, player profiles, pets, upgrades, rebirths, chat, and a server-verified leaderboard.

**Play:** https://rainbowlord16.github.io/Duck_Quack_rainbow/

## Highlights

- Tap the duck to earn Quacks, buy upgrades, hatch and collect illustrated pets, unlock worlds, and progress through rebirths and ascensions.
- Creator Gift Plaza supports server-verified Quacks, Gems, Feathers, Void Shards, Relics, and collectible pet gifts.
- Redeem 106 server-validated promo codes, including 100 POND2026001-POND2026100 rewards, with duplicate redemption blocked.
- Customize your player name and profile picture. Optimized profile pictures sync to the player account and appear in the global leaderboard.
- View live rankings, current Quacks, lifetime totals, rebirths, and player portraits.
- Join global chat and best-effort real-time world synchronization through MQTT and HTTP relay fallback.
- Use the profile recovery code to restore the same player on another device.
- Enjoy 21 illustrated SVG world scenes, detailed vector duck and pet portraits, admin gift notifications, in-game confirmation dialogs, and reduced-motion / safe-visual options.
- Customize five synthesized quack personalities and optional spoken duck reactions in Duck Voice Studio, using voices installed locally on the device.
- Spin the Fortune Wheel for server-verified rewards, with Creator showcase spins isolated from player balances.

## Project layout

- `index.html`: game interface and browser gameplay.
- `backend/worker.js`: Cloudflare Worker API and server-authoritative game rules.
- `backend/client.js`: authenticated browser API adapter.
- `backend/migrations/`: ordered D1 database migrations.
- `backend/recovery-bridge.js`: player recovery integration.
- `tests/audit_html.py`: static HTML, security-invariant, and JavaScript syntax audit.

## Cloudflare Pages frontend

The same game frontend can also be hosted on Cloudflare Pages without moving or duplicating the Cloudflare Worker/D1 game backend. GitHub Pages remains available as the existing frontend.

For a Cloudflare Pages project connected to this repository, use:
- **Root directory:** `/` (repository root)
- **Build command:** `npm run build:pages`
- **Build output directory:** `dist`
- **Node.js version:** `24` or newer

The Pages build creates a clean static `dist/` bundle containing only the browser app, its required local assets, and the browser API adapter. It deliberately excludes Worker source, D1 migrations, tests, native app configuration, and repository documentation. It does not deploy or alter the Worker or D1 database.

After the Pages project has its final production hostname, add that exact origin to the Worker `FRONTEND_ORIGIN` variable alongside the existing GitHub Pages origin. Do not use a wildcard origin. Creator Admin is enabled on both `https://rainbowlord16.github.io` and `https://duck-quack.pages.dev`. Each hostname uses its own WebAuthn RP ID and separately registered Creator passkey; admin sessions are bound to the origin that created them.

## Backend and deployment

The production API is a Cloudflare Worker backed by D1 and a Durable Object rate limiter. The frontend is published through GitHub Pages.

Apply database migrations in order, then deploy the Worker:

```bash
cd backend
npx wrangler d1 migrations apply duck-quack --remote
npx wrangler deploy --config wrangler.toml
```

The migration sequence is `0001` through `0011`. Migration `0007_player_avatars.sql` adds persistent player profile images. Migrations `0010` and `0011` enable separate origin-bound Creator passkeys and admin sessions for GitHub Pages and Cloudflare Pages. Apply it to production D1 before relying on account-synced portraits. The Worker temporarily falls back to avatar-free leaderboard queries if that column is not yet present, preserving existing rankings during rollout.

See [backend/README.md](backend/README.md) for API routes and deployment notes. Never commit API tokens, enrollment secrets, passkeys, session tokens, or recovery codes.

## Local checks

Run the regression audit with Python 3 and Node.js installed:

```bash
python tests/audit_html.py
```

GitHub Actions runs the audit and builds GitHub Pages on pushes to `main`.

## Trust and multiplayer limitations

- The Worker is authoritative for supported economy balances, progression transactions, Creator authentication, and leaderboard scores.
- Profile pictures are user-selected presentation data. The Worker accepts bounded JPEG, PNG, or WebP data URLs from the authenticated player session.
- MQTT and public HTTP relay messages are untrusted display/synchronization data. They must never authorize rewards, account identity, privileged actions, or competitive scores.
- Recovery codes are bearer credentials. Anyone who obtains one may recover that player, so store it privately.
- Features without a dedicated server-authoritative route must not be treated as secure competitive rewards or privileged grants.

See [SECURITY.md](SECURITY.md) for the security model and responsible-use notes.
