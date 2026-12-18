const $ = (id) => document.getElementById(id);
const canvas = $('gameCanvas');
const ctx = canvas.getContext('2d');
const minimap = $('minimap');
const mapCtx = minimap.getContext('2d');

const TAU = Math.PI * 2;
const WORLD_SIZE = 3000;
const RUN_DURATION = 180;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;
const random = (min, max) => min + Math.random() * (max - min);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pad = (value, length = 2) => String(value).padStart(length, '0');
const formatTime = (seconds) => {
  const safe = Math.max(0, Math.ceil(seconds));
  return `${pad(Math.floor(safe / 60))}:${pad(safe % 60)}`;
};

let width = window.innerWidth;
let height = window.innerHeight;
let dpr = 1;
let state = 'menu';
let gameMode = 'tactical';
let player;
let camera = { x: WORLD_SIZE / 2, y: WORLD_SIZE / 2, shake: 0 };
let buildings = [];
let lights = [];
let enemies = [];
let bullets = [];
let enemyBullets = [];
let pickups = [];
let particles = [];
let effects = [];
let run;
let upgradeLevels = {};
let keys = new Set();
let mouse = { x: width / 2, y: height / 2, active: false, down: false };
let touchMove = { x: 0, y: 0, active: false };
let lastFrame = performance.now();
let bannerToken = 0;
let toastToken = 0;
let damageFlash = 0;
let nextEntityId = 1;

const upgradeDefinitions = [
  {
    id: 'damage', icon: '↗', type: 'OFFENSE', name: 'АМПЛИФИКАЦИЯ', description: 'Урон пульсового орудия увеличен на 25%.', max: 6,
    apply: () => { player.damage *= 1.25; },
  },
  {
    id: 'rate', icon: '≋', type: 'OFFENSE', name: 'БЫСТРЫЙ ПУЛЬС', description: 'Скорострельность увеличена на 18%.', max: 6,
    apply: () => { player.fireRate *= 1.18; },
  },
  {
    id: 'multishot', icon: '⋔', type: 'WEAPON', name: 'РАСЩЕПЛЕНИЕ', description: 'Добавить ещё один снаряд к каждой залповой волне.', max: 3,
    apply: () => { player.multishot += 1; },
  },
  {
    id: 'pierce', icon: '↦', type: 'WEAPON', name: 'ПРОБИТИЕ', description: 'Снаряды проходят сквозь ещё одного противника.', max: 4,
    apply: () => { player.pierce += 1; },
  },
  {
    id: 'crit', icon: '✦', type: 'PRECISION', name: 'КРИТИЧЕСКИЙ УЗЕЛ', description: 'Шанс критического урона увеличен на 8%.', max: 5,
    apply: () => { player.crit = Math.min(0.75, player.crit + 0.08); },
  },
  {
    id: 'speed', icon: '»', type: 'MOBILITY', name: 'НЕЙРО-ИМПУЛЬС', description: 'Скорость передвижения увеличена на 12%.', max: 5,
    apply: () => { player.speed *= 1.12; },
  },
  {
    id: 'dash', icon: '⇥', type: 'MOBILITY', name: 'БЫСТРЫЙ РЫВОК', description: 'Перезарядка рывка сокращена на 20%.', max: 4,
    apply: () => { player.dashMax = Math.max(1.1, player.dashMax * 0.8); },
  },
  {
    id: 'health', icon: '＋', type: 'DEFENSE', name: 'РЕМОНТ КОРПУСА', description: 'Максимум HP увеличен на 25. Здоровье восстановлено.', max: 6,
    apply: () => { player.maxHp += 25; player.hp = Math.min(player.maxHp, player.hp + 35); },
  },
  {
    id: 'shield', icon: '◇', type: 'DEFENSE', name: 'КАПСУЛА ЩИТА', description: 'Максимум щита увеличен на 20. Щит полностью заряжен.', max: 5,
    apply: () => { player.maxShield += 20; player.shield = player.maxShield; },
  },
  {
    id: 'magnet', icon: '∩', type: 'UTILITY', name: 'ТЯГОВОЕ ПОЛЕ', description: 'Радиус захвата опытовых чипов увеличен на 45.', max: 5,
    apply: () => { player.magnet += 45; },
  },
  {
    id: 'emp', icon: '⌁', type: 'UTILITY', name: 'EMP Конденсатор', description: 'Перезарядка EMP сокращена на 15%.', max: 4,
    apply: () => { player.empMax = Math.max(7, player.empMax * 0.85); },
  },
  {
    id: 'lifesteal', icon: '♥', type: 'DEFENSE', name: 'НАНО-РЕГЕНЕРАЦИЯ', description: 'Шанс восстановить 3 HP после уничтожения цели — 12%.', max: 4,
    apply: () => { player.lifesteal += 0.12; },
  },
];

class SoundSystem {
  constructor() {
    this.enabled = true;
    this.context = null;
    this.lastShot = 0;
    this.lastHit = 0;
  }

  init() {
    if (!this.context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) this.context = new AudioContext();
    }
    if (this.context?.state === 'suspended') this.context.resume().catch(() => {});
  }

  tone(frequency, duration, type = 'square', volume = 0.025, endFrequency = frequency, delay = 0) {
    if (!this.enabled || !this.context) return;
    const now = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain);
    gain.connect(this.context.destination);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
  }

  shoot() {
    const now = performance.now();
    if (now - this.lastShot < 75) return;
    this.lastShot = now;
    this.tone(240, 0.055, 'sawtooth', 0.014, 95);
  }

  hit() {
    const now = performance.now();
    if (now - this.lastHit < 55) return;
    this.lastHit = now;
    this.tone(95, 0.035, 'square', 0.009, 55);
  }

  pickup() { this.tone(620, 0.08, 'sine', 0.022, 940); }
  dash() { this.tone(140, 0.16, 'sawtooth', 0.025, 520); }
  hurt() { this.tone(120, 0.18, 'sawtooth', 0.035, 45); }
  emp() {
    this.tone(90, 0.45, 'sawtooth', 0.04, 700);
    this.tone(440, 0.35, 'sine', 0.025, 80, 0.05);
  }
  level() {
    this.tone(440, 0.16, 'sine', 0.025, 660);
    this.tone(660, 0.2, 'sine', 0.025, 880, 0.1);
  }
  start() {
    this.tone(110, 0.25, 'sawtooth', 0.025, 220);
    this.tone(330, 0.25, 'square', 0.018, 440, 0.12);
  }
  end(win) {
    if (win) {
      [330, 440, 550, 660].forEach((note, index) => this.tone(note, 0.35, 'sine', 0.025, note * 1.02, index * 0.11));
    } else {
      this.tone(180, 0.7, 'sawtooth', 0.035, 35);
    }
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.init();
      this.tone(440, 0.08, 'sine', 0.02, 660);
    }
    updateAudioButton();
  }
}

const sound = new SoundSystem();

function updateAudioButton() {
  const button = $('audioBtn');
  button.classList.toggle('muted', !sound.enabled);
  button.setAttribute('aria-label', sound.enabled ? 'Выключить звук' : 'Включить звук');
}

function resize() {
  width = window.innerWidth;
  height = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!mouse.active) {
    mouse.x = width / 2;
    mouse.y = height / 2;
  }
}

function generateWorld() {
  buildings = [];
  lights = [];
  const names = ['NIGHT CITY', 'SYNTH//24', 'ARC SYSTEMS', 'VOID MART', 'NEON LAB', 'NO SIGNAL', 'KIRA CORP', '24/7', 'HELIX', 'ZERO GROVE'];
  const colors = ['#55f6ff', '#ff3d81', '#f7e76a', '#8b7cff'];

  for (let gx = 0; gx < 5; gx += 1) {
    for (let gy = 0; gy < 5; gy += 1) {
      if (gx === 2 && gy === 2) continue;
      if (Math.random() < 0.1) continue;
      const cellX = gx * 600;
      const cellY = gy * 600;
      const w = random(175, 315);
      const h = random(160, 300);
      const x = cellX + random(75, 525 - w);
      const y = cellY + random(75, 525 - h);
      buildings.push({
        x, y, w, h,
        name: names[Math.floor(Math.random() * names.length)],
        color: colors[Math.floor(Math.random() * colors.length)],
        vents: Array.from({ length: 3 }, () => ({ x: random(18, Math.max(20, w - 45)), y: random(45, Math.max(50, h - 35)), w: random(14, 32), h: random(8, 18) })),
      });
    }
  }

  for (let x = 600; x < WORLD_SIZE; x += 600) {
    for (let y = 600; y < WORLD_SIZE; y += 600) {
      lights.push({ x: x + 52, y: y + 52, color: (x + y) % 1200 === 0 ? '#ff3d81' : '#55f6ff' });
    }
  }
}

function createPlayer() {
  return {
    id: nextEntityId++, x: WORLD_SIZE / 2, y: WORLD_SIZE / 2, r: 16,
    hp: 120, maxHp: 120, shield: 60, maxShield: 60,
    speed: 265, damage: 18, fireRate: 4.2, fireCooldown: 0,
    multishot: 0, pierce: 0, crit: 0.05, magnet: 140,
    angle: -Math.PI / 2, moveX: 0, moveY: 0,
    dashCooldown: 0, dashMax: 2.2, dashTime: 0, dashX: 0, dashY: -1,
    empCooldown: 0, empMax: 12, invuln: 0, noDamageTime: 10,
    level: 1, xp: 0, xpNext: 10, pendingLevels: 0, lifesteal: 0,
    magazineSize: 12, magazine: 12, reserveAmmo: 60, reloadTime: 1.35,
    reloading: false, reloadTimer: 0,
    target: null,
  };
}

