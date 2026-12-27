'use strict';
// Trefferfeedback: Hitstop, Bildschirmwackeln, Schadenszahlen, Partikel, Banner.

const FX = {
  hitstop: 0,
  trauma: 0,
  particles: [],
  numbers: [],
  banners: [],
  flash: null,

  reset() {
    this.hitstop = 0;
    this.trauma = 0;
    this.particles = [];
    this.numbers = [];
    this.banners = [];
    this.flash = null;
  },

  // Friert die Spiellogik kurz ein – das "Gewicht" eines Treffers.
  hitStop(t) { this.hitstop = Math.max(this.hitstop, t); },

  // Trauma-basiertes Wackeln: Stärke wächst quadratisch, klingt schnell ab.
  shake(amount) { this.trauma = Math.min(1, this.trauma + amount * Settings.shake); },

  screenFlash(color, dur) { this.flash = { color, life: dur, max: dur }; },

  number(x, y, text, color = '#ffffff', size = 22) {
    // Option "Schadenszahlen aus": reine Zahlen weglassen, Hinweistexte bleiben
    if (!Settings.numbers && /^\d+!?$/.test(String(text))) return;
    this.numbers.push({
      x: x + rand(-10, 10), y,
      vx: rand(-25, 25), vy: -80,
      text: String(text), color, size,
      life: 0.95, max: 0.95,
    });
  },

  burst(x, y, color, count = 10, speed = 220, size = 3, life = 0.4) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU);
      const s = speed * rand(0.3, 1);
      this.particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        size: size * rand(0.6, 1.3), color,
        life: life * rand(0.6, 1.2), max: life,
      });
    }
  },

  // Partikel, die von einem Ring aus nach außen fliegen (Druckwelle)
  ring(x, y, radius, color, count = 30) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rand(-0.05, 0.05);
      const s = rand(80, 200);
      this.particles.push({
        x: x + Math.cos(a) * radius * rand(0.4, 1),
        y: y + Math.sin(a) * radius * rand(0.4, 1),
        vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        size: rand(3, 6), color, life: rand(0.35, 0.6), max: 0.6,
      });
    }
  },

  banner(text, color = '#ffffff', dur = 1.8, sub = '') {
    this.banners = this.banners.filter((b) => b.life > 0.3).slice(-1);
    this.banners.push({ text, color, sub, life: dur, max: dur });
  },

  // Läuft auch während des Hitstops weiter
  updateAlways(dt) {
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    for (const n of this.numbers) {
      n.life -= dt;
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      n.vy += 120 * dt;
    }
    this.numbers = this.numbers.filter((n) => n.life > 0);
    for (const b of this.banners) b.life -= dt;
    this.banners = this.banners.filter((b) => b.life > 0);
    if (this.flash) {
      this.flash.life -= dt;
      if (this.flash.life <= 0) this.flash = null;
    }
  },

  // Partikel frieren im Hitstop ein – wirkt knackiger
  update(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const drag = Math.exp(-5 * dt);
      p.vx *= drag;
      p.vy *= drag;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  },

  shakeOffset() {
    const s = this.trauma * this.trauma * 18;
    return { x: rand(-1, 1) * s, y: rand(-1, 1) * s };
  },

  drawWorld(ctx) {
    for (const p of this.particles) {
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const n of this.numbers) {
      const age = n.max - n.life;
      const pop = age < 0.1 ? 1 + (0.1 - age) * 6 : 1;
      ctx.globalAlpha = clamp(n.life / 0.35, 0, 1);
      ctx.font = `bold ${Math.round(n.size * pop)}px "Segoe UI", system-ui, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText(n.text, n.x, n.y);
      ctx.fillStyle = n.color;
      ctx.fillText(n.text, n.x, n.y);
    }
    ctx.globalAlpha = 1;
  },

  drawScreen(ctx) {
    if (this.flash) {
      ctx.globalAlpha = this.flash.life / this.flash.max;
      ctx.fillStyle = this.flash.color;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.banners.forEach((b, i) => {
      const age = b.max - b.life;
      const a = Math.min(1, age / 0.15, b.life / 0.4);
      const scale = age < 0.15 ? 1.4 - age * 2.6 : 1;
      const y = 190 + i * 70;
      ctx.globalAlpha = a;
      ctx.font = `bold ${Math.round(46 * scale)}px "Segoe UI", system-ui, sans-serif`;
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(b.text, W / 2, y);
      ctx.fillStyle = b.color;
      ctx.fillText(b.text, W / 2, y);
      if (b.sub) {
        ctx.font = 'italic 22px "Segoe UI", system-ui, sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeText(b.sub, W / 2, y + 38);
        ctx.fillStyle = '#e8e0d0';
        ctx.fillText(b.sub, W / 2, y + 38);
      }
    });
    ctx.globalAlpha = 1;
  },
};

// Effekte, die nur den Bildschirm EINES Spielers betreffen (Wackeln, Aufblitzen, Konter-Banner).
// Einzelspieler: direkt. Mehrspieler: beim eigenen Spieler lokal, sonst an dessen Rechner schicken.
function personalFX(p, name, ...args) {
  if (!Game.mp || !p || p === Game.player) {
    Net.mute++;
    FX[name](...args);
    Net.mute--;
  } else if (Net.role === 'host') {
    Net.sendPersonal(p.id, name, args);
  }
}

// Hitstop: im Einzelspieler friert das ganze Spiel kurz ein. Im Mehrspieler würde das
// alle anderen stören – dort frieren nur die beteiligten Figuren ein.
function hitStopOn(t, ...ents) {
  if (!Game.mp) { FX.hitStop(t); return; }
  for (const e of ents) if (e) e.freeze = Math.max(e.freeze || 0, t);
}
