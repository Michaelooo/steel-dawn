// 《钢铁黎明》 client: fixed-step loop, input (keyboard + key HUD on desktop, floating joystick + breech fire key on touch, portrait or landscape), HUD, events → fx + audio, test hook.
// Rules live in logic.js (deterministic, 30 Hz); 2D rendering in src/render2d.js (fixed camera, whole arena on screen); sound in src/audio.js.
import * as L from './logic.js';
import { createRender2D, computeLayout, ITEM_COLOR, ITEM_LABEL, KEY_GUTTER, KEY_BAND } from './src/render2d.js';
import { createAudio } from './src/audio.js';

const $ = id => document.getElementById(id);
const canvas = $('game'), ui = { card: $('card'), title: $('card-title'), sub: $('card-sub'), btn: $('start'), stages: $('stages'), mute: $('mute'), hud: $('hud'), stage: $('stage'), stageName: $('stage-name'), stageSub: $('stage-sub'), foes: $('foes'), lives: $('lives'), score: $('score'), power: $('power'), buffs: $('buffs'), toast: $('toast'), vignette: $('vignette'), pad: $('pad'), zone: $('stickZone'), stick: $('stick'), hl: document.querySelector('#stick .hl'), dirs: [...document.querySelectorAll('#stick .dir')], fire: $('fire'), pause: $('pause'), keys: $('keys'), kcaps: [...document.querySelectorAll('#keys .move .kcap')], space: $('space'), kpause: $('kpause'), krestart: $('krestart'), kmute: $('kmute') };
const params = new URLSearchParams(location.search), ctx = { tick: 0, now: 0 }, id = 'player-1';
let state = L.setup(ctx, [id]), running = false, paused = false, lastEvent = 0, fps = 0, hitStop = 0, clearAt = 0, muted = false, phase = 'loading', lastFoes = -1, lastLives = -1, lastScore = -1, lastInput = '', extInput = null, extPad = null, extUntil = 0, time = 0, terrDirty = false, spent = false;
const R = createRender2D(canvas), audio = createAudio();
if (params.has('debug')) window.__sd = { R, layout: () => R.layout(), hud: () => setHud() };
// Screen-relative directions: 0 up, 1 right, 2 down, 3 left — the camera never turns, so they are world directions too.
const KEYVEC = { KeyW: 0, ArrowUp: 0, KeyD: 1, ArrowRight: 1, KeyS: 2, ArrowDown: 2, KeyA: 3, ArrowLeft: 3 };
const keys = new Set(), dirStack = [], pad = { dir: null, fire: false, firePointer: null };
// Joystick (王者荣耀 style): the ring appears where the thumb lands on the left half, the knob follows the thumb and drags the ring along when
// it passes the rim; the knob angle snaps to the four lanes. x/y = ring centre (CSS px), kx/ky = knob offset from the centre.
const stick = { x: 0, y: 0, kx: 0, ky: 0, pointer: null, live: false }, home = { x: 0, y: 0 };
let stickR = 66, knobMax = 28;   // ring radius and how far the knob centre travels (set by applyLayout)
// Touch UI (joystick + fire key) on coarse-pointer devices; desktop gets the keyboard key HUD. ?touch forces the pad, ?keys forces the key HUD;
// a touch on a desktop-mode screen switches to the pad on the spot (touch laptops), a keyboard keeps working in touch mode.
const forceKeys = params.has('keys');
let touchUI = params.has('touch') || (!forceKeys && matchMedia('(pointer: coarse)').matches);
const now = () => performance.now();

// ---------- helpers ----------
function consume() { for (const e of state.events) if (e.id > lastEvent) { lastEvent = e.id; onEvent(e); } if (terrDirty) { terrDirty = false; R.syncTerrain(); } }
function send(a) { ctx.now = ctx.tick * 1000 / L.meta.tickRate; if (L.validateAction(state, id, a, ctx)) { state = L.applyAction(state, id, a, ctx); consume(); return true; } return false; }
function resetFx() { hitStop = 0; clearAt = 0; lastFoes = -1; lastLives = -1; lastScore = -1; lastInput = ''; }
let toastT = 0;
function toast(text, ms = 1800) { ui.toast.textContent = text; ui.toast.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => ui.toast.classList.remove('show'), ms); }
let flashT = 0;
function flash(kind) { ui.vignette.dataset.kind = kind; ui.vignette.classList.add('on'); clearTimeout(flashT); flashT = setTimeout(() => ui.vignette.classList.remove('on'), 380); }
// Every player shot replays the launch animation on the fire key (shell leaves the breech, muzzle burst, shock wave, plate recoil) and on the Space bar.
let shotT = 0;
function firePulse() { for (const el of [ui.fire, ui.space]) { el.classList.remove('shot'); void el.offsetWidth; el.classList.add('shot'); } clearTimeout(shotT); shotT = setTimeout(() => { ui.fire.classList.remove('shot'); ui.space.classList.remove('shot'); }, 420); }
function pulseKey(el) { el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 160); }