function resetRun(mode = gameMode) {
  gameMode = mode === 'arena' ? 'arena' : 'tactical';
  player = createPlayer();
  if (gameMode === 'tactical') player.shield = 0;
  mouse.down = false;
  enemies = [];
  bullets = [];
  enemyBullets = [];
  pickups = [];
  particles = [];
  effects = [];
  upgradeLevels = {};
  keys.clear();
  touchMove = { x: 0, y: 0, active: false };
  camera = { x: player.x, y: player.y, shake: 0 };
  damageFlash = 0;
  run = {
    mode: gameMode, time: 0, kills: 0, scrap: 0, spawnTimer: 0.45,
    nextBoss: 45, nextSurge: 18, wave: 1, combo: 0, comboTimer: 0,
    bestCombo: 0, overdrive: 0, spawned: 0,
    maxEnemies: gameMode === 'tactical' ? 8 : 180, targetKills: 8,
    extractionActive: false, extractionX: player.x, extractionY: player.y,
  };
}

function setGameplayUI(visible) {
  ['hud', 'loadout', 'abilities', 'minimap', 'pauseBtn', 'hint'].forEach((id) => $(id).classList.toggle('is-hidden', !visible));
  $('touchControls').classList.toggle('is-hidden', !visible);
}

function hideModals() {
  ['levelUpScreen', 'pauseScreen', 'endScreen'].forEach((id) => $(id).classList.add('is-hidden'));
}

function startGame(mode = 'tactical') {
  sound.init();
  const selectedMode = mode === 'arena' ? 'arena' : 'tactical';
  resetRun(selectedMode);
  hideModals();
  $('toast').classList.add('is-hidden');
  $('menu').classList.add('is-hidden');
  setGameplayUI(true);
  const tactical = gameMode === 'tactical';
  $('abilities').classList.toggle('is-hidden', tactical);
  $('shieldRow').classList.toggle('is-hidden', tactical);
  $('xpRow').classList.toggle('is-hidden', tactical);
  $('missionHeading').textContent = tactical ? 'ЗАЧИСТКА ЛОКАЦИИ' : 'ПРОДЕРЖИСЬ';
  $('scrapLabel').textContent = tactical ? 'ЦЕЛИ' : 'ЛОМ';
  $('touchControls').classList.toggle('is-hidden', tactical || !window.matchMedia('(pointer: coarse)').matches);
  $('hint').innerHTML = tactical
    ? '<span class="status-dot"></span> ЛКМ — ОГОНЬ <i></i> R — ПЕРЕЗАРЯДКА <i></i> E — ВЫХОД'
    : '<span class="status-dot"></span> АВТОАТАКА АКТИВНА <i></i> ДЕРЖИ КОМБО ДЛЯ OVERDRIVE';
  state = 'playing';
  updateHUD();
  for (let i = 0; i < 6; i += 1) spawnEnemy('drone', 420 + i * 48);
  showBanner(
    tactical ? 'ТАКТИЧЕСКИЙ MVP // ЛОКАЦИЯ 01' : 'СЕКТОР 07 // ПРОМЗОНА',
    tactical ? 'ЗАЧИСТКА ЛОКАЦИИ' : 'ВОЛНА НАЧАЛАСЬ',
    tactical ? 'ЛКМ — ОГОНЬ · R — ПЕРЕЗАРЯДКА' : 'ДВИЖЕНИЕ ВРАГОВ ОБНАРУЖЕНО',
  );
  sound.start();
  lastFrame = performance.now();
}

function returnToMenu() {
  resetRun();
  state = 'menu';
  hideModals();
  setGameplayUI(false);
  $('waveBanner').classList.add('is-hidden');
  $('toast').classList.add('is-hidden');
  $('menu').classList.remove('is-hidden');
}

function togglePause() {
  if (state === 'playing') {
    state = 'paused';
    keys.clear();
    mouse.down = false;
    touchMove.active = false;
    $('pauseScreen').classList.remove('is-hidden');
    $('touchControls').classList.add('is-hidden');
  } else if (state === 'paused') {
    state = 'playing';
    $('pauseScreen').classList.add('is-hidden');
    $('touchControls').classList.toggle('is-hidden', gameMode === 'tactical' || !window.matchMedia('(pointer: coarse)').matches);
    lastFrame = performance.now();
  }
}

function endRun(won) {
  if (state !== 'playing') return;
  state = won ? 'won' : 'gameover';
  keys.clear();
  mouse.down = false;
  touchMove.active = false;
  $('touchControls').classList.add('is-hidden');
  $('pauseBtn').classList.add('is-hidden');
  $('endEyebrow').textContent = won ? 'МИССИЯ ВЫПОЛНЕНА // СВЯЗЬ ВОССТАНОВЛЕНА' : 'СВЯЗЬ ПОТЕРЯНА';
  $('endTitle').textContent = won ? 'СЕКТОР УДЕРЖАН' : 'ТЫ ПАЛ';
  $('endDescription').textContent = won
    ? 'Последний сигнал ушёл в эфир. Город всё ещё молчит — но ты выжил.'
    : 'Сектор поглотил ещё один сигнал. Перезагрузись и попробуй снова.';
  if (gameMode === 'tactical') {
    $('endEyebrow').textContent = won ? 'MVP COMPLETE // ЛОКАЦИЯ ПРОЙДЕНА' : 'MVP FAILED // ПОПЫТКА ЗАВЕРШЕНА';
    $('endTitle').textContent = won ? 'ВЫХОД ВЫПОЛНЕН' : 'ТЫ ПАЛ';
    $('endDescription').textContent = won
      ? 'Локация зачищена, точка выхода достигнута. Базовый вертикальный срез пройден.'
      : 'Персонаж выбыл из строя. Перезапусти вертикальный срез и попробуй снова.';
  }
  $('endTime').textContent = formatTime(run.time);
  $('endKills').textContent = run.kills;
  $('endLevel').textContent = player.level;
  $('endScrap').textContent = run.scrap;
  if (gameMode === 'tactical') {
    $('endTimeLabel').textContent = 'ВРЕМЯ';
    $('endLevelLabel').textContent = 'ПАТРОНЫ';
    $('endLevel').textContent = player.magazine + player.reserveAmmo;
    $('endScrapLabel').textContent = 'СТАТУС';
    $('endScrap').textContent = won ? 'PASS' : 'FAIL';
  } else {
    $('endTimeLabel').textContent = 'ВЫЖИЛ';
    $('endLevelLabel').textContent = 'УРОВЕНЬ';
    $('endScrapLabel').textContent = 'ЛОМ';
  }

  let isRecord = false;
  if (gameMode !== 'tactical') {
    try {
      const previous = Number(localStorage.getItem('neon-wastland-best') || 0);
      isRecord = run.time > previous;
      if (isRecord) localStorage.setItem('neon-wastland-best', String(run.time));
    } catch (_) { /* Storage can be disabled without affecting gameplay. */ }
  }
  $('newRecord').classList.toggle('is-hidden', gameMode === 'tactical' || !isRecord);
  $('endScreen').classList.remove('is-hidden');
  sound.end(won);
}

function showBanner(top, main, sub) {
  const token = ++bannerToken;
  const banner = $('waveBanner');
  $('waveBannerTop').textContent = top;
  $('waveBannerMain').textContent = main;
  $('waveBannerSub').textContent = sub;
  banner.classList.add('is-hidden');
  void banner.offsetWidth;
  banner.classList.remove('is-hidden');
  window.setTimeout(() => {
    if (token === bannerToken) banner.classList.add('is-hidden');
  }, 2650);
}

function showToast(message) {
  const token = ++toastToken;
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('is-hidden');
  void toast.offsetWidth;
  toast.classList.remove('is-hidden');
  window.setTimeout(() => {
    if (token === toastToken) toast.classList.add('is-hidden');
  }, 2050);
}

function isInsideBuilding(x, y, padding = 0) {
  return buildings.some((building) => x >= building.x - padding && x <= building.x + building.w + padding && y >= building.y - padding && y <= building.y + building.h + padding);
}

function resolveBuildingCollision(entity) {
  entity.x = clamp(entity.x, entity.r + 8, WORLD_SIZE - entity.r - 8);
  entity.y = clamp(entity.y, entity.r + 8, WORLD_SIZE - entity.r - 8);
  for (const building of buildings) {
    const nearestX = clamp(entity.x, building.x, building.x + building.w);
    const nearestY = clamp(entity.y, building.y, building.y + building.h);
    let dx = entity.x - nearestX;
    let dy = entity.y - nearestY;
    let distSq = dx * dx + dy * dy;
    if (distSq >= entity.r * entity.r) continue;

    if (distSq < 0.0001) {
      const left = Math.abs(entity.x - building.x);
      const right = Math.abs(building.x + building.w - entity.x);
      const top = Math.abs(entity.y - building.y);
      const bottom = Math.abs(building.y + building.h - entity.y);
      const smallest = Math.min(left, right, top, bottom);
      if (smallest === left) entity.x = building.x - entity.r;
      else if (smallest === right) entity.x = building.x + building.w + entity.r;
      else if (smallest === top) entity.y = building.y - entity.r;
      else entity.y = building.y + building.h + entity.r;
    } else {
      const dist = Math.sqrt(distSq);
      const push = entity.r - dist + 0.5;
      entity.x += (dx / dist) * push;
      entity.y += (dy / dist) * push;
    }
  }
}

