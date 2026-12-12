// 《钢铁黎明》 rules — deterministic (no Math.random / Date: hash(stageTick, id, salt)), runs in the browser AND in openmotion_game_simulate.
// 30 ticks = 1 s. One cell = 1 unit; the 13×13 arena spans x/z −6..6 (cell centre = index − 6). Terrain lives on a 26×26 quarter grid.
// State is plain JSON (ids only, no object references) so it survives the runtime's serialization.
// Action vocabulary: { type:'input', dir:0..3|null, fire:boolean } (held input state), 'next' (stage cleared), 'restart', 'restartAll', 'wait', 'tick' (null player).
export const meta = { minPlayers: 1, maxPlayers: 1, tickRate: 30, serverTick: true };

export const config = {
  N: 13, tankHalf: 0.42,
  playerSpeed: 4.2, respawnDelay: 45, spawnShield: 75, lives: 3,
  bulletSpeed: 11, bulletSpeedUp: 16, bulletHalf: 0.08, bulletStep: 0.2,
  maxOnField: 4, spawnEvery: 66, spawnAnim: 30, spawnCols: [0, 6, 12], playerSpawn: [4, 12],
  iceDecel: 14, glideMin: 0.4, refreezeTicks: 450,
  itemTtl: 420, dropAt: [3, 10, 17],
  shieldTicks: 300, freezeTicks: 240, shovelTicks: 450, drillTicks: 450, chainsTicks: 600, flareTicks: 360,
  baseBias: 0.35, baseBiasLate: 0.55, playerBias: 0.18, lateAfter: 1200,
  hitStopKill: 2, hitStopDeath: 4, hitStopBase: 5,
};
export const DIRS = { DX: [0, 1, 0, -1], DZ: [-1, 0, 1, 0], NAME: ['up', 'right', 'down', 'left'] };
export const KINDS = {
  basic: { speed: 2.6, hp: 1, score: 100, bullet: 9, label: '普通' },
  fast: { speed: 4.0, hp: 1, score: 200, bullet: 10, label: '快速' },
  heavy: { speed: 2.0, hp: 3, score: 400, bullet: 11, label: '重装' },
};
export const ITEMS = { helmet: '头盔 · 护盾', star: '星章 · 升级', grenade: '手雷 · 清场', timer: '定时 · 冻结', shovel: '铁锹 · 加固基地', tank: '加命', chains: '防滑链 · 冰面不打滑', drill: '钻地弹 · 击穿钢块', flare: '照明弹 · 照亮全场' };
function roster(b, f, h) { const k = []; while (b + f + h) { const i = k.length; if (h && (i % 3 === 2 || !b && !f)) { k.push('heavy'); h--; } else if (f && (i % 3 === 1 || !b)) { k.push('fast'); f--; } else { k.push('basic'); b--; } } return k; }

export const LEVELS = [
  { name: '黄昏训练场', theme: 'dusk', caption: '守住军旗，消灭 20 辆敌军', tip: '打闪红光的坦克会掉道具：头盔护盾、星章升级、手雷清场', roster: roster(14, 4, 2), drops: ['helmet', 'star', 'grenade'],
    map: ['.............', '.B.B.B.B.B.B.', '.B.B.B.B.BBT.', 'TB.B.B.B.B.B.', '.B.B.B.B.B.B.', '.B.B..S..B.B.', '......B......', '.B.B.B.B.B.B.', '.B.B.B.B.BBT.', 'TB.B.B.B.B.B.', '.B.B.....B.B.', '.....BBB.....', '.....BEB.....'] },
  { name: '冰湖', theme: 'ice', caption: '冰面会打滑，薄冰一打就碎', tip: '专属道具「防滑链」：冰面上不再打滑。脚下是薄冰时别挨炮', roster: roster(8, 8, 4), drops: ['chains', 'star', 'helmet'],
    map: ['IIIIII.IIIIII', 'IBBIIB.BIIBBI', 'IBBIIB.BIIBBI', 'IIIIIIIIIIIII', 'IIIIWIIIIWIII', 'IIIIWIIIIWIII', 'WWiWWWWiWWiWW', 'IIIIIIIIIIIII', 'IBBIIB.BIIBBI', 'IBBIIBKBIBBII', 'IIIIIIIIIIIII', '.....BBB.....', '.....BEB.....'] },
  { name: '钢铁要塞', theme: 'fort', caption: '钢块挡路，重装成群', tip: '专属道具「钻地弹」：一段时间内炮弹能击穿钢块', roster: roster(4, 6, 10), drops: ['drill', 'shovel', 'star'],
    map: ['.............', 'SS.B.B.B.B.SS', '..B.B.B.B.B..', 'S..S..S..S..S', '.BB.B.B.B.BB.', 'SS.B.B.B.B.SS', '......B......', 'SS.B.B.B.B.SS', '.BB.B.B.B.BB.', 'S..S..S..S..S', '..B.B.B.B.B..', '.....BBB.....', '.....BEB.....'] },
  { name: '夜战', theme: 'night', caption: '黑暗战场，车灯是唯一的光', tip: '专属道具「照明弹」：照亮全场。树丛后面有人', roster: roster(6, 8, 6), drops: ['flare', 'helmet', 'star'],
    map: ['.............', '.T.B.B.B.B.T.', '.T.B.B.B.B.T.', '.....B.B.....', '.BB..B.B..BB.', '.....B.B.....', '.TT...B...TT.', '.....B.B.....', '.BB..B.B..BB.', '.....B.B.....', '.T.B.B.B.B.T.', '.....BBB.....', '.....BEB.....'] },
];
const BASE_WALLS = [[5, 11], [6, 11], [7, 11], [5, 12], [7, 12]];

const N = 13, Q = 26, HALF = 6.5;
const T = { EMPTY: 0, BRICK: 1, STEEL: 2, WATER: 3, BASE: 5 };
const F = { GROUND: 0, ICE: 1, THIN: 2 };
const DX = DIRS.DX, DZ = DIRS.DZ;
const qk = (qx, qz) => qz * Q + qx;
const qIdx = w => Math.floor((w + HALF) / 0.5);
const cellOf = w => Math.max(0, Math.min(N - 1, Math.floor(w + HALF)));
const ck = (cx, cz) => cz * N + cx;
const solidTank = t => t === -1 || t === T.BRICK || t === T.STEEL || t === T.WATER || t === T.BASE;
const inArena = (x, z) => Math.abs(x) <= HALF && Math.abs(z) <= HALF;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const cellKey = ck, cellIndexOf = cellOf;

export function hash(a, b, c) { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul((c | 0) + 1, 974634551); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }

