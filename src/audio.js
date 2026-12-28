'use strict';
// Ton: Soundeffekte und prozedurale Musik über die Web Audio API – ganz ohne Audiodateien.
// Browser erlauben Ton erst nach der ersten Eingabe, daher Sound.unlock() beim ersten Klick/Tastendruck.

const midiFreq = (n) => 440 * Math.pow(2, (n - 69) / 12);
const MUSIC_VOL = 0.35;

const Sound = {
  ctx: null,
  master: null,
  sfxBus: null,
  musicBus: null,
  noiseBuf: null,
  musicOn: true,
  sfxOn: true,

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const c = (this.ctx = new AC());
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 4;
      comp.connect(c.destination);
      this.master = c.createGain();
      this.master.gain.value = 0.0001;
      this.master.connect(comp);
      this.sfxBus = c.createGain();
      this.sfxBus.gain.value = 0.0001;
      this.sfxBus.connect(this.master);
      this.musicBus = c.createGain();
      this.musicBus.gain.value = 0.0001;
      this.musicBus.connect(this.master);
      const len = c.sampleRate * 2;
      this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.applyVolumes();
      Music.reset();
    } catch (e) {
      this.ctx = null;
    }
  },

  // Lautstärken aus den Einstellungen übernehmen (Optionen-Menü, N/B-Tasten)
  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(0.9 * Settings.master, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(this.sfxOn ? 0.75 * Settings.sfx : 0, t, 0.03);
    this.musicBus.gain.setTargetAtTime(this.musicOn ? (MUSIC_VOL / 0.6) * Settings.music : 0, t, 0.1);
  },

  toggleMusic() {
    this.musicOn = !this.musicOn;
    this.applyVolumes();
  },

  toggleSfx() {
    this.sfxOn = !this.sfxOn;
    this.applyVolumes();
  },

  // Hüllkurve: schnell an, optional halten, dann ausklingen
  _env(g, t, dur, vol, attack, release) {
    const rel = release == null ? Math.max(0.01, dur - attack) : release;
    const holdEnd = Math.max(t + attack, t + dur - rel);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    if (holdEnd > t + attack) g.gain.setValueAtTime(vol, holdEnd);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  },

  tone(freq, t, dur, o = {}) {
    const c = this.ctx;
    const osc = c.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = c.createGain();
    this._env(g, t, dur, o.vol == null ? 0.3 : o.vol, o.attack == null ? 0.005 : o.attack, o.release);
    let node = osc;
    if (o.filter) {
      const f = c.createBiquadFilter();
      f.type = o.filter;
      f.frequency.value = o.filterFreq || 1000;
      f.Q.value = o.q || 1;
      osc.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(o.dest || this.sfxBus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  },

  noise(t, dur, o = {}) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = o.filter || 'lowpass';
    f.frequency.setValueAtTime(o.freq || 1000, t);
    if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, t + dur);
    f.Q.value = o.q || 0.7;
    const g = c.createGain();
    this._env(g, t, dur, o.vol == null ? 0.3 : o.vol, o.attack == null ? 0.003 : o.attack, o.release);
    src.connect(f);
    f.connect(g);
    g.connect(o.dest || this.sfxBus);
    src.start(t, Math.random() * 0.8);
    src.stop(t + dur + 0.05);
  },

  // ---------- Soundeffekte ----------
  play(name, k = 1) {
    if (!this.ctx || !this.sfxOn) return;
    const t = this.ctx.currentTime;
    switch (name) {
      case 'hit': // k = Wucht 0..1
        this.noise(t, 0.07 + 0.12 * k, { freq: 3200 - 1600 * k, freqEnd: 300, vol: 0.45 });
        this.tone(170 - 70 * k, t, 0.12 + 0.18 * k, { freqEnd: 42, vol: 0.55 });
        if (k > 0.6) this.tone(95, t, 0.2, { type: 'square', vol: 0.08, freqEnd: 50, filter: 'lowpass', filterFreq: 600 });
        break;
      case 'crit':
        this.tone(1100, t, 0.09, { type: 'triangle', vol: 0.12, freqEnd: 1700 });
        break;
      case 'swing':
        this.noise(t, 0.12 + 0.08 * k, { filter: 'bandpass', freq: 1400, freqEnd: 500, q: 1.2, vol: 0.12 + 0.08 * k });
        break;
      case 'hurt':
        this.tone(230, t, 0.2, { type: 'square', vol: 0.14, freqEnd: 85, filter: 'lowpass', filterFreq: 1200 });
        this.noise(t, 0.14, { freq: 900, vol: 0.35 });
        break;
      case 'dodge':
        this.noise(t, 0.22, { filter: 'bandpass', freq: 500, freqEnd: 2400, q: 1.5, vol: 0.22 });
        break;
      case 'block':
        this.tone(1250, t, 0.28, { type: 'triangle', vol: 0.18 });
        this.tone(1870, t, 0.16, { type: 'square', vol: 0.05 });
        this.noise(t, 0.05, { filter: 'highpass', freq: 3000, vol: 0.3 });
        break;
      case 'counter':
        this.play('block');
        this.tone(660, t + 0.04, 0.2, { type: 'triangle', vol: 0.16 });
        this.tone(990, t + 0.09, 0.25, { type: 'triangle', vol: 0.16 });
        this.tone(1320, t + 0.14, 0.35, { type: 'triangle', vol: 0.14 });
        break;
      case 'chime': // k = Ladestufe
        this.tone(560 * (1 + 0.25 * k), t, 0.25, { vol: 0.13 });
        this.tone(1120 * (1 + 0.25 * k), t, 0.15, { vol: 0.04 });
        break;
      case 'shoot':
        this.tone(560 + 80 * k, t, 0.1, { type: 'triangle', vol: 0.22, freqEnd: 240 });
        this.noise(t, 0.06, { filter: 'bandpass', freq: 2200, vol: 0.18 });
        break;
      case 'arrowHit':
        this.noise(t, 0.05, { filter: 'highpass', freq: 1500, vol: 0.25 });
        this.tone(320, t, 0.07, { freqEnd: 120, vol: 0.25 });
        break;
      case 'roar':
        this.tone(96, t, 1.1, { type: 'sawtooth', vol: 0.22, freqEnd: 58, attack: 0.08, filter: 'lowpass', filterFreq: 650 });
        this.tone(142, t, 1.0, { type: 'square', vol: 0.06, freqEnd: 70, attack: 0.1, filter: 'lowpass', filterFreq: 500 });
        this.noise(t, 1.0, { freq: 750, vol: 0.28, attack: 0.06 });
        break;
      case 'boom': // k = Größe
        this.noise(t, 0.4 + 0.3 * k, { freq: 700, freqEnd: 70, vol: 0.4 + 0.25 * k });
        this.tone(75, t, 0.45 + 0.2 * k, { freqEnd: 32, vol: 0.5 + 0.2 * k });
        break;
      case 'tell': // Knurren beim Ankündigen eines Angriffs
        this.tone(118, t, 0.28, { type: 'sawtooth', vol: 0.1, freqEnd: 88, attack: 0.03, filter: 'lowpass', filterFreq: 420 });
        break;
      case 'whet': // Klinge über den Wetzstein
        this.noise(t, 0.32, { filter: 'bandpass', freq: 2600, freqEnd: 5200, q: 4, vol: 0.3, attack: 0.05 });
        this.tone(2100, t + 0.05, 0.25, { type: 'triangle', vol: 0.05, freqEnd: 2900 });
        break;
      case 'clank': // Waffe prallt ab
        [1250, 1870, 2630].forEach((f) => this.tone(f, t, 0.22, { type: 'square', vol: 0.05, freqEnd: f * 0.92 }));
        this.noise(t, 0.06, { filter: 'highpass', freq: 3000, vol: 0.3 });
        break;
      case 'burst': // Waffenleiste wird entladen
        this.tone(160, t, 0.5, { type: 'sawtooth', vol: 0.14, freqEnd: 640, attack: 0.05, filter: 'lowpass', filterFreq: 1800 });
        [660, 880, 1320].forEach((f, i) => this.tone(f, t + 0.08 + i * 0.05, 0.3, { type: 'triangle', vol: 0.1 }));
        break;
      case 'drink': // drei Schlucke
        for (let i = 0; i < 3; i++) this.tone(260 + i * 50, t + 0.1 + i * 0.3, 0.12, { vol: 0.2, freqEnd: 480 + i * 60, attack: 0.02 });
        break;
      case 'dash':
        this.noise(t, 0.3, { filter: 'bandpass', freq: 300, freqEnd: 900, q: 1, vol: 0.25 });
        break;
      case 'spit':
        this.noise(t, 0.15, { filter: 'bandpass', freq: 900, vol: 0.25 });
        this.tone(300, t, 0.12, { freqEnd: 520, vol: 0.12 });
        break;
      case 'zap':
        this.noise(t, 0.28, { filter: 'highpass', freq: 2000, vol: 0.32 });
        this.tone(1900, t, 0.2, { type: 'sawtooth', vol: 0.06, freqEnd: 180 });
        break;
      case 'warn': // nicht blockbarer Angriff
        this.tone(330, t, 0.5, { type: 'sawtooth', vol: 0.12, freqEnd: 660, attack: 0.05, filter: 'lowpass', filterFreq: 1400 });
        this.tone(165, t, 0.6, { type: 'square', vol: 0.06, freqEnd: 110, filter: 'lowpass', filterFreq: 600 });
        break;
      case 'rock':
        this.noise(t, 0.1, { freq: 900, vol: 0.25 });
        this.tone(140, t, 0.08, { freqEnd: 90, vol: 0.2 });
        break;
      case 'crumble':
        this.noise(t, 0.6, { freq: 1200, freqEnd: 180, vol: 0.45 });
        this.tone(90, t, 0.4, { freqEnd: 40, vol: 0.35 });
        break;
      case 'ui':
        this.tone(880, t, 0.08, { type: 'triangle', vol: 0.12 });
        break;
      case 'creak': // Holz knarrt
        this.tone(140, t, 0.35, { type: 'sawtooth', vol: 0.08, freqEnd: 95, filter: 'bandpass', filterFreq: 700, q: 6 });
        this.noise(t + 0.1, 0.25, { filter: 'bandpass', freq: 500, q: 3, vol: 0.18 });
        break;
      case 'sizzle': // Lava zischt
        this.noise(t, 0.7, { filter: 'highpass', freq: 2500, freqEnd: 900, vol: 0.28, attack: 0.05 });
        this.tone(70, t, 0.5, { freqEnd: 40, vol: 0.3 });
        break;
      case 'vine': // Ranken peitschen
        this.noise(t, 0.18, { filter: 'bandpass', freq: 1800, freqEnd: 600, q: 2, vol: 0.3 });
        this.tone(220, t, 0.15, { type: 'triangle', vol: 0.1, freqEnd: 140 });
        break;
      case 'shatter': // Eis splittert, k = Stärke
        this.noise(t, 0.25 + 0.2 * k, { filter: 'highpass', freq: 3500, vol: 0.3 * k + 0.1 });
        [2400, 3100, 3900].forEach((f, i) => this.tone(f, t + i * 0.03, 0.18, { type: 'triangle', vol: 0.05 * k + 0.02 }));
        break;
      case 'wind': // Frostwind zieht auf
        this.noise(t, 2.2, { filter: 'bandpass', freq: 400, freqEnd: 1400, q: 1.5, vol: 0.22, attack: 0.6 });
        break;
      case 'spark': // Runenstab-Funke
        this.tone(1400 + 200 * k, t, 0.09, { type: 'triangle', vol: 0.12, freqEnd: 700 });
        this.noise(t, 0.05, { filter: 'highpass', freq: 4000, vol: 0.12 });
        break;
      case 'beam': // Strahl-Puls
        this.tone(320, t, 0.11, { type: 'sawtooth', vol: 0.05, freqEnd: 360, filter: 'lowpass', filterFreq: 1800 });
        break;
      case 'rune': // Rune wird gesetzt
        [880, 1320].forEach((f, i) => this.tone(f, t + i * 0.06, 0.25, { type: 'sine', vol: 0.1 }));
        break;
      case 'runeBoom':
        this.noise(t, 0.35, { freq: 1600, freqEnd: 200, vol: 0.35 });
        this.tone(520, t, 0.3, { type: 'triangle', vol: 0.16, freqEnd: 130 });
        this.tone(90, t, 0.3, { freqEnd: 40, vol: 0.35 });
        break;
      case 'chain': // Kette rasselt
        for (let i = 0; i < 4; i++) this.noise(t + i * 0.035, 0.03, { filter: 'bandpass', freq: 3200 + i * 300, q: 4, vol: 0.18 });
        break;
      case 'fanfare':
        [62, 66, 69, 74].forEach((n, i) => this.tone(midiFreq(n), t + i * 0.12, 0.5 + (i === 3 ? 0.8 : 0), { type: 'triangle', vol: 0.18 }));
        break;
      case 'defeat':
        [62, 58, 55, 50].forEach((n, i) => this.tone(midiFreq(n), t + i * 0.3, 0.6, { type: 'triangle', vol: 0.16 }));
        break;
    }
  },
};

