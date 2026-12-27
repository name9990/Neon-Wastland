// Builds sounds/<key>.mp3 for the canvas game (index.html loads sounds/<key>.mp3,
// synthesises any missing one).
//  - guns + reloads: "Surviv.io GS" pack (FilipKZhong, file names match surviv.io ids)
//  - everything else (steps, melee, supplies, grenades, pickups): survev audio pack
import { copyFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SURVEV = join(ROOT, "sounds");                                   // gitignored full survev pack
const GS = join(ROOT, "downloads/Surviv.io-Sounds/Surviv.io GS");      // gitignored gun pack
const manifest = JSON.parse(readFileSync(join(ROOT, "data/sounds_manifest.json"), "utf8"));

// game key -> file in the GS gun pack
const GUNS = {
  pistol: "glock_01", pistol_reload: "glock_reload_01",
  revolver: "ot38_01", revolver_reload: "ot38_reload_01",
  smg: "mp5_01", smg_reload: "mp5_reload_01",
  rifle: "ak47_01", rifle_reload: "ak47_reload_01",
  shotgun: "m870_01", shotgun_reload: "m870_reload_01",
  sniper: "awc_01", sniper_reload: "awc_reload_01",
  machinegun: "pkp_01", machinegun_reload: "pkp_reload_01",
};

// game key -> surviv.io name in the survev pack (data/sounds_manifest.json)
const OTHER = {
  punch: "punch_swing_01", knife: "knife_swing_01",
  step_grass: "footstep_grass_01", step_floor: "footstep_wood_01",
  soda: "soda_use_01", pills: "pills_use_01", bandage: "bandage_use_01", medkit: "healthkit_use_01",
  crate_hit: "wood_bullet_hit_01", crate_break: "crate_break_01", leaves: "bush_enter_01",
  explosion: "explosion_01", pin: "frag_pin_01", throw: "frag_throw_01",
  pickup: "ammo_pickup_01", empty: "empty_fire_01", hit: "player_bullet_hit_01",
};

mkdirSync(join(ROOT, "sounds"), { recursive: true });
let n = 0;
for (const [key, file] of Object.entries(GUNS)) {
  const src = join(GS, `${file}.mp3`);
  if (!existsSync(src)) throw new Error(`missing GS file ${src}`);
  copyFileSync(src, join(ROOT, "sounds", `${key}.mp3`)); n++;
}
for (const [key, name] of Object.entries(OTHER)) {
  const entry = manifest[name];
  if (!entry) throw new Error(`no manifest entry for ${name}`);
  const src = join(SURVEV, entry.path.replace(/^audio\//, ""));
  if (!existsSync(src)) throw new Error(`missing survev file ${src}`);
  copyFileSync(src, join(ROOT, "sounds", `${key}.mp3`)); n++;
}
console.log(`wrote ${n} game sounds to sounds/<key>.mp3`);