// ---------- setup ----------
export function setup(ctx, players) {
  const id = players[0] ?? 'player-1';
  const s = { selfId: id, players: {}, tick: ctx.tick, phase: 'playing', result: null, reason: null, level: 0, score: 0, lives: config.lives, best: 0,
    ter: new Array(Q * Q).fill(0), floor: new Array(N * N).fill(0), tree: new Array(N * N).fill(0), refreeze: {},
    player: null, enemies: [], bullets: [], items: [], input: { dir: null, fire: false }, queue: [], roster: [], drops: [], dropIdx: 0,
    spawnIdx: 0, spawnT: 0, killed: 0, stageClear: false, stageTick: 0, serial: 0, nextId: 1, events: [], freezeT: 0, shovelT: 0, flashT: 0,
    base: { cx: 6, cz: 12, alive: true } };
  s.players[id] = { id, connected: true, x: 0, z: 0 };
  return loadLevel(s, 0, ctx);
}
function parseMap(s, L) {
  s.ter.fill(0); s.floor.fill(0); s.tree.fill(0);
  for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) {
    const ch = L.map[cz][cx], f = ck(cx, cz);
    const t = ch === 'B' ? T.BRICK : ch === 'S' ? T.STEEL : ch === 'W' ? T.WATER : ch === 'E' ? T.BASE : T.EMPTY;
    s.floor[f] = ch === 'I' || ch === 'K' ? F.ICE : (ch === 'i' || ch === 'j') ? F.THIN : F.GROUND;
    s.tree[f] = ch === 'T' || ch === 'K' || ch === 'j' ? 1 : 0;
    for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) s.ter[qk(2 * cx + dx, 2 * cz + dz)] = t;
  }
}
function loadLevel(s, idx, ctx) {
  const L = LEVELS[idx];
  s.level = idx; parseMap(s, L);
  s.queue = L.roster.slice(); s.roster = L.roster; s.drops = L.drops; s.dropIdx = 0; s.spawnIdx = 0; s.spawnT = 45; s.killed = 0; s.stageClear = false; s.stageTick = 0;
  s.player = { x: config.playerSpawn[0] - 6, z: config.playerSpawn[1] - 6, dir: 0, alive: true, respawnT: 0, shieldT: config.spawnShield, power: 0, glide: 0, moving: false, chainsT: 0, drillT: 0, lampT: 0, stuckT: 0, recoil: 0, isPlayer: true };
  s.enemies = []; s.bullets = []; s.items = []; s.refreeze = {}; s.freezeT = 0; s.shovelT = 0; s.flashT = 0; s.input = { dir: null, fire: false };
  s.base.alive = true; s.phase = 'playing'; s.result = null; s.reason = null;
  s.players[s.selfId] = { id: s.selfId, connected: true, x: s.player.x, z: s.player.z };
  event(s, 'level', { level: idx });
  return s;
}
function event(s, kind, extra = {}) { s.events.push({ id: ++s.serial, kind, tick: s.tick, ...extra }); if (s.events.length > 80) s.events.shift(); }
const alive = s => s.enemies.filter(e => e.alive);

// ---------- terrain ----------
function terAt(s, x, z) { if (!inArena(x, z)) return -1; return s.ter[qk(qIdx(x), qIdx(z))]; }
function blocked(s, self, x, z) {
  const h = config.tankHalf;
  if (Math.abs(x) + h > HALF || Math.abs(z) + h > HALF) return true;
  for (const [sx, sz] of [[-h, -h], [h, -h], [-h, h], [h, h]]) if (solidTank(terAt(s, x + sx, z + sz))) return true;
  for (const o of s.enemies) { if (!o.alive || o === self) continue; if (self.isPlayer && s.player.shieldT > 0) continue; if (Math.abs(o.x - x) < h * 2 && Math.abs(o.z - z) < h * 2) return true; }
  if (!self.isPlayer && s.player.alive && s.player.shieldT <= 0 && Math.abs(s.player.x - x) < h * 2 && Math.abs(s.player.z - z) < h * 2) return true;
  return false;
}
// Perpendicular alignment: every tank keeps an `align` lane (a multiple of 0.5) on its cross axis. A direction change
// picks the nearest half lane; the wall slip below re-targets it to a cell lane whose way forward is open.
function tryMove(s, t, d) {
  const vertical = t.dir === 0 || t.dir === 2;
  if (t.align === undefined || t.align === null) t.align = Math.round((vertical ? t.x : t.z) * 2) / 2;
  let x = t.x, z = t.z, off = t.align - (vertical ? x : z);
  if (Math.abs(off) < 1e-4) off = 0; else { const step = Math.sign(off) * Math.min(Math.abs(off), d); if (vertical) x += step; else z += step; }
  const nx = x + DX[t.dir] * d, nz = z + DZ[t.dir] * d;
  if (!blocked(s, t, nx, nz)) { t.x = nx; t.z = nz; t.moving = true; return true; }
  if (off !== 0 && !blocked(s, t, x, z)) { t.x = x; t.z = z; t.moving = true; return true; }   // still sliding into the lane
  const cur = vertical ? x : z, lo = Math.floor(cur + 1e-6), hi = Math.ceil(cur - 1e-6);
  if (lo !== hi) for (const lane of Math.abs(lo - cur) <= Math.abs(hi - cur) ? [lo, hi] : [hi, lo]) {
    if (Math.abs(lane - t.align) < 1e-6 || blocked(s, t, vertical ? lane : nx, vertical ? nz : lane)) continue;
    t.align = lane; return true;   // next tick slides toward the open lane
  }
  t.moving = false; return false;
}
// A shell destroys the half-strip (two quarters) it hits — a brick cell takes two shots.
function hitHalf(s, qx, qz, alongZ, type) {
  const cx = qx >> 1, cz = qz >> 1, targets = alongZ ? [[2 * cx, qz], [2 * cx + 1, qz]] : [[qx, 2 * cz], [qx, 2 * cz + 1]];
  let any = false;
  for (const [a, b] of targets) { const k = qk(a, b); if (s.ter[k] === type) { s.ter[k] = T.EMPTY; any = true; } }
  return any;
}
function floorAt(s, x, z) { return inArena(x, z) ? s.floor[ck(cellOf(x), cellOf(z))] : F.GROUND; }
function breakThinIce(s, cx, cz) {
  const f = ck(cx, cz); if (s.floor[f] !== F.THIN) return false;
  for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) s.ter[qk(2 * cx + dx, 2 * cz + dz)] = T.WATER;
  s.refreeze[f] = config.refreezeTicks; event(s, 'ice', { cx, cz });
  const on = t => t.alive && cellOf(t.x) === cx && cellOf(t.z) === cz, ox = cx - 6, oz = cz - 6, R = 0.5 + config.tankHalf;
  // a hull only partly over the collapsing ice is shoved clear; a hull centred on it goes down
  const shove = t => {
    const dx = t.x - ox, dz = t.z - oz; if (Math.abs(dx) >= R || Math.abs(dz) >= R) return false;
    const px = Math.sign(dx) * (R - Math.abs(dx)), pz = Math.sign(dz) * (R - Math.abs(dz)), horiz = px !== 0 && (pz === 0 || Math.abs(px) <= Math.abs(pz));
    const nx = t.x + (horiz ? px : 0), nz = t.z + (horiz ? 0 : pz);
    if (!blocked(s, t, nx, nz)) { t.x = nx; t.z = nz; t.align = null; return true; }
    return false;
  };
  for (const e of s.enemies.slice()) if (e.alive && e.spawnT <= 0 && on(e) || (e.alive && e.spawnT <= 0 && Math.abs(e.x - ox) < R && Math.abs(e.z - oz) < R && !shove(e))) killEnemy(s, e, 'sink');
  if (s.player.alive && s.player.shieldT <= 0 && (on(s.player) || (Math.abs(s.player.x - ox) < R && Math.abs(s.player.z - oz) < R && !shove(s.player)))) killPlayer(s, 'sink');
  return true;
}
function setBaseWalls(s, type) {
  for (const [cx, cz] of BASE_WALLS) for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) s.ter[qk(2 * cx + dx, 2 * cz + dz)] = type;
  event(s, 'walls', { steel: type === T.STEEL });
}

