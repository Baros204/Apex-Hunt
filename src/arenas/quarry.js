'use strict';
// Felsenkessel – alter Steinbruch. Felsen stürzen von oben herab.
// Interaktion: Stützbalken an den Wänden lösen (E) → Felslawine auf die markierte Fläche davor.
// Lock das Monster darunter: schwerer Schaden und es liegt eine Weile begraben.

const QUARRY_CD = 35;
const QUARRY_ARM = 1.3;

ARENA_TYPES.quarry = {
  name: 'Felsenkessel',
  tint: 'rgba(255,200,130,0.16)',
  desc: 'Alter Steinbruch unter offenem Himmel. Von den Rändern bröckeln Felsen herab.',
  hazardText: 'Felsen stürzen von oben – Deckung, aber auch Gefahr',
  interactText: 'Stützbalken lösen (E): Felslawine auf das Monster',
  color: '#d8b27a',
  walls: { base: '#2e261d', block: '#5a4b39', edge: '#7a6448' },
  obstacle: { style: 'rock', spawn: 'fall', dust: '#a89e8c', rubble: '#6f675a' },

  layout(rnd) {
    // Sandverwehungen und Steinplatten-Inseln (nur Deko)
    const dunes = [];
    for (let i = 0; i < 6; i++) dunes.push(makeZone(rnd, 200 + rnd() * 1300, 180 + rnd() * 800, 90 + rnd() * 120, 50 + rnd() * 70));
    return { dunes };
  },

  // drei Gerüste an den Wänden; die Lawinenfläche liegt davor
  props(rnd) {
    const w = ARENA.w;
    const h = ARENA.h;
    const t = ARENA.wall;
    const spots = [
      { x: w * (0.25 + rnd() * 0.1), y: t + 6, nx: 0, ny: 1 },
      { x: w * (0.65 + rnd() * 0.1), y: t + 6, nx: 0, ny: 1 },
      { x: rnd() < 0.5 ? t + 6 : w - t - 6, y: h * (0.55 + rnd() * 0.15), nx: 0, ny: 0 },
    ];
    spots[2].nx = spots[2].x < w / 2 ? 1 : -1;
    return spots.map((s) => ({
      kind: 'beam', x: Math.round(s.x), y: Math.round(s.y), nx: s.nx, ny: s.ny, r: 30,
      ux: Math.round(s.x + s.nx * 40), uy: Math.round(s.y + s.ny * 40), ur: 80,
      zx: Math.round(s.x + s.nx * 200), zy: Math.round(s.y + s.ny * 200), zr: 140,
    }));
  },

  promptText() { return 'Felslawine auslösen'; },

  activate(A, pr, p) {
    pr.state = 'arming';
    pr.t = 0;
    pr.by = p.id;
    Sound.play('creak');
    FX.burst(pr.x, pr.y, '#a89e8c', 10, 160, 3, 0.5);
  },

  update(A, dt, game) {
    const m = game.monster;
    for (const pr of A.props) {
      if (pr.state === 'arming') {
        if (Math.random() < dt * 14) FX.burst(pr.zx + rand(-pr.zr, pr.zr) * 0.7, pr.zy + rand(-pr.zr, pr.zr) * 0.7, '#a89e8c', 1, 60, 3, 0.4);
        if (pr.t >= QUARRY_ARM) {
          pr.state = 'cd';
          pr.t = 0;
          const by = game.players.find((q) => q.id === pr.by);
          FX.shake(1.0);
          FX.burst(pr.zx, pr.zy, '#a89e8c', 50, 420, 7, 0.9);
          FX.burst(pr.zx, pr.zy, '#5a4b39', 26, 300, 6, 0.8);
          Sound.play('boom', 1);
          Sound.play('crumble');
          const inZone = (o) => dist(o.x, o.y, pr.zx, pr.zy) <= pr.zr + o.r * 0.5;
          if (m.alive && inZone(m)) {
            A.hurtMonster(m, 0.07, pr.zx, pr.zy, by, 'buried', 2.8, `${m.name} wird verschüttet!`);
          }
          A.hurtPlayers(game, inZone, { damage: 30, x: pr.zx, y: pr.zy, kb: 420 });
          A.damageCircle(pr.zx, pr.zy, pr.zr, 99);
          // Schutt bleibt liegen: ein neuer Fels als Deckung
          A.rocks.push(A.makeRock(pr.zx + rand(-30, 30), pr.zy + rand(-30, 30)));
          A.rubble.push(A.makeRubble(pr.zx, pr.zy, pr.zr * 0.8));
        }
      } else if (pr.state === 'cd' && pr.t >= QUARRY_CD) {
        pr.state = 'ready';
        pr.t = 0;
      }
    }
  },

  paintFloor(g, rnd, L) {
    // Sandsteinplatten
    g.fillStyle = '#6b5a42';
    g.fillRect(0, 0, ARENA.w, ARENA.h);
    const tile = 96;
    for (let y = 0; y < ARENA.h; y += tile) {
      const off = (y / tile) % 2 ? tile / 2 : 0;
      for (let x = -tile; x < ARENA.w; x += tile) {
        const v = (rnd() - 0.5) * 20;
        const tx = x + off;
        g.fillStyle = shade('#8a7656', v);
        g.fillRect(tx + 3, y + 3, tile - 6, tile - 6);
        g.fillStyle = 'rgba(255,240,210,0.07)';
        g.fillRect(tx + 3, y + 3, tile - 6, 4);
        g.fillStyle = 'rgba(0,0,0,0.12)';
        g.fillRect(tx + 3, y + tile - 7, tile - 6, 4);
        // Meißelspuren
        if (rnd() < 0.35) {
          g.strokeStyle = 'rgba(60,45,30,0.25)';
          g.lineWidth = 1.5;
          for (let k = 0; k < 4; k++) {
            const sx = tx + 14 + rnd() * (tile - 28);
            const sy = y + 14 + rnd() * (tile - 28);
            g.beginPath();
            g.moveTo(sx, sy);
            g.lineTo(sx + 8, sy + 3);
            g.stroke();
          }
        }
        // kaputte Platte
        if (rnd() < 0.08) {
          g.fillStyle = 'rgba(70,55,38,0.6)';
          blobPath(g, rnd, tx + tile / 2, y + tile / 2, tile * 0.32, tile * 0.28, 8);
          g.fill();
        }
      }
    }
    // Sandverwehungen
    for (const z of L.dunes) {
      for (let k = 0; k < 4; k++) {
        g.fillStyle = `rgba(214,184,130,${0.12 + k * 0.05})`;
        zonePath(g, { x: z.x, y: z.y, rx: z.rx * (1 - k * 0.18), ry: z.ry * (1 - k * 0.18), k: z.k });
        g.fill();
      }
    }
    speckle(g, rnd, 900, ['rgba(60,45,30,0.35)', 'rgba(150,130,100,0.35)', 'rgba(40,30,20,0.25)'], 1, 3, ARENA.wall);
    speckle(g, rnd, 120, ['#6f675a', '#857a68', '#5a5246'], 3, 7, ARENA.wall + 10);
    crackLines(g, rnd, 26, 'rgba(45,34,24,0.45)', 5, 26, 2);
    // Grasbüschel an den Rändern
    g.strokeStyle = '#7d8a3c';
    g.lineWidth = 2;
    for (let i = 0; i < 60; i++) {
      const side = Math.floor(rnd() * 4);
      const t = rnd();
      const off = ARENA.wall + 6 + rnd() * 50;
      const x = side < 2 ? lerp(ARENA.wall + 20, ARENA.w - ARENA.wall - 20, t) : side === 2 ? off : ARENA.w - off;
      const y = side >= 2 ? lerp(ARENA.wall + 20, ARENA.h - ARENA.wall - 20, t) : side === 0 ? off : ARENA.h - off;
      for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.moveTo(x + k * 3 - 6, y);
        g.lineTo(x + k * 3 - 6 + (rnd() - 0.5) * 10, y - 6 - rnd() * 8);
        g.stroke();
      }
    }
    for (let i = 0; i < 8; i++) paintBone(g, 150 + rnd() * 1400, 150 + rnd() * 850, rnd() * TAU, 9 + rnd() * 6);
    // alter Lorenwagen-Schienenstrang
    g.strokeStyle = 'rgba(60,50,40,0.6)';
    g.lineWidth = 5;
    const ry = 300 + rnd() * 500;
    for (const dy of [-14, 14]) {
      g.beginPath();
      g.moveTo(ARENA.wall, ry + dy);
      g.bezierCurveTo(500, ry + dy - 80, 1100, ry + dy + 90, ARENA.w - ARENA.wall, ry + dy);
      g.stroke();
    }
    paintVignette(g, 'rgba(255,230,180,0.05)', 'rgba(20,10,0,0.35)');
  },

  drawGround(ctx, A, t) {
    for (const pr of A.props) {
      if (pr.state === 'arming') {
        TELE_UNB = true;
        drawTeleCircle(ctx, pr.zx, pr.zy, pr.zr, pr.t / QUARRY_ARM);
        TELE_UNB = false;
      } else if (pr.state === 'ready') {
        // gestrichelte Markierung: hier landet die Lawine
        ctx.strokeStyle = 'rgba(255,220,150,0.28)';
        ctx.setLineDash([12, 10]);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(pr.zx, pr.zy, pr.zr, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  },

  // Gerüst mit aufgestapelten Felsbrocken auf der Mauer
  drawOver(ctx, A, t) {
    for (const pr of A.props) {
      ctx.save();
      ctx.translate(pr.x, pr.y);
      ctx.rotate(Math.atan2(pr.ny, pr.nx) - Math.PI / 2);
      const shakeX = pr.state === 'arming' ? Math.sin(t * 60) * 2 : 0;
      ctx.translate(shakeX, 0);
      // Balken
      ctx.fillStyle = '#6b4a2a';
      ctx.strokeStyle = '#2e1e10';
      ctx.lineWidth = 2;
      for (const sx of [-30, 30]) {
        ctx.fillRect(sx - 5, -10, 10, 46);
        ctx.strokeRect(sx - 5, -10, 10, 46);
      }
      ctx.fillRect(-38, 18, 76, 9);
      ctx.strokeRect(-38, 18, 76, 9);
      ctx.strokeStyle = '#4a321a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-30, 30);
      ctx.lineTo(30, -6);
      ctx.moveTo(30, 30);
      ctx.lineTo(-30, -6);
      ctx.stroke();
      // Brocken (bei Abklingzeit weniger)
      const full = pr.state === 'cd' ? Math.min(1, pr.t / QUARRY_CD) : 1;
      const stones = [[-18, -14, 15], [6, -18, 18], [24, -10, 12], [-4, -2, 13], [-26, 0, 10]];
      for (let i = 0; i < stones.length; i++) {
        if (i / stones.length >= full) break;
        const [sx, sy, sr] = stones[i];
        ctx.fillStyle = '#8c8170';
        fillCircle(ctx, sx, sy, sr);
        ctx.fillStyle = 'rgba(230,220,200,0.35)';
        fillCircle(ctx, sx - sr * 0.3, sy - sr * 0.3, sr * 0.45);
        ctx.strokeStyle = '#3a342c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
      if (pr.state === 'cd') drawPropRing(ctx, pr.ux, pr.uy, 14, pr.t / QUARRY_CD, '#d8b27a');
    }
    // Staubkörner im Licht
    ctx.fillStyle = 'rgba(255,240,200,0.35)';
    for (let i = 0; i < 40; i++) {
      const x = ((i * 397 + t * (8 + (i % 5) * 3)) % ARENA.w);
      const y = ((i * 211 + Math.sin(t * 0.5 + i) * 30) % ARENA.h + ARENA.h) % ARENA.h;
      fillCircle(ctx, x, y, 1.2 + (i % 3) * 0.6);
    }
  },
};
