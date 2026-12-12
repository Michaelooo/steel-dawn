// Procedural canvas textures — nothing is downloaded. Every texture is deterministic (seeded) so a level looks the same each run.
import * as THREE from './three.js';

let seed = 7;
export const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const reseed = n => { seed = n; };

export function canvasTex(size, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8; return t;
}

export function brickTex(tone = 1) {
  return canvasTex(128, (g, s) => {
    g.fillStyle = '#3a1a0e'; g.fillRect(0, 0, s, s);
    const rows = 4, bh = s / rows, bw = s / 2;
    for (let r = 0; r < rows; r++) { const off = (r % 2) * bw / 2;
      for (let i = -1; i < 3; i++) { const x = i * bw + off + 2, y = r * bh + 2, w = bw - 4, h = bh - 4, v = (0.8 + rnd() * 0.35) * tone;
        g.fillStyle = `rgb(${Math.round(200 * v)},${Math.round(96 * v)},${Math.round(50 * v)})`; g.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(255,225,190,.22)'; g.fillRect(x, y, w, 3); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x, y + h - 3, w, 3);
        for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.18})`; g.fillRect(x + rnd() * w, y + rnd() * h, 3, 3); } } }
  }, { repeat: true });
}

// Floor: 13x13 cells drawn per level so ice / thin ice / ground read differently at a glance.
export function floorTex(theme, level) {
  return canvasTex(1024, (g, s) => {
    const n = 13, t = s / n, ice = theme === 'ice';
    g.fillStyle = (THEMES[theme] || THEMES.dusk).floor; g.fillRect(0, 0, s, s);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const ch = level.map[y][x], onIce = ice && 'IiKj'.includes(ch), thin = 'ij'.includes(ch);
      if (onIce) {
        const v = 150 + rnd() * 30; g.fillStyle = thin ? `rgb(${Math.round(v * 0.85)},${Math.round(v * 0.95)},${v})` : `rgb(${Math.round(v * 0.78)},${Math.round(v * 0.9)},${Math.round(v)})`;
        g.fillRect(x * t, y * t, t, t);
        g.strokeStyle = thin ? 'rgba(40,70,110,.75)' : 'rgba(255,255,255,.35)'; g.lineWidth = thin ? 4 : 2;
        const cracks = thin ? 5 : 2; for (let k = 0; k < cracks; k++) { g.beginPath(); let px = x * t + rnd() * t, py = y * t + rnd() * t; g.moveTo(px, py); for (let q = 0; q < 3; q++) { px += (rnd() - 0.5) * t * 0.6; py += (rnd() - 0.5) * t * 0.6; g.lineTo(px, py); } g.stroke(); }
        g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x * t, y * t, t, 6);
      } else if (theme === 'night') {
        const v = 24 + rnd() * 8; g.fillStyle = `rgb(${Math.round(v * 0.9)},${v},${Math.round(v * 1.2)})`; g.fillRect(x * t, y * t, t, t);
        g.fillStyle = 'rgba(255,255,255,.025)'; g.fillRect(x * t, y * t, t, 5);
      } else {
        const v = (theme === 'fort' ? 48 : 34) + rnd() * 10; g.fillStyle = `rgb(${v},${v + 5},${v + 12})`; g.fillRect(x * t, y * t, t, t);
        g.fillStyle = 'rgba(255,255,255,.03)'; g.fillRect(x * t, y * t, t, 5);
        if (theme === 'fort') { g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x * t + t * 0.3, y * t + t * 0.5); g.lineTo(x * t + t * 0.7, y * t + t * 0.5); g.stroke(); }
      }
    }
    g.strokeStyle = theme === 'ice' ? 'rgba(20,50,90,.35)' : 'rgba(0,0,0,.4)'; g.lineWidth = 3;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * t, 0); g.lineTo(i * t, s); g.stroke(); g.beginPath(); g.moveTo(0, i * t); g.lineTo(s, i * t); g.stroke(); }
    if (theme !== 'ice') for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.06})`; g.fillRect(rnd() * s, rnd() * s, 2, 2); }
  });
}

