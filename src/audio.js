// All sound is synthesised (no files). Buses: sfx −10 dBFS, music −18 dBFS → compressor → out, peak ≤ −3 dBFS.
// BGM is a 32-step chiptune scheduled 0.2 s ahead; each level theme has its own song.
const db = v => Math.pow(10, v / 20);
const midi = m => 440 * Math.pow(2, (m - 69) / 12);
// bass: one note per 2 steps (16 entries); lead: one note per step (32 entries), 0 = rest
const SONGS = {
  dusk: { tempo: 128, leadType: 'square', hat: true, bass: [45, 45, 45, 45, 45, 45, 45, 45, 41, 41, 41, 41, 41, 41, 41, 41, 43, 43, 43, 43, 43, 43, 43, 43, 40, 40, 40, 40, 40, 40, 43, 43], lead: [69, 0, 72, 0, 76, 0, 72, 0, 69, 0, 72, 0, 77, 0, 76, 0, 69, 0, 72, 0, 76, 0, 79, 0, 76, 74, 72, 0, 71, 0, 67, 0] },
  ice: { tempo: 104, leadType: 'triangle', hat: false, bass: [38, 38, 38, 38, 38, 38, 38, 38, 35, 35, 35, 35, 35, 35, 35, 35, 31, 31, 31, 31, 31, 31, 31, 31, 33, 33, 33, 33, 33, 33, 33, 33], lead: [74, 0, 0, 78, 0, 0, 81, 0, 0, 78, 0, 0, 74, 0, 0, 0, 71, 0, 0, 74, 0, 0, 78, 0, 0, 74, 0, 0, 71, 0, 0, 0] },
  fort: { tempo: 140, leadType: 'square', hat: true, bass: [40, 40, 40, 40, 40, 40, 43, 43, 45, 45, 45, 45, 45, 45, 43, 43, 40, 40, 40, 40, 40, 40, 43, 43, 46, 46, 46, 46, 45, 45, 43, 43], lead: [64, 0, 67, 64, 0, 69, 0, 67, 64, 0, 67, 64, 0, 71, 0, 69, 64, 0, 67, 64, 0, 69, 0, 67, 70, 0, 69, 0, 67, 0, 64, 0] },
  night: { tempo: 92, leadType: 'sine', hat: false, bass: [36, 0, 36, 0, 36, 0, 36, 0, 32, 0, 32, 0, 32, 0, 32, 0, 34, 0, 34, 0, 34, 0, 34, 0, 31, 0, 31, 0, 31, 0, 31, 0], lead: [72, 0, 0, 0, 75, 0, 0, 0, 79, 0, 0, 0, 75, 0, 0, 0, 70, 0, 0, 0, 72, 0, 0, 0, 67, 0, 0, 0, 0, 0, 0, 0] },
};

