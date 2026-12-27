// Copies the surviv.io mp3s the canvas game expects into sounds/<key>.mp3
// (the game loads sounds/<key>.mp3 next to index.html and synthesises any missing one).
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const manifest = JSON.parse((await import("node:fs")).readFileSync(join(ROOT, "data/sounds_manifest.json"), "utf8"));

// game key -> surviv.io sound name (from data/sounds_manifest.json)
const MAP = {
  pistol: "colt45_01", pistol_reload: "colt45_reload_01",
  revolver: "ot38_01", revolver_reload: "ot38_reload_01",
  smg: "mp5_01", smg_reload: "mp5_reload_01",
  rifle: "ak47_01", rifle_reload: "ak47_reload_01",
  shotgun: "m870_01", shotgun_reload: "m870_reload_01",
  sniper: "awc_01", sniper_reload: "awc_reload_01",
  machinegun: "m249_01", machinegun_reload: "m249_reload_01",
  punch: "punch_swing_01", knife: "knife_swing_01",
  step_grass: "footstep_grass_01", step_floor: "footstep_wood_01",
  soda: "soda_use_01", pills: "pills_use_01", bandage: "bandage_use_01", medkit: "healthkit_use_01",
  crate_hit: "wood_bullet_hit_01", crate_break: "crate_break_01", leaves: "bush_enter_01",
  explosion: "explosion_01", pin: "frag_pin_01", throw: "frag_throw_01",
  pickup: "ammo_pickup_01", empty: "empty_fire_01", hit: "player_bullet_hit_01",
};

mkdirSync(join(ROOT, "sounds"), { recursive: true });
let ok = 0;
for (const [key, name] of Object.entries(MAP)) {
  const entry = manifest[name];
  if (!entry) throw new Error(`no manifest entry for ${name}`);
  const src = join(ROOT, "sounds", entry.path.replace(/^audio\//, ""));
  if (!existsSync(src)) throw new Error(`missing source ${src}`);
  copyFileSync(src, join(ROOT, "sounds", `${key}.mp3`));
  ok++;
}
console.log(`wrote ${ok} game sounds to sounds/<key>.mp3`);
