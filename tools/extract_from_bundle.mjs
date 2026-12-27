/**
 * Extract surviv.io balance data directly from the real game bundle
 * (downloads/SURVIV.IO-PRO-HACK/default/app.*.js — copies of surviv.io/js/app.*.js).
 *
 * Each game object type lives in a webpack module as a plain JS object literal
 * (e.g. e.exports={mp5:{name:"MP5",...}}). We locate a marker key, find the
 * innermost enclosing "{...}" span, and evaluate that object literal.
 *
 * Run: node tools/extract_from_bundle.mjs
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const BUNDLES = [
    "../downloads/SURVIV.IO-PRO-HACK/default/app.e35f7ad3.js",
    "../downloads/SURVIV.IO-PRO-HACK/default/app.bd216fc3.js",
    "../downloads/SURVIV.IO-PRO-HACK/default/app.09f8f567.js",
    "../downloads/SURVIV.IO-PRO-HACK/default/app.0417a613.js",
];

// marker key starts a known base def; its map encloses the marker
const TARGETS = {
    guns: { marker: 'mp5:{name:"MP5",type:"gun"', key: "mp5" },
    bullets: { marker: 'bullet_mp5:{type:"bullet"', key: "bullet_mp5" },
    melee: { marker: 'fists:{name:"Fists",type:"melee"', key: "fists" },
    gear: { marker: 'chest01:{name:"Level 1 Vest"', key: "chest01" },
    throwables: { marker: 'frag:{name:"Frag Grenade",type:"throwable"', key: "frag" },
    explosions: { marker: 'explosion_frag:{type:"explosion"', key: "explosion_frag" },
    config: { marker: "player:{radius:1,maxVisualRadius:3.75", key: "player" },
};

/** Scan a JS object-literal text starting at `start` ("{") and return its end index. */
function matchBrace(src, start) {
    let depth = 0;
    let i = start;
    while (i < src.length) {
        const c = src[i];
        if (c === '"' || c === "'") {
            const quote = c;
            i++;
            while (i < src.length && src[i] !== quote) {
                if (src[i] === "\\") i++;
                i++;
            }
        } else if (c === "{") depth++;
        else if (c === "}") {
            depth--;
            if (depth === 0) return i;
        }
        i++;
    }
    throw new Error("unbalanced braces");
}

/** Evaluate an object literal that may call helper fns (defineSkin-style) on entries. */
function evalLiteral(text) {
    // Self-similar stub: callable, and any property access returns the same stub,
    // so helper chains like util.mergeDeep(...) or defineSkin("x", {...}) don't break.
    const stub = new Proxy(function stubFn(...args) {
        // defineSkin(baseType, params) -> merged def tagged with baseType
        if (typeof args[0] === "string" && typeof args[1] === "object") {
            return { ...args[1], baseType: args[0] };
        }
        return args[1] ?? args[0];
    }, {
        get: (t, prop) => {
            if (prop === Symbol.toPrimitive) return () => 0;
            if (prop === "toString") return () => "stub";
            return stub;
        },
    });
    const globals = { Math, JSON, Number, String, Boolean, Array, Object, parseInt, parseFloat, isNaN, undefined };
    const scope = new Proxy(globals, {
        has: () => true,
        get: (t, prop) => {
            if (prop === Symbol.unscopables) return undefined;
            return prop in t ? t[prop] : stub;
        },
    });
    return new Function("scope", `with (scope) { return (${text}); }`)(scope);
}

/** Find the innermost object literal enclosing the marker and evaluate it. */
function extractMap(src, marker, key) {
    const idx = src.indexOf(marker);
    if (idx < 0) throw new Error(`marker not found: ${marker}`);
    // candidate "{" positions before the marker, nearest first
    const candidates = [];
    for (let i = idx - 1; i >= 0 && candidates.length < 5000; i--) {
        if (src[i] === "{") candidates.push(i);
    }
    for (const start of candidates) {
        let end;
        try {
            end = matchBrace(src, start);
        } catch {
            continue;
        }
        if (end <= idx || !src.slice(start, end + 1).includes(marker)) continue;
        let value;
        try {
            value = evalLiteral(src.slice(start, end + 1));
        } catch {
            continue;
        }
        if (value && typeof value === "object" && value[key] && typeof value[key] === "object") {
            return value;
        }
    }
    throw new Error("enclosing map not found for " + marker);
}

function extract(src, name) {
    const { marker, key } = TARGETS[name];
    return extractMap(src, marker, key);
}

mkdirSync("data/bundle", { recursive: true });

const main = readFileSync(new URL(BUNDLES[0], import.meta.url), "utf8");
for (const name of Object.keys(TARGETS)) {
    const map = extract(main, name);
    const n = Array.isArray(map) ? map.length : Object.keys(map).length;
    console.log(`${name}: ${n} entries`);
    writeFileSync(`data/bundle/${name}.json`, JSON.stringify(map, null, 2) + "\n");
}

// player config lives inside the big config map
const config = extract(main, "config");
writeFileSync("data/bundle/player.json", JSON.stringify(config.player, null, 2) + "\n");
console.log("wrote data/bundle/player.json");

// verify all 4 bundles agree on gun data
for (const b of BUNDLES.slice(1)) {
    const src = readFileSync(new URL(b, import.meta.url), "utf8");
    const same = JSON.stringify(extract(src, "guns")) === JSON.stringify(extract(main, "guns"));
    console.log(`${b.split("/").pop()}: guns identical = ${same}`);
}
