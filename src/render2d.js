// 2D renderer: Canvas 2D, fixed camera — the whole 13×13 arena is always on screen, nothing to drag or zoom.
// Layers: pre-rendered board (floor + walls, rebuilt when terrain changes), decals (treads / scorch, fading), sprites, particles, night light mask.
import { LEVELS, config } from '../logic.js';
import { PALETTE } from './theme.js';
import { buildSprites, ITEM_COLOR, ITEM_LABEL, makeCanvas, rr, STYLE } from './sprites2d.js';
export { ITEM_COLOR, ITEM_LABEL };

const N = 13, DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0];
const css = c => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c;
const rnd = (a, b) => a + Math.random() * (b - a);

// Arena box + control sizes for a viewport. Touch — landscape: arena centred, the joystick ring rests in the left gutter and the fire key in
// the right; portrait: a pad row is reserved below the arena (--pad-top / --pad-h in style.css). Desktop — the key HUD (WASD cluster + Space
// bar) sits in the side gutters when they are at least KEY_GUTTER wide, otherwise in a KEY_BAND band under the arena.
// The cell is snapped to whole device pixels so cached layers blit 1:1 without blur. stick = joystick ring diameter, sx/sy = where it rests,
// space = Space bar width, keys = 'side' | 'bottom' | 'none' (where the desktop key HUD goes), band = px kept free under the arena.
export const KEY_GUTTER = 164, KEY_BAND = 128;
export function computeLayout(w, h, touch, dpr = 1) {
  const landscape = w > h, top = landscape ? 58 : 66, bottomPad = landscape ? 10 : 8;
  const measure = band => {
    const box = { x: 8, y: top, w: w - 16, h: h - top - band - bottomPad };
    const raw = Math.max(8, Math.min(box.w / N, box.h / N)), cell = Math.max(8, Math.floor(raw * dpr) / dpr);
    return { box, cell, size: cell * N };
  };
  let band = 0, keys = 'none', space = 0, m = measure(0);
  if (touch) { if (!landscape) { band = Math.min(236, Math.max(176, h * 0.27)); m = measure(band); } }
  else if (landscape && (w - m.size) / 2 >= KEY_GUTTER) { keys = 'side'; space = Math.round(Math.min(220, (w - m.size) / 2 - 28)); }
  else { keys = 'bottom'; band = KEY_BAND; space = Math.min(200, w - 32); m = measure(band); }
  const { box, cell, size } = m;
  const ox = Math.round(box.x + (box.w - size) / 2), oy = Math.round(box.y + (box.h - size) / 2);
  const padTop = landscape ? h : Math.min(h, oy + size + 6), padH = h - padTop, gutter = landscape ? (w - size) / 2 : 0;
  const stick = Math.round(Math.max(96, Math.min(140, landscape ? gutter - 40 : w * 0.34)));
  const sx = landscape ? Math.max(stick / 2 + 8, gutter / 2) : 22 + stick / 2, sy = landscape ? h - 16 - stick / 2 : Math.min(h - 8 - stick / 2, padTop + padH / 2);
  const fire = Math.round(Math.max(72, Math.min(104, landscape ? gutter - 36 : w * 0.27)));
  return { w, h, landscape, cell, size, ox, oy, top, padTop, padH, gutter, stick, sx, sy, fire, keys, space, band };
}

