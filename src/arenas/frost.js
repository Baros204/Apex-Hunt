'use strict';
// Frostkluft – vereiste Schlucht. Auf den Eisflächen rutscht man (schwer zu bremsen), das
// Monster schlittert nach einem Ansturm weiter. Frostwind-Böen schieben alle Jäger zur Seite.
// Interaktion: Eiszapfen hängen über markierten Stellen. Abschießen (Pfeil) oder im Kreis
// lockern (E) → er stürzt herab und friert das Monster kurz ein.

const ICICLE_CD = 32;
const ICICLE_FALL_E = 1.6;     // nach dem Lockern
const ICICLE_FALL_SHOT = 0.55; // nach einem Treffer
const ICE_FRICTION = 0.16;
const GUST_WARN = 1.2;
const GUST_DUR = 2.6;
const GUST_SPEED = 120;

ARENA_TYPES.frost = {
  name: 'Frostkluft',
  tint: 'rgba(120,170,255,0.22)',     // Farbstimmung (weiches Licht über dem Bild)
  desc: 'Vereiste Schlucht im Hochgebirge. Glattes Eis und eisige Böen.',
  hazardText: 'Glatteis · Frostwind schiebt die Jäger',
  interactText: 'Eiszapfen abschießen oder lockern (E): friert das Monster ein',
  color: '#9fdcff',
  walls: { base: '#1a2430', block: '#4a5a6c', edge: '#8aa8c4' },
  obstacle: { style: 'ice', spawn: 'rise', dust: '#d8f0ff', rubble: '#b8d8f0' },

  layout(rnd) {
    const sheets = [];
    const spots = [[0.3, 0.45], [0.7, 0.55], [0.5, 0.2], [0.5, 0.85]];
    for (const [fx, fy] of spots) {
      if (rnd() < 0.2) continue;
      sheets.push(makeZone(rnd, ARENA.w * fx + (rnd() - 0.5) * 140, ARENA.h * fy + (rnd() - 0.5) * 80, 150 + rnd() * 110, 90 + rnd() * 60));
    }
    return { sheets };
  },

  props(rnd) {
    const out = [];
    const cand = [[0.2, 0.25], [0.8, 0.25], [0.2, 0.75], [0.8, 0.75], [0.5, 0.5]];
    for (let i = cand.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [cand[i], cand[j]] = [cand[j], cand[i]];
    }
    for (const [fx, fy] of cand.slice(0, 3)) {
      out.push({ kind: 'icicle', x: Math.round(ARENA.w * fx + (rnd() - 0.5) * 80), y: Math.round(ARENA.h * fy + (rnd() - 0.5) * 60), r: 85, ur: 85, shootable: true });
    }
    return out;
  },

  reset(A) { A.hz = []; A.gustT = 12; },

  friction(A, x, y) { return A.L.sheets.some((z) => inZone(z, x, y)) ? ICE_FRICTION : 1; },

  promptText() { return 'Eiszapfen lockern (dann weg da!)'; },

  activate(A, pr) { this.loosen(A, pr, ICICLE_FALL_E); },

  onProjectile(A, pr) { this.loosen(A, pr, ICICLE_FALL_SHOT); },

  loosen(A, pr, fuse) {
    pr.state = 'falling';
    pr.t = 0;
    pr.fuse = fuse;
    Sound.play('shatter', 0.4);
    FX.burst(pr.x, pr.y - 95, '#e8f8ff', 8, 80, 3, 0.4);
  },

  update(A, dt, game) {
    const m = game.monster;
    for (const pr of A.props) {
      if (pr.state === 'falling' && pr.t >= pr.fuse) {
        pr.state = 'cd';
        pr.t = 0;
        FX.shake(0.7);
        FX.burst(pr.x, pr.y, '#e8f8ff', 40, 380, 5, 0.7);
        FX.burst(pr.x, pr.y, '#9fd0f0', 20, 260, 4, 0.6);
        Sound.play('shatter');
        Sound.play('boom', 0.6);
        const inR = (o) => dist(o.x, o.y, pr.x, pr.y) <= pr.r + o.r * 0.5;
        if (m.alive && inR(m)) A.hurtMonster(m, 0.06, pr.x, pr.y, null, 'frozen', 2.8, `${m.name} ist eingefroren!`);
        A.hurtPlayers(game, inR, { damage: 26, x: pr.x, y: pr.y, kb: 380 });
        A.damageCircle(pr.x, pr.y, pr.r, 2);
      } else if (pr.state === 'cd' && pr.t >= ICICLE_CD) {
        pr.state = 'ready';
        pr.t = 0;
      }
    }

    // Frostwind: kündigt sich mit Schneeschlieren an, schiebt dann alle Jäger
    A.gustT -= dt;
    if (A.gustT <= 0 && !A.hz.some((h) => h.kind === 'gust')) {
      A.gustT = 14 + Math.random() * 8;
      const a = Math.floor(Math.random() * 4) * (Math.PI / 2) + rand(-0.3, 0.3);
      A.hz.push({ kind: 'gust', t: 0, dx: Math.round(Math.cos(a) * 100) / 100, dy: Math.round(Math.sin(a) * 100) / 100 });
      Sound.play('wind');
    }
    A.wind = { x: 0, y: 0 };
    for (let i = A.hz.length - 1; i >= 0; i--) {
      const h = A.hz[i];
      h.t += dt;
      if (h.kind === 'gust') {
        if (h.t >= GUST_WARN && h.t < GUST_WARN + GUST_DUR) {
          const k = Math.sin(Math.PI * (h.t - GUST_WARN) / GUST_DUR);
          A.wind = { x: h.dx * GUST_SPEED * k, y: h.dy * GUST_SPEED * k };
        }
        if (h.t >= GUST_WARN + GUST_DUR) A.hz.splice(i, 1);
      }
    }
  },

  paintFloor(g, rnd, L) {
    // Schnee mit Verwehungen
    const base = g.createLinearGradient(0, 0, ARENA.w, ARENA.h);
    base.addColorStop(0, '#dce8f0');
    base.addColorStop(1, '#c4d4e2');
    g.fillStyle = base;
    g.fillRect(0, 0, ARENA.w, ARENA.h);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.45)' : 'rgba(150,175,200,0.18)';
      blobPath(g, rnd, rnd() * ARENA.w, rnd() * ARENA.h, 30 + rnd() * 80, 14 + rnd() * 30, 9);
      g.fill();
    }
    speckle(g, rnd, 600, ['rgba(255,255,255,0.8)', 'rgba(140,165,190,0.35)'], 1, 2.5, ARENA.wall);
    // dunkle Felsen schauen aus dem Schnee
    for (let i = 0; i < 18; i++) {
      const x = ARENA.wall + 40 + rnd() * (ARENA.w - 2 * ARENA.wall - 80);
      const y = ARENA.wall + 40 + rnd() * (ARENA.h - 2 * ARENA.wall - 80);
      g.fillStyle = '#6a7684';
      blobPath(g, rnd, x, y, 10 + rnd() * 14, 7 + rnd() * 8, 7);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.8)';
      blobPath(g, rnd, x - 2, y - 4, 8 + rnd() * 8, 4 + rnd() * 4, 6);
      g.fill();
    }
    // Eisflächen: blau, glatt, mit Rissen und Glanzstreifen
    for (const z of L.sheets) {
      g.fillStyle = 'rgba(255,255,255,0.7)';
      zonePath(g, z, 14);
      g.fill();
      const gr = g.createLinearGradient(z.x - z.rx, z.y - z.ry, z.x + z.rx, z.y + z.ry);
      gr.addColorStop(0, '#a8d4f0');
      gr.addColorStop(0.5, '#7ab4e0');
      gr.addColorStop(1, '#5a96c8');
      g.fillStyle = gr;
      zonePath(g, z);
      g.fill();
      g.save();
      zonePath(g, z);
      g.clip();
      g.strokeStyle = 'rgba(255,255,255,0.55)';
      g.lineWidth = 6;
      for (let k = 0; k < 4; k++) {
        const ox = z.x - z.rx + rnd() * z.rx * 2;
        g.beginPath();
        g.moveTo(ox, z.y - z.ry);
        g.lineTo(ox + z.ry * 0.8, z.y + z.ry);
        g.stroke();
      }
      g.strokeStyle = 'rgba(40,80,130,0.35)';
      g.lineWidth = 1.5;
      for (let k = 0; k < 10; k++) {
        let x = z.x + (rnd() - 0.5) * z.rx * 1.6;
        let y = z.y + (rnd() - 0.5) * z.ry * 1.6;
        g.beginPath();
        g.moveTo(x, y);
        for (let s = 0; s < 4; s++) {
          x += (rnd() - 0.5) * 50;
          y += (rnd() - 0.5) * 50;
          g.lineTo(x, y);
        }
        g.stroke();
      }
      g.restore();
    }
    for (let i = 0; i < 5; i++) paintBone(g, 150 + rnd() * 1400, 150 + rnd() * 850, rnd() * TAU, 9 + rnd() * 6, '#e8e0d0');
    paintVignette(g, 'rgba(255,255,255,0.04)', 'rgba(10,20,40,0.45)');
  },

  drawGround(ctx, A, t) {
    for (const pr of A.props) {
      if (pr.state === 'ready') {
        // Schatten der hängenden Zapfen + gestrichelter Kreis
        ctx.fillStyle = 'rgba(40,70,110,0.18)';
        fillEllipse(ctx, pr.x, pr.y, pr.r * 0.55, pr.r * 0.35);
        ctx.strokeStyle = `rgba(120,200,255,${0.35 + 0.15 * Math.sin(t * 2 + pr.id)})`;
        ctx.setLineDash([10, 8]);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pr.x, pr.y, pr.r, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (pr.state === 'falling') {
        TELE_UNB = true;
        drawTeleCircle(ctx, pr.x, pr.y, pr.r, pr.t / pr.fuse);
        TELE_UNB = false;
      } else if (pr.state === 'cd' && pr.t < 6) {
        // Splitter am Boden
        ctx.globalAlpha = 1 - pr.t / 6;
        ctx.fillStyle = '#e8f8ff';
        for (let i = 0; i < 10; i++) {
          const a = i * 2.39;
          const d = (i % 4) * 18 + 10;
          ctx.save();
          ctx.translate(pr.x + Math.cos(a) * d, pr.y + Math.sin(a) * d * 0.7);
          ctx.rotate(a);
          ctx.fillRect(-6, -2, 12, 4);
          ctx.restore();
        }
        ctx.globalAlpha = 1;
      }
    }
    // Böen-Warnung: Schneeschlieren in Windrichtung
    for (const h of A.hz) {
      if (h.kind !== 'gust') continue;
      const warn = h.t < GUST_WARN;
      const k = warn ? h.t / GUST_WARN : 1 - (h.t - GUST_WARN) / GUST_DUR;
      ctx.strokeStyle = `rgba(255,255,255,${(warn ? 0.25 : 0.5) * k + 0.1})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 70; i++) {
        const sx = (i * 241 + h.t * h.dx * 700) % ARENA.w;
        const sy = (i * 157 + h.t * h.dy * 700) % ARENA.h;
        const x = (sx + ARENA.w) % ARENA.w;
        const y = (sy + ARENA.h) % ARENA.h;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + h.dx * 40, y + h.dy * 40);
        ctx.stroke();
      }
    }
  },

  drawOver(ctx, A, t) {
    // hängende Eiszapfen (näher an der Kamera: groß und leicht versetzt)
    for (const pr of A.props) {
      let drop = 0;
      let grow = 1;
      if (pr.state === 'falling') {
        const k = pr.t / pr.fuse;
        drop = k > 0.6 ? ((k - 0.6) / 0.4) ** 2 : 0;
      } else if (pr.state === 'cd') grow = Math.min(1, pr.t / ICICLE_CD);
      if (pr.state === 'cd' && grow < 0.15) continue;
      const shake = pr.state === 'falling' ? Math.sin(t * 50) * 3 * (1 - drop) : Math.sin(t * 1.5 + pr.id) * 1.5;
      const baseY = pr.y - 95 + drop * 95;   // hängen knapp über der markierten Stelle
      for (let i = 0; i < 5; i++) {
        const ox = (i - 2) * 16 + shake;
        const len = (40 + ((i * 37) % 30)) * grow;
        const x = pr.x + ox;
        const y = baseY + Math.abs(i - 2) * 8;
        const g = ctx.createLinearGradient(x - 8, y, x + 8, y + len);
        g.addColorStop(0, 'rgba(235,250,255,0.95)');
        g.addColorStop(1, 'rgba(120,180,230,0.85)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x - 8, y);
        ctx.lineTo(x + 8, y);
        ctx.lineTo(x + 1, y + len);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(60,110,170,0.7)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (pr.state === 'ready') {
        ctx.fillStyle = 'rgba(200,240,255,0.7)';
        fillCircle(ctx, pr.x + 20, baseY + 20 + ((t * 40 + pr.id * 20) % 200), 2);
      }
      if (pr.state === 'cd') drawPropRing(ctx, pr.x, pr.y, 18, pr.t / ICICLE_CD, '#9fdcff');
    }
    // Schneefall
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const wx = A.wind.x * 0.02;
    for (let i = 0; i < 120; i++) {
      const sp = 30 + (i % 5) * 12;
      const x = ((i * 97 + t * (10 + wx * 600) + Math.sin(t + i) * 20) % ARENA.w + ARENA.w) % ARENA.w;
      const y = ((i * 61 + t * sp) % ARENA.h + ARENA.h) % ARENA.h;
      fillCircle(ctx, x, y, 1 + (i % 3) * 0.7);
    }
  },
};
