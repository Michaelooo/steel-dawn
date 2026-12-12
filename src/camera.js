// Orbit camera: free yaw, tilt 24–85°, zoom 0.45–1.6 × of the fit distance. Three presets, drag / wheel / pinch / Q,E,
// saved in localStorage. Movement input is mapped relative to the view (screen-up = away from the camera).
import * as THREE from './three.js';
import { N } from './world.js';

const DEG = Math.PI / 180, AHEAD = 1.2;   // AHEAD: first guess for how far (world units) the look-at point sits toward the camera
export const PRESETS = { classic: { name: '经典', tilt: 56, zoom: 1 }, top: { name: '俯视', tilt: 78, zoom: 1 }, low: { name: '低角', tilt: 30, zoom: 1 } };
const ORDER = ['classic', 'top', 'low'];
const KEY = 'sd.camera';
const wrap = d => { d = (d + Math.PI) % (Math.PI * 2); if (d < 0) d += Math.PI * 2; return d - Math.PI; };

// screen (sx, sy): +x right, +y up → one of the four world directions
export function mapDir(yaw, sx, sy) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const wx = fx * sy + rx * sx, wz = fz * sy + rz * sx;
  return Math.abs(wx) > Math.abs(wz) ? (wx > 0 ? 1 : 3) : (wz > 0 ? 2 : 0);
}