function findSpawnPosition(distanceOverride = null) {
  const spawnDistance = distanceOverride || Math.min(780, Math.max(width, height) * 0.55 + 80);
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const angle = Math.random() * TAU;
    const x = player.x + Math.cos(angle) * spawnDistance;
    const y = player.y + Math.sin(angle) * spawnDistance;
    if (x < 35 || x > WORLD_SIZE - 35 || y < 35 || y > WORLD_SIZE - 35) continue;
    if (Math.hypot(x - player.x, y - player.y) < 420 || isInsideBuilding(x, y, 30)) continue;
    return { x, y };
  }
  const angle = Math.atan2(WORLD_SIZE / 2 - player.y, WORLD_SIZE / 2 - player.x) + Math.PI;
  return {
    x: clamp(player.x + Math.cos(angle) * 500, 40, WORLD_SIZE - 40),
    y: clamp(player.y + Math.sin(angle) * 500, 40, WORLD_SIZE - 40),
  };
}

function spawnEnemy(forcedType = null, forcedDistance = null) {
  if (enemies.length >= 180) return;
  if (gameMode === 'tactical' && run && run.spawned >= run.maxEnemies) return;
  const position = findSpawnPosition(forcedDistance);
  const roll = Math.random();
  let type = forcedType;
  if (!type) {
    if (run.time > 90 && roll < 0.12) type = 'brute';
    else if (run.time > 35 && roll < 0.27) type = 'gunner';
    else if (run.time > 18 && roll < 0.48) type = 'runner';
    else type = 'drone';
  }
  const scale = 1 + run.time / 105;
  const stats = {
    drone: { r: 14, hp: 25, speed: random(88, 108), damage: 8, xp: 1, color: '#ff3d81' },
    runner: { r: 11, hp: 17, speed: random(145, 170), damage: 6, xp: 1, color: '#ff8a5b' },
    gunner: { r: 15, hp: 34, speed: random(65, 82), damage: 7, xp: 2, color: '#8b7cff' },
    brute: { r: 23, hp: 105, speed: random(58, 70), damage: 16, xp: 4, color: '#f7e76a' },
    boss: { r: 38, hp: 430, speed: 62, damage: 20, xp: 25, color: '#ff3d81' },
  }[type];
  const enemy = {
    id: nextEntityId++, type, x: position.x, y: position.y, r: stats.r,
    hp: stats.hp * (type === 'boss' ? 1 + run.time / 240 : scale),
    maxHp: stats.hp * (type === 'boss' ? 1 + run.time / 240 : scale),
    speed: stats.speed, damage: stats.damage, xp: stats.xp, color: stats.color,
    angle: 0, attackCd: random(0.2, 0.8), shootCd: random(1.2, 2.2), telegraph: 0, volley: 0,
    hitFlash: 0, stun: 0, dead: false, phase: Math.random() * TAU,
  };
  enemies.push(enemy);
  if (gameMode === 'tactical') run.spawned += 1;
}

function spawnBoss() {
  spawnEnemy('boss');
  for (let i = 0; i < 5; i += 1) spawnEnemy('runner');
  showBanner(`BOSS-SIGNAL // ${formatTime(run.time)}`, 'ТЯЖЁЛАЯ ЦЕЛЬ', 'БОС-ЮНИТ ВЗЛОМАЛ ОБОРОНУ');
  camera.shake = Math.max(camera.shake, 8);
  sound.emp();
}

function findNearestEnemy(x, y, range = Infinity) {
  let nearest = null;
  let nearestDistance = range;
  for (const enemy of enemies) {
    if (enemy.dead) continue;
    const dist = Math.hypot(enemy.x - x, enemy.y - y);
    if (dist < nearestDistance) {
      nearest = enemy;
      nearestDistance = dist;
    }
  }
  return nearest;
}

function addParticle(x, y, color, options = {}) {
  if (particles.length > 650) particles.shift();
  const life = options.life || random(0.25, 0.55);
  particles.push({
    x, y, vx: options.vx ?? random(-90, 90), vy: options.vy ?? random(-90, 90),
    life, maxLife: life, size: options.size || random(1.5, 4), color,
    drag: options.drag ?? 3, text: options.text || null,
  });
}

function burst(x, y, color, count = 8, speed = 150) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * TAU;
    const velocity = random(speed * 0.25, speed);
    addParticle(x, y, color, { vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity, life: random(0.25, 0.65) });
  }
}

function addRing(x, y, color, maxRadius = 100, life = 0.45, width = 3) {
  effects.push({ x, y, color, radius: 5, maxRadius, life, maxLife: life, width });
}

function shootAt(target) {
  const baseAngle = Math.atan2(target.y - player.y, target.x - player.x);
  const count = 1 + player.multishot;
  for (let i = 0; i < count; i += 1) {
    const offset = (i - (count - 1) / 2) * 0.13;
    const angle = baseAngle + offset;
    const critical = Math.random() < player.crit;
    const speed = 980;
    bullets.push({
      x: player.x + Math.cos(angle) * 24, y: player.y + Math.sin(angle) * 24,
      previousX: player.x, previousY: player.y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      r: 3, life: 0.9, damage: player.damage * (critical ? 2 : 1),
      pierce: player.pierce, critical, hitIds: new Set(), dead: false,
    });
  }
  const muzzleX = player.x + Math.cos(baseAngle) * 27;
  const muzzleY = player.y + Math.sin(baseAngle) * 27;
  for (let i = 0; i < 5; i += 1) {
    addParticle(muzzleX, muzzleY, '#a9fbff', {
      vx: Math.cos(baseAngle) * random(80, 180) + random(-35, 35),
      vy: Math.sin(baseAngle) * random(80, 180) + random(-35, 35), life: 0.12, size: 2,
    });
  }
  sound.shoot();
}

function tryDash() {
  if (gameMode === 'tactical' || state !== 'playing' || player.dashCooldown > 0 || player.dashTime > 0) return;
  let dx = player.moveX;
  let dy = player.moveY;
  if (Math.hypot(dx, dy) < 0.1) {
    dx = Math.cos(player.angle);
    dy = Math.sin(player.angle);
  }
  const length = Math.hypot(dx, dy) || 1;
  player.dashX = dx / length;
  player.dashY = dy / length;
  player.dashTime = 0.17;
  player.dashCooldown = player.dashMax;
  player.invuln = Math.max(player.invuln, 0.28);
  addRing(player.x, player.y, '#55f6ff', 55, 0.3, 2);
  burst(player.x, player.y, '#55f6ff', 10, 100);
  sound.dash();
}

function tryEMP() {
  if (gameMode === 'tactical' || state !== 'playing' || player.empCooldown > 0) return;
  player.empCooldown = player.empMax;
  const radius = 280;
  addRing(player.x, player.y, '#ff3d81', radius, 0.65, 5);
  addRing(player.x, player.y, '#55f6ff', radius * 0.75, 0.45, 2);
  for (const enemy of enemies) {
    const dist = Math.hypot(enemy.x - player.x, enemy.y - player.y);
    if (dist < radius + enemy.r) {
      enemy.stun = enemy.type === 'boss' ? 1.1 : 2.2;
      enemy.hp -= 42 * (1 + player.damage / 100);
      enemy.hitFlash = 0.18;
      if (enemy.hp <= 0) killEnemy(enemy);
    }
  }
  enemies = enemies.filter((enemy) => !enemy.dead);
  for (let i = 0; i < 28; i += 1) {
    const angle = Math.random() * TAU;
    addParticle(player.x, player.y, i % 2 ? '#ff3d81' : '#55f6ff', {
      vx: Math.cos(angle) * random(180, 390), vy: Math.sin(angle) * random(180, 390), life: random(0.35, 0.7),
    });
  }
  camera.shake = 13;
  damageFlash = 0.25;
  sound.emp();
}

function damagePlayer(amount, sourceX, sourceY) {
  if (state !== 'playing' || player.invuln > 0) return;
  player.noDamageTime = 0;
  let remaining = amount;
  if (player.shield > 0) {
    const absorbed = Math.min(player.shield, remaining);
    player.shield -= absorbed;
    remaining -= absorbed;
    burst(player.x, player.y, '#8ca8ff', 5, 90);
  }
  if (remaining > 0) {
    player.hp -= remaining;
    damageFlash = 0.85;
    camera.shake = Math.max(camera.shake, 7);
    burst(player.x, player.y, '#ff3d81', 8, 130);
  }
  if (sourceX !== undefined) {
    const angle = Math.atan2(player.y - sourceY, player.x - sourceX);
    player.x += Math.cos(angle) * 12;
    player.y += Math.sin(angle) * 12;
  }
  player.invuln = 0.32;
  sound.hurt();
  if (player.hp <= 0) {
    player.hp = 0;
    burst(player.x, player.y, '#55f6ff', 35, 280);
    endRun(false);
  }
}

function spawnPickup(x, y, type, value) {
  if (pickups.length > 280) pickups.shift();
  pickups.push({ id: nextEntityId++, x, y, type, value, vx: random(-45, 45), vy: random(-45, 45), phase: Math.random() * TAU, life: 0 });
}

