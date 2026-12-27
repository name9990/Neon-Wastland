/**
 * Build the final surviv.io stats report from extracted data.
 *
 * Primary source for combat stats: data/bundle/*.json — extracted from the real
 * surviv.io game bundle (app.e35f7ad3.js, the latest client version).
 * Movement / server-side values: data/player_stats.json + bagSizes from the
 * survev reconstruction (server values are never shipped to the client).
 *
 * Run: node tools/build_report.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";

const guns = JSON.parse(readFileSync("data/bundle/guns.json", "utf8"));
const bullets = JSON.parse(readFileSync("data/bundle/bullets.json", "utf8"));
const melee = JSON.parse(readFileSync("data/bundle/melee.json", "utf8"));
const gear = JSON.parse(readFileSync("data/bundle/gear.json", "utf8"));
const throwables = JSON.parse(readFileSync("data/bundle/throwables.json", "utf8"));
const explosions = JSON.parse(readFileSync("data/bundle/explosions.json", "utf8"));
const playerClient = JSON.parse(readFileSync("data/bundle/player.json", "utf8"));
const playerServer = JSON.parse(readFileSync("data/player_stats.json", "utf8"));

// bagSizes lives in the survev game config (server-side)
const gameConfigSrc = readFileSync("downloads/survev/shared/gameConfig.ts", "utf8");
const bagSizesMatch = gameConfigSrc.match(/bagSizes:\s*\{([\s\S]*?)\}\s*satisfies/);
const bagSizes = {};
if (bagSizesMatch) {
    for (const line of bagSizesMatch[1].split("\n")) {
        const m = line.match(/^\s*"?([\w]+)"?:\s*\[([^\]]+)\]/);
        if (m) bagSizes[m[1]] = m[2].split(",").map((s) => Number(s.trim()));
    }
}

function r(n, digits = 2) {
    if (n === undefined || n === null) return "—";
    if (Number.isInteger(n)) return String(n);
    return String(+n.toFixed(digits));
}

function fireStats(def) {
    const pellets = def.bulletCount ?? 1;
    let rate;
    if (def.fireMode === "burst" && def.burstCount) {
        const cycle = Math.max(def.fireDelay, (def.burstCount - 1) * (def.burstDelay ?? 0));
        rate = def.burstCount / cycle;
    } else {
        rate = 1 / def.fireDelay;
    }
    const bullet = bullets[def.bulletType] ?? {};
    const dmg = (bullet.damage ?? 0) * pellets;
    return { pellets, rate, dmg, dps: dmg * rate, bullet };
}

const gunRows = Object.entries(guns)
    .map(([key, def]) => ({ key, def, ...fireStats(def) }))
    .filter(({ def }) => def.type === "gun")
    .sort((a, b) => b.dps - a.dps);

const summary = {};
for (const { key, def, pellets, rate, dmg, dps, bullet } of gunRows) {
    summary[key] = {
        name: def.name,
        fireMode: def.fireMode,
        ammo: def.ammo,
        damagePerShot: +dmg.toFixed(2),
        pellets,
        headshotMult: def.headshotMult,
        fireRate: +rate.toFixed(2),
        dps: +dps.toFixed(1),
        maxClip: def.maxClip,
        extendedClip: def.extendedClip,
        reloadTime: def.reloadTime,
        fireDelay: def.fireDelay,
        moveSpread: def.moveSpread,
        shotSpread: def.shotSpread,
        falloff: bullet.falloff,
        range: bullet.distance,
        bulletSpeed: bullet.speed,
        speedEquip: def.speed?.equip,
        speedAttack: def.speed?.attack,
    };
}
writeFileSync("data/guns_summary.json", JSON.stringify(summary, null, 2) + "\n");

const L = [];
L.push("# surviv.io — параметры игры (HP, атака, скорость и др.)");
L.push("");
L.push("## Источники");
L.push("");
L.push("- **Боевые параметры** (оружие, броня, лечение, гранаты, HP) — извлечены напрямую из **реального клиентского файла игры** `app.e35f7ad3.js` (`surviv.io/js/app.*.js`, последняя версия клиента; всего скачано 4 версии бандла в `downloads/SURVIV.IO-PRO-HACK/default/`).");
L.push("- **Скорость передвижения и серверные значения** — клиенту не передаются, взяты из открытого ремейка [survev](https://github.com/survev/survev) (`downloads/survev`, значения, реконструированные из оригинального сервера), отмечены «≈».");
L.push("- Полные «сырые» данные: `data/bundle/*.json` (реальный клиент), `data/*.json` (survev), сводка по стволам: `data/guns_summary.json`.");
L.push("- Скрипты извлечения: `tools/extract_from_bundle.mjs`, `tools/extract_stats.ts`, `tools/build_report.mjs`.");
L.push("");
L.push("## Игрок");
L.push("");
L.push("| Параметр | Значение | Источник |");
L.push("|---|---|---|");
L.push(`| Здоровье (HP) | **${playerClient.health}** | клиент игры |`);
L.push(`| HP после воскрешения | ${playerClient.reviveHealth} | клиент игры |`);
L.push(`| Время воскрешения | ${playerClient.reviveDuration} с | клиент игры |`);
L.push(`| Радиус воскрешения | ${playerClient.reviveRange} м | клиент игры |`);
L.push(`| Радиус игрока (хитбокс) | ${playerClient.radius} м | клиент игры |`);
L.push(`| Радиус взаимодействия (подбор лута) | ${playerClient.maxInteractionRad} м | клиент игры |`);
L.push(`| Скорость передвижения | **${playerServer.moveSpeed} м/с** | ≈ сервер (survev) |`);
L.push(`| Скорость с ножом в руках | ${playerServer.moveSpeed} + 1 = ${playerServer.moveSpeed + 1} м/с | ≈ сервер (melee speed.equip = +1) |`);
L.push(`| Штраф в воде | −${playerServer.waterSpeedPenalty} м/с | ≈ сервер |`);
L.push(`| Штраф при приготовлении гранаты | −${playerServer.cookSpeedPenalty} м/с | ≈ сервер |`);
L.push(`| Бонус адреналина (boost > 50%) | +${playerServer.boostMoveSpeed} м/с | ≈ сервер |`);
L.push(`| Бонус Haste (перк) | +${playerServer.hasteSpeedBonus} м/с | ≈ сервер |`);
L.push(`| Скорость в «раненом» состоянии (knockdown) | ${playerServer.downedMoveSpeed} м/с | ≈ сервер |`);
L.push(`| Шанс выстрела в голову | ${playerServer.headshotChance * 100}% | ≈ сервер |`);
L.push(`| Урон в голову (headshot mult) | ×2 (у большинства стволов; ×1.5 у дроби и некоторых снайперок) | клиент игры |`);
L.push(`| Скорость смены оружия (базовая) | ${playerClient.baseSwitchDelay} с | клиент игры |`);
L.push(`| Tick кровотечения (bleed) | 1/с | клиент игры |`);
L.push("");
L.push("Формула скорости: `12 + speed.equip оружия + speed.attack (замедление после выстрела, обычно отрицательное) − штрафы + бонусы`.");
L.push("");

L.push("## Оружие (стволы)");
L.push("");
L.push("DPS = урон за выстрел (сумма дробин) × выстрелов в секунду. Для очередных (burst) — 3 очереди: цикл = max(fireDelay, (n−1)×burstDelay). Falloff — доля урона на пределе дальности. Spread — разброс (move/shot, градусы).");
L.push("");
L.push("| Оружие | Режим | Патрон | Урон/выстр. | Дробин | HS× | Выстр/с | DPS | Магазин | Перезарядка | Разброс m/s | Дальность | Falloff | Скор. пули | speed equip/attack |");
L.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const { def, pellets, rate, dmg, dps, bullet } of gunRows) {
    L.push(`| ${def.name}${def.isDual ? " (dual)" : ""} | ${def.fireMode} | ${def.ammo} | ${r(dmg, 1)} | ${pellets} | ${r(def.headshotMult, 1)} | ${r(rate)} | ${r(dps, 0)} | ${def.maxClip}${def.extendedClip ? "/" + def.extendedClip : ""} | ${r(def.reloadTime, 2)} с | ${r(def.moveSpread, 1)}/${r(def.shotSpread, 1)} | ${r(bullet.distance, 0)} | ${r(bullet.falloff, 2)} | ${r(bullet.speed, 0)} | ${r(def.speed?.equip, 1)}/${r(def.speed?.attack, 1)} |`);
}
L.push("");
L.push("Примечания:");
L.push("- Дробовики: урон/выстр. — суммарно по всем дробинам (урон одной дробины = урон/дробин); дальность указана для полного урона, дальше срабатывает falloff.");
L.push("- Стволы с пометкой (dual) — стрельба из двух оружий по очереди, fireDelay уже учитывает чередование.");
L.push("- Урон по препятствиям (ящики, двери) = урон × obstacleDamage (обычно ×1; PKP/PKM — ×2 к преградам).");
L.push("- AWM-S — самое мощное: 180 урона (HS×1 — бонуса к голове нет, и так убивает с одного попадания).");
L.push("- DPS — теоретический, без учёта перезарядки и размера магазина (напр. MP220 — 2 выстрела по 112.5, потом 2.7 с перезарядки).");
L.push("- USAS-12, Potato Cannon, Spud Gun, Flare Gun наносят урон преимущественно **взрывом** (см. таблицу гранат/взрывов: explosion_usas 42, explosion_potato_cannonball 95, explosion_potato_smgshot 12), их «пулевой» DPS в таблице занижен.");
L.push("");

L.push("## Ближний бой (melee)");
L.push("");
L.push("| Оружие | Урон | Кулдаун | DPS | Радиус удара | Урон по преградам | Пробивает броню |");
L.push("|---|---|---|---|---|---|---|");
const meleeRows = Object.values(melee)
    .filter((m) => m.type === "melee")
    .sort((a, b) => b.damage - a.damage);
for (const m of meleeRows) {
    const cd = m.attack?.cooldownTime ?? 0;
    L.push(`| ${m.name} | ${r(m.damage, 0)} | ${r(cd, 3)} с | ${cd ? r(m.damage / cd, 1) : "—"} | ${r(m.attack?.rad, 2)} | ${r(m.obstacleDamage, 2)} | ${m.armorPiercing ? "да" : "нет"} |`);
}
L.push("");
L.push("У всех оружий ближнего боя `speed.equip = +1` м/с (бег с ножом быстрее). Урон наносится в моменты `attack.damageTimes` после начала свинга.");
L.push("");

L.push("## Броня и шлемы");
L.push("");
L.push("| Предмет | Ур. | Снижение урона | Эффективный HP* |");
L.push("|---|---|---|---|");
for (const g of Object.values(gear)) {
    if (g.type === "chest") {
        L.push(`| ${g.name} | ${g.level} | ${r(g.damageReduction * 100, 0)}% | ${r(100 / (1 - g.damageReduction), 0)} |`);
    }
}
for (const g of Object.values(gear)) {
    if (g.type === "helmet") {
        L.push(`| ${g.name} | ${g.level} | ${r(g.damageReduction * 100, 0)}% (по голове) | — |`);
    }
}
L.push("");
L.push("\\* Эффективный HP по корпусу = 100 / (1 − снижение). Шлем уменьшает только урон в голову (базовый headshot ×2 сначала применяется, затем снижение шлема).");
L.push("");

L.push("## Лечение и ускорение");
L.push("");
L.push("| Предмет | Время | Эффект | Макс. HP |");
L.push("|---|---|---|---|");
for (const g of Object.values(gear)) {
    if (g.type === "heal") L.push(`| ${g.name} | ${r(g.useTime, 1)} с | +${r(g.heal, 0)} HP | ${r(g.maxHeal, 0)} |`);
}
for (const g of Object.values(gear)) {
    if (g.type === "boost") L.push(`| ${g.name} | ${r(g.useTime, 1)} с | +${r(g.boost, 0)} адреналина | — |`);
}
L.push("");
L.push("Адреналин (boost) даёт ускорение +1.85 м/с при >50% и постепенно лечит (0.5–1.75 HP/с, убывает со временем — decay 0.375/с).");
L.push("");

L.push("## Гранаты и взрывы");
L.push("");
L.push("| Граната | Фьюз | Урон взрыва | Радиус | Осколки |");
L.push("|---|---|---|---|---|");
for (const t of Object.values(throwables)) {
    const exp = explosions[t.explosionType] ?? {};
    if (exp.damage === undefined) continue;
    const rad = exp.rad ? `${r(exp.rad.min, 1)}–${r(exp.rad.max, 1)}` : "—";
    L.push(`| ${t.name} | ${t.fuseTime > 100 ? "подрыв по касанию/таймеру" : r(t.fuseTime, 1) + " с"} | ${r(exp.damage, 0)} | ${rad} | ${exp.shrapnelCount ?? 0} |`);
}
L.push("");
L.push("Урон взрыва уменьшается с расстоянием от центра (rad.min → rad.max). Осколки наносят дополнительный урон.");
L.push("");

L.push("## Вместимость рюкзаков (по уровням 0–4)");
L.push("");
const BAG_LEVELS = ["Pouch", "Small Pack", "Regular Pack", "Military Pack", "Tactical Pack"];
L.push("| Тип | " + BAG_LEVELS.map((b, i) => `${i} — ${b}`).join(" | ") + " |");
L.push("|---|---|---|---|---|---|");
for (const [name, caps] of Object.entries(bagSizes)) {
    L.push(`| ${name} | ${caps.join(" | ")} |`);
}
L.push("");

L.push("## Прочее");
L.push("");
L.push(`- Красная зона (газ): урон растёт со временем, тик каждые ${2} с (survev: gas.damageTickRate).`);
L.push("- Очки брони и шлема не восстанавливаются; лечение восстанавливает только HP.");
L.push("- Значения соответствуют последней версии клиента surviv.io (бандл `app.e35f7ad3.js`, версия с PKM, Hawk 12G); старые бандлы отличаются лишь мелочами (например, M1911 fireDelay 0.13 → 0.1).");
L.push("");

writeFileSync("surviv_stats_report.md", L.join("\n") + "\n");
console.log("wrote surviv_stats_report.md (" + L.length + " lines)");
console.log("wrote data/guns_summary.json (" + gunRows.length + " guns)");