// ---------- events from the rules ----------
function onEvent(e) {
  const cfg = L.config;
  switch (e.kind) {
    case 'level': onLevel(); break;
    case 'fire': R.fx.muzzle(e.x, e.z, e.dir, e.player && state.player.power >= 1); if (e.player) { firePulse(); audio.fire(); } else audio.enemyFire(); break;
    case 'spark': R.fx.sparks(e.x, e.z, e.dir, e.steel ? 7 : 3); if (e.steel) audio.steel(false); break;
    case 'brick': R.fx.brickHit(e.x, e.z, e.dir); audio.brick(); terrDirty = true; break;
    case 'steelBreak': R.fx.steelHit(e.x, e.z, e.dir, true); audio.steel(true); terrDirty = true; break;
    case 'hit': R.fx.armourHit(e.x, e.z); audio.hit(); break;
    case 'kill': R.fx.explode(e.x, e.z, e.unit === 'heavy'); R.fx.popup(`+${e.score}`, e.x, e.z, '#ffd166'); hitStop = Math.max(hitStop, cfg.hitStopKill); if (e.unit === 'heavy') flash('hit'); audio.boom(e.unit === 'heavy'); if (e.why === 'sink') R.fx.iceBreak(e.x, e.z); lastFoes = -1; break;
    case 'playerHit': R.fx.explode(e.x, e.z, true); flash('red'); hitStop = Math.max(hitStop, cfg.hitStopDeath); audio.boom(true); lastLives = -1; break;
    case 'baseDown': R.fx.explode(0, 6, true); R.fx.ring(0, 6, '#ffa050', 7, 0.7); hitStop = Math.max(hitStop, cfg.hitStopBase); flash('red'); audio.boom(true); break;
    case 'stageClear': clearAt = now(); audio.stageClear(); toast(`第 ${e.level + 1} 关 完成`, 1600); if (e.level + 1 < L.LEVELS.length) setTimeout(showClearCard, 1500); break;
    case 'win': flash('gold'); audio.win(); setTimeout(() => showCard('胜利', [`四关全部通关 · 得分 ${state.score}`, '军旗守住了，训练场、冰湖、要塞、夜战全部拿下。'], '再玩一次', true, true), 1700); break;
    case 'loss': setTimeout(() => showCard(state.reason === 'base' ? '军旗被毁了' : '命用完了', [`第 ${state.level + 1} 关 · 得分 ${state.score}`, state.reason === 'base' ? '别让敌军贴近军旗：优先打掉冲向底部的坦克。' : '利用砖墙做掩护，别在开阔地和重装对射。'], '重试本关', false, true), 1100); audio.lose(); break;
    case 'item': R.fx.ring(e.x, e.z, ITEM_COLOR[e.item], 2.4, 0.5); R.fx.sparkle(e.x, e.z, ITEM_COLOR[e.item]); audio.item(); break;
    case 'pickup': R.fx.ring(e.x, e.z, ITEM_COLOR[e.item], 3.4, 0.5); R.fx.popup(ITEM_LABEL[e.item] || '', e.x, e.z, '#ffffff', 32); audio.pickup(); lastLives = -1; break;
    case 'freeze': flash('blue'); audio.freeze(); break;
    case 'flare': flash('white'); audio.flare(); break;
    case 'respawn': R.fx.ring(e.x, e.z, '#6fd8ff', 2.6, 0.5); audio.respawn(); lastLives = -1; break;
    case 'spawn': R.fx.ring(e.x, e.z, '#ff5040', 2.2, 0.5); audio.spawn(); break;
    case 'shieldHit': R.fx.sparks(e.x, e.z, 0, 10, 'cool'); audio.shield(); break;
    // 'ice' / 'refreeze' carry floor-cell indices, not world units (the arena origin is cell 6,6)
    case 'ice': R.fx.iceBreak(e.cx - 6, e.cz - 6); audio.ice(); terrDirty = true; break;
    case 'refreeze': R.fx.sparkle(e.cx - 6, e.cz - 6, '#bfefff'); audio.refreeze(); terrDirty = true; break;
    case 'walls': if (e.steel) { for (const [cx, cz] of [[5, 11], [6, 11], [7, 11], [5, 12], [7, 12]]) R.fx.sparkle(cx - 6, cz - 6, '#d0d8e6'); audio.clank(); } terrDirty = true; break;
  }
}
function onLevel() { const def = L.LEVELS[state.level]; audio.setTheme(def.theme); R.setLevel(state); lastFoes = -1; lastLives = -1; lastScore = -1; setHud(); if (running) toast(`第 ${state.level + 1} 关 · ${def.name}`, 2200); }

// ---------- HUD ----------
function setHud() {
  const def = L.LEVELS[state.level];
  ui.stageName.textContent = `第 ${state.level + 1} 关 · ${def.name}`; ui.stageSub.textContent = def.caption;
  if (lastFoes !== state.killed || ui.foes.childElementCount !== state.roster.length) { lastFoes = state.killed; ui.foes.innerHTML = '<i></i>'.repeat(state.roster.length); [...ui.foes.children].forEach((el, i) => el.classList.toggle('dead', i < state.killed)); }
  if (lastLives !== state.lives) { lastLives = state.lives; ui.lives.textContent = `命 ×${state.lives}`; ui.lives.classList.toggle('low', state.lives <= 1); }
  if (lastScore !== state.score) { lastScore = state.score; ui.score.textContent = String(state.score).padStart(6, '0'); }
  ui.power.textContent = state.player.power > 0 ? `火力 ${state.player.power + 1} 级` : '';
}
function updateBuffs() {
  const p = state.player, s = t => `${Math.ceil(t / L.meta.tickRate)}s`, b = [];
  if (p.shieldT > 0) b.push(`护盾 ${s(p.shieldT)}`); if (p.chainsT > 0) b.push(`防滑链 ${s(p.chainsT)}`); if (p.drillT > 0) b.push(`钻地弹 ${s(p.drillT)}`); if (p.lampT > 0) b.push(`照明弹 ${s(p.lampT)}`);
  if (state.freezeT > 0) b.push(`敌军冻结 ${s(state.freezeT)}`); if (state.shovelT > 0) b.push(`基地加固 ${s(state.shovelT)}`);
  ui.buffs.innerHTML = b.map(x => `<span>${x}</span>`).join('');
  ui.vignette.classList.toggle('freeze', state.freezeT > 0);
}