export function createRender2D(canvas) {
  const g = canvas.getContext('2d', { alpha: false });
  let W = 0, H = 0, D = 1, touch = false, layout = computeLayout(1280, 720, false);
  let pal = PALETTE.dusk, theme = 'dusk', sp = buildSprites(layout.cell, 1, pal);
  let board = null, decal = null, mask = null, boardDirty = true, water = [], trees = [], lastLevel = -1, cur = null;
  let time = 0, shakeAmt = 0, fadeT = 0, dustT = 0, dark = 0;
  const travel = new Map(), lastPos = new Map(), stampAcc = new Map(), trailT = new Map(), P = [], lights = [];
  const X = x => layout.ox + (x + 6.5) * layout.cell, Y = z => layout.oy + (z + 6.5) * layout.cell;

  // ---------- layers ----------
  // board at full device resolution (blitted 1:1); decals at half resolution (treads / scorch are soft, and a modified large canvas is re-uploaded every frame it changes); mask at CSS resolution.
  function layers() { const px = Math.ceil(layout.size * D); board = makeCanvas(px, px); decal = makeCanvas(Math.ceil(px / 2), Math.ceil(px / 2)); mask = makeCanvas(Math.ceil(layout.size), Math.ceil(layout.size)); boardDirty = true; }
  function setLevel(state) {
    lastLevel = state.level; theme = LEVELS[state.level].theme; pal = PALETTE[theme]; sp = buildSprites(layout.cell, D, pal);
    travel.clear(); lastPos.clear(); stampAcc.clear(); trailT.clear(); trees = []; state.tree.forEach((v, f) => { if (v) trees.push([f % N, (f / N) | 0]); });
    P.length = 0; lights.length = 0; dark = theme === 'night' ? pal.night.dark : 0; layers();
  }
  function buildBoard(state) {
    const b = board.g, S = sp.S; b.setTransform(1, 0, 0, 1, 0, 0); b.clearRect(0, 0, board.c.width, board.c.height);
    for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) { const fl = state.floor[cz * N + cx]; b.drawImage(fl === 0 ? sp.ground[(cx + cz) & 1] : sp.ice[fl === 2 ? 1 : 0], cx * S, cz * S, S, S); }
    water = [];
    for (let qz = 0; qz < 26; qz++) for (let qx = 0; qx < 26; qx++) {
      const t = state.ter[qz * 26 + qx], x = qx * S / 2, y = qz * S / 2;
      if (t === 1) b.drawImage(sp.brick[(qx + qz) & 1], x, y, S / 2, S / 2);
      else if (t === 2) b.drawImage(sp.steel, x, y, S / 2, S / 2);
      else if (t === 3 && !(qx & 1) && !(qz & 1)) water.push([qx >> 1, qz >> 1]);
    }
    boardDirty = false;
  }
  function stampTread(x, z, dir) {
    const d = decal.g, S = sp.S / 2, px = (x + 6.5) * S, py = (z + 6.5) * S, o = S * 0.33; d.fillStyle = pal.tread;
    if (dir % 2 === 0) { d.fillRect(px - o - S * 0.09, py - S * 0.05, S * 0.18, S * 0.1); d.fillRect(px + o - S * 0.09, py - S * 0.05, S * 0.18, S * 0.1); }
    else { d.fillRect(px - S * 0.05, py - o - S * 0.09, S * 0.1, S * 0.18); d.fillRect(px - S * 0.05, py + o - S * 0.09, S * 0.1, S * 0.18); }
  }
  function stampScorch(x, z, r) {
    const d = decal.g, S = sp.S / 2, px = (x + 6.5) * S, py = (z + 6.5) * S, R = r * S;
    const gr = d.createRadialGradient(px, py, 0, px, py, R); gr.addColorStop(0, 'rgba(0,0,0,.5)'); gr.addColorStop(0.6, 'rgba(0,0,0,.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    d.fillStyle = gr; d.fillRect(px - R, py - R, R * 2, R * 2);
  }
  function fadeDecals() { const d = decal.g; d.globalCompositeOperation = 'destination-out'; d.fillStyle = 'rgba(0,0,0,.16)'; d.fillRect(0, 0, decal.c.width, decal.c.height); d.globalCompositeOperation = 'source-over'; }

  // ---------- particles (world units; drawn through X/Y) ----------
  function add(p) { if (P.length < 360) P.push(p); }
  function burst(x, z, n, speed, life, size, color, kind = 'spark', spread = Math.PI * 2, ang = 0) {
    for (let i = 0; i < n; i++) { const a = ang + (Math.random() - 0.5) * spread, v = speed * rnd(0.4, 1); add({ kind, x, z, vx: Math.sin(a) * v, vz: -Math.cos(a) * v, life: life * rnd(0.6, 1), max: life, size: size * rnd(0.7, 1.3), color, rot: Math.random() * 6.28, vr: rnd(-8, 8) }); }
  }
  const flash = (x, z, size, color, life = 0.1) => add({ kind: 'flash', x, z, vx: 0, vz: 0, life, max: life, size, color, rot: 0, vr: 0 });
  function shake(k) { shakeAmt = Math.min(1, Math.max(shakeAmt, k)); }
  const fx = {
    clear() { P.length = 0; lights.length = 0; },
    stats() { let bad = 0; for (const p of P) if (!Number.isFinite(p.x + p.z + p.vx + p.vz + p.size + p.life + p.rot)) bad++; return { n: P.length, bad }; },   // self-tests: how many particles carry a non-finite field
    // Muzzle: double flash (white core, amber halo), forward spark cone, powder smoke rolling out of the barrel, a shock ring, a light and a shake.
    muzzle(x, z, dir, up) {
      lights.push({ x, z, r: up ? 2.0 : 1.6, a: 1, life: 0.1 }); flash(x, z, up ? 0.8 : 0.65, '#fff2b0', 0.11); flash(x, z, up ? 1.5 : 1.1, '#ffb040', 0.16);
      burst(x, z, up ? 10 : 7, 10, 0.14, 0.055, '#ffd166', 'spark', 0.5, dir * Math.PI / 2);
      for (let i = 0; i < 3; i++) add({ kind: 'smoke', x, z, vx: DX[dir] * rnd(1.4, 2.6) + rnd(-0.5, 0.5), vz: DZ[dir] * rnd(1.4, 2.6) + rnd(-0.5, 0.5), life: rnd(0.3, 0.5), max: 0.5, size: rnd(0.12, 0.2), color: 'rgba(150,150,160,.4)', rot: 0, vr: 0 });
      fx.ring(x, z, '#ffd9a0', up ? 0.5 : 0.4, 0.2); shake(up ? 0.18 : 0.14);
    },
    sparks(x, z, dir, n, cool) { burst(x, z, n, 7, 0.22, 0.045, cool ? '#bfefff' : '#ffe9a0', 'spark', Math.PI * 1.2, dir * Math.PI / 2 + Math.PI); flash(x, z, 0.32, cool ? '#dff4ff' : '#ffe9a0', 0.08); fx.ring(x, z, cool ? '#bfefff' : '#ffd9a0', 0.36, 0.2); lights.push({ x, z, r: 1.1, a: 0.8, life: 0.1 }); shake(0.1); },
    brickHit(x, z, dir) { burst(x, z, 12, 5, 0.45, 0.09, pal.brick.face[1], 'debris', Math.PI * 1.3, dir * Math.PI / 2 + Math.PI); burst(x, z, 6, 2.5, 0.5, 0.22, pal.dust, 'smoke', Math.PI * 1.3, dir * Math.PI / 2 + Math.PI); flash(x, z, 0.5, '#ffd9a0', 0.1); fx.ring(x, z, '#ffc080', 0.5, 0.24); lights.push({ x, z, r: 1.2, a: 0.7, life: 0.12 }); shake(0.18); },
    steelHit(x, z, dir, broken) { burst(x, z, broken ? 16 : 8, broken ? 8 : 9, 0.3, 0.045, '#dfe9f5', 'spark', Math.PI * 1.2, dir * Math.PI / 2 + Math.PI); if (broken) { burst(x, z, 10, 4.5, 0.5, 0.08, pal.steel.face[1], 'debris', Math.PI * 1.3, dir * Math.PI / 2 + Math.PI); burst(x, z, 5, 2, 0.5, 0.24, pal.dust, 'smoke'); flash(x, z, 0.7, '#e8f2ff', 0.12); fx.ring(x, z, '#dfe9f5', 0.7, 0.3); shake(0.3); } else { flash(x, z, 0.3, '#e8f2ff', 0.07); shake(0.1); } },
    // A shell that fails to kill (heavy armour) still lands: radial spark spray, white flash, shock ring, light, shake.
    armourHit(x, z) { burst(x, z, 12, 7.5, 0.24, 0.05, '#ffe9a0', 'spark'); flash(x, z, 0.55, '#fff0c0', 0.09); fx.ring(x, z, '#ffd166', 0.45, 0.22); lights.push({ x, z, r: 1.4, a: 0.9, life: 0.12 }); shake(0.16); },
    explode(x, z, big) {
      flash(x, z, big ? 2.6 : 1.9, '#ffb040', 0.34); flash(x, z, big ? 2.4 : 1.8, '#ffd27a', 0.22); flash(x, z, big ? 1.3 : 1.0, '#ffffff', 0.1); burst(x, z, big ? 34 : 24, big ? 10 : 8.5, 0.5, 0.065, '#ffb040', 'spark'); burst(x, z, big ? 14 : 9, 5, 0.6, 0.1, '#3a3a40', 'debris');
      for (let i = 0; i < (big ? 14 : 9); i++) add({ kind: 'smoke', x: x + rnd(-0.45, 0.45), z: z + rnd(-0.45, 0.45), vx: rnd(-1.4, 1.4), vz: rnd(-1.4, 1.4), life: rnd(0.6, 1.1), max: 1.1, size: rnd(0.24, 0.46), color: 'rgba(60,60,66,.6)', rot: 0, vr: 0 });
      fx.ring(x, z, '#ffb040', big ? 1.6 : 1.1, 0.4); fx.ring(x, z, '#ffe9a0', big ? 2.4 : 1.7, 0.6);
      stampScorch(x, z, big ? 0.75 : 0.5); lights.push({ x, z, r: big ? 3.2 : 2.2, a: 1, life: 0.3 }); shake(big ? 0.6 : 0.38);
    },
    ring(x, z, color, r, life) { add({ kind: 'ring', x, z, vx: 0, vz: 0, life, max: life, size: r, color, rot: 0, vr: 0 }); },
    popup(text, x, z, color, size = 18) { add({ kind: 'text', x, z, vx: 0, vz: -1.2, life: 1.0, max: 1.0, size, color, text, rot: 0, vr: 0 }); },
    sparkle(x, z, color) { for (let i = 0; i < 8; i++) add({ kind: 'dot', x: x + rnd(-0.4, 0.4), z: z + rnd(-0.4, 0.4), vx: rnd(-0.6, 0.6), vz: rnd(-1.6, -0.4), life: rnd(0.3, 0.7), max: 0.7, size: rnd(0.04, 0.08), color, rot: 0, vr: 0 }); },
    iceBreak(x, z) { fx.ring(x, z, '#bfefff', 0.9, 0.45); burst(x, z, 14, 4, 0.5, 0.08, '#e8f6ff', 'debris'); flash(x, z, 0.9, '#dff4ff', 0.12); shake(0.2); },
    smokeColumn(x, z) { add({ kind: 'smoke', x: x + rnd(-0.15, 0.15), z, vx: rnd(-0.2, 0.2), vz: rnd(-0.9, -0.5), life: rnd(0.9, 1.4), max: 1.4, size: rnd(0.25, 0.4), color: 'rgba(40,40,46,.6)', rot: 0, vr: 0 }); },
    dust(x, z, icy) { add({ kind: 'smoke', x, z, vx: rnd(-0.3, 0.3), vz: rnd(-0.3, 0.3), life: 0.35, max: 0.35, size: 0.16, color: icy ? 'rgba(255,255,255,.7)' : pal.dust, rot: 0, vr: 0 }); },
    step(dt) {
      for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.life -= dt; if (p.life <= 0) { P.splice(i, 1); continue; } p.x += p.vx * dt; p.z += p.vz * dt; p.rot += p.vr * dt; const f = p.kind === 'smoke' ? 0.88 : p.kind === 'debris' ? 0.9 : 0.94; p.vx *= f; p.vz *= f; }
      for (let i = lights.length - 1; i >= 0; i--) { lights[i].life -= dt; if (lights[i].life <= 0) lights.splice(i, 1); }
    },
    draw(g) {
      const c = layout.cell; g.save(); g.lineCap = 'round';
      try {
      // two passes so smoke/debris sit under sparks, rings and flashes; a particle with a non-finite position is skipped
      for (let pass = 0; pass < 2; pass++) for (const p of P) {
        if ((pass === 0) !== (p.kind === 'smoke' || p.kind === 'debris')) continue;
        const u = p.life / p.max, x = X(p.x), y = Y(p.z); if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(u)) continue;
        if (p.kind === 'spark') { g.globalCompositeOperation = 'lighter'; g.globalAlpha = u; g.strokeStyle = p.color; g.lineWidth = Math.max(1.5, c * p.size); g.beginPath(); g.moveTo(x, y); g.lineTo(x - p.vx * c * 0.035, y - p.vz * c * 0.035); g.stroke(); }
        else if (p.kind === 'dot') { g.globalCompositeOperation = 'lighter'; g.globalAlpha = u; g.fillStyle = p.color; g.beginPath(); g.arc(x, y, Math.max(1, c * p.size), 0, 6.283); g.fill(); }
        else if (p.kind === 'debris') { g.globalCompositeOperation = 'source-over'; g.globalAlpha = Math.min(1, u * 1.5); g.fillStyle = p.color; g.save(); g.translate(x, y); g.rotate(p.rot); const s = c * p.size; g.fillRect(-s / 2, -s / 2, s, s * 0.7); g.restore(); }
        else if (p.kind === 'smoke') { g.globalCompositeOperation = 'source-over'; g.globalAlpha = u * 0.8; g.fillStyle = p.color; g.beginPath(); g.arc(x, y, c * p.size * (1.6 - u * 0.6), 0, 6.283); g.fill(); }
        else if (p.kind === 'ring') { g.globalCompositeOperation = 'lighter'; g.globalAlpha = u; g.strokeStyle = p.color; g.lineWidth = Math.max(1.5, c * 0.08 * u); g.beginPath(); g.arc(x, y, c * p.size * (1 - u) + c * 0.1, 0, 6.283); g.stroke(); }
        else if (p.kind === 'flash') { g.globalCompositeOperation = 'lighter'; g.globalAlpha = u; const r = c * p.size * (1.3 - u * 0.3); if (!(r > 0)) continue; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, p.color); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
        else if (p.kind === 'text') { g.globalCompositeOperation = 'source-over'; g.globalAlpha = Math.min(1, u * 2); g.font = `900 ${p.size}px system-ui,"PingFang SC",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(p.text, x, y); g.fillStyle = p.color; g.fillText(p.text, x, y); }
      }
      } finally { g.restore(); }   // a throwing particle must not leave the context in 'lighter' mode
    },
  };

  // ---------- entities ----------
  function drawTank(g, t, o) {
    const c = layout.cell, k = o.kind, S = c * (k === 'heavy' ? 1.08 : k === 'fast' ? 0.92 : 1), x = X(t.x), y = Y(t.z), hull = sp.hull[k], a = o.alpha ?? 1;
    g.save(); g.translate(x, y);
    g.globalAlpha = a * 0.9; g.drawImage(sp.shadow, -S * 0.55, -S * 0.55, S * 1.1, S * 1.1);
    if (o.alert) { g.globalAlpha = a * 0.8; g.drawImage(sp.glow.red, -S * 0.8, -S * 0.8, S * 1.6, S * 1.6); }
    g.rotate(t.dir * Math.PI / 2); g.translate(0, (t.recoil || 0) * c * 0.08);
    g.globalAlpha = a;
    const st = STYLE[k], tw = S * 0.2, th = S * 0.84, per = Math.max(3, c * 0.12), off = (((o.travel || 0) * c) % per + per) % per;
    g.fillStyle = st.tread; rr(g, -S * 0.42, -th / 2, tw, th, S * 0.05); g.fill(); rr(g, S * 0.42 - tw, -th / 2, tw, th, S * 0.05); g.fill();
    g.fillStyle = 'rgba(255,255,255,.12)'; for (let yy = -th / 2 + off; yy < th / 2; yy += per) { g.fillRect(-S * 0.42, yy, tw, Math.max(1, c * 0.03)); g.fillRect(S * 0.42 - tw, yy, tw, Math.max(1, c * 0.03)); }
    g.drawImage(o.flash ? hull.flash : o.frozen ? hull.frozen : o.alert ? hull.alert : hull.base, -S / 2, -S / 2, S, S);
    if (o.frozen) { g.globalAlpha = a * 0.35; g.fillStyle = '#bfefff'; rr(g, -S * 0.42, -S * 0.42, S * 0.84, S * 0.84, S * 0.12); g.fill(); }
    g.restore();
    if (o.hp > 1) { g.globalAlpha = 1; for (let i = 0; i < o.hp; i++) { g.fillStyle = o.hp === 3 ? '#9fe86a' : o.hp === 2 ? '#ffd166' : '#ff6a4a'; g.fillRect(x - (o.hp - 1) * c * 0.08 + i * c * 0.16 - c * 0.045, y - S * 0.56, c * 0.09, c * 0.05); } }
    if (o.shield) { g.save(); g.translate(x, y); g.rotate(time * 3); g.strokeStyle = '#6fd8ff'; g.lineWidth = Math.max(1.5, c * 0.05); g.globalAlpha = o.blink ? 0.35 : 0.9; for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(0, 0, S * 0.52, i * 2.094, i * 2.094 + 1.4); g.stroke(); } g.globalAlpha = 0.12; g.fillStyle = '#6fd8ff'; g.beginPath(); g.arc(0, 0, S * 0.52, 0, 6.283); g.fill(); g.restore(); }
    if (o.marker) { g.globalAlpha = 0.9; g.drawImage(sp.glow.red, x - c * 0.18, y - c * 0.18, c * 0.36, c * 0.36); }
    g.globalAlpha = 1;
  }
  function drawSpawn(g, e) {
    const c = layout.cell, ph = 1 - e.spawnT / config.spawnAnim, x = X(e.x), y = Y(e.z), s = c * (0.25 + 0.45 * Math.abs(Math.sin(ph * Math.PI * 3))), big = Math.floor(ph * 12) % 2 === 0;
    g.globalAlpha = 0.5; g.drawImage(sp.glow.white, x - c, y - c, c * 2, c * 2); g.globalAlpha = 1;
    g.save(); g.translate(x, y); g.rotate(ph * Math.PI * 2); g.fillStyle = big ? '#ffffff' : pal.accent; g.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i % 2 ? s * 0.45 : s; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill(); g.restore();
  }
  function drawEnemy(g, e, state) {
    if (e.spawnT > 0) return drawSpawn(g, e);
    drawTank(g, e, { kind: e.kind, travel: travel.get('e' + e.id) || 0, flash: e.flashT > 0, frozen: state.freezeT > 0, alert: e.drop && Math.floor(time * 4) % 2 === 0, hp: e.hp, marker: theme === 'night' });
  }
  function drawPlayer(g, state) { const p = state.player; drawTank(g, p, { kind: 'player', travel: travel.get('P') || 0, shield: p.shieldT > 0, blink: p.shieldT > 0 && p.shieldT < 60 && Math.floor(p.shieldT / 5) % 2 === 0 }); }
  function drawItems(g, state) {
    const c = layout.cell;
    for (const it of state.items) {
      if (it.ttl <= 90 && Math.floor(it.ttl / 6) % 2) continue;
      const x = X(it.x), y = Y(it.z) + Math.sin(time * 3 + it.id) * c * 0.05, pulse = 1 + Math.sin(time * 4 + it.id) * 0.08, label = ITEM_LABEL[it.kind];
      g.globalAlpha = 0.85; g.drawImage(sp.itemGlow[it.kind], x - c * 0.9 * pulse, y - c * 0.9 * pulse, c * 1.8 * pulse, c * 1.8 * pulse); g.globalAlpha = 1;
      g.drawImage(sp.item[it.kind], x - c * 0.5, y - c * 0.5, c, c);
      g.font = `800 ${Math.max(9, Math.round(c * 0.3))}px system-ui,"PingFang SC",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const w = g.measureText(label).width + 10, h = Math.max(14, c * 0.42); g.fillStyle = 'rgba(8,10,16,.78)'; rr(g, x - w / 2, y + c * 0.55, w, h, h / 2); g.fill(); g.fillStyle = ITEM_COLOR[it.kind]; g.fillText(label, x, y + c * 0.55 + h / 2 + 0.5);
    }
  }
  function drawBullets(g, state) {
    const c = layout.cell;
    for (const b of state.bullets) {
      const x = X(b.x), y = Y(b.z), col = b.drill ? '#ffb060' : b.fromPlayer ? '#fff0a0' : '#ff6040', gl = b.drill ? sp.glow.orange : b.fromPlayer ? sp.glow.yellow : sp.glow.red;
      g.save(); g.translate(x, y); g.rotate(b.dir * Math.PI / 2);
      g.globalAlpha = 0.9; g.drawImage(gl, -c * 0.35, -c * 0.35, c * 0.7, c * 0.7);
      g.globalAlpha = 0.35; g.fillStyle = col; rr(g, -c * 0.035, c * 0.08, c * 0.07, c * 0.6, c * 0.035); g.fill();   // tracer tail behind the shell
      g.globalAlpha = 0.5; g.fillStyle = col; rr(g, -c * 0.05, -c * 0.1, c * 0.1, c * 0.65, c * 0.05); g.fill();
      g.globalAlpha = 1; g.fillStyle = '#fff'; rr(g, -c * 0.06, -c * 0.18, c * 0.12, c * 0.3, c * 0.06); g.fill(); g.fillStyle = col; rr(g, -c * 0.045, -c * 0.14, c * 0.09, c * 0.2, c * 0.045); g.fill();
      g.restore();
    }
  }
  function drawBase(g, state) {
    const c = layout.cell, x = X(0), y = Y(6);
    if (!state.base.alive) { g.drawImage(sp.ruin, x - c / 2, y - c / 2, c, c); return; }
    g.drawImage(sp.base, x - c / 2, y - c / 2, c, c);
    const fx0 = x + c * 0.02, fy0 = y - c * 0.4, L = c * 0.36, Hh = c * 0.2; g.fillStyle = '#ffd166'; g.beginPath(); g.moveTo(fx0, fy0);
    for (let i = 0; i <= 6; i++) { const u = i / 6; g.lineTo(fx0 + u * L, fy0 + Math.sin(time * 6 - u * 4) * c * 0.03 * u); }
    for (let i = 6; i >= 0; i--) { const u = i / 6; g.lineTo(fx0 + u * L, fy0 + Hh + Math.sin(time * 6 - u * 4 + 0.6) * c * 0.035 * u); }
    g.closePath(); g.fill(); g.fillStyle = '#e0a030'; g.fillRect(fx0, fy0, c * 0.03, Hh); g.fillStyle = '#8a8a92'; g.fillRect(x - c * 0.015, y - c * 0.42, c * 0.03, c * 0.32);
  }
  function drawTrees(g) {
    const c = layout.cell;
    for (const [cx, cz] of trees) g.drawImage(sp.tree, X(cx - 6) - c / 2 + Math.sin(time * 1.3 + cx * 0.7 + cz * 0.5) * c * 0.03, Y(cz - 6) - c / 2 + Math.cos(time * 1.1 + cx * 0.4 + cz * 0.8) * c * 0.02, c, c);
  }
  function drawFrame(g) {
    const L2 = layout, pad = 6, x = L2.ox - pad, y = L2.oy - pad, w = L2.size + pad * 2;
    g.fillStyle = pal.frame; rr(g, x, y, w, w, 8); g.fill();
    g.strokeStyle = pal.accent; g.lineWidth = 2; g.globalAlpha = 0.85; rr(g, x + 1, y + 1, w - 2, w - 2, 7); g.stroke(); g.globalAlpha = 1;
    g.fillStyle = 'rgba(0,0,0,.4)'; rr(g, L2.ox - 1, L2.oy - 1, L2.size + 2, L2.size + 2, 2); g.fill();
  }
  // Night: a darkness layer with holes punched out (destination-out) for headlights, halos and fx lights.
  function drawMask(g, state) {
    const m = mask.g, S = layout.size, c = layout.cell; m.setTransform(1, 0, 0, 1, 0, 0); m.globalCompositeOperation = 'source-over'; m.clearRect(0, 0, S, S);
    m.fillStyle = `rgba(0,0,0,${dark.toFixed(3)})`; m.fillRect(0, 0, S, S); m.globalCompositeOperation = 'destination-out';
    const px = x => (x + 6.5) * c, py = z => (z + 6.5) * c;
    const hole = (x, z, r, a) => { const gr = m.createRadialGradient(px(x), py(z), 0, px(x), py(z), r * c); gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); m.fillStyle = gr; m.fillRect(px(x) - r * c, py(z) - r * c, r * 2 * c, r * 2 * c); };
    const p = state.player;
    if (p.alive) {
      const len = 4.6 * c; m.save(); m.translate(px(p.x), py(p.z)); m.rotate(p.dir * Math.PI / 2); const gr = m.createLinearGradient(0, 0, 0, -len); gr.addColorStop(0, 'rgba(0,0,0,.95)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); m.fillStyle = gr; m.beginPath(); m.moveTo(0, 0); m.lineTo(-len * 0.62, -len); m.lineTo(len * 0.62, -len); m.closePath(); m.fill(); m.restore(); hole(p.x, p.z, 2.4, 1);
    }
    for (const e of state.enemies) if (e.alive) hole(e.x, e.z, 1.3, 0.75);
    for (const it of state.items) hole(it.x, it.z, 1.6, 0.9);
    for (const b of state.bullets) hole(b.x, b.z, 1.0, 0.8);
    if (state.base.alive) hole(0, 6, 1.8, 0.8);
    for (const l of lights) hole(l.x, l.z, l.r, l.a);
    g.drawImage(mask.c, layout.ox, layout.oy, layout.size, layout.size);
  }

  // ---------- frame entry ----------
  function track(state, dt) {
    const units = [[state.player, 'P'], ...state.enemies.map(e => [e, 'e' + e.id])], movers = [];
    for (const [t, key] of units) {
      let lp = lastPos.get(key); if (!lp) { lp = { x: t.x, z: t.z }; lastPos.set(key, lp); }
      const d = Math.hypot(t.x - lp.x, t.z - lp.z);
      if (d > 1.5) { lp.x = t.x; lp.z = t.z; continue; }   // respawn / teleport: no trail
      if (d > 0 && t.moving && t.alive) {
        travel.set(key, (travel.get(key) || 0) + d); const acc = (stampAcc.get(key) || 0) + d;
        if (acc > 0.14) { stampAcc.set(key, 0); stampTread(t.x, t.z, t.dir); } else stampAcc.set(key, acc);
        if (t.spawnT <= 0) movers.push(t);
      }
      lp.x = t.x; lp.z = t.z;
    }
    if (movers.length) { dustT += dt; if (dustT > 0.07) { dustT = 0; for (const t of movers) fx.dust(t.x + DX[t.dir] * 0.55, t.z + DZ[t.dir] * 0.55, theme === 'ice'); } }
  }
  // v: { dt, rdt, time }. dt = 0 while paused (animation freezes).
  function frame(state, v) {
    cur = state; const dt = v.dt; time += dt;
    if (state.level !== lastLevel) setLevel(state);
    const night = theme === 'night', target = night ? (state.player.lampT > 0 ? pal.night.flare : pal.night.dark) : 0;
    dark += (target - dark) * Math.min(1, dt * 4); if (!night && dark < 0.01) dark = 0;
    shakeAmt = Math.max(0, shakeAmt - dt * 2.4);
    track(state, dt);
    // Shell trails: a fading tracer dot behind every shell plus an occasional wisp of powder smoke.
    for (const b of state.bullets) {
      const tt = (trailT.get(b.id) || 0) + dt;
      if (tt > 0.026) {
        trailT.set(b.id, 0); add({ kind: 'dot', x: b.x, z: b.z, vx: 0, vz: 0, life: 0.16, max: 0.16, size: 0.07, color: b.fromPlayer ? '#ffe9a0' : '#ff7a50', rot: 0, vr: 0 });
        if (Math.random() < 0.35) add({ kind: 'smoke', x: b.x, z: b.z, vx: rnd(-0.4, 0.4), vz: rnd(-0.4, 0.4), life: 0.3, max: 0.3, size: 0.1, color: b.fromPlayer ? 'rgba(170,160,150,.35)' : 'rgba(150,120,110,.35)', rot: 0, vr: 0 });
      } else trailT.set(b.id, tt);
    }
    if (trailT.size > 96) { const live = new Set(state.bullets.map(b => b.id)); for (const k of trailT.keys()) if (!live.has(k)) trailT.delete(k); }
    if (!state.base.alive && Math.random() < dt * 5) fx.smokeColumn(0, 6);
    if (state.freezeT > 0 && Math.random() < dt * 8) for (const e of state.enemies) if (e.alive && Math.random() < 0.35) fx.sparkle(e.x + rnd(-0.4, 0.4), e.z + rnd(-0.4, 0.4), '#9fe8ff');
    if (theme === 'ice' && Math.random() < dt * 2) fx.sparkle(rnd(-6, 6), rnd(-6, 6), 'rgba(255,255,255,.75)');
    fadeT += dt; if (fadeT > 2) { fadeT = 0; fadeDecals(); }
    fx.step(dt);
  }
  function render() {
    const state = cur; if (!state) return;
    const L2 = layout, c = L2.cell, p = state.player;
    g.setTransform(D, 0, 0, D, 0, 0); g.fillStyle = pal.sky; g.fillRect(0, 0, W, H);
    drawFrame(g);
    const s = shakeAmt > 0 ? shakeAmt * 14 : 0; g.save(); g.translate(s ? (Math.random() - 0.5) * s : 0, s ? (Math.random() - 0.5) * s : 0); g.beginPath(); g.rect(L2.ox - 2, L2.oy - 2, L2.size + 4, L2.size + 4); g.clip();
    try {   // anything thrown below used to skip restore(): the clip + 'lighter' then stuck and every later frame additively whitened the arena
    if (boardDirty || !board) buildBoard(state);
    g.drawImage(board.c, L2.ox, L2.oy, L2.size, L2.size);
    const wf = Math.floor(time * 6) % 4; for (const [cx, cz] of water) g.drawImage(sp.water[wf], X(cx - 6) - c / 2, Y(cz - 6) - c / 2, c, c);
    drawBase(g, state);
    g.drawImage(decal.c, L2.ox, L2.oy, L2.size, L2.size);
    drawItems(g, state); drawBullets(g, state);
    for (const e of state.enemies.filter(e => e.alive).sort((a, b) => a.z - b.z)) drawEnemy(g, e, state);
    if (p.alive) drawPlayer(g, state);
    drawTrees(g);
    const pc = state.tree[Math.max(0, Math.min(N - 1, Math.floor(p.z + 6.5))) * N + Math.max(0, Math.min(N - 1, Math.floor(p.x + 6.5)))];
    if (p.alive && pc) drawTank(g, p, { kind: 'player', travel: travel.get('P') || 0, alpha: 0.55 });
    fx.draw(g);
    if (dark > 0.01) drawMask(g, state);
    } finally { g.restore(); }
  }
  function resize(w, h, t) {
    t = !!t; const d = Math.min(window.devicePixelRatio || 1, 2), L2 = computeLayout(w, h, t, d);
    if (w === W && h === H && t === touch && d === D) return;
    W = w; H = h; touch = t; D = d; layout = L2;
    canvas.width = Math.round(w * D); canvas.height = Math.round(h * D); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    sp = buildSprites(layout.cell, D, pal); layers();
  }
  function warm(state) { cur = state; setLevel(state); render(); }

  return { layout: () => layout, resize, frame, render, warm, setLevel, syncTerrain() { boardDirty = true; }, shake, fx, get dark() { return dark; } };
}
