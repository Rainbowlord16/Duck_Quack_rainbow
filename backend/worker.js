const SESSION_TTL_SECONDS=2592000;
const USERNAME_RE=/^[\p{L}\p{N}_ -]{2,22}$/u;
const RESERVED=new Set(["creator","admin","administrator","system","moderator","rainbowlord","rainbowlord16"]);
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const encode=b=>{let s="";for(const x of b)s+=String.fromCharCode(x);return btoa(s);};
const encodeUrl=b=>{let s="";for(const x of b)s+=String.fromCharCode(x);return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");};
const decode=s=>{const b=atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4));return Uint8Array.from(b,c=>c.charCodeAt(0));};
const random=n=>{const b=new Uint8Array(n);crypto.getRandomValues(b);return encodeUrl(b);};
const hash=async s=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,"0")).join("");
const ip=r=>r.headers.get("CF-Connecting-IP")||"unknown";
async function readJson(req,maxBytes=4096){const len=Number(req.headers.get("Content-Length")||0);if(len>maxBytes)throw new Error("body-too-large");const reader=req.body?.getReader();if(!reader)return {};const chunks=[];let size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw new Error("body-too-large");}chunks.push(value);}const all=new Uint8Array(size);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength;}return JSON.parse(new TextDecoder().decode(all));}
async function limit(env,key,max,seconds){const id=env.RATE_LIMITER.idFromName(key);const r=await env.RATE_LIMITER.get(id).fetch("https://limit/check",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({max,seconds})});return r.ok;}
function username(v){if(typeof v!=="string")return null;const n=v.normalize("NFKC").trim().replace(/\s+/g," ");return USERNAME_RE.test(n)&&!RESERVED.has(n.toLowerCase())?n:null;}
async function authToken(t,env){if(!t||t.length>200)return null;const row=await env.DB.prepare("SELECT p.player_id,p.username,p.banned,s.expires_at FROM sessions s JOIN players p ON p.player_id=s.player_id WHERE s.token_hash=?").bind(await hash(t)).first();return row&&!row.banned&&row.expires_at>=Math.floor(Date.now()/1000)?row:null;}
async function auth(req,env){const t=(req.headers.get("Authorization")||"").replace(/^Bearer /,"");return authToken(t,env);}
async function session(env,id){const token=random(32),now=Math.floor(Date.now()/1000);await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now).run();await env.DB.prepare("INSERT INTO sessions(token_hash,player_id,created_at,expires_at) VALUES(?,?,?,?)").bind(await hash(token),id,now,now+SESSION_TTL_SECONDS).run();return{token,expiresAt:now+SESSION_TTL_SECONDS};}
function cors(req,env){const origin=req.headers.get("Origin")||"",allowed=(env.FRONTEND_ORIGIN||"").split(",").map(x=>x.trim());const h={"Vary":"Origin","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type,Authorization,X-Creator-Enrollment-Secret,X-Player-Session","Access-Control-Max-Age":"86400"};if(allowed.includes(origin))h["Access-Control-Allow-Origin"]=origin;return h;}
async function bootstrap(req,env){if(!await limit(env,"new:"+ip(req),8,3600))return reply({error:"Too many new sessions. Try again later."},429);const id="PLY-"+[...crypto.getRandomValues(new Uint8Array(8))].map(x=>x.toString(16).padStart(2,"0")).join("").toUpperCase(),key=random(32),now=Math.floor(Date.now()/1000),name="DuckGuest_"+id.slice(-4);await env.DB.prepare("INSERT INTO players(player_id,username,recovery_hash,created_at,updated_at) VALUES(?,?,?,?,?)").bind(id,name,await hash(key),now,now).run();await env.DB.prepare("INSERT INTO leaderboard(player_id,username,lifetime_quacks,rebirths,updated_at) VALUES(?,?,0,0,?)").bind(id,name,now).run();const s=await session(env,id),recoveryCode=encode(new TextEncoder().encode(JSON.stringify({v:1,id,key})));return reply({player:{id,username:name},session:s,recoveryCode},201);}
async function recover(req,env){if(!await limit(env,"recover:"+ip(req),10,3600))return reply({error:"Too many recovery attempts. Try later."},429);const b=await readJson(req,3072).catch(()=>null);if(typeof b?.recoveryCode!=="string"||b.recoveryCode.length>2048)return reply({error:"Invalid recovery code."},400);let p;try{p=JSON.parse(new TextDecoder().decode(decode(b.recoveryCode)));}catch{return reply({error:"Invalid recovery code."},400);}if(p?.v!==1||!/^PLY-[A-F0-9]{16}$/.test(p.id||"")||!/^[A-Za-z0-9_-]{43}$/.test(p.key||""))return reply({error:"Invalid recovery code."},400);const row=await env.DB.prepare("SELECT username,recovery_hash,banned FROM players WHERE player_id=?").bind(p.id).first();const a=await hash(p.key),z=row?.recovery_hash||"0".repeat(64);let diff=0;for(let i=0;i<64;i++)diff|=a.charCodeAt(i)^z.charCodeAt(i);if(!row||row.banned||diff!==0)return reply({error:"Recovery code not accepted."},401);return reply({player:{id:p.id,username:row.username},session:await session(env,p.id)});}

