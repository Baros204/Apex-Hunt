'use strict';
// Arena-Kern: Boden, Hindernisse (Deckung), Gefahrenzonen und interaktive Objekte.
// Die einzelnen Arenen stehen in src/arenas/ und füllen ARENA_TYPES.<name>:
//
//   name, desc: ['…'], hazardText, interactText, color, walls: { base, block, edge }
//   obstacle: { style: 'rock'|'basalt'|'stump'|'ice', spawn: 'fall'|'rise', dust, rubble }
//   layout(rnd)               → statische Zonen (aus dem Startwert, auf allen Rechnern gleich)
//   props(rnd, L)             → interaktive Objekte [{ kind, x, y, r, … }]
//   paintFloor(g, rnd, L)     → Boden einmal vorrendern
//   update(A, dt, game)       → Gefahren und Objekte (nur Host)
//   activate(A, prop, player) → Spieler drückt E am Objekt
//   onProjectile(A, prop, p)  → Pfeil/Geschoss eines Spielers trifft das Objekt (optional)
//   speedMult(A, x, y), friction(A, x, y)   → Schlamm bremst, Eis rutscht (optional)
//   drawGround(ctx, A, t), drawOver(ctx, A, t)   → Darstellung unter/über den Figuren
//   promptText(prop) → Hinweis über dem Objekt
//
// Hindernisse:
//  - blockieren Spieler, Monster und Geschosse (Deckung!)
//  - nehmen Schaden durch Monsterangriffe, ein Ansturm dagegen lässt das Monster taumeln
//  - zerfallen nach einiger Zeit; neue stürzen herab oder wachsen aus dem Boden

const ROCK_START = 3;
const ROCK_MAX = 4;
const ROCK_HP = 4;
const ROCK_COVER = 0.85;   // Anteil des Radius, der vor Explosionen schützt
const PROP_USE_RANGE = 75;

const ARENA_TYPES = {};
const ARENA_ORDER = ['quarry', 'volcano', 'swamp', 'frost'];

// Teile der Umgebung, die Schaden machen (Felssturz, Lava …), zählen nicht als Trefferzone
const ENV_PART = { name: 'Umgebung', mult: 1 };

