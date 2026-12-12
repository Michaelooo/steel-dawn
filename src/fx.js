// Effects: instanced debris / sparks (one draw call per kind), instanced camera-facing billboards (smoke, glow, ring),
// pooled text popups, scorch decals, one explosion light + one muzzle light. Visual only — never touches logic state.
import * as THREE from './three.js';
import { glowTex, smokeTex, ringTex, scorchTex } from './textures.js';

const rnd = Math.random;
const VERT = `
precision highp float;
attribute vec3 position; attribute vec2 uv;
attribute mat4 instanceMatrix; attribute vec3 instanceColor; attribute float instanceAlpha;
uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
varying vec2 vUv; varying vec3 vColor; varying float vAlpha;
void main() {
  vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float sx = length(instanceMatrix[0].xyz); float sy = length(instanceMatrix[1].xyz);
  gl_Position = projectionMatrix * (c + vec4(position.x * sx, position.y * sy, 0.0, 0.0));
  vUv = uv; vColor = instanceColor; vAlpha = instanceAlpha;
}`;
const FRAG = `
precision mediump float;
uniform sampler2D map; varying vec2 vUv; varying vec3 vColor; varying float vAlpha;
void main() { vec4 t = texture2D(map, vUv); float a = t.a * vAlpha; if (a < 0.004) discard; gl_FragColor = vec4(t.rgb * vColor, a); }`;

class Chunks {   // rigid bits with gravity + floor bounce
  constructor(geo, mat, cap, scene) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap); this.mesh.frustumCulled = false; this.mesh.count = 0; this.cap = cap; this.parts = []; scene.add(this.mesh);
    this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.s = new THREE.Vector3(); this.p = new THREE.Vector3(); this.m = new THREE.Matrix4();
  }
  spawn(x, y, z, n, { speed = 3, up = 3, size = 0.12, life = 1, gravity = 14 } = {}) {
    for (let i = 0; i < n; i++) {
      if (this.parts.length >= this.cap) this.parts.shift();
      const a = rnd() * Math.PI * 2, v = speed * (0.3 + rnd() * 0.7);
      this.parts.push({ x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: up * (0.4 + rnd() * 0.8), rx: rnd() * 6, rz: rnd() * 6, wx: (rnd() - 0.5) * 12, wz: (rnd() - 0.5) * 12, size: size * (0.6 + rnd() * 0.8), life: life * (0.7 + rnd() * 0.6), g: gravity });
    }
  }
  step(dt) {
    let i = 0;
    for (const p of this.parts) {
      p.life -= dt; if (p.life <= 0) continue;
      p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += p.wx * dt; p.rz += p.wz * dt;
      if (p.y < p.size / 2) { p.y = p.size / 2; p.vy = Math.abs(p.vy) * 0.35; p.vx *= 0.6; p.vz *= 0.6; p.wx *= 0.3; p.wz *= 0.3; if (Math.abs(p.vy) < 0.6) p.vy = 0; }
      const s = p.size * Math.min(1, p.life / 0.25);
      this.p.set(p.x, p.y, p.z); this.e.set(p.rx, 0, p.rz); this.q.setFromEuler(this.e); this.s.set(s, s, s); this.m.compose(this.p, this.q, this.s); this.mesh.setMatrixAt(i++, this.m);
    }
    this.parts = this.parts.filter(p => p.life > 0);
    this.mesh.count = i; this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.parts = []; this.mesh.count = 0; }
}