// ---------- cards / pause ----------
// `stages` shows the level picker (intro / loss / win cards; the pause and stage-clear cards keep their single action)
function showCard(title, lines, btnLabel, win = false, stages = false) { ui.title.textContent = title; ui.sub.innerHTML = lines.map(s => `<span>${s}</span>`).join(''); ui.btn.textContent = btnLabel; ui.card.classList.toggle('win', win); ui.stages.hidden = !stages; if (stages) for (const b of stageBtns) b.classList.toggle('cur', +b.dataset.level === state.level + 1); ui.card.hidden = false; }
function showClearCard() { if (!state.stageClear || state.result || !running) return; const nxt = L.LEVELS[state.level + 1]; showCard(`第 ${state.level + 1} 关 完成`, [`得分 ${state.score} · 剩余命 ×${state.lives}`, `下一关：${nxt.name} — ${nxt.tip}`], '下一关', true); }
function togglePause(force) {
  const next = typeof force === 'boolean' ? force : !paused; if (next === paused) return;
  paused = next; keys.clear(); dirStack.length = 0; releaseStick(); pad.dir = null; pad.fire = false; extPad = null; extInput = null; stick.live = false; syncPadUi(); syncKeys(null, false); audio.suspend(paused);
  ui.pause.textContent = paused ? '▶︎' : 'Ⅱ'; ui.pause.setAttribute('aria-label', paused ? '继续' : '暂停');
  if (paused) showCard('已暂停', [touchUI ? '点「继续」回到战斗。' : '按 P / Esc 或点「继续」回到战斗。'], '继续'); else { ui.card.hidden = true; acc = 0; toast('继续战斗', 900); }
  audio.ui();
}
function begin() {
  audio.unlock();
  if (!running) { running = true; ui.card.hidden = true; document.body.classList.add('playing'); setHud(); const def = L.LEVELS[state.level]; toast(`第 ${state.level + 1} 关 · ${def.name}`, 2200); return; }
  if (paused) return togglePause(false);
  if (state.result) { send({ type: state.result === 'win' ? 'restartAll' : 'restart' }); resetFx(); ui.card.hidden = true; return; }
  if (state.stageClear) { send({ type: 'next' }); resetFx(); ui.card.hidden = true; }
}