function killEnemy(enemy) {
  if (enemy.dead) return;
  enemy.dead = true;
  run.kills += 1;
  if (gameMode === 'tactical') {
    burst(enemy.x, enemy.y, enemy.color, 10, 150);
    addRing(enemy.x, enemy.y, enemy.color, enemy.r * 2.5, 0.3, 2);
    camera.shake = Math.max(camera.shake, 2);
    if (run.kills >= run.targetKills) activateExtraction();
    return;
  }
  run.combo += 1;
  run.comboTimer = 2.8;
  run.bestCombo = Math.max(run.bestCombo, run.combo);
  const scrapValue = enemy.type === 'boss' ? 30 : enemy.type === 'brute' ? 3 : 1;
  const comboMultiplier = 1 + Math.min(3, Math.floor(run.combo / 10) * 0.25);
  const earnedScrap = Math.ceil(scrapValue * comboMultiplier);
  run.scrap += earnedScrap;
  camera.shake = Math.max(camera.shake, enemy.type === 'boss' ? 12 : 1.5);
  if (run.combo % 15 === 0) activateOverdrive();
  burst(enemy.x, enemy.y, enemy.color, enemy.type === 'boss' ? 35 : 10, enemy.type === 'boss' ? 260 : 150);
  addRing(enemy.x, enemy.y, enemy.color, enemy.r * 2.5, 0.3, 2);
  const orbCount = enemy.type === 'boss' ? 8 : enemy.type === 'brute' ? 3 : 1;
  for (let i = 0; i < orbCount; i += 1) spawnPickup(enemy.x + random(-10, 10), enemy.y + random(-10, 10), 'xp', Math.max(1, Math.round(enemy.xp / orbCount)));
  if (Math.random() < 0.045 || enemy.type === 'boss') spawnPickup(enemy.x, enemy.y, 'health', 25);
  if (Math.random() < 0.1) spawnPickup(enemy.x + 8, enemy.y, 'scrap', enemy.type === 'boss' ? 20 : 5);
  if (Math.random() < player.lifesteal) {
    player.hp = Math.min(player.maxHp, player.hp + 3);
    addParticle(player.x, player.y - 25, '#55f6ff', { text: '+3', vy: -35, life: 0.8, size: 11 });
  }
  if (enemy.type === 'boss') {
    camera.shake = 12;
    showToast(`ТЯЖЁЛАЯ ЦЕЛЬ УНИЧТОЖЕНА // +${earnedScrap} ЛОМА`);
  }
}

function gainXP(amount) {
  if (gameMode === 'tactical') return;
  player.xp += amount;
  while (player.xp >= player.xpNext) {
    player.xp -= player.xpNext;
    player.level += 1;
    player.xpNext = Math.floor(8 + player.level * 4.5);
    player.pendingLevels += 1;
  }
  if (player.pendingLevels > 0 && state === 'playing') showLevelUp();
}

function collectPickup(pickup) {
  pickup.collected = true;
  if (pickup.type === 'xp') {
    gainXP(pickup.value);
    sound.pickup();
  } else if (pickup.type === 'health') {
    player.hp = Math.min(player.maxHp, player.hp + pickup.value);
    addParticle(player.x, player.y - 28, '#55f6ff', { text: `+${pickup.value} HP`, vy: -35, life: 0.9, size: 11 });
    showToast(`КОРПУС ВОССТАНОВЛЕН // +${pickup.value} HP`);
    sound.pickup();
  } else {
    run.scrap += pickup.value;
    addParticle(player.x, player.y - 28, '#f7e76a', { text: `+${pickup.value} ЛОМ`, vy: -35, life: 0.9, size: 10 });
    sound.pickup();
  }
}

function showLevelUp() {
  state = 'levelup';
  keys.clear();
  touchMove.active = false;
  $('touchControls').classList.add('is-hidden');
  $('newLevel').textContent = pad(player.level);
  const available = upgradeDefinitions.filter((upgrade) => (upgradeLevels[upgrade.id] || 0) < upgrade.max);
  const choices = [];
  while (choices.length < 3 && available.length) {
    const index = Math.floor(Math.random() * available.length);
    choices.push(available.splice(index, 1)[0]);
  }
  const container = $('upgradeCards');
  container.innerHTML = '';
  choices.forEach((upgrade, index) => {
    const button = document.createElement('button');
    button.className = 'upgrade-card';
    button.innerHTML = `
      <span class="card-number">0${index + 1}</span>
      <span class="upgrade-icon">${upgrade.icon}</span>
      <span class="upgrade-type">${upgrade.type}</span>
      <h3>${upgrade.name}</h3>
      <p>${upgrade.description}</p>
      <span class="upgrade-level">ТЕКУЩИЙ УРОВЕНЬ: ${(upgradeLevels[upgrade.id] || 0) + 1} / ${upgrade.max}</span>`;
    button.addEventListener('click', () => chooseUpgrade(upgrade.id));
    container.appendChild(button);
  });
  $('levelUpScreen').classList.remove('is-hidden');
  sound.level();
}

function chooseUpgrade(id) {
  if (state !== 'levelup') return;
  const upgrade = upgradeDefinitions.find((item) => item.id === id);
  if (!upgrade) return;
  upgrade.apply();
  upgradeLevels[id] = (upgradeLevels[id] || 0) + 1;
  player.pendingLevels = Math.max(0, player.pendingLevels - 1);
  $('levelUpScreen').classList.add('is-hidden');
  showToast(`АПГРЕЙД УСТАНОВЛЕН // ${upgrade.name.toUpperCase()}`);
  if (player.pendingLevels > 0) showLevelUp();
  else {
    state = 'playing';
    $('touchControls').classList.remove('is-hidden');
    lastFrame = performance.now();
  }
  updateHUD();
}

function startReload() {
  if (gameMode !== 'tactical' || state !== 'playing' || player.reloading) return;
  if (player.magazine >= player.magazineSize || player.reserveAmmo <= 0) return;
  player.reloading = true;
  player.reloadTimer = player.reloadTime;
  sound.tone(180, 0.12, 'square', 0.018, 120);
}

function finishReload() {
  const needed = player.magazineSize - player.magazine;
  const loaded = Math.min(needed, player.reserveAmmo);
  player.magazine += loaded;
  player.reserveAmmo -= loaded;
  player.reloading = false;
  player.reloadTimer = 0;
  sound.tone(320, 0.08, 'sine', 0.02, 480);
}

function tryPlayerShoot(target) {
  if (gameMode !== 'tactical' || state !== 'playing' || player.reloading) return;
  if (player.magazine <= 0) {
    startReload();
    return;
  }
  player.magazine -= 1;
  shootAt(target);
  player.fireCooldown = 1 / player.fireRate;
  if (player.magazine <= 0) startReload();
}

function activateExtraction() {
  if (run.extractionActive) return;
  run.extractionActive = true;
  addRing(run.extractionX, run.extractionY, '#55f6ff', 90, 0.8, 4);
  showBanner('EXTRACTION // ТОЧКА ВЫХОДА', 'ВОЗВРАТ К БЕЗОПАСНОЙ ЗОНЕ', 'E — ЗАВЕРШИТЬ МИССИЮ');
  sound.level();
}

function tryExtraction() {
  if (gameMode !== 'tactical' || state !== 'playing') return;
  if (!run.extractionActive) {
    showToast('СНАЧАЛА ЗАЧИСТИ ЛОКАЦИЮ');
    return;
  }
  const dist = Math.hypot(player.x - run.extractionX, player.y - run.extractionY);
  if (dist <= 75) endRun(true);
  else showToast('ДОБЕРИСЬ ДО ТОЧКИ ВЫХОДА');
}

function updatePlayer(dt) {
  player.fireCooldown -= dt;
  player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  player.empCooldown = Math.max(0, player.empCooldown - dt);
  player.invuln = Math.max(0, player.invuln - dt);
  player.noDamageTime += dt;
  if (gameMode !== 'tactical' && player.noDamageTime > 4 && player.shield < player.maxShield) {
    player.shield = Math.min(player.maxShield, player.shield + dt * 5);
  }
  if (gameMode === 'tactical' && player.reloading) {
    player.reloadTimer -= dt;
    if (player.reloadTimer <= 0) finishReload();
  }
  const overdriveActive = run.overdrive > 0;
  const moveSpeed = player.speed * (overdriveActive ? 1.15 : 1);

  let moveX = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let moveY = (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0);
  if (touchMove.active) {
    moveX += touchMove.x;
    moveY += touchMove.y;
  }
  const moveLength = Math.hypot(moveX, moveY);
  if (moveLength > 1) {
    moveX /= moveLength;
    moveY /= moveLength;
  }
  player.moveX = moveX;
  player.moveY = moveY;

  if (player.dashTime > 0) {
    player.dashTime -= dt;
    player.x += player.dashX * 900 * dt;
    player.y += player.dashY * 900 * dt;
    if (Math.random() < 0.8) addParticle(player.x, player.y, '#55f6ff', { vx: -player.dashX * 60, vy: -player.dashY * 60, life: 0.25, size: 5 });
  } else {
    player.x += moveX * moveSpeed * dt;
    player.y += moveY * moveSpeed * dt;
  }
  resolveBuildingCollision(player);

  const mouseWorldX = camera.x + mouse.x - width / 2;
  const mouseWorldY = camera.y + mouse.y - height / 2;
  if (gameMode === 'tactical') {
    player.target = null;
    if (mouse.active) player.angle = Math.atan2(mouseWorldY - player.y, mouseWorldX - player.x);
    if (mouse.down && player.fireCooldown <= 0) {
      tryPlayerShoot({ x: mouseWorldX, y: mouseWorldY });
    }
  } else {
    player.target = findNearestEnemy(player.x, player.y, 740);
    if (player.target) {
      player.angle = Math.atan2(player.target.y - player.y, player.target.x - player.x);
    } else if (mouse.active) {
      player.angle = Math.atan2(mouseWorldY - player.y, mouseWorldX - player.x);
    }
    if (player.target && player.fireCooldown <= 0) {
      shootAt(player.target);
      player.fireCooldown = 1 / (player.fireRate * (overdriveActive ? 1.65 : 1));
    }
  }
}

