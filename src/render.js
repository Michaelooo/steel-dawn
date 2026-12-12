// Renderer: scene, per-theme lights, composer (half-res bloom + ACES output), entity pools, frame entry.
import * as THREE from './three.js';
import { EffectComposer } from '../vendor/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/postprocessing/OutputPass.js';
import { LEVELS, config } from '../logic.js';
import { LIGHT } from './theme.js';
import { createWorld } from './world.js';
import { createFx } from './fx.js';
import { makeTank, syncTank, disposeTank, dirYaw } from './tank.js';
import { envTex, glowTex, THEMES as SKY } from './textures.js';

const KIND = { basic: { color: 0x8c9159, accent: 0xe0d6a8 }, fast: { color: 0xb08a4a, accent: 0xffd166 }, heavy: { color: 0x5c6068, accent: 0xff6a4a } };
const PLAYER = { color: 0xd9b23c, accent: 0xfff1c0 };
export const ITEM_COLOR = { helmet: 0x6fd8ff, star: 0xffd166, grenade: 0xff6a3a, timer: 0xa0f0ff, shovel: 0xe0b070, tank: 0x9fe86a, chains: 0xd0d8e6, drill: 0xffb060, flare: 0xffffff };
export const ITEM_LABEL = { helmet: '护盾', star: '升级', grenade: '清场', timer: '冻结', shovel: '加固基地', tank: '加命', chains: '防滑链', drill: '钻地弹', flare: '照明弹' };

function labelSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.font = '800 36px "PingFang SC", "Hiragino Sans GB", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,.9)'; g.shadowBlur = 10; g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,.8)'; g.strokeText(text, 128, 32); g.fillStyle = color; g.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false })); sp.scale.set(1.7, 0.42, 1); sp.renderOrder = 6; return sp;
}