const Arena = {
  key: 'quarry',
  type: null,
  seed: 1,
  L: null,            // statisches Layout
  floor: null,
  floors: {},         // vorgerenderte Böden (Schlüssel + Startwert)
  rocks: [],
  rubble: [],
  falling: [],
  props: [],          // interaktive Objekte (werden übertragen)
  hz: [],             // aktive Arena-Gefahren (werden übertragen)
  wind: { x: 0, y: 0 },
  respawnT: 0,

  init() { this.setup('quarry', 1); },

  // Arena wählen und Boden bauen. Gleicher Schlüssel + Startwert = gleiche Arena überall.
  setup(key, seed) {
    if (!ARENA_TYPES[key]) key = ARENA_ORDER[0];
    this.key = key;
    this.type = ARENA_TYPES[key];
    this.seed = seed >>> 0;
    this.L = this.type.layout ? this.type.layout(seededRandom(this.seed)) : {};
    this.props = this.type.props ? this.type.props(seededRandom(this.seed + 7), this.L) : [];
    this.props.forEach((p, i) => Object.assign(p, { id: i, state: p.state || 'ready', t: 0 }));
    this.hz = [];
    this.wind = { x: 0, y: 0 };
    this.floor = this.buildFloor(key, this.seed);
  },

  buildFloor(key, seed) {
    const id = key + ':' + seed;
    if (this.floors[id]) return this.floors[id];
    const c = document.createElement('canvas');
    c.width = ARENA.w;
    c.height = ARENA.h;
    const g = c.getContext('2d');
    const T = ARENA_TYPES[key];
    const L = T.layout ? T.layout(seededRandom(seed)) : {};
    T.paintFloor(g, seededRandom(seed + 99), L);
    paintWalls(g, T.walls);
    // nur wenige Böden behalten (Speicher)
    const keys = Object.keys(this.floors);
    if (keys.length > 6) delete this.floors[keys[0]];
    this.floors[id] = c;
    return c;
  },

  reset(game) {
    this.rocks = [];
    this.rubble = [];
    this.falling = [];
    this.respawnT = rand(18, 26);
    for (const p of this.props) { p.state = p.startState || 'ready'; p.t = 0; }
    this.hz = [];
    this.wind = { x: 0, y: 0 };
    if (this.type.reset) this.type.reset(this, game);
    for (let i = 0; i < ROCK_START; i++) {
      const s = this.findSpot(game, 220, 220);
      if (s) this.rocks.push(this.makeRock(s.x, s.y));
    }
  },

  // freie Stelle: weg von Spielern, Monster, Felsen, Objekten und (je nach Arena) Gefahrenzonen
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
      if (this.props.some((p) => dist(x, y, p.x, p.y) < 150)) continue;
      if (this.type.blocksSpot && this.type.blocksSpot(this, x, y)) continue;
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

  // ---------------- Update (nur Host) ----------------
  update(dt, game) {
    for (const rock of [...this.rocks]) {
      rock.age += dt;
      rock.flash -= dt;
      rock.wobble -= dt;
      const left = rock.life - rock.age;
      if (left < 8 && Math.random() < dt * 6) {
        FX.burst(rock.x + rand(-rock.r, rock.r) * 0.6, rock.y + rand(-rock.r, rock.r) * 0.6, this.obstacleColor(), 2, 60, 3, 0.4);
      }
      if (left <= 0) this.breakRock(rock);
    }

    const rise = this.type.obstacle.spawn === 'rise';
    for (const f of [...this.falling]) {
      f.t += dt;
      if (f.t < f.fuse) continue;
      this.falling.splice(this.falling.indexOf(f), 1);
      const m = game.monster;
      FX.shake(0.35);
      FX.burst(f.x, f.y, this.obstacleColor(), 24, 300, 5, 0.6);
      Sound.play('boom', 0.5);
      for (const p of game.players) {
        if (p.alive && dist(f.x, f.y, p.x, p.y) < f.r + p.r) {
          p.receiveHit({ damage: rise ? 10 : 18, x: f.x, y: f.y, kb: 380, counterable: false, src: null });
        }
      }
      if (m.alive && !m.airborne && !m.hidden && dist(f.x, f.y, m.x, m.y) < f.r + m.r * 0.8) {
        // Felssturz auf das Monster: Schaden + Taumeln, der Fels zerbricht dabei
        if (!rise) m.takeDamage(40, { x: f.x, y: f.y, stagger: 140, big: true, part: ENV_PART });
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

    for (const p of this.props) p.t += dt;
    if (this.type.update) this.type.update(this, dt, game);
  },

  // ---------------- Interaktion ----------------
  nearestProp(p, any = false) {
    let best = null;
    let bd = Infinity;
    for (const pr of this.props) {
      if (pr.noUse || (!any && pr.state !== 'ready')) continue;
      const d = dist(p.x, p.y, pr.ux != null ? pr.ux : pr.x, pr.uy != null ? pr.uy : pr.y);
      if (d <= (pr.ur || PROP_USE_RANGE) && d < bd) { bd = d; best = pr; }
    }
    return best;
  },

  tryInteract(p) {
    const pr = this.nearestProp(p);
    if (!pr || !this.type.activate) return false;
    this.type.activate(this, pr, p);
    return true;
  },

  // Geschoss eines Spielers trifft ein Objekt (z. B. Eiszapfen abschießen)
  hitProps(x, y, r, by) {
    if (!this.type.onProjectile) return false;
    for (const pr of this.props) {
      if (pr.state === 'ready' && pr.shootable && dist(x, y, pr.x, pr.y) < pr.r + r) {
        this.type.onProjectile(this, pr, by);
        return true;
      }
    }
    return false;
  },

  // Umgebungsschaden am Monster (Anteil der max. Lebenspunkte) + Zustand (gefroren, gefesselt …)
  hurtMonster(m, frac, x, y, by, status, dur, text) {
    if (!m.alive || m.airborne || m.hidden) return false;
    m.takeDamage(Math.round(m.maxHp * frac), { x, y, stagger: 0, big: true, part: ENV_PART, by });
    if (m.alive && dur > 0 && m.state !== 'roar') {
      m.stagger(dur, text);
      if (status) m.status = { kind: status, t: dur };
    }
    return true;
  },

  hurtPlayers(game, test, h) {
    for (const p of game.players) {
      if (!p.alive || !test(p)) continue;
      p.receiveHit(Object.assign({ counterable: false, src: null }, h, { x: h.x != null ? h.x : p.x, y: h.y != null ? h.y : p.y - 1 }));
    }
  },

  speedMult(x, y) { return this.type.speedMult ? this.type.speedMult(this, x, y) : 1; },
  friction(x, y) { return this.type.friction ? this.type.friction(this, x, y) : 1; },

  // Fels gezielt herabstürzen lassen (z. B. als Deckung vor einem Großangriff)
  dropRock(x, y, fuse = 1.2, m = null) {
    x = clamp(x, ARENA.wall + 70, ARENA.w - ARENA.wall - 70);
    y = clamp(y, ARENA.wall + 70, ARENA.h - ARENA.wall - 70);
    if (m) {
      const d = dist(x, y, m.x, m.y);
      const min = m.r + 90;
      if (d < min) {
        const a = d > 1 ? Math.atan2(y - m.y, x - m.x) : rand(0, TAU);
        x = clamp(m.x + Math.cos(a) * min, ARENA.wall + 70, ARENA.w - ARENA.wall - 70);
        y = clamp(m.y + Math.sin(a) * min, ARENA.wall + 70, ARENA.h - ARENA.wall - 70);
      }
    }
    if (this.rocks.some((r) => dist(x, y, r.x, r.y) < 100) || this.falling.some((f) => dist(x, y, f.x, f.y) < 100)) return null;
    const f = { x, y, r: 44, t: 0, fuse };
    this.falling.push(f);
    return f;
  },

  // Steht ein Fels zwischen zwei Punkten? (Deckung)
  coverBetween(x1, y1, x2, y2) {
    for (const r of this.rocks) {
      const q = closestOnSegment(r.x, r.y, x1, y1, x2, y2);
      if (dist(q.x, q.y, r.x, r.y) < r.r * ROCK_COVER) return r;
    }
    return null;
  },

  // ---------------- Schaden an Felsen ----------------
  obstacleColor() { return this.type.obstacle.dust || '#9c9282'; },

  damageRock(rock, amount) {
    if (!this.rocks.includes(rock)) return;
    rock.hp -= amount;
    rock.flash = 0.08;
    rock.wobble = 0.2;
    FX.burst(rock.x, rock.y, this.obstacleColor(), 6, 180, 3, 0.35);
    Sound.play(this.type.obstacle.style === 'ice' ? 'shatter' : 'rock', 0.5);
    if (rock.hp <= 0) this.breakRock(rock);
  },

  breakRock(rock) {
    const i = this.rocks.indexOf(rock);
    if (i < 0) return;
    this.rocks.splice(i, 1);
    FX.burst(rock.x, rock.y, this.obstacleColor(), 30, 320, 6, 0.7);
    FX.burst(rock.x, rock.y, '#3a342c', 12, 220, 4, 0.6);
    FX.shake(0.3);
    Sound.play(this.type.obstacle.style === 'ice' ? 'shatter' : 'crumble');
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

  // ---------------- Netzwerk ----------------
  pack() {
    return {
      rocks: this.rocks.map((r) => ({ seed: r.seed, x: r.x, y: r.y, hp: r.hp, age: r.age, life: r.life, flash: r.flash, wobble: r.wobble })),
      rubble: this.rubble,
      falling: this.falling,
      // von den Objekten nur, was sich ändert – Lage und Art kennt der Mitspieler aus dem Startwert
      props: this.props.map((p) => [p.state, Math.round(p.t * 100) / 100, p.fuse || 0, p.mx || 0, p.my || 0]),
      hz: this.hz,
      wind: this.wind,
    };
  },

  unpack(ar, shapeOf) {
    this.rocks = ar.rocks.map((r) => {
      const sh = shapeOf(r.seed);
      return Object.assign({ r: sh.r, verts: sh.verts, cracks: sh.cracks }, r);
    });
    this.rubble = ar.rubble;
    this.falling = ar.falling;
    if (ar.props) {
      ar.props.forEach(([state, t, fuse, mx, my], i) => {
        const p = this.props[i];
        if (p) Object.assign(p, { state, t, fuse, mx, my });
      });
    }
    if (ar.hz) this.hz = ar.hz;
    if (ar.wind) this.wind = ar.wind;
  },

  // ---------------- Zeichnen ----------------
  drawGround(ctx, time) {
    if (this.type.drawGround) this.type.drawGround(ctx, this, time);

    for (const rb of this.rubble) {
      ctx.globalAlpha = Math.min(1, rb.life / 3);
      ctx.fillStyle = this.type.obstacle.rubble || '#6f675a';
      for (const [x, y, s, a] of rb.pieces) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.fillRect(-s / 2, -s / 2, s, s * 0.7);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;

    const rise = this.type.obstacle.spawn === 'rise';
    for (const f of this.falling) {
      const k = f.t / f.fuse;
      drawTeleCircle(ctx, f.x, f.y, f.r + 8, k);
      if (rise) {
        // Boden bricht auf, bevor das Hindernis herauswächst
        ctx.strokeStyle = `rgba(20,14,10,${0.3 + 0.5 * k})`;
        ctx.lineWidth = 3;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + f.x;
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.x + Math.cos(a) * f.r * k, f.y + Math.sin(a) * f.r * k);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = `rgba(0,0,0,${0.15 + 0.3 * k})`;
        fillEllipse(ctx, f.x, f.y + 6, f.r * (0.4 + 0.6 * k), f.r * 0.5 * (0.4 + 0.6 * k));
      }
    }
  },

  drawRocks(ctx) {
    const style = this.type.obstacle.style;
    for (const rock of this.rocks) {
      const wob = rock.wobble > 0 ? Math.sin(rock.wobble * 80) * 2 : 0;
      ctx.save();
      ctx.translate(rock.x + wob, rock.y);
      const grow = Math.min(1, rock.age / 0.25);
      if (grow < 1) ctx.scale(0.6 + 0.4 * grow, 0.6 + 0.4 * grow);
      const ageDmg = Math.max(0, (rock.age - (rock.life - 25)) / 25) * 2;
      const dmg = Math.min(4, ROCK_HP - rock.hp + ageDmg);
      (OBSTACLE_DRAW[style] || OBSTACLE_DRAW.rock)(ctx, rock, rock.flash > 0, dmg);
      ctx.restore();
    }
  },

  drawAir(ctx) {
    if (this.type.obstacle.spawn === 'rise') return;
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

  // über allen Figuren: Licht, Wetter, hängende Dinge
  drawOver(ctx, time) {
    if (this.type.drawOver) this.type.drawOver(ctx, this, time);
  },

  // Hinweis "E: …" für die eigene Figur
  drawPrompts(ctx, p) {
    if (!p || !p.alive) return;
    const pr = this.nearestProp(p, true);
    if (!pr) return;
    const T = this.type;
    let text;
    let col = '#fff2c0';
    if (pr.state === 'ready') text = 'E: ' + ((T.promptText && T.promptText(pr)) || 'Benutzen');
    else if (pr.state === 'cd') { text = 'Lädt nach …'; col = '#a8a090'; } else return;
    const x = pr.ux != null ? pr.ux : pr.x;
    const y = (pr.uy != null ? pr.uy : pr.y) - 48;
    ctx.font = `bold 15px ${FONT}`;
    const w = ctx.measureText(text).width + 20;
    ctx.fillStyle = 'rgba(20,14,10,0.75)';
    roundRectPath(ctx, x - w / 2, y - 14, w, 26, 8);
    ctx.fill();
    drawText(ctx, text, x, y + 5, { size: 15, weight: 'bold', align: 'center', color: col });
  },
};

// ---------------- Hindernisse je Stil ----------------
function rockPath(ctx, rock, scale, dy) {
  ctx.beginPath();
  rock.verts.forEach(([vx, vy], i) => (i ? ctx.lineTo(vx * scale, vy * scale + dy) : ctx.moveTo(vx * scale, vy * scale + dy)));
  ctx.closePath();
}

function drawCracks(ctx, rock, dmg, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  for (let i = 0; i < Math.ceil(dmg) && i < rock.cracks.length; i++) {
    ctx.beginPath();
    rock.cracks[i].forEach(([cx, cy], k) => (k ? ctx.lineTo(cx, cy) : ctx.moveTo(cx, cy)));
    ctx.stroke();
  }
}

const OBSTACLE_DRAW = {
  // Sandstein-Brocken mit Licht von oben links
  rock(ctx, rock, white, dmg) {
    const r = rock.r;
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    fillEllipse(ctx, 6, r * 0.4, r * 1.08, r * 0.6);
    rockPath(ctx, rock, 1, 0);
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, white ? '#fff' : '#a39682');
    g.addColorStop(1, white ? '#fff' : '#5e5446');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#2f2a23';
    ctx.lineWidth = 3;
    ctx.stroke();
    rockPath(ctx, rock, 0.62, -r * 0.16);
    ctx.fillStyle = white ? '#fff' : 'rgba(200,188,165,0.55)';
    ctx.fill();
    rockPath(ctx, rock, 0.3, -r * 0.3);
    ctx.fillStyle = white ? '#fff' : 'rgba(235,225,205,0.35)';
    ctx.fill();
    drawCracks(ctx, rock, dmg, 'rgba(40,34,28,0.85)');
  },

  // Basaltsäule: sechseckig, dunkel, glühende Fugen
  basalt(ctx, rock, white, dmg) {
    const r = rock.r;
    const rot = (rock.seed % 100) / 100;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    fillEllipse(ctx, 8, r * 0.45, r * 1.1, r * 0.6);
    const hex = (rad, dy) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + rot;
        ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad * 0.9 + dy);
      }
      ctx.closePath();
    };
    hex(r, 0);
    ctx.fillStyle = white ? '#fff' : '#1f1b1d';
    ctx.fill();
    ctx.strokeStyle = '#0c0a0b';
    ctx.lineWidth = 3;
    ctx.stroke();
    hex(r * 0.82, -r * 0.18);
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, white ? '#fff' : '#4a4246');
    g.addColorStop(1, white ? '#fff' : '#2a2427');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,110,40,0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    drawCracks(ctx, rock, dmg, 'rgba(255,120,50,0.85)');
  },

  // Baumstumpf mit Wurzeln, Jahresringen und Moos
  stump(ctx, rock, white, dmg) {
    const r = rock.r;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    fillEllipse(ctx, 6, r * 0.4, r * 1.1, r * 0.6);
    ctx.strokeStyle = white ? '#fff' : '#3a2a1a';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + (rock.seed % 7);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6);
      ctx.quadraticCurveTo(Math.cos(a + 0.3) * r * 1.0, Math.sin(a + 0.3) * r * 1.0, Math.cos(a + 0.1) * r * 1.25, Math.sin(a + 0.1) * r * 1.25);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    rockPath(ctx, rock, 0.85, 0);
    ctx.fillStyle = white ? '#fff' : '#5a3f26';
    ctx.fill();
    ctx.strokeStyle = '#2a1c10';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = white ? '#fff' : '#a88a5c';
    fillCircle(ctx, 0, -2, r * 0.62);
    ctx.strokeStyle = 'rgba(90,60,35,0.8)';
    ctx.lineWidth = 1.5;
    for (let k = 1; k <= 4; k++) {
      ctx.beginPath();
      ctx.arc(1, -2, r * 0.14 * k, 0, TAU);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(90,140,60,0.85)';
    for (let i = 0; i < 4; i++) {
      const a = (i * 1.7 + rock.seed) % TAU;
      fillEllipse(ctx, Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.65, r * 0.22, r * 0.14, a);
    }
    drawCracks(ctx, rock, dmg, 'rgba(40,25,12,0.9)');
  },

  // Eiskristall-Gruppe: durchscheinend mit Glanz
  ice(ctx, rock, white, dmg) {
    const r = rock.r;
    ctx.fillStyle = 'rgba(30,60,90,0.25)';
    fillEllipse(ctx, 6, r * 0.4, r * 1.1, r * 0.6);
    const shards = [[0, -0.1, 1, 0], [-0.45, 0.15, 0.7, -0.5], [0.45, 0.2, 0.65, 0.5], [0.1, 0.45, 0.55, 0.2]];
    for (const [ox, oy, s, rot] of shards) {
      ctx.save();
      ctx.translate(ox * r, oy * r);
      ctx.rotate(rot);
      const h = r * s;
      ctx.beginPath();
      ctx.moveTo(0, -h);
      ctx.lineTo(h * 0.45, -h * 0.2);
      ctx.lineTo(h * 0.35, h * 0.6);
      ctx.lineTo(-h * 0.35, h * 0.6);
      ctx.lineTo(-h * 0.45, -h * 0.2);
      ctx.closePath();
      const g = ctx.createLinearGradient(-h, -h, h, h);
      g.addColorStop(0, white ? '#fff' : 'rgba(225,248,255,0.95)');
      g.addColorStop(1, white ? '#fff' : 'rgba(110,170,220,0.85)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,110,160,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.moveTo(0, -h * 0.9);
      ctx.lineTo(-h * 0.2, h * 0.3);
      ctx.stroke();
      ctx.restore();
    }
    drawCracks(ctx, rock, dmg, 'rgba(40,80,120,0.9)');
  },
};