function updateSpawning(dt) {
  if (gameMode === 'tactical') {
    if (run.spawned < run.maxEnemies) {
      run.spawnTimer -= dt;
      if (run.spawnTimer <= 0) {
        spawnEnemy('drone');
        run.spawnTimer = 1.1;
      }
    }
    return;
  }
  const newWave = Math.min(9, Math.floor(run.time / 20) + 1);
  if (newWave !== run.wave) {
    run.wave = newWave;
    showBanner(`СЕКТОР 07 // ЭТАП ${pad(run.wave)}`, `ВОЛНА ${pad(run.wave)}`, run.wave >= 5 ? 'УРОВЕНЬ УГРОЗЫ: Критический' : 'Интенсивность атаки увеличена');
  }

  if (run.time >= run.nextBoss && run.nextBoss < RUN_DURATION) {
    spawnBoss();
    run.nextBoss += 45;
  }

  if (run.time >= run.nextSurge && run.nextSurge < RUN_DURATION) {
    const count = 5 + run.wave * 2;
    for (let i = 0; i < count; i += 1) spawnEnemy(null, random(430, 680));
    showBanner('SURGE // ПОТОК ВРАГОВ', 'ВНЕПЛАНОВАЯ ВОЛНА', 'ДВИЖЕНИЕ УСКОРЕНО // ДЕРЖИ КОМБО');
    camera.shake = Math.max(camera.shake, 6);
    run.nextSurge += 20;
  }

  run.spawnTimer -= dt;
  const interval = Math.max(0.18, 0.58 - run.time * 0.0022);
  while (run.spawnTimer <= 0) {
    const count = 1 + Math.min(3, Math.floor(run.time / 55));
    for (let i = 0; i < count; i += 1) spawnEnemy();
    run.spawnTimer += interval;
  }
}

function fireEnemyVolley(enemy, dx, dy) {
  const baseAngle = Math.atan2(dy, dx);
  const isBoss = enemy.type === 'boss';
  const shots = [];

  if (enemy.type === 'gunner') {
    for (const offset of [-0.18, 0, 0.18]) {
      shots.push({ angle: baseAngle + offset, speed: 235, r: 4, damage: 7, color: '#8b7cff' });
    }
  } else if (isBoss) {
    enemy.volley += 1;
    if (enemy.volley % 3 === 0) {
      for (let i = -3; i <= 3; i += 1) {
        shots.push({ angle: baseAngle + i * 0.14, speed: 285, r: 5, damage: 11, color: '#f7e76a' });
      }
    } else {
      const count = enemy.hp < enemy.maxHp * 0.5 ? 18 : 12;
      const rotation = enemy.volley * 0.19;
      for (let i = 0; i < count; i += 1) {
        shots.push({ angle: rotation + (i / count) * TAU, speed: 205, r: 5, damage: 10, color: '#ff3d81' });
      }
    }
  }

  for (const shot of shots) {
    enemyBullets.push({
      x: enemy.x, y: enemy.y,
      vx: Math.cos(shot.angle) * shot.speed, vy: Math.sin(shot.angle) * shot.speed,
      r: shot.r, life: 5, damage: shot.damage, color: shot.color, dead: false,
    });
  }
  addRing(enemy.x, enemy.y, isBoss ? '#ff3d81' : '#8b7cff', isBoss ? 85 : 48, 0.35, 2);
  camera.shake = Math.max(camera.shake, isBoss ? 5 : 2);
  sound.tone(isBoss ? 90 : 150, 0.18, 'sawtooth', 0.018, 45);
}

function activateOverdrive() {
  run.overdrive = 5;
  camera.shake = Math.max(camera.shake, 9);
  addRing(player.x, player.y, '#f7e76a', 150, 0.55, 4);
  burst(player.x, player.y, '#f7e76a', 22, 220);
  showToast('OVERDRIVE // СКОРОСТРЕЛЬНОСТЬ ×1.65');
  sound.level();
}

function updateCombo(dt) {
  if (run.comboTimer > 0) {
    run.comboTimer -= dt;
    if (run.comboTimer <= 0) run.combo = 0;
  }
  run.overdrive = Math.max(0, run.overdrive - dt);
}

function updateEnemies(dt) {
  for (const enemy of enemies) {
    if (enemy.dead) continue;
    enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
    enemy.stun = Math.max(0, enemy.stun - dt);
    enemy.attackCd -= dt;
    enemy.shootCd -= dt;
    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    const dist = Math.max(0.001, Math.hypot(dx, dy));
    enemy.angle = Math.atan2(dy, dx);

    const canShoot = (enemy.type === 'gunner' || enemy.type === 'boss') && enemy.stun <= 0 && dist < 850;
    if (!canShoot) {
      enemy.windup = false;
      enemy.telegraph = 0;
    } else if (enemy.shootCd <= 0.35 && !enemy.windup) {
      enemy.windup = true;
      enemy.telegraph = 0.35;
    }
    if (enemy.windup) {
      enemy.telegraph -= dt;
      if (enemy.shootCd <= 0 && enemy.telegraph <= 0) {
        fireEnemyVolley(enemy, dx, dy);
        enemy.shootCd = enemy.type === 'boss'
          ? (enemy.hp < enemy.maxHp * 0.5 ? 1.25 : 1.9)
          : random(1.6, 2.3);
        enemy.windup = false;
        enemy.telegraph = 0;
      }
    }

    let separationX = 0;
    let separationY = 0;
    for (const other of enemies) {
      if (other === enemy || other.dead) continue;
      const ox = enemy.x - other.x;
      const oy = enemy.y - other.y;
      const minDistance = (enemy.r + other.r) * 0.72;
      const distSq = ox * ox + oy * oy;
      if (distSq > 0.01 && distSq < minDistance * minDistance) {
        const otherDistance = Math.sqrt(distSq);
        separationX += (ox / otherDistance) * 45;
        separationY += (oy / otherDistance) * 45;
      }
    }

    let movementSpeed = enemy.speed;
    let weave = enemy.type === 'runner' ? Math.sin(run.time * 5 + enemy.phase) * 24 : 0;
    if (enemy.type === 'gunner') {
      if (dist < 190) movementSpeed = -enemy.speed * 0.8;
      else if (dist < 330) movementSpeed = 0;
      weave = Math.sin(run.time * 3 + enemy.phase) * 55;
    } else if (enemy.type === 'boss') {
      weave = Math.sin(run.time * 1.8 + enemy.phase) * 20;
    }
    if (enemy.stun <= 0) {
      enemy.x += ((dx / dist) * movementSpeed - (dy / dist) * weave + separationX) * dt;
      enemy.y += ((dy / dist) * movementSpeed + (dx / dist) * weave + separationY) * dt;
    }
    resolveBuildingCollision(enemy);

    if (dist < enemy.r + player.r + 3 && enemy.attackCd <= 0) {
      enemy.attackCd = enemy.type === 'boss' ? 1.1 : 0.85;
      damagePlayer(enemy.damage, enemy.x, enemy.y);
    }
  }
  enemies = enemies.filter((enemy) => !enemy.dead);
}

function updateBullets(dt) {
  for (const bullet of bullets) {
    if (bullet.dead) continue;
    bullet.life -= dt;
    bullet.previousX = bullet.x;
    bullet.previousY = bullet.y;
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    if (bullet.life <= 0 || bullet.x < 0 || bullet.x > WORLD_SIZE || bullet.y < 0 || bullet.y > WORLD_SIZE || isInsideBuilding(bullet.x, bullet.y)) {
      bullet.dead = true;
      if (isInsideBuilding(bullet.x, bullet.y)) burst(bullet.x, bullet.y, '#55f6ff', 3, 60);
      continue;
    }

    for (const enemy of enemies) {
      if (enemy.dead || bullet.hitIds.has(enemy.id)) continue;
      if (Math.hypot(bullet.x - enemy.x, bullet.y - enemy.y) < bullet.r + enemy.r) {
        bullet.hitIds.add(enemy.id);
        enemy.hp -= bullet.damage;
        enemy.hitFlash = 0.12;
        burst(bullet.x, bullet.y, bullet.critical ? '#f7e76a' : '#ff8fb5', bullet.critical ? 7 : 3, 100);
        if (bullet.critical) addParticle(enemy.x, enemy.y - enemy.r, '#f7e76a', { text: 'CRIT', vy: -45, life: 0.65, size: 10 });
        sound.hit();
        if (enemy.hp <= 0) killEnemy(enemy);
        if (bullet.pierce > 0) bullet.pierce -= 1;
        else {
          bullet.dead = true;
          break;
        }
      }
    }
  }
  bullets = bullets.filter((bullet) => !bullet.dead);

  for (const bullet of enemyBullets) {
    if (bullet.dead) continue;
    bullet.life -= dt;
    bullet.x += bullet.vx * dt;
    bullet.y += bullet.vy * dt;
    if (bullet.life <= 0 || isInsideBuilding(bullet.x, bullet.y)) {
      bullet.dead = true;
      continue;
    }
    if (Math.hypot(bullet.x - player.x, bullet.y - player.y) < bullet.r + player.r) {
      bullet.dead = true;
      damagePlayer(bullet.damage, bullet.x, bullet.y);
    }
  }
  enemyBullets = enemyBullets.filter((bullet) => !bullet.dead);
}

