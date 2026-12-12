// Tank meshes: one shared geometry set, per-tank materials (hit flash / drop carrier pulse / freeze tint are per tank).
import * as THREE from './three.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { treadTex } from './textures.js';

const YAW = [0, -Math.PI / 2, Math.PI, Math.PI / 2];   // dir 0 = north (−z), 1 = east (+x), 2 = south (+z), 3 = west (−x)
export const dirYaw = d => YAW[d];
export const lerpAngle = (a, b, k) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
let G = null, treadBase = null;
const box = (w, h, d, x, y, z, rx = 0) => new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);
const cyl = (rt, rb, h, seg, x, y, z) => new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z);
function geos() {
  if (G) return G;
  G = {
    tread: new THREE.BoxGeometry(0.26, 0.22, 1.0).translate(0, 0.11, 0),
    wheels: mergeGeometries([-0.33, -0.11, 0.11, 0.33].flatMap(z => [-1, 1].map(s => new THREE.CylinderGeometry(0.075, 0.075, 0.04, 10).rotateZ(Math.PI / 2).translate(s * 0.505, 0.11, z)))),
    body: mergeGeometries([box(0.54, 0.2, 0.94, 0, 0.3, 0), box(0.54, 0.1, 0.3, 0, 0.37, -0.36, -0.35), cyl(0.2, 0.27, 0.22, 8, 0, 0.51, 0.06)]),
    hatch: cyl(0.09, 0.1, 0.06, 8, 0, 0.64, 0.06),
    barrel: new THREE.CylinderGeometry(0.045, 0.052, 1, 8).rotateX(Math.PI / 2).translate(0, 0, -0.5),   // unit length, points −z
    muzzle: new THREE.CylinderGeometry(0.062, 0.062, 0.08, 8).rotateX(Math.PI / 2),
    lamps: mergeGeometries([box(0.1, 0.06, 0.04, -0.18, 0.36, -0.47), box(0.1, 0.06, 0.04, 0.18, 0.36, -0.47)]),
    shield: new THREE.SphereGeometry(0.8, 20, 14),
  };
  treadBase = treadTex();
  return G;
}

export function makeTank(color, accent, { lamp = false } = {}) {
  const g = geos(), grp = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.35 });
  const acc = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4, metalness: 0.5, emissive: 0x000000 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1e2124, roughness: 0.8, metalness: 0.3 });
  const treadMap = treadBase.clone(); treadMap.needsUpdate = true;
  const treadMat = new THREE.MeshStandardMaterial({ map: treadMap, roughness: 0.9, metalness: 0.2 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(0xfff2c0), emissiveIntensity: 2.5 });
  const chassis = new THREE.Group(); grp.add(chassis);
  const add = (geo, mat, parent = chassis) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
  const tl = add(g.tread, treadMat); tl.position.x = -0.37;
  const tr = add(g.tread, treadMat); tr.position.x = 0.37;
  add(g.wheels, dark); add(g.body, body);
  const hatch = add(g.hatch, acc, grp);
  const barrelG = new THREE.Group(); barrelG.position.set(0, 0.51, 0.06); grp.add(barrelG);
  const b1 = add(g.barrel, dark, barrelG), b2 = add(g.barrel, dark, barrelG);
  const m1 = add(g.muzzle, acc, barrelG), m2 = add(g.muzzle, acc, barrelG);
  const lamps = add(g.lamps, lampMat);
  const shield = new THREE.Mesh(g.shield, new THREE.MeshBasicMaterial({ color: 0x6fd8ff, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending })); shield.position.y = 0.35; shield.visible = false; grp.add(shield);
  const shieldWire = new THREE.Mesh(g.shield, new THREE.MeshBasicMaterial({ color: 0xbfefff, wireframe: true, transparent: true, opacity: 0.3, depthWrite: false })); shieldWire.position.y = 0.35; shieldWire.scale.setScalar(1.01); shieldWire.visible = false; grp.add(shieldWire);
  let spot = null, spotTarget = null;
  if (lamp) {
    spot = new THREE.SpotLight(0xfff1c8, 0, 10, 0.55, 0.55, 1.4); spot.position.set(0, 0.75, -0.2);
    spotTarget = new THREE.Object3D(); spotTarget.position.set(0, 0, -5); grp.add(spot, spotTarget); spot.target = spotTarget;
  }
  grp.userData = { chassis, body, acc, lampMat, treadMap, tl, tr, barrelG, barrels: [b1, b2], muzzles: [m1, m2], hatch, shield, shieldWire, spot, baseColor: new THREE.Color(color), yaw: 0, lastPower: -1 };
  return grp;
}

