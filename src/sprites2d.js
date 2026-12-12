// Procedural 2D sprites: every tile / hull / icon is drawn once per (cell size, palette) into an offscreen canvas, then blitted.
// All sizes are device pixels (cell × dpr). Hulls face up (dir 0) and are rotated at draw time; treads are drawn live (scrolling).
// Speckles use a fixed hash (no Math.random) so a rebuilt board looks identical.
export const ITEM_COLOR = { helmet: '#6fd8ff', star: '#ffd166', grenade: '#ff6a3a', timer: '#a0f0ff', shovel: '#e0b070', tank: '#9fe86a', chains: '#d0d8e6', drill: '#ffb060', flare: '#ffffff' };
export const ITEM_LABEL = { helmet: '护盾', star: '升级', grenade: '清场', timer: '冻结', shovel: '加固基地', tank: '加命', chains: '防滑链', drill: '钻地弹', flare: '照明弹' };
export const STYLE = {
  player: { hull: '#d9b23c', hullDark: '#8f6f1c', hullLite: '#fff1c0', turret: '#c9a12f', barrel: '#3a3a40', tread: '#2a2620', w: 0.5, l: 0.76, tr: 0.22, bl: 0.46, bw: 0.08 },
  basic: { hull: '#8c9159', hullDark: '#55592f', hullLite: '#e0d6a8', turret: '#767b48', barrel: '#2a2c22', tread: '#1e1f18', w: 0.5, l: 0.74, tr: 0.21, bl: 0.44, bw: 0.08 },
  fast: { hull: '#b08a4a', hullDark: '#6e5228', hullLite: '#ffd166', turret: '#96743c', barrel: '#2a2418', tread: '#221c14', w: 0.44, l: 0.72, tr: 0.18, bl: 0.5, bw: 0.07 },
  heavy: { hull: '#5c6068', hullDark: '#33363c', hullLite: '#ff6a4a', turret: '#4a4e55', barrel: '#1a1c20', tread: '#15161a', w: 0.56, l: 0.8, tr: 0.25, bl: 0.44, bw: 0.06 },
};

// Ice tiles are built for every theme (thin ice can appear anywhere); themes without an `ice` block reuse the ice-lake colours.
const ICE_FALLBACK = { base: '#d4e6f5', alt: '#c8dcee', streak: '#eef7ff', crack: '#9fbdd6', thin: '#b9d3e8', thinCrack: '#8fb0cc' };

