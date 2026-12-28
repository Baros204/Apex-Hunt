'use strict';
// Glutkessel – Vulkankrater. Lavarisse ziehen sich über den Boden und brechen immer wieder aus
// (vorher glühen sie hell auf). Das trifft Jäger UND Monster.
// Interaktion: Magmaventil aufdrehen (E) → alle Risse brechen nach kurzer Warnung gleichzeitig aus.
// Steht das Monster dann auf einem Riss, brennt es lichterloh.

const LAVA_WARN = 1.4;
const LAVA_BURN = 0.9;
const LAVA_W = 30;
const VENT_CD = 30;
const VENT_WARN = 1.0;

function lavaNear(f, x, y, pad) {
  for (let i = 1; i < f.pts.length; i++) {
    const a = f.pts[i - 1];
    const b = f.pts[i];
    const q = closestOnSegment(x, y, a[0], a[1], b[0], b[1]);
    if (dist(q.x, q.y, x, y) <= LAVA_W / 2 + pad) return true;
  }
  return false;
}

ARENA_TYPES.volcano = {
  name: 'Glutkessel',
  tint: 'rgba(255,110,40,0.2)',
  desc: 'Krater eines schlafenden Vulkans. Lavarisse brechen immer wieder auf.',
  hazardText: 'Lavarisse flammen auf – trifft Jäger und Monster',
  interactText: 'Magmaventil (E): alle Risse brechen sofort aus',
  color: '#ff7a3a',
  walls: { base: '#160f0e', block: '#3a2a26', edge: '#6a3020' },
  obstacle: { style: 'basalt', spawn: 'rise', dust: '#3a3034', rubble: '#2a2427' },

  layout(rnd) {
    // 4 Risse quer durch die Arena, je als Zickzack-Linie
    const fissures = [];
    const m = ARENA.wall + 120;
    for (let i = 0; i < 4; i++) {
      const horiz = i % 2 === 0;
      let x = horiz ? m : m + rnd() * (ARENA.w - 2 * m);
      let y = horiz ? m + rnd() * (ARENA.h - 2 * m) : m;
      const ang0 = horiz ? 0 : Math.PI / 2;
      let a = ang0 + (rnd() - 0.5) * 0.6;
      const pts = [[Math.round(x), Math.round(y)]];
      const len = 520 + rnd() * 380;
      let trav = 0;
      while (trav < len) {
        const step = 60 + rnd() * 50;
        a = ang0 + clamp(a - ang0 + (rnd() - 0.5) * 0.9, -0.7, 0.7);
        x = clamp(x + Math.cos(a) * step, m, ARENA.w - m);
        y = clamp(y + Math.sin(a) * step, m, ARENA.h - m);
        pts.push([Math.round(x), Math.round(y)]);
        trav += step;
      }
      // Riss in die Mitte der Arena verschieben, damit nicht alle am Rand kleben
      fissures.push({ pts });
    }
    // Spawnpunkte der Spieler/Monster frei halten: Risse, die durch die Startpunkte laufen, kürzen
    for (const f of fissures) {
      f.pts = f.pts.filter(([px, py]) => dist(px, py, ARENA.w / 2, ARENA.h * 0.75) > 140 && dist(px, py, ARENA.w / 2, ARENA.h * 0.32) > 140);
    }
    return { fissures: fissures.filter((f) => f.pts.length >= 3) };
  },

  props(rnd) {
    const t = ARENA.wall;
    return [
      { kind: 'vent', x: t + 70, y: Math.round(ARENA.h * (0.3 + rnd() * 0.4)), r: 34 },
      { kind: 'vent', x: ARENA.w - t - 70, y: Math.round(ARENA.h * (0.3 + rnd() * 0.4)), r: 34 },
    ];
  },

  reset(A) {
    A.hz = A.L.fissures.map((f, i) => ({ i, ph: 'idle', t: 0, next: 6 + i * 3.5 + Math.random() * 3, hits: [], boost: false }));
  },

  blocksSpot(A, x, y) { return A.L.fissures.some((f) => lavaNear(f, x, y, 60)); },

  promptText() { return 'Magmaventil aufdrehen'; },

  activate(A, pr, p) {
    pr.state = 'cd';
    pr.t = 0;
    Sound.play('creak');
    Sound.play('warn');
    FX.banner('Magma steigt!', '#ff8a3a', 1.4, 'Alle Lavarisse brechen gleich aus');
    for (const h of A.hz) {
      h.ph = 'warn';
      h.t = LAVA_WARN - VENT_WARN;
      h.boost = true;
      h.by = p.id;
    }
  },

  update(A, dt, game) {
    const m = game.monster;
    for (const pr of A.props) if (pr.state === 'cd' && pr.t >= VENT_CD) { pr.state = 'ready'; pr.t = 0; }
    for (const h of A.hz) {
      const f = A.L.fissures[h.i];
      h.t += dt;
      if (h.ph === 'idle') {
        if (h.t >= h.next) { h.ph = 'warn'; h.t = 0; }
      } else if (h.ph === 'warn') {
        if (h.t >= LAVA_WARN) {
          h.ph = 'burn';
          h.t = 0;
          h.hits = [];
          Sound.play('sizzle');
          FX.shake(0.25);
          const mid = f.pts[Math.floor(f.pts.length / 2)];
          FX.burst(mid[0], mid[1], '#ff8a3a', 20, 260, 5, 0.6);
        }
      } else if (h.ph === 'burn') {
        for (const p of game.players) {
          if (!p.alive || h.hits.includes(p.id) || !lavaNear(f, p.x, p.y, p.r * 0.6)) continue;
          h.hits.push(p.id);
          p.receiveHit({ damage: 22, x: p.x, y: p.y - 1, kb: 260, counterable: false, src: null });
        }
        if (m.alive && !h.hits.includes('m') && lavaNear(f, m.x, m.y, m.r * 0.6)) {
          h.hits.push('m');
          const by = game.players.find((q) => q.id === h.by);
          if (h.boost) A.hurtMonster(m, 0.06, m.x, m.y, by, 'burn', 2.0, `${m.name} steht in Flammen!`);
          else A.hurtMonster(m, 0.02, m.x, m.y, null, 'burn', 0, '');
        }
        if (h.t >= LAVA_BURN) {
          h.ph = 'idle';
          h.t = 0;
          h.boost = false;
          h.next = 9 + Math.random() * 8;
        }
      }
    }
  },

  paintFloor(g, rnd, L) {
    g.fillStyle = '#1c1517';
    g.fillRect(0, 0, ARENA.w, ARENA.h);
    // abgekühlte Lavakruste: unregelmäßige Platten mit glimmenden Fugen
    const cell = 86;
    for (let y = 0; y < ARENA.h + cell; y += cell) {
      for (let x = 0; x < ARENA.w + cell; x += cell) {
        const cx = x + (rnd() - 0.5) * 30;
        const cy = y + (rnd() - 0.5) * 30;
        g.fillStyle = shade('#2c2426', (rnd() - 0.5) * 12);
        blobPath(g, rnd, cx, cy, cell * 0.56, cell * 0.52, 7);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.02)';
        blobPath(g, rnd, cx - 6, cy - 6, cell * 0.3, cell * 0.25, 6);
        g.fill();
      }
    }
    g.strokeStyle = 'rgba(255,90,30,0.12)';
    crackLines(g, rnd, 60, 'rgba(255,90,30,0.14)', 4, 22, 2);
    speckle(g, rnd, 700, ['rgba(0,0,0,0.25)', 'rgba(90,80,80,0.3)', 'rgba(140,60,30,0.2)'], 1, 3, ARENA.wall);
    // Ascheflecken
    for (let i = 0; i < 14; i++) {
      g.fillStyle = 'rgba(120,110,110,0.12)';
      blobPath(g, rnd, 150 + rnd() * 1400, 150 + rnd() * 850, 60 + rnd() * 90, 40 + rnd() * 60, 10);
      g.fill();
    }
    // Risse: verkohlter Rand, darunter dunkle Glut (das Leuchten kommt dynamisch)
    for (const f of L.fissures) {
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const [w, col] of [[LAVA_W + 22, 'rgba(10,6,6,0.55)'], [LAVA_W + 6, '#1a0e0a'], [LAVA_W - 8, '#8a2a08'], [LAVA_W - 20, '#d8601a']]) {
        g.strokeStyle = col;
        g.lineWidth = w;
        g.beginPath();
        f.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
      }
    }
    for (let i = 0; i < 6; i++) paintBone(g, 150 + rnd() * 1400, 150 + rnd() * 850, rnd() * TAU, 9 + rnd() * 6, '#8a7e70');
    paintVignette(g, 'rgba(255,120,40,0.04)', 'rgba(10,0,0,0.5)');
  },

  drawGround(ctx, A, t) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const h of A.hz) {
      const f = A.L.fissures[h.i];
      if (!f) continue;
      const path = () => {
        ctx.beginPath();
        f.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      };
      let heat = 0.35 + 0.1 * Math.sin(t * 2 + h.i);
      if (h.ph === 'warn') heat = 0.5 + 0.5 * (h.t / LAVA_WARN) + 0.15 * Math.sin(t * 30);
      if (h.ph === 'burn') heat = 1.2;
      // Glühen
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255,90,20,${0.12 * heat})`;
      ctx.lineWidth = LAVA_W + 40 * heat;
      path();
      ctx.stroke();
      ctx.restore();
      // flüssige Lava
      ctx.strokeStyle = `rgba(255,${Math.round(100 + 80 * Math.min(1, heat))},40,${0.55 + 0.4 * Math.min(1, heat)})`;
      ctx.lineWidth = LAVA_W - 10 + (h.ph === 'burn' ? 8 : 0);
      path();
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,230,140,${0.25 + 0.5 * Math.min(1, heat)})`;
      ctx.lineWidth = 4;
      ctx.setLineDash([18, 26]);
      ctx.lineDashOffset = -t * 30;
      path();
      ctx.stroke();
      ctx.setLineDash([]);
      if (h.ph === 'warn') {
        // Warnung: Gefahrenstreifen am Rand
        TELE_UNB = h.boost;
        ctx.strokeStyle = `rgba(${teleRGB()},${0.25 + 0.4 * (h.t / LAVA_WARN)})`;
        ctx.lineWidth = LAVA_W + 26;
        path();
        ctx.stroke();
        TELE_UNB = false;
      }
      if (h.ph === 'burn') {
        // Flammenzungen entlang des Risses
        const k = h.t / LAVA_BURN;
        for (let i = 1; i < f.pts.length; i++) {
          const [ax, ay] = f.pts[i - 1];
          const [bx, by] = f.pts[i];
          for (let s = 0; s < 3; s++) {
            const q = (s + 0.5) / 3;
            const x = lerp(ax, bx, q);
            const y = lerp(ay, by, q);
            const hgt = (18 + 26 * Math.sin(Math.PI * k)) * (0.7 + 0.3 * Math.sin(t * 25 + i * 3 + s));
            ctx.fillStyle = 'rgba(255,120,30,0.8)';
            fillEllipse(ctx, x, y - hgt * 0.5, 12, hgt * 0.7);
            ctx.fillStyle = 'rgba(255,220,120,0.85)';
            fillEllipse(ctx, x, y - hgt * 0.35, 6, hgt * 0.4);
          }
        }
      }
    }
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    // Magmaventile
    for (const pr of A.props) {
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      fillEllipse(ctx, 4, 10, 40, 22);
      ctx.fillStyle = '#2b2326';
      fillCircle(ctx, 0, 0, 32);
      ctx.strokeStyle = '#0d0a0b';
      ctx.lineWidth = 3;
      ctx.stroke();
      const hot = pr.state === 'cd' ? 1 - Math.min(1, pr.t / 3) : 0.35 + 0.15 * Math.sin(t * 3);
      ctx.fillStyle = `rgba(255,${Math.round(90 + 90 * hot)},30,${0.5 + 0.5 * hot})`;
      fillCircle(ctx, 0, 0, 18);
      // Handrad
      ctx.rotate(pr.state === 'cd' ? Math.min(1, pr.t / 0.6) * 3 : 0);
      ctx.strokeStyle = '#9a8a78';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, TAU);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos((i * TAU) / 3) * 22, Math.sin((i * TAU) / 3) * 22);
        ctx.stroke();
      }
      ctx.fillStyle = '#c8b8a0';
      fillCircle(ctx, 0, 0, 5);
      ctx.restore();
      if (pr.state === 'cd') drawPropRing(ctx, pr.x, pr.y, 40, pr.t / VENT_CD, '#ff8a3a');
    }
  },

  drawOver(ctx, A, t) {
    // aufsteigende Glutfunken und warmes Licht
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 50; i++) {
      const life = (t * (0.18 + (i % 7) * 0.02) + i * 0.137) % 1;
      const x = (i * 331) % ARENA.w + Math.sin(t + i) * 20;
      const y = ARENA.h - ((i * 173) % ARENA.h) - life * 260;
      ctx.fillStyle = `rgba(255,${120 + (i % 4) * 30},40,${0.6 * (1 - life)})`;
      fillCircle(ctx, x, y, 1.5 + (i % 3));
    }
    for (const pr of A.props) glow(ctx, pr.x, pr.y, 90, 'rgba(255,100,30,0.25)');
    ctx.restore();
  },
};