const GAME_UPGRADES={
 beak:{base:15,growth:1.15,val:2,type:"click"},
 crumbs:{base:45,growth:1.16,val:3,type:"cps"},
 megaphone:{base:260,growth:1.17,val:12,type:"click"},
 feeder:{base:900,growth:1.18,val:28,type:"cps"},
 vocal:{base:4200,growth:1.19,val:85,type:"click"},
 bakery:{base:18500,growth:1.20,val:240,type:"cps"},
 echo:{base:95000,growth:1.21,val:750,type:"click"},
 fleet:{base:480000,growth:1.22,val:2400,type:"cps"}
};
const GAME_CAP=9007199254740991;
const safeInt=n=>Math.max(0,Math.min(GAME_CAP,Math.floor(Number.isFinite(n)?n:0)));
async function isCreatorPlayer(env,id){
 const row=await env.DB.prepare("SELECT 1 AS creator FROM creator_passkeys WHERE slot=1 AND player_id=? LIMIT 1").bind(id).first();
 return Boolean(row);
}
function parseGameJson(value,fallback){try{const parsed=JSON.parse(value);return parsed&&typeof parsed==="object"?parsed:fallback;}catch{return fallback;}}
const WORLD_MULTS=[1,2,4,8,16,32,64,130,260,550,1100,2400,5000,11000,24000,52000,115000,250000,550000,1200000,3000000];
const WORLD_COSTS=[0,2500,25000,180000,1500000,14000000,120000000,1100000000,9500000000,85000000000,750000000000,6500000000000,55000000000000,480000000000000,4200000000000000,4800000000000000,5400000000000000,6000000000000000,6600000000000000,7200000000000000,8000000000000000];
const WEATHER_MULTS=[1,1.5,2,2.5,3.5];
const EGG_CATALOG={
 basic:{cost:100,currency:"quacks",pets:[{name:"Pond Duckling",mult:1.15,color:"#facc15",rarity:"Common"},{name:"Blue Mallard",mult:1.35,color:"#38bdf8",rarity:"Uncommon"},{name:"Rubber Ducky",mult:1.65,color:"#fb923c",rarity:"Rare"}]},
 cyber:{cost:250,currency:"gems",pets:[{name:"Holo Duck",mult:2.5,color:"#22d3ee",rarity:"Rare"},{name:"Mecha Goose",mult:4.5,color:"#a855f7",rarity:"Epic"},{name:"Glitch Phoenix",mult:9,color:"#f43f5e",rarity:"Legendary"}]},
 void:{cost:5000,currency:"gems",pets:[{name:"Astral Swan",mult:18,color:"#818cf8",rarity:"Epic"},{name:"Void Seraph",mult:35,color:"#c084fc",rarity:"Mythic"},{name:"Chronos Dragon",mult:65,color:"#fbbf24",rarity:"Secret"}]}
};
const PROMO_REWARDS={
 QUACK2026:{gems:500,quacks:10000},DUCKLORD:{gems:1500,feathers:25},RAINBOW16:{gems:5000,shards:50},
 MEGABREAD:{quacks:250000,gems:800},VOIDDUCK:{shards:120,relics:15},OMNIVERSE:{gems:12000,feathers:100}
};
for(let i=1;i<=100;i++){const code="POND2026"+String(i).padStart(3,"0");PROMO_REWARDS[code]=i%10===0?{gems:2500,feathers:25,shards:10}:{gems:250+(i%5)*100,quacks:5000*i};}
const SKIN_CATALOG={classic:{cost:0},cyber:{cost:500},golden:{cost:2500},void:{cost:10000},emerald:{cost:25000},rainbow_creator:{cost:0,creator:true},obsidian_creator:{cost:0,creator:true},supernova_creator:{cost:0,creator:true}};
const HAT_CATALOG={none:{cost:0},crown:{cost:300},wizard:{cost:1200},halo:{cost:0,creator:true}};
const VISOR_CATALOG={none:{cost:0},shades:{cost:250},cyber_visor:{cost:1500},laser_eyes:{cost:0,creator:true}};
function randomInt(max){const b=new Uint32Array(1);crypto.getRandomValues(b);return b[0]%max;}
function creatorGame(){
 const upgrades=Object.fromEntries(Object.keys(GAME_UPGRADES).map(key=>[key,100000]));
 const pets=[{id:"creator_pet_1",name:"RainbowLord Omniverse Dragon",mult:999999,level:999,color:"#ec4899",rarity:"CREATOR"},{id:"creator_pet_2",name:"Celestial Eclipse Phoenix",mult:999999,level:999,color:"#38bdf8",rarity:"CREATOR"},{id:"creator_pet_3",name:"Abyssal Void Seraph",mult:999999,level:999,color:"#facc15",rarity:"CREATOR"}];
 return {quacks:GAME_CAP,lifetimeQuacks:GAME_CAP,rebirths:GAME_CAP,upgrades,upgradesJson:JSON.stringify(upgrades),clickPower:GAME_CAP,cps:GAME_CAP,
 gems:GAME_CAP,feathers:GAME_CAP,shards:GAME_CAP,relics:GAME_CAP,skillPoints:GAME_CAP,voidAscensions:GAME_CAP,eggsHatched:GAME_CAP,digsDone:GAME_CAP,
 skills:{clickMult:100,cpsMult:100,critChance:100,gemFind:100},potions:{quack2x:999999,gem2x:999999},pets,equippedPetIds:pets.map(p=>p.id),
 unlockedWorlds:WORLD_MULTS.map((_,i)=>i+1),unlockedSkins:Object.keys(SKIN_CATALOG),unlockedHats:Object.keys(HAT_CATALOG),unlockedVisors:Object.keys(VISOR_CATALOG),
 redeemedCodes:Object.keys(PROMO_REWARDS),currentWorld:21,skin:"rainbow_creator",hat:"halo",visor:"laser_eyes",arcadeClaimedAt:0,version:0,creator:true};
}
async function loadGame(env,id){
 if(await isCreatorPlayer(env,id))return creatorGame();
 const now=Math.floor(Date.now()/1000);
 await env.DB.prepare("INSERT OR IGNORE INTO player_game_state(player_id,quacks,lifetime_quacks,rebirths,upgrades_json,last_accrual,updated_at) VALUES(?,0,0,0,'{}',?,?)").bind(id,now,now).run();
 let g=await env.DB.prepare("SELECT * FROM player_game_state WHERE player_id=?").bind(id).first();
 let upgrades={};try{upgrades=JSON.parse(g.upgrades_json||"{}");}catch{}
 const levels={};for(const [k,v] of Object.entries(GAME_UPGRADES))levels[k]=Math.max(0,Math.min(100000,Math.floor(Number(upgrades[k])||0)));
 const skills=parseGameJson(g.skills_json,{clickMult:0,cpsMult:0,critChance:0,gemFind:0});
 const potions=parseGameJson(g.potions_json,{quack2x:0,gem2x:0});
 const pets=parseGameJson(g.pets_json,[]),equipped=parseGameJson(g.equipped_pet_ids_json,[]);
 const unlockedWorlds=parseGameJson(g.unlocked_worlds_json,[1]);
 const currentWorld=Math.max(1,Math.min(21,Number(g.current_world)||1));
 const petMult=equipped.reduce((n,pid)=>{const pet=pets.find(p=>p.id===pid);return n+(pet?Math.max(0,(Number(pet.mult)-1)*(1+(Number(pet.level||1)-1)*0.25)):0);},1);
 const slot=Math.floor(now/45)%WEATHER_MULTS.length,weather=WEATHER_MULTS[slot];
 const totalMult=WORLD_MULTS[currentWorld-1]*petMult*(1+(Number(g.rebirths)||0)*0.5+(Number(g.void_ascensions)||0)*5)*weather*(Number(potions.quack2x)>0?2:1);
 const elapsed=Math.max(0,Math.min(30,now-Number(g.last_accrual||now)));
 const baseCps=Object.entries(GAME_UPGRADES).reduce((n,[k,v])=>n+(v.type==="cps"?levels[k]*v.val:0),0);
 const cps=safeInt(Math.floor(baseCps*(1+(Number(skills.cpsMult)||0)*0.25)*totalMult));
 const earned=safeInt(cps*elapsed),oldLast=Number(g.last_accrual||now);
 const decayedPotions={...potions};
 decayedPotions.quack2x=Math.max(0,(Number(potions.quack2x)||0)-elapsed);
 decayedPotions.gem2x=Math.max(0,(Number(potions.gem2x)||0)-elapsed);
 await env.DB.prepare("UPDATE player_game_state SET quacks=MIN(quacks+?,?),lifetime_quacks=MIN(lifetime_quacks+?,?),potions_json=?,last_accrual=?,updated_at=?,version=version+1 WHERE player_id=? AND last_accrual=?").bind(earned,GAME_CAP,earned,GAME_CAP,JSON.stringify(decayedPotions),now,now,id,oldLast).run();
 const fresh=await env.DB.prepare("SELECT * FROM player_game_state WHERE player_id=?").bind(id).first();
 let freshUpgrades={};try{freshUpgrades=JSON.parse(fresh.upgrades_json||"{}");}catch{}
 const freshLevels={};for(const k of Object.keys(GAME_UPGRADES))freshLevels[k]=Math.max(0,Math.min(100000,Math.floor(Number(freshUpgrades[k])||0)));
 const freshSkills=parseGameJson(fresh.skills_json,{clickMult:0,cpsMult:0,critChance:0,gemFind:0});
 const freshPotions=parseGameJson(fresh.potions_json,{quack2x:0,gem2x:0});
 const freshPets=parseGameJson(fresh.pets_json,[]),freshEquipped=parseGameJson(fresh.equipped_pet_ids_json,[]);
 const freshWorld=Math.max(1,Math.min(21,Number(fresh.current_world)||1));
 const freshPetMult=freshEquipped.reduce((n,pid)=>{const pet=freshPets.find(p=>p.id===pid);return n+(pet?Math.max(0,(Number(pet.mult)-1)*(1+(Number(pet.level||1)-1)*0.25)):0);},1);
 const freshTotal=WORLD_MULTS[freshWorld-1]*freshPetMult*(1+(Number(fresh.rebirths)||0)*0.5+(Number(fresh.void_ascensions)||0)*5)*weather*(Number(freshPotions.quack2x)>0?2:1);
 const freshBaseCps=Object.entries(GAME_UPGRADES).reduce((n,[k,v])=>n+(v.type==="cps"?freshLevels[k]*v.val:0),0);
 const freshBaseClick=1+Object.entries(GAME_UPGRADES).reduce((n,[k,v])=>n+(v.type==="click"?freshLevels[k]*v.val:0),0);
 if(earned>0)await env.DB.prepare("UPDATE leaderboard SET lifetime_quacks=(SELECT lifetime_quacks FROM player_game_state WHERE player_id=?),rebirths=(SELECT rebirths FROM player_game_state WHERE player_id=?),updated_at=? WHERE player_id=?").bind(id,id,now,id).run();
 return {quacks:Number(fresh.quacks),lifetimeQuacks:Number(fresh.lifetime_quacks),rebirths:Number(fresh.rebirths)||0,upgrades:freshLevels,upgradesJson:fresh.upgrades_json,
 clickPower:safeInt(Math.floor(freshBaseClick*(1+(Number(freshSkills.clickMult)||0)*0.2)*freshTotal)),
 cps:safeInt(Math.floor(freshBaseCps*(1+(Number(freshSkills.cpsMult)||0)*0.25)*freshTotal)),
 gems:Number(fresh.gems)||0,feathers:Number(fresh.feathers)||0,shards:Number(fresh.shards)||0,relics:Number(fresh.relics)||0,skillPoints:Number(fresh.skill_points)||0,voidAscensions:Number(fresh.void_ascensions)||0,
 eggsHatched:Number(fresh.eggs_hatched)||0,digsDone:Number(fresh.digs_done)||0,skills:freshSkills,potions:freshPotions,pets:freshPets,equippedPetIds:freshEquipped,
 unlockedWorlds:parseGameJson(fresh.unlocked_worlds_json,[1]),unlockedSkins:parseGameJson(fresh.unlocked_skins_json,["classic"]),unlockedHats:parseGameJson(fresh.unlocked_hats_json,["none"]),
 unlockedVisors:parseGameJson(fresh.unlocked_visors_json,["none"]),redeemedCodes:parseGameJson(fresh.redeemed_codes_json,[]),currentWorld:freshWorld,
 skin:fresh.skin||"classic",hat:fresh.hat||"none",visor:fresh.visor||"none",arcadeClaimedAt:Number(fresh.arcade_claimed_at)||0,version:Number(fresh.version)||0};
}
async function gameEconomyApi(req,env,id){
 const body=await readJson(req,2048).catch(()=>null);
 const action=String(body?.action||"");
 const requestId=String(body?.requestId||"");
 const allowed=new Set(["hatch-egg","redeem-promo","arcade-bread","spin-wheel","select-world","buy-skin","buy-hat","buy-visor","equip-pet","upgrade-skill","brew-potion","excavate","weather-collect"]);
 if(!allowed.has(action))return reply({error:"Unknown economy action."},400);
 if(!/^[A-Za-z0-9_-]{16,80}$/.test(requestId))return reply({error:"A valid transaction request ID is required."},400);
 const creator=await isCreatorPlayer(env,id);
 if(action==="weather-collect"){
  const eventId=String(body.eventId||""),dropId=Number(body.dropId);
  if(!/^[A-Za-z0-9_-]{12,64}$/.test(eventId)||!Number.isInteger(dropId)||dropId<0||dropId>55)return reply({error:"Invalid weather collectible."},400);
  if(creator)return reply({game:creatorGame(),weatherReward:{resource:"showcase",amount:0,message:"Creator showcase collectible captured!"}});
  if(!await limit(env,"weather-collect:"+id,6,10))return reply({error:"Weather collection cooldown. Catch the next drops!"},429);
  const now=Math.floor(Date.now()/1000);
  const event=await env.DB.prepare("SELECT event_id,type,target_player_id,created_at FROM admin_events WHERE event_id=? AND type IN ('SET_WEATHER_BREAD','SET_WEATHER_GEM','SET_WEATHER_CYBER','SET_WEATHER_VOID','RAIN_BREAD','RAIN_GEMS','RAINBOW_STORM','MEGA_STORM') AND created_at>=? AND (target_player_id IS NULL OR target_player_id=?)").bind(eventId,now-60,id).first();
  if(!event)return reply({error:"That weather event has ended. Catch a fresh drop!"},409);
  const claimed=await env.DB.prepare("SELECT COUNT(*) AS total FROM weather_event_claims WHERE event_id=? AND player_id=?").bind(eventId,id).first();
  if(Number(claimed?.total||0)>=8)return reply({error:"You've collected all 8 drops from this event!"},409);
  const priorClaim=await env.DB.prepare("SELECT 1 AS found FROM weather_event_claims WHERE event_id=? AND player_id=? AND drop_id=?").bind(eventId,id,dropId).first();
  if(priorClaim)return reply({error:"You already collected that drop."},409);
 }
 if(creator){
  const game=creatorGame(),outcome={};
  if(action==="redeem-promo"){
   const code=String(body.code||"").trim().toUpperCase(),reward=PROMO_REWARDS[code];
   if(!reward)return reply({error:"Invalid promo code. Check the spelling and try again."},400);
   return reply({error:"Creator accounts already have maximum resources. Promo codes are redeemable on regular player accounts."},409);
  }
  if(action==="spin-wheel")outcome.prizeIndex=randomInt(6);
  if(action==="hatch-egg"){
   const tier=EGG_CATALOG[String(body.tierId||"")];if(!tier)return reply({error:"Unknown egg tier."},400);
   const pick=tier.pets[randomInt(tier.pets.length)],pet={id:"creator_pet_"+random(8),...pick,level:1};
   game.pets.push(pet);outcome.pet=pet;
  }
  if(action==="select-world"){const idValue=Number(body.worldId);if(!Number.isInteger(idValue)||idValue<1||idValue>21)return reply({error:"Unknown world."},400);game.currentWorld=idValue;}
  if(action==="buy-skin"){if(!SKIN_CATALOG[String(body.skinId||"")])return reply({error:"Unknown skin."},400);game.skin=String(body.skinId);}
  if(action==="buy-hat"){if(!HAT_CATALOG[String(body.hatId||"")])return reply({error:"Unknown hat."},400);game.hat=String(body.hatId);}
  if(action==="buy-visor"){if(!VISOR_CATALOG[String(body.visorId||"")])return reply({error:"Unknown visor."},400);game.visor=String(body.visorId);}
  if(action==="equip-pet"){
   const petId=String(body.petId||"");if(!game.pets.some(p=>p.id===petId))return reply({error:"Pet not found."},404);
   const at=game.equippedPetIds.indexOf(petId);if(at>=0)game.equippedPetIds.splice(at,1);else if(game.equippedPetIds.length<3)game.equippedPetIds.push(petId);else return reply({error:"You can equip up to three pets."},409);
  }
  return reply({game,...outcome});
 }
 const prior=await env.DB.prepare("SELECT player_id,action,outcome_json,applied FROM game_transactions WHERE request_id=?").bind(requestId).first();
 if(prior){
  if(prior.player_id!==id||prior.action!==action)return reply({error:"Transaction request ID was already used."},409);
  if(!prior.applied)return reply({error:"Transaction is still processing. Retry shortly with the same request ID."},409);
  const game=await loadGame(env,id);
  return reply({game,...parseGameJson(prior.outcome_json,{})});
 }
 const max=action==="arcade-bread"?1:action==="spin-wheel"?5:action==="hatch-egg"?8:10;
 const seconds=action==="arcade-bread"?60:10;
 if(!await limit(env,"game-economy:"+id+":"+action,max,seconds))return reply({error:"That game action is temporarily rate limited."},429);
 const game=await loadGame(env,id),next={...game};
 next.skills={...game.skills};next.potions={...game.potions};next.pets=game.pets.map(p=>({...p}));
 next.equippedPetIds=game.equippedPetIds.slice();next.unlockedWorlds=game.unlockedWorlds.slice();
 next.unlockedSkins=game.unlockedSkins.slice();next.unlockedHats=game.unlockedHats.slice();next.unlockedVisors=game.unlockedVisors.slice();next.redeemedCodes=game.redeemedCodes.slice();
 const outcome={};let error="";
 const requireFunds=(field,amount,label)=>{if(Number(next[field])<amount)error="Not enough server-verified "+label+".";else next[field]-=amount;};
 if(action==="hatch-egg"){
  const tier=EGG_CATALOG[String(body.tierId||"")];if(!tier)return reply({error:"Unknown egg tier."},400);
  requireFunds(tier.currency,tier.cost,tier.currency==="quacks"?"Quacks":"Gems");
  if(!error){const roll=randomInt(100),index=roll<62?0:roll<90?1:2,p=tier.pets[index],pet={id:"pet_"+random(12),...p,level:1};next.pets.push(pet);next.eggsHatched++;if(next.equippedPetIds.length<3)next.equippedPetIds.push(pet.id);outcome.pet=pet;}
 }else if(action==="redeem-promo"){
  const code=String(body.code||"").trim().toUpperCase(),reward=PROMO_REWARDS[code];
  if(!reward)return reply({error:"Invalid promo code."},400);
  if(next.redeemedCodes.includes(code))return reply({error:"Promo code already redeemed."},409);
  next.redeemedCodes.push(code);
  for(const key of ["quacks","gems","feathers","shards","relics"])if(reward[key])next[key]=safeInt(Number(next[key]||0)+reward[key]);
  outcome.message="Redeemed "+code+" successfully!";outcome.reward=reward;
 }else if(action==="arcade-bread"){
  const now=Math.floor(Date.now()/1000);
  if(now-Number(game.arcadeClaimedAt||0)<60)return reply({error:"Golden Loaf can be claimed once per minute."},429);
  const reward=Math.max(500,Math.min(GAME_CAP,Number(game.clickPower)||1)*25);
  next.quacks=safeInt(next.quacks+reward);next.lifetimeQuacks=safeInt(next.lifetimeQuacks+reward);next.gems=safeInt(next.gems+25);next.arcadeClaimedAt=now;
  outcome.message="Golden Loaf claimed: +"+reward+" Quacks and +25 Gems!";
 }else if(action==="spin-wheel"){
  const isCreatorFree=Boolean(body.creatorFreeSpin)&&creator;
  if(!isCreatorFree)requireFunds("gems",100,"Gems");
  if(!error){
   const prizeIndex=randomInt(6);outcome.prizeIndex=prizeIndex;
   if(prizeIndex===0)next.gems=safeInt(next.gems+5000);
   if(prizeIndex===1){const reward=Math.max(2500,Math.min(GAME_CAP,Number(game.clickPower)||1)*100);next.quacks=safeInt(next.quacks+reward);next.lifetimeQuacks=safeInt(next.lifetimeQuacks+reward);}
   if(prizeIndex===2)next.feathers=safeInt(next.feathers+50);
   if(prizeIndex===3)next.shards=safeInt(next.shards+100);
   if(prizeIndex===4)outcome.fever=true;
   if(prizeIndex===5)next.gems=safeInt(next.gems+25000);
  }
 }else if(action==="select-world"){
  const worldId=Number(body.worldId);
  if(!Number.isInteger(worldId)||worldId<1||worldId>21)return reply({error:"Unknown world."},400);
  if(!next.unlockedWorlds.includes(worldId)){
   requireFunds("quacks",WORLD_COSTS[worldId-1],"Quacks");
   if(!error)next.unlockedWorlds.push(worldId);
  }
  if(!error)next.currentWorld=worldId;
 }else if(action==="buy-skin"){
  const skinId=String(body.skinId||""),item=SKIN_CATALOG[skinId];if(!item)return reply({error:"Unknown skin."},400);
  if(item.creator&&!creator)return reply({error:"Creator skin is reserved for the verified Creator."},403);
  if(!next.unlockedSkins.includes(skinId)){requireFunds("gems",item.cost,"Gems");if(!error)next.unlockedSkins.push(skinId);}
  if(!error)next.skin=skinId;
 }else if(action==="buy-hat"){
  const hatId=String(body.hatId||""),item=HAT_CATALOG[hatId];if(!item)return reply({error:"Unknown hat."},400);
  if(item.creator&&!creator)return reply({error:"Creator hat is reserved for the verified Creator."},403);
  if(!next.unlockedHats.includes(hatId)){requireFunds("gems",item.cost,"Gems");if(!error)next.unlockedHats.push(hatId);}
  if(!error)next.hat=hatId;
 }else if(action==="buy-visor"){
  const visorId=String(body.visorId||""),item=VISOR_CATALOG[visorId];if(!item)return reply({error:"Unknown visor."},400);
  if(item.creator&&!creator)return reply({error:"Creator visor is reserved for the verified Creator."},403);
  if(!next.unlockedVisors.includes(visorId)){requireFunds("gems",item.cost,"Gems");if(!error)next.unlockedVisors.push(visorId);}
  if(!error)next.visor=visorId;
 }else if(action==="equip-pet"){
  const petId=String(body.petId||"");if(!next.pets.some(p=>p.id===petId))return reply({error:"Pet is not in your server-owned inventory."},404);
  const at=next.equippedPetIds.indexOf(petId);
  if(at>=0)next.equippedPetIds.splice(at,1);else if(next.equippedPetIds.length<3)next.equippedPetIds.push(petId);else return reply({error:"You can equip up to three pets."},409);
 }else if(action==="upgrade-skill"){
  const key=String(body.key||"");if(!["clickMult","cpsMult","critChance","gemFind"].includes(key))return reply({error:"Unknown skill."},400);
  if(Number(next.skills[key]||0)>=100)return reply({error:"This skill is already at maximum level."},409);
  requireFunds("skillPoints",1,"Skill Points");if(!error)next.skills[key]=Number(next.skills[key]||0)+1;
 }else if(action==="brew-potion"){
  const type=String(body.type||"");if(!["quack2x","gem2x"].includes(type))return reply({error:"Unknown potion."},400);
  requireFunds("gems",type==="quack2x"?200:300,"Gems");if(!error)next.potions[type]=Math.min(86400,Number(next.potions[type]||0)+120);
 }else if(action==="excavate"){
  requireFunds("gems",150,"Gems");
  if(!error){const relics=1+randomInt(3),shards=5+randomInt(12);next.relics=safeInt(next.relics+relics);next.shards=safeInt(next.shards+shards);next.digsDone++;outcome.relicGain=relics;outcome.shardGain=shards;outcome.message="Excavated +"+relics+" Relics and +"+shards+" Void Shards!";}
 }else if(action==="weather-collect"){
  const eventId=String(body.eventId),dropId=Number(body.dropId);
  const event=await env.DB.prepare("SELECT type FROM admin_events WHERE event_id=? AND created_at>=? AND (target_player_id IS NULL OR target_player_id=?)").bind(eventId,Math.floor(Date.now()/1000)-60,id).first();
  if(!event)return reply({error:"That weather event has ended."},409);
  const type=String(event.type||"");
  let resource="",amount=0,field="";
  if(type==="SET_WEATHER_BREAD"||type==="RAIN_BREAD"){resource="quacks";field="quacks";amount=500+randomInt(2501);}
  else if(type==="SET_WEATHER_GEM"||type==="RAIN_GEMS"){resource="gems";field="gems";amount=1+randomInt(4);}
  else if(type==="SET_WEATHER_CYBER"){resource="feathers";field="feathers";amount=1+randomInt(3);}
  else if(type==="SET_WEATHER_VOID"){resource="shards";field="shards";amount=1+randomInt(3);}
  else if(type==="RAINBOW_STORM"||type==="MEGA_STORM"){resource="relics";field="relics";amount=1+randomInt(type==="MEGA_STORM"?3:2);}
  else return reply({error:"This event has no collectible drops."},409);
  next[field]=safeInt(Number(next[field]||0)+amount);
  outcome.weatherReward={resource,amount,message:"Collected "+amount+" "+(resource==="quacks"?"Quacks":resource.charAt(0).toUpperCase()+resource.slice(1))+"!"};
 }
 if(error)return reply({error},409);
 next.quacks=safeInt(next.quacks);next.lifetimeQuacks=safeInt(next.lifetimeQuacks);
 const now=Math.floor(Date.now()/1000),version=Number(game.version)||0;
 const weatherClaim=action==="weather-collect"?env.DB.prepare("INSERT OR IGNORE INTO weather_event_claims(event_id,player_id,drop_id,claim_token,created_at) VALUES(?,?,?,?,?)").bind(String(body.eventId),id,Number(body.dropId),requestId,now):null;
 const insert=env.DB.prepare("INSERT INTO game_transactions(request_id,player_id,action,outcome_json,created_at,applied) SELECT ?,?,?,?, ?,0 WHERE EXISTS(SELECT 1 FROM player_game_state WHERE player_id=? AND version=?) AND NOT EXISTS(SELECT 1 FROM game_transactions WHERE request_id=?)"+(action==="weather-collect"?" AND EXISTS(SELECT 1 FROM weather_event_claims WHERE event_id=? AND player_id=? AND drop_id=? AND claim_token=?)":""))
  .bind(...(action==="weather-collect"?[requestId,id,action,JSON.stringify(outcome),now,id,version,requestId,String(body.eventId),id,Number(body.dropId),requestId]:[requestId,id,action,JSON.stringify(outcome),now,id,version,requestId]));
 const update=env.DB.prepare("UPDATE player_game_state SET quacks=?,lifetime_quacks=?,rebirths=?,upgrades_json=?,gems=?,feathers=?,shards=?,relics=?,skill_points=?,void_ascensions=?,eggs_hatched=?,digs_done=?,skills_json=?,potions_json=?,pets_json=?,equipped_pet_ids_json=?,unlocked_worlds_json=?,unlocked_skins_json=?,unlocked_hats_json=?,unlocked_visors_json=?,redeemed_codes_json=?,current_world=?,skin=?,hat=?,visor=?,arcade_claimed_at=?,version=version+1,updated_at=? WHERE player_id=? AND version=? AND EXISTS(SELECT 1 FROM game_transactions WHERE request_id=? AND applied=0)")
  .bind(next.quacks,next.lifetimeQuacks,next.rebirths,JSON.stringify(next.upgrades),next.gems,next.feathers,next.shards,next.relics,next.skillPoints,next.voidAscensions,next.eggsHatched,next.digsDone,JSON.stringify(next.skills),JSON.stringify(next.potions),JSON.stringify(next.pets),JSON.stringify(next.equippedPetIds),JSON.stringify(next.unlockedWorlds),JSON.stringify(next.unlockedSkins),JSON.stringify(next.unlockedHats),JSON.stringify(next.unlockedVisors),JSON.stringify(next.redeemedCodes),next.currentWorld,next.skin,next.hat,next.visor,next.arcadeClaimedAt||0,now,id,version,requestId);
 const leaderboard=env.DB.prepare("UPDATE leaderboard SET lifetime_quacks=(SELECT lifetime_quacks FROM player_game_state WHERE player_id=?),rebirths=(SELECT rebirths FROM player_game_state WHERE player_id=?),updated_at=? WHERE player_id=?").bind(id,id,now,id);
 const mark=env.DB.prepare("UPDATE game_transactions SET applied=1 WHERE request_id=? AND player_id=? AND applied=0 AND EXISTS(SELECT 1 FROM player_game_state WHERE player_id=? AND version=?)").bind(requestId,id,id,version+1);
 const cleanup=env.DB.prepare("DELETE FROM game_transactions WHERE request_id=? AND player_id=? AND applied=0").bind(requestId,id);
 const prune=env.DB.prepare("DELETE FROM game_transactions WHERE created_at<?").bind(now-7776000);
 await env.DB.batch([...(weatherClaim?[weatherClaim]:[]),insert,update,leaderboard,mark,cleanup,prune]);
 const saved=await env.DB.prepare("SELECT action,outcome_json,applied FROM game_transactions WHERE request_id=? AND player_id=?").bind(requestId,id).first();
 if(!saved?.applied)return reply({error:"Game state changed during this action. Please retry."},409);
 const fresh=await loadGame(env,id);
 return reply({game:fresh,...parseGameJson(saved.outcome_json,{})});
}
async function gameApi(req,env,p,u){
 const now=Math.floor(Date.now()/1000),id=p.player_id;
 const creator=await isCreatorPlayer(env,id);
 if(creator){
  const game=creatorGame();
  if(u.pathname==="/api/game/state"&&req.method==="GET")return reply({game});
  if(u.pathname==="/api/game/click"&&req.method==="POST"){
   if(!await limit(env,"gameclick:"+id,12,1))return reply({error:"Click rate limit reached."},429);
   return reply({game});
  }
  if((u.pathname==="/api/game/upgrade"||u.pathname==="/api/game/rebirth"||u.pathname==="/api/game/void-ascension")&&req.method==="POST")return reply({game});
  if(u.pathname==="/api/game/economy"&&req.method==="POST")return gameEconomyApi(req,env,id);
 }
 if(u.pathname==="/api/game/state"&&req.method==="GET"){if(!await limit(env,"game-state:"+id,60,60))return reply({error:"Game state refresh is rate limited."},429);return reply({game:await loadGame(env,id)});}
 if(u.pathname==="/api/game/economy"&&req.method==="POST")return gameEconomyApi(req,env,id);
 if(u.pathname==="/api/game/click"&&req.method==="POST"){
  if(!await limit(env,"gameclick:"+id,12,1))return reply({error:"Click rate limit reached."},429);
  const g=await loadGame(env,id);
  const isCrit=randomInt(10000)<Math.floor(Math.min(0.95,0.06+Math.max(0,Number(g.skills?.critChance)||0)*0.03)*10000);
  const gain=safeInt(Math.max(1,g.clickPower)*(isCrit?4:1));
  const gemChance=Math.min(0.95,0.04+Math.max(0,Number(g.skills?.gemFind)||0)*0.015);
  const gemGain=randomInt(10000)<Math.floor(gemChance*10000)?(Number(g.potions?.gem2x)>0?2:1)*Math.max(1,Math.floor((WORLD_MULTS[g.currentWorld-1]||1)*0.8)):0;
  const fresh=await env.DB.prepare("UPDATE player_game_state SET quacks=MIN(quacks+?,?),lifetime_quacks=MIN(lifetime_quacks+?,?),gems=MIN(gems+?,?),updated_at=?,version=version+1 WHERE player_id=? RETURNING quacks,lifetime_quacks,rebirths,gems,version")
   .bind(gain,GAME_CAP,gain,GAME_CAP,gemGain,GAME_CAP,now,id).first();
  if(!fresh)return reply({error:"Game state changed. Retry the click."},409);
  await env.DB.prepare("UPDATE leaderboard SET lifetime_quacks=(SELECT lifetime_quacks FROM player_game_state WHERE player_id=?),rebirths=(SELECT rebirths FROM player_game_state WHERE player_id=?),updated_at=? WHERE player_id=?").bind(id,id,now,id).run();
  return reply({game:{...g,quacks:Number(fresh.quacks),lifetimeQuacks:Number(fresh.lifetime_quacks),gems:Number(fresh.gems),clickPower:gain,version:Number(fresh.version)},gemGain,isCrit});
 }
 if(u.pathname==="/api/game/upgrade"&&req.method==="POST"){
  if(!await limit(env,"gameupgrade:"+id,8,10))return reply({error:"Upgrade rate limit reached."},429);
  const body=await readJson(req,512).catch(()=>null),key=body?.upgrade,def=GAME_UPGRADES[key];
  if(!def)return reply({error:"Unknown upgrade."},400);
  const g=await loadGame(env,id),level=g.upgrades[key]||0,cost=safeInt(Math.floor(def.base*Math.pow(def.growth,level)));
  if(!Number.isSafeInteger(cost)||cost<1||g.quacks<cost)return reply({error:"Not enough server-verified Quacks."},409);
  const upgrades={...g.upgrades,[key]:level+1};
  const saved=await env.DB.prepare("UPDATE player_game_state SET quacks=quacks-?,upgrades_json=?,updated_at=?,version=version+1 WHERE player_id=? AND quacks>=? AND version=? RETURNING version")
   .bind(cost,JSON.stringify(upgrades),now,id,cost,g.version).first();
  if(!saved)return reply({error:"Game state changed. Retry the upgrade."},409);
  return reply({game:await loadGame(env,id)});
 }
 if(u.pathname==="/api/game/rebirth"&&req.method==="POST"){
  if(!await limit(env,"game-rebirth:"+id,4,60))return reply({error:"Rebirth is temporarily rate limited."},429);
  const g=await loadGame(env,id),required=50000*Math.pow(2.4,g.rebirths);
  if(!Number.isSafeInteger(required)||g.quacks<required)return reply({error:"Rebirth requirement not met on the server."},409);
  const rebirths=g.rebirths+1;
  const saved=await env.DB.prepare("UPDATE player_game_state SET quacks=0,rebirths=?,skill_points=skill_points+1,feathers=MIN(feathers+?,?),upgrades_json='{}',last_accrual=?,updated_at=?,version=version+1 WHERE player_id=? AND rebirths=? AND quacks>=? AND version=? RETURNING version")
   .bind(rebirths,safeInt(5+rebirths),GAME_CAP,now,now,id,g.rebirths,required,g.version).first();
  if(!saved)return reply({error:"Game state changed. Retry rebirth."},409);
  await env.DB.prepare("UPDATE leaderboard SET lifetime_quacks=(SELECT lifetime_quacks FROM player_game_state WHERE player_id=?),rebirths=(SELECT rebirths FROM player_game_state WHERE player_id=?),updated_at=? WHERE player_id=?").bind(id,id,now,id).run();
  return reply({game:await loadGame(env,id)});
 }
 if(u.pathname==="/api/game/void-ascension"&&req.method==="POST"){
  if(!await limit(env,"game-void-ascension:"+id,2,60))return reply({error:"Void Ascension is temporarily rate limited."},429);
  const g=await loadGame(env,id);
  if(g.rebirths<10)return reply({error:"You need 10 server-verified Rebirths for Void Ascension."},409);
  const ascensions=g.voidAscensions+1;
  const saved=await env.DB.prepare("UPDATE player_game_state SET quacks=0,rebirths=0,upgrades_json='{}',void_ascensions=?,shards=MIN(shards+?,?),skill_points=MIN(skill_points+5,?),last_accrual=?,updated_at=?,version=version+1 WHERE player_id=? AND rebirths>=10 AND version=? RETURNING version")
   .bind(ascensions,safeInt(25*ascensions),GAME_CAP,GAME_CAP,now,now,id,g.version).first();
  if(!saved)return reply({error:"Game state changed. Retry Void Ascension."},409);
  await env.DB.prepare("UPDATE leaderboard SET lifetime_quacks=(SELECT lifetime_quacks FROM player_game_state WHERE player_id=?),rebirths=0,updated_at=? WHERE player_id=?").bind(id,now,id).run();
  return reply({game:await loadGame(env,id)});
 }
 return null;
}