class Cloud {   // camera-facing soft sprites with per-instance colour + alpha
  constructor(tex, blending, cap, scene, order) {
    const geo = new THREE.PlaneGeometry(1, 1); geo.setAttribute('instanceAlpha', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1));
    const mat = new THREE.RawShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { map: { value: tex } }, transparent: true, depthWrite: false, blending });
    this.mesh = new THREE.InstancedMesh(geo, mat, cap); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.count = 0; this.cap = cap; this.parts = [];
    for (let k = 0; k < cap; k++) this.mesh.setColorAt(k, new THREE.Color(1, 1, 1));
    scene.add(this.mesh); this.p = new THREE.Vector3(); this.s = new THREE.Vector3(); this.m = new THREE.Matrix4(); this.c = new THREE.Color();
  }
  spawn(o) { if (this.parts.length >= this.cap) this.parts.shift(); this.parts.push({ ...o, max: o.life }); }
  step(dt, cam) {
    let i = 0;
    for (const p of this.parts) {
      p.life -= dt; if (p.life <= 0) continue;
      p.vy += (p.g || 0) * dt; const dr = 1 - (p.drag || 0) * dt; p.vx *= dr; p.vz *= dr;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const k = 1 - p.life / p.max, sc = p.s0 + (p.s1 - p.s0) * (p.ease === 'out' ? Math.sqrt(k) : k), a = p.a0 * (k < 0.08 ? k / 0.08 : 1 - (k - 0.08) / 0.92);
      this.p.set(p.x, p.y, p.z); this.s.set(sc, sc, 1); this.m.compose(this.p, cam.quaternion, this.s); this.mesh.setMatrixAt(i, this.m);
      if (p.r1 !== undefined) this.c.setRGB(p.r0 + (p.r1 - p.r0) * k, p.g0 + (p.g1 - p.g0) * k, p.b0 + (p.b1 - p.b0) * k); else this.c.setRGB(p.r0, p.g0, p.b0);
      this.mesh.setColorAt(i, this.c); this.mesh.geometry.attributes.instanceAlpha.setX(i, a); i++;
    }
    this.parts = this.parts.filter(p => p.life > 0);
    this.mesh.count = i; this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true; this.mesh.geometry.attributes.instanceAlpha.needsUpdate = true;
  }
  clear() { this.parts = []; this.mesh.count = 0; }
}