// ---------------- Malhilfen für die Böden ----------------
// Unregelmäßiger Fleck (nur Deko)
function blobPath(g, rnd, x, y, rx, ry, n = 12) {
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const k = i === n ? 1 : 0.75 + rnd() * 0.4;
    const px = x + Math.cos(a) * rx * k;
    const py = y + Math.sin(a) * ry * k;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
}

// Zone mit Spielwirkung (Schlamm, Eis): weicher Rand aus festen Radien – die Form passt zu inZone
function zonePath(g, z, pad = 0) {
  const n = z.k.length;
  const pt = (i) => {
    const a = ((i % n) / n) * TAU;
    return [z.x + Math.cos(a) * (z.rx * z.k[i % n] + pad), z.y + Math.sin(a) * (z.ry * z.k[i % n] + pad)];
  };
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const p0 = pt(i);
    const p1 = pt(i + 1);
    const mx = (p0[0] + p1[0]) / 2;
    const my = (p0[1] + p1[1]) / 2;
    if (i === 0) g.moveTo(mx, my);
    else g.quadraticCurveTo(p0[0], p0[1], mx, my);
  }
  g.closePath();
}

// Liegt ein Punkt in einer Zone?
function inZone(z, x, y, pad = 0) {
  const dx = x - z.x;
  const dy = y - z.y;
  const a = (Math.atan2(dy, dx) + TAU) % TAU;
  const n = z.k.length;
  const f = (a / TAU) * n;
  const i = Math.floor(f) % n;
  const k = lerp(z.k[i], z.k[(i + 1) % n], f - Math.floor(f)) * 0.95;
  return (dx * dx) / ((z.rx * k + pad) ** 2) + (dy * dy) / ((z.ry * k + pad) ** 2) <= 1;
}