// ---------- input ----------
// Joystick mapping: dead zone at the centre, then the knob angle picks the nearest of the four lane centres; the current lane keeps a
// 10° band past the 45° boundary so a thumb circling near a boundary does not flip between two directions.
const HYST = 10 * Math.PI / 180, CENTRE = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
function stickDir(dx, dy, prev, r = 66) {
  if (Math.hypot(dx, dy) < r * 0.14) return null;
  const a = Math.atan2(dy, dx), dist = d => { const v = Math.abs(a - CENTRE[d]) % 6.2832; return v > Math.PI ? 6.2832 - v : v; };
  if (prev !== null && dist(prev) < Math.PI / 4 + HYST) return prev;
  let best = 0; for (let d = 1; d < 4; d++) if (dist(d) < dist(best)) best = d;
  return best;
}
function placeStick() {
  ui.stick.style.transform = `translate3d(${stick.x}px,${stick.y}px,0)`;
  ui.stick.style.setProperty('--kx', `${stick.kx}px`); ui.stick.style.setProperty('--ky', `${stick.ky}px`);
  ui.stick.classList.toggle('live', stick.live);
}
// Chevron + glow for the current lane; without a thumb on the ring (external pad actions) the knob poses at the rim.
function syncPadUi(dir = pad.dir) {
  for (const d of ui.dirs) d.classList.toggle('on', +d.dataset.dir === dir);
  ui.stick.classList.toggle('has-dir', dir !== null);
  ui.hl.style.transform = dir === null ? '' : `rotate(${dir * 90}deg)`;
  if (!stick.live) { const k = knobMax * 0.72; stick.x = home.x; stick.y = home.y; stick.kx = dir === null ? 0 : [0, k, 0, -k][dir]; stick.ky = dir === null ? 0 : [-k, 0, k, 0][dir]; placeStick(); }
  ui.fire.classList.toggle('on', pad.fire);
}
function computeInput() {
  if (paused) return;
  let dir = pad.dir, fire = pad.fire;
  if (dirStack.length) dir = KEYVEC[dirStack[dirStack.length - 1]];
  fire = fire || keys.has('Space') || keys.has('KeyJ') || keys.has('KeyK');
  if (extInput) { if (time < extUntil) return; extInput = null; }   // an external input (sendAction) holds the controls for a while
  if (extPad) { if (time < extUntil) { dir = extPad.dir; fire = extPad.fire; } else { extPad = null; if (stick.pointer === null) stick.live = false; syncPadUi(); } }
  const key = `${dir}|${fire}`;
  if (key !== lastInput) { lastInput = key; send({ type: 'input', dir, fire }); syncKeys(dir, fire); }
}
// Desktop key HUD: the WASD keycap of the current lane (arrows light the matching key) and the Space bar while fire is held.
function syncKeys(dir, fire) {
  for (const k of ui.kcaps) k.classList.toggle('on', +k.dataset.dir === dir);
  ui.space.classList.toggle('on', !!fire);
}
function restart() { if (running && !state.stageClear && !state.result) { pulseKey(ui.krestart); send({ type: 'restart' }); resetFx(); ui.card.hidden = true; } }
function enableTouch() { if (touchUI || forceKeys) return; touchUI = true; document.body.classList.add('touch'); applyLayout(); }
addEventListener('keydown', e => {
  if (e.code in KEYVEC || e.code === 'Space') e.preventDefault();   // `in`, not a truthiness test: lane 0 (W / ↑) is falsy
  if (e.repeat) return;
  if (e.code === 'KeyP' || e.code === 'Escape') { if (running && !state.result) { pulseKey(ui.kpause); togglePause(); } return; }
  const cardUp = () => !running || paused || !!state.result || !!state.stageClear;
  if (e.code === 'Enter' || (e.code === 'Space' && (!running || paused))) { if (cardUp()) return begin(); }
  const pick = /^(?:Digit|Numpad)([1-4])$/.exec(e.code); if (pick && (!running || !!state.result)) return startAt(+pick[1]);
  if (paused) return;
  if (e.code in KEYVEC) { keys.add(e.code); const i = dirStack.indexOf(e.code); if (i >= 0) dirStack.splice(i, 1); dirStack.push(e.code); audio.unlock(); }
  if (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK') { keys.add(e.code); audio.unlock(); }
  if (e.code === 'KeyR') restart();
  if (e.code === 'KeyM') { pulseKey(ui.kmute); toggleMute(); }
});
addEventListener('keyup', e => { keys.delete(e.code); const i = dirStack.indexOf(e.code); if (i >= 0) dirStack.splice(i, 1); });
addEventListener('blur', () => { keys.clear(); dirStack.length = 0; pad.fire = false; releaseStick(); syncPadUi(); syncKeys(null, false); });
addEventListener('pointerdown', e => { audio.unlock(); if (e.pointerType === 'touch') enableTouch(); }, { passive: true });
canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') enableTouch(); if (!running) return begin(); if (paused) togglePause(false); });
function setPadDir(dir) { if (dir === pad.dir) return; pad.dir = dir; if (dir !== null && navigator.vibrate) navigator.vibrate(8); syncPadUi(); }
function releaseStick() { if (stick.pointer === null) return; stick.pointer = null; stick.live = false; stick.x = home.x; stick.y = home.y; stick.kx = stick.ky = 0; pad.dir = null; syncPadUi(); placeStick(); }
// Touch anywhere on the left half (below the HUD) plants the ring under the thumb; dragging past the rim pulls the ring along.
ui.zone.addEventListener('pointerdown', e => {
  e.preventDefault(); audio.unlock(); if (!running) return begin(); if (paused) return togglePause(false); enableTouch();
  stick.pointer = e.pointerId; stick.live = true;
  stick.x = Math.min(innerWidth - stickR - 4, Math.max(stickR + 4, e.clientX)); stick.y = Math.min(innerHeight - stickR - 4, Math.max(stickR + 4, e.clientY)); stick.kx = stick.ky = 0;
  try { ui.zone.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  pad.dir = null; syncPadUi(); placeStick();
});
ui.zone.addEventListener('pointermove', e => {
  if (e.pointerId !== stick.pointer) return;
  let dx = e.clientX - stick.x, dy = e.clientY - stick.y; const d = Math.hypot(dx, dy), lim = stickR * 1.1;
  if (d > lim) { const k = (d - lim) / d; stick.x += dx * k; stick.y += dy * k; dx = e.clientX - stick.x; dy = e.clientY - stick.y; }
  stick.kx = dx * knobMax / lim; stick.ky = dy * knobMax / lim;
  setPadDir(stickDir(dx, dy, pad.dir, stickR)); placeStick();
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) ui.zone.addEventListener(ev, releaseStick);
ui.fire.addEventListener('pointerdown', e => {
  e.preventDefault(); e.stopPropagation(); audio.unlock(); if (!running) return; if (paused) return togglePause(false); enableTouch();
  pad.fire = true; pad.firePointer = e.pointerId; syncPadUi(); try { ui.fire.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
});
// Live key-HUD state (keyboard stack + pointer-held fire), so a mouse click on the Space bar does not blank a held WASD key.
const keyState = () => [dirStack.length ? KEYVEC[dirStack[dirStack.length - 1]] : pad.dir, pad.fire || keys.has('Space') || keys.has('KeyJ') || keys.has('KeyK')];
const fireEnd = e => { if (pad.firePointer !== null && e.pointerId !== pad.firePointer) return; pad.firePointer = null; pad.fire = false; syncPadUi(); syncKeys(...keyState()); };
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) ui.fire.addEventListener(ev, fireEnd);
ui.pause.addEventListener('click', () => { audio.unlock(); if (running && !state.result) togglePause(); });
ui.pad.addEventListener('contextmenu', e => e.preventDefault());
// Desktop key HUD: the Space bar and the legend keycaps are real buttons, so a mouse / trackpad can drive them too.
ui.space.addEventListener('pointerdown', e => { e.preventDefault(); audio.unlock(); if (!running) return; if (paused) return togglePause(false); pad.fire = true; pad.firePointer = e.pointerId; syncPadUi(); syncKeys(...keyState()); try { ui.space.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) ui.space.addEventListener(ev, fireEnd);
ui.kpause.addEventListener('click', () => { audio.unlock(); if (running && !state.result) togglePause(); });
ui.krestart.addEventListener('click', () => { audio.unlock(); restart(); });
ui.kmute.addEventListener('click', () => { audio.unlock(); toggleMute(); });
function toggleMute() { muted = !muted; audio.setMuted(muted); ui.mute.textContent = muted ? '声音 关' : '声音 开'; ui.mute.classList.toggle('off', muted); ui.kmute.classList.toggle('off', muted); }
ui.mute.addEventListener('click', toggleMute); ui.btn.addEventListener('click', begin);
// Pausing when the tab goes hidden keeps the fixed-step loop from piling up ticks behind the user's back.
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (running && !state.result && !state.stageClear) togglePause(true); else audio.suspend(true); } else if (!paused) audio.suspend(false); });

// ---------- layout (arena + gamepad sizes, portrait or landscape) ----------
function applyLayout() {
  const v = computeLayout(innerWidth, innerHeight, touchUI), r = document.documentElement.style;
  stickR = v.stick / 2; knobMax = v.stick * 0.2; home.x = v.sx; home.y = v.sy;
  r.setProperty('--stick', `${v.stick}px`); r.setProperty('--knob', `${Math.round(v.stick * 0.44)}px`); r.setProperty('--fire', `${v.fire}px`); r.setProperty('--space', `${v.space}px`); r.setProperty('--khug', `${v.keys === 'bottom' ? Math.round(Math.max(18, (innerWidth - v.size) / 2)) : 18}px`); r.setProperty('--pad-top', `${v.padTop}px`); r.setProperty('--pad-h', `${v.padH}px`); r.setProperty('--arena', `${v.size}px`);
  document.documentElement.dataset.orientation = v.landscape ? 'landscape' : 'portrait';
  if (!stick.live) { stick.x = home.x; stick.y = home.y; }
  placeStick();
  R.resize(innerWidth, innerHeight, touchUI);
}
let layoutQueued = false;
function queueLayout() { if (layoutQueued) return; layoutQueued = true; requestAnimationFrame(() => { layoutQueued = false; applyLayout(); }); }
addEventListener('resize', queueLayout); addEventListener('orientationchange', queueLayout);
if (window.visualViewport) visualViewport.addEventListener('resize', queueLayout);

// ---------- boot ----------
if (touchUI) document.body.classList.add('touch');
// The boot card names only the controls this screen has: keys on desktop, the joystick + fire key on touch.
// Level picker: one chip per stage on the intro / loss / win cards (keys 1–4 on desktop); a pick starts a fresh run from that stage.
const stageBtns = L.LEVELS.map((Lv, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'stage'; b.dataset.level = String(i + 1); b.innerHTML = `<b>${i + 1}</b><small>${Lv.name}</small>`; b.setAttribute('aria-label', `从第 ${i + 1} 关 ${Lv.name} 开始`); b.addEventListener('click', () => startAt(i + 1)); ui.stages.appendChild(b); return b; });
function startAt(level) { if (!(level >= 1 && level <= L.LEVELS.length)) return; audio.unlock(); state.score = 0; goto(level); toast(`第 ${level} 关 · ${L.LEVELS[level - 1].name}`, 2200); }
showCard('钢铁黎明', touchUI ? ['童年坦克大战：守住军旗，每关消灭 20 辆敌军。', '手机：左半屏按住拖动转向 · 右下开火键按住连发', '开火键上方是暂停键 · 横屏竖屏都可以', '点下方关卡直接开局'] : ['童年坦克大战：守住军旗，每关消灭 20 辆敌军。', '键盘：WASD / 方向键移动 · 空格开火（按住连发）', 'P 暂停 · R 重来 · M 静音 · Enter 开始 · 1–4 选关'], '开始战斗', false, true);
applyLayout(); R.warm(state);
if (params.has('autostart')) begin();
if (params.has('level')) goto(+params.get('level') || 1);

// ---------- loop ----------
const step = 1000 / L.meta.tickRate; let acc = 0, last = now(), frames = 0, fpsT = last;
function frameLoop(t) {
  requestAnimationFrame(frameLoop);
  const rdt = Math.min(0.05, Math.max(0, (t - last) / 1000)); last = t; frames++; if (t - fpsT > 1000) { fps = frames; frames = 0; fpsT = t; }
  const active = running && !paused && !state.result;
  computeInput();
  // Fire key shows the breech state: spent while the player's shells (1, or 2 with the star) are all in the air.
  const maxShots = state.player.power >= 2 ? 2 : 1, inAir = state.bullets.reduce((n, b) => n + (b.fromPlayer ? 1 : 0), 0), isSpent = active && inAir >= maxShots;
  if (isSpent !== spent) { spent = isSpent; ui.fire.classList.toggle('spent', spent); ui.space.classList.toggle('spent', spent); }
  if (active) {
    time += rdt; acc += rdt * 1000; let n = 0;
    while (acc >= step && n < 3) { acc -= step; n++; if (hitStop > 0) { hitStop--; continue; } ctx.tick++; ctx.now = ctx.tick * 1000 / L.meta.tickRate; if (!state.stageClear) state = L.applyAction(state, null, { type: 'tick' }, ctx); consume(); }
    if (acc > step * 3) acc = step;
    if (state.stageClear && t - clearAt > 6000) { send({ type: 'next' }); resetFx(); ui.card.hidden = true; }
    if (frames % 6 === 0) { setHud(); updateBuffs(); }
    audio.setIntensity(Math.min(1, state.enemies.filter(e => e.alive).length * 0.15 + (state.killed / Math.max(1, state.roster.length) > 0.7 ? 0.4 : 0)));
  }
  R.frame(state, { dt: active ? rdt : 0, rdt, time });
  R.render();
  if (phase === 'loading') { phase = 'ready'; document.documentElement.dataset.phase = 'ready'; }
}
requestAnimationFrame(frameLoop);

// ---------- test hook (read by openmotion_game_playtest / capture_cover) ----------
function goto(level) { if (!running) begin(); if (paused) togglePause(false); state.level = Math.min(L.LEVELS.length - 1, Math.max(0, level - 1)); state = L.applyAction(state, id, { type: 'restart' }, ctx); resetFx(); consume(); ui.card.hidden = true; }
window.__omGame = {
  getState: () => ({ ...state, phase: running ? state.phase : phase === 'loading' ? 'loading' : 'ready', rules: L.config }),
  getStats: () => { const v = R.layout(); return { fps, tick: state.tick, level: state.level + 1, score: state.score, lives: state.lives, killed: state.killed, of: state.roster.length, onField: state.enemies.filter(e => e.alive).length, entities: state.enemies.length + state.bullets.length + state.items.length, view: { mode: '2d', orientation: v.landscape ? 'landscape' : 'portrait', cell: +v.cell.toFixed(2), arena: +v.size.toFixed(1), keys: v.keys }, paused, hitStop, card: ui.card.hidden ? null : ui.title.textContent, touchUI, stageClear: !!state.stageClear, pad: { dir: pad.dir, fire: pad.fire, stick: stick.pointer !== null }, keys: { dir: dirStack.length ? KEYVEC[dirStack[dirStack.length - 1]] : null, fire: keys.has('Space') || keys.has('KeyJ') || keys.has('KeyK') } }; },
  sendAction: a => {
    if (a?.type === 'goto') return goto(a.level);
    if (a?.type === 'pause') return togglePause(typeof a.force === 'boolean' ? a.force : undefined);
    if (!running) begin();
    if (a?.type === 'pad') { if (paused) togglePause(false); extInput = null; extPad = { dir: a.dir === undefined || a.dir === null ? null : a.dir, fire: !!a.fire }; extUntil = time + (a.hold ?? 1); if (stick.pointer === null) stick.live = true; syncPadUi(extPad.dir); return; }
    if (a?.type === 'input') { extPad = null; extInput = a; extUntil = time + (a.hold ?? 1); return; }
    send(a);
  },
  runSelfTests: () => runSelfTests(),
};
function runSelfTests() {
  const Rl = []; const t = (name, ok, detail = '') => Rl.push({ name, ok: !!ok, detail: String(detail) });
  const sim = (policy, level, maxTicks = 4000, full = false) => { const c = { tick: 0, now: 0 }; let s = L.setup(c, [id]); if (level) { s.level = level - 1; s = L.applyAction(s, id, { type: 'restart' }, c); } for (let k = 1; k <= maxTicks && !s.result && (full || !s.stageClear); k++) { c.tick = k; s = L.applyAction(s, id, policy(s), c); s = L.applyAction(s, null, { type: 'tick' }, c); } return s; };
  const full = sim(L.pilot, 0, 8000, true); t('reference pilot clears all 4 levels', full.result === 'win', `tick ${full.tick}, lives ${full.lives}, score ${full.score}`);
  const idle = sim(() => ({ type: 'input', dir: null, fire: false }), 1, 3000); t('idle player loses L1 within 3000 ticks', idle.result === 'loss', `${idle.reason} at tick ${idle.tick}`);
  // terrain invariants on an empty field: the player stands at (0, 2.5) facing north; brick at cell (6,5), water at (6,4), steel at (6,3)
  const c = { tick: 0, now: 0 }; let s = L.setup(c, [id]); s.ter.fill(0); s.queue = []; s.spawnT = 1e9; s.enemies = [];
  const qk = (qx, qz) => qz * 26 + qx; for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) { s.ter[qk(12 + dx, 10 + dz)] = 1; s.ter[qk(12 + dx, 6 + dz)] = 2; s.ter[qk(12 + dx, 8 + dz)] = 3; }
  Object.assign(s.player, { x: 0, z: 2.5, dir: 0 });
  const shots = []; const oneShot = () => { for (let k = 0; k < 14; k++) { s.input = { dir: null, fire: k === 0 }; s = L.applyAction(s, null, { type: 'tick' }, c); } for (const e of s.events) if (!shots.includes(e.id) && (e.kind === 'brick' || e.kind === 'spark' || e.kind === 'steelBreak')) shots.push(e.id); };
  oneShot();
  const brickHalf = s.ter[qk(12, 11)] === 0 && s.ter[qk(13, 11)] === 0 && s.ter[qk(12, 10)] === 1 && s.ter[qk(13, 10)] === 1 && s.ter[qk(12, 8)] === 3 && s.ter[qk(12, 6)] === 2;
  t('one shell removes exactly one brick half-strip', brickHalf, `q(12,11)=${s.ter[qk(12, 11)]} q(12,10)=${s.ter[qk(12, 10)]}`);
  oneShot(); const crossed = s.ter[qk(12, 10)] === 0 && s.ter[qk(13, 10)] === 0 && s.ter[qk(12, 8)] === 3 && s.ter[qk(12, 6)] === 2 && shots.length === 2;
  t('second shell clears the brick; water and steel stay intact', crossed, `events ${shots.length}, q(12,10)=${s.ter[qk(12, 10)]} q(12,6)=${s.ter[qk(12, 6)]}`);
  s.player.drillT = 60; oneShot();
  t('drill rounds punch one half out of steel', s.ter[qk(12, 7)] === 0 && s.ter[qk(13, 7)] === 0 && s.ter[qk(12, 6)] === 2 && s.ter[qk(13, 6)] === 2, `q(12,7)=${s.ter[qk(12, 7)]} q(12,6)=${s.ter[qk(12, 6)]}`);
  const drillEv = s.events.find(e => e.kind === 'steelBreak');   // the real event, reused by the event-shape test below
  // Joystick mapping: four lane sectors, a 10° hysteresis band, dead zone at the centre (offsets in px from the ring centre, ring radius 66)
  const jd = [[0, -60, 0], [60, 0, 1], [0, 60, 2], [-60, 0, 3]].every(([dx, dy, want]) => stickDir(dx, dy, null, 66) === want) && stickDir(50, -40, 0, 66) === 0 && stickDir(60, -40, 0, 66) === 1 && stickDir(-50, 40, 3, 66) === 3 && stickDir(46, 44, null, 66) === 1 && stickDir(5, 5, 0, 66) === null;
  t('joystick mapping: 4 lane sectors, 10° hysteresis, centre dead zone', jd, 'up/right/down/left; (50,-40) stays up, (60,-40) flips to right, (-50,40) stays left, (46,44) is right; |(5,5)| inside the dead zone');
  // layout fit: arena inside the viewport; touch viewports keep the resting joystick ring and the fire key clear of the arena, desktop
  // viewports keep the key HUD (144 px WASD cluster, Space bar + legend) inside the side gutters or in the 128 px band under the arena
  const sizes = [[390, 844, true], [844, 390, true], [1280, 720, false], [768, 1024, true], [1024, 768, true], [568, 320, true], [360, 640, true], [1920, 1080, false], [1366, 768, false], [900, 700, false], [800, 600, false], [600, 900, false]], bad = [];
  for (const [w, h, tc] of sizes) {
    const v = computeLayout(w, h, tc), gutter = (w - v.size) / 2;
    const fit = v.ox >= 0 && v.oy >= v.top - 1 && v.ox + v.size <= w && v.cell >= 8 && (v.landscape ? v.oy + v.size <= h : v.oy + v.size <= v.padTop);
    const touchOk = !tc || (v.landscape ? v.sx + v.stick / 2 + 12 <= gutter && v.sy + v.stick / 2 <= h && v.fire + 18 <= gutter : v.sy - v.stick / 2 >= v.padTop && v.sy + v.stick / 2 <= h && v.fire <= w / 2);
    const keyHud = tc || v.keys === 'none' || (v.landscape && v.keys === 'side' ? gutter >= KEY_GUTTER && v.space + 36 <= gutter && v.space >= 100 : v.keys === 'bottom' && h - (v.oy + v.size) >= KEY_BAND && 162 + 24 + v.space + 18 <= w && v.space === 200);
    if (!(fit && touchOk && keyHud)) bad.push(`${w}x${h}`);
  }
  t('layout fits 12 viewports (portrait / landscape / desktop) with the joystick ring, fire key and key HUD clear of the arena', bad.length === 0, bad.length ? `fails: ${bad.join(' ')}` : sizes.map(([w, h, tc]) => `${w}x${h}${tc ? '' : ':' + computeLayout(w, h, tc).keys}`).join(' '));
  // Keyboard mapping: WASD and the arrows land on the same four lanes, the last key pressed wins, keyup releases it, Space fires
  const kd = code => dispatchEvent(new KeyboardEvent('keydown', { code })), ku = code => dispatchEvent(new KeyboardEvent('keyup', { code })), stack0 = [...dirStack], keys0 = [...keys];
  const top = () => dirStack.length ? KEYVEC[dirStack[dirStack.length - 1]] : null;
  const kb = [['KeyW', 0], ['ArrowUp', 0], ['KeyD', 1], ['ArrowRight', 1], ['KeyS', 2], ['ArrowDown', 2], ['KeyA', 3], ['ArrowLeft', 3]].every(([code, want]) => { const before = dirStack.length; kd(code); const got = top(); ku(code); return got === want && dirStack.length === before; });
  kd('KeyW'); kd('KeyD'); const lastWins = top() === 1; ku('KeyD'); const fallsBack = top() === 0; ku('KeyW');
  kd('Space'); const fireOn = keys.has('Space'); ku('Space'); const fireOff = !keys.has('Space');
  dirStack.splice(0, dirStack.length, ...stack0); keys.clear(); for (const k of keys0) keys.add(k);
  t('keyboard mapping: WASD + arrows on 4 lanes, last key wins, keyup falls back, Space fires', paused || (kb && lastWins && fallsBack && fireOn && fireOff), paused ? 'skipped: paused' : 'W/↑ up, D/→ right, S/↓ down, A/← left; W then D reads right, releasing D reads up again');
  // event → fx mapping: 'ice' / 'refreeze' carry floor-cell indices (not world units); a non-finite particle must be skipped and never poison the context (L2 white screen, 11-30)
  let iceFx = false; { const oc = document.createElement('canvas'), gc = oc.getContext('2d'), lay = R.layout(); oc.width = oc.height = 64; try { const op0 = gc.globalCompositeOperation; gc.setTransform(1, 0, 0, 1, 32 - (lay.ox + 3.5 * lay.cell), 32 - (lay.oy + 4.5 * lay.cell)); R.fx.clear(); onEvent({ id: -1, kind: 'ice', cx: 3, cz: 4 }); onEvent({ id: -2, kind: 'refreeze', cx: 3, cz: 4 }); R.fx.draw(gc); const hit = () => gc.getImageData(0, 0, 64, 64).data.some((v, i) => i % 4 === 3 && v > 0); const drawn = hit(); R.fx.clear(); gc.save(); gc.setTransform(1, 0, 0, 1, 0, 0); gc.clearRect(0, 0, 64, 64); gc.restore(); R.fx.iceBreak(NaN, NaN); R.fx.draw(gc); const nanSilent = !hit(); R.fx.clear(); iceFx = drawn && nanSilent && gc.globalCompositeOperation === op0 && gc.globalAlpha === 1; } catch (err) { iceFx = false; } }
  t("'ice' / 'refreeze' events map cell → world and a non-finite particle is skipped without poisoning the context", iceFx, 'cell (3,4) → world (-3,-2) draws; NaN flash draws nothing; composite op + alpha restored');
  // every event kind logic.js emits must map to finite particles (field shapes mirrored from its `event(s, kind, {...})` calls; 'level' / 'stageClear' / 'win' / 'loss' are left out, they only schedule cards). 'steelBreak' is the real event from the drill test above: it used to ship without `dir`, so its spark / debris bursts had a NaN angle and never drew (L3)
  let evOk = false, evDetail = ''; { const FX_KINDS = new Set(['walls', 'fire', 'spark', 'brick', 'steelBreak', 'hit', 'kill', 'playerHit', 'baseDown', 'item', 'pickup', 'respawn', 'spawn', 'shieldHit', 'ice', 'refreeze']);
    const SHAPES = [['walls', { steel: true }], ['fire', { x: 1, z: 2, dir: 0, player: true, eid: 0 }], ['spark', { x: 1, z: 2, dir: 1, steel: true }], ['brick', { x: 1, z: 2, dir: 2 }], ['steelBreak', drillEv], ['hit', { eid: 1, x: 1, z: 2 }], ['kill', { eid: 1, x: 1, z: 2, unit: 'heavy', score: 200, why: 'sink' }], ['playerHit', { x: 1, z: 2, why: 'shot' }], ['baseDown', { x: 0, z: 6 }], ['item', { item: 'drill', x: 1, z: 2 }], ['pickup', { item: 'flare', x: 1, z: 2 }], ['freeze', {}], ['flare', {}], ['respawn', { x: 0, z: 5 }], ['spawn', { eid: 1, x: -4, z: -5, unit: 'light' }], ['shieldHit', { x: 1, z: 2 }], ['ice', { cx: 3, cz: 4 }], ['refreeze', { cx: 3, cz: 4 }]];
    const oc = document.createElement('canvas'), gc = oc.getContext('2d'), lay = R.layout(); oc.width = oc.height = 96; const hs0 = hitStop, op0 = gc.globalCompositeOperation;
    try { gc.setTransform(1, 0, 0, 1, 48 - (lay.ox + 6.5 * lay.cell), 48 - (lay.oy + 6.5 * lay.cell)); const bad = []; for (const [kind, f] of SHAPES) { R.fx.clear(); onEvent({ id: -20, kind, ...f }); const st = R.fx.stats(); R.fx.draw(gc); if (st.bad || (st.n === 0 && FX_KINDS.has(kind))) bad.push(kind + (st.bad ? ' nan' : ' none')); }
      const sb = !!drillEv && Number.isFinite(drillEv.dir); evOk = bad.length === 0 && sb; evDetail = bad.length ? 'broken: ' + bad.join(', ') : sb ? '18 kinds, every particle finite, steelBreak carries dir ' + drillEv.dir : 'steelBreak event from logic.js lacks dir'; }
    catch (err) { evDetail = 'throw: ' + (err && err.message || err); } finally { hitStop = hs0; R.fx.clear(); }
    evOk = evOk && gc.globalCompositeOperation === op0 && gc.globalAlpha === 1; }
  t('every event kind maps to finite particles (field shapes mirrored from logic.js; steelBreak carries dir)', evOk, evDetail);
  // level picker: one chip per level; restart at a level resets the stage (lives, kills, result) while `restart` itself keeps the score, so the picker zeroes it first
  const chipsOk = stageBtns.length === L.LEVELS.length && stageBtns.every((b, i) => b.dataset.level === String(i + 1) && b.textContent.includes(L.LEVELS[i].name));
  let pickOk = false; { const c3 = { tick: 0, now: 0 }; let s3 = L.setup(c3, [id]); s3.score = 999; s3.lives = 1; s3.killed = 7; s3.level = 2; s3 = L.applyAction(s3, id, { type: 'restart' }, c3); pickOk = s3.level === 2 && s3.lives === L.config.lives && s3.killed === 0 && s3.result === null && s3.score === 999; }
  t('level picker: one chip per level; restart at a level resets lives / kills / result (score kept by restart, zeroed by the picker)', chipsOk && pickOk, chipsOk ? stageBtns.map(b => b.dataset.level + ' ' + b.querySelector('small').textContent).join(' | ') : 'chip markup mismatch');
  // levels: 13×13 maps, base + spawn cells free, each level owns an exclusive item
  const exclusive = ['chains', 'drill', 'flare'];
  const lvlOk = L.LEVELS.every((Lv, i) => Lv.map.length === 13 && Lv.map.every(r => r.length === 13) && Lv.map[12][6] === 'E' && [[0, 0], [6, 0], [12, 0], [4, 12]].every(([x, z]) => !'BSWE'.includes(Lv.map[z][x])) && (!exclusive[i - 1] || Lv.drops.includes(exclusive[i - 1])) && (i === 0 || L.LEVELS.filter(o => o.drops.includes(exclusive[i - 1])).length === 1));
  t('four 13×13 levels with free base/spawn cells and one exclusive item each (L2 chains, L3 drill, L4 flare)', lvlOk, L.LEVELS.map(Lv => `${Lv.name}:${Lv.drops.join('/')}`).join(' | '));
  // state stays finite and JSON-plain under input spam
  let plain = true; { const c2 = { tick: 0, now: 0 }; let s2 = L.setup(c2, [id]); for (let k = 1; k <= 600; k++) { c2.tick = k; const a = { type: 'input', dir: [null, 0, 1, 2, 3][k % 5], fire: k % 3 === 0 }; if (L.validateAction(s2, id, a, c2)) s2 = L.applyAction(s2, id, a, c2); s2 = L.applyAction(s2, null, { type: 'tick' }, c2); try { const j = JSON.parse(JSON.stringify(s2)); if (!Number.isFinite(j.player.x) || !Number.isFinite(j.player.z) || j.enemies.some(e => !Number.isFinite(e.x))) plain = false; } catch (err) { plain = false; } } }
  t('state stays finite and JSON-plain under 600 ticks of input spam', plain, 'JSON round-trip + finite coordinates');
  // Shape contract of the playtest harness: `{ ok, checks: [{ name, ok, detail }] }` (an extra array under another key is read as a failing check).
  return { ok: Rl.every(r => r.ok), checks: Rl };
}
