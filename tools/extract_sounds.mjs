/**
 * Extract the full sound system from the real surviv.io bundle:
 * - Sounds manifest (name -> mp3 path, volume, category)
 * - Groups (random variation pools, e.g. footsteps)
 * - Channels / Reverb defs
 * - Usage map: which item/action references which sound names
 * Also copies all mp3 files into sounds/ and cross-checks manifest vs files.
 *
 * Run: node tools/extract_sounds.mjs
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BUNDLE = "../downloads/SURVIV.IO-PRO-HACK/default/app.e35f7ad3.js";
const AUDIO_SRC = fileURLToPath(new URL("../downloads/survev/client/public/audio", import.meta.url));

function matchBrace(src, start) {
    let depth = 0, i = start;
    while (i < src.length) {
        const c = src[i];
        if (c === '"' || c === "'") {
            const q = c; i++;
            while (i < src.length && src[i] !== q) { if (src[i] === "\\") i++; i++; }
        } else if (c === "{") depth++;
        else if (c === "}") { depth--; if (depth === 0) return i; }
        i++;
    }
    throw new Error("unbalanced braces");
}

function evalLiteral(text) {
    const stub = new Proxy(function f(...a) {
        return typeof a[0] === "string" && typeof a[1] === "object" ? { ...a[1], baseType: a[0] } : (a[1] ?? a[0]);
    }, {
        get: (t, p) => p === Symbol.toPrimitive ? () => 0 : (p === "toString" ? () => "stub" : stub),
    });
    const g = { Math, JSON, Number, String, Boolean, Array, Object, parseInt, parseFloat, isNaN, undefined };
    const scope = new Proxy(g, {
        has: () => true,
        get: (t, p) => p === Symbol.unscopables ? undefined : (p in t ? t[p] : stub),
    });
    return new Function("scope", `with (scope) { return (${text}); }`)(scope);
}

function extractMap(src, marker, key) {
    const idx = src.indexOf(marker);
    if (idx < 0) throw new Error(`marker not found: ${marker}`);
    const candidates = [];
    for (let i = idx - 1; i >= 0 && candidates.length < 5000; i--) if (src[i] === "{") candidates.push(i);
    for (const start of candidates) {
        let end;
        try { end = matchBrace(src, start); } catch { continue; }
        if (end <= idx || !src.slice(start, end + 1).includes(marker)) continue;
        let value;
        try { value = evalLiteral(src.slice(start, end + 1)); } catch { continue; }
        if (value && typeof value === "object" && value[key] && typeof value[key] === "object") return value;
    }
    throw new Error("enclosing map not found for " + marker);
}

const src = readFileSync(new URL(BUNDLE, import.meta.url), "utf8");

// ---- 1. sound module: {Sounds:{players,...},Groups:...,Channels:...,Reverb:...}
const soundModule = extractMap(src, "Sounds:{players:", "Sounds");
const Sounds = soundModule.Sounds;
const Groups = soundModule.Groups ?? {};
const Channels = soundModule.Channels ?? soundModule.channels ?? {};
const Reverb = soundModule.Reverb ?? soundModule.reverb ?? {};
console.log(`Sounds groups: ${Object.keys(Sounds).join(", ")}`);

const manifest = {};
for (const [group, entries] of Object.entries(Sounds)) {
    for (const [name, def] of Object.entries(entries)) {
        manifest[name] = { group, path: def.path, volume: def.volume, maxInstances: def.maxInstances, preload: def.preload };
    }
}
console.log(`manifest: ${Object.keys(manifest).length} sounds`);

mkdirSync("data", { recursive: true });
writeFileSync("data/sounds_manifest.json", JSON.stringify(manifest, null, 2) + "\n");
writeFileSync("data/sounds_groups.json", JSON.stringify({ Groups, Channels, Reverb }, null, 2) + "\n");
console.log("wrote data/sounds_manifest.json, data/sounds_groups.json");

// ---- 2. usage: field-name -> sound names, scanned across the whole bundle
const usage = {};
for (const name of Object.keys(manifest)) {
    const needle = `:"${name}"`;
    let i = src.indexOf(needle);
    while (i >= 0) {
        // field key right before the colon
        let j = i - 1;
        while (j >= 0 && /[\w$]/.test(src[j])) j--;
        const field = src.slice(j + 1, i);
        (usage[field] ??= []).push(name);
        i = src.indexOf(needle, i + needle.length);
    }
}
for (const k of Object.keys(usage)) usage[k] = [...new Set(usage[k])].sort();
writeFileSync("data/sounds_usage.json", JSON.stringify(usage, null, 2) + "\n");
console.log(`wrote data/sounds_usage.json (${Object.keys(usage).length} fields)`);

// ---- 3. per-item usage from already extracted game defs
const itemSounds = {};
for (const file of ["guns", "melee", "gear", "throwables", "explosions"]) {
    const defs = JSON.parse(readFileSync(`data/bundle/${file}.json`, "utf8"));
    for (const [key, def] of Object.entries(defs)) {
        const snd = def.sound ?? (def.type === "throwable" ? undefined : undefined);
        if (snd && typeof snd === "object") {
            itemSounds[`${file}:${key}`] = { name: def.name, sounds: snd };
        }
    }
}
writeFileSync("data/sounds_items.json", JSON.stringify(itemSounds, null, 2) + "\n");
console.log(`wrote data/sounds_items.json (${Object.keys(itemSounds).length} items)`);

// ---- 4. copy mp3 files into sounds/
mkdirSync("sounds", { recursive: true });
let copied = 0;
function copyDir(sub) {
    mkdirSync(join("sounds", sub), { recursive: true });
    for (const f of readdirSync(join(AUDIO_SRC, sub))) {
        copyFileSync(join(AUDIO_SRC, sub, f), join("sounds", sub, f));
        copied++;
    }
}
for (const sub of readdirSync(AUDIO_SRC)) {
    if (statSync(join(AUDIO_SRC, sub)).isDirectory()) copyDir(sub);
}
console.log(`copied ${copied} mp3 files to sounds/`);

// ---- 5. cross-check manifest vs files
const diskFiles = new Set();
for (const sub of readdirSync(AUDIO_SRC)) {
    for (const f of readdirSync(join(AUDIO_SRC, sub))) diskFiles.add(`${sub}/${f}`);
}
const missing = [];   // in manifest, no file
const extra = [];     // file, not in manifest
for (const [name, def] of Object.entries(manifest)) {
    const rel = def.path.replace(/^audio\//, "");
    if (!diskFiles.has(rel)) missing.push(`${name} -> ${def.path}`);
}
for (const f of diskFiles) {
    if (!Object.values(manifest).some((d) => d.path === `audio/${f}`)) extra.push(f);
}
writeFileSync("data/sounds_check.json", JSON.stringify({ missing, extra, totalManifest: Object.keys(manifest).length, totalFiles: diskFiles.size }, null, 2) + "\n");
console.log(`manifest vs files: ${missing.length} missing, ${extra.length} extra`);
for (const m of missing) console.log("  MISSING:", m);
for (const e of extra) console.log("  EXTRA:", e);