function makeZone(rnd, x, y, rx, ry) {
  const k = [];
  for (let i = 0; i < 10; i++) k.push(Math.round((0.82 + rnd() * 0.28) * 100) / 100);
  return { x: Math.round(x), y: Math.round(y), rx: Math.round(rx), ry: Math.round(ry), k };
}

function speckle(g, rnd, count, colors, rmin, rmax, pad = 0) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[Math.floor(rnd() * colors.length)];
    const x = pad + rnd() * (ARENA.w - pad * 2);
    const y = pad + rnd() * (ARENA.h - pad * 2);
    fillCircle(g, x, y, rmin + rnd() * (rmax - rmin));
  }
}

function crackLines(g, rnd, count, color, len = 4, step = 30, width = 2) {
  g.strokeStyle = color;
  g.lineWidth = width;
  for (let i = 0; i < count; i++) {
    let x = ARENA.wall + rnd() * (ARENA.w - ARENA.wall * 2);
    let y = ARENA.wall + rnd() * (ARENA.h - ARENA.wall * 2);
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < len; k++) {
      x += (rnd() - 0.5) * step * 2;
      y += (rnd() - 0.5) * step * 2;
      g.lineTo(x, y);
    }
    g.stroke();
  }
}

// Farbe aufhellen/abdunkeln (#rrggbb, v in -255..255)
function shade(hex, v) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(((n >> 16) & 255) + v, 0, 255);
  const gg = clamp(((n >> 8) & 255) + v, 0, 255);
  const b = clamp((n & 255) + v, 0, 255);
  return `rgb(${r | 0},${gg | 0},${b | 0})`;
}