export function createAudio() {
  let ctx = null, master, comp, sfxBus, musicBus, noiseBuf, muted = false, timer = null, nextTime = 0, step = 0, song = SONGS.dusk, intensity = 0, musicOn = false;

  function ensure() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2; comp.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = muted ? 0 : 1; master.connect(comp);
    sfxBus = ctx.createGain(); sfxBus.gain.value = db(-10); sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = db(-18); musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }
  function tone({ type = 'square', f0, f1 = f0, dur = 0.15, vol = 0.5, bus = sfxBus, at = 0, attack = 0.004, filter = 0, q = 1, linear = false }) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) { if (linear) o.frequency.linearRampToValueAtTime(Math.max(1, f1), t + dur); else o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur); }
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o; if (filter) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter; f.Q.value = q; node.connect(f); node = f; }
    node.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.03);
  }
  function noise({ dur = 0.2, vol = 0.5, type = 'lowpass', f0 = 2000, f1 = f0, q = 1, bus = sfxBus, at = 0 }) {
    const t = ctx.currentTime + at, s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t); s.stop(t + dur + 0.03);
  }
  const ok = () => ctx && !muted;

  // ---------- BGM scheduler ----------
  function scheduleStep(st, t) {
    const s = song, idx = st % 32, b = s.bass[st % 16], l = s.lead[idx];
    if (b) tone({ type: 'triangle', f0: midi(b), dur: 0.22, vol: 0.22, bus: musicBus, at: t - ctx.currentTime, filter: 900 });
    if (l) tone({ type: s.leadType, f0: midi(l), dur: s.leadType === 'sine' ? 0.6 : 0.2, vol: s.leadType === 'sine' ? 0.16 : 0.09, bus: musicBus, at: t - ctx.currentTime, filter: 2400 });
    if (idx % 8 === 0) tone({ type: 'sine', f0: 150, f1: 40, dur: 0.18, vol: 0.6, bus: musicBus, at: t - ctx.currentTime, linear: true });
    if (idx % 8 === 4) noise({ dur: 0.12, vol: 0.22, type: 'bandpass', f0: 1800, q: 0.8, bus: musicBus, at: t - ctx.currentTime });
    if (s.hat && idx % 2 === 1) noise({ dur: 0.04, vol: 0.12, type: 'highpass', f0: 7000, bus: musicBus, at: t - ctx.currentTime });
  }
  function startMusic() {
    if (!ensure() || timer) return; musicOn = true; nextTime = ctx.currentTime + 0.1;
    timer = setInterval(() => { if (!musicOn) return; while (nextTime < ctx.currentTime + 0.2) { scheduleStep(step, nextTime); step = (step + 1) % 32; nextTime += 60 / song.tempo / 4; } }, 50);
  }
  function stopMusic() { musicOn = false; if (timer) { clearInterval(timer); timer = null; } }

  return {
    unlock() { if (!ensure()) return; if (ctx.state === 'suspended') ctx.resume(); if (!timer) startMusic(); },
    setMuted(m) { muted = !!m; if (ctx) master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.02); },
    get muted() { return muted; },
    setTheme(name) { song = SONGS[name] || SONGS.dusk; },
    setIntensity(x) { intensity = Math.max(0, Math.min(1, x)); if (ctx) musicBus.gain.setTargetAtTime(db(-18 + intensity * 3), ctx.currentTime, 0.4); },
    suspend(on) { if (ctx) on ? ctx.suspend() : ctx.resume(); },
    // ---------- SFX ----------
    fire() { if (!ok()) return; tone({ f0: 900, f1: 220, dur: 0.12, vol: 0.32 }); noise({ dur: 0.07, vol: 0.25, type: 'highpass', f0: 2500 }); },
    enemyFire() { if (!ok()) return; tone({ f0: 520, f1: 150, dur: 0.12, vol: 0.2 }); },
    brick() { if (!ok()) return; noise({ dur: 0.25, vol: 0.5, f0: 900, f1: 200 }); tone({ type: 'triangle', f0: 180, f1: 60, dur: 0.15, vol: 0.3 }); },
    steel(broken) { if (!ok()) return; tone({ type: 'sine', f0: 2600, f1: 1800, dur: 0.08, vol: 0.28 }); noise({ dur: 0.05, vol: 0.3, type: 'highpass', f0: 4000 }); if (broken) noise({ dur: 0.3, vol: 0.5, f0: 600, f1: 150 }); },
    hit() { if (!ok()) return; noise({ dur: 0.08, vol: 0.35, type: 'bandpass', f0: 1800, q: 1 }); tone({ f0: 300, f1: 200, dur: 0.08, vol: 0.2 }); },
    boom(big) { if (!ok()) return; noise({ dur: big ? 0.9 : 0.6, vol: 0.8, f0: 1200, f1: 80 }); tone({ type: 'sine', f0: 140, f1: 30, dur: big ? 0.7 : 0.5, vol: 0.7 }); tone({ type: 'triangle', f0: 90, f1: 25, dur: 0.6, vol: 0.4 }); },
    item() { if (!ok()) return; [72, 76, 79, 84].forEach((m, i) => tone({ f0: midi(m), dur: 0.08, vol: 0.22, at: i * 0.07 })); },
    pickup() { if (!ok()) return; [72, 79, 88].forEach((m, i) => tone({ f0: midi(m), dur: 0.25, vol: 0.2, at: i * 0.04 })); noise({ dur: 0.3, vol: 0.15, type: 'highpass', f0: 5000, f1: 9000 }); },
    freeze() { if (!ok()) return; tone({ type: 'sine', f0: 1200, f1: 300, dur: 0.5, vol: 0.3 }); [84, 88, 91].forEach((m, i) => tone({ f0: midi(m), dur: 0.15, vol: 0.12, at: i * 0.09 })); },
    flare() { if (!ok()) return; noise({ dur: 0.5, vol: 0.4, type: 'highpass', f0: 800, f1: 6000 }); tone({ type: 'sine', f0: 600, f1: 1200, dur: 0.4, vol: 0.25 }); },
    respawn() { if (!ok()) return; tone({ type: 'triangle', f0: 300, f1: 900, dur: 0.25, vol: 0.3 }); },
    spawn() { if (!ok()) return; tone({ f0: 120, f1: 200, dur: 0.2, vol: 0.28, filter: 800 }); },
    shield() { if (!ok()) return; [1800, 1400, 1000].forEach((f, i) => tone({ type: 'sine', f0: f, dur: 0.1, vol: 0.2, at: i * 0.05 })); },
    ice() { if (!ok()) return; noise({ dur: 0.25, vol: 0.45, type: 'highpass', f0: 2500 }); tone({ type: 'sine', f0: 2200, f1: 900, dur: 0.15, vol: 0.2 }); },
    clank() { if (!ok()) return; for (let i = 0; i < 3; i++) { tone({ f0: 200, f1: 160, dur: 0.12, vol: 0.25, at: i * 0.1 }); noise({ dur: 0.1, vol: 0.3, type: 'bandpass', f0: 800, q: 2, at: i * 0.1 }); } },
    refreeze() { if (!ok()) return; tone({ type: 'sine', f0: 1500, f1: 2200, dur: 0.2, vol: 0.15 }); },
    stageClear() { if (!ok()) return; [72, 76, 79, 84, 88, 91].forEach((m, i) => tone({ type: 'triangle', f0: midi(m), dur: 0.18, vol: 0.3, at: i * 0.1 })); },
    win() { if (!ok()) return; [72, 76, 79, 84, 0, 84, 0, 88, 91, 96].forEach((m, i) => m && tone({ type: 'triangle', f0: midi(m), dur: 0.25, vol: 0.3, at: i * 0.13 })); },
    lose() { if (!ok()) return; [67, 63, 60, 55].forEach((m, i) => tone({ type: 'triangle', f0: midi(m), dur: 0.4, vol: 0.3, at: i * 0.25 })); },
    ui() { if (!ok()) return; tone({ f0: 600, dur: 0.05, vol: 0.15 }); },
    stopMusic, startMusic,
  };
}