const ADMIN_SITES={"https://rainbowlord16.github.io":{origin:"https://rainbowlord16.github.io",rpId:"rainbowlord16.github.io"},"https://duck-quack.pages.dev":{origin:"https://duck-quack.pages.dev",rpId:"duck-quack.pages.dev"}};
function adminSite(req){const origin=req.headers.get("Origin")||"";return ADMIN_SITES[origin]||null;}

const INTENSITY_COMMAND_FAMILIES=new Set(["NUKE","TSAR_NUKE","ORBITAL_LASER","SUPERNOVA","ARMAGEDDON","METEOR","EARTHQUAKE","BLACKHOLE","JUMPSCARE","SCREAMER","DEMON_EYES","HAUNT","STATIC_CRASH","BSOD","FLASHBANG","BLIND","JAIL","FREEZE","FLIP","SPIN","TORNADO_SPIN","GIANT","TINY","ZERO_G","GLITCH","INVERT","ACID","RETRO","DISCO","RAINBOW_STORM","MEGA_STORM","DUCK_STAMPEDE"]);
const INTENSITY_COMMAND_MAX=5000;
const INTENSITY_COMMANDS=Array.from({length:512},(_,i)=>{const family=[...INTENSITY_COMMAND_FAMILIES][Math.floor(i/16)];return family+"_"+String((i%16)+1).padStart(2,"0");});
const ADMIN_COMMANDS=new Set(["NUKE","TSAR_NUKE","ORBITAL_LASER","SUPERNOVA","ARMAGEDDON","METEOR","EARTHQUAKE","BLACKHOLE","JUMPSCARE","SCREAMER","DEMON_EYES","HAUNT","STATIC_CRASH","BSOD","FLASHBANG","BLIND","JAIL","FREEZE","UNFREEZE","FLIP","SPIN","TORNADO_SPIN","GIANT","TINY","ZERO_G","GLITCH","INVERT","ACID","RETRO","DISCO","RAINBOW_STORM","MEGA_STORM","RAIN_GEMS","RAIN_BREAD","CLONE_DUCKS","DUCK_STAMPEDE","RICKROLL","AIRHORN","SIREN","VINE_BOOM","SAD_TROMBONE","CHOIR_BLAST","FAKE_BAN","FAKE_HACK","KICK_WARNING","TAX","WIPE_COMBO","MAX_FEVER","GIVE_PETS","GIFT_GEMS","GIFT_QUACKS","GIFT_EGGS","RICH","REBIRTH_BOOST","VOID_BOOST","UNLOCK_WORLDS","HEAL_BOSS","SLAY_BOSS","SET_WEATHER_BREAD","SET_WEATHER_GEM","SET_WEATHER_CYBER","SET_WEATHER_VOID","SAY","ANNOUNCE","BROADCAST_ANNOUNCE","BROADCAST_NEWS","BROADCAST_CHAT","BROADCAST_LINK","SMITE","ANVIL","LIGHTNING","CONFETTI","HEARTS","SKULL_RAIN","MATRIX","BLUR","SHAKE_SCREEN","RESET_SIZE" ,"CLEAR",...INTENSITY_COMMANDS]);
function cbor(bytes){let p=0;function read(){const h=bytes[p++],m=h>>5,a=h&31;let n;if(a<24)n=a;else if(a===24)n=bytes[p++];else if(a===25){n=(bytes[p]<<8)|bytes[p+1];p+=2;}else if(a===26){n=0;for(let i=0;i<4;i++)n=n*256+bytes[p++];}else if(a===27){n=0;for(let i=0;i<8;i++)n=n*256+bytes[p++];}else throw Error("Unsupported CBOR length");if(m===0)return n;if(m===1)return -1-n;if(m===2){const v=bytes.slice(p,p+n);p+=n;return v;}if(m===3){const v=new TextDecoder().decode(bytes.slice(p,p+n));p+=n;return v;}if(m===4){const v=[];for(let i=0;i<n;i++)v.push(read());return v;}if(m===5){const v=new Map();for(let i=0;i<n;i++)v.set(read(),read());return v;}if(m===7){if(a===20)return false;if(a===21)return true;if(a===22)return null;}throw Error("Unsupported CBOR value");}const value=read();return {value,offset:p};}
const b64u=b=>encodeUrl(b);
const fromB64u=s=>decode(s);
async function challengeCreate(env,purpose,origin){const challenge=random(32),now=Math.floor(Date.now()/1000),expires=now+300;await env.DB.prepare("DELETE FROM admin_challenges WHERE expires_at<?").bind(now).run();await env.DB.prepare("INSERT INTO admin_challenges(challenge_hash,purpose,origin,expires_at) VALUES(?,?,?,?)").bind(await hash(challenge),purpose,origin,expires).run();return challenge;}
async function challengeConsume(env,challenge,purpose,origin){if(typeof challenge!=="string"||challenge.length>100)return false;const h=await hash(challenge),now=Math.floor(Date.now()/1000),row=await env.DB.prepare("DELETE FROM admin_challenges WHERE challenge_hash=? AND purpose=? AND origin=? AND expires_at>=? RETURNING challenge_hash").bind(h,purpose,origin,now).first();return Boolean(row);}
function clientData(raw,type,challenge,origin){const d=JSON.parse(new TextDecoder().decode(fromB64u(raw)));if(d.type!==type||d.challenge!==challenge||d.origin!==origin||d.crossOrigin===true)throw Error("WebAuthn origin or challenge check failed.");return d;}
function derToRaw(sig){if(sig.length===64)return sig;if(sig[0]!==0x30)throw Error("Invalid ECDSA signature.");let i=2;if(sig[i++]!==0x02)throw Error("Invalid ECDSA signature.");let rl=sig[i++],r=sig.slice(i,i+rl);i+=rl;if(sig[i++]!==0x02)throw Error("Invalid ECDSA signature.");let sl=sig[i++],s=sig.slice(i,i+sl);const trim=x=>x[0]===0?x.slice(1):x;r=trim(r);s=trim(s);const out=new Uint8Array(64);out.set(r.slice(-32),32-Math.min(32,r.length));out.set(s.slice(-32),64-Math.min(32,s.length));return out;}
function parseAuthData(authData){if(authData.length<37)throw Error("Authenticator data too short.");const rpHash=authData.slice(0,32),flags=authData[32],counter=new DataView(authData.buffer,authData.byteOffset+33,4).getUint32(0);return{rpHash,flags,counter};}
async function verifyRp(authData,rpId){const a=parseAuthData(authData),x=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(rpId)));let d=0;for(let i=0;i<32;i++)d|=x[i]^a.rpHash[i];if(d!==0||(a.flags&1)===0||(a.flags&4)===0)throw Error("Passkey verification failed. Enable device user verification.");return a;}
async function extractCredential(attestation,rpId){const decoded=cbor(fromB64u(attestation)).value,authData=decoded.get("authData");if(!(authData instanceof Uint8Array))throw Error("Invalid passkey attestation.");await verifyRp(authData,rpId);if((authData[32]&0x40)===0)throw Error("Passkey attestation omitted credential data.");let pos=53;const len=(authData[pos]<<8)|authData[pos+1];pos+=2;const credentialId=authData.slice(pos,pos+len);pos+=len;const cose=cbor(authData.slice(pos)).value;const kty=cose.get(1),alg=cose.get(3),crv=cose.get(-1),x=cose.get(-2),y=cose.get(-3);if(kty!==2||alg!==-7||crv!==1||!(x instanceof Uint8Array)||!(y instanceof Uint8Array)||x.length!==32||y.length!==32)throw Error("Only ES256 passkeys are supported.");return{credentialId:b64u(credentialId),publicKey:{kty:"EC",crv:"P-256",alg:"ES256",ext:true,x:b64u(x),y:b64u(y)},counter:parseAuthData(authData).counter};}
async function getAdminSession(req,env){const t=(req.headers.get("Authorization")||"").replace(/^Bearer /,"");if(!t||t.length>200)return null;const origin=req.headers.get("Origin")||"";const now=Math.floor(Date.now()/1000),row=await env.DB.prepare("SELECT token_hash,expires_at FROM admin_sessions WHERE token_hash=? AND origin=?").bind(await hash(t),origin).first();return row&&row.expires_at>=now?{tokenHash:row.token_hash,expiresAt:row.expires_at}:null;}
async function adminRoutes(req,env,u){
 const now=Math.floor(Date.now()/1000),secret=req.headers.get("X-Creator-Enrollment-Secret")||"";
 if(u.pathname==="/api/admin/session"&&req.method==="GET"){const a=await getAdminSession(req,env);if(!a)return reply({authenticated:false},401);return reply({authenticated:true,expiresAt:a.expiresAt});}
 if(u.pathname==="/api/admin/identity"&&req.method==="POST"){const a=await getAdminSession(req,env);if(!a)return reply({error:"Creator passkey authentication required."},401);const playerToken=req.headers.get("X-Player-Session")||"",p=await authToken(playerToken,env);if(!p)return reply({error:"Valid anonymous player session required."},401);await env.DB.prepare("UPDATE players SET username=?,updated_at=? WHERE player_id=?").bind("RainbowLord16",now,p.player_id).run();await env.DB.prepare("UPDATE leaderboard SET username=?,updated_at=? WHERE player_id=?").bind("RainbowLord16",now,p.player_id).run();await env.DB.prepare("UPDATE creator_passkeys SET player_id=? WHERE slot=1").bind(p.player_id).run();return reply({player:{id:p.player_id,username:"RainbowLord16"}});}
 if(u.pathname==="/api/admin/passkey/register/options"&&req.method==="POST"){const site=adminSite(req);if(!site)return reply({error:"Creator passkey registration is not enabled for this origin."},403);if(!await limit(env,"admin-enroll:"+ip(req),5,60))return reply({error:"Creator enrollment attempts are rate limited."},429);if(!env.CREATOR_ENROLLMENT_SECRET||secret!==env.CREATOR_ENROLLMENT_SECRET)return reply({error:"Creator enrollment is not authorized."},403);if(await env.DB.prepare("SELECT credential_id FROM creator_passkeys WHERE origin=? LIMIT 1").bind(site.origin).first())return reply({error:"A Creator passkey is already registered for this site."},409);const challenge=await challengeCreate(env,"register",site.origin);return reply({challenge,rp:{id:site.rpId,name:"Duck Quack Creator"},user:{id:b64u(new TextEncoder().encode("creator_rainbowlord16_official")),name:"RainbowLord16",displayName:"RainbowLord16"},pubKeyCredParams:[{type:"public-key",alg:-7}],timeout:60000,attestation:"none",authenticatorSelection:{residentKey:"preferred",userVerification:"required"}});}
 if(u.pathname==="/api/admin/passkey/register/verify"&&req.method==="POST"){const site=adminSite(req);if(!site)return reply({error:"Creator passkey registration is not enabled for this origin."},403);if(!env.CREATOR_ENROLLMENT_SECRET||secret!==env.CREATOR_ENROLLMENT_SECRET)return reply({error:"Creator enrollment is not authorized."},403);const b=await readJson(req,16000).catch(()=>null);if(!b?.response?.clientDataJSON||!b?.response?.attestationObject)return reply({error:"Invalid passkey registration response."},400);try{clientData(b.response.clientDataJSON,"webauthn.create",b.challenge,site.origin);if(!await challengeConsume(env,b.challenge,"register",site.origin))return reply({error:"Registration challenge expired."},401);if(await env.DB.prepare("SELECT credential_id FROM creator_passkeys WHERE origin=? LIMIT 1").bind(site.origin).first())return reply({error:"A Creator passkey is already registered for this site."},409);const c=await extractCredential(b.response.attestationObject,site.rpId);await env.DB.prepare("INSERT INTO creator_passkeys(credential_id,public_key_json,sign_count,origin,rp_id,created_at) VALUES(?,?,?,?,?,?)").bind(c.credentialId,JSON.stringify(c.publicKey),c.counter,site.origin,site.rpId,now).run();return reply({ok:true});}catch(e){return reply({error:e.message||"Passkey registration failed."},400);}}
 if(u.pathname==="/api/admin/passkey/login/options"&&req.method==="POST"){const site=adminSite(req);if(!site)return reply({error:"Creator passkey login is not enabled for this origin."},403);if(!await limit(env,"admin-login:"+ip(req),15,60))return reply({error:"Creator login attempts are rate limited."},429);const rows=await env.DB.prepare("SELECT credential_id FROM creator_passkeys WHERE origin=?").bind(site.origin).all();if(!rows.results?.length)return reply({error:"No Creator passkey is registered for this site. Register this site's passkey first."},404);const challenge=await challengeCreate(env,"login",site.origin);return reply({challenge,timeout:60000,userVerification:"required",allowCredentials:rows.results.map(x=>({type:"public-key",id:x.credential_id,transports:["internal","hybrid"]}))});}
 if(u.pathname==="/api/admin/passkey/login/verify"&&req.method==="POST"){const site=adminSite(req);if(!site)return reply({error:"Creator passkey login is not enabled for this origin."},403);const b=await readJson(req,12000).catch(()=>null);if(!b?.challenge||!b?.response?.clientDataJSON||!b?.response?.authenticatorData||!b?.response?.signature)return reply({error:"Invalid passkey assertion."},400);try{clientData(b.response.clientDataJSON,"webauthn.get",b.challenge,site.origin);if(!await challengeConsume(env,b.challenge,"login",site.origin))return reply({error:"Login challenge expired."},401);const id=b64u(fromB64u(b.response.rawId||b.id)),row=await env.DB.prepare("SELECT public_key_json,sign_count,rp_id,origin FROM creator_passkeys WHERE credential_id=?").bind(id).first();if(!row||row.origin!==site.origin||row.rp_id!==site.rpId)return reply({error:"This passkey is not registered for this site."},401);const ad=fromB64u(b.response.authenticatorData),meta=await verifyRp(ad,row.rp_id);if(meta.counter&&row.sign_count&&meta.counter<=row.sign_count)return reply({error:"Passkey counter check failed."},401);const clientHash=new Uint8Array(await crypto.subtle.digest("SHA-256",fromB64u(b.response.clientDataJSON))),signed=new Uint8Array(ad.length+clientHash.length);signed.set(ad);signed.set(clientHash,ad.length);const key=await crypto.subtle.importKey("jwk",JSON.parse(row.public_key_json),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);const ok=await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,derToRaw(fromB64u(b.response.signature)),signed);if(!ok)return reply({error:"Passkey signature is invalid."},401);await env.DB.prepare("UPDATE creator_passkeys SET sign_count=? WHERE credential_id=?").bind(meta.counter,id).run();const token=random(32),expires=now+28800;await env.DB.prepare("INSERT INTO admin_sessions(token_hash,created_at,expires_at,origin) VALUES(?,?,?,?)").bind(await hash(token),now,expires,site.origin).run();return reply({ok:true,token,expiresAt:expires});}catch(e){return reply({error:e.message||"Passkey login failed."},401);}}
 if(u.pathname==="/api/admin/logout"&&req.method==="POST"){const a=await getAdminSession(req,env);if(a)await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(a.tokenHash).run();return reply({ok:true});}
 if(u.pathname==="/api/admin/events"&&req.method==="GET"){if(!await limit(env,"admin-events-read:"+ip(req),90,60))return reply({error:"Admin event polling is rate limited."},429);const since=Math.max(0,Math.floor(Number(u.searchParams.get("since"))||0));const rows=since?await env.DB.prepare("SELECT id,event_id AS eventId,type,arg,target_player_id AS targetPlayer,target_label AS targetLabel,message,created_at AS createdAt FROM admin_events WHERE id>? ORDER BY id ASC LIMIT 100").bind(since).all():await env.DB.prepare("SELECT id,event_id AS eventId,type,arg,target_player_id AS targetPlayer,target_label AS targetLabel,message,created_at AS createdAt FROM admin_events ORDER BY id DESC LIMIT 100").all();const events=rows.results||[];if(!since)events.reverse();return reply({events,cursor:events.length?events[events.length-1].id:since});}
 if(u.pathname==="/api/admin/events"&&req.method==="POST"){const a=await getAdminSession(req,env);if(!a)return reply({error:"Creator passkey authentication required."},401);if(!await limit(env,"admin-event",12,10))return reply({error:"Admin command rate limit reached."},429);const b=await readJson(req,2048).catch(()=>null),type=String(b?.type||"").toUpperCase(),isBroadcast=type.startsWith("BROADCAST_"),rawArg=typeof b?.arg==="string"?b.arg.trim().slice(0,isBroadcast?1200:160):"",target=String(isBroadcast?"ALL":(b?.target||"ALL")).trim();if(!ADMIN_COMMANDS.has(type)||!target||target.length>80)return reply({error:"Unknown command or invalid target."},400);const family=type.replace(/_\d{2}$/,""),isIntensity=INTENSITY_COMMAND_FAMILIES.has(family),isVariant=type!==family&&isIntensity;let arg=rawArg;if(isIntensity){if(rawArg!==""&&!/^\d+$/.test(rawArg))return reply({error:"Intensity must be a whole number from 1 to 5000."},400);const value=rawArg===""?100:Number(rawArg);if(!Number.isSafeInteger(value)||value<1||value>INTENSITY_COMMAND_MAX)return reply({error:"Intensity must be a whole number from 1 to 5000."},400);arg=String(value);}let targetId=null,targetLabel="ALL";if(target.toUpperCase()!=="ALL"){const p=await env.DB.prepare("SELECT player_id,username FROM players WHERE player_id=? OR username=? COLLATE NOCASE LIMIT 1").bind(target,target).first();if(!p)return reply({error:"Target player was not found. Refresh the player list."},404);targetId=p.player_id;targetLabel=p.username;}if(isBroadcast){if(!["BROADCAST_ANNOUNCE","BROADCAST_NEWS","BROADCAST_CHAT","BROADCAST_LINK"].includes(type)||!arg)return reply({error:"Broadcast type and message are required."},400);if(type==="BROADCAST_LINK"){let link;try{link=JSON.parse(arg);}catch{return reply({error:"Link payload is invalid."},400);}if(typeof link?.url!=="string"||!/^https:\/\//i.test(link.url)||link.url.length>900)return reply({error:"Only valid HTTPS links can be broadcast."},400);arg=JSON.stringify({url:link.url,label:String(link.label||link.url).slice(0,100)});}}
 const eventId=random(16),message=isBroadcast?("[RainbowLord16 → EVERYONE] "+type.replace("BROADCAST_","")+": "+(type==="BROADCAST_LINK"?"A link was shared":arg).slice(0,240)):(arg?("[RainbowLord16 → "+targetLabel+"] "+type+": "+arg):("[RainbowLord16 → "+targetLabel+"] triggered "+type+"!"));const saved=await env.DB.prepare("INSERT INTO admin_events(event_id,type,arg,target_player_id,target_label,message,created_at) VALUES(?,?,?,?,?,?,?) RETURNING id").bind(eventId,type,arg,targetId,targetLabel,message,now).first();await env.DB.prepare("DELETE FROM admin_events WHERE created_at<?").bind(now-604800).run();return reply({event:{id:saved.id,eventId,type,arg,targetPlayer:targetId,targetLabel,message,createdAt:now}},201);}

 if(u.pathname==="/api/admin/players"&&req.method==="GET"){
  const a=await getAdminSession(req,env);if(!a)return reply({error:"Creator passkey authentication required."},401);
  if(!await limit(env,"creator-player-search:"+ip(req),30,60))return reply({error:"Player search is rate limited."},429);
  const q=(u.searchParams.get("q")||"").trim().slice(0,64);
  const rows=await env.DB.prepare("SELECT player_id AS playerId,username FROM players WHERE banned=0 AND player_id NOT IN (SELECT player_id FROM creator_passkeys WHERE slot=1 AND player_id IS NOT NULL) AND (?='' OR instr(lower(username),lower(?))>0 OR instr(player_id,upper(?))>0) ORDER BY updated_at DESC LIMIT 100").bind(q,q,q).all();
  return reply({players:rows.results||[]});
 }
 if(u.pathname==="/api/admin/gifts"&&req.method==="GET"){
  const a=await getAdminSession(req,env);if(!a)return reply({error:"Creator passkey authentication required."},401);
  if(!await limit(env,"creator-gift-history:"+ip(req),30,60))return reply({error:"Gift history is rate limited."},429);
  const rows=await env.DB.prepare("SELECT g.gift_id AS giftId,g.target_player_id AS targetPlayer,p.username AS targetName,g.resource,g.amount,g.payload_json AS payloadJson,g.created_at AS createdAt FROM creator_gift_items g JOIN players p ON p.player_id=g.target_player_id ORDER BY g.created_at DESC LIMIT 50").all();
  return reply({gifts:rows.results||[]});
 }
 if(u.pathname==="/api/admin/gifts"&&req.method==="POST"){
  const a=await getAdminSession(req,env);if(!a)return reply({error:"Creator passkey authentication required."},401);
  if(!await limit(env,"creator-gift-send",20,60))return reply({error:"Creator gift rate limit reached."},429);
  const b=await readJson(req,2048).catch(()=>null),targetId=typeof b?.targetPlayerId==="string"?b.targetPlayerId.trim():"";
  const resource=typeof b?.resource==="string"?b.resource.toLowerCase():"",amount=b?.amount,requestId=typeof b?.requestId==="string"?b.requestId:"";
  const resources=new Set(["quacks","gems","feathers","shards","relics"]);
  const petCatalog=[{name:"Sunshine Duck",mult:1.35,color:"#fbbf24",rarity:"Rare",species:"duck"},{name:"Moonlight Cat",mult:1.8,color:"#a78bfa",rarity:"Epic",species:"cat"},{name:"Crystal Fox",mult:2.4,color:"#67e8f9",rarity:"Legendary",species:"fox"},{name:"Ember Dragon",mult:3.2,color:"#fb7185",rarity:"Mythic",species:"dragon"}];
  const pet=resource==="pet"?petCatalog.find(x=>x.name===b?.petName):null;
  if(!/^PLY-[A-F0-9]{16}$/.test(targetId)||(!resources.has(resource)&&!(resource==="pet"&&pet))||(resource!=="pet"&&(!Number.isSafeInteger(amount)||amount<1||amount>1000000000))||!/^[A-Za-z0-9_-]{16,64}$/.test(requestId))return reply({error:"Choose a supported resource and a valid positive amount."},400);
  const creator=await env.DB.prepare("SELECT p.player_id FROM creator_passkeys c JOIN players p ON p.player_id=c.player_id WHERE c.slot=1 AND p.banned=0 LIMIT 1").first();
  if(!creator)return reply({error:"Creator identity is not linked to an active player."},403);
  if(targetId===creator.player_id)return reply({error:"Creator gifts must target another player."},400);
  const target=await env.DB.prepare("SELECT player_id,username,banned FROM players WHERE player_id=?").bind(targetId).first();
  if(!target||target.banned)return reply({error:"Target player was not found or is unavailable."},404);
  const now=Math.floor(Date.now()/1000),giftAmount=resource==="pet"?1:amount,payload=pet?{...pet,id:"gift_pet_"+random(12),level:1}:null;
  await env.DB.prepare("INSERT OR IGNORE INTO player_game_state(player_id,quacks,lifetime_quacks,rebirths,upgrades_json,last_accrual,updated_at) VALUES(?,0,0,0,'{}',?,?)").bind(targetId,now,now).run();
  const field=resource==="quacks"?"quacks":resource==="gems"?"gems":resource==="feathers"?"feathers":resource==="shards"?"shards":"relics";
  const update=resource==="pet"
   ?env.DB.prepare("UPDATE player_game_state SET pets_json=json_insert(COALESCE(pets_json,'[]'),'$[#]',json(?)),updated_at=? WHERE player_id=? AND EXISTS(SELECT 1 FROM creator_gift_items WHERE gift_id=? AND applied=0)").bind(JSON.stringify(payload),now,targetId,requestId)
   :env.DB.prepare("UPDATE player_game_state SET "+field+"=MIN(COALESCE("+field+",0)+?,?),updated_at=? WHERE player_id=? AND EXISTS(SELECT 1 FROM creator_gift_items WHERE gift_id=? AND applied=0)").bind(giftAmount,GAME_CAP,now,targetId,requestId);
  try{await env.DB.batch([
   env.DB.prepare("INSERT INTO creator_gift_items(gift_id,actor_player_id,target_player_id,resource,amount,payload_json,created_at,applied) VALUES(?,?,?,?,?,?,?,0)").bind(requestId,creator.player_id,targetId,resource,giftAmount,payload?JSON.stringify(payload):null,now),
   update,
   env.DB.prepare("UPDATE creator_gift_items SET applied=1 WHERE gift_id=? AND applied=0").bind(requestId)
  ]);}catch(e){return reply({error:"Gift transaction failed. Confirm migration 0008 is applied."},409);}
  const gift=await env.DB.prepare("SELECT gift_id AS giftId,actor_player_id AS actorPlayer,target_player_id AS targetPlayer,resource,amount,payload_json AS payloadJson,created_at AS createdAt,applied FROM creator_gift_items WHERE gift_id=?").bind(requestId).first();
  if(!gift||gift.actorPlayer!==creator.player_id||gift.targetPlayer!==targetId||gift.resource!==resource||Number(gift.amount)!==giftAmount)return reply({error:"Gift request ID was already used for a different transaction."},409);
  if(!gift.applied)return reply({error:"Gift was not applied. Please retry with a new request ID."},409);
  return reply({gift:{...gift,targetName:target.username}},201);
 }
 return null;
}

export default{async fetch(req,env){const h=cors(req,env);if(req.method==="OPTIONS")return new Response(null,{status:204,headers:h});const u=new URL(req.url);let r;try{if(u.pathname==="/api/health"&&req.method==="GET")r=reply({ok:true,service:"duck-quack-api",version:1});else if(u.pathname==="/api/session"&&req.method==="POST")r=await bootstrap(req,env);else if(u.pathname==="/api/session/recover"&&req.method==="POST")r=await recover(req,env);else if(u.pathname.startsWith("/api/admin/"))r=await adminRoutes(req,env,u)||reply({error:"Not found."},404);else if(u.pathname==="/api/leaderboard"&&req.method==="GET"){if(!await limit(env,"leaderboard:"+ip(req),90,60))r=reply({error:"Leaderboard refresh limit reached."},429);else{let rows,creator;try{rows=await env.DB.prepare("SELECT l.player_id,l.username,COALESCE(g.quacks,0) AS quacks,l.lifetime_quacks,l.rebirths,l.updated_at,p.avatar_data_url AS profile_pic,0 AS creator FROM leaderboard l JOIN players p ON p.player_id=l.player_id LEFT JOIN player_game_state g ON g.player_id=l.player_id ORDER BY l.lifetime_quacks DESC,l.updated_at ASC LIMIT 100").all();creator=await env.DB.prepare("SELECT p.player_id,p.username,9007199254740991 AS quacks,9007199254740991 AS lifetime_quacks,9007199254740991 AS rebirths,COALESCE(l.updated_at,0) AS updated_at,p.avatar_data_url AS profile_pic,1 AS creator FROM creator_passkeys c JOIN players p ON p.player_id=c.player_id LEFT JOIN leaderboard l ON l.player_id=p.player_id WHERE c.slot=1 AND p.banned=0 LIMIT 1").first();}catch(error){rows=await env.DB.prepare("SELECT l.player_id,l.username,COALESCE(g.quacks,0) AS quacks,l.lifetime_quacks,l.rebirths,l.updated_at,'' AS profile_pic,0 AS creator FROM leaderboard l LEFT JOIN player_game_state g ON g.player_id=l.player_id ORDER BY l.lifetime_quacks DESC,l.updated_at ASC LIMIT 100").all();creator=await env.DB.prepare("SELECT p.player_id,p.username,9007199254740991 AS quacks,9007199254740991 AS lifetime_quacks,9007199254740991 AS rebirths,COALESCE(l.updated_at,0) AS updated_at,'' AS profile_pic,1 AS creator FROM creator_passkeys c JOIN players p ON p.player_id=c.player_id LEFT JOIN leaderboard l ON l.player_id=p.player_id WHERE c.slot=1 AND p.banned=0 LIMIT 1").first();}const entries=(rows.results||[]).filter(x=>x.player_id!==creator?.player_id);if(creator)entries.unshift(creator);r=reply({entries});}}else{const p=await auth(req,env);if(!p)r=reply({error:"Valid anonymous player session required."},401);else if(u.pathname.startsWith("/api/game/"))r=await gameApi(req,env,p,u)||reply({error:"Not found."},404);else if(u.pathname==="/api/me/gifts"&&req.method==="GET"){if(!await limit(env,"my-gifts:"+p.player_id,30,60))r=reply({error:"Gift inbox is temporarily rate limited."},429);else{const rows=await env.DB.prepare("SELECT gift_id AS giftId,resource,amount,payload_json AS payloadJson,created_at AS createdAt FROM creator_gift_items WHERE target_player_id=? AND applied=1 ORDER BY created_at DESC LIMIT 20").bind(p.player_id).all();r=reply({gifts:rows.results||[]});}}else if(u.pathname==="/api/me/avatar"&&req.method==="POST"){const b=await readJson(req,90000).catch(()=>null),avatar=typeof b?.avatarDataUrl==="string"?b.avatarDataUrl:"";if(avatar.length>86000||!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar))r=reply({error:"Avatar must be an optimized JPEG, PNG, or WebP image under 64 KB."},400);else if(!await limit(env,"avatar:"+p.player_id,12,60))r=reply({error:"Profile image updates are temporarily limited."},429);else{await env.DB.prepare("UPDATE players SET avatar_data_url=?,updated_at=? WHERE player_id=?").bind(avatar,Math.floor(Date.now()/1000),p.player_id).run();r=reply({ok:true});}}else if(u.pathname==="/api/me"&&req.method==="GET")r=reply({player:{id:p.player_id,username:p.username}});else if(u.pathname==="/api/me"&&req.method==="POST"){const b=await readJson(req,512).catch(()=>null),n=username(b?.username);if(!n)r=reply({error:"Username must be 2-22 letters, numbers, spaces, _ or -, and cannot be reserved."},400);else if(!await limit(env,"rename:"+p.player_id,5,3600))r=reply({error:"Username changes are temporarily limited."},429);else{await env.DB.prepare("UPDATE players SET username=?,updated_at=? WHERE player_id=?").bind(n,Math.floor(Date.now()/1000),p.player_id).run();await env.DB.prepare("UPDATE leaderboard SET username=?,updated_at=? WHERE player_id=?").bind(n,Math.floor(Date.now()/1000),p.player_id).run();r=reply({player:{id:p.player_id,username:n}});}}else if(u.pathname==="/api/chat"&&req.method==="GET"){if(!await limit(env,"chatread:"+p.player_id,60,60))r=reply({error:"Chat refresh limit reached."},429);else{const since=Number(u.searchParams.get("since")||0);const rows=Number.isFinite(since)&&since>0?await env.DB.prepare("SELECT message_id AS id,player_id AS playerId,username,body AS text,created_at AS createdAt FROM chat_messages WHERE created_at > ? ORDER BY created_at ASC LIMIT 100").bind(Math.floor(since)).all():await env.DB.prepare("SELECT message_id AS id,player_id AS playerId,username,body AS text,created_at AS createdAt FROM chat_messages ORDER BY created_at DESC LIMIT 50").all();r=reply({messages:since>0?(rows.results||[]):(rows.results||[]).reverse()});}}else if(u.pathname==="/api/chat"&&req.method==="POST"){const b=await readJson(req,2048).catch(()=>null),text=typeof b?.text==="string"?b.text.normalize("NFKC").trim():"";if(!text||text.length>280)r=reply({error:"Message must be 1-280 characters."},400);else if(!await limit(env,"chat:"+p.player_id,8,10)||!await limit(env,"chatip:"+ip(req),30,10))r=reply({error:"Chat rate limit reached."},429);else{const id=random(16),createdAt=Math.floor(Date.now()/1000),m={id,playerId:p.player_id,username:p.username,text,createdAt};await env.DB.prepare("INSERT INTO chat_messages(message_id,player_id,username,body,created_at) VALUES(?,?,?,?,?)").bind(id,p.player_id,p.username,text,createdAt).run();await env.DB.prepare("DELETE FROM chat_messages WHERE created_at < ?").bind(createdAt-2592000).run();r=reply({message:m},201);}}else r=reply({error:"Not found."},404);}}catch(e){r=reply({error:e?.message==="body-too-large"?"Request body too large.":"Internal server error."},e?.message==="body-too-large"?413:500);}const out=new Headers(r.headers);for(const[k,v]of Object.entries(h))out.set(k,v);return new Response(r.body,{status:r.status,headers:out});}};
export class RateLimiter{constructor(state){this.state=state;}async fetch(req){const {max,seconds}=await req.json(),now=Math.floor(Date.now()/1000);let b=await this.state.storage.get("b");if(!b||now-b.start>=seconds)b={start:now,count:0};b.count++;await this.state.storage.put("b",b);return reply({allowed:b.count<=max},b.count<=max?200:429);}}