// Felswände mit Blöcken, Kante und Schatten auf den Boden
function paintWalls(g, Wc) {
  const w = ARENA.w;
  const h = ARENA.h;
  const t = ARENA.wall;
  const sh = 70;
  const grads = [
    [t, t, w - 2 * t, sh, 0, t, 0, t + sh],
    [t, h - t - sh * 0.5, w - 2 * t, sh * 0.5, 0, h - t, 0, h - t - sh * 0.5],
    [t, t, sh, h - 2 * t, t, 0, t + sh, 0],
    [w - t - sh, t, sh, h - 2 * t, w - t, 0, w - t - sh, 0],
  ];
  for (const [x, y, ww, hh, x0, y0, x1, y1] of grads) {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(0,0,0,0.45)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x, y, ww, hh);
  }
  g.fillStyle = Wc.base;
  g.fillRect(0, 0, w, t);
  g.fillRect(0, h - t, w, t);
  g.fillRect(0, 0, t, h);
  g.fillRect(w - t, 0, t, h);
  const rnd = seededRandom(42);
  const block = (x, y, bw, bh) => {
    g.fillStyle = shade(Wc.block, (rnd() - 0.5) * 22);
    g.fillRect(x, y, bw, bh);
    g.fillStyle = 'rgba(255,255,255,0.09)';
    g.fillRect(x, y, bw, 3);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fillRect(x, y + bh - 3, bw, 3);
  };
  for (let x = 0; x < w; x += 56) {
    block(x + 3, 4, 50, t - 12);
    block(x + 3, h - t + 8, 50, t - 12);
  }
  for (let y = t; y < h - t; y += 56) {
    block(4, y + 3, t - 12, 50);
    block(w - t + 8, y + 3, t - 12, 50);
  }
  g.strokeStyle = Wc.edge;
  g.lineWidth = 4;
  g.strokeRect(t, t, w - t * 2, h - t * 2);
  g.strokeStyle = 'rgba(255,255,255,0.1)';
  g.lineWidth = 1.5;
  g.strokeRect(t + 3, t + 3, w - t * 2 - 6, h - t * 2 - 6);
}

// Vignette: Ränder etwas dunkler
function paintVignette(g, inner, outer) {
  const gr = g.createRadialGradient(ARENA.w / 2, ARENA.h / 2, 200, ARENA.w / 2, ARENA.h / 2, ARENA.w * 0.65);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, ARENA.w, ARENA.h);
}

function paintBone(g, x, y, a, l, color = '#d8cfb8') {
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l);
  g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
  g.stroke();
  for (const s of [-1, 1]) {
    fillCircle(g, x + Math.cos(a) * l * s + Math.cos(a + 1.57) * 3, y + Math.sin(a) * l * s + Math.sin(a + 1.57) * 3, 3.5);
    fillCircle(g, x + Math.cos(a) * l * s - Math.cos(a + 1.57) * 3, y + Math.sin(a) * l * s - Math.sin(a + 1.57) * 3, 3.5);
  }
}

// Fortschrittsring über einem Objekt (Abklingzeit, Scharf-Zeit …)
function drawPropRing(ctx, x, y, r, k, color) {
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(k, 0, 1));
  ctx.stroke();
}

// Lichtschein (additiv), z. B. Lava, Fackeln, Glühwürmchen
function glow(ctx, x, y, r, color) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
