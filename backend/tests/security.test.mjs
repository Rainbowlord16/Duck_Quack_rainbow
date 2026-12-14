import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../worker.js", import.meta.url), "utf8");
const schema = await readFile(new URL("../migrations/0001_initial.sql", import.meta.url), "utf8");
const gameSchema = await readFile(new URL("../migrations/0002_authoritative_game.sql", import.meta.url), "utf8");
const adminSchema = await readFile(new URL("../migrations/0003_creator_admin.sql", import.meta.url), "utf8");
const creatorStatsSchema = await readFile(new URL("../migrations/0004_creator_infinite_stats.sql", import.meta.url), "utf8");
const giftSchema = await readFile(new URL("../migrations/0008_creator_multi_gifts.sql", import.meta.url), "utf8");
const multiOriginAdminSchema = await readFile(new URL("../migrations/0010_multi_origin_creator_passkeys.sql", import.meta.url), "utf8");
const originBoundSessionsSchema = await readFile(new URL("../migrations/0011_origin_bound_admin_sessions.sql", import.meta.url), "utf8");
const economySchema = await readFile(new URL("../migrations/0006_authoritative_economy.sql", import.meta.url), "utf8");
const client = await readFile(new URL("../client.js", import.meta.url), "utf8");
const frontend = await readFile(new URL("../../index.html", import.meta.url), "utf8");

test("anonymous identity is server-generated and recovery uses a high-entropy key", () => {
  assert.match(worker, /crypto\.getRandomValues/);
  assert.match(worker, /PLY-\[A-F0-9\]\{16\}/);
  assert.match(worker, /recovery_hash/);
  assert.match(worker, /SESSION_TTL_SECONDS/);
  assert.match(worker, /api\/session\/recover/);
  assert.match(worker, /SHA-256/);
});

test("player identity and username are not trusted from client fields", () => {
  assert.match(worker, /async function auth/);
  assert.match(worker, /Authorization/);
  assert.match(worker, /SELECT p\.player_id,p\.username/);
  assert.match(worker, /function username/);
  assert.match(worker, /RESERVED/);
  assert.doesNotMatch(worker, /body\.playerId\s*\|\|/);
});

