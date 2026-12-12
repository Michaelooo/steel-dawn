// Static arena: floor, frame, terrain instances (brick / steel / water), tree clusters, the base.
// Terrain re-syncs from state.ter (26×26 quarter grid) whenever the client reports a terrain event.
import * as THREE from './three.js';
import { brickTex, steelTex, waterTex, floorTex, glowTex } from './textures.js';
import { LIGHT } from './theme.js';

export const N = 13, Q = 26, HALF = 6.5;
const qk = (qx, qz) => qz * Q + qx;
const qPos = q => q * 0.5 - HALF + 0.25;
export const hash = (a, b, c) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul((c | 0) + 1, 974634551); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const BRICK = 1, STEEL = 2, WATER = 3;

export function createWorld(scene) {
  const root = new THREE.Group(); scene.add(root);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  let mats = null, matsTheme = null, group = null, brick, steel, water, baseEmblem, baseGlow, baseMat, waterMat, levelDef = null, baseAlive = true;

  function ensureMats(themeName) {
    if (matsTheme === themeName) return;
    if (mats) for (const k in mats) { const m = mats[k]; if (m?.dispose) m.dispose(); if (m?.map) m.map.dispose(); }
    const L = LIGHT[themeName];
    const side = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.95 });
    mats = {
      side,
      brick: new THREE.MeshStandardMaterial({ map: brickTex(L.brick), roughness: 0.92, metalness: 0 }),
      steel: new THREE.MeshStandardMaterial({ map: steelTex(), roughness: 0.38, metalness: 0.75, color: 0xd8dde4 }),
      water: new THREE.MeshStandardMaterial({ map: waterTex(themeName), roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.94 }),
      frame: new THREE.MeshStandardMaterial({ color: L.frame, roughness: 0.6, metalness: 0.5 }),
      strip: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: new THREE.Color(L.strip), emissiveIntensity: 0.75, roughness: 0.4 }),
      ground: new THREE.MeshStandardMaterial({ color: L.ground, roughness: 1, metalness: 0 }),
      tree: new THREE.MeshStandardMaterial({ color: L.tree, roughness: 0.95, flatShading: true }),
      pedestal: new THREE.MeshStandardMaterial({ color: 0x3a3f48, roughness: 0.5, metalness: 0.7 }),
      emblem: new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: new THREE.Color(0xffb030), emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.6 }),
      glow: new THREE.SpriteMaterial({ map: glowTex(), color: 0xffc060, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7 }),
    };
    matsTheme = themeName;
  }
  const disposeGroup = g => { root.remove(g); const keep = Object.values(mats); g.traverse(o => { o.geometry?.dispose(); for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && !keep.includes(m)) { m.map?.dispose(); m.dispose(); } }); };

  function build(state, def) {
    if (group) disposeGroup(group);
    levelDef = def; ensureMats(def.theme); baseAlive = true;
    group = new THREE.Group(); root.add(group);
    const L = LIGHT[def.theme];
    // floor slab: top face carries the 13×13 cell texture (ground / ice / thin ice), sides dark
    const floor = new THREE.Mesh(new THREE.BoxGeometry(N, 0.5, N).translate(0, -0.25, 0), [mats.side, mats.side, new THREE.MeshStandardMaterial({ map: floorTex(def.theme, def), roughness: L.floorRough, metalness: 0 }), mats.side, mats.side, mats.side]);
    floor.receiveShadow = true; group.add(floor);
    // surrounding frame with an emissive strip on the inner edge
    const fw = N + 1.2;
    for (const [w, d, x, z] of [[fw, 0.6, 0, -(HALF + 0.3)], [fw, 0.6, 0, HALF + 0.3], [0.6, fw, -(HALF + 0.3), 0], [0.6, fw, HALF + 0.3, 0]]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d).translate(0, 0.2, 0), mats.frame); f.position.set(x, 0, z); f.castShadow = f.receiveShadow = true; group.add(f);
      const sx = d > w ? 0.06 : w - 0.1, sz = d > w ? d - 0.1 : 0.06, ox = d > w ? -Math.sign(x) * 0.27 : 0, oz = d > w ? 0 : -Math.sign(z) * 0.27;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.04, sz), mats.strip); strip.position.set(x + ox, 0.66, z + oz); group.add(strip);
    }
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2), mats.ground); ground.position.y = -0.5; ground.receiveShadow = true; group.add(ground);
    // terrain instances
    brick = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 0.78, 0.48).translate(0, 0.39, 0), mats.brick, Q * Q);
    steel = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 0.5, 0.48).translate(0, 0.25, 0), mats.steel, Q * Q);
    water = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0.04, 0), mats.water, N * N);
    for (const im of [brick, steel, water]) { im.frustumCulled = false; im.castShadow = im !== water; im.receiveShadow = true; group.add(im); }
    // trees: four flat-shaded bushes per tree cell, deterministic layout
    const treeCells = []; for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) if (state.tree[cz * N + cx]) treeCells.push([cx, cz]);
    const trees = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.36, 1), mats.tree, treeCells.length * 4 + 4); trees.frustumCulled = false; trees.castShadow = true; trees.receiveShadow = true;
    let ti = 0;
    for (const [cx, cz] of treeCells) for (let k = 0; k < 4; k++) {
      const ox = (hash(cx, cz, k) - 0.5) * 0.6, oz = (hash(cz, cx, k + 7) - 0.5) * 0.6, s = 0.8 + hash(cx + 3, cz + 5, k) * 0.5, y = k === 0 ? 0.62 : 0.42;
      m4.compose(new THREE.Vector3(cx - 6 + ox, y, cz - 6 + oz), new THREE.Quaternion().setFromEuler(new THREE.Euler(hash(cx, k, cz) * 3, hash(cz, k, cx) * 3, 0)), new THREE.Vector3(s, s * 0.85, s));
      trees.setMatrixAt(ti++, m4);
    }
    trees.count = ti; trees.instanceMatrix.needsUpdate = true; group.add(trees);
    // base: pedestal + glowing emblem (the "eagle")
    baseMat = mats.pedestal;
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.3, 8).translate(0, 0.15, 0), baseMat); pedestal.position.set(0, 0, 6); pedestal.castShadow = pedestal.receiveShadow = true; group.add(pedestal);
    baseEmblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.26), mats.emblem); baseEmblem.position.set(0, 0.62, 6); baseEmblem.castShadow = true; group.add(baseEmblem);
    baseGlow = new THREE.Sprite(mats.glow); baseGlow.position.set(0, 0.62, 6); baseGlow.scale.setScalar(1.8); group.add(baseGlow);
    syncTerrain(state.ter);
  }

  function syncTerrain(ter) {
    if (!group) return;
    let bi = 0, si = 0, wi = 0;
    for (let qz = 0; qz < Q; qz++) for (let qx = 0; qx < Q; qx++) {
      const t = ter[qk(qx, qz)]; if (t !== BRICK && t !== STEEL) continue;
      m4.makeTranslation(qPos(qx), 0, qPos(qz));
      if (t === BRICK) brick.setMatrixAt(bi++, m4); else steel.setMatrixAt(si++, m4);
    }
    for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) if (ter[qk(2 * cx, 2 * cz)] === WATER) { m4.makeTranslation(cx - 6, 0, cz - 6); water.setMatrixAt(wi++, m4); }
    brick.count = bi; steel.count = si; water.count = wi;
    for (const im of [brick, steel, water]) im.instanceMatrix.needsUpdate = true;
  }

  function setBase(alive) {
    if (baseAlive === alive || !baseEmblem) return;
    baseAlive = alive; baseEmblem.visible = alive; baseGlow.visible = alive;
    if (!alive) baseMat.color.set(0x15120f);
  }

  function update(dt, time, state) {
    if (!group) return;
    waterMat = mats.water; waterMat.map.offset.x = Math.sin(time * 0.3) * 0.08 + time * 0.02; waterMat.map.offset.y = time * 0.04;
    if (baseAlive) { baseEmblem.rotation.y = time * 1.2; baseEmblem.position.y = 0.62 + Math.sin(time * 2.5) * 0.05; mats.emblem.emissiveIntensity = 1.6 + Math.sin(time * 6) * 0.4; baseGlow.material.opacity = 0.55 + Math.sin(time * 3) * 0.15; }
  }
  return { build, syncTerrain, setBase, update, get baseAlive() { return baseAlive; }, materials: () => mats };
}