export function steelTex() {
  return canvasTex(128, (g, s) => {
    g.fillStyle = '#8e959e'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.08})`; g.fillRect(rnd() * s, rnd() * s, 1, 10); }
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 6; g.strokeRect(3, 3, s - 6, s - 6);
    g.fillStyle = 'rgba(0,0,0,.45)'; for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]]) { g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,.5)'; for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]]) { g.beginPath(); g.arc(x - 1.5, y - 1.5, 2, 0, Math.PI * 2); g.fill(); }
  }, { repeat: true });
}

export function waterTex(theme) {
  return canvasTex(128, (g, s) => {
    g.fillStyle = theme === 'ice' ? '#123f66' : '#1c7fb8'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 14; i++) { g.strokeStyle = `rgba(210,240,255,${0.25 + rnd() * 0.35})`; g.lineWidth = 2 + rnd() * 2; g.beginPath(); const y = rnd() * s, x = rnd() * s; g.moveTo(x, y); g.quadraticCurveTo(x + 20, y - 6, x + 40 + rnd() * 30, y); g.stroke(); }
  }, { repeat: true });
}

export function treadTex() {
  const t = canvasTex(32, (g, s) => { g.fillStyle = '#1c1e21'; g.fillRect(0, 0, s, s); g.fillStyle = '#3a3d42'; for (let y = 0; y < s; y += 8) g.fillRect(0, y, s, 4); }, { repeat: true });
  t.repeat.set(1, 4); return t;
}

export const glowTex = () => canvasTex(128, g => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.25, 'rgba(255,214,140,.85)'); r.addColorStop(.6, 'rgba(255,120,40,.35)'); r.addColorStop(1, 'rgba(255,90,20,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
export const smokeTex = () => canvasTex(128, g => { const r = g.createRadialGradient(64, 64, 4, 64, 64, 64); r.addColorStop(0, 'rgba(140,138,136,.9)'); r.addColorStop(.6, 'rgba(90,90,94,.45)'); r.addColorStop(1, 'rgba(60,60,66,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
export const ringTex = () => canvasTex(128, g => { g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 10; g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 22; g.beginPath(); g.arc(64, 64, 54, 0, Math.PI * 2); g.stroke(); });
export const scorchTex = () => canvasTex(128, g => { const r = g.createRadialGradient(64, 64, 4, 64, 64, 64); r.addColorStop(0, 'rgba(0,0,0,.85)'); r.addColorStop(.5, 'rgba(10,8,6,.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });

// Environment map: a tiny painted sky per theme (used for reflections only)
export function envTex(theme) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128); theme.sky.forEach(([stop, color]) => grad.addColorStop(stop, color)); g.fillStyle = grad; g.fillRect(0, 0, 256, 128);
  const s = g.createRadialGradient(70, 54, 2, 70, 54, 44); s.addColorStop(0, theme.sunGlow); s.addColorStop(1, 'rgba(255,232,196,0)'); g.fillStyle = s; g.fillRect(0, 0, 256, 128);
  if (theme === THEMES.night) for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + rnd() * 0.7})`; g.fillRect(rnd() * 256, rnd() * 50, 1.5, 1.5); }
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export const THEMES = {
  dusk: { name: 'dusk', sky: [[0, '#1f3360'], [.42, '#5f78a8'], [.52, '#c79b72'], [.6, '#3a2d26'], [1, '#100c0a']], sunGlow: 'rgba(255,232,196,1)', floor: '#232a36' },
  ice: { name: 'ice', sky: [[0, '#7fa6d8'], [.45, '#cfe3f5'], [.52, '#eef6ff'], [.6, '#6f8fb3'], [1, '#1b2a3d']], sunGlow: 'rgba(255,255,255,1)', floor: '#9fc3e2' },
  fort: { name: 'fort', sky: [[0, '#2b2f36'], [.45, '#8a8f96'], [.52, '#d7b58a'], [.6, '#3b3a38'], [1, '#0e0d0c']], sunGlow: 'rgba(255,220,170,1)', floor: '#2d3138' },
  night: { name: 'night', sky: [[0, '#050810'], [.45, '#101a30'], [.52, '#27344f'], [.6, '#0a0d14'], [1, '#020305']], sunGlow: 'rgba(200,220,255,.6)', floor: '#10141c' },
};
