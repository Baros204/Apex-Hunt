'use strict';
// Trefferfeedback: Hitstop, Bildschirmwackeln, Schadenszahlen, Partikel, Banner.

const FX = {
  hitstop: 0,
  trauma: 0,
  particles: [],
  sparks: [],          // Aufprall-Blitze (heller Stern am Trefferpunkt)
  numbers: [],
  banners: [],
  flash: null,

  reset() {
    this.hitstop = 0;
    this.trauma = 0;
    this.particles = [];
    this.sparks = [];
    this.numbers = [];
    this.banners = [];
    this.flash = null;
  },

  // Aufprall-Blitz: kurzer, heller Stern – size ≈ Radius
  spark(x, y, color = '#ffffff', size = 24) {
    this.sparks.push({ x, y, color, size, rot: rand(0, 1), life: 0.14, max: 0.14 });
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
    for (const k of this.sparks) k.life -= dt;
    this.sparks = this.sparks.filter((k) => k.life > 0);
  },

  shakeOffset() {
    const s = this.trauma * this.trauma * 18;
    return { x: rand(-1, 1) * s, y: rand(-1, 1) * s };
  },

  drawWorld(ctx) {
    if (this.sparks.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const k of this.sparks) {
        const t = k.life / k.max;
        const sz = k.size * (1.25 - t * 0.5);
        ctx.globalAlpha = t;
        const g = ctx.createRadialGradient(k.x, k.y, 0, k.x, k.y, sz);
        g.addColorStop(0, 'rgba(255,255,255,0.9)');
        g.addColorStop(0.35, hexA(k.color, 0.55));
        g.addColorStop(1, hexA(k.color, 0));
        ctx.fillStyle = g;
        fillCircle(ctx, k.x, k.y, sz);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = k.rot + (i * Math.PI) / 4;
          const rr = i % 2 === 0 ? sz * 1.1 : sz * 0.16;
          ctx.lineTo(k.x + Math.cos(a) * rr, k.y + Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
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

// =====================================================================
// Figuren-Schattierung: Eine Figur wird zuerst auf eine kleine Zwischenfläche gezeichnet,
// bekommt dort Licht von oben links und Schatten unten rechts (nur auf ihren eigenen Pixeln)
// und wird dann mit dunkler Kontur ins Bild gesetzt. So wirken alle Figuren einheitlich plastisch.
// =====================================================================
const SPRITE_BUF = {};

function spriteBuffer(key, S) {
  let c = SPRITE_BUF[key];
  if (!c || c.width < S) {
    c = document.createElement('canvas');
    c.width = c.height = S;
    SPRITE_BUF[key] = c;
  }
  return c;
}

// x, y: Mittelpunkt (aktuelle Koordinaten von ctx); S: Größe der Zwischenfläche;
// R: ungefährer Radius der Figur (für den Lichtverlauf); fn(c): zeichnet um (0, 0)
function drawShaded(ctx, x, y, S, R, fn, o = {}) {
  S = Math.ceil(S);
  const A = spriteBuffer('a' + (o.slot || ''), S);
  const B = spriteBuffer('b' + (o.slot || ''), S);
  const N = A.width;
  const a = A.getContext('2d');
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  a.setTransform(1, 0, 0, 1, 0, 0);
  a.globalCompositeOperation = 'source-over';
  a.globalAlpha = 1;
  a.clearRect(0, 0, N, N);
  a.translate(N / 2 + (x - ix), N / 2 + (y - iy));
  fn(a);
  a.setTransform(1, 0, 0, 1, 0, 0);
  // Licht und Schatten nur dort, wo die Figur ist
  a.globalCompositeOperation = 'source-atop';
  const g = a.createLinearGradient(N / 2 - R, N / 2 - R, N / 2 + R, N / 2 + R);
  g.addColorStop(0, `rgba(255,246,228,${o.light != null ? o.light : 0.2})`);
  g.addColorStop(0.45, 'rgba(255,255,255,0)');
  g.addColorStop(1, `rgba(12,6,28,${o.shadow != null ? o.shadow : 0.34})`);
  a.fillStyle = g;
  a.fillRect(0, 0, N, N);
  a.globalCompositeOperation = 'source-over';
  // Kontur: Silhouette einfärben und leicht versetzt darunterlegen
  const b = B.getContext('2d');
  b.setTransform(1, 0, 0, 1, 0, 0);
  b.globalCompositeOperation = 'source-over';
  b.clearRect(0, 0, N, N);
  b.drawImage(A, 0, 0);
  b.globalCompositeOperation = 'source-in';
  b.fillStyle = o.outline || 'rgba(14,9,6,0.8)';
  b.fillRect(0, 0, N, N);
  b.globalCompositeOperation = 'source-over';
  const w = o.w || 2;
  const left = ix - N / 2;
  const top = iy - N / 2;
  for (const [dx, dy] of [[-w, 0], [w, 0], [0, -w], [0, w]]) ctx.drawImage(B, left + dx, top + dy);
  ctx.drawImage(A, left, top);
}

// '#rrggbb' → 'rgba(r,g,b,a)'
function hexA(hex, a) {
  let h = hex.slice(1);
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Kreisförmiger Verlauf entlang eines Schwungs: hinten durchsichtig, an der Schneide kräftig
function sweepGradient(ctx, start, end, sweep, color, a0, a1) {
  if (!ctx.createConicGradient) return hexA(color, a1 * 0.6);
  const from = sweep > 0 ? start : end;
  const span = Math.min(0.999, Math.abs(end - start) / TAU);
  const g = ctx.createConicGradient(from, 0, 0);
  if (sweep > 0) {
    g.addColorStop(0, hexA(color, a0));
    g.addColorStop(span, hexA(color, a1));
    g.addColorStop(Math.min(1, span + 0.001), hexA(color, 0));
  } else {
    g.addColorStop(0, hexA(color, a1));
    g.addColorStop(span, hexA(color, a0));
    g.addColorStop(Math.min(1, span + 0.001), hexA(color, 0));
  }
  return g;
}
