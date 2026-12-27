'use strict';
// Arena: vorgerenderter Boden mit Deko, Feuerschalen an den Wänden und zerstörbare Felsen.
//
// Felsen:
//  - blockieren Spieler, Monster und Geschosse (Deckung!)
//  - nehmen Schaden durch Monsterangriffe (Hiebe, Stampfer, Einschläge, Blitze, Geschosse)
//  - ein Ansturm gegen einen Felsen lässt das Monster taumeln – und beschädigt den Felsen schwer
//  - zerfallen nach einiger Zeit von selbst; später stürzen neue Felsen mit Vorwarnung herab

const ROCK_START = 3;
const ROCK_MAX = 4;
const ROCK_HP = 4;

const Arena = {
  floor: null,
  rocks: [],
  rubble: [],
  falling: [],
  braziers: [],
  respawnT: 0,

  init() {
    this.floor = this.buildFloor();
    const w = ARENA.w;
    const h = ARENA.h;
    const m = ARENA.wall / 2;
    this.braziers = [
      [w * 0.2, m], [w * 0.5, m], [w * 0.8, m],
      [w * 0.2, h - m], [w * 0.5, h - m], [w * 0.8, h - m],
      [m, h * 0.5], [w - m, h * 0.5],
    ].map(([x, y]) => ({ x, y, seed: rand(0, 100) }));
  },

  reset(game) {
    this.rocks = [];
    this.rubble = [];
    this.falling = [];
    this.respawnT = rand(18, 26);
    for (let i = 0; i < ROCK_START; i++) {
      const s = this.findSpot(game, 220, 220);
      if (s) this.rocks.push(this.makeRock(s.x, s.y));
    }
  },

  findSpot(game, minPlayer, minMonster) {
    const players = game.players || [];
    const mo = game.monster;
    for (let tries = 0; tries < 80; tries++) {
      const x = rand(ARENA.wall + 160, ARENA.w - ARENA.wall - 160);
      const y = rand(ARENA.wall + 160, ARENA.h - ARENA.wall - 160);
      if (players.some((p) => dist(x, y, p.x, p.y) < minPlayer)) continue;
      if (mo && dist(x, y, mo.x, mo.y) < minMonster + mo.r) continue;
      if (this.rocks.some((r) => dist(x, y, r.x, r.y) < 280)) continue;
      if (this.falling.some((f) => dist(x, y, f.x, f.y) < 280)) continue;
      return { x, y };
    }
    return null;
  },

  // Form (Größe, Umriss, Risse) hängt nur vom Startwert ab: im Mehrspieler wird nur
  // der Startwert übertragen, jeder Rechner baut dieselbe Form daraus.
  makeRock(x, y, seed = Math.floor(Math.random() * 1e9)) {
    const shape = this.rockShape(seed);
    return { x, y, seed, r: shape.r, verts: shape.verts, cracks: shape.cracks, hp: ROCK_HP, life: rand(70, 110), age: 0, flash: 0, wobble: 0 };
  },

  rockShape(seed) {
    const rnd = seededRandom(seed);
    const rr = (a, b) => a + rnd() * (b - a);
    const r = rr(36, 50);
    const n = 8 + Math.floor(rnd() * 3);
    const verts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rr(-0.15, 0.15);
      verts.push([Math.cos(a) * r * rr(0.82, 1.08), Math.sin(a) * r * rr(0.82, 1.08)]);
    }
    const cracks = [];
    for (let i = 0; i < 4; i++) {
      let a = rr(0, TAU);
      let cx = Math.cos(a) * r * 0.15;
      let cy = Math.sin(a) * r * 0.15;
      const pts = [[cx, cy]];
      for (let k = 0; k < 4; k++) {
        a += rr(-0.6, 0.6);
        cx += Math.cos(a) * r * 0.22;
        cy += Math.sin(a) * r * 0.22;
        pts.push([cx, cy]);
      }
      cracks.push(pts);
    }
    return { r, verts, cracks };
  },

  // ---------------- Update ----------------
  update(dt, game) {
    for (const rock of [...this.rocks]) {
      rock.age += dt;
      rock.flash -= dt;
      rock.wobble -= dt;
      const left = rock.life - rock.age;
      if (left < 8 && Math.random() < dt * 6) {
        FX.burst(rock.x + rand(-rock.r, rock.r) * 0.6, rock.y + rand(-rock.r, rock.r) * 0.6, '#8a8070', 2, 60, 3, 0.4);
      }
      if (left <= 0) this.breakRock(rock);
    }

    for (const f of [...this.falling]) {
      f.t += dt;
      if (f.t < f.fuse) continue;
      this.falling.splice(this.falling.indexOf(f), 1);
      FX.shake(0.35);
      FX.burst(f.x, f.y, '#9c9282', 24, 300, 5, 0.6);
      Sound.play('boom', 0.5);
      const m = game.monster;
      for (const p of game.players) {
        if (p.alive && dist(f.x, f.y, p.x, p.y) < f.r + p.r) {
          p.receiveHit({ damage: 18, x: f.x, y: f.y, kb: 380, counterable: false, src: null });
        }
      }
      if (m.alive && !m.airborne && dist(f.x, f.y, m.x, m.y) < f.r + m.r * 0.8) {
        // Felssturz auf das Monster: Schaden + Taumeln, der Fels zerbricht dabei
        m.takeDamage(40, { x: f.x, y: f.y, stagger: 140, big: true });
        this.rubble.push(this.makeRubble(f.x, f.y, f.r));
        Sound.play('crumble');
        continue;
      }
      this.rocks.push(this.makeRock(f.x, f.y));
    }

    if (this.rocks.length + this.falling.length < ROCK_MAX) {
      this.respawnT -= dt;
      if (this.respawnT <= 0) {
        const s = this.findSpot(game, 150, 170);
        if (s) this.falling.push({ x: s.x, y: s.y, r: 44, t: 0, fuse: 1.6 });
        this.respawnT = rand(20, 32);
      }
    }

    for (const rb of this.rubble) rb.life -= dt;
    this.rubble = this.rubble.filter((rb) => rb.life > 0);
  },

  // ---------------- Schaden an Felsen ----------------
  damageRock(rock, amount) {
    if (!this.rocks.includes(rock)) return;
    rock.hp -= amount;
    rock.flash = 0.08;
    rock.wobble = 0.2;
    FX.burst(rock.x, rock.y, '#a89e8c', 6, 180, 3, 0.35);
    Sound.play('rock');
    if (rock.hp <= 0) this.breakRock(rock);
  },

  breakRock(rock) {
    const i = this.rocks.indexOf(rock);
    if (i < 0) return;
    this.rocks.splice(i, 1);
    FX.burst(rock.x, rock.y, '#9c9282', 30, 320, 6, 0.7);
    FX.burst(rock.x, rock.y, '#6b6356', 16, 220, 4, 0.6);
    FX.shake(0.3);
    Sound.play('crumble');
    this.rubble.push(this.makeRubble(rock.x, rock.y, rock.r));
  },

  makeRubble(x, y, r) {
    const pieces = [];
    for (let i = 0; i < 9; i++) {
      const a = rand(0, TAU);
      const d = rand(0, r * 1.2);
      pieces.push([Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d), Math.round(rand(4, 10)), Math.round(rand(0, TAU) * 10) / 10]);
    }
    return { pieces, life: 12, max: 12 };
  },

  damageCircle(x, y, radius, amount) {
    for (const rock of [...this.rocks]) {
      if (dist(x, y, rock.x, rock.y) < radius + rock.r * 0.6) this.damageRock(rock, amount);
    }
  },

  damageCone(x, y, dir, range, halfArc, amount) {
    for (const rock of [...this.rocks]) {
      if (circleInCone(x, y, dir, range, halfArc, rock.x, rock.y, rock.r * 0.7)) this.damageRock(rock, amount);
    }
  },

  damageSegment(x1, y1, x2, y2, width, amount) {
    for (const rock of [...this.rocks]) {
      const q = closestOnSegment(rock.x, rock.y, x1, y1, x2, y2);
      if (dist(q.x, q.y, rock.x, rock.y) < width / 2 + rock.r * 0.7) this.damageRock(rock, amount);
    }
  },

  // Schiebt ein Objekt (x, y, r) aus allen Felsen heraus; gibt den berührten Felsen zurück
  collide(o) {
    let hit = null;
    for (const rock of this.rocks) {
      const d = dist(o.x, o.y, rock.x, rock.y);
      const min = rock.r * 0.9 + o.r;
      if (d < min) {
        const nx = d > 0.01 ? (o.x - rock.x) / d : 1;
        const ny = d > 0.01 ? (o.y - rock.y) / d : 0;
        o.x = rock.x + nx * min;
        o.y = rock.y + ny * min;
        hit = rock;
      }
    }
    return hit;
  },

  // Fängt ein Geschoss ab (Deckung)
  blockProjectile(x, y, r) {
    for (const rock of this.rocks) {
      if (dist(x, y, rock.x, rock.y) < rock.r * 0.9 + r) return rock;
    }
    return null;
  },

  // ---------------- Zeichnen ----------------
  drawGround(ctx, time) {
    // Lichtschein der Feuerschalen
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of this.braziers) {
      const flick = 0.85 + Math.sin(time * 9 + b.seed) * 0.08 + Math.sin(time * 23 + b.seed * 2) * 0.05;
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 150 * flick);
      g.addColorStop(0, 'rgba(255,150,60,0.22)');
      g.addColorStop(1, 'rgba(255,150,60,0)');
      ctx.fillStyle = g;
      ctx.fillRect(b.x - 160, b.y - 160, 320, 320);
    }
    ctx.restore();

    for (const rb of this.rubble) {
      ctx.globalAlpha = Math.min(1, rb.life / 3);
      ctx.fillStyle = '#6f675a';
      for (const [x, y, s, a] of rb.pieces) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.fillRect(-s / 2, -s / 2, s, s * 0.7);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;

    for (const f of this.falling) {
      const k = f.t / f.fuse;
      drawTeleCircle(ctx, f.x, f.y, f.r + 8, k);
      ctx.fillStyle = `rgba(0,0,0,${0.15 + 0.3 * k})`;
      fillEllipse(ctx, f.x, f.y + 6, f.r * (0.4 + 0.6 * k), f.r * 0.5 * (0.4 + 0.6 * k));
    }
  },

  drawRocks(ctx) {
    for (const rock of this.rocks) {
      const wob = rock.wobble > 0 ? Math.sin(rock.wobble * 80) * 2 : 0;
      ctx.save();
      ctx.translate(rock.x + wob, rock.y);
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      fillEllipse(ctx, 4, rock.r * 0.35, rock.r * 1.05, rock.r * 0.6);
      const path = (scale, dy) => {
        ctx.beginPath();
        rock.verts.forEach(([vx, vy], i) => (i ? ctx.lineTo(vx * scale, vy * scale + dy) : ctx.moveTo(vx * scale, vy * scale + dy)));
        ctx.closePath();
      };
      const white = rock.flash > 0;
      path(1, 0);
      ctx.fillStyle = white ? '#ffffff' : '#7d7466';
      ctx.fill();
      ctx.strokeStyle = '#3f3a32';
      ctx.lineWidth = 3;
      ctx.stroke();
      path(0.62, -rock.r * 0.15);
      ctx.fillStyle = white ? '#ffffff' : '#978d7c';
      ctx.fill();

      // Risse: je beschädigter oder älter, desto mehr
      const ageDmg = Math.max(0, (rock.age - (rock.life - 25)) / 25) * 2;
      const dmg = Math.min(4, ROCK_HP - rock.hp + ageDmg);
      ctx.strokeStyle = 'rgba(40,34,28,0.85)';
      ctx.lineWidth = 2;
      for (let i = 0; i < Math.ceil(dmg) && i < rock.cracks.length; i++) {
        ctx.beginPath();
        rock.cracks[i].forEach(([cx, cy], k) => (k ? ctx.lineTo(cx, cy) : ctx.moveTo(cx, cy)));
        ctx.stroke();
      }
      ctx.restore();
    }
  },

  drawAir(ctx) {
    for (const f of this.falling) {
      const remain = f.fuse - f.t;
      if (remain > 0.5) continue;
      const y = f.y - (remain / 0.5) * 360;
      ctx.fillStyle = '#7d7466';
      fillCircle(ctx, f.x, y, f.r * 0.85);
      ctx.fillStyle = '#978d7c';
      fillCircle(ctx, f.x - 6, y - 8, f.r * 0.45);
    }
  },

  drawBraziers(ctx, time) {
    for (const b of this.braziers) {
      ctx.fillStyle = '#2a2420';
      fillCircle(ctx, b.x, b.y, 14);
      ctx.strokeStyle = '#6b5a44';
      ctx.lineWidth = 3;
      ctx.stroke();
      const f1 = 9 + Math.sin(time * 14 + b.seed) * 2;
      const f2 = 6 + Math.sin(time * 19 + b.seed * 3) * 1.5;
      ctx.fillStyle = 'rgba(255,110,40,0.9)';
      fillCircle(ctx, b.x, b.y - 2, f1);
      ctx.fillStyle = 'rgba(255,200,80,0.95)';
      fillCircle(ctx, b.x + Math.sin(time * 11 + b.seed) * 2, b.y - 4, f2);
      ctx.fillStyle = 'rgba(255,250,210,0.9)';
      fillCircle(ctx, b.x, b.y - 4, 3);
      if (Math.random() < 0.05) {
        FX.particles.push({ x: b.x + rand(-5, 5), y: b.y - 6, vx: rand(-15, 15), vy: rand(-80, -40), size: 2, color: '#ffb347', life: 0.8, max: 0.8 });
      }
    }
  },

  // ---------------- Boden (einmal vorgerendert) ----------------
  buildFloor() {
    const c = document.createElement('canvas');
    c.width = ARENA.w;
    c.height = ARENA.h;
    const g = c.getContext('2d');
    const inner = (pad) => ({
      x: rand(ARENA.wall + pad, ARENA.w - ARENA.wall - pad),
      y: rand(ARENA.wall + pad, ARENA.h - ARENA.wall - pad),
    });

    g.fillStyle = '#5b5240';
    g.fillRect(0, 0, ARENA.w, ARENA.h);
    const tile = 85;
    for (let y = 0; y < ARENA.h; y += tile) {
      for (let x = 0; x < ARENA.w; x += tile) {
        const v = Math.random() * 14 - 7;
        g.fillStyle = `rgb(${91 + v},${82 + v},${64 + v})`;
        g.fillRect(x + 2, y + 2, tile - 4, tile - 4);
      }
    }
    // Erdflecken und Brandspuren
    for (let i = 0; i < 10; i++) {
      const p = inner(60);
      g.fillStyle = 'rgba(60,48,34,0.18)';
      fillEllipse(g, p.x, p.y, rand(50, 110), rand(30, 70), rand(0, TAU));
    }
    for (let i = 0; i < 5; i++) {
      const p = inner(100);
      g.fillStyle = 'rgba(30,20,15,0.22)';
      for (let k = 0; k < 6; k++) fillCircle(g, p.x + rand(-25, 25), p.y + rand(-25, 25), rand(8, 22));
    }
    // Risse
    g.strokeStyle = 'rgba(40,32,24,0.5)';
    g.lineWidth = 2;
    for (let i = 0; i < 40; i++) {
      let { x, y } = inner(0);
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += rand(-30, 30);
        y += rand(-30, 30);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(50,42,32,${rand(0.3, 0.6)})`;
      fillCircle(g, rand(0, ARENA.w), rand(0, ARENA.h), rand(3, 9));
    }
    // Grasbüschel an den Rändern
    g.strokeStyle = '#6f7d3a';
    g.lineWidth = 2;
    for (let i = 0; i < 46; i++) {
      const side = Math.floor(Math.random() * 4);
      const t = Math.random();
      const off = ARENA.wall + rand(6, 55);
      const x = side < 2 ? lerp(ARENA.wall + 20, ARENA.w - ARENA.wall - 20, t) : side === 2 ? off : ARENA.w - off;
      const y = side >= 2 ? lerp(ARENA.wall + 20, ARENA.h - ARENA.wall - 20, t) : side === 0 ? off : ARENA.h - off;
      for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.moveTo(x + k * 3 - 6, y);
        g.lineTo(x + k * 3 - 6 + rand(-5, 5), y - rand(6, 13));
        g.stroke();
      }
    }
    // Knochen und Schädel
    for (let i = 0; i < 8; i++) {
      const p = inner(80);
      const a = rand(0, TAU);
      const l = rand(9, 14);
      g.strokeStyle = '#d8cfb8';
      g.fillStyle = '#d8cfb8';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(p.x - Math.cos(a) * l, p.y - Math.sin(a) * l);
      g.lineTo(p.x + Math.cos(a) * l, p.y + Math.sin(a) * l);
      g.stroke();
      for (const s of [-1, 1]) {
        fillCircle(g, p.x + Math.cos(a) * l * s + Math.cos(a + 1.57) * 3, p.y + Math.sin(a) * l * s + Math.sin(a + 1.57) * 3, 3.5);
        fillCircle(g, p.x + Math.cos(a) * l * s - Math.cos(a + 1.57) * 3, p.y + Math.sin(a) * l * s - Math.sin(a + 1.57) * 3, 3.5);
      }
    }
    for (let i = 0; i < 3; i++) {
      const p = inner(120);
      g.fillStyle = '#e0d6bf';
      fillCircle(g, p.x, p.y, 10);
      g.fillRect(p.x - 6, p.y + 6, 12, 6);
      g.fillStyle = '#3a3026';
      fillCircle(g, p.x - 4, p.y - 1, 3);
      fillCircle(g, p.x + 4, p.y - 1, 3);
    }
    // Zerbrochene Klingen früherer Jäger
    for (let i = 0; i < 2; i++) {
      const p = inner(140);
      g.save();
      g.translate(p.x, p.y);
      g.rotate(rand(0, TAU));
      g.fillStyle = '#5a3d22';
      g.fillRect(-14, -2, 12, 4);
      g.fillStyle = '#6f747a';
      g.fillRect(-3, -6, 3, 12);
      g.fillStyle = '#9ca3aa';
      g.fillRect(0, -3, 26, 6);
      g.restore();
    }
    // Mittelkreis
    g.strokeStyle = 'rgba(30,24,18,0.35)';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(ARENA.w / 2, ARENA.h / 2, 260, 0, TAU);
    g.stroke();

    // Wände
    g.fillStyle = '#2e261d';
    g.fillRect(0, 0, ARENA.w, ARENA.wall);
    g.fillRect(0, ARENA.h - ARENA.wall, ARENA.w, ARENA.wall);
    g.fillRect(0, 0, ARENA.wall, ARENA.h);
    g.fillRect(ARENA.w - ARENA.wall, 0, ARENA.wall, ARENA.h);
    g.strokeStyle = '#6b5a44';
    g.lineWidth = 4;
    g.strokeRect(ARENA.wall, ARENA.wall, ARENA.w - ARENA.wall * 2, ARENA.h - ARENA.wall * 2);
    g.fillStyle = '#3d3226';
    for (let x = 0; x < ARENA.w; x += 60) {
      g.fillRect(x + 4, 6, 50, ARENA.wall - 14);
      g.fillRect(x + 4, ARENA.h - ARENA.wall + 8, 50, ARENA.wall - 14);
    }
    for (let y = 0; y < ARENA.h; y += 60) {
      g.fillRect(6, y + 4, ARENA.wall - 14, 50);
      g.fillRect(ARENA.w - ARENA.wall + 8, y + 4, ARENA.wall - 14, 50);
    }
    return c;
  },
};