function updatePickups(dt) {
  for (const pickup of pickups) {
    if (pickup.collected) continue;
    pickup.life += dt;
    pickup.phase += dt * 3;
    pickup.x += pickup.vx * dt;
    pickup.y += pickup.vy * dt;
    pickup.vx *= Math.max(0, 1 - dt * 5);
    pickup.vy *= Math.max(0, 1 - dt * 5);
    const dx = player.x - pickup.x;
    const dy = player.y - pickup.y;
    const dist = Math.max(0.001, Math.hypot(dx, dy));
    const magnetRange = pickup.type === 'xp' ? Math.min(720, player.magnet + pickup.life * 65) : player.magnet;
    if (dist < magnetRange) {
      const pull = lerp(160, 620, 1 - dist / magnetRange);
      pickup.x += (dx / dist) * pull * dt;
      pickup.y += (dy / dist) * pull * dt;
    }
    if (dist < player.r + 10) collectPickup(pickup);
  }
  pickups = pickups.filter((pickup) => !pickup.collected);
}

function updateParticles(dt) {
  for (const particle of particles) {
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    const drag = Math.max(0, 1 - particle.drag * dt);
    particle.vx *= drag;
    particle.vy *= drag;
  }
  particles = particles.filter((particle) => particle.life > 0);
  for (const effect of effects) {
    effect.life -= dt;
    effect.radius = lerp(effect.radius, effect.maxRadius, 1 - Math.pow(0.001, dt));
  }
  effects = effects.filter((effect) => effect.life > 0);
}

function updateCamera(dt) {
  const follow = 1 - Math.pow(0.0008, dt);
  camera.x = lerp(camera.x, player.x, follow);
  camera.y = lerp(camera.y, player.y, follow);
  camera.shake = Math.max(0, camera.shake - dt * 24);
  damageFlash = Math.max(0, damageFlash - dt * 2.8);
}

function updateHUD() {
  if (!player || !run) return;
  const tactical = gameMode === 'tactical';
  $('healthFill').style.width = `${clamp((player.hp / player.maxHp) * 100, 0, 100)}%`;
  $('shieldFill').style.width = `${clamp((player.shield / player.maxShield) * 100, 0, 100)}%`;
  $('healthText').textContent = Math.ceil(player.hp);
  $('shieldText').textContent = Math.ceil(player.shield);
  $('levelLabel').textContent = tactical ? 'MVP' : `УР. ${pad(player.level)}`;
  $('xpFill').style.width = `${clamp((player.xp / player.xpNext) * 100, 0, 100)}%`;
  $('xpText').textContent = `${Math.floor(player.xp)} / ${player.xpNext}`;
  $('timer').textContent = tactical ? formatTime(run.time) : formatTime(RUN_DURATION - run.time);
  $('waveLabel').textContent = tactical ? `ЦЕЛИ ${Math.min(run.kills, run.targetKills)}/${run.targetKills}` : `ВОЛНА ${pad(run.wave)}`;
  $('threatLabel').textContent = tactical
    ? (run.extractionActive ? 'ВЫХОД ОТКРЫТ' : 'ЗАЧИСТКА')
    : (run.time < 45 ? 'ТРЕВОЖНО' : run.time < 120 ? 'ВЫСОКО' : 'КРИТИЧНО');
  $('missionProgress').style.width = tactical
    ? `${clamp((run.kills / run.targetKills) * 100, 0, 100)}%`
    : `${clamp((run.time / RUN_DURATION) * 100, 0, 100)}%`;
  const comboLabel = $('comboLabel');
  comboLabel.classList.toggle('is-hidden', tactical || (run.combo < 2 && run.overdrive <= 0));
  comboLabel.classList.toggle('overdrive', !tactical && run.overdrive > 0);
  comboLabel.textContent = run.overdrive > 0 ? `OVERDRIVE ${run.overdrive.toFixed(1)}s` : `КОМБО ×${run.combo}`;
  $('killCount').textContent = pad(run.kills, 3);
  $('scrapCount').textContent = tactical ? String(Math.max(0, run.targetKills - run.kills)) : pad(run.scrap, 3);
  $('weaponStatus').textContent = tactical
    ? (player.reloading ? 'ПЕРЕЗАРЯДКА...' : `${player.magazine} / ${player.reserveAmmo} ПАТРОНОВ`)
    : '∞ БЕЗ КОНЦА ПАТРОНОВ';

  const dashRatio = player.dashCooldown / player.dashMax;
  $('dashCooldown').textContent = player.dashCooldown > 0 ? Math.ceil(player.dashCooldown) : '';
  $('dashCooldownFill').style.height = `${dashRatio * 100}%`;
  const empRatio = player.empCooldown / player.empMax;
  $('empCooldown').textContent = player.empCooldown > 0 ? Math.ceil(player.empCooldown) : '';
  $('empCooldownFill').style.height = `${empRatio * 100}%`;
}

function update(dt) {
  run.time += dt;
  if (gameMode !== 'tactical' && run.time >= RUN_DURATION) {
    run.time = RUN_DURATION;
    updateHUD();
    endRun(true);
    return;
  }
  updateCombo(dt);
  updatePlayer(dt);
  if (state !== 'playing') return;
  updateSpawning(dt);
  updateEnemies(dt);
  if (state !== 'playing') return;
  updateBullets(dt);
  updatePickups(dt);
  updateParticles(dt);
  updateCamera(dt);
  updateHUD();
  drawMinimap();
}

function drawWorld() {
  const viewLeft = camera.x - width / 2 - 100;
  const viewRight = camera.x + width / 2 + 100;
  const viewTop = camera.y - height / 2 - 100;
  const viewBottom = camera.y + height / 2 + 100;
  ctx.fillStyle = '#080e17';
  ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);

  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(51,82,99,0.16)';
  ctx.beginPath();
  const gridStartX = Math.max(0, Math.floor(viewLeft / 50) * 50);
  const gridStartY = Math.max(0, Math.floor(viewTop / 50) * 50);
  for (let x = gridStartX; x < Math.min(WORLD_SIZE, viewRight); x += 50) {
    ctx.moveTo(x, Math.max(0, viewTop));
    ctx.lineTo(x, Math.min(WORLD_SIZE, viewBottom));
  }
  for (let y = gridStartY; y < Math.min(WORLD_SIZE, viewBottom); y += 50) {
    ctx.moveTo(Math.max(0, viewLeft), y);
    ctx.lineTo(Math.min(WORLD_SIZE, viewRight), y);
  }
  ctx.stroke();

  ctx.fillStyle = '#0d1520';
  ctx.strokeStyle = '#182735';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 5; i += 1) {
    const p = i * 600;
    ctx.fillRect(p - 55, 0, 110, WORLD_SIZE);
    ctx.fillRect(0, p - 55, WORLD_SIZE, 110);
    ctx.strokeRect(p - 55, 0, 110, WORLD_SIZE);
    ctx.strokeRect(0, p - 55, WORLD_SIZE, 110);
  }

  ctx.save();
  ctx.strokeStyle = 'rgba(104,130,145,0.24)';
  ctx.lineWidth = 2;
  ctx.setLineDash([24, 28]);
  ctx.beginPath();
  for (let i = 0; i <= 5; i += 1) {
    const p = i * 600;
    ctx.moveTo(p, 0); ctx.lineTo(p, WORLD_SIZE);
    ctx.moveTo(0, p); ctx.lineTo(WORLD_SIZE, p);
  }
  ctx.stroke();
  ctx.restore();

  for (const light of lights) {
    if (light.x < viewLeft - 200 || light.x > viewRight + 200 || light.y < viewTop - 200 || light.y > viewBottom + 200) continue;
    const gradient = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, 150);
    gradient.addColorStop(0, light.color === '#ff3d81' ? 'rgba(255,61,129,0.11)' : 'rgba(85,246,255,0.09)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(light.x - 150, light.y - 150, 300, 300);
    ctx.fillStyle = light.color;
    ctx.fillRect(light.x - 3, light.y - 3, 6, 6);
  }

  for (const building of buildings) {
    if (building.x + building.w < viewLeft || building.x > viewRight || building.y + building.h < viewTop || building.y > viewBottom) continue;
    drawBuilding(building);
  }

  ctx.strokeStyle = 'rgba(255,61,129,0.5)';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 12]);
  ctx.strokeRect(5, 5, WORLD_SIZE - 10, WORLD_SIZE - 10);
  ctx.setLineDash([]);
}

function drawBuilding(building) {
  const { x, y, w, h } = building;
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(x + 13, y + 15, w, h);
  const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
  gradient.addColorStop(0, '#182532');
  gradient.addColorStop(1, '#101a26');
  ctx.fillStyle = gradient;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#314552';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(105,139,153,0.18)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 10, y + 10, w - 20, h - 20);

  ctx.fillStyle = '#0a121c';
  for (const vent of building.vents) ctx.fillRect(x + vent.x, y + vent.y, vent.w, vent.h);
  ctx.fillStyle = building.color;
  ctx.globalAlpha = 0.75;
  ctx.fillRect(x + 12, y + h - 5, Math.min(65, w * 0.35), 2);
  ctx.fillRect(x + w - 16, y + 12, 3, 22);
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#08111a';
  ctx.fillRect(x + 12, y + 12, Math.min(130, w - 24), 25);
  ctx.strokeStyle = building.color;
  ctx.globalAlpha = 0.55;
  ctx.strokeRect(x + 12, y + 12, Math.min(130, w - 24), 25);
  ctx.globalAlpha = 1;
  ctx.fillStyle = building.color;
  ctx.font = '700 10px "Courier New", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(building.name, x + 20, y + 29);

  ctx.fillStyle = 'rgba(130,157,169,0.22)';
  ctx.font = '8px "Courier New", monospace';
  ctx.fillText(`BLD-${pad(Math.floor(x / 100) * 10 + Math.floor(y / 100), 3)}`, x + 14, y + h - 14);
}

