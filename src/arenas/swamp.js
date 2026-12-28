'use strict';
// Moorgrund – nebliger Sumpf. Schlammtümpel bremsen alle, auch das Monster (gute Gelegenheit
// für Treffer, aber auch schwer zu entkommen). Aus dem Schlamm steigen Giftgasblasen.
// Interaktion: Würgeranke scharf machen (E). Läuft das Monster hinein, wird es gefesselt.

const VINE_ARMED = 25;
const VINE_CD = 28;
const VINE_REACH = 70;
const MUD_SLOW = 0.55;

ARENA_TYPES.swamp = {
  name: 'Moorgrund',
  tint: 'rgba(90,170,130,0.2)',
  desc: 'Nebliger Sumpf. Schlamm bremst Jäger und Monster, Giftgas blubbert hoch.',
  hazardText: 'Schlamm verlangsamt alle · Gasblasen vergiften',
  interactText: 'Würgeranke scharf machen (E): fesselt das Monster',
  color: '#8fd36a',
  walls: { base: '#141a12', block: '#2c3826', edge: '#3e5034' },
  obstacle: { style: 'stump', spawn: 'rise', dust: '#6a5030', rubble: '#4a3820' },

  layout(rnd) {
    const pools = [];
    const spots = [[0.22, 0.3], [0.75, 0.28], [0.18, 0.72], [0.8, 0.7], [0.5, 0.52]];
    for (const [fx, fy] of spots) {
      if (rnd() < 0.15) continue;
      const big = fx === 0.5 ? 0.7 : 1;
      pools.push(makeZone(rnd, ARENA.w * fx + (rnd() - 0.5) * 120, ARENA.h * fy + (rnd() - 0.5) * 80,
        (130 + rnd() * 90) * big, (90 + rnd() * 60) * big));
    }
    return { pools };
  },

  props(rnd, L) {
    const out = [];
    for (let tries = 0; tries < 200 && out.length < 3; tries++) {
      const x = ARENA.wall + 150 + rnd() * (ARENA.w - 2 * ARENA.wall - 300);
      const y = ARENA.wall + 150 + rnd() * (ARENA.h - 2 * ARENA.wall - 300);
      if (L.pools.some((z) => inZone(z, x, y, 60))) continue;
      if (out.some((p) => dist(p.x, p.y, x, y) < 380)) continue;
      if (dist(x, y, ARENA.w / 2, ARENA.h * 0.75) < 150 || dist(x, y, ARENA.w / 2, ARENA.h * 0.32) < 180) continue;
      out.push({ kind: 'vine', x: Math.round(x), y: Math.round(y), r: 30 });
    }
    return out;
  },

  reset(A) { A.hz = []; A.gasT = 4; },

  blocksSpot(A, x, y) { return A.L.pools.some((z) => inZone(z, x, y, 40)); },

  speedMult(A, x, y) { return A.L.pools.some((z) => inZone(z, x, y)) ? MUD_SLOW : 1; },

  promptText() { return 'Würgeranke scharf machen'; },

  activate(A, pr, p) {
    pr.state = 'armed';
    pr.t = 0;
    pr.by = p.id;
    Sound.play('vine');
    FX.burst(pr.x, pr.y, '#8fd36a', 14, 160, 3, 0.5);
  },

  update(A, dt, game) {
    const m = game.monster;
    for (const pr of A.props) {
      if (pr.state === 'armed') {
        const reach = VINE_REACH + m.r * 0.6;
        if (m.alive && !m.airborne && !m.hidden && dist(m.x, m.y, pr.x, pr.y) < reach) {
          pr.state = 'snap';
          pr.t = 0;
          pr.mx = Math.round(m.x);
          pr.my = Math.round(m.y);
          Sound.play('vine');
          Sound.play('boom', 0.3);
          FX.burst(m.x, m.y, '#5a8a3a', 26, 260, 5, 0.6);
          const by = game.players.find((q) => q.id === pr.by);
          A.hurtMonster(m, 0.02, m.x, m.y, by, 'rooted', 3.5, `${m.name} ist gefesselt!`);
        } else if (pr.t >= VINE_ARMED) {
          pr.state = 'cd';
          pr.t = VINE_CD * 0.5;
        }
      } else if (pr.state === 'snap') {
        if (pr.t >= 3.5) { pr.state = 'cd'; pr.t = 0; }
      } else if (pr.state === 'cd' && pr.t >= VINE_CD) {
        pr.state = 'ready';
        pr.t = 0;
      }
    }

    // Giftgasblasen steigen aus dem Schlamm
    A.gasT -= dt;
    if (A.gasT <= 0 && A.L.pools.length) {
      A.gasT = 3.5 + Math.random() * 3;
      const z = A.L.pools[Math.floor(Math.random() * A.L.pools.length)];
      // bevorzugt in der Nähe eines Jägers
      const target = game.players.filter((q) => q.alive)[0];
      let x = z.x + rand(-z.rx, z.rx) * 0.6;
      let y = z.y + rand(-z.ry, z.ry) * 0.6;
      if (target && Math.random() < 0.5) {
        const near = A.L.pools.find((q) => inZone(q, target.x, target.y));
        if (near) { x = target.x + rand(-40, 40); y = target.y + rand(-40, 40); }
      }
      A.hz.push({ kind: 'gas', x: Math.round(x), y: Math.round(y), r: 75, t: 0, fuse: 1.4 });
    }
    for (let i = A.hz.length - 1; i >= 0; i--) {
      const h = A.hz[i];
      h.t += dt;
      if (h.kind === 'gas' && !h.done && h.t >= h.fuse) {
        h.done = true;
        Sound.play('spit', 0.6);
        FX.burst(h.x, h.y, '#a8e07a', 18, 160, 6, 0.8);
        for (const p of game.players) {
          if (p.alive && !p.isIframe() && dist(p.x, p.y, h.x, h.y) < h.r + p.r * 0.5) p.addPoison(3.5, true);
        }
      }
      if (h.t >= h.fuse + 2.5) A.hz.splice(i, 1);
    }
  },

  paintFloor(g, rnd, L) {
    g.fillStyle = '#2f3b24';
    g.fillRect(0, 0, ARENA.w, ARENA.h);
    // Moos- und Grasflecken in verschiedenen Grüntönen
    for (let i = 0; i < 420; i++) {
      g.fillStyle = ['rgba(70,96,46,0.5)', 'rgba(52,72,36,0.55)', 'rgba(90,110,52,0.35)', 'rgba(40,52,30,0.5)'][Math.floor(rnd() * 4)];
      blobPath(g, rnd, rnd() * ARENA.w, rnd() * ARENA.h, 20 + rnd() * 60, 14 + rnd() * 40, 8);
      g.fill();
    }
    // Grashalme
    g.lineWidth = 1.5;
    for (let i = 0; i < 900; i++) {
      const x = rnd() * ARENA.w;
      const y = rnd() * ARENA.h;
      g.strokeStyle = ['#5f7d3a', '#6f8f44', '#4a6430'][Math.floor(rnd() * 3)];
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * 6, y - 5 - rnd() * 7);
      g.stroke();
    }
    // Schlammtümpel: matschiger Rand, dunkles Wasser mit Spiegelung
    for (const z of L.pools) {
      g.fillStyle = '#3a2e1e';
      zonePath(g, z, 22);
      g.fill();
      g.fillStyle = '#4a3a26';
      zonePath(g, z, 10);
      g.fill();
      const gr = g.createRadialGradient(z.x - z.rx * 0.3, z.y - z.ry * 0.3, 10, z.x, z.y, Math.max(z.rx, z.ry));
      gr.addColorStop(0, '#4a5a3a');
      gr.addColorStop(1, '#232a1a');
      g.fillStyle = gr;
      zonePath(g, z);
      g.fill();
      // Seerosenblätter und Schilf
      for (let k = 0; k < 6; k++) {
        const a = rnd() * TAU;
        const d = rnd() * 0.6;
        const x = z.x + Math.cos(a) * z.rx * d;
        const y = z.y + Math.sin(a) * z.ry * d;
        g.fillStyle = '#5a8a3a';
        g.beginPath();
        g.arc(x, y, 9 + rnd() * 6, 0.4, TAU - 0.1);
        g.lineTo(x, y);
        g.fill();
        if (rnd() < 0.3) { g.fillStyle = '#f0d8e8'; fillCircle(g, x + 2, y - 1, 3.5); }
      }
      g.strokeStyle = '#7d8a4a';
      g.lineWidth = 2.5;
      for (let k = 0; k < 14; k++) {
        const a = rnd() * TAU;
        const x = z.x + Math.cos(a) * (z.rx * 0.95 + 8);
        const y = z.y + Math.sin(a) * (z.ry * 0.95 + 8);
        for (let s = 0; s < 3; s++) {
          g.beginPath();
          g.moveTo(x + s * 4, y);
          g.lineTo(x + s * 4 + (rnd() - 0.5) * 8, y - 16 - rnd() * 14);
          g.stroke();
        }
      }
    }
    // Pilze
    for (let i = 0; i < 26; i++) {
      const x = ARENA.wall + 30 + rnd() * (ARENA.w - 2 * ARENA.wall - 60);
      const y = ARENA.wall + 30 + rnd() * (ARENA.h - 2 * ARENA.wall - 60);
      if (L.pools.some((z) => inZone(z, x, y, 20))) continue;
      for (let k = 0; k < 3; k++) {
        const px = x + (rnd() - 0.5) * 16;
        const py = y + (rnd() - 0.5) * 12;
        g.fillStyle = '#e8dcc0';
        g.fillRect(px - 1.5, py, 3, 6);
        g.fillStyle = rnd() < 0.5 ? '#c0503a' : '#b08a5a';
        fillEllipse(g, px, py, 6, 4);
        g.fillStyle = 'rgba(255,255,255,0.7)';
        fillCircle(g, px - 2, py - 1, 1.2);
      }
    }
    for (let i = 0; i < 6; i++) paintBone(g, 150 + rnd() * 1400, 150 + rnd() * 850, rnd() * TAU, 9 + rnd() * 6, '#c8c0a0');
    paintVignette(g, 'rgba(200,255,180,0.03)', 'rgba(0,10,0,0.5)');
  },

  drawGround(ctx, A, t) {
    // Wasserglanz auf den Tümpeln
    for (const z of A.L.pools) {
      ctx.strokeStyle = 'rgba(200,230,200,0.12)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        const r = ((t * 14 + k * 30) % 90);
        ctx.globalAlpha = 1 - r / 90;
        ctx.beginPath();
        ctx.ellipse(z.x + Math.sin(k * 2.1) * z.rx * 0.3, z.y + Math.cos(k * 1.7) * z.ry * 0.3, r, r * 0.55, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    for (const h of A.hz) {
      if (h.kind !== 'gas') continue;
      if (!h.done) {
        // Blubbern vor dem Ausbruch
        const k = h.t / h.fuse;
        ctx.fillStyle = `rgba(160,220,110,${0.1 + 0.25 * k})`;
        fillCircle(ctx, h.x, h.y, h.r * (0.5 + 0.5 * k));
        ctx.strokeStyle = `rgba(190,240,130,${0.4 + 0.4 * k})`;
        ctx.setLineDash([8, 6]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(200,250,150,0.8)';
        for (let i = 0; i < 5; i++) {
          const q = (h.t * 2 + i / 5) % 1;
          fillCircle(ctx, h.x + Math.cos(i * 2.4) * h.r * 0.4, h.y + Math.sin(i * 2.4) * h.r * 0.3, 2 + q * 5);
        }
      }
    }
    // Würgeranken
    for (const pr of A.props) this.drawVine(ctx, pr, t);
  },

  drawVine(ctx, pr, t) {
    const x = pr.x;
    const y = pr.y;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    fillEllipse(ctx, x + 3, y + 8, 36, 18);
    if (pr.state === 'snap') {
      // Ranken umschlingen die Stelle, an der das Monster steht
      const k = Math.min(1, pr.t / 0.25);
      ctx.strokeStyle = '#3e6a2a';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + t * 0.3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(lerp(x, pr.mx, 0.5) + Math.cos(a) * 40, lerp(y, pr.my, 0.5) + Math.sin(a) * 40,
          pr.mx + Math.cos(a) * 30 * k, pr.my + Math.sin(a) * 30 * k);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      return;
    }
    const armed = pr.state === 'armed';
    const ready = pr.state === 'ready';
    const open = armed ? 1 : ready ? 0.15 : 0;
    // Blätterkranz
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + Math.sin(t + i) * 0.05;
      const len = (ready || armed ? 30 : 18) + open * 10;
      ctx.fillStyle = i % 2 ? '#3e6a2a' : '#4e7e34';
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(4, 0);
      ctx.quadraticCurveTo(len * 0.5, -10, len, 0);
      ctx.quadraticCurveTo(len * 0.5, 10, 4, 0);
      ctx.fill();
      ctx.restore();
    }
    // Blüte / Fangmaul
    ctx.fillStyle = armed ? '#c0304a' : ready ? '#7a3a4a' : '#4a3a2a';
    fillCircle(ctx, x, y, 10 + open * 8);
    if (armed) {
      ctx.fillStyle = '#ffe0a0';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        fillCircle(ctx, x + Math.cos(a) * 13, y + Math.sin(a) * 13, 2.2);
      }
      ctx.strokeStyle = `rgba(255,120,140,${0.3 + 0.3 * Math.sin(t * 6)})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(x, y, VINE_REACH, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      drawPropRing(ctx, x, y, 44, 1 - pr.t / VINE_ARMED, '#ff8aa0');
    } else if (pr.state === 'cd') {
      drawPropRing(ctx, x, y, 40, pr.t / VINE_CD, '#8fd36a');
    }
  },

  drawOver(ctx, A, t) {
    // Nebelschwaden und Glühwürmchen
    for (let i = 0; i < 9; i++) {
      const x = ((i * 271 + t * (10 + i * 2)) % (ARENA.w + 400)) - 200;
      const y = (i * 137) % ARENA.h;
      const g = ctx.createRadialGradient(x, y, 10, x, y, 220);
      g.addColorStop(0, 'rgba(200,220,200,0.09)');
      g.addColorStop(1, 'rgba(200,220,200,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 220, y - 220, 440, 440);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 26; i++) {
      const x = (i * 467) % ARENA.w + Math.sin(t * 0.7 + i) * 40;
      const y = (i * 251) % ARENA.h + Math.cos(t * 0.9 + i * 1.3) * 30;
      const a = 0.4 + 0.4 * Math.sin(t * 3 + i * 2);
      glow(ctx, x, y, 14, `rgba(220,255,120,${0.35 * a})`);
      ctx.fillStyle = `rgba(240,255,170,${a})`;
      fillCircle(ctx, x, y, 1.8);
    }
    ctx.restore();
    // Gaswolken nach dem Ausbruch
    for (const h of A.hz) {
      if (h.kind !== 'gas' || !h.done) continue;
      const k = (h.t - h.fuse) / 2.5;
      ctx.fillStyle = `rgba(160,220,110,${0.35 * (1 - k)})`;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        fillCircle(ctx, h.x + Math.cos(a) * h.r * 0.5 * (0.6 + k), h.y + Math.sin(a) * h.r * 0.4 * (0.6 + k) - k * 30, h.r * 0.45);
      }
    }
  },
};