export function createRender(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.5, 220);
  const composer = new EffectComposer(renderer); composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(640, 360), 0.55, 0.6, 0.85); composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const sun = new THREE.DirectionalLight(0xffc48a, 3.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 60 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0x9fb8ff, 0x5a3a28, 1); scene.add(hemi);
  const rim = new THREE.DirectionalLight(0x5f9bff, 1.2); scene.add(rim);
  const world = createWorld(scene), fx = createFx(scene);
  const enemies = new Map(), items = new Map(), bullets = new Map(), rpos = new Map(), bulletGeo = new THREE.CapsuleGeometry(0.06, 0.26, 4, 8).rotateX(Math.PI / 2), glow = glowTex();
  let playerG = null, lastLevel = -1, env = null, time = 0, dustT = 0;

  function applyTheme(name) {
    const L = LIGHT[name], sky = envTex(SKY[name]);
    if (env) env.dispose(); env = sky;
    scene.background = sky; scene.environment = sky; scene.backgroundIntensity = 0.9; scene.environmentIntensity = L.env;
    scene.fog = new THREE.Fog(L.fog[0], L.fog[1], L.fog[2]);
    sun.color.setHex(L.sun.color); sun.position.set(...L.sun.pos); sun.intensity = L.sun.intensity;
    hemi.color.setHex(L.hemi.sky); hemi.groundColor.setHex(L.hemi.ground); hemi.intensity = L.hemi.intensity;
    rim.color.setHex(L.rim.color); rim.position.set(...L.rim.pos); rim.intensity = L.rim.intensity;
    renderer.toneMappingExposure = L.exposure; bloom.strength = L.bloom[0]; bloom.radius = L.bloom[1]; bloom.threshold = L.bloom[2];
  }
  function clearEntities() {
    for (const g of enemies.values()) { scene.remove(g); disposeTank(g); } enemies.clear();
    for (const g of items.values()) scene.remove(g); items.clear();
    for (const g of bullets.values()) scene.remove(g); bullets.clear(); rpos.clear();
  }
  function makeItem(kind) {
    const c = ITEM_COLOR[kind], grp = new THREE.Group();
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.26), new THREE.MeshStandardMaterial({ color: c, emissive: new THREE.Color(c), emissiveIntensity: 1.4, roughness: 0.3, metalness: 0.4 })); core.castShadow = true; grp.add(core);
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x202428, emissive: new THREE.Color(c), emissiveIntensity: 0.25, roughness: 0.5, metalness: 0.8 })); grp.add(shell);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.8 })); sp.scale.setScalar(1.6); grp.add(sp);
    const label = labelSprite(ITEM_LABEL[kind] || kind, '#' + new THREE.Color(c).getHexString()); label.position.y = 1.1; grp.add(label);
    grp.userData = { core, shell, label }; return grp;
  }
  function setLevel(state) {
    lastLevel = state.level; clearEntities(); fx.clear();
    const def = LEVELS[state.level]; world.build(state, def); applyTheme(def.theme);
    if (!playerG) { playerG = makeTank(PLAYER.color, PLAYER.accent, { lamp: true }); scene.add(playerG); }
    rpos.set('P', { x: state.player.x, z: state.player.z });
  }
  function smooth(key, t, dt, rate) {
    let r = rpos.get(key);
    if (!r || Math.hypot(r.x - t.x, r.z - t.z) > 1.5) { r = { x: t.x, z: t.z }; rpos.set(key, r); } else { const k = Math.min(1, dt * rate); r.x += (t.x - r.x) * k; r.z += (t.z - r.z) * k; }
    return r;
  }

  // v: { dt, rdt, time }. Called once per animation frame with the current logic state.
  function frame(state, v) {
    const def = LEVELS[state.level], L = LIGHT[def.theme]; time = v.time;
    if (state.level !== lastLevel) setLevel(state);
    const night = L.lamp === 1, lampOn = state.player.lampT > 0, lk = Math.min(1, v.dt * 3), flash = state.flashT > 0 ? Math.min(1, state.flashT / 6) : 0;
    hemi.intensity += ((night ? (lampOn ? 1.7 : L.hemi.intensity) : L.hemi.intensity) - hemi.intensity) * lk;
    sun.intensity += ((night ? (lampOn ? 1.6 : L.sun.intensity) : L.sun.intensity) - sun.intensity) * lk;
    scene.fog.near += ((night ? (lampOn ? 36 : L.fog[1]) : L.fog[1]) - scene.fog.near) * lk; scene.fog.far += ((night ? (lampOn ? 90 : L.fog[2]) : L.fog[2]) - scene.fog.far) * lk;
    renderer.toneMappingExposure = L.exposure + flash * 0.6;
    world.update(v.dt, time, state); world.setBase(state.base.alive);
    if (!state.base.alive && Math.random() < v.dt * 5) fx.smokeColumn(0, 6);
    const frozen = state.freezeT > 0, icy = def.theme === 'ice', common = { dt: v.dt, time, frozen, night, config };
    // player
    const p = state.player, pr = smooth('P', p, v.dt, 22);
    syncTank(playerG, { ...p, x: pr.x, z: pr.z }, { ...common, player: true, lampT: p.lampT, speed: config.playerSpeed });
    if (p.alive && p.moving && (dustT += v.dt) > 0.07) { const yaw = dirYaw(p.dir); fx.dust(pr.x + Math.sin(yaw) * 0.55, pr.z + Math.cos(yaw) * 0.55, icy); }
    // enemies
    for (const e of state.enemies) {
      let g = enemies.get(e.id);
      if (!e.alive) { if (g) { scene.remove(g); disposeTank(g); enemies.delete(e.id); rpos.delete('e' + e.id); } continue; }
      if (!g) { g = makeTank(KIND[e.kind].color, KIND[e.kind].accent); scene.add(g); enemies.set(e.id, g); }
      const er = smooth('e' + e.id, e, v.dt, 22);
      syncTank(g, { ...e, x: er.x, z: er.z }, { ...common, speed: e.speed });
      if (e.moving && e.spawnT <= 0 && dustT > 0.07) { const yaw = dirYaw(e.dir); fx.dust(er.x + Math.sin(yaw) * 0.55, er.z + Math.cos(yaw) * 0.55, icy); }
    }
    if (dustT > 0.07) dustT = 0;
    // bullets
    for (const b of state.bullets) {
      let g = bullets.get(b.id);
      if (!g) {
        const c = b.drill ? 0xffa040 : b.fromPlayer ? 0xfff0a0 : 0xff6040;
        g = new THREE.Mesh(bulletGeo, new THREE.MeshBasicMaterial({ color: c })); const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); s.scale.setScalar(b.drill ? 1.1 : 0.75); g.add(s); g.position.y = 0.45;
        scene.add(g); bullets.set(b.id, g);
      }
      g.position.x += (b.x - g.position.x) * Math.min(1, v.dt * 40); g.position.z += (b.z - g.position.z) * Math.min(1, v.dt * 40); g.rotation.y = dirYaw(b.dir);
    }
    for (const [id, g] of bullets) if (!state.bullets.some(b => b.id === id)) { scene.remove(g); bullets.delete(id); }
    // items
    for (const it of state.items) {
      let g = items.get(it.id);
      if (!g) { g = makeItem(it.kind); g.position.set(it.x, 0, it.z); scene.add(g); items.set(it.id, g); }
      const u = g.userData; u.core.rotation.y = time * 2.2; u.core.rotation.x = time * 1.1; u.shell.rotation.y = -time * 1.3;
      u.core.position.y = u.shell.position.y = 0.6 + Math.sin(time * 3 + it.id) * 0.08; u.label.position.y = 1.15 + Math.sin(time * 3 + it.id) * 0.06;
      g.visible = it.ttl > 90 || Math.floor(it.ttl / 6) % 2 === 0;
    }
    for (const [id, g] of items) if (!state.items.some(i => i.id === id)) { scene.remove(g); items.delete(id); }
    if (frozen && Math.random() < v.dt * 10) for (const e of state.enemies) if (e.alive) fx.sparkle(e.x + (Math.random() - 0.5) * 0.8, e.z + (Math.random() - 0.5) * 0.8, 0x9fe8ff);
  }

  function resize(w, h) { renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function render(rdt) { fx.step(rdt, camera); composer.render(rdt); }
  function warm(state) { setLevel(state); camera.position.set(0, 20, 14); camera.lookAt(0, 0, 0); renderer.compile(scene, camera); composer.render(0.016); }

  return { renderer, scene, camera, fx, world, resize, frame, render, warm, setLevel, applyTheme, get time() { return time; } };
}