function drawPickups() {
  for (const pickup of pickups) {
    const pulse = 1 + Math.sin(pickup.phase) * 0.15;
    ctx.save();
    ctx.translate(pickup.x, pickup.y);
    ctx.shadowBlur = 12;
    if (pickup.type === 'xp') {
      ctx.rotate(Math.PI / 4 + pickup.phase * 0.15);
      ctx.fillStyle = '#f7e76a';
      ctx.shadowColor = '#f7e76a';
      const size = 4.5 * pulse;
      ctx.fillRect(-size, -size, size * 2, size * 2);
    } else if (pickup.type === 'health') {
      ctx.fillStyle = '#55f6ff';
      ctx.shadowColor = '#55f6ff';
      ctx.fillRect(-3, -8, 6, 16);
      ctx.fillRect(-8, -3, 16, 6);
    } else {
      ctx.rotate(pickup.phase * 0.2);
      ctx.strokeStyle = '#ff3d81';
      ctx.shadowColor = '#ff3d81';
      ctx.lineWidth = 2;
      ctx.strokeRect(-6, -6, 12, 12);
      ctx.fillStyle = '#ff3d81';
      ctx.fillRect(-2, -2, 4, 4);
    }
    ctx.restore();
  }
}

function drawEnemies() {
  for (const enemy of enemies) {
    ctx.save();
    ctx.translate(enemy.x, enemy.y);
    ctx.rotate(enemy.angle);
    ctx.shadowColor = enemy.color;
    ctx.shadowBlur = enemy.hitFlash > 0 ? 22 : 10;
    ctx.fillStyle = enemy.hitFlash > 0 ? '#ffffff' : '#151b27';
    ctx.strokeStyle = enemy.color;
    ctx.lineWidth = enemy.type === 'boss' ? 3 : 2;

    if (enemy.type === 'drone') {
      ctx.beginPath();
      ctx.moveTo(16, 0); ctx.lineTo(3, 12); ctx.lineTo(-13, 8); ctx.lineTo(-8, 0); ctx.lineTo(-13, -8); ctx.lineTo(3, -12); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = enemy.color;
      ctx.fillRect(1, -3, 8, 6);
      ctx.fillRect(-12, -12, 5, 4);
      ctx.fillRect(-12, 8, 5, 4);
    } else if (enemy.type === 'runner') {
      ctx.beginPath();
      ctx.moveTo(17, 0); ctx.lineTo(-11, 10); ctx.lineTo(-6, 0); ctx.lineTo(-11, -10); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = enemy.color;
      ctx.fillRect(0, -2, 8, 4);
    } else if (enemy.type === 'gunner') {
      ctx.beginPath();
      ctx.moveTo(17, 0); ctx.lineTo(4, 13); ctx.lineTo(-13, 9); ctx.lineTo(-17, 0); ctx.lineTo(-13, -9); ctx.lineTo(4, -13); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = enemy.color;
      ctx.fillRect(3, -3, 20, 6);
      ctx.fillRect(-10, -13, 5, 4);
      ctx.fillRect(-10, 9, 5, 4);
    } else if (enemy.type === 'brute') {
      ctx.beginPath();
      ctx.moveTo(18, -14); ctx.lineTo(23, -5); ctx.lineTo(23, 12); ctx.lineTo(10, 22); ctx.lineTo(-15, 18); ctx.lineTo(-23, 4); ctx.lineTo(-17, -17); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.strokeRect(-10, -10, 20, 20);
      ctx.fillStyle = enemy.color;
      ctx.fillRect(4, -4, 10, 8);
    } else {
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const angle = (i / 6) * TAU;
        const x = Math.cos(angle) * 38;
        const y = Math.sin(angle) * 38;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.rotate(-enemy.angle * 2);
      ctx.strokeStyle = enemy.color;
      ctx.globalAlpha = 0.5;
      ctx.beginPath(); ctx.arc(0, 0, 25, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = enemy.color;
      ctx.beginPath(); ctx.arc(0, 0, 8, 0, TAU); ctx.fill();
    }
    ctx.restore();

    if (enemy.hp < enemy.maxHp || enemy.type === 'boss') {
      const barWidth = enemy.type === 'boss' ? 76 : enemy.r * 2;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(enemy.x - barWidth / 2, enemy.y - enemy.r - 12, barWidth, 4);
      ctx.fillStyle = enemy.color;
      ctx.fillRect(enemy.x - barWidth / 2, enemy.y - enemy.r - 12, barWidth * clamp(enemy.hp / enemy.maxHp, 0, 1), 4);
    }
    if (enemy.windup || enemy.telegraph > 0) {
      const progress = clamp(1 - enemy.telegraph / 0.35, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.35 + progress * 0.55;
      ctx.strokeStyle = enemy.type === 'gunner' ? '#8b7cff' : '#ff3d81';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(enemy.x, enemy.y, enemy.r + 12 + progress * 18, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(enemy.x + Math.cos(enemy.angle) * (enemy.r + 8), enemy.y + Math.sin(enemy.angle) * (enemy.r + 8));
      ctx.lineTo(enemy.x + Math.cos(enemy.angle) * (enemy.r + 48), enemy.y + Math.sin(enemy.angle) * (enemy.r + 48));
      ctx.stroke();
      ctx.restore();
    }
    if (enemy.stun > 0) {
      ctx.strokeStyle = '#55f6ff';
      ctx.globalAlpha = 0.6;
      ctx.beginPath(); ctx.arc(enemy.x, enemy.y, enemy.r + 7 + Math.sin(run.time * 12) * 2, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  if (player.target && !player.target.dead) {
    const target = player.target;
    const radius = target.r + 10 + Math.sin(run.time * 6) * 2;
    ctx.save();
    ctx.translate(target.x, target.y);
    ctx.rotate(run.time * 1.5);
    ctx.strokeStyle = 'rgba(85,246,255,0.65)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 4; i += 1) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath(); ctx.arc(0, 0, radius, 0.1, 0.55); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawPlayer() {
  ctx.save();
  ctx.translate(player.x, player.y);
  if (player.invuln > 0 && Math.floor(player.invuln * 30) % 2 === 0) ctx.globalAlpha = 0.5;
  if (player.shield > 0) {
    ctx.strokeStyle = `rgba(140,168,255,${0.25 + (player.shield / player.maxShield) * 0.35})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 25 + Math.sin(performance.now() * 0.004) * 1.5, 0, TAU); ctx.stroke();
  }
  ctx.rotate(player.angle);
  ctx.shadowColor = '#55f6ff';
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#101d29';
  ctx.strokeStyle = '#55f6ff';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#55f6ff';
  ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-5, -10); ctx.lineTo(-9, 0); ctx.lineTo(-5, 10); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#08111a';
  ctx.fillRect(5, -5, 28, 10);
  ctx.strokeStyle = '#a9fbff';
  ctx.strokeRect(5, -5, 28, 10);
  ctx.fillStyle = '#ff3d81';
  ctx.fillRect(30, -2, 7, 4);
  ctx.restore();
}

function drawProjectiles() {
  ctx.save();
  ctx.lineCap = 'round';
  for (const bullet of bullets) {
    ctx.strokeStyle = bullet.critical || run.overdrive > 0 ? '#f7e76a' : '#55f6ff';
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = 10;
    ctx.lineWidth = bullet.critical ? 4 : 3;
    ctx.beginPath();
    ctx.moveTo(bullet.x - bullet.vx * 0.018, bullet.y - bullet.vy * 0.018);
    ctx.lineTo(bullet.x, bullet.y);
    ctx.stroke();
  }
  for (const bullet of enemyBullets) {
    const color = bullet.color || '#ff3d81';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bullet.x - bullet.vx * 0.025, bullet.y - bullet.vy * 0.025);
    ctx.lineTo(bullet.x, bullet.y);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(bullet.x, bullet.y, bullet.r, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

function drawParticles() {
  for (const particle of particles) {
    const alpha = clamp(particle.life / particle.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (particle.text) {
      ctx.fillStyle = particle.color;
      ctx.font = `700 ${particle.size}px "Courier New", monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(particle.text, particle.x, particle.y);
    } else {
      ctx.fillStyle = particle.color;
      ctx.shadowColor = particle.color;
      ctx.shadowBlur = 5;
      ctx.fillRect(particle.x - particle.size / 2, particle.y - particle.size / 2, particle.size, particle.size);
    }
    ctx.restore();
  }
  for (const effect of effects) {
    ctx.save();
    ctx.globalAlpha = clamp(effect.life / effect.maxLife, 0, 1);
    ctx.strokeStyle = effect.color;
    ctx.shadowColor = effect.color;
    ctx.shadowBlur = 12;
    ctx.lineWidth = effect.width;
    ctx.beginPath(); ctx.arc(effect.x, effect.y, effect.radius, 0, TAU); ctx.stroke();
    ctx.restore();
  }
}

function drawOffscreenBosses() {
  for (const enemy of enemies) {
    if (enemy.type !== 'boss') continue;
    const screenX = enemy.x - camera.x + width / 2;
    const screenY = enemy.y - camera.y + height / 2;
    if (screenX > 30 && screenX < width - 30 && screenY > 30 && screenY < height - 30) continue;
    const angle = Math.atan2(screenY - height / 2, screenX - width / 2);
    const radiusX = width / 2 - 55;
    const radiusY = height / 2 - 55;
    const scale = Math.min(radiusX / Math.max(1, Math.abs(Math.cos(angle))), radiusY / Math.max(1, Math.abs(Math.sin(angle))));
    const x = width / 2 + Math.cos(angle) * scale;
    const y = height / 2 + Math.sin(angle) * scale;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#ff3d81';
    ctx.shadowColor = '#ff3d81';
    ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawMinimap() {
  const size = minimap.width;
  const scale = size / WORLD_SIZE;
  mapCtx.clearRect(0, 0, size, size);
  mapCtx.fillStyle = 'rgba(5,12,20,0.9)';
  mapCtx.fillRect(0, 0, size, size);
  mapCtx.strokeStyle = 'rgba(60,96,111,0.25)';
  mapCtx.lineWidth = 1;
  for (let i = 0; i <= 5; i += 1) {
    mapCtx.beginPath(); mapCtx.moveTo(i * 600 * scale, 0); mapCtx.lineTo(i * 600 * scale, size); mapCtx.stroke();
    mapCtx.beginPath(); mapCtx.moveTo(0, i * 600 * scale); mapCtx.lineTo(size, i * 600 * scale); mapCtx.stroke();
  }
  mapCtx.fillStyle = '#1c303d';
  for (const building of buildings) mapCtx.fillRect(building.x * scale, building.y * scale, building.w * scale, building.h * scale);
  mapCtx.fillStyle = '#ff3d81';
  for (const enemy of enemies) {
    if (enemy.type === 'boss') continue;
    mapCtx.fillRect(enemy.x * scale - 1, enemy.y * scale - 1, 2, 2);
  }
  for (const enemy of enemies) {
    if (enemy.type !== 'boss') continue;
    mapCtx.fillStyle = '#ff3d81';
    mapCtx.fillRect(enemy.x * scale - 3, enemy.y * scale - 3, 6, 6);
  }
  mapCtx.strokeStyle = 'rgba(85,246,255,0.25)';
  mapCtx.strokeRect((camera.x - width / 2) * scale, (camera.y - height / 2) * scale, width * scale, height * scale);
  if (gameMode === 'tactical') {
    mapCtx.strokeStyle = run.extractionActive ? '#55f6ff' : '#536d79';
    mapCtx.lineWidth = 2;
    mapCtx.beginPath();
    mapCtx.arc(run.extractionX * scale, run.extractionY * scale, 4, 0, TAU);
    mapCtx.stroke();
  }
  mapCtx.fillStyle = '#55f6ff';
  mapCtx.shadowColor = '#55f6ff';
  mapCtx.shadowBlur = 6;
  mapCtx.beginPath(); mapCtx.arc(player.x * scale, player.y * scale, 3, 0, TAU); mapCtx.fill();
  mapCtx.shadowBlur = 0;
}

function drawExtraction() {
  if (state === 'menu' || gameMode !== 'tactical' || !run) return;
  const active = run.extractionActive;
  const pulse = active ? Math.sin(run.time * 4) * 4 : 0;
  const color = active ? '#55f6ff' : '#536d79';
  ctx.save();
  ctx.translate(run.extractionX, run.extractionY);
  ctx.globalAlpha = active ? 0.95 : 0.42;
  ctx.fillStyle = active ? 'rgba(85,246,255,0.07)' : 'rgba(83,109,121,0.04)';
  ctx.beginPath();
  ctx.arc(0, 0, 58 + pulse, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = active ? 14 : 0;
  ctx.lineWidth = active ? 3 : 1.5;
  ctx.setLineDash([12, 9]);
  ctx.beginPath();
  ctx.arc(0, 0, 58 + pulse, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(-15, 0); ctx.lineTo(15, 0);
  ctx.moveTo(0, -15); ctx.lineTo(0, 15);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = color;
  ctx.font = '700 11px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(active ? 'E // EXTRACTION' : 'EXTRACTION // LOCKED', 0, -76);
  ctx.font = '700 9px "Courier New", monospace';
  ctx.fillText(active ? 'ДОЙДИ ДО ЦЕНТРА' : 'ЗАЧИСТИ ЛОКАЦИЮ', 0, 82);
  ctx.restore();
}

function render(now) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#070c14';
  ctx.fillRect(0, 0, width, height);

  if (state === 'menu') {
    camera.x = WORLD_SIZE / 2 + Math.sin(now * 0.00008) * 90;
    camera.y = WORLD_SIZE / 2 + Math.cos(now * 0.00006) * 70;
  }
  const shakeX = camera.shake > 0 ? random(-camera.shake, camera.shake) : 0;
  const shakeY = camera.shake > 0 ? random(-camera.shake, camera.shake) : 0;
  ctx.save();
  ctx.translate(width / 2 - camera.x + shakeX, height / 2 - camera.y + shakeY);
  drawWorld();
  drawPickups();
  drawExtraction();
  drawProjectiles();
  drawEnemies();
  drawPlayer();
  drawParticles();
  if (state === 'menu') drawMenuDrones(now);
  ctx.restore();
  drawOffscreenBosses();

  if (damageFlash > 0) {
    ctx.fillStyle = `rgba(255,30,85,${damageFlash * 0.16})`;
    ctx.fillRect(0, 0, width, height);
  }
  if (state !== 'menu' && player.hp / player.maxHp < 0.3) {
    const gradient = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.25, width / 2, height / 2, Math.max(width, height) * 0.7);
    gradient.addColorStop(0, 'rgba(255,20,70,0)');
    gradient.addColorStop(1, `rgba(255,20,70,${0.12 + Math.sin(now * 0.006) * 0.04})`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
}

function drawMenuDrones(now) {
  for (let i = 0; i < 7; i += 1) {
    const angle = now * 0.00012 * (i % 2 ? 1 : -1) + i * 1.7;
    const radius = 230 + i * 37;
    const x = player.x + Math.cos(angle) * radius;
    const y = player.y + Math.sin(angle) * radius * 0.65;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + Math.PI / 2);
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = i % 3 === 0 ? '#55f6ff' : '#ff3d81';
    ctx.fillStyle = '#111b28';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(0, 9); ctx.lineTo(-12, 0); ctx.lineTo(0, -9); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}

function frame(now) {
  const dt = Math.min(0.033, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (state === 'playing') update(dt);
  render(now);
  requestAnimationFrame(frame);
}

$('startBtn').addEventListener('click', () => startGame('tactical'));
$('arenaBtn').addEventListener('click', () => startGame('arena'));
$('restartBtn').addEventListener('click', () => startGame(gameMode));
$('resumeBtn').addEventListener('click', togglePause);
$('pauseBtn').addEventListener('click', togglePause);
$('quitBtn').addEventListener('click', returnToMenu);
$('menuBtn').addEventListener('click', returnToMenu);
$('audioBtn').addEventListener('click', () => sound.toggle());
$('dashBtn').addEventListener('click', tryDash);
$('empBtn').addEventListener('click', tryEMP);
$('touchDash').addEventListener('pointerdown', (event) => { event.preventDefault(); tryDash(); });
$('touchEmp').addEventListener('pointerdown', (event) => { event.preventDefault(); tryEMP(); });

window.addEventListener('keydown', (event) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (event.repeat) return;
  if (event.code === 'Space') tryDash();
  if (event.code === 'KeyQ') tryEMP();
  if (event.code === 'KeyR') startReload();
  if (event.code === 'KeyE') tryExtraction();
  if (event.code === 'Escape' || event.code === 'KeyP') togglePause();
  if (state === 'levelup' && ['Digit1', 'Digit2', 'Digit3'].includes(event.code)) {
    const card = $('upgradeCards').children[Number(event.code.slice(-1)) - 1];
    if (card) card.click();
  }
  if (state === 'menu' && event.code === 'Enter') startGame('tactical');
  if ((state === 'gameover' || state === 'won') && event.code === 'Enter') startGame(gameMode);
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => {
  keys.clear();
  if (state === 'playing') togglePause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') togglePause();
});
window.addEventListener('resize', resize);

canvas.addEventListener('pointermove', (event) => {
  mouse.x = event.clientX;
  mouse.y = event.clientY;
  mouse.active = true;
});
canvas.addEventListener('pointerdown', (event) => {
  sound.init();
  mouse.x = event.clientX;
  mouse.y = event.clientY;
  mouse.active = true;
  if (event.button === 0) mouse.down = true;
});
window.addEventListener('pointerup', () => { mouse.down = false; });
window.addEventListener('pointercancel', () => { mouse.down = false; });

const joystick = $('joystick');
const stickKnob = $('stickKnob');
let joystickPointer = null;
function updateJoystick(event) {
  const rect = joystick.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  let dx = event.clientX - centerX;
  let dy = event.clientY - centerY;
  const length = Math.hypot(dx, dy);
  const max = rect.width * 0.32;
  if (length > max) {
    dx = (dx / length) * max;
    dy = (dy / length) * max;
  }
  touchMove.x = dx / max;
  touchMove.y = dy / max;
  touchMove.active = Math.hypot(touchMove.x, touchMove.y) > 0.08;
  stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
}
joystick.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  joystickPointer = event.pointerId;
  joystick.setPointerCapture(event.pointerId);
  touchMove.active = true;
  updateJoystick(event);
});
joystick.addEventListener('pointermove', (event) => {
  if (event.pointerId === joystickPointer) updateJoystick(event);
});
function releaseJoystick(event) {
  if (event.pointerId !== joystickPointer) return;
  joystickPointer = null;
  touchMove = { x: 0, y: 0, active: false };
  stickKnob.style.transform = 'translate(0, 0)';
}
joystick.addEventListener('pointerup', releaseJoystick);
joystick.addEventListener('pointercancel', releaseJoystick);

resize();
generateWorld();
resetRun();
updateAudioButton();
requestAnimationFrame(frame);
