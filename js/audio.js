const AudioFx = (() => {
  let ctx = null;
  let master = null;
  let started = false;
  let volume = 0.7;
  let musicVolume = 0.5;
  let wantMusic = false;
  let music = null;
  let warningTimer = 0;
  let beamGain = null;
  let beamOsc = null;
  let beamNoise = null;
  let lastImpact = -1;

  function ensure() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = volume * 0.26;
    master.connect(ctx.destination);
    started = true;
    if (wantMusic) startMusic();
  }

  function startMusic() {
    if (!started || music) return;
    const g = ctx.createGain();
    g.gain.value = musicVolume * 0.09;
    g.connect(ctx.destination);
    const low = ctx.createOscillator();
    const high = ctx.createOscillator();
    low.type = "sine";
    high.type = "triangle";
    low.frequency.value = 55;
    high.frequency.value = 110;
    low.connect(g);
    high.connect(g);
    low.start();
    high.start();
    music = { low, high, g };
  }

  function stopMusic() {
    if (!music) return;
    try {
      music.low.stop();
      music.high.stop();
    } catch (err) {}
    music = null;
  }

  function beep(freq, dur, type, gain) {
    if (!started) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type || "square";
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(gain ?? 0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function stopBeamLaser() {
    if (!started) return;
    try {
      if (beamOsc) beamOsc.stop();
      if (beamNoise) beamNoise.stop();
    } catch (err) {}
    beamOsc = null;
    beamNoise = null;
    beamGain = null;
  }

  return {
    resume() {
      ensure();
      if (ctx && ctx.state === "suspended") ctx.resume();
    },
    setVolume(percent) {
      const n = Number(percent);
      volume = (Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 70) / 100;
      if (master) master.gain.value = volume * 0.26;
    },
    setMusic(on) {
      wantMusic = !!on;
      if (!started) return;
      if (wantMusic) startMusic();
      else stopMusic();
    },
    setMusicVolume(percent) {
      musicVolume = Math.max(0, Math.min(100, percent)) / 100;
      if (music) music.g.gain.setTargetAtTime(musicVolume * 0.09, ctx.currentTime, 0.02);
    },
    shoot(ship) {
      if (ship === "dardo") beep(1240, 0.036, "triangle", 0.14);
      else if (ship === "bastiao") {
        beep(180, 0.155, "sawtooth", 0.16);
        beep(360, 0.075, "triangle", 0.18);
      } else beep(880, 0.06, "square", 0.105);
    },
    impact() {
      if (!started || ctx.currentTime - lastImpact < 0.055) return;
      lastImpact = ctx.currentTime;
      beep(315, 0.045, "triangle", 0.12);
    },
    phase() {
      beep(330, 0.26, "triangle", 0.28);
      beep(495, 0.32, "sine", 0.16);
    },
    critical() {
      beep(1560, 0.085, "sine", 0.17);
      beep(1040, 0.095, "triangle", 0.12);
    },
    hit() {
      beep(140, 0.18, "sawtooth", 0.28);
    },
    shieldHit() {
      beep(95, 0.14, "square", 0.2);
      setTimeout(() => beep(55, 0.12, "sawtooth", 0.16), 35);
    },
    explode(size) {
      beep(220 - size * 18, 0.22, "triangle", 0.2);
    },
    combo() {
      beep(660, 0.08, "square", 0.16);
      setTimeout(() => beep(990, 0.1, "square", 0.14), 50);
    },
    power() {
      beep(520, 0.12, "sine", 0.2);
      beep(780, 0.16, "sine", 0.14);
    },
    heal() {
      beep(440, 0.12, "sine", 0.18);
      beep(660, 0.16, "sine", 0.16);
    },
    starCollect() {
      beep(880, 0.07, "sine", 0.12);
      setTimeout(() => beep(1170, 0.09, "triangle", 0.1), 45);
    },
    boss() {
      beep(90, 0.35, "sawtooth", 0.28);
      beep(180, 0.25, "square", 0.16);
    },
    win() {
      beep(520, 0.12, "square", 0.16);
      setTimeout(() => beep(780, 0.16, "square", 0.16), 80);
    },
    lose() {
      beep(110, 0.5, "sawtooth", 0.3);
    },
    bossWarningStart() {
      ensure();
      if (!started) return;
      if (warningTimer) return;
      const tick = () => {
        if (!ctx) return;
        const t0 = ctx.currentTime;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "sawtooth";
        o.frequency.setValueAtTime(110, t0);
        o.frequency.linearRampToValueAtTime(95, t0 + 0.35);
        g.gain.setValueAtTime(0.12, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
        o.connect(g);
        g.connect(master);
        o.start(t0);
        o.stop(t0 + 0.36);
      };
      tick();
      warningTimer = setInterval(tick, 380);
    },
    bossWarningStop() {
      if (warningTimer) {
        clearInterval(warningTimer);
        warningTimer = 0;
      }
    },
    shieldDeflect() {
      ensure();
      if (!started) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      o.type = "triangle";
      o.frequency.value = 180;
      filt.type = "lowpass";
      filt.frequency.value = 420;
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      o.connect(filt);
      filt.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(t + 0.14);
    },
    bossShootRing() {
      beep(420, 0.06, "square", 0.14);
      setTimeout(() => beep(280, 0.08, "square", 0.1), 40);
    },
    beamLaser() {
      ensure();
      if (!started) return;
      stopBeamLaser();
      const t = ctx.currentTime;
      beamGain = ctx.createGain();
      beamGain.gain.value = 0.08;
      beamGain.connect(master);
      beamOsc = ctx.createOscillator();
      beamOsc.type = "sawtooth";
      beamOsc.frequency.value = 140;
      beamOsc.connect(beamGain);
      beamOsc.start(t);
      const bs = 4096;
      const buf = ctx.createBuffer(1, bs, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < bs; i++) d[i] = Math.random() * 2 - 1;
      beamNoise = ctx.createBufferSource();
      beamNoise.buffer = buf;
      beamNoise.loop = true;
      const ng = ctx.createGain();
      ng.gain.value = 0.04;
      beamNoise.connect(ng);
      ng.connect(beamGain);
      beamNoise.start(t);
    },
    beamLaserStop() {
      stopBeamLaser();
    },
  };
})();