test("chat is bounded, persisted, and rate limited", () => {
  assert.match(worker, /text\.length>280/);
  assert.match(worker, /limit\(env,"chat:"\+p\.player_id/);
  assert.match(worker, /INSERT INTO chat_messages/);
  assert.match(schema, /CHECK\(length\(body\) BETWEEN 1 AND 280\)/);
});

test("client adapter keeps credentials local and does not publish them to public relays", () => {
  assert.match(client, /dq_trusted_session_v1/);
  assert.match(client, /dq_recovery_code_v1/);
  assert.doesNotMatch(client, /ntfy\.sh|mqtt/);
});

test("leaderboard writes come from server-validated game actions, never browser totals", () => {
  assert.ok(worker.includes('/api/game/click'));
  assert.ok(worker.includes('gameclick:'));
  assert.match(worker, /gain=safeInt\(Math\.max\(1,g\.clickPower\)\*\(isCrit\?4:1\)\)/);
  assert.match(worker, /WHERE player_id=\? RETURNING quacks,lifetime_quacks,rebirths,gems,version/);
  assert.ok(worker.includes('UPDATE leaderboard SET lifetime_quacks='));
  assert.ok(!worker.includes("body.lifetimeQuacks") && !worker.includes("body.lifetime_quacks"));
  assert.ok(worker.includes('/api/game/upgrade'));
  assert.ok(worker.includes('Not enough server-verified Quacks'));
  assert.ok(worker.includes('/api/game/rebirth'));
  assert.ok(client.includes('gameClick()'));
  assert.ok(client.includes('gameBuyUpgrade(upgrade)'));
  assert.ok(client.includes('gameRebirth()'));
});

test("authoritative progression uses bounded server-owned state", () => {
  assert.ok(gameSchema.includes('CREATE TABLE IF NOT EXISTS player_game_state'));
  assert.ok(gameSchema.includes('CHECK(quacks>=0)'));
  assert.ok(gameSchema.includes('CHECK(lifetime_quacks>=0)'));
  assert.ok(worker.includes('GAME_CAP=9007199254740991'));
  assert.ok(worker.includes('Math.min(30,now-Number(g.last_accrual'));
});

test("chat polling uses a valid incremental query with bounded ascending results", () => {
  assert.match(worker, /FROM chat_messages WHERE created_at > \? ORDER BY created_at ASC LIMIT 100/);
  assert.doesNotMatch(worker, /FROM chat_messages undefined/);
});

test("D1 migration creates all tables and required chat polling index", () => {
  assert.match(schema, /CREATE TABLE IF NOT EXISTS players/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS sessions/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS chat_messages/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS leaderboard/);
  assert.match(schema, /CREATE INDEX IF NOT EXISTS chat_created_idx ON chat_messages\(created_at DESC\)/);
});

test("Creator passkeys are secret-gated, origin-bound, and verified against each site's RP ID", () => {
  assert.match(worker, /CREATOR_ENROLLMENT_SECRET/);
  assert.match(worker, /webauthn\.create/);
  assert.match(worker, /webauthn\.get/);
  assert.match(worker, /crypto\.subtle\.verify/);
  assert.match(worker, /ADMIN_SITES/);
  assert.match(worker, /rainbowlord16\.github\.io/);
  assert.match(worker, /duck-quack\.pages\.dev/);
  assert.match(worker, /function adminSite\(req\)/);
  assert.match(worker, /d\.origin!==origin/);
  assert.match(worker, /verifyRp\(authData,rpId\)/);
  assert.match(worker, /DELETE FROM admin_challenges WHERE challenge_hash=\? AND purpose=\? AND origin=\? AND expires_at>=\? RETURNING/);
  assert.match(worker, /WHERE token_hash=\? AND origin=\?/);
  assert.match(multiOriginAdminSchema, /origin TEXT NOT NULL/);
  assert.match(multiOriginAdminSchema, /rp_id TEXT NOT NULL/);
  assert.match(originBoundSessionsSchema, /ALTER TABLE admin_sessions ADD COLUMN origin TEXT NOT NULL/);
  assert.match(client, /navigator\.credentials\.create/);
  assert.match(client, /navigator\.credentials\.get/);
});

test("admin commands require a server Creator session and are persisted in the trusted event ledger", () => {
  assert.match(worker, /getAdminSession\(req,env\)/);
  assert.match(worker, /Creator passkey authentication required/);
  assert.match(worker, /ADMIN_COMMANDS\.has\(type\)/);
  assert.match(worker, /INSERT INTO admin_events/);
  assert.match(worker, /SELECT id,event_id AS eventId,type,arg,target_player_id/);
  assert.match(worker, /limit\(env,"admin-event",12,10\)/);
  assert.match(adminSchema, /CREATE TABLE IF NOT EXISTS admin_events/);
  assert.match(adminSchema, /slot INTEGER NOT NULL DEFAULT 1 UNIQUE/);
  assert.match(multiOriginAdminSchema, /slot INTEGER NOT NULL DEFAULT 1 CHECK\(slot=1\)/);
  assert.match(multiOriginAdminSchema, /CREATE TABLE creator_passkeys/);
  assert.match(client, /adminCommand\(/);
});

test("admin event effects require trusted server delivery and honor target player IDs", () => {
  assert.match(worker, /admin-events-read:/);
  assert.match(worker, /admin-login:/);
  assert.match(worker, /admin-enroll:/);
  assert.match(worker, /DELETE FROM admin_events WHERE created_at</);
  assert.match(client, /adminEvents\(since=0\)/);
  assert.match(frontend, /target === state\.accountSlotId/);
});

test("every restored frontend abuse command is explicitly allowlisted by the Worker", () => {
  const ui = frontend.match(/const ALL_ADMIN_COMMANDS = \[([\s\S]*?)\];/);
  const server = worker.match(/const ADMIN_COMMANDS=new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(ui && server);
  const uiCommands = [...ui[1].matchAll(/"([^"]+)"/g)].map(x => x[1].toUpperCase()).sort();
  const serverCommands = [...server[1].matchAll(/"([^"]+)"/g)].map(x => x[1]).sort();
  assert.deepEqual(serverCommands, uiCommands);
  assert.doesNotMatch(frontend, /target === state\.accountSlotId \|\|\s*isVerifiedServerEvent/);
});


test("Creator passkey sessions can be revalidated and bind the anonymous player identity", () => {
  assert.match(worker, /\/api\/admin\/session/);
  assert.match(worker, /\/api\/admin\/identity/);
  assert.match(worker, /X-Player-Session/);
  assert.match(worker, /authToken\(playerToken,env\)/);
  assert.match(worker, /bind\("RainbowLord16",now,p\.player_id\)/);
  assert.match(client, /creatorSession\(\)/);
  assert.match(client, /claimCreatorIdentity\(\)/);
  assert.match(frontend, /restoreCreatorSession\(\)/);
});

test("Creator admin UI has SVG command icons, a defined chat helper, and complete clear-effects behavior", () => {
  assert.match(frontend, /function adminCommandIcon\(command\)/);
  assert.match(frontend, /adminCommandIcon\(c\)/);
  assert.match(frontend, /function appendLocalChatMessage\(/);
  assert.match(frontend, /type === "CLEAR"/);
  assert.match(frontend, /jumpscareOverlay/);
  assert.match(frontend, /adminFxOverlay/);
  assert.match(frontend, /creator-name-glow/);
  assert.match(frontend, /getDisplayLeaderboardEntries\(\)/);
  assert.match(frontend, /creatorMaxed/);
});


test("infinite Creator leaderboard stats are issued only for the passkey-bound Creator player", () => {
  assert.match(creatorStatsSchema, /ALTER TABLE creator_passkeys ADD COLUMN player_id TEXT REFERENCES players\(player_id\)/);
  assert.match(worker, /UPDATE creator_passkeys SET player_id=\? WHERE slot=1/);
  assert.match(worker, /FROM creator_passkeys c JOIN players p ON p\.player_id=c\.player_id/);
  assert.match(worker, /9007199254740991 AS quacks,9007199254740991 AS lifetime_quacks,9007199254740991 AS rebirths/);
  assert.match(worker, /1 AS creator/);
  assert.match(frontend, /isCreator: entry\.creator === 1 \|\| entry\.creator === true/);
  assert.match(frontend, /entry\.isCreator/);
  assert.match(frontend, /return "∞ MAX"/);
});

test("Creator game API returns capped maximum stats only for the passkey-bound player", () => {
  assert.match(worker, /async function isCreatorPlayer\(env,id\)/);
  assert.match(worker, /FROM creator_passkeys WHERE slot=1 AND player_id=\?/);
  assert.match(worker, /function creatorGame\(\)/);
  assert.match(worker, /if\(await isCreatorPlayer\(env,id\)\)return creatorGame\(\)/);
  assert.match(worker, /const creator=await isCreatorPlayer\(env,id\);\s*if\(creator\)\{/);
  assert.match(worker, /quacks:GAME_CAP,lifetimeQuacks:GAME_CAP,rebirths:GAME_CAP/);
  assert.match(worker, /clickPower:GAME_CAP,cps:GAME_CAP/);
  assert.match(worker, /creator:true/);
  assert.match(worker, /u\.pathname==="\/api\/game\/void-ascension"&&req\.method==="POST"/);
});


test("leaderboard exposes current verified Quacks separately from lifetime Quacks", () => {
  assert.match(worker, /COALESCE\(g\.quacks,0\) AS quacks,l\.lifetime_quacks/);
  assert.match(worker, /LEFT JOIN player_game_state g ON g\.player_id=l\.player_id/);
  assert.match(frontend, /quacks: Math\.max\(0, Number\(entry\.quacks\) \|\| 0\)/);
  assert.match(frontend, /Current Quacks/);
  assert.match(frontend, /Lifetime:/);
});


test("Creator command arsenal exposes 512 distinct intensity variants and validates 1-5000", () => {
  assert.match(worker, /const INTENSITY_COMMAND_MAX=5000/);
  assert.match(worker, /Array.from\(\{length:512\}/);
  assert.match(worker, /value<1\|\|value>INTENSITY_COMMAND_MAX/);
  assert.match(frontend, /ALL_ADMIN_COMMANDS\.push\(\.\.\.INTENSITY_COMMAND_FAMILIES\.flatMap/);
  assert.match(frontend, /adminIntensityInput/);
  assert.match(frontend, /Math\.min\(5000, Number\.parseInt\(evt\.arg, 10\) \|\| 100\)/);
});


test("Creator-only controls require a live server-verified passkey session", () => {
  assert.match(frontend, /async function requireCreatorSession\(silent = false\)/);
  assert.match(frontend, /window\.DuckQuackApi\.creatorSession\(\)/);
  assert.match(frontend, /async function adminMaxOutEverything\(silent = false\) \{\s*if \(!state\.isAdminAuthenticated \|\| !await requireCreatorSession\(silent\)\) return;/);
  assert.match(frontend, /async function triggerAdminCommand\(cmdType, customArg = ""\) \{\s*if \(!state\.isAdminAuthenticated \|\| !ADMIN_AUTH_BACKEND_ENABLED \|\| !await requireCreatorSession\(\)\) return;/);
  assert.match(frontend, /id="hudAdminBtn"/);
  assert.match(frontend, /id="giftPlazaButton"/);
  assert.match(frontend, /giftButton\.classList\.toggle\("hidden", !state\.isAdminAuthenticated\)/);
  assert.match(frontend, /This console is restricted to RainbowLord16/);
  assert.match(frontend, /async function sendPlayerGift\(targetSlotId, targetName, giftType, rawAmount, petName = ""\) \{\s*if \(!state\.isAdminAuthenticated \|\| !await requireCreatorSession\(\)\) return;/);
  assert.match(frontend, /Creator Quack Grant/);
});


test("Creator multi-resource gifts are passkey-authorized, idempotent, rate-limited, and ledger-backed", () => {
  assert.match(worker, /u\.pathname==="\/api\/admin\/gifts"&&req\.method==="POST"/);
  assert.match(worker, /getAdminSession\(req,env\)/);
  assert.match(worker, /creator-gift-send/);
  assert.match(worker, /Number\.isSafeInteger\(amount\)/);
  assert.match(worker, /new Set\(\["quacks","gems","feathers","shards","relics"\]\)/);
  assert.match(worker, /resource==="pet"&&pet/);
  assert.match(worker, /INSERT INTO creator_gift_items\(gift_id,actor_player_id,target_player_id,resource,amount,payload_json,created_at,applied\)/);
  assert.match(worker, /env\.DB\.batch\(\[/);
  assert.match(worker, /applied=0/);
  assert.match(worker, /SELECT gift_id AS giftId,actor_player_id AS actorPlayer/);
  assert.match(giftSchema, /gift_id TEXT PRIMARY KEY/);
  assert.match(giftSchema, /CHECK\(resource IN \('quacks','gems','feathers','shards','relics','pet'\)\)/);
  assert.match(client, /creatorGiftHistory\(\)/);
  assert.match(client, /creatorGift\(\{/);
  assert.match(frontend, /renderCreatorGiftConsole\(\)/);
  assert.match(frontend, /Creator Quack Grant/);
  assert.match(frontend, /value="gems"/);
  assert.match(frontend, /value="pet"/);
  assert.match(frontend, /refreshCreatorGiftNotifications\(\)/);
  assert.match(worker, /u\.pathname==="\/api\/me\/gifts"&&req\.method==="GET"/);
});


test("rebirth and Void Ascension rewards are applied only from validated server progression responses", () => {
  assert.match(frontend, /function applyAuthoritativeProgression\(game\)/);
  assert.match(frontend, /await window\.DuckQuackApi\.gameRebirth\(\)/);
  assert.match(frontend, /await window\.DuckQuackApi\.gameVoidAscension\(\)/);
  assert.match(frontend, /The game is still connecting/);
  assert.match(client, /gameVoidAscension\(\)\{return call\("\/api\/game\/void-ascension"/);
  const rebirth = frontend.slice(frontend.indexOf("async function doRebirth()"), frontend.indexOf("function redeemPromoCode()"));
  assert.doesNotMatch(rebirth, /state\.skillPoints\+\+|state\.feathers\s*\+=|state\.shards\s*\+=|state\.voidAscensions\+\+/);
  assert.match(rebirth, /applyAuthoritativeProgression\(result\.game\)/);
});


test("economy rewards and purchases are routed through the idempotent Worker transaction adapter", () => {
  assert.match(client, /gameEconomy\(action,payload=\{\}\).*\/api\/game\/economy/);
  for (const action of ["hatch-egg", "redeem-promo", "arcade-bread", "spin-wheel", "select-world", "buy-skin", "buy-hat", "buy-visor", "upgrade-skill", "brew-potion", "excavate"]) {
    assert.ok(frontend.includes('"'+action+'"'), "missing Worker economy action: "+action);
  }
  assert.match(frontend, /function applyAuthoritativeEconomy\(result\)/);
  assert.match(frontend, /The game is still connecting\. Check your internet and try again in a moment\. No reward was applied/);
  assert.doesNotMatch(frontend, /const roll = Math\.random\(\);[\s\S]{0,300}state\.pets\.push/);
  assert.doesNotMatch(frontend, /state\.gems \+= gemGain/);
  assert.match(frontend, /async function redeemPromoCode\(\)/);
  assert.match(frontend, /async function claimArcadeBread\(\)/);
  assert.match(frontend, /async function spinPrizeWheel\(\)/);
});

test("prize wheel rewards are server-authoritative, idempotent, and Creator showcase spins cannot mint balances", () => {
  const spinStart = worker.indexOf('}else if(action==="spin-wheel"){');
  const spinEnd = worker.indexOf('}else if(action==="select-world"){', spinStart);
  assert.ok(spinStart >= 0 && spinEnd > spinStart);
  const spin = worker.slice(spinStart, spinEnd);
  assert.match(spin, /const isCreatorFree=Boolean\(body\.creatorFreeSpin\)&&creator/);
  assert.match(spin, /if\(!isCreatorFree\)requireFunds\("gems",100,"Gems"\)/);
  assert.match(spin, /const prizeIndex=randomInt\(6\)/);
  assert.match(worker, /if\(action==="spin-wheel"\)outcome\.prizeIndex=randomInt\(6\)/);
  assert.match(worker, /INSERT INTO game_transactions\(request_id,player_id,action,outcome_json,created_at,applied\)/);
  assert.match(client, /requestId:payload\.requestId\|\|crypto\.randomUUID\(\)/);
  assert.match(frontend, /async function spinPrizeWheel\(\)/);
  assert.match(frontend, /spinWheelButton/);
  assert.match(frontend, /dqPendingWheelSpinV1/);
  assert.match(frontend, /applyAuthoritativeEconomy\(result\)/);
  assert.doesNotMatch(frontend, /Math\.random\(\)[\s\S]{0,180}prizeIndex/);
});

test("Duck Voice Studio keeps speech preferences local and leaves the server economy untouched", () => {
  assert.match(frontend, /const AUDIO_PREF_KEY = "dqAudioStudioV1"/);
  assert.match(frontend, /const QUACK_STYLES/);
  assert.match(frontend, /function speakDuckVoice\(message,duckIndex=0\)/);
  assert.match(frontend, /window\.speechSynthesis\.speak\(u\)/);
  assert.match(frontend, /function buildAudioStudioMarkup\(\)/);
  assert.match(frontend, /setDuckAudioPref/);
  assert.doesNotMatch(client, /dqAudioStudioV1|speechPitch|voiceURI/);
  assert.match(frontend, /if \(Math\.random\(\) < 0\.055\) speakDuckVoice/);
});

test("weather drops are clickable and server-authoritative with per-player event claim limits", () => {
  assert.ok(frontend.includes('function renderAdminWeatherEvent(kind, intensity = 100, eventId = "")'));
  assert.ok(frontend.includes("data-weather-drop"));
  assert.ok(frontend.includes('requireEconomyApi("weather-collect"'));
  assert.ok(frontend.includes("applyAuthoritativeEconomy(result)"));
  assert.ok(worker.includes('"weather-collect"'));
  assert.ok(worker.includes("weather_event_claims"));
  assert.ok(worker.includes("all 8 drops from this event"));
  assert.ok(worker.includes("claim_token"));
});


test("frontend no longer mints Quacks, passive income, wheel prizes, or Creator max-out locally", () => {
  const click = frontend.slice(frontend.indexOf("async function performDuckQuack"), frontend.indexOf("function startHoldQuack"));
  assert.match(click, /await window\.DuckQuackApi\.gameClick\(\)/);
  assert.doesNotMatch(click, /state\.quacks\s*\+=|state\.lifetimeQuacks\s*\+=/);
  const timer = frontend.slice(frontend.indexOf("setInterval(() => {", frontend.indexOf("connectGlobalMqttSync();")), frontend.indexOf("}, 1000);", frontend.indexOf("connectGlobalMqttSync();")));
  assert.doesNotMatch(timer, /state\.quacks\s*\+=|state\.lifetimeQuacks\s*\+=/);
  assert.doesNotMatch(frontend, /const WHEEL_PRIZES = \[[\s\S]{0,900}apply:/);
  const maxOut = frontend.slice(frontend.indexOf("async function adminMaxOutEverything"), frontend.indexOf("async function triggerAdminCommand"));
  assert.doesNotMatch(maxOut, /state\.(quacks|gems|rebirths|voidAscensions|feathers|shards|relics|skillPoints)\s*=/);
  assert.match(frontend, /Choir performance is cosmetic/);
  assert.match(frontend, /async function toggleEquipPet\(petId\)/);
  assert.match(frontend, /requireEconomyApi\("equip-pet"/);
});


test("D1 owns all player economy balances, inventory, progression rewards and transaction idempotency", () => {
  for (const column of ["gems", "feathers", "shards", "relics", "skill_points", "void_ascensions", "eggs_hatched", "digs_done", "skills_json", "potions_json", "pets_json", "equipped_pet_ids_json", "unlocked_worlds_json", "unlocked_skins_json", "unlocked_hats_json", "unlocked_visors_json", "redeemed_codes_json", "current_world", "version"]) {
    assert.match(economySchema, new RegExp("ADD COLUMN " + column + "\\b"));
  }
  assert.match(economySchema, /CREATE TABLE IF NOT EXISTS game_transactions/);
  assert.match(economySchema, /request_id TEXT PRIMARY KEY/);
  assert.match(economySchema, /applied INTEGER NOT NULL DEFAULT 0/);
  assert.match(worker, /async function gameEconomyApi\(req,env,id\)/);
  assert.match(worker, /INSERT INTO game_transactions\(request_id,player_id,action,outcome_json,created_at,applied\)/);
  assert.match(worker, /version=version\+1,updated_at=\? WHERE player_id=\? AND version=\?/);
  assert.match(worker, /DELETE FROM game_transactions WHERE request_id=\? AND player_id=\? AND applied=0/);
  assert.match(worker, /SELECT player_id,action,outcome_json,applied FROM game_transactions WHERE request_id=\?/);
});

test("Worker validates all economy actions and performs rewards, purchases and inventory rolls server-side", () => {
  for (const action of ["hatch-egg", "redeem-promo", "arcade-bread", "spin-wheel", "select-world", "buy-skin", "buy-hat", "buy-visor", "equip-pet", "upgrade-skill", "brew-potion", "excavate"]) {
    assert.ok(worker.includes('"'+action+'"'), "missing Worker action "+action);
  }
  assert.match(worker, /crypto\.getRandomValues\(b\)/);
  assert.match(worker, /PROMO_REWARDS/);
  assert.match(worker, /EGG_CATALOG/);
  assert.match(worker, /You need 10 server-verified Rebirths for Void Ascension/);
  assert.match(worker, /skill_points=skill_points\+1/);
  assert.match(worker, /feathers=MIN\(feathers\+\?/);
  assert.match(client, /gameVoidAscension\(\)/);
  assert.match(client, /gameEconomy\(action,payload=\{\}\)/);
});

test("game state returns server-owned economy and inventory fields", () => {
  assert.match(worker, /gems:Number\(fresh\.gems\)\|\|0/);
  assert.match(worker, /pets:freshPets,equippedPetIds:freshEquipped/);
  assert.match(worker, /unlockedWorlds:parseGameJson/);
  assert.match(worker, /redeemedCodes:parseGameJson/);
  assert.match(frontend, /applyAuthoritativeEconomy\(ownState\)/);
});


test("click critical hits, gem drops, passive income and potion expiry are server-calculated", () => {
  assert.match(worker, /isCrit=randomInt\(10000\)/);
  assert.match(worker, /gemChance=Math\.min\(0\.95/);
  assert.match(worker, /gems=MIN\(gems\+\?,\?\)/);
  assert.match(worker, /potions_json=\?,last_accrual/);
  assert.match(worker, /freshBaseClick\*\(1\+\(Number\(freshSkills\.clickMult\)/);
  assert.match(frontend, /result\.isCrit/);
  assert.match(frontend, /Potion durations are decremented by the Worker/);
  assert.doesNotMatch(frontend, /state\.gems\s*\+=|state\.quacks\s*\+=|state\.lifetimeQuacks\s*\+=/);
});