class Popups {
  constructor(scene, cap = 8) {
    this.items = []; this.i = 0;
    for (let k = 0; k < cap; k++) { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false })); sp.scale.set(2.4, 0.6, 1); sp.visible = false; sp.renderOrder = 6; scene.add(sp); this.items.push({ sp, c, tex, life: 0 }); }
  }
  show(text, x, z, color = '#ffd166', size = 34) {
    const it = this.items[this.i++ % this.items.length], g = it.c.getContext('2d');
    g.clearRect(0, 0, 256, 64); g.font = `800 ${size}px "PingFang SC", "Hiragino Sans GB", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 8; g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(text, 128, 32); g.fillStyle = color; g.fillText(text, 128, 32); it.tex.needsUpdate = true;
    it.sp.position.set(x, 1.3, z); it.sp.visible = true; it.sp.material.opacity = 1; it.life = 1.1;
  }
  step(dt) { for (const it of this.items) { if (!it.sp.visible) continue; it.life -= dt; it.sp.position.y = 1.3 + (1.1 - it.life) * 1.1; it.sp.material.opacity = Math.min(1, it.life / 0.4); if (it.life <= 0) it.sp.visible = false; } }
  clear() { for (const it of this.items) it.sp.visible = false; }
}

class Scorch {
  constructor(scene, cap = 16) {
    this.cap = cap; this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: scorchTex(), transparent: true, depthWrite: false, opacity: 0.85 }), cap);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.mesh.count = 0; this.i = 0; this.n = 0; scene.add(this.mesh); this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
  }
  add(x, z, size = 1.15) {
    this.q.setFromEuler(this.e.set(0, rnd() * Math.PI * 2, 0)); this.m.compose(new THREE.Vector3(x, 0.012, z), this.q, new THREE.Vector3(size, 1, size));
    this.mesh.setMatrixAt(this.i, this.m); this.i = (this.i + 1) % this.cap; this.n = Math.min(this.n + 1, this.cap); this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.n = 0; this.i = 0; this.mesh.count = 0; }
}

export function createFx(scene) {
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.1, ...extra });
  const brick = new Chunks(new THREE.BoxGeometry(0.13, 0.11, 0.13), std(0xb3562c), 96, scene);
  const steel = new Chunks(new THREE.BoxGeometry(0.12, 0.1, 0.12), std(0xb8c0c8, { metalness: 0.8, roughness: 0.35 }), 96, scene);
  const ice = new Chunks(new THREE.BoxGeometry(0.14, 0.08, 0.14), std(0xdff4ff, { roughness: 0.2 }), 96, scene);
  const dark = new Chunks(new THREE.BoxGeometry(0.1, 0.1, 0.1), std(0x26292e, { metalness: 0.6 }), 96, scene);
  const spark = new Chunks(new THREE.BoxGeometry(0.06, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: 0xffc060 }), 200, scene);
  const cool = new Chunks(new THREE.BoxGeometry(0.06, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: 0x9fe8ff }), 120, scene);
  const gold = new Chunks(new THREE.BoxGeometry(0.07, 0.07, 0.07), new THREE.MeshBasicMaterial({ color: 0xffe08a }), 120, scene);
  const smoke = new Cloud(smokeTex(), THREE.NormalBlending, 160, scene, 2);
  const glow = new Cloud(glowTex(), THREE.AdditiveBlending, 160, scene, 3);
  const ring = new Cloud(ringTex(), THREE.AdditiveBlending, 24, scene, 3);
  const popups = new Popups(scene), scorch = new Scorch(scene);
  const boom = new THREE.PointLight(0xffa050, 0, 9, 1.6), muzzleLight = new THREE.PointLight(0xffd090, 0, 5, 1.8);
  scene.add(boom, muzzleLight);
  const DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0];
  const hex = (c) => { const k = new THREE.Color(c); return [k.r, k.g, k.b]; };

  const api = {
    muzzle(x, z, dir, big) {
      glow.spawn({ x, y: 0.5, z, vx: DX[dir] * 1.5, vy: 0, vz: DZ[dir] * 1.5, s0: big ? 1.1 : 0.8, s1: 0.3, life: 0.09, a0: 1.2, r0: 1, g0: 0.9, b0: 0.6, r1: 1, g1: 0.5, b1: 0.15 });
      spark.spawn(x, 0.5, z, big ? 6 : 3, { speed: 1, up: 2.5, size: 0.05, life: 0.25, gravity: 6 });
      muzzleLight.position.set(x, 1, z); muzzleLight.intensity = big ? 28 : 16;
    },
    sparks(x, z, dir, n, kind = 'hot') {
      const pool = kind === 'cool' ? cool : kind === 'gold' ? gold : spark;
      pool.spawn(x, 0.45, z, n, { speed: 2.5, up: 3.5, size: 0.055, life: 0.4, gravity: 10 });
      glow.spawn({ x, y: 0.45, z, vx: DX[dir] * 0.6, vy: 0.3, vz: DZ[dir] * 0.6, s0: 0.5, s1: 0.15, life: 0.12, a0: 0.9, r0: 1, g0: kind === 'cool' ? 0.95 : 0.85, b0: kind === 'cool' ? 1 : 0.5 });
    },
    brickHit(x, z, dir) {
      brick.spawn(x, 0.4, z, 10, { speed: 2.6, up: 3.6, size: 0.13, life: 0.9 });
      for (let k = 0; k < 3; k++) smoke.spawn({ x: x + (rnd() - 0.5) * 0.3, y: 0.4, z: z + (rnd() - 0.5) * 0.3, vx: DX[dir] * 0.5, vy: 0.9 + rnd() * 0.5, vz: DZ[dir] * 0.5, s0: 0.35, s1: 1.3, life: 0.8, a0: 0.5, r0: 0.55, g0: 0.42, b0: 0.34 });
      api.sparks(x, z, dir, 5);
    },
    steelHit(x, z, dir, broken) {
      api.sparks(x, z, dir, broken ? 14 : 8);
      if (broken) { steel.spawn(x, 0.35, z, 12, { speed: 3, up: 4, size: 0.12, life: 1 }); glow.spawn({ x, y: 0.4, z, vx: 0, vy: 0.5, vz: 0, s0: 1.2, s1: 2.4, life: 0.25, a0: 0.9, r0: 1, g0: 0.85, b0: 0.5 }); }
    },
    iceBreak(x, z) {
      ice.spawn(x, 0.2, z, 16, { speed: 2.4, up: 3.2, size: 0.14, life: 1.1 });
      glow.spawn({ x, y: 0.1, z, vx: 0, vy: 0, vz: 0, s0: 0.8, s1: 2.2, life: 0.35, a0: 0.7, r0: 0.75, g0: 0.9, b0: 1 });
      for (let k = 0; k < 4; k++) smoke.spawn({ x: x + (rnd() - 0.5) * 0.6, y: 0.15, z: z + (rnd() - 0.5) * 0.6, vx: (rnd() - 0.5), vy: 0.8, vz: (rnd() - 0.5), s0: 0.3, s1: 1.1, life: 0.9, a0: 0.45, r0: 0.85, g0: 0.92, b0: 1 });
    },
    sparkle(x, z, c) { const [r, g, b] = hex(c); glow.spawn({ x, y: 0.5, z, vx: 0, vy: 0.6, vz: 0, s0: 0.6, s1: 1.6, life: 0.4, a0: 0.9, r0: r, g0: g, b0: b }); api.sparks(x, z, 0, 6, c === 0x9fe8ff ? 'cool' : 'gold'); },
    ring(x, z, c, size = 4, life = 0.45, y = 0.12) { const [r, g, b] = hex(c); ring.spawn({ x, y, z, vx: 0, vy: 0, vz: 0, s0: 0.5, s1: size, life, a0: 1, r0: r, g0: g, b0: b, ease: 'out' }); },
    popup: (text, x, z, color, size) => popups.show(text, x, z, color, size),
    scorch: (x, z, s) => scorch.add(x, z, s),
    dust(x, z, icy) {
      smoke.spawn({ x: x + (rnd() - 0.5) * 0.3, y: 0.1, z: z + (rnd() - 0.5) * 0.3, vx: (rnd() - 0.5) * 0.4, vy: 0.5 + rnd() * 0.4, vz: (rnd() - 0.5) * 0.4, s0: 0.22, s1: icy ? 0.6 : 0.85, life: 0.7, a0: icy ? 0.3 : 0.38, r0: icy ? 0.85 : 0.5, g0: icy ? 0.9 : 0.44, b0: icy ? 1 : 0.36 });
    },
    smokeColumn(x, z) { smoke.spawn({ x: x + (rnd() - 0.5) * 0.3, y: 0.5, z: z + (rnd() - 0.5) * 0.3, vx: (rnd() - 0.5) * 0.3, vy: 1.2 + rnd() * 0.6, vz: (rnd() - 0.5) * 0.3, s0: 0.5, s1: 2.4, life: 1.8, a0: 0.55, r0: 0.18, g0: 0.17, b0: 0.17 }); },
    explode(x, z, big = false) {
      const n = big ? 10 : 6;
      for (let k = 0; k < n; k++) { const a = rnd() * Math.PI * 2, v = 1.5 + rnd() * 2; glow.spawn({ x, y: 0.4 + rnd() * 0.3, z, vx: Math.cos(a) * v, vy: 1 + rnd() * 2, vz: Math.sin(a) * v, drag: 2, s0: 1.1, s1: big ? 3 : 2.2, life: 0.3 + rnd() * 0.2, a0: 1.1, r0: 1, g0: 0.92, b0: 0.55, r1: 0.9, g1: 0.25, b1: 0.05, ease: 'out' }); }
      for (let k = 0; k < (big ? 9 : 4); k++) smoke.spawn({ x: x + (rnd() - 0.5) * 0.6, y: 0.5, z: z + (rnd() - 0.5) * 0.6, vx: (rnd() - 0.5) * 1.2, vy: 1.4 + rnd() * 1.2, vz: (rnd() - 0.5) * 1.2, drag: 1.2, s0: 0.6, s1: big ? 3.2 : 2.4, life: 1.4 + rnd() * 0.9, a0: 0.6, r0: 0.22, g0: 0.2, b0: 0.19 });
      dark.spawn(x, 0.4, z, big ? 16 : 8, { speed: 4, up: 5, size: 0.11, life: 1.3 });
      spark.spawn(x, 0.4, z, big ? 30 : 16, { speed: 6, up: 6, size: 0.06, life: 0.6, gravity: 12 });
      api.ring(x, z, 0xffd090, big ? 5 : 3.6, 0.45);
      scorch.add(x, z, big ? 1.5 : 1.1);
      boom.position.set(x, 1.2, z); boom.intensity = big ? 160 : 70;
    },
    step(dt, cam) {
      for (const c of [brick, steel, ice, dark, spark, cool, gold]) c.step(dt);
      smoke.step(dt, cam); glow.step(dt, cam); ring.step(dt, cam); popups.step(dt);
      boom.intensity *= Math.exp(-dt * 9); muzzleLight.intensity *= Math.exp(-dt * 22);
    },
    clear() { for (const c of [brick, steel, ice, dark, spark, cool, gold, smoke, glow, ring]) c.clear(); popups.clear(); scorch.clear(); boom.intensity = 0; muzzleLight.intensity = 0; },
  };
  return api;
}