// ---------- combat ----------
function fireFrom(s, t, isPlayer) {
  const owner = isPlayer ? 'P' : t.id;
  if (s.bullets.filter(b => b.owner === owner).length >= (isPlayer && t.power >= 2 ? 2 : 1)) return false;
  const speed = isPlayer ? (t.power >= 1 ? config.bulletSpeedUp : config.bulletSpeed) : KINDS[t.kind].bullet;
  const b = { id: s.nextId++, owner, fromPlayer: isPlayer, x: t.x + DX[t.dir] * 0.6, z: t.z + DZ[t.dir] * 0.6, dir: t.dir, speed, dead: false,
    drill: isPlayer && (t.drillT > 0 || t.power >= 3) };
  s.bullets.push(b); t.recoil = 1; event(s, 'fire', { x: b.x, z: b.z, dir: b.dir, player: isPlayer, eid: isPlayer ? 0 : t.id });
  bulletHit(s, b);   // muzzle inside a wall = immediate hit
  return true;
}
function bulletHit(s, b) {
  if (Math.abs(b.x) > HALF - config.bulletHalf || Math.abs(b.z) > HALF - config.bulletHalf) { b.dead = true; event(s, 'spark', { x: b.x, z: b.z, dir: b.dir }); return true; }
  const qx = qIdx(b.x), qz = qIdx(b.z), t = s.ter[qk(qx, qz)];
  if (t === T.BASE) { b.dead = true; destroyBase(s); return true; }
  if (t === T.BRICK) { b.dead = true; hitHalf(s, qx, qz, b.dir % 2 === 0, T.BRICK); event(s, 'brick', { x: b.x, z: b.z, dir: b.dir }); return true; }
  if (t === T.STEEL) {
    b.dead = true;
    if (b.drill) { hitHalf(s, qx, qz, b.dir % 2 === 0, T.STEEL); event(s, 'steelBreak', { x: b.x, z: b.z, dir: b.dir }); } else event(s, 'spark', { x: b.x, z: b.z, dir: b.dir, steel: true });
    return true;
  }
  if (b.fromPlayer) {
    for (const e of s.enemies) { if (!e.alive || e.spawnT > 15) continue; if (Math.abs(e.x - b.x) < 0.5 && Math.abs(e.z - b.z) < 0.5) { b.dead = true; hitEnemy(s, e); return true; } }
    for (const o of s.bullets) { if (o.dead || o.fromPlayer) continue; if (Math.abs(o.x - b.x) < 0.3 && Math.abs(o.z - b.z) < 0.3) { o.dead = true; b.dead = true; event(s, 'spark', { x: b.x, z: b.z, dir: b.dir }); return true; } }
  } else {
    const p = s.player;
    if (p.alive && Math.abs(p.x - b.x) < 0.5 && Math.abs(p.z - b.z) < 0.5) {
      b.dead = true;
      if (p.shieldT > 0) { event(s, 'shieldHit', { x: b.x, z: b.z }); return true; }
      killPlayer(s, 'shot'); return true;
    }
  }
  if (floorAt(s, b.x, b.z) === F.THIN) breakThinIce(s, cellOf(b.x), cellOf(b.z));
  return false;
}
function hitEnemy(s, e) {
  e.hp -= 1; e.flashT = 6;
  if (e.hp <= 0) killEnemy(s, e, 'shot'); else event(s, 'hit', { eid: e.id, x: e.x, z: e.z });
}
function killEnemy(s, e, why) {
  if (!e.alive) return;
  e.alive = false; s.killed++; s.score += KINDS[e.kind].score;
  event(s, 'kill', { eid: e.id, x: e.x, z: e.z, unit: e.kind, score: KINDS[e.kind].score, why });
  if (e.drop && s.dropIdx < s.drops.length) spawnItem(s, s.drops[s.dropIdx++]);
  checkClear(s);
}
function killPlayer(s, why) {
  const p = s.player; if (!p.alive) return;
  p.alive = false; p.glide = 0; p.respawnT = config.respawnDelay; p.power = Math.max(0, p.power - 1); p.drillT = 0; p.chainsT = 0;
  s.lives -= 1; event(s, 'playerHit', { x: p.x, z: p.z, why });
  if (s.lives <= 0) lose(s, 'lives');
}
function destroyBase(s) {
  if (!s.base.alive) return;
  s.base.alive = false; event(s, 'baseDown', { x: 0, z: 6 }); lose(s, 'base');
}
function lose(s, reason) { if (s.result) return; s.result = 'loss'; s.phase = 'loss'; s.reason = reason; event(s, 'loss', { reason }); }
function win(s) { s.result = 'win'; s.phase = 'win'; event(s, 'win', { score: s.score }); }
function checkClear(s) {
  if (s.stageClear || s.killed < s.roster.length || s.queue.length || alive(s).length) return;
  s.stageClear = true; event(s, 'stageClear', { level: s.level, score: s.score });
  if (s.level + 1 >= LEVELS.length) win(s);
}
function spawnItem(s, kind) {
  const p = s.player, start = Math.floor(hash(s.stageTick, 7, s.dropIdx) * 169);
  for (let k = 0; k < 169; k++) {
    const f = (start + k) % 169, cx = f % N, cz = (f / N) | 0;
    let free = s.floor[f] !== F.THIN && !(cx === 6 && cz === 12) && !BASE_WALLS.some(([bx, bz]) => bx === cx && bz === cz);
    for (let dz = 0; dz < 2 && free; dz++) for (let dx = 0; dx < 2; dx++) if (s.ter[qk(2 * cx + dx, 2 * cz + dz)] !== T.EMPTY) free = false;
    if (!free || Math.hypot(cx - 6, cz - 6) < 1.5 || (p.alive && Math.hypot(cx - cellOf(p.x), cz - cellOf(p.z)) < 2)) continue;
    s.items.push({ id: s.nextId++, kind, cx, cz, x: cx - 6, z: cz - 6, ttl: config.itemTtl }); event(s, 'item', { item: kind, x: cx - 6, z: cz - 6 }); return;
  }
  if (p.alive) { s.items.push({ id: s.nextId++, kind, cx: cellOf(p.x), cz: cellOf(p.z), x: p.x, z: p.z, ttl: config.itemTtl }); event(s, 'item', { item: kind, x: p.x, z: p.z }); }
}
function pickup(s, it) {
  const p = s.player; s.score += 500; event(s, 'pickup', { item: it.kind, x: it.x, z: it.z });
  switch (it.kind) {
    case 'helmet': p.shieldT = config.shieldTicks; break;
    case 'star': p.power = Math.min(3, p.power + 1); break;
    case 'tank': s.lives += 1; break;
    case 'timer': s.freezeT = config.freezeTicks; event(s, 'freeze'); break;
    case 'shovel': s.shovelT = config.shovelTicks; setBaseWalls(s, T.STEEL); break;
    case 'chains': p.chainsT = config.chainsTicks; break;
    case 'drill': p.drillT = config.drillTicks; break;
    case 'flare': p.lampT = config.flareTicks; s.flashT = 20; event(s, 'flare'); break;
    case 'grenade': for (const e of s.enemies.slice()) if (e.alive) { e.hp = 0; killEnemy(s, e, 'grenade'); } break;
  }
}