// t: the logic tank (x, z, dir, moving, recoil, flashT, shieldT, spawnT, power, drop). opts: { frozen, night, lampT, dt, time, speed }
export function syncTank(grp, t, opts) {
  const u = grp.userData, { dt, time } = opts, cfg = opts.config;
  grp.visible = !!t.alive; if (!t.alive) return;
  grp.position.set(t.x, 0, t.z);
  u.yaw = lerpAngle(u.yaw, dirYaw(t.dir), Math.min(1, dt * 16)); grp.rotation.y = u.yaw;
  u.chassis.rotation.x += (((t.moving ? -0.045 : 0)) - u.chassis.rotation.x) * Math.min(1, dt * 10);
  if (t.moving) u.treadMap.offset.y -= (opts.speed || 1) * dt * 0.9;
  u.barrelG.position.z = 0.06 + (t.recoil || 0) * 0.1;
  const twin = (t.power || 0) >= 2, bl = 0.56 + (t.power || 0) * 0.07;
  if (u.lastPower !== t.power) {
    u.lastPower = t.power || 0;
    u.barrels[0].position.x = twin ? -0.085 : 0; u.barrels[1].position.x = twin ? 0.085 : 0; u.barrels[1].visible = twin; u.muzzles[1].visible = twin;
  }
  for (const b of u.barrels) b.scale.z = bl;
  for (const m of u.muzzles) m.position.z = -bl + 0.04;
  // hit flash / carrier pulse / freeze tint
  if (t.flashT > 0) u.body.emissive.setHex(0xffffff).multiplyScalar(0.9); else u.body.emissive.setHex(0x000000);
  if (t.drop) u.acc.emissive.setHex(0xff2020).multiplyScalar(1.1 + Math.sin(time * 14) * 0.9); else u.acc.emissive.setHex(0x000000);
  u.body.color.copy(u.baseColor); if (opts.frozen) u.body.color.lerp(new THREE.Color(0x9fd8ff), 0.55);
  // marker lights: bright on the night level (enemies red, player warm), dim otherwise
  u.lampMat.emissive.setHex(opts.night ? (opts.player ? 0xfff2c0 : 0xff5040) : 0xfff2c0); u.lampMat.emissiveIntensity = opts.night ? (opts.player ? 4 : 3.5) : 1.2;
  if (u.spot) { const wide = opts.lampT > 0; u.spot.intensity = opts.night ? (wide ? 90 : 45) : 0; u.spot.angle = wide ? 0.9 : 0.55; u.spot.distance = wide ? 16 : 10; }
  // spawn / shield
  if (t.spawnT > 0) grp.scale.setScalar(Math.max(0.15, 1 - (t.spawnT / cfg.spawnAnim) * 0.85)); else grp.scale.setScalar(1);
  const sh = (t.shieldT || 0) > 0, blink = sh && t.shieldT < 60 && Math.floor(t.shieldT / 5) % 2 === 0;
  u.shield.visible = u.shieldWire.visible = sh && !blink;
  if (sh) { u.shield.material.opacity = 0.14 + Math.sin(time * 18) * 0.07; u.shieldWire.rotation.y = time * 2; }
}
export function disposeTank(grp) { grp.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const m of ms) { m.map?.dispose(); m.dispose(); } } }); }