// ---------- Musik ----------
// 16 Schritte pro Takt, 4 Takte Akkordfolge. Kampfmusik hat Schlagzeug, Bass, Arpeggio, Motiv.
const MOTIF = [0, null, null, 1, null, null, 2, null, null, null, 1, null, 0, null, null, null];

const Music = {
  mood: 'menu',
  step: 0,
  next: 0,

  moods: {
    menu:    { bpm: 76, calm: true, prog: [[50, 53, 57], [46, 50, 53], [41, 45, 48], [45, 49, 52]] },
    victory: { bpm: 92, calm: true, up: true, arpEvery: 2, prog: [[50, 54, 57], [55, 59, 62], [57, 61, 64], [50, 54, 57]] },
    defeat:  { bpm: 58, calm: true, prog: [[50, 53, 57], [46, 50, 53], [43, 46, 50], [45, 48, 52]] },
    fight:   { bpm: 126, intensity: 1, prog: [[50, 53, 57], [46, 50, 53], [48, 52, 55], [45, 49, 52]] },
    rage:    { bpm: 146, intensity: 2, prog: [[50, 53, 57], [51, 55, 58], [50, 53, 57], [45, 49, 52]] },
  },

  reset() {
    this.step = 0;
    if (Sound.ctx) this.next = Sound.ctx.currentTime + 0.1;
  },

  setMood(m) {
    if (this.mood === m) return;
    this.mood = m;
    this.reset();
  },

  update() {
    const c = Sound.ctx;
    if (!c) return;
    if (!Sound.musicOn || c.state !== 'running') {
      this.next = c.currentTime + 0.05;
      return;
    }
    if (this.next < c.currentTime) this.next = c.currentTime + 0.02;
    const md = this.moods[this.mood];
    const sd = 60 / md.bpm / 4;
    while (this.next < c.currentTime + 0.15) {
      this.playStep(md, this.step, this.next, sd);
      this.next += sd;
      this.step++;
    }
  },

  kick(t) { Sound.tone(150, t, 0.18, { freqEnd: 45, vol: 0.55, dest: Sound.musicBus }); },
  snare(t) {
    Sound.noise(t, 0.14, { filter: 'bandpass', freq: 1800, vol: 0.22, dest: Sound.musicBus });
    Sound.tone(190, t, 0.08, { type: 'triangle', vol: 0.12, dest: Sound.musicBus });
  },
  hat(t, v) { Sound.noise(t, 0.035, { filter: 'highpass', freq: 7000, vol: v, dest: Sound.musicBus }); },
  tom(t, f) { Sound.tone(f, t, 0.25, { freqEnd: f * 0.6, vol: 0.3, dest: Sound.musicBus }); },

  playStep(md, step, t, sd) {
    const S = Sound;
    const D = S.musicBus;
    const s = step % 16;
    const bar = Math.floor(step / 16) % md.prog.length;
    const ch = md.prog[bar];

    if (md.calm) {
      if (s === 0) {
        for (const n of ch) {
          S.tone(midiFreq(n), t, sd * 16, { type: 'sawtooth', vol: 0.035, attack: 0.5, release: 0.9, filter: 'lowpass', filterFreq: 650, detune: rand(-8, 8), dest: D });
        }
        S.tone(midiFreq(ch[0] - 12), t, sd * 16, { type: 'triangle', vol: 0.16, attack: 0.08, release: 1.0, dest: D });
      }
      const every = md.arpEvery || 4;
      if (s % every === 0) {
        const idx = [0, 1, 2, 1][(s / every) % 4];
        const n = ch[idx] + 12 + (md.up ? 12 : 0);
        S.tone(midiFreq(n), t, sd * 3, { vol: 0.06, attack: 0.01, dest: D });
      }
      return;
    }

    const lvl = md.intensity;
    if (s === 0 || s === 8 || (lvl === 2 && (s === 6 || s === 11 || s === 14)) || (lvl === 1 && s === 10 && bar % 2 === 1)) this.kick(t);
    if (s === 4 || s === 12) this.snare(t);
    if (lvl === 2 || s % 2 === 0) this.hat(t, s % 4 === 2 ? 0.09 : 0.05);
    if (lvl === 2 && (s === 13 || s === 15)) this.tom(t, s === 13 ? 140 : 110);

    if (s % (lvl === 2 ? 1 : 2) === 0) {
      const n = ch[0] - 12 + (s % 4 === 2 ? 12 : 0);
      S.tone(midiFreq(n), t, sd * 1.6, { type: 'sawtooth', vol: 0.11, filter: 'lowpass', filterFreq: lvl === 2 ? 700 : 480, dest: D });
    }
    const arp = ch[s % 3] + 12 + (lvl === 2 && s >= 8 ? 12 : 0);
    S.tone(midiFreq(arp), t, sd * 0.9, { type: 'triangle', vol: 0.035, dest: D });
    if (s === 0) {
      for (const n of ch) S.tone(midiFreq(n), t, sd * 16, { type: 'sawtooth', vol: 0.022, attack: 0.3, release: 0.6, filter: 'lowpass', filterFreq: 550, dest: D });
    }
    const mi = MOTIF[s];
    if (mi !== null) {
      S.tone(midiFreq(ch[mi] + 24), t, sd * 2, { type: 'square', vol: 0.028, filter: 'lowpass', filterFreq: 1600, attack: 0.01, dest: D });
    }
  },
};