// ---------- enemy AI ----------
function chooseDir(s, e) {
  const p = s.player, late = s.stageTick > config.lateAfter;
  const r = hash(s.stageTick, e.id, 11);
  let goal = null;
  if (p.alive && r < config.playerBias) goal = { x: p.x, z: p.z };
  else if (r < config.playerBias + (late ? config.baseBiasLate : config.baseBias)) goal = { x: 0, z: 6 };
  const probe = d => { if (e.dir !== d) e.align = null; e.dir = d; return tryMove(s, e, 0.05); };
  if (goal) {
    const dx = goal.x - e.x, dz = goal.z - e.z;
    const order = Math.abs(dx) > Math.abs(dz) ? [dx > 0 ? 1 : 3, dz > 0 ? 2 : 0] : [dz > 0 ? 2 : 0, dx > 0 ? 1 : 3];
    for (const d of order) if (probe(d)) return;
  }
  const r0 = Math.floor(hash(s.stageTick, e.id, 13) * 4);
  for (const d of [r0, 2, (r0 + 2) % 4, (r0 + 1) % 4, (r0 + 3) % 4]) if (probe(d)) return;
}
function lineBlockedBullet(s, x1, z1, x2, z2) {
  const steps = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 0.25);
  for (let k = 1; k < steps; k++) { const x = x1 + (x2 - x1) * k / steps, z = z1 + (z2 - z1) * k / steps; const t = terAt(s, x, z); if (t === T.STEEL || t === T.BASE) return true; }
  return false;
}
function enemyFire(s, e) {
  const p = s.player, r = hash(s.stageTick, e.id, 21);
  let want = r < 0.12;
  for (const tgt of [p.alive ? p : null, { x: 0, z: 6 }]) {
    if (!tgt) continue;
    const sameCol = Math.abs(tgt.x - e.x) < 0.25, sameRow = Math.abs(tgt.z - e.z) < 0.25;
    if (sameCol || sameRow) {
      const d = sameCol ? (tgt.z < e.z ? 0 : 2) : (tgt.x < e.x ? 3 : 1);
      if (e.dir === d && !lineBlockedBullet(s, e.x, e.z, tgt.x, tgt.z)) { want = r < (tgt === p ? 0.65 : 0.85); break; }
    }
  }
  if (want) fireFrom(s, e, false);
}
function updateEnemy(s, e) {
  if (e.flashT > 0) e.flashT--; if (e.recoil > 0) e.recoil = Math.max(0, e.recoil - 0.15);
  if (e.spawnT > 0) { e.spawnT--; e.moving = false; return; }
  if (s.freezeT > 0) { e.moving = false; return; }
  if (e.fireCd > 0) e.fireCd--; else { enemyFire(s, e); e.fireCd = 20 + Math.floor(hash(s.stageTick, e.id, 22) * 45); }
  if (e.aiT > 0) e.aiT--; else { chooseDir(s, e); e.aiT = 45 + Math.floor(hash(s.stageTick, e.id, 23) * 60); }
  const moved = tryMove(s, e, e.speed / meta.tickRate);
  if (!moved && e.aiT > 4) e.aiT = 4;
}
function spawnEnemies(s) {
  if (s.spawnT > 0) { s.spawnT--; return; }
  if (!s.queue.length || alive(s).length >= config.maxOnField) return;
  for (let k = 0; k < 3; k++) {
    const cx = config.spawnCols[(s.spawnIdx + k) % 3], x = cx - 6, z = -6;
    const busy = s.enemies.some(e => e.alive && Math.abs(e.x - x) < 1.2 && Math.abs(e.z - z) < 1.2) || (s.player.alive && Math.abs(s.player.x - x) < 1.2 && Math.abs(s.player.z - z) < 1.2);
    if (busy) continue;
    const idx = s.roster.length - s.queue.length, kind = s.queue.shift(), K = KINDS[kind];
    const e = { id: s.nextId++, kind, x, z, dir: 2, hp: K.hp, speed: K.speed, alive: true, spawnT: config.spawnAnim, fireCd: 30 + Math.floor(hash(s.stageTick, s.nextId, 31) * 30), aiT: 0, drop: config.dropAt.includes(idx), flashT: 0, moving: false, recoil: 0, isPlayer: false };
    s.enemies.push(e);
    s.spawnIdx = (s.spawnIdx + k + 1) % 3; s.spawnT = config.spawnEvery; event(s, 'spawn', { eid: e.id, x, z, unit: kind });
    return;
  }
  s.spawnT = 12;
}

// ---------- tick ----------
function simulate(s, dt) {
  s.stageTick++;
  if (s.freezeT > 0) s.freezeT--; if (s.flashT > 0) s.flashT--;
  if (s.shovelT > 0 && --s.shovelT === 0) setBaseWalls(s, T.BRICK);
  for (const k in s.refreeze) { if (--s.refreeze[k] <= 0) { delete s.refreeze[k]; const f = +k, cx = f % N, cz = (f / N) | 0; for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) s.ter[qk(2 * cx + dx, 2 * cz + dz)] = T.EMPTY; event(s, 'refreeze', { cx, cz }); } }
  const p = s.player;
  if (p.recoil > 0) p.recoil = Math.max(0, p.recoil - 0.15);
  if (p.alive) {
    if (p.shieldT > 0) p.shieldT--; if (p.chainsT > 0) p.chainsT--; if (p.drillT > 0) p.drillT--; if (p.lampT > 0) p.lampT--;
    if (s.input.fire) fireFrom(s, p, true);
    const onIce = floorAt(s, p.x, p.z) === F.ICE && p.chainsT <= 0;
    if (s.input.dir !== null) {
      if (p.dir !== s.input.dir) p.align = null;
      p.dir = s.input.dir;
      const moved = tryMove(s, p, config.playerSpeed * dt);
      p.glide = moved && onIce ? config.playerSpeed : 0;
      p.stuckT = moved ? 0 : p.stuckT + 1;
    } else if (p.glide > config.glideMin) { tryMove(s, p, p.glide * dt); p.glide -= config.iceDecel * dt; p.stuckT = 0; }
    else { p.glide = 0; p.moving = false; p.stuckT = 0; }
  } else if (!s.result) { p.moving = false; if (--p.respawnT <= 0) { p.alive = true; p.x = config.playerSpawn[0] - 6; p.z = config.playerSpawn[1] - 6; p.dir = 0; p.shieldT = config.spawnShield; p.glide = 0; p.stuckT = 0; event(s, 'respawn', { x: p.x, z: p.z }); } }
  for (const e of s.enemies) if (e.alive) updateEnemy(s, e);
  for (const b of s.bullets) {
    if (b.dead) continue;
    const len = b.speed * dt, n = Math.ceil(len / config.bulletStep), d = len / n;
    for (let k = 0; k < n && !b.dead; k++) { b.x += DX[b.dir] * d; b.z += DZ[b.dir] * d; if (bulletHit(s, b)) break; }
  }
  s.bullets = s.bullets.filter(b => !b.dead);
  for (const it of s.items) { it.ttl--; if (p.alive && Math.abs(p.x - it.x) < 0.6 && Math.abs(p.z - it.z) < 0.6) { pickup(s, it); it.ttl = -1; } }
  s.items = s.items.filter(it => it.ttl > 0);
  spawnEnemies(s);
  s.players[s.selfId].x = p.x; s.players[s.selfId].z = p.z;
}

// ---------- validation / apply ----------
export function validateAction(state, playerId, action, ctx) {
  if (!action || typeof action !== 'object') return false;
  if (playerId === null) return action.type === 'tick' || action.type === 'membership';
  if (!state.players[playerId]) return false;
  if (action.type === 'restart' || action.type === 'restartAll' || action.type === 'wait') return true;
  if (state.result) return false;
  if (action.type === 'next') return state.stageClear && state.level + 1 < LEVELS.length;
  if (action.type === 'input') return (action.dir === null || action.dir === undefined || (Number.isInteger(action.dir) && action.dir >= 0 && action.dir < 4)) && typeof (action.fire ?? false) === 'boolean';
  return false;
}
export function applyAction(state, playerId, action, ctx) {
  if (playerId === null) {
    if (action.type === 'membership') { const p = state.players[action.player]; if (p) p.connected = action.connected; return state; }
    state.tick = ctx.tick;
    if (action.type !== 'tick' || state.result || state.stageClear) return state;
    simulate(state, 1 / meta.tickRate); return state;
  }
  if (!validateAction(state, playerId, action, ctx)) return state;
  if (action.type === 'restart') { const keep = { score: state.score, best: state.best }; const s = loadLevel(state, state.level, ctx); s.score = keep.score; s.best = keep.best; s.lives = config.lives; return s; }
  if (action.type === 'restartAll') { const best = Math.max(state.best, state.score); const s = setup(ctx, [playerId]); s.tick = ctx.tick; s.best = best; return s; }
  if (action.type === 'next') { if (state.level + 1 >= LEVELS.length) return state; const keep = { score: state.score, lives: state.lives, best: state.best, power: state.player.power }; const s = loadLevel(state, state.level + 1, ctx); Object.assign(s, keep); s.player.power = keep.power; return s; }
  if (action.type === 'input') { state.input = { dir: action.dir ?? null, fire: !!action.fire }; return state; }
  return state;
}
export function isGameOver(state) { return { over: !!state.result, winners: state.result === 'win' ? [state.selfId] : [] }; }
export function viewFor(state) { return { ...state, rules: config, levels: LEVELS.map(l => ({ name: l.name, theme: l.theme })), tickRate: meta.tickRate }; }