export function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return { c, g: c.getContext('2d') }; }
export function rr(g, x, y, w, h, r) { const k = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + k, y); g.lineTo(x + w - k, y); g.quadraticCurveTo(x + w, y, x + w, y + k); g.lineTo(x + w, y + h - k); g.quadraticCurveTo(x + w, y + h, x + w - k, y + h); g.lineTo(x + k, y + h); g.quadraticCurveTo(x, y + h, x, y + h - k); g.lineTo(x, y + k); g.quadraticCurveTo(x, y, x + k, y); g.closePath(); }
export const hash2 = (a, b) => { let h = Math.imul((a | 0) + 1, 374761393) ^ Math.imul((b | 0) + 1, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---------- tiles ----------
export function tileGround(S, pal, alt) {
  const { c, g } = makeCanvas(S, S); g.fillStyle = alt ? pal.ground[1] : pal.ground[0]; g.fillRect(0, 0, S, S);
  const n = Math.round(S * S / 40);
  for (let i = 0; i < n; i++) { g.fillStyle = hash2(i, alt ? 7 : 3) < 0.5 ? pal.speck : pal.speckDark; g.fillRect(hash2(i, alt ? 11 : 5) * S, hash2(i, 13) * S, 0.6 + hash2(i, 17) * 1.4, 0.6 + hash2(i, 17) * 1.4); }
  g.strokeStyle = pal.grid; g.lineWidth = 1; g.strokeRect(0.5, 0.5, S - 1, S - 1);
  return c;
}
export function tileIce(S, pal, thin) {
  const I = pal.ice || ICE_FALLBACK, { c, g } = makeCanvas(S, S); g.fillStyle = thin ? I.thin : I.base; g.fillRect(0, 0, S, S);
  g.strokeStyle = I.streak; g.lineWidth = Math.max(1, S * 0.03); g.lineCap = 'round';
  for (let k = 0; k < 3; k++) { const o = hash2(k, thin ? 5 : 2) * S; g.beginPath(); g.moveTo(-S * 0.1, o); g.lineTo(S * 0.5, o - S * 0.45); g.stroke(); }
  const crack = (x, y, n, salt) => { g.beginPath(); g.moveTo(x, y); for (let k = 0; k < n; k++) { x += S * (0.08 + hash2(k, salt) * 0.14) * (hash2(k, salt + 1) < 0.5 ? 1 : -1); y += S * (hash2(k, salt + 2) - 0.5) * 0.3; g.lineTo(x, y); } g.stroke(); };
  g.strokeStyle = thin ? I.thinCrack : I.crack; g.lineWidth = Math.max(1, S * 0.025); crack(S * 0.2, S * 0.3, 4, 21); if (thin) crack(S * 0.75, S * 0.8, 3, 31);
  g.strokeStyle = thin ? I.thinCrack : 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, S - 1, S - 1);
  return c;
}
// One quarter cell of brick (running bond; parity keeps the bond continuous across quarters).
export function sprBrick(q, pal, parity) {
  const { c, g } = makeCanvas(q, q); g.fillStyle = pal.brick.mortar; g.fillRect(0, 0, q, q);
  const bh = q / 4, bw = q / 2;
  for (let r = 0; r < 4; r++) { const off = ((r + parity) % 2) * bw * 0.5; for (let k = -1; k < 3; k++) { g.fillStyle = pal.brick.face[Math.floor(hash2(r * 7 + k + parity * 3, 41) * 3)]; g.fillRect(k * bw + off + 0.5, r * bh + 0.5, bw - 1, bh - 1); g.fillStyle = pal.brick.bevel; g.fillRect(k * bw + off + 0.5, r * bh + 0.5, bw - 1, 1); } }
  return c;
}
export function sprSteel(q, pal) {
  const S3 = pal.steel, { c, g } = makeCanvas(q, q); g.fillStyle = S3.face[1]; g.fillRect(0, 0, q, q);
  g.fillStyle = S3.face[0]; g.beginPath(); g.moveTo(0, 0); g.lineTo(q, 0); g.lineTo(q * 0.82, q * 0.18); g.lineTo(q * 0.18, q * 0.18); g.lineTo(q * 0.18, q * 0.82); g.lineTo(0, q); g.closePath(); g.fill();
  g.fillStyle = S3.face[2]; g.beginPath(); g.moveTo(q, 0); g.lineTo(q, q); g.lineTo(0, q); g.lineTo(q * 0.18, q * 0.82); g.lineTo(q * 0.82, q * 0.82); g.lineTo(q * 0.82, q * 0.18); g.closePath(); g.fill();
  g.fillStyle = S3.face[1]; g.fillRect(q * 0.18, q * 0.18, q * 0.64, q * 0.64);
  g.fillStyle = S3.rivet; for (const [x, y] of [[0.31, 0.31], [0.69, 0.31], [0.31, 0.69], [0.69, 0.69]]) { g.beginPath(); g.arc(q * x, q * y, Math.max(1, q * 0.06), 0, Math.PI * 2); g.fill(); }
  return c;
}
export function sprWater(S, pal, f) {
  const W = pal.water, { c, g } = makeCanvas(S, S); g.fillStyle = W.deep; g.fillRect(0, 0, S, S);
  g.fillStyle = W.lite; g.globalAlpha = 0.8;
  for (let k = 0; k < 5; k++) { const x = ((k / 5 + f / 4) % 1) * S, y = hash2(k, 3) * S, w = S * 0.28; rr(g, x, y, w, S * 0.08, S * 0.04); g.fill(); if (x + w > S) { rr(g, x - S, y, w, S * 0.08, S * 0.04); g.fill(); } }
  g.globalAlpha = 1; g.fillStyle = W.foam; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(((hash2(k, 9) + f / 4) % 1) * S, ((hash2(k, 11) + f / 8) % 1) * S, Math.max(1, S * 0.03), 0, Math.PI * 2); g.fill(); }
  return c;
}
export function sprTree(S, pal) {
  const T = pal.tree, { c, g } = makeCanvas(S, S); g.fillStyle = T.trunk; g.beginPath(); g.arc(S / 2, S / 2, S * 0.12, 0, Math.PI * 2); g.fill();
  for (let k = 0; k < 7; k++) { const a = k / 7 * Math.PI * 2; g.fillStyle = T.base; g.beginPath(); g.arc(S / 2 + Math.cos(a) * S * 0.22, S / 2 + Math.sin(a) * S * 0.22, S * 0.2, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = T.mid; g.beginPath(); g.arc(S / 2, S / 2, S * 0.3, 0, Math.PI * 2); g.fill();
  for (let k = 0; k < 9; k++) { const a = hash2(k, 3) * Math.PI * 2, r = hash2(k, 5) * S * 0.3; g.fillStyle = T.hi; g.globalAlpha = 0.5 + hash2(k, 7) * 0.5; g.beginPath(); g.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, S * 0.045, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = 1; return c;
}
export function sprBase(S, pal) {
  const { c, g } = makeCanvas(S, S); g.fillStyle = '#3a3a40'; rr(g, S * 0.08, S * 0.08, S * 0.84, S * 0.84, S * 0.08); g.fill();
  g.fillStyle = '#5c5c64'; g.fillRect(S * 0.14, S * 0.14, S * 0.72, S * 0.1);
  g.fillStyle = '#2a2a30'; g.fillRect(S * 0.2, S * 0.2, S * 0.6, S * 0.6);
  g.fillStyle = '#6a6a72'; for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) g.fillRect(S * (0.22 + k * 0.2 + (r % 2) * 0.05), S * (0.22 + r * 0.2), S * 0.14, S * 0.12);
  g.fillStyle = '#1a1a20'; rr(g, S * 0.36, S * 0.44, S * 0.28, S * 0.36, S * 0.06); g.fill();
  g.fillStyle = '#8a8a92'; g.fillRect(S * 0.485, S * 0.1, S * 0.03, S * 0.4);
  return c;
}
export function sprRuin(S, pal) {
  const { c, g } = makeCanvas(S, S); g.fillStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.arc(S / 2, S / 2, S * 0.48, 0, Math.PI * 2); g.fill();
  for (let k = 0; k < 14; k++) { g.fillStyle = ['#2a2a30', '#3a3a40', '#1a1a20'][k % 3]; const x = S * (0.15 + hash2(k, 3) * 0.6), y = S * (0.15 + hash2(k, 5) * 0.6), w = S * (0.1 + hash2(k, 7) * 0.16); g.fillRect(x, y, w, w * 0.7); }
  g.fillStyle = pal.accent; g.globalAlpha = 0.5; g.beginPath(); g.arc(S * 0.4, S * 0.5, S * 0.06, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  return c;
}
export function sprShadow(S) { const { c, g } = makeCanvas(S, S), gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); return c; }
export function sprGlow(S, color) { const { c, g } = makeCanvas(S, S), gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, color); gr.addColorStop(0.35, color); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = 0.9; g.fillStyle = gr; g.fillRect(0, 0, S, S); return c; }

// ---------- hulls ----------
function tint(src, color, alpha) { const { c, g } = makeCanvas(src.width, src.height); g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = alpha; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height); return c; }
export function makeHull(S, k) {
  const { c, g } = makeCanvas(S, S), w = S * k.w, l = S * k.l, tr = S * k.tr;
  // hull plate: dark base, lit top edge, dark rear, side vents
  g.fillStyle = k.hullDark; rr(g, -w / 2 + S / 2, -l / 2 + S / 2, w, l, S * 0.08); g.fill();
  g.fillStyle = k.hull; rr(g, -w / 2 + S / 2 + S * 0.02, -l / 2 + S / 2 + S * 0.03, w - S * 0.04, l - S * 0.06, S * 0.07); g.fill();
  g.fillStyle = k.hullLite; g.globalAlpha = 0.55; rr(g, -w / 2 + S / 2 + S * 0.05, -l / 2 + S / 2 + S * 0.045, w - S * 0.1, S * 0.035, S * 0.02); g.fill(); g.globalAlpha = 1;
  g.fillStyle = k.hullDark; g.fillRect(-w / 2 + S / 2 + S * 0.04, l / 2 + S / 2 - S * 0.11, w - S * 0.08, S * 0.05);
  g.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < 3; i++) { g.fillRect(-w / 2 + S / 2 + S * 0.03, -l / 2 + S / 2 + S * (0.3 + i * 0.08), S * 0.05, S * 0.03); g.fillRect(w / 2 + S / 2 - S * 0.08, -l / 2 + S / 2 + S * (0.3 + i * 0.08), S * 0.05, S * 0.03); }
  // barrel(s) under the turret
  g.fillStyle = k.barrel; if (k === STYLE.heavy) { g.fillRect(S / 2 - S * 0.1, S / 2 - S * k.bl, S * k.bw, S * k.bl * 0.9); g.fillRect(S / 2 + S * 0.1 - S * k.bw, S / 2 - S * k.bl, S * k.bw, S * k.bl * 0.9); }
  else { rr(g, S / 2 - S * k.bw / 2, S / 2 - S * k.bl, S * k.bw, S * k.bl, S * 0.02); g.fill(); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(S / 2 - S * k.bw / 2, S / 2 - S * k.bl, S * k.bw * 0.35, S * k.bl); }
  // turret: ring + lit crescent + hatch
  g.fillStyle = k.turret; g.beginPath(); g.arc(S / 2, S / 2, tr, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = Math.max(1, S * 0.02); g.stroke();
  g.fillStyle = k.hullLite; g.globalAlpha = 0.5; g.beginPath(); g.arc(S / 2 - tr * 0.25, S / 2 - tr * 0.25, tr * 0.45, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  g.fillStyle = k.barrel; g.beginPath(); g.arc(S / 2 + tr * 0.3, S / 2 + tr * 0.3, tr * 0.28, 0, Math.PI * 2); g.fill();
  if (k === STYLE.fast) { g.fillStyle = k.hullLite; g.fillRect(S / 2 - w * 0.3, l / 2 + S / 2 - S * 0.16, w * 0.6, S * 0.025); }
  if (k === STYLE.player) { g.fillStyle = k.hullLite; g.beginPath(); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * Math.PI * 2 / 5, a2 = a + Math.PI / 5; g.lineTo(S / 2 + Math.cos(a) * S * 0.05, l / 2 + S / 2 - S * 0.08 + Math.sin(a) * S * 0.05); g.lineTo(S / 2 + Math.cos(a2) * S * 0.022, l / 2 + S / 2 - S * 0.08 + Math.sin(a2) * S * 0.022); } g.closePath(); g.fill(); }
  return { base: c, flash: tint(c, '#ffffff', 0.85), frozen: tint(c, '#9fe8ff', 0.55), alert: tint(c, '#ff4030', 0.45) };
}