export function createRig(camera) {
  const r = { yaw: 0, tilt: PRESETS.classic.tilt * DEG, zoom: PRESETS.classic.zoom, preset: 'classic', trauma: 0, follow: 0, user: false, zoomed: false };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Number.isFinite(s.yaw) && Number.isFinite(s.tilt) && Number.isFinite(s.zoom)) { r.yaw = s.yaw; r.tilt = s.tilt; r.zoom = s.zoom; r.preset = PRESETS[s.preset] ? s.preset : 'classic'; } } catch (e) { /* storage blocked in the sandboxed frame: defaults stay */ }
  const g = { yaw: r.yaw, tilt: r.tilt, zoom: r.zoom };   // smoothed values actually applied
  const target = new THREE.Vector3(), follow = { x: 0, z: 0 }, dir = new THREE.Vector3(), v = new THREE.Vector3();
  const H = N / 2 + 0.6, corners = [];
  for (const x of [-H, H]) for (const z of [-H, H]) for (const y of [0, 0.8]) corners.push(new THREE.Vector3(x, y, z));
  const clampTilt = t => Math.max(24 * DEG, Math.min(85 * DEG, t)), clampZoom = z => Math.max(0.45, Math.min(1.6, z));
  let clock = 0, saveT = 0, lastFit = null;
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ yaw: r.yaw, tilt: r.tilt, zoom: r.zoom, preset: r.preset })); } catch (e) { /* ignore */ } }
  const saveSoon = () => { if (clock > saveT) { save(); saveT = clock + 1; } };

  // Distance at which the whole arena (plus frame) sits inside the view box left free by the HUD (limits in NDC per side).
  // The look-at point is pushed toward the camera by `a` so the near and far frame edges share the free height evenly;
  // `a` is bisected until the near and far edges use the same fraction of the free height. follow = smoothed player offset.
  function fit(yaw, tilt, box, follow) {
    dir.set(Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt));
    const ax = Math.sin(yaw), az = Math.cos(yaw);
    const project = c => { v.copy(c).project(camera); return { x: v.x / (v.x > 0 ? box.right : -box.left), y: v.y / (v.y > 0 ? box.top : -box.bottom) }; };   // corners are absolute world points
    const usage = a => {
      target.set(ax * a + follow.x, 0, az * a + follow.z);
      let d = 18, k = 0;
      for (let it = 0; it < 6; it++) {
        camera.position.copy(dir).multiplyScalar(d).add(target); camera.lookAt(target); camera.updateMatrixWorld();
        k = 0; for (const c of corners) { const p = project(c); k = Math.max(k, Math.abs(p.x), Math.abs(p.y)); }
        d *= 0.35 + 0.65 * k;   // damped fixed-point iteration (near corners shrink slower than far ones)
      }
      let near = 0, far = 0, x = 0;
      for (const c of corners) { const p = project(c); if (p.y < 0) near = Math.max(near, -p.y); else far = Math.max(far, p.y); x = Math.max(x, Math.abs(p.x)); }
      return { d, near, far, x };
    };
    let lo = 0, hi = 6, u = usage(AHEAD);
    for (let i = 0; i < 6; i++) { u = usage((lo + hi) / 2); if (u.near > u.far) lo = (lo + hi) / 2; else hi = (lo + hi) / 2; }
    u = usage((lo + hi) / 2); lastFit = { a: (lo + hi) / 2, ...u };
    return u.d;
  }

  return {
    get user() { return r.user; }, get yaw() { return g.yaw; }, get tilt() { return g.tilt; }, get zoom() { return g.zoom; }, get preset() { return r.preset; }, get presetName() { return PRESETS[r.preset].name; }, get trauma() { return r.trauma; },
    get debug() { return { fit: lastFit, target: target.toArray(), follow: { ...follow }, zoom: g.zoom, followGain: r.follow }; },   // ?debug diagnostics
    map: (sx, sy) => mapDir(g.yaw, sx, sy),
    setPreset(name) { const p = PRESETS[name]; if (!p) return; r.preset = name; r.tilt = p.tilt * DEG; r.zoom = p.zoom; r.user = false; save(); },
    cyclePreset() { const i = (ORDER.indexOf(r.preset) + 1) % ORDER.length; this.setPreset(ORDER[i]); },
    rotate(steps) { r.yaw = (Math.round(r.yaw / (Math.PI / 2)) + steps) * (Math.PI / 2); r.user = true; save(); },
    orbit(dx, dy) { r.yaw -= dx * 0.006; r.tilt = clampTilt(r.tilt + dy * 0.004); r.user = true; saveSoon(); },
    zoomBy(f) { r.zoom = clampZoom(r.zoom * f); r.user = true; r.zoomed = true; saveSoon(); },
    kick(a) { r.trauma = Math.min(1, r.trauma + a); },
    // player: { x, z }; view: { w, h, top, bottom, left, right } in CSS px
    update(dt, time, player, view) {
      clock = time;
      const k = Math.min(1, dt * 7); g.yaw += wrap(r.yaw - g.yaw) * k; g.tilt += (r.tilt - g.tilt) * k; g.zoom += (r.zoom - g.zoom) * k;
      const portrait = view.h > view.w;
      const tilt = portrait && !r.user && r.preset !== 'low' ? Math.max(g.tilt, 70 * DEG) : g.tilt;
      // NDC limits of the area the HUD leaves free (top / bottom bars, side margins)
      const box = { top: 1 - 2 * view.top / view.h, bottom: -(1 - 2 * view.bottom / view.h), right: 1 - 2 * view.right / view.w, left: -(1 - 2 * view.left / view.w) };
      // zoomed in (zoom < 1): the look-at point drifts toward the player
      r.follow = THREE.MathUtils.clamp((1 - g.zoom) / 0.4, 0, 1) * 0.5;
      const kf = Math.min(1, dt * 4); follow.x += (player.x * r.follow - follow.x) * kf; follow.z += (player.z * r.follow - follow.z) * kf;
      const d = fit(g.yaw, tilt, box, follow) * (portrait && !r.zoomed ? Math.min(g.zoom, 1) : g.zoom) * 1.02;
      camera.position.copy(dir).multiplyScalar(d).add(target); camera.lookAt(target);
      r.trauma = Math.max(0, r.trauma - dt * 1.5); const s = r.trauma * r.trauma;
      if (s > 1e-4) { camera.position.x += Math.sin(time * 41.3) * Math.cos(time * 23.7) * s * 0.45; camera.position.y += Math.sin(time * 37.1 + 1) * s * 0.3; camera.position.z += Math.cos(time * 29.3 + 2) * Math.sin(time * 17.9) * s * 0.45; camera.rotateZ(Math.sin(time * 53.1) * s * 0.025); }
    },
  };
}
