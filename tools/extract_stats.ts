/**
 * Extract surviv.io game balance data (weapon / player / item stats)
 * from the downloaded game definitions into JSON + a markdown summary.
 *
 * Source: downloads/survev (open-source recreation of surviv.io, whose
 * object definitions were reverse-engineered from the real game client;
 * cross-checked against the real surviv.io app bundle in
 * downloads/SURVIV.IO-PRO-HACK/default/app.*.js — values match).
 *
 * Run: node --experimental-transform-types tools/extract_stats.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";

import { BulletDefs } from "../downloads/survev/shared/defs/gameObjects/bulletDefs.ts";
import { ExplosionDefs } from "../downloads/survev/shared/defs/gameObjects/explosionsDefs.ts";
import { GearDefs } from "../downloads/survev/shared/defs/gameObjects/gearDefs.ts";
import { GunDefs } from "../downloads/survev/shared/defs/gameObjects/gunDefs.ts";
import { MeleeDefs } from "../downloads/survev/shared/defs/gameObjects/meleeDefs.ts";
import { ThrowableDefs } from "../downloads/survev/shared/defs/gameObjects/throwableDefs.ts";
import { GameConfig } from "../downloads/survev/shared/gameConfig.ts";

type AnyDef = Record<string, any>;

function isBase(def: AnyDef): boolean {
    return def.baseType === undefined;
}

function writeJson(name: string, data: unknown) {
    writeFileSync(`data/${name}`, JSON.stringify(data, null, 2) + "\n");
    console.log(`wrote data/${name}`);
}

mkdirSync("data", { recursive: true });

// ---------- player ----------
const player = (GameConfig as AnyDef).player;
writeJson("player_stats.json", player);

// ---------- guns ----------
const guns: AnyDef = {};
for (const [key, def] of Object.entries(GunDefs) as [string, AnyDef][]) {
    if (!isBase(def) && !def.isDual) continue; // skip cosmetic skins, keep dual variants
    const bullet = BulletDefs[def.bulletType] as AnyDef | undefined;
    const shotsPerSec = def.fireDelay > 0 ? 1 / def.fireDelay : 0;
    const burstFactor = def.fireMode === "burst" && def.burstCount && def.burstDelay
        ? (def.burstCount * def.fireDelay) / (def.burstCount * def.fireDelay + def.burstDelay)
        : 1;
    const dmg = (bullet?.damage ?? 0) * (def.bulletCount ?? 1);
    guns[key] = {
        name: def.name,
        type: def.type,
        fireMode: def.fireMode,
        ammo: def.ammo,
        quality: def.quality,
        isDual: !!def.isDual,
        // attack
        damage: dmg,
        bulletCount: def.bulletCount,
        bulletType: def.bulletType,
        headshotMult: def.headshotMult,
        fireDelay: def.fireDelay,
        fireRate: +(shotsPerSec * burstFactor).toFixed(2),
        dps: +(dmg * shotsPerSec * burstFactor).toFixed(1),
        burstCount: def.burstCount,
        burstDelay: def.burstDelay,
        // accuracy
        moveSpread: def.moveSpread,
        shotSpread: def.shotSpread,
        recoilTime: def.recoilTime,
        // ammo / reload
        maxClip: def.maxClip,
        extendedClip: def.extendedClip,
        reloadTime: def.reloadTime,
        ammoSpawnCount: def.ammoSpawnCount,
        switchDelay: def.switchDelay,
        // ballistics (from bullet def)
        falloff: bullet?.falloff,
        range: bullet?.distance,
        bulletSpeed: bullet?.speed,
        variance: bullet?.variance,
        obstacleDamage: bullet?.obstacleDamage,
        // movement
        speedEquip: def.speed?.equip,
        speedAttack: def.speed?.attack,
    };
}
writeJson("guns.json", guns);

// ---------- bullets ----------
writeJson("bullets.json", BulletDefs);

// ---------- melee ----------
const melee: AnyDef = {};
for (const [key, def] of Object.entries(MeleeDefs) as [string, AnyDef][]) {
    if (!isBase(def)) continue;
    melee[key] = {
        name: def.name,
        damage: def.damage,
        obstacleDamage: def.obstacleDamage,
        armorPiercing: !!def.armorPiercing,
        stonePiercing: !!def.stonePiercing,
        cleave: !!def.cleave,
        cooldownTime: def.attack?.cooldownTime,
        damageTimes: def.attack?.damageTimes,
        rad: def.attack?.rad,
        speedEquip: def.speed?.equip,
        speedAttack: def.speed?.attack,
    };
}
writeJson("melee.json", melee);

// ---------- gear (chest / helmet / backpack / heal / boost / ammo / scope) ----------
writeJson("gear.json", GearDefs);

// ---------- throwables ----------
const throwables: AnyDef = {};
for (const [key, def] of Object.entries(ThrowableDefs) as [string, AnyDef][]) {
    const exp = ExplosionDefs[def.explosionType] as AnyDef | undefined;
    throwables[key] = {
        name: def.name,
        fuseTime: def.fuseTime,
        cookable: def.cookable,
        explodeOnImpact: def.explodeOnImpact,
        throwSpeed: def.throwPhysics?.speed,
        radius: def.rad,
        explosionType: def.explosionType,
        explosionDamage: exp?.damage,
        explosionRadius: exp?.rad,
        shrapnelCount: exp?.shrapnelCount,
    };
}
writeJson("throwables.json", throwables);
writeJson("explosions.json", ExplosionDefs);

// ---------- markdown summary ----------
function r(n: number | undefined, digits = 2): string {
    if (n === undefined) return "—";
    return Number.isInteger(n) ? String(n) : n.toFixed(digits).replace(/\.?0+$/, "");
}

const lines: string[] = [];
lines.push("# surviv.io — игровые параметры (extracted stats)");
lines.push("");
lines.push("Источник: `downloads/survev` (открытый ремейк surviv.io — данные вытащены из реального клиента игры и совпадают с бандлом `surviv.io/js/app.*.js`, см. `downloads/SURVIV.IO-PRO-HACK/default/`).");
lines.push("Полные данные: `data/*.json`. Значения в «клетках»/секундах как в движке игры.");
lines.push("");

lines.push("## Игрок");
lines.push("");
lines.push("| Параметр | Значение | Описание |");
lines.push("|---|---|---|");
const playerRows: [string, number, string][] = [
    ["HP (health)", player.health, "базовое здоровье"],
    ["HP при возрождении (reviveHealth)", player.reviveHealth, "после поднятия тиммейтом"],
    ["Скорость (moveSpeed)", player.moveSpeed, "базовая скорость передвижения, ед/сек"],
    ["Штраф воды (waterSpeedPenalty)", player.waterSpeedPenalty, "−ед/сек в воде"],
    ["Бонус адреналина (boostMoveSpeed)", player.boostMoveSpeed, "+ед/сек при boost > 50%"],
    ["Бонус haste (hasteSpeedBonus)", player.hasteSpeedBonus, "+ед/сек (перк Haste)"],
    ["Скорость ранен (downedMoveSpeed)", player.downedMoveSpeed, "ед/сек при knockdown"],
    ["Шанс хедшота (headshotChance)", player.headshotChance, "доля попаданий в голову"],
    ["Таймер воскрешения (reviveDuration)", player.reviveDuration, "сек"],
    ["Радиус воскрешения (reviveRange)", player.reviveRange, "ед"],
    ["Радиус игрока (radius)", player.radius, "ед"],
    ["Интеракция (maxInteractionRad)", player.maxInteractionRad, "радиус подбора/действий, ед"],
    ["Boost decay (boostDecay)", player.boostDecay, "убыль адреналина, ед/сек"],
    ["Урон газа — тик (gas.damageTickRate)", player.gasDamageTick ?? (GameConfig as AnyDef).gas.damageTickRate, "раз в секунду"],
];
for (const [k, v, d] of playerRows) lines.push(`| ${k} | ${r(v)} | ${d} |`);
lines.push("");

lines.push("## Бонусы скорости в сумме");
lines.push("");
lines.push("`факт. скорость = moveSpeed(12) + speed.equip оружия + speed.attack (после выстрела) − штрафы (вода/приготовление гранаты) + бонусы (адреналин/haste)`. Melee в руках даёт `speed.equip` обычно +0.5.");
lines.push("");

lines.push("## Стволы (оружие)");
lines.push("");
lines.push("DPS = урон × выстрелов/сек (для дроби — суммарно по дробинам). Falloff — множитель урона на максимальной дальности (`range`).");
lines.push("");
lines.push("| Оружие | Режим | Патроны | Урон | HS× | Выстр/с | DPS | Магазин | Перезарядка | Разброс (move/shot) | Скор. пули | Дальность | Falloff | Скорость equip/attack |");
lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
const gunRows = Object.entries(guns)
    .sort((a, b) => (b[1].dps ?? 0) - (a[1].dps ?? 0));
for (const [, g] of gunRows) {
    lines.push(`| ${g.name}${g.isDual ? " (dual)" : ""} | ${g.fireMode} | ${g.ammo} | ${r(g.damage, 1)} (${g.bulletCount > 1 ? g.bulletCount + "×дробь" : "1 патр."}) | ${r(g.headshotMult, 1)} | ${r(g.fireRate)} | ${r(g.dps, 0)} | ${r(g.maxClip)}${g.extendedClip ? "/" + g.extendedClip : ""} | ${r(g.reloadTime, 1)} с | ${r(g.moveSpread, 1)}/${r(g.shotSpread, 1)} | ${r(g.bulletSpeed, 0)} | ${r(g.range, 0)} | ${r(g.falloff, 2)} | ${r(g.speedEquip, 1)}/${r(g.speedAttack, 1)} |`);
}
lines.push("");
lines.push("Для дробовиков `damage` — суммарный урон всех дробин; `bulletCount` — их количество. Урон одной дробины = damage / bulletCount.");
lines.push("");

lines.push("## Ближний бой (melee)");
lines.push("");
lines.push("| Оружие | Урон | Урон по препятствиям | Кулдаун | Радиус | Пробивает броню | Скорость equip |");
lines.push("|---|---|---|---|---|---|---|");
for (const [, m] of Object.entries(melee)) {
    lines.push(`| ${m.name} | ${r(m.damage, 1)} | ${r(m.obstacleDamage, 2)} | ${r(m.cooldownTime, 2)} с | ${r(m.rad, 2)} | ${m.armorPiercing ? "да" : "нет"} | ${r(m.speedEquip, 1)} |`);
}
lines.push("");
lines.push("Медленный кулак (fists alt-атака) и топор имеют 2 фазы урона (`damageTimes`) — моменты времени после свинга, когда наносится урон.");
lines.push("");

lines.push("## Броня и шлемы (снижение урона)");
lines.push("");
lines.push("| Предмет | Уровень | Снижение урона |");
lines.push("|---|---|---|");
for (const [key, g] of Object.entries(GearDefs) as [string, AnyDef][]) {
    if (g.type === "chest") lines.push(`| ${g.name} | ${g.level} | ${r((g.damageReduction ?? 0) * 100, 0)}% |`);
}
for (const [key, g] of Object.entries(GearDefs) as [string, AnyDef][]) {
    if (g.type === "helmet") lines.push(`| ${g.name} | ${g.level} | ${r((g.damageReduction ?? 0) * 100, 0)}% |`);
}
lines.push("");
lines.push("### Рюкзаки — вместимость");
lines.push("");
lines.push("| Рюкзак | Уровень | Вместимость |");
lines.push("|---|---|---|");
for (const [, g] of Object.entries(GearDefs) as [string, AnyDef][]) {
    if (g.type === "backpack" && !g.baseType) lines.push(`| ${g.name} | ${g.level} | ${JSON.stringify(g.maxCapacity ?? g.capacity ?? g.maxCount ?? {})} |`);
}
lines.push("");

lines.push("## Лечение и ускорение");
lines.push("");
lines.push("| Предмет | Время применения | Лечение | Макс. HP до | Примечание |");
lines.push("|---|---|---|---|---|");
for (const [, g] of Object.entries(GearDefs) as [string, AnyDef][]) {
    if (g.type === "heal") lines.push(`| ${g.name} | ${r(g.useTime, 1)} с | ${r(g.heal, 1)} | ${r(g.maxHeal, 0)} | |`);
    if (g.type === "boost") lines.push(`| ${g.name} | ${r(g.useTime, 1)} с | +${r(g.boost, 1)} boost | — | адреналин: ускорение и лечение со временем |`);
}
lines.push("");

lines.push("## Гранаты / throwable");
lines.push("");
lines.push("| Предмет | Фьюз | Взрыв по касанию | Урон взрыва | Радиус взрыва | Осколки |");
lines.push("|---|---|---|---|---|---|");
for (const [, t] of Object.entries(throwables)) {
    lines.push(`| ${t.name} | ${r(t.fuseTime, 1)} с | ${t.explodeOnImpact ? "да" : "нет"} | ${r(t.explosionDamage, 0)} | ${t.explosionRadius ? r(t.explosionRadius.min, 1) + "–" + r(t.explosionRadius.max, 1) : "—"} | ${r(t.shrapnelCount, 0)} |`);
}
lines.push("");

writeFileSync("surviv_stats_report.md", lines.join("\n") + "\n");
console.log("wrote surviv_stats_report.md");