// ---------- item icons ----------
function star(g, x, y, r, n = 5) { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / n, rr2 = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); } g.closePath(); }
export function sprItem(S, kind, color) {
  const { c, g } = makeCanvas(S, S), cx = S / 2, cy = S / 2;
  g.fillStyle = '#1c2028'; rr(g, S * 0.12, S * 0.12, S * 0.76, S * 0.76, S * 0.14); g.fill(); g.strokeStyle = color; g.lineWidth = Math.max(1, S * 0.04); g.stroke();
  g.fillStyle = color; g.strokeStyle = color;
  switch (kind) {
    case 'helmet': g.beginPath(); g.arc(cx, cy + S * 0.06, S * 0.24, Math.PI, 0); g.lineTo(cx + S * 0.3, cy + S * 0.1); g.lineTo(cx - S * 0.3, cy + S * 0.1); g.closePath(); g.fill(); break;
    case 'star': star(g, cx, cy, S * 0.26); g.fill(); break;
    case 'grenade': g.beginPath(); g.arc(cx, cy + S * 0.04, S * 0.2, 0, Math.PI * 2); g.fill(); g.fillRect(cx - S * 0.06, cy - S * 0.28, S * 0.12, S * 0.14); g.fillRect(cx + S * 0.02, cy - S * 0.3, S * 0.14, S * 0.05); break;
    case 'timer': g.beginPath(); g.arc(cx, cy, S * 0.24, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#1c2028'; g.lineWidth = Math.max(1.5, S * 0.05); g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - S * 0.16); g.moveTo(cx, cy); g.lineTo(cx + S * 0.12, cy); g.stroke(); break;
    case 'shovel': g.beginPath(); g.moveTo(cx, cy + S * 0.3); g.lineTo(cx - S * 0.16, cy + S * 0.05); g.lineTo(cx - S * 0.16, cy - S * 0.02); g.lineTo(cx + S * 0.16, cy - S * 0.02); g.lineTo(cx + S * 0.16, cy + S * 0.05); g.closePath(); g.fill(); g.fillRect(cx - S * 0.035, cy - S * 0.3, S * 0.07, S * 0.3); g.fillRect(cx - S * 0.11, cy - S * 0.3, S * 0.22, S * 0.06); break;
    case 'tank': g.fillRect(cx - S * 0.26, cy - S * 0.14, S * 0.09, S * 0.36); g.fillRect(cx + S * 0.17, cy - S * 0.14, S * 0.09, S * 0.36); rr(g, cx - S * 0.15, cy - S * 0.12, S * 0.3, S * 0.32, S * 0.04); g.fill(); g.fillRect(cx - S * 0.03, cy - S * 0.3, S * 0.06, S * 0.2); break;
    case 'chains': g.lineWidth = Math.max(2, S * 0.07); for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(cx - S * 0.16 + i * S * 0.16, cy + S * 0.1 - i * S * 0.1, S * 0.11, S * 0.07, -Math.PI / 4, 0, Math.PI * 2); g.stroke(); } break;
    case 'drill': g.beginPath(); g.moveTo(cx, cy - S * 0.3); g.lineTo(cx + S * 0.22, cy + S * 0.12); g.lineTo(cx - S * 0.22, cy + S * 0.12); g.closePath(); g.fill(); g.fillRect(cx - S * 0.14, cy + S * 0.14, S * 0.28, S * 0.06); g.fillRect(cx - S * 0.08, cy + S * 0.22, S * 0.16, S * 0.06); break;
    default: g.beginPath(); g.arc(cx, cy, S * 0.14, 0, Math.PI * 2); g.fill(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.lineWidth = Math.max(1.5, S * 0.04); g.beginPath(); g.moveTo(cx + Math.cos(a) * S * 0.2, cy + Math.sin(a) * S * 0.2); g.lineTo(cx + Math.cos(a) * S * 0.32, cy + Math.sin(a) * S * 0.32); g.stroke(); } break;
  }
  return c;
}