// ---------- competent-player policy (reference route) ----------
// Lanes: tanks settle on the half-cell grid, so pathing runs on the 26x26 lane grid. A tank on lane (qx,qz) covers
// quarters qx-1..qx x qz-1..qz; entering a lane costs 1 (+2 per brick quarter we must shoot, +40 near the base walls).
const laneIdx = w => Math.round((w + HALF) / 0.5), lanePos = q => q * 0.5 - HALF;
const wallQ = (qx, qz) => BASE_WALLS.some(([bx, bz]) => (qx >> 1) === bx && (qz >> 1) === bz);
function lanePath(s, p, goal) {   // goal: { x, z, near } — near: stop within this radius of the point (moving targets), else the exact lane
  const gx = laneIdx(goal.x), gz = laneIdx(goal.z), R = goal.near ?? 0;
  const arrived = (x, z) => Math.abs(lanePos(x) - goal.x) <= R + 0.25 && Math.abs(lanePos(z) - goal.z) <= R + 0.25;
  const cost = (qx, qz) => {
    if (qx < 1 || qx > Q - 1 || qz < 1 || qz > Q - 1) return Infinity;
    let c = 1;
    for (const x of [qx - 1, qx]) for (const z of [qz - 1, qz]) { const t = s.ter[qk(x, z)]; if (t === T.STEEL || t === T.WATER || t === T.BASE) return Infinity; if (t === T.BRICK) c += wallQ(x, z) ? 40 : 2; }
    if (!arrived(qx, qz)) for (const e of s.enemies) if (e.alive && e.spawnT <= 15 && Math.abs(e.x - lanePos(qx)) < 0.9 && Math.abs(e.z - lanePos(qz)) < 0.9) return Infinity;
    const f = s.floor[ck(qx >> 1, qz >> 1)]; return c + (f === F.THIN ? 6 : f === F.ICE ? 0.4 : 0);
  };
  const sx = laneIdx(p.x), sz = laneIdx(p.z), D = new Float32Array(Q * Q).fill(Infinity), prev = new Int16Array(Q * Q).fill(-1);
  D[sz * Q + sx] = 0; const open = [[0, sx, sz]]; let end = -1;
  if (arrived(sx, sz)) return [];
  while (open.length) {
    open.sort((a, b) => a[0] - b[0]); const [d, x, z] = open.shift(); if (d > D[z * Q + x]) continue;
    if (arrived(x, z)) { end = z * Q + x; break; }
    for (let dir = 0; dir < 4; dir++) {
      const nx = x + DX[dir], nz = z + DZ[dir], c = cost(nx, nz); if (!isFinite(c)) continue;
      const nd = d + c; if (nd < D[nz * Q + nx]) { D[nz * Q + nx] = nd; prev[nz * Q + nx] = z * Q + x; open.push([nd, nx, nz]); }
    }
  }
  if (end < 0) return null;
  const path = []; let k = end; const start = sz * Q + sx; let guard = 0;
  while (k !== start && guard++ < Q * Q) { const pk = prev[k]; if (pk < 0) return null; const dx = k % Q - pk % Q, dz = (k / Q | 0) - (pk / Q | 0); path.push({ dir: dx === 1 ? 1 : dx === -1 ? 3 : dz === 1 ? 2 : 0, qx: k % Q, qz: k / Q | 0 }); k = pk; }
  return path.reverse();
}
function canGo(s, p, d, len) {   // displacement along d within len using real movement rules
  const q = { x: p.x, z: p.z, dir: d, align: null, isPlayer: true }, n = Math.ceil(len / 0.14);
  for (let i = 0; i < n; i++) tryMove(s, q, 0.14);
  return (d % 2 === 0 ? Math.abs(q.z - p.z) : Math.abs(q.x - p.x)) >= len * 0.7;
}
function clearShot(s, a, b) {   // a and b share a lane: the dir to face (bricks in between are fine, we shoot through), or -1
  if (Math.abs(a.x - b.x) < 0.2) return lineBlockedBullet(s, a.x, a.z, b.x, b.z) ? -1 : b.z < a.z ? 0 : 2;
  if (Math.abs(a.z - b.z) < 0.2) return lineBlockedBullet(s, a.x, a.z, b.x, b.z) ? -1 : b.x < a.x ? 3 : 1;
  return -1;
}
const bulletsFree = (s, p) => s.bullets.filter(b => b.owner === 'P').length < (p.power >= 2 ? 2 : 1);
function shootSafe(s, p, dir) {   // false when a shell fired now would reach the base or its walls first
  const mx = p.x + DX[dir] * 0.6, mz = p.z + DZ[dir] * 0.6;
  for (let k = 0; k < 60; k++) { const x = mx + DX[dir] * k * 0.25, z = mz + DZ[dir] * k * 0.25; if (!inArena(x, z)) return true; const t = terAt(s, x, z); if (t === T.STEEL) return true; if (t === T.BASE) return false; if (t === T.BRICK && wallQ(qIdx(x), qIdx(z))) return false; }
  return true;
}
function threat(s, p) {   // the closest enemy shell still ahead of us that would clip our hull if we stay put
  let best = null;
  for (const b of s.bullets) {
    if (b.fromPlayer) continue;
    const alongZ = b.dir % 2 === 0, off = alongZ ? b.x - p.x : b.z - p.z; if (Math.abs(off) > 0.62) continue;
    const dd = alongZ ? (b.dir === 2 ? p.z - b.z : b.z - p.z) : (b.dir === 1 ? p.x - b.x : b.x - p.x); if (dd <= 0 || dd > 5) continue;
    if (!best || dd < best.dd) best = { b, dd, alongZ, lane: Math.abs(off) < 0.3 };
  }
  return best;
}
const aheadOf = (b, p) => b.dir % 2 === 0 ? (b.dir === 2 ? p.z - b.z : b.z - p.z) > 0 : (b.dir === 1 ? p.x - b.x : b.x - p.x) > 0;
const mem = { tick: -1, last: null, dodge: null, commit: null };
function decide(s, p) {
  const foes = alive(s).filter(e => e.spawnT <= 15);
  const th = threat(s, p);
  if (th) {
    const face = (th.b.dir + 2) % 4, perp = th.alongZ ? [1, 3] : [0, 2];
    if (th.lane && bulletsFree(s, p) && th.dd > 1.3 && shootSafe(s, p, face)) return { dir: face, fire: true, why: 'shoot' };
    let d = mem.dodge && mem.dodge.id === th.b.id ? mem.dodge.dir : -1;
    if (d < 0 || !canGo(s, p, d, 0.6)) { const opts = perp.filter(x => canGo(s, p, x, 1.0)); d = opts.length ? opts[Math.floor(hash(s.stageTick, 7, opts.length) * opts.length)] : -1; }
    if (d >= 0) { mem.dodge = { id: th.b.id, dir: d }; return { dir: d, fire: shootSafe(s, p, d), why: 'dodge' }; }
    if (th.lane) return { dir: face, fire: true, why: 'shoot' };
    return { dir: p.dir, fire: bulletsFree(s, p) && shootSafe(s, p, p.dir), why: 'hold' };
  }
  if (mem.dodge) { const db = s.bullets.find(b => b.id === mem.dodge.id); if (!db || !aheadOf(db, p)) mem.dodge = null; }
  // aligned shots at any foe in our lane, nearest first
  let shot = -1, sd = 1e9;
  for (const e of foes) { const d = clearShot(s, p, e); if (d >= 0) { const dd = dist(e, p); if (dd < sd) { sd = dd; shot = d; } } }
  const moving = mem.commit && mem.commit.until > s.tick && mem.commit.dir >= 0 && mem.commit.dir !== shot;
  if (shot >= 0 && shootSafe(s, p, shot) && (sd < 3 || !moving || (mem.commit && mem.commit.dir === shot))) { mem.commit = { dir: shot, until: s.tick + 3 }; return { dir: shot, fire: true, why: 'shot' }; }
  // aligned but our shell would carry into the base: step one cell sideways so the shot comes from the flank
  if (shot >= 0 && !moving && sd < 5) { const opts = (shot % 2 === 0 ? [1, 3] : [0, 2]).filter(x => canGo(s, p, x, 1.0)); if (opts.length) { const d = opts[Math.floor(hash(s.stageTick, 9, opts.length) * opts.length)]; mem.commit = { dir: d, until: s.tick + 8, gx: -1, gz: -1 }; return { dir: d, fire: shootSafe(s, p, d), why: 'flank' }; } }
  // target: first whatever is breathing down the base's neck, then whatever is near us, then whatever is closest to the base / heading down
  let target = null, best = -1e9;
  for (const e of foes) { const db = Math.hypot(e.x, e.z - 6), dp = dist(e, p); const v = (Math.abs(e.x) < 3.5 && e.z > 2.5 ? 60 : 0) + (Math.abs(e.x) < 0.5 && e.dir === 2 ? 45 : 0) + (e.dir === 2 && e.z > 0 ? 8 : 0) - db * 0.5 - dp * 1.2 + (dp < 2.5 ? 30 : 0); if (v > best) { best = v; target = e; } }
  const item = s.items.find(it => it.ttl > 60 && Math.hypot(it.x - p.x, it.z - p.z) < 7 && !foes.some(e => dist(e, p) < 2.5));
  const goal = item ? { x: item.x, z: item.z, near: 0 } : target ? { x: target.x, z: target.z, near: 1.0 } : { x: 0, z: 4.5, near: 1.0 };
  const gx = laneIdx(goal.x), gz = laneIdx(goal.z), c = mem.commit;
  let dir;
  if (c && c.until > s.tick && c.gx === gx && c.gz === gz && canGo(s, p, c.dir, 0.3)) dir = c.dir;
  else { const path = lanePath(s, p, goal); dir = path && path.length ? path[0].dir : -1; if (dir >= 0) mem.commit = { dir, until: s.tick + 5, gx, gz }; }
  if (dir < 0) { if (foes.length) { const dx = foes[0].x - p.x, dz = foes[0].z - p.z; dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : (dz > 0 ? 2 : 0); } else return { dir: null, fire: false, why: 'idle' }; }
  if (mem.dodge && dir === (mem.dodge.dir + 2) % 4) return { dir: null, fire: bulletsFree(s, p) && shootSafe(s, p, p.dir), why: 'wait-shell' };   // let the shell we dodged pass
  return { dir, fire: shootSafe(s, p, dir), why: 'move' };
}
export function pilot(s) {
  if (s.result) return { type: 'wait' };
  if (s.stageClear) return { type: 'next' };
  const p = s.player; if (!p.alive) { mem.dodge = null; mem.commit = null; mem.tick = -1; return { type: 'input', dir: null, fire: false }; }
  if (mem.tick === s.tick && mem.last) return mem.last;
  const a = decide(s, p); mem.tick = s.tick; mem.last = { type: 'input', dir: a.dir, fire: !!a.fire, why: a.why }; return mem.last;
}
// Platform order (openmotion_game_simulate): each tick runs the simulation first, then applies the scripted action for that tick — the action lands on the next tick.
export function routeFrom(policy, maxTicks = 10000) {
  const ctx = { tick: 0, now: 0 }; let s = setup(ctx, ['player-1']); const route = []; mem.tick = -1; mem.last = null; mem.dodge = null; mem.commit = null;
  for (let tick = 1; tick <= maxTicks && !s.result; tick++) {
    ctx.tick = tick; ctx.now = tick * 1000 / meta.tickRate; s = applyAction(s, null, { type: 'tick' }, ctx);
    if (s.result) break;
    const a = policy(s), rec = a.type === 'input' ? { type: 'input', dir: a.dir, fire: a.fire } : a, key = JSON.stringify(rec), last = route.at(-1);
    if (last && last.key === key && last.toTick === tick - 1) last.toTick = tick; else route.push({ fromTick: tick, toTick: tick, action: rec, key });
    s = applyAction(s, s.selfId, rec, ctx);
  }
  return { route, state: s };
}
// Static reference route: the pilot's full 4-level winning run, precomputed (the platform simulate tool gives referenceRoute() a 50 ms CPU budget, so the pilot cannot run live there).
// Rows: [fromTick, toTick, dir (-1 = none) | action name, fire]. Regenerate with routeFrom(pilot) after any rule change; runSelfTests still runs the live pilot.
const REFERENCE = [[1,15,0,1],[16,25,1,1],[26,60,-1,0],[61,70,3,1],[71,100,0,1],[101,127,3,1],[128,155,1,1],[156,166,0,1],[167,176,1,1],[177,177,3,1],[178,178,1,1],[179,179,3,1],[180,180,1,1],[181,181,3,1],[182,182,1,1],[183,183,3,1],[184,184,1,1],[185,185,3,1],[186,186,1,1],[187,187,3,1],[188,188,1,1],[189,189,3,1],[190,190,1,1],[191,191,3,1],[192,192,1,1],[193,193,3,1],[194,194,1,1],[195,195,2,0],[196,196,3,1],[197,198,2,0],[199,199,0,1],[200,200,2,0],[201,201,0,1],[202,202,2,0],[203,203,0,1],[204,204,2,0],[205,205,0,1],[206,206,2,0],[207,207,0,1],[208,208,2,0],[209,209,0,1],[210,210,2,0],[211,211,0,1],[212,212,2,0],[213,213,0,1],[214,214,2,0],[215,215,0,1],[216,216,2,0],[217,217,0,1],[218,218,2,0],[219,219,0,1],[220,220,2,0],[221,221,0,1],[222,222,2,0],[223,223,0,1],[224,224,2,0],[225,225,0,1],[226,226,2,0],[227,227,0,1],[228,228,2,0],[229,229,0,1],[230,230,2,0],[231,231,0,1],[232,232,2,0],[233,233,0,1],[234,234,2,0],[235,235,0,1],[236,236,2,0],[237,237,0,1],[238,238,2,0],[239,239,0,1],[240,240,2,0],[241,241,0,1],[242,242,2,0],[243,243,0,1],[244,244,2,0],[245,245,0,1],[246,246,2,0],[247,247,0,1],[248,248,2,0],[249,249,0,1],[250,250,2,0],[251,251,0,1],[252,252,2,0],[253,253,0,1],[254,288,2,0],[289,292,3,1],[293,326,0,1],[327,330,1,1],[331,331,0,1],[332,336,3,1],[337,339,1,1],[340,340,0,1],[341,341,1,1],[342,349,0,1],[350,359,2,1],[360,387,3,1],[388,400,2,1],[401,434,0,1],[435,451,2,1],[452,466,1,1],[467,501,2,1],[502,502,1,1],[503,504,1,0],[505,507,0,1],[508,561,1,1],[562,576,0,1],[577,577,2,1],[578,578,0,1],[579,579,2,1],[580,580,0,1],[581,586,2,1],[587,592,0,1],[593,598,1,1],[599,599,3,1],[600,602,1,1],[603,623,3,1],[624,628,0,1],[629,648,3,1],[649,654,0,1],[655,660,3,1],[661,665,0,1],[666,666,3,1],[667,673,0,1],[674,677,3,1],[678,682,0,1],[683,687,3,1],[688,703,0,1],[704,712,1,1],[713,714,2,0],[715,718,2,1],[719,723,3,1],[724,735,2,0],[736,771,0,1],[772,785,1,1],[786,787,0,1],[788,788,2,0],[789,793,3,1],[794,795,2,1],[796,796,2,0],[797,801,3,1],[802,802,2,1],[803,809,0,1],[810,851,3,1],[852,869,2,1],[870,886,0,1],[887,921,1,1],[922,963,2,1],[964,964,3,1],[965,965,2,1],[966,968,3,1],[969,969,2,1],[970,970,3,1],[971,971,2,1],[972,972,3,1],[973,973,2,1],[974,974,3,1],[975,975,2,1],[976,976,3,1],[977,979,2,1],[980,980,3,1],[981,981,2,1],[982,982,3,1],[983,985,2,1],[986,986,3,1],[987,987,2,1],[988,988,3,1],[989,994,2,1],[995,996,3,1],[997,997,2,1],[998,998,3,1],[999,999,2,1],[1000,1000,3,1],[1001,1006,2,1],[1007,1008,3,1],[1009,1009,2,1],[1010,1010,3,1],[1011,1012,2,1],[1013,1013,3,1],[1014,1014,2,1],[1015,1015,3,1],[1016,1016,2,1],[1017,1017,3,1],[1018,1023,2,1],[1024,1029,3,1],[1030,1030,2,1],[1031,1033,3,1],[1034,1034,2,1],[1035,1035,3,1],[1036,1036,2,1],[1037,1039,3,1],[1040,1040,2,1],[1041,1041,3,1],[1042,1042,2,1],[1043,1048,3,1],[1049,1050,2,1],[1051,1051,3,1],[1052,1052,2,1],[1053,1053,3,1],[1054,1054,2,1],[1055,1055,3,1],[1056,1056,2,1],[1057,1057,3,1],[1058,1058,2,1],[1059,1059,3,1],[1060,1063,2,1],[1064,1070,3,1],[1071,1078,0,1],[1079,1081,2,1],[1082,1082,0,1],[1083,1094,2,1],[1095,1105,3,1],[1106,1115,1,1],[1116,1140,2,1],[1141,1197,0,1],[1198,1200,1,1],[1201,1224,0,1],[1225,1227,3,1],[1228,1267,1,1],[1268,1273,2,1],[1274,1301,1,1],[1302,1338,2,1],[1339,1378,0,1],[1379,1391,3,1],[1392,1398,3,0],[1399,1399,3,1],[1400,1403,3,0],[1404,1421,3,1],[1422,1426,0,1],[1427,1430,3,1],[1431,1431,"next"],[1432,1441,0,1],[1442,1444,1,0],[1445,1449,1,1],[1450,1457,0,1],[1458,1465,1,1],[1466,1473,0,1],[1474,1481,1,1],[1482,1489,0,1],[1490,1491,1,1],[1492,1540,0,1],[1541,1541,3,1],[1542,1542,0,1],[1543,1546,3,1],[1547,1547,0,1],[1548,1549,3,1],[1550,1552,0,1],[1553,1553,3,1],[1554,1554,0,1],[1555,1558,3,1],[1559,1559,0,1],[1560,1561,3,1],[1562,1565,0,1],[1566,1568,3,1],[1569,1571,0,1],[1572,1574,3,1],[1575,1575,0,1],[1576,1576,3,1],[1577,1580,0,1],[1581,1581,3,1],[1582,1586,0,1],[1587,1615,1,1],[1616,1625,-1,0],[1626,1761,1,1],[1762,1779,3,1],[1780,1808,1,1],[1809,1826,-1,0],[1827,1937,1,1],[1938,1948,3,1],[1949,1949,0,1],[1950,1951,3,1],[1952,1952,0,1],[1953,1953,3,1],[1954,1954,0,1],[1955,1955,3,1],[1956,1956,0,1],[1957,1961,3,1],[1962,1963,1,1],[1964,1964,0,1],[1965,1965,1,1],[1966,1966,0,1],[1967,1967,1,1],[1968,1968,0,1],[1969,1969,1,1],[1970,1970,0,1],[1971,1971,1,1],[1972,1972,0,1],[1973,1973,1,1],[1974,1974,0,1],[1975,1975,1,1],[1976,1976,0,1],[1977,2009,1,1],[2010,2027,-1,0],[2028,2146,1,1],[2147,2164,3,1],[2165,2166,1,1],[2167,2167,0,1],[2168,2168,1,1],[2169,2169,0,1],[2170,2170,1,1],[2171,2171,0,1],[2172,2172,1,1],[2173,2173,0,1],[2174,2174,1,1],[2175,2175,0,1],[2176,2176,1,1],[2177,2177,0,1],[2178,2210,1,1],[2211,2228,-1,0],[2229,2342,1,1],[2343,2347,0,1],[2348,2561,1,1],[2562,2565,3,1],[2566,2698,1,1],[2699,2700,0,1],[2701,2703,1,1],[2704,2707,2,1],[2708,2709,0,1],[2710,2728,2,1],[2729,2748,1,1],[2749,2765,3,1],[2766,2784,1,1],[2785,2802,2,1],[2803,2881,1,1],[2882,2882,"next"],[2883,2897,0,1],[2898,2903,1,1],[2904,2942,-1,0],[2943,3005,0,1],[3006,3009,3,1],[3010,3014,1,1],[3015,3015,3,1],[3016,3020,0,1],[3021,3029,1,1],[3030,3034,3,1],[3035,3039,1,1],[3040,3044,3,1],[3045,3049,1,1],[3050,3054,3,1],[3055,3059,1,1],[3060,3064,3,1],[3065,3069,1,1],[3070,3074,3,1],[3075,3076,1,1],[3077,3082,0,1],[3083,3108,1,1],[3109,3114,2,1],[3115,3139,3,1],[3140,3143,2,0],[3144,3153,0,1],[3154,3165,3,1],[3166,3180,1,1],[3181,3181,2,0],[3182,3186,2,1],[3187,3191,3,1],[3192,3233,2,0],[3234,3234,0,1],[3235,3263,2,0],[3264,3293,3,1],[3294,3304,0,1],[3305,3316,2,1],[3317,3331,1,0],[3332,3396,0,1],[3397,3399,1,1],[3400,3406,0,1],[3407,3426,1,1],[3427,3428,0,1],[3429,3432,1,1],[3433,3474,3,1],[3475,3479,1,1],[3480,3481,3,1],[3482,3482,1,1],[3483,3485,3,1],[3486,3488,1,1],[3489,3491,3,1],[3492,3492,2,1],[3493,3493,3,1],[3494,3494,2,1],[3495,3495,3,1],[3496,3496,2,1],[3497,3497,3,1],[3498,3500,2,1],[3501,3547,1,1],[3548,3550,0,1],[3551,3557,1,1],[3558,3558,0,1],[3559,3567,1,1],[3568,3597,3,1],[3598,3601,0,1],[3602,3608,1,1],[3609,3612,2,0],[3613,3613,0,1],[3614,3614,1,1],[3615,3615,0,1],[3616,3616,1,1],[3617,3617,0,1],[3618,3618,1,1],[3619,3619,0,1],[3620,3620,1,1],[3621,3621,0,1],[3622,3622,1,1],[3623,3623,0,1],[3624,3624,1,1],[3625,3625,0,1],[3626,3626,1,1],[3627,3627,0,1],[3628,3632,1,1],[3633,3634,2,0],[3635,3642,2,1],[3643,3647,0,1],[3648,3652,2,1],[3653,3657,0,1],[3658,3662,2,1],[3663,3667,0,1],[3668,3672,2,1],[3673,3677,0,1],[3678,3682,2,1],[3683,3687,0,1],[3688,3692,2,1],[3693,3697,0,1],[3698,3702,2,1],[3703,3707,0,1],[3708,3712,2,1],[3713,3717,0,1],[3718,3719,1,1],[3720,3724,2,0],[3725,3737,1,1],[3738,3762,3,1],[3763,3767,0,1],[3768,3773,3,1],[3774,3778,0,1],[3779,3818,1,1],[3819,3823,0,1],[3824,3830,1,1],[3831,3835,2,1],[3836,3845,3,1],[3846,3865,2,1],[3866,3875,3,1],[3876,3880,2,1],[3881,3906,0,1],[3907,3927,3,1],[3928,3935,0,1],[3936,3954,1,1],[3955,3955,0,1],[3956,3956,1,1],[3957,3957,0,1],[3958,3958,1,1],[3959,3959,0,1],[3960,3960,1,1],[3961,3961,0,1],[3962,3962,1,1],[3963,3963,0,1],[3964,3964,1,1],[3965,3976,0,1],[3977,3977,1,1],[3978,3978,0,1],[3979,3993,1,1],[3994,4014,2,1],[4015,4038,0,1],[4039,4073,1,1],[4074,4082,2,1],[4083,4144,3,1],[4145,4145,2,1],[4146,4146,3,1],[4147,4148,2,1],[4149,4153,0,1],[4154,4170,1,1],[4171,4171,3,1],[4172,4172,1,1],[4173,4173,2,1],[4174,4174,3,1],[4175,4179,2,1],[4180,4180,3,1],[4181,4181,2,1],[4182,4182,3,1],[4183,4183,2,1],[4184,4184,3,1],[4185,4185,2,1],[4186,4186,3,1],[4187,4189,2,1],[4190,4190,3,1],[4191,4191,2,1],[4192,4192,3,1],[4193,4194,2,1],[4195,4195,3,1],[4196,4196,2,1],[4197,4197,3,1],[4198,4198,2,1],[4199,4199,3,1],[4200,4200,2,1],[4201,4201,3,1],[4202,4204,2,1],[4205,4205,3,1],[4206,4206,2,1],[4207,4207,3,1],[4208,4209,2,1],[4210,4215,3,1],[4216,4220,2,1],[4221,4235,1,1],[4236,4237,2,1],[4238,4239,2,0],[4240,4241,2,1],[4242,4243,1,1],[4244,4244,2,1],[4245,4245,1,1],[4246,4247,2,1],[4248,4248,1,1],[4249,4249,2,1],[4250,4250,1,1],[4251,4251,2,1],[4252,4252,1,1],[4253,4253,2,1],[4254,4254,1,1],[4255,4257,2,1],[4258,4258,1,1],[4259,4259,2,1],[4260,4260,1,1],[4261,4262,2,1],[4263,4263,1,1],[4264,4264,2,1],[4265,4265,1,1],[4266,4266,2,1],[4267,4267,1,1],[4268,4268,2,1],[4269,4269,1,1],[4270,4271,2,1],[4272,4278,1,1],[4279,4280,2,1],[4281,4282,2,0],[4283,4300,2,1],[4301,4303,0,1],[4304,4308,1,1],[4309,4309,0,1],[4310,4310,1,1],[4311,4311,0,1],[4312,4312,1,1],[4313,4313,0,1],[4314,4314,1,1],[4315,4315,0,1],[4316,4316,1,1],[4317,4317,0,1],[4318,4318,1,1],[4319,4319,0,1],[4320,4320,1,1],[4321,4321,0,1],[4322,4322,1,1],[4323,4323,0,1],[4324,4324,1,1],[4325,4325,0,1],[4326,4326,1,1],[4327,4327,0,1],[4328,4328,1,1],[4329,4329,0,1],[4330,4330,1,1],[4331,4331,0,1],[4332,4332,1,1],[4333,4333,0,1],[4334,4334,1,1],[4335,4335,0,1],[4336,4336,1,1],[4337,4337,0,1],[4338,4338,1,1],[4339,4339,0,1],[4340,4340,1,1],[4341,4341,0,1],[4342,4342,1,1],[4343,4343,0,1],[4344,4344,1,1],[4345,4345,0,1],[4346,4346,1,1],[4347,4347,0,1],[4348,4348,1,1],[4349,4356,0,1],[4357,4388,1,1],[4389,4389,"next"],[4390,4404,0,1],[4405,4422,1,1],[4423,4449,-1,0],[4450,4459,3,1],[4460,4510,0,1],[4511,4516,2,1],[4517,4537,0,1],[4538,4539,1,1],[4540,4543,0,1],[4544,4583,2,1],[4584,4627,0,1],[4628,4652,1,1],[4653,4666,3,1],[4667,4682,1,1],[4683,4706,2,1],[4707,4712,1,1],[4713,4717,2,1],[4718,4724,0,1],[4725,4730,2,1],[4731,4731,0,1],[4732,4740,2,1],[4741,4760,1,1],[4761,4770,2,1],[4771,4775,0,1],[4776,4780,2,1],[4781,4800,0,1],[4801,4810,2,1],[4811,4826,3,1],[4827,4830,2,1],[4831,4834,0,1],[4835,4865,3,1],[4866,4868,1,1],[4869,4903,0,1],[4904,4912,3,1],[4913,4918,2,0],[4919,4922,0,1],[4923,4950,1,1],[4951,4955,3,1],[4956,4960,1,1],[4961,4965,3,1],[4966,4970,1,1],[4971,4975,3,1],[4976,4980,1,1],[4981,5026,3,1],[5027,5039,2,1],[5040,5046,3,1],[5047,5048,2,1],[5049,5049,3,1],[5050,5050,2,1],[5051,5051,3,1],[5052,5052,2,1],[5053,5070,0,1],[5071,5104,1,1],[5105,5105,2,0],[5106,5106,1,1],[5107,5107,2,0],[5108,5108,1,1],[5109,5109,2,0],[5110,5110,3,1],[5111,5111,2,0],[5112,5112,3,1],[5113,5113,2,0],[5114,5125,3,1],[5126,5136,1,1],[5137,5171,3,1],[5172,5223,1,1],[5224,5242,2,1],[5243,5250,1,1],[5251,5294,2,1],[5295,5301,3,1],[5302,5316,2,1],[5317,5351,3,1],[5352,5363,0,1],[5364,5368,2,1],[5369,5375,3,1],[5376,5430,1,1],[5431,5436,2,1],[5437,5441,0,1],[5442,5454,1,1],[5455,5482,0,1],[5483,5526,3,1],[5527,5539,0,1],[5540,5554,2,0],[5555,5559,1,1],[5560,5562,2,0],[5563,5567,3,1],[5568,5588,2,0],[5589,5617,0,1],[5618,5632,1,1],[5633,5647,0,1],[5648,5669,1,1],[5670,5690,0,1],[5691,5713,3,1],[5714,5722,2,1],[5723,5730,0,1],[5731,5744,3,1],[5745,5811,2,0],[5812,5816,0,1],[5817,5818,2,0],[5819,5831,3,1]];
export function referenceRoute() {
  return REFERENCE.map(([fromTick, toTick, a, b]) => ({ fromTick, toTick, action: typeof a === 'string' ? { type: a } : { type: 'input', dir: a < 0 ? null : a, fire: !!b } }));
}
// ---------- simulate contract ----------
export function summarize(state) {
  return { phase: state.result ?? (state.stageClear ? 'stageClear' : state.phase), reason: state.reason, level: state.level + 1, score: state.score, lives: state.lives, killed: state.killed, of: state.roster.length, onField: alive(state).length, queue: state.queue.length, power: state.player.power, tick: state.tick };
}