// ---------- bundle ----------
export function buildSprites(cell, D, pal) {
  const S = Math.max(8, Math.round(cell * D)), q = S / 2, sp = { S, D, cell };
  sp.ground = [tileGround(S, pal, false), tileGround(S, pal, true)]; sp.ice = [tileIce(S, pal, false), tileIce(S, pal, true)];
  sp.brick = [sprBrick(q, pal, 0), sprBrick(q, pal, 1)]; sp.steel = sprSteel(q, pal);
  sp.water = [0, 1, 2, 3].map(f => sprWater(S, pal, f)); sp.tree = sprTree(S, pal); sp.base = sprBase(S, pal); sp.ruin = sprRuin(S, pal); sp.shadow = sprShadow(S);
  sp.hull = {}; for (const k in STYLE) sp.hull[k] = makeHull(S, STYLE[k], k);
  sp.item = {}; sp.itemGlow = {}; for (const k in ITEM_COLOR) { sp.item[k] = sprItem(S, k, ITEM_COLOR[k]); sp.itemGlow[k] = sprGlow(S * 1.1, ITEM_COLOR[k]); }
  sp.glow = { yellow: sprGlow(S * 0.7, '#ffd166'), red: sprGlow(S * 0.7, '#ff5040'), orange: sprGlow(S * 0.7, '#ffa040'), cool: sprGlow(S * 0.7, '#6fd8ff'), white: sprGlow(S * 1.2, '#ffffff') };
  return sp;
}
