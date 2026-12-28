'use strict';
// Allgemeine Angriffsarten. Jedes Monster kombiniert sie mit eigenen Werten (cfg).
// Phasen: tele (Ankündigung) → act (Treffer) → rec (Erholung).
// a.t wird vom Monster hochgezählt; die Arten setzen nur Phasen und Posen.

const ATTACK_DEFAULTS = {
  cone:   { act: 0.14, rec: 0.55, kb: 330, track: 0.7, trackRate: 2.5, offset: 0, lunge: 0, count: 1, followTele: 0.4 },
  charge: { rec: 0.75, kb: 500, track: 0.65, trackRate: 2.2, wallStun: 1.4, repeats: 1, speed: 680, dist: 600, followTele: 0.5 },
  stomp:  { act: 0.14, rec: 0.85, kb: 430 },
  rain:   { rec: 0.9, count: 3, radius: 64, fuse: 1.2, gap: 0.16, spreadMin: 80, spreadMax: 200, kb: 280 },
  leap:   { air: 0.7, rec: 0.8, radius: 130, kb: 450, maxDist: 560, height: 140 },
  spit:   { rec: 0.6, count: 1, spread: 0, speed: 420, radius: 14, kb: 220, color: '#6b5233', life: 2.4, trackRate: 3, volleys: 1, style: 'blob' },
  lines:  { rec: 0.6, count: 3, spread: 40, length: 720, width: 44, fuse: 0.9, kb: 300, trackRate: 3 },
  burrow: { rec: 0.8, travel: 2.2, speed: 430, emerge: 0.75, radius: 140, kb: 460, fatigue: 18 },
  breath: { dur: 1.5, range: 320, arc: 50, tick: 0.3, kb: 160, trackRate: 0.9, rec: 0.8, fatigue: 20 },
  nova:   { rec: 1.4, rocks: 2, coverDist: 150, kb: 520, unblockable: true, fatigue: 30 },
  roll:   { speed: 600, bounces: 2, dur: 3.2, kb: 420, rec: 1.3, trackRate: 3, homing: 0.35, fatigue: 20 },
  curl:   { hold: 2.2, radius: 170, kb: 420, rec: 0.8, guard: 0.25, struckMax: 4, fatigue: 8 },
  trail:  { count: 8, gap: 0.12, step: 72, fuse: 0.5, radius: 44, kb: 300, homing: 0.45, trails: 1, spread: 30, rec: 0.6, trackRate: 2.5 },
  pull:   { speed: 950, range: 440, pullSpeed: 900, biteTele: 0.45, biteRange: 130, rec: 0.7, trackRate: 3 },
  donut:  { inner: 150, outer: 560, kb: 380, rec: 0.9, fatigue: 18 },
  blink:  { gone: 0.35, dist: 130, strikeTele: 0.38, range: 130, arc: 120, kb: 380, lunge: 140, count: 1, followTele: 0.35, rec: 0.6, trackRate: 3 },
  clones: { n: 2, radius: 320, speed: 900, dist: 640, kb: 450, rec: 0.9, trackRate: 2, fatigue: 18 },
  hop:    { act: 0.34, speed: 700, rec: 0.12, fatigue: 6, trackRate: 5 },
  waves:  { count: 3, gap: 0.55, speed: 330, width: 30, maxR: 760, kb: 300, rec: 0.7 },
};

// ---------- Ankündigungen (rot = Gefahr) ----------
// Wird beim Zeichnen gesetzt: nicht blockbare Angriffe werden lila statt rot angekündigt
let TELE_UNB = false;
const teleRGB = () => (TELE_UNB ? '175,60,255' : '255,50,30');
const teleStroke = () => (TELE_UNB ? 'rgba(205,130,255,0.9)' : 'rgba(255,80,50,0.75)');

function teleFill(k, base) {
  const pulse = k > 0.75 ? 0.13 * Math.sin(k * 60) : 0;
  return `rgba(${teleRGB()},${base + pulse + (TELE_UNB ? 0.06 : 0)})`;
}

function drawTeleCone(ctx, x, y, dir, range, arc, k) {
  ctx.fillStyle = teleFill(k, 0.14);
  ctx.strokeStyle = teleStroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, range, dir - arc / 2, dir + arc / 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = `rgba(${teleRGB()},0.32)`;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, range * k, dir - arc / 2, dir + arc / 2);
  ctx.closePath();
  ctx.fill();
}

function drawTeleCircle(ctx, x, y, radius, k) {
  ctx.fillStyle = teleFill(k, 0.12);
  ctx.strokeStyle = teleStroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = `rgba(${teleRGB()},0.3)`;
  fillCircle(ctx, x, y, radius * k);
}

function drawTeleRect(ctx, x, y, dir, length, width, k, arrows) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(dir);
  ctx.fillStyle = teleFill(k, 0.12);
  ctx.strokeStyle = teleStroke();
  ctx.lineWidth = 2;
  ctx.fillRect(0, -width / 2, length, width);
  ctx.strokeRect(0, -width / 2, length, width);
  ctx.fillStyle = `rgba(${teleRGB()},0.3)`;
  ctx.fillRect(0, -width / 2, length * k, width);
  if (arrows) {
    ctx.fillStyle = 'rgba(255,120,90,0.55)';
    for (let i = 1; i <= 4; i++) {
      const ax = (i * length) / 5;
      ctx.beginPath();
      ctx.moveTo(ax - 14, -16);
      ctx.lineTo(ax + 6, 0);
      ctx.lineTo(ax - 14, 16);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawLightning(ctx, x1, y1, x2, y2, alpha, glow = '#7fdcff', core = '#f0fcff') {
  const len = dist(x1, y1, x2, y2);
  const n = Math.max(2, Math.floor(len / 30));
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const off = i === 0 || i === n ? 0 : rand(-14, 14);
    pts.push([lerp(x1, x2, k) + nx * off, lerp(y1, y2, k) + ny * off]);
  }
  const path = () => {
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.stroke();
  };
  ctx.globalAlpha = alpha * 0.4;
  ctx.strokeStyle = glow;
  ctx.lineWidth = 12;
  path();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = core;
  ctx.lineWidth = 4;
  path();
  ctx.globalAlpha = 1;
}

// Treffer auf einen Spieler mit Absicherung gegen Konter (Konter beendet den Angriff).
// a.hits merkt sich, wer von dieser Angriffsphase schon getroffen wurde.
function tryHit(m, p, a, h) {
  h.unblockable = !!a.cfg.unblockable;
  if (a.cfg.poison) h.poison = a.cfg.poison;
  const res = m.hitPlayer(p, h);
  if (m.atk !== a) return false;   // Angriff wurde unterbrochen
  if (res !== 'dodged') a.hits.push(p.id);
  return true;
}

// Prüft alle Spieler: test(q) entscheidet, ob q im Trefferbereich steht.
// Gibt false zurück, wenn der Angriff dabei abgebrochen wurde (Konter).
function hitPlayers(m, a, test, h) {
  for (const q of Game.players) {
    if (!q.alive || a.hits.includes(q.id) || !test(q)) continue;
    if (!tryHit(m, q, a, Object.assign({}, h))) return false;
  }
  return true;
}

const MONSTER_ATTACKS = {
  // ---------- Absetzen: Satz rückwärts, weg vom Spieler (ohne Schaden), meist folgt ein Angriff ----------
  hop: {
    start() {},
    update(m, p, dt, a) {
      const c = a.cfg;
      m.turnTo(p, c.trackRate, dt);
      if (a.phase === 'tele') {
        m.pose.stretch = 1 - 0.14 * (a.t / a.tele);
        if (a.t >= a.tele) {
          a.phase = 'act'; a.t = 0;
          a.dir = m.angleTo(p) + Math.PI;
          FX.burst(m.x, m.y + m.r * 0.4, m.type.dust || '#8c7a5c', 12, 180, 5, 0.5);
          Sound.play('dash');
        }
      } else if (a.phase === 'act') {
        m.pose.air = Math.sin(Math.PI * Math.min(1, a.t / c.act)) * 34;
        m.move(Math.cos(a.dir) * c.speed * dt, Math.sin(a.dir) * c.speed * dt);
        if (a.t >= c.act) { a.phase = 'rec'; a.t = 0; }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround() {},
  },

  // ---------- Kegel: Hieb, Biss, Kick nach hinten, 360°-Schwanzwirbel ----------
  cone: {
    start(m, p, a) { a.left = a.cfg.count; a.side = 1; },
    update(m, p, dt, a) {
      const c = a.cfg;
      const off = c.offset * DEG;
      m.pose.rear = off !== 0;
      m.pose.spin = c.arc >= 360;
      m.pose.swingSide = a.side;
      if (a.phase === 'tele') {
        if (a.t < a.tele * c.track) m.turnTo(p, c.trackRate, dt, off);
        m.pose.swingK = -a.t / a.tele;
        if (a.t >= a.tele) {
          a.phase = 'act'; a.t = 0; a.hits = [];
          if (c.arc >= 360) Arena.damageCircle(m.x, m.y, c.range, 1);
          else Arena.damageCone(m.x, m.y, m.facing + off, c.range, (c.arc * DEG) / 2, 1);
        }
      } else if (a.phase === 'act') {
        m.pose.swingK = Math.min(1, a.t / c.act);
        if (c.lunge) m.move(Math.cos(m.facing) * c.lunge * dt, Math.sin(m.facing) * c.lunge * dt);
        if (c.arc >= 360) m.facing += (TAU / c.act) * dt * a.side;
        const cone = (q) => circleInCone(m.x, m.y, m.facing + off, c.range, (c.arc * DEG) / 2, q.x, q.y, q.r);
        if (!hitPlayers(m, a, cone, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
        if (a.t >= c.act) {
          a.left--;
          if (a.left > 0) {
            a.phase = 'tele'; a.t = 0; a.tele = c.followTele / m.spd; a.side *= -1; a.hits = [];
          } else {
            a.phase = 'rec'; a.t = 0;
          }
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      const c = a.cfg;
      const dir = m.facing + c.offset * DEG;
      if (a.phase === 'tele') {
        if (c.arc >= 360) drawTeleCircle(ctx, m.x, m.y, c.range, a.t / a.tele);
        else drawTeleCone(ctx, m.x, m.y, dir, c.range, c.arc * DEG, a.t / a.tele);
      } else if (a.phase === 'act') {
        const k = Math.min(1, a.t / c.act);
        ctx.fillStyle = 'rgba(255,230,200,0.45)';
        if (c.arc >= 360) {
          ctx.strokeStyle = 'rgba(255,240,220,0.6)';
          ctx.lineWidth = 10;
          ctx.beginPath();
          ctx.arc(m.x, m.y, c.range * 0.85, m.facing - 2, m.facing);
          ctx.stroke();
        } else {
          const arc = c.arc * DEG;
          const start = dir - (a.side * arc) / 2;
          const end = start + a.side * arc * k;
          ctx.beginPath();
          ctx.arc(m.x, m.y, c.range, start, end, a.side < 0);
          ctx.arc(m.x, m.y, c.range * 0.5, end, start, a.side > 0);
          ctx.closePath();
          ctx.fill();
        }
      }
    },
  },

  // ---------- Ansturm: gerade Linie, gegen die Wand = Taumeln ----------
  charge: {
    start(m, p, a) { a.trav = 0; a.left = a.cfg.repeats; a.slide = 0; },
    update(m, p, dt, a) {
      const c = a.cfg;
      const cx = Math.cos(m.facing);
      const cy = Math.sin(m.facing);
      if (a.phase === 'tele') {
        if (a.t < a.tele * c.track) m.turnTo(p, c.trackRate, dt);
        m.move(-cx * 25 * dt, -cy * 25 * dt);
        m.pose.stretch = 1 - 0.12 * (a.t / a.tele);
        if (a.t >= a.tele) {
          a.phase = 'act'; a.t = 0; a.trav = 0; a.hits = [];
          FX.shake(0.15);
          Sound.play('dash');
        }
      } else if (a.phase === 'act') {
        m.pose.stretch = 1.12;
        const step = c.speed * dt;
        const wall = m.move(cx * step, cy * step);
        a.trav += step;
        m.walk += step;
        if (Math.random() < 0.7) FX.burst(m.x - cx * m.r, m.y - cy * m.r, m.type.dust || '#8c7a5c', 2, 80, 5, 0.45);
        const touch = (q) => dist(m.x, m.y, q.x, q.y) < m.r + q.r + 4;
        if (!hitPlayers(m, a, touch, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
        if (wall && c.wallStun > 0) {
          FX.shake(0.7);
          FX.burst(m.x + cx * m.r, m.y + cy * m.r, '#b8a27a', 26, 320, 5, 0.6);
          Sound.play('boom', 0.6);
          if (m.lastBump) {
            Arena.damageRock(m.lastBump, 3);
            m.stagger(c.wallStun, 'Gegen den Felsen gekracht!');
          } else {
            m.stagger(c.wallStun, 'Gegen die Wand gekracht!');
          }
          return;
        }
        if (wall || a.trav >= c.dist) {
          a.left--;
          if (a.left > 0) {
            a.phase = 'tele'; a.t = 0; a.tele = c.followTele / m.spd;
          } else {
            a.phase = 'rec'; a.t = 0; a.slide = c.speed * 0.45; a.rec = c.rec * (Arena.friction(m.x, m.y) < 1 ? 1.8 : 1);
          }
        }
      } else {
        a.slide *= Math.exp(-6 * Arena.friction(m.x, m.y) * dt);   // auf Eis schlittert es weiter
        m.move(cx * a.slide * dt, cy * a.slide * dt);
        if (a.t >= (a.rec || c.rec)) m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      if (a.phase === 'tele') drawTeleRect(ctx, m.x, m.y, m.facing, a.cfg.dist + m.r, m.r * 2, a.t / a.tele, true);
    },
  },

  // ---------- Stampfer: Kreis um das Monster ----------
  stomp: {
    start(m, p, a) { a.boom = false; },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.pose.lift = a.t / a.tele;
        if (a.t >= a.tele) { a.phase = 'act'; a.t = 0; }
      } else if (a.phase === 'act') {
        if (!a.boom) {
          a.boom = true;
          FX.shake(0.65);
          FX.ring(m.x, m.y, c.radius, c.unblockable ? '#c77dff' : m.type.dust || '#c9a97a', 46);
          Sound.play('boom', 0.8);
          Arena.damageCircle(m.x, m.y, c.radius, 1.5);
        }
        const inRing = (q) => dist(m.x, m.y, q.x, q.y) <= c.radius + q.r;
        if (!hitPlayers(m, a, inRing, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
        if (a.t >= c.act) { a.phase = 'rec'; a.t = 0; }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      const c = a.cfg;
      if (a.phase === 'tele') drawTeleCircle(ctx, m.x, m.y, c.radius, a.t / a.tele);
      else if (a.phase === 'act' || (a.phase === 'rec' && a.t < 0.2)) {
        const k = a.phase === 'act' ? a.t / c.act : 1;
        ctx.strokeStyle = `rgba(255,240,210,${a.phase === 'act' ? 0.8 : 0.8 * (1 - a.t / 0.2)})`;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(m.x, m.y, c.radius * (0.3 + 0.7 * k), 0, TAU);
        ctx.stroke();
      }
    },
  },

  // ---------- Regen: Einschläge rund um den Spieler ----------
  rain: {
    start() {},
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.pose.lift = 0.6 * (a.t / a.tele);
        m.turnTo(p, 3, dt);
        if (a.t >= a.tele) {
          for (let i = 0; i < c.count; i++) {
            let x;
            let y;
            if (i === 0) {
              x = p.x + p.vx * 0.35;
              y = p.y + p.vy * 0.35;
            } else {
              const ang = rand(0, TAU);
              const d = rand(c.spreadMin, c.spreadMax);
              x = p.x + Math.cos(ang) * d;
              y = p.y + Math.sin(ang) * d;
            }
            m.hazards.push({
              kind: 'circle',
              x: clamp(x, ARENA.wall + 30, ARENA.w - ARENA.wall - 30),
              y: clamp(y, ARENA.wall + 30, ARENA.h - ARENA.wall - 30),
              r: c.radius, fuse: c.fuse + i * c.gap, t: 0, dmg: c.dmg, kb: c.kb,
              style: c.style, unblockable: !!c.unblockable,
            });
          }
          FX.shake(0.25);
          FX.burst(m.x, m.y - 20, '#ff8a3a', 18, 260, 4, 0.5);
          Sound.play('spit');
          a.phase = 'rec';
          a.t = 0;
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround() {},
  },

  // ---------- Sprung: landet dort, wo der Spieler stand ----------
  leap: {
    start() {},
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.turnTo(p, 3, dt);
        m.pose.stretch = 1 - 0.15 * (a.t / a.tele);
        if (a.t >= a.tele) {
          let tx = p.x + p.vx * 0.25;
          let ty = p.y + p.vy * 0.25;
          const d = dist(m.x, m.y, tx, ty);
          if (d > c.maxDist) {
            tx = m.x + ((tx - m.x) / d) * c.maxDist;
            ty = m.y + ((ty - m.y) / d) * c.maxDist;
          }
          a.sx = m.x; a.sy = m.y;
          a.tx = clamp(tx, ARENA.wall + m.r, ARENA.w - ARENA.wall - m.r);
          a.ty = clamp(ty, ARENA.wall + m.r, ARENA.h - ARENA.wall - m.r);
          a.phase = 'act'; a.t = 0;
          m.airborne = true;
          Sound.play('dash');
        }
      } else if (a.phase === 'act') {
        const k = Math.min(1, a.t / c.air);
        m.x = lerp(a.sx, a.tx, k);
        m.y = lerp(a.sy, a.ty, k);
        m.pose.air = Math.sin(Math.PI * k) * c.height;
        if (k >= 1) {
          m.airborne = false;
          FX.shake(0.6);
          FX.ring(m.x, m.y, c.radius, m.type.dust || '#c9a97a', 40);
          Sound.play('boom', 0.7);
          Arena.damageCircle(m.x, m.y, m.r + 10, 99);   // landet auf einem Felsen: zerschmettert
          Arena.collide(m);
          a.phase = 'rec'; a.t = 0;
          const inRing = (q) => dist(m.x, m.y, q.x, q.y) <= c.radius + q.r;
          if (!hitPlayers(m, a, inRing, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      if (a.phase === 'act') drawTeleCircle(ctx, a.tx, a.ty, a.cfg.radius, Math.min(1, a.t / a.cfg.air));
    },
  },

  // ---------- Spucken / Geschosse ----------
  spit: {
    start(m, p, a) { a.volley = 1; },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.turnTo(p, c.trackRate, dt);
        m.pose.mouth = a.t / a.tele;
        if (a.t >= a.tele) {
          for (let i = 0; i < c.count; i++) {
            const off = c.count > 1 ? -c.spread / 2 + (c.spread * i) / (c.count - 1) : 0;
            // ring: rundum gleichmäßig verteilt, jede zweite Salve versetzt (Lücken wandern)
            const ang = c.ring ? m.facing + ((i + (a.volley % 2 ? 0 : 0.5)) * TAU) / c.count : m.facing + off * DEG;
            const ox = c.ring ? Math.cos(ang) : Math.cos(m.facing);
            const oy = c.ring ? Math.sin(ang) : Math.sin(m.facing);
            const b = {
              x: m.x + ox * m.r, y: m.y + oy * m.r,
              vx: Math.cos(ang) * c.speed, vy: Math.sin(ang) * c.speed,
              r: c.radius, dmg: c.dmg, kb: c.kb, color: c.color, style: c.style, life: c.life,
            };
            if (c.poison) b.poison = c.poison;
            if (c.pool) b.pool = c.pool;
            if (c.boomerang) Object.assign(b, { boomerang: true, out: c.out || 0.7, speed: c.speed, age: 0 });
            m.projectiles.push(b);
          }
          Sound.play('spit');
          if (a.volley < c.volleys) {
            a.volley++;
            a.t = 0;
            a.tele = (c.volleyGap || 0.35) / m.spd;
          } else {
            a.phase = 'rec';
            a.t = 0;
          }
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      if (a.phase !== 'tele') return;
      const c = a.cfg;
      const k = a.t / a.tele;
      ctx.strokeStyle = `rgba(255,80,50,${0.2 + 0.5 * k})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      for (let i = 0; i < c.count; i++) {
        const off = c.count > 1 ? -c.spread / 2 + (c.spread * i) / (c.count - 1) : 0;
        const ang = c.ring ? m.facing + ((i + (a.volley % 2 ? 0 : 0.5)) * TAU) / c.count : m.facing + off * DEG;
        ctx.beginPath();
        ctx.moveTo(m.x + Math.cos(ang) * m.r, m.y + Math.sin(ang) * m.r);
        ctx.lineTo(m.x + Math.cos(ang) * (m.r + 320), m.y + Math.sin(ang) * (m.r + 320));
        ctx.stroke();
      }
      ctx.setLineDash([]);
    },
  },

  // ---------- Blitzlinien: Streifen am Boden, die verzögert einschlagen ----------
  lines: {
    start() {},
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.turnTo(p, c.trackRate, dt);
        m.pose.mouth = a.t / a.tele;
        if (a.t >= a.tele) {
          for (let i = 0; i < c.count; i++) {
            const off = c.count > 1 ? -c.spread / 2 + (c.spread * i) / (c.count - 1) : 0;
            m.hazards.push({
              kind: 'line', x: m.x, y: m.y, ang: m.facing + off * DEG,
              len: c.length, w: c.width, fuse: c.fuse + i * 0.06, t: 0, dmg: c.dmg, kb: c.kb, unblockable: !!c.unblockable,
              style: c.style,
            });
          }
          a.phase = 'rec';
          a.t = 0;
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround() {},
  },

  // ---------- Eingraben: taucht ab, wühlt sich zum Ziel und bricht darunter hervor ----------
  burrow: {
    start(m, p, a) { FX.burst(m.x, m.y, m.type.dust || '#8c7a5c', 14, 200, 5, 0.6); },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.pose.lift = -0.5 * (a.t / a.tele);
        m.turnTo(p, 3, dt);
        if (Math.random() < dt * 10) FX.burst(m.x + rand(-m.r, m.r), m.y + rand(-m.r, m.r) * 0.6, m.type.dust || '#8c7a5c', 2, 120, 4, 0.5);
        if (a.t >= a.tele) {
          a.phase = 'under'; a.t = 0;
          m.hidden = true;
          m.airborne = true;
          FX.burst(m.x, m.y, m.type.dust || '#8c7a5c', 20, 260, 5, 0.6);
          Sound.play('boom', 0.4);
        }
      } else if (a.phase === 'under') {
        const d = dist(m.x, m.y, p.x, p.y);
        if (d > 8) {
          m.facing = m.angleTo(p);
          const step = Math.min(d, c.speed * dt);
          m.move(Math.cos(m.facing) * step, Math.sin(m.facing) * step);
        }
        if (Math.random() < dt * 6) FX.burst(m.x, m.y, m.type.dust || '#8c7a5c', 3, 90, 4, 0.5);
        if (d < 30 || a.t >= c.travel) {
          a.phase = 'emerge'; a.t = 0;
          a.ex = m.x; a.ey = m.y;
          Sound.play('warn');
        }
      } else if (a.phase === 'emerge') {
        if (a.t >= c.emerge / m.spd) {
          m.hidden = false;
          m.airborne = false;
          FX.shake(0.7);
          FX.ring(m.x, m.y, c.radius, m.type.dust || '#c9a97a', 44);
          FX.burst(m.x, m.y, m.type.dust || '#8c7a5c', 30, 340, 6, 0.7);
          Sound.play('boom', 0.8);
          Arena.damageCircle(m.x, m.y, m.r + 10, 99);
          Arena.collide(m);
          a.phase = 'rec'; a.t = 0; a.hits = [];
          const inRing = (q) => dist(m.x, m.y, q.x, q.y) <= c.radius + q.r;
          if (!hitPlayers(m, a, inRing, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      if (a.phase === 'emerge') drawTeleCircle(ctx, a.ex, a.ey, a.cfg.radius, Math.min(1, a.t / (a.cfg.emerge / m.spd)));
    },
  },

  // ---------- Feueratem: Kegel, der über einige Zeit mehrfach trifft und langsam nachschwenkt ----------
  breath: {
    start(m, p, a) { a.tick = 0; },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.turnTo(p, 2.4, dt);
        m.pose.mouth = a.t / a.tele;
        m.pose.lift = 0.2 * (a.t / a.tele);
        if (a.t >= a.tele) {
          a.phase = 'act'; a.t = 0; a.tick = 0; a.hits = [];
          Sound.play('boom', 0.5);
        }
      } else if (a.phase === 'act') {
        m.pose.mouth = 1;
        m.turnTo(p, c.trackRate, dt);
        a.tick -= dt;
        if (a.tick <= 0) {
          a.tick = c.tick;
          a.hits = [];
          Arena.damageCone(m.x, m.y, m.facing, c.range, (c.arc * DEG) / 2, 0.4);
          if (Math.random() < 0.5) Sound.play('spit', 0.5);
        }
        const cone = (q) => circleInCone(m.x, m.y, m.facing, c.range, (c.arc * DEG) / 2, q.x, q.y, q.r);
        if (!hitPlayers(m, a, cone, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
        if (a.t >= c.dur) { a.phase = 'rec'; a.t = 0; }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        drawTeleCone(ctx, m.x, m.y, m.facing, c.range, c.arc * DEG, a.t / a.tele);
      } else if (a.phase === 'act') {
        drawFlames(ctx, m.x, m.y, m.facing, c.range, c.arc * DEG, a.t, c.style);
      }
    },
  },

  // ---------- Weltenbrand: die ganze Arena explodiert – nur Deckung hinter Felsen hilft ----------
  nova: {
    start(m, p, a) {
      a.dropped = false;
      FX.banner(a.cfg.bannerText || 'In Deckung!', '#d9a0ff', 2.2, a.cfg.bannerSub || 'Versteck dich hinter einem Felsen');
    },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.pose.lift = 0.3 + 0.15 * Math.sin(a.t * 20);
        m.pose.mouth = a.t / a.tele;
        // Felsen stürzen herab, damit es überhaupt Deckung gibt
        if (!a.dropped && a.t >= 0.25) {
          a.dropped = true;
          const alive = Game.players.filter((q) => q.alive);
          for (let i = 0; i < c.rocks; i++) {
            const q = alive.length ? alive[i % alive.length] : p;
            const ang = Math.atan2(m.y - q.y, m.x - q.x) + rand(-0.5, 0.5) + (i >= alive.length ? 1.2 : 0);
            Arena.dropRock(q.x + Math.cos(ang) * c.coverDist, q.y + Math.sin(ang) * c.coverDist, 1.2, m);
          }
        }
        if (a.t >= a.tele) {
          a.phase = 'act'; a.t = 0;
          FX.screenFlash('rgba(200,120,255,0.55)', 0.6);
          FX.shake(1.2);
          FX.ring(m.x, m.y, 900, '#c77dff', 80);
          Sound.play('boom', 1);
          Sound.play('roar');
          const exposed = (q) => !Arena.coverBetween(m.x, m.y, q.x, q.y);
          if (!hitPlayers(m, a, exposed, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
          for (const rock of [...Arena.rocks]) Arena.damageRock(rock, 1);
          a.phase = 'rec'; a.t = 0;
        }
      } else if (a.phase === 'rec' && a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      if (a.phase === 'tele') drawNovaWarning(ctx, m, a.t / a.tele);
      else if (a.phase === 'rec' && a.t < 0.5) {
        ctx.fillStyle = `rgba(230,180,255,${0.5 * (1 - a.t / 0.5)})`;
        ctx.fillRect(0, 0, ARENA.w, ARENA.h);
      }
    },
  },

  // ---------- Kullerball: rollt los und prallt von Wänden und Felsen ab ----------
  roll: {
    start(m, p, a) { a.bounce = 0; a.trav = 0; },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.turnTo(p, c.trackRate, dt);
        m.pose.ball = Math.min(1, a.t / (a.tele * 0.6));
        if (a.t >= a.tele) {
          a.phase = 'act'; a.t = 0; a.hits = [];
          a.dir = m.facing;
          Sound.play('dash');
          FX.burst(m.x, m.y, m.type.dust || '#8c7a5c', 12, 200, 5, 0.5);
        }
      } else if (a.phase === 'act') {
        m.pose.ball = 1;
        const step = c.speed * dt;
        const ox = m.x;
        const oy = m.y;
        const bump = m.move(Math.cos(a.dir) * step, Math.sin(a.dir) * step);
        m.walk += step;
        m.facing = a.dir;
        if (Math.random() < 0.6) FX.burst(m.x, m.y + m.r * 0.5, m.type.dust || '#8c7a5c', 2, 70, 4, 0.4);
        const touch = (q) => dist(m.x, m.y, q.x, q.y) < m.r + q.r + 4;
        if (!hitPlayers(m, a, touch, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
        if (bump) {
          FX.shake(0.35);
          FX.burst(m.x + Math.cos(a.dir) * m.r, m.y + Math.sin(a.dir) * m.r, '#d8c8a8', 14, 240, 4, 0.4);
          Sound.play('boom', 0.35);
          if (a.bounce >= c.bounces) {
            a.phase = 'rec'; a.t = 0;
            FX.number(m.x, m.y - m.r - 30, `${m.name} ist benommen!`, '#ffe27a', 20);
            return;
          }
          a.bounce++;
          a.hits = [];
          // Abprallen: an der Wand spiegeln, am Felsen an der Oberflächennormale
          let dx = Math.cos(a.dir);
          let dy = Math.sin(a.dir);
          const rock = m.lastBump;
          if (rock) {
            Arena.damageRock(rock, 1.5);
            const l = Math.max(1, dist(m.x, m.y, rock.x, rock.y));
            const nx = (m.x - rock.x) / l;
            const ny = (m.y - rock.y) / l;
            const dot = dx * nx + dy * ny;
            dx -= 2 * dot * nx;
            dy -= 2 * dot * ny;
          } else {
            const minX = ARENA.wall + m.r + 0.5;
            const maxX = ARENA.w - ARENA.wall - m.r - 0.5;
            const minY = ARENA.wall + m.r + 0.5;
            const maxY = ARENA.h - ARENA.wall - m.r - 0.5;
            if (m.x <= minX || m.x >= maxX) dx = -dx;
            if (m.y <= minY || m.y >= maxY) dy = -dy;
            if (m.x === ox && m.y === oy) { dx = -dx; dy = -dy; }
          }
          // nach dem Abprallen etwas in Richtung des Ziels lenken
          a.dir = rotateTowards(Math.atan2(dy, dx), m.angleTo(p), c.homing);
        }
        if (a.t >= c.dur) { a.phase = 'rec'; a.t = 0; }
      } else {
        m.pose.ball = Math.max(0, 1 - a.t / 0.3);
        if (a.t >= c.rec) m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      if (a.phase === 'tele') drawTeleRect(ctx, m.x, m.y, m.facing, 520, m.r * 2, a.t / a.tele, true);
    },
  },

  // ---------- Igelstellung: rollt sich ein (nimmt kaum Schaden), dann explodieren die Stacheln ----------
  curl: {
    start(m, p, a) { a.struck = 0; a.guard = false; },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.pose.ball = Math.min(1, a.t / a.tele);
        if (a.t >= a.tele) {
          a.phase = 'hold'; a.t = 0; a.guard = true;
          FX.number(m.x, m.y - m.r - 34, 'Igelstellung!', '#e8d8b0', 20);
        }
      } else if (a.phase === 'hold') {
        m.pose.ball = 1;
        m.pose.lift = 0.05 * Math.sin(a.t * 30) * (a.t / c.hold);
        // wer weiter draufhaut, löst die Explosion früher und größer aus
        if (a.t >= c.hold || a.struck >= c.struckMax) {
          a.big = a.struck >= c.struckMax;
          a.phase = 'act'; a.t = 0; a.hits = []; a.guard = false;
          const r = c.radius * (a.big ? 1.25 : 1);
          FX.shake(0.6);
          FX.ring(m.x, m.y, r, '#e8d8b0', 40);
          FX.burst(m.x, m.y, '#e8d8b0', 30, 380, 3, 0.4);
          Sound.play('boom', 0.7);
          Arena.damageCircle(m.x, m.y, r, 1);
          if (a.big) FX.number(m.x, m.y - m.r - 34, 'Stachelexplosion!', '#ffb070', 22);
        }
      } else if (a.phase === 'act') {
        m.pose.ball = Math.max(0, 1 - a.t / 0.25);
        const r = c.radius * (a.big ? 1.25 : 1);
        const inRing = (q) => dist(m.x, m.y, q.x, q.y) <= r + q.r;
        if (!hitPlayers(m, a, inRing, { damage: c.dmg * (a.big ? 1.3 : 1), x: m.x, y: m.y, kb: c.kb })) return;
        if (a.t >= 0.14) { a.phase = 'rec'; a.t = 0; }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      const c = a.cfg;
      if (a.phase === 'hold') drawTeleCircle(ctx, m.x, m.y, c.radius * (a.struck >= c.struckMax - 1 ? 1.25 : 1), a.t / c.hold);
      else if (a.phase === 'act') {
        ctx.strokeStyle = 'rgba(255,240,210,0.8)';
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.arc(m.x, m.y, c.radius * (a.big ? 1.25 : 1) * (0.4 + 0.6 * a.t / 0.14), 0, TAU);
        ctx.stroke();
      }
    },
  },

  // ---------- Dornenspur: Dornen brechen nacheinander auf einer Spur zum Ziel hervor ----------
  trail: {
    start(m, p, a) { a.walkers = []; a.emit = 0; a.n = 0; },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.turnTo(p, c.trackRate, dt);
        m.pose.lift = -0.3 * (a.t / a.tele);
        if (Math.random() < dt * 12) FX.burst(m.x + rand(-m.r, m.r), m.y + rand(-m.r, m.r) * 0.6, m.type.dust || '#6b5a3a', 2, 80, 4, 0.4);
        if (a.t >= a.tele) {
          a.phase = 'act'; a.t = 0;
          for (let i = 0; i < c.trails; i++) {
            const off = c.trails > 1 ? (-c.spread / 2 + (c.spread * i) / (c.trails - 1)) * DEG : 0;
            const ang = m.facing + off;
            a.walkers.push([m.x + Math.cos(ang) * m.r * 0.6, m.y + Math.sin(ang) * m.r * 0.6, ang]);
          }
          Sound.play('boom', 0.3);
        }
      } else if (a.phase === 'act') {
        m.pose.lift = -0.3;
        a.emit -= dt;
        while (a.emit <= 0 && a.n < c.count) {
          a.emit += c.gap;
          a.n++;
          for (const w of a.walkers) {
            const tgt = Game.players.filter((q) => q.alive).sort((u, v) => dist(u.x, u.y, w[0], w[1]) - dist(v.x, v.y, w[0], w[1]))[0] || p;
            w[2] = rotateTowards(w[2], Math.atan2(tgt.y - w[1], tgt.x - w[0]), c.homing);
            w[0] = clamp(w[0] + Math.cos(w[2]) * c.step, ARENA.wall + 20, ARENA.w - ARENA.wall - 20);
            w[1] = clamp(w[1] + Math.sin(w[2]) * c.step, ARENA.wall + 20, ARENA.h - ARENA.wall - 20);
            m.hazards.push({ kind: 'circle', x: w[0], y: w[1], r: c.radius, fuse: c.fuse, t: 0, dmg: c.dmg, kb: c.kb, style: 'thorn' });
          }
        }
        if (a.n >= c.count) { a.phase = 'rec'; a.t = 0; }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround() {},
  },

  // ---------- Rankenlasso: fängt den Jäger und zieht ihn heran, dann folgt ein Biss ----------
  pull: {
    start(m, p, a) { a.lx = m.x; a.ly = m.y; a.caught = -1; },
    update(m, p, dt, a) {
      const c = a.cfg;
      const mouth = () => [m.x + Math.cos(m.facing) * m.r * 0.9, m.y + Math.sin(m.facing) * m.r * 0.9];
      if (a.phase === 'tele') {
        m.turnTo(p, c.trackRate, dt);
        m.pose.mouth = a.t / a.tele;
        if (a.t >= a.tele) {
          a.phase = 'throw'; a.t = 0; a.hits = [];
          a.dir = m.facing;
          [a.lx, a.ly] = mouth();
          a.len = 0;
          Sound.play('vine');
        }
      } else if (a.phase === 'throw') {
        a.len += c.speed * dt;
        const [mx, my] = mouth();
        a.lx = mx + Math.cos(a.dir) * a.len;
        a.ly = my + Math.sin(a.dir) * a.len;
        for (const q of Game.players) {
          if (!q.alive || a.hits.includes(q.id) || dist(a.lx, a.ly, q.x, q.y) > q.r + 12) continue;
          const res = m.hitPlayer(q, { damage: c.dmg, x: a.lx - Math.cos(a.dir) * 30, y: a.ly - Math.sin(a.dir) * 30, kb: 0, counterable: false });
          a.hits.push(q.id);
          if (res === 'hit') {
            a.caught = q.id;
            a.phase = 'pull'; a.t = 0;
            FX.number(q.x, q.y - 40, 'Gefangen!', '#b8e07a', 20);
            Sound.play('vine');
            return;
          }
          if (res === 'blocked' || res === 'countered') { a.phase = 'retract'; a.t = 0; return; }
        }
        if (a.len >= c.range || a.lx < ARENA.wall || a.lx > ARENA.w - ARENA.wall || a.ly < ARENA.wall || a.ly > ARENA.h - ARENA.wall
          || Arena.blockProjectile(a.lx, a.ly, 4)) { a.phase = 'retract'; a.t = 0; }
      } else if (a.phase === 'retract') {
        a.len = Math.max(0, a.len - c.speed * 1.4 * dt);
        const [mx, my] = mouth();
        a.lx = mx + Math.cos(a.dir) * a.len;
        a.ly = my + Math.sin(a.dir) * a.len;
        if (a.len <= 0) { a.phase = 'rec'; a.t = 0; }
      } else if (a.phase === 'pull') {
        const q = Game.players.find((u) => u.id === a.caught);
        if (!q || !q.alive) { a.phase = 'rec'; a.t = 0; return; }
        m.turnTo(q, 6, dt);
        const d = dist(m.x, m.y, q.x, q.y);
        const want = m.r + q.r + 40;
        if (d > want) {
          const step = Math.min(d - want, c.pullSpeed * dt);
          q.x += ((m.x - q.x) / d) * step;
          q.y += ((m.y - q.y) / d) * step;
          q.clampArena();
          Arena.collide(q);
        }
        a.lx = q.x; a.ly = q.y;
        if (d <= want + 2 || a.t >= 0.6) { a.phase = 'bite'; a.t = 0; a.hits = []; }
      } else if (a.phase === 'bite') {
        const q = Game.players.find((u) => u.id === a.caught);
        if (q) m.turnTo(q, 5, dt);
        m.pose.swingK = a.t < c.biteTele ? -a.t / c.biteTele : Math.min(1, (a.t - c.biteTele) / 0.12);
        if (a.t >= c.biteTele) {
          const cone = (u) => circleInCone(m.x, m.y, m.facing, c.biteRange, (100 * DEG) / 2, u.x, u.y, u.r);
          if (!hitPlayers(m, a, cone, { damage: c.biteDmg, x: m.x, y: m.y, kb: 380 })) return;
          if (a.t >= c.biteTele + 0.14) { a.phase = 'rec'; a.t = 0; }
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        const k = a.t / a.tele;
        ctx.strokeStyle = `rgba(255,80,50,${0.2 + 0.5 * k})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(m.x + Math.cos(m.facing) * (m.r + c.range), m.y + Math.sin(m.facing) * (m.r + c.range));
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (a.phase === 'bite' && a.t < c.biteTele) {
        drawTeleCone(ctx, m.x, m.y, m.facing, c.biteRange, 100 * DEG, a.t / c.biteTele);
      }
    },
    drawAir(ctx, m, a) {
      if (a.phase !== 'throw' && a.phase !== 'retract' && a.phase !== 'pull') return;
      const sx = m.x + Math.cos(m.facing) * m.r * 0.9;
      const sy = m.y + Math.sin(m.facing) * m.r * 0.9;
      drawVine(ctx, sx, sy, a.lx, a.ly, m.anim);
    },
  },

  // ---------- Dornenkreis: alles außer einem kleinen Kreis um das Monster wird getroffen ----------
  donut: {
    start(m, p, a) { a.seed = Math.floor(rand(1, 9999)); },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.pose.lift = 0.25 * (a.t / a.tele);
        if (Math.random() < dt * 8) FX.burst(m.x + rand(-1, 1) * c.outer * 0.7, m.y + rand(-1, 1) * c.outer * 0.7, m.type.dust || '#6b5a3a', 2, 60, 3, 0.4);
        if (a.t >= a.tele) {
          a.phase = 'act'; a.t = 0; a.hits = [];
          FX.shake(0.7);
          Sound.play('boom', 0.8);
          Sound.play('vine');
          for (let i = 0; i < 26; i++) {
            const ang = rand(0, TAU);
            const d = rand(c.inner + 20, c.outer);
            FX.burst(m.x + Math.cos(ang) * d, m.y + Math.sin(ang) * d, m.type.thorn || '#9acb5a', 3, 160, 3, 0.4);
          }
        }
      } else if (a.phase === 'act') {
        const out = (q) => {
          const d = dist(m.x, m.y, q.x, q.y);
          return d > c.inner - q.r * 0.4 && d <= c.outer + q.r;
        };
        if (!hitPlayers(m, a, out, { damage: c.dmg, x: m.x, y: m.y, kb: -c.kb })) return;
        if (a.t >= 0.16) { a.phase = 'rec'; a.t = 0; }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        const k = a.t / a.tele;
        ctx.fillStyle = teleFill(k, 0.14);
        ctx.beginPath();
        ctx.arc(m.x, m.y, c.outer, 0, TAU);
        ctx.arc(m.x, m.y, c.inner, 0, TAU, true);
        ctx.fill();
        ctx.strokeStyle = teleStroke();
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(m.x, m.y, c.outer, 0, TAU);
        ctx.stroke();
        // sicherer Bereich: hell umrandet
        ctx.strokeStyle = `rgba(190,255,170,${0.5 + 0.4 * Math.sin(a.t * 12)})`;
        ctx.lineWidth = 4;
        ctx.setLineDash([12, 8]);
        ctx.beginPath();
        ctx.arc(m.x, m.y, c.inner, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${teleRGB()},0.26)`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, c.outer, 0, TAU);
        ctx.arc(m.x, m.y, c.outer - (c.outer - c.inner) * k, 0, TAU, true);
        ctx.fill();
      } else {
        const fade = a.phase === 'act' ? 1 : Math.max(0, 1 - a.t / 0.6);
        if (fade > 0) drawThornField(ctx, m.x, m.y, c.inner, c.outer, a.seed, fade, a.phase === 'act' ? Math.min(1, a.t / 0.1) : 1, m.type.thorn);
      }
    },
  },

  // ---------- Schattensprung: verschwindet und taucht hinter dem Jäger wieder auf ----------
  blink: {
    start(m, p, a) { a.left = a.cfg.count; },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.turnTo(p, 3, dt);
        if (a.t >= a.tele) {
          a.phase = 'gone'; a.t = 0;
          m.hidden = true;
          m.airborne = true;
          FX.burst(m.x, m.y, '#2a1f3a', 20, 200, 6, 0.6);
          FX.burst(m.x, m.y, '#a98cff', 10, 160, 3, 0.4);
          Sound.play('dash');
          // Ziel: hinter dem Jäger (entgegen seiner Blickrichtung)
          let tx = p.x - Math.cos(p.facing) * c.dist;
          let ty = p.y - Math.sin(p.facing) * c.dist;
          tx = clamp(tx, ARENA.wall + m.r, ARENA.w - ARENA.wall - m.r);
          ty = clamp(ty, ARENA.wall + m.r, ARENA.h - ARENA.wall - m.r);
          a.tx = tx; a.ty = ty;
        }
      } else if (a.phase === 'gone') {
        if (a.t >= c.gone / m.spd) {
          m.x = a.tx; m.y = a.ty;
          m.hidden = false;
          m.airborne = false;
          Arena.collide(m);
          m.facing = m.angleTo(p);
          FX.burst(m.x, m.y, '#2a1f3a', 20, 220, 6, 0.5);
          FX.ring(m.x, m.y, m.r * 1.6, '#a98cff', 20);
          a.phase = 'strike'; a.t = 0;
          a.st = c.strikeTele / m.spd;
          Sound.play('tell');
        }
      } else if (a.phase === 'strike') {
        m.turnTo(p, c.trackRate, dt);
        m.pose.swingK = -a.t / a.st;
        if (a.t >= a.st) { a.phase = 'act'; a.t = 0; a.hits = []; }
      } else if (a.phase === 'act') {
        m.pose.swingK = Math.min(1, a.t / 0.12);
        m.move(Math.cos(m.facing) * c.lunge * dt, Math.sin(m.facing) * c.lunge * dt);
        const cone = (q) => circleInCone(m.x, m.y, m.facing, c.range, (c.arc * DEG) / 2, q.x, q.y, q.r);
        if (!hitPlayers(m, a, cone, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
        if (a.t >= 0.12) {
          a.left--;
          if (a.left > 0) { a.phase = 'tele'; a.t = 0; a.tele = c.followTele / m.spd; }
          else { a.phase = 'rec'; a.t = 0; }
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      const c = a.cfg;
      if (a.phase === 'gone') drawTeleCircle(ctx, a.tx, a.ty, m.r * 1.2, Math.min(1, a.t / (c.gone / m.spd)));
      else if (a.phase === 'strike') drawTeleCone(ctx, m.x, m.y, m.facing, c.range, c.arc * DEG, a.t / a.st);
    },
  },

  // ---------- Spiegelbilder: Schattenkopien erscheinen rund um den Jäger und stürmen gleichzeitig los ----------
  clones: {
    start(m, p, a) {
      const c = a.cfg;
      a.clones = [];
      a.trav = 0;
      const base = Math.atan2(m.y - p.y, m.x - p.x);
      for (let i = 1; i <= c.n; i++) {
        const ang = base + (i * TAU) / (c.n + 1);
        const x = clamp(p.x + Math.cos(ang) * c.radius, ARENA.wall + 50, ARENA.w - ARENA.wall - 50);
        const y = clamp(p.y + Math.sin(ang) * c.radius, ARENA.wall + 50, ARENA.h - ARENA.wall - 50);
        a.clones.push([Math.round(x), Math.round(y), Math.atan2(p.y - y, p.x - x)]);
        FX.burst(x, y, '#2a1f3a', 14, 160, 6, 0.6);
      }
    },
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.turnTo(p, c.trackRate, dt);
        m.pose.stretch = 1 - 0.12 * (a.t / a.tele);
        if (a.t >= a.tele) {
          a.phase = 'act'; a.t = 0; a.hits = []; a.trav = 0;
          Sound.play('dash');
          FX.shake(0.3);
        }
      } else if (a.phase === 'act') {
        m.pose.stretch = 1.12;
        const step = c.speed * dt;
        a.trav += step;
        const wall = m.move(Math.cos(m.facing) * step, Math.sin(m.facing) * step);
        const pts = [[m.x, m.y, m.r]].concat(a.clones.map(([x, y, ang]) => [x + Math.cos(ang) * a.trav, y + Math.sin(ang) * a.trav, m.r * 0.85]));
        const touch = (q) => pts.some(([x, y, r]) => dist(x, y, q.x, q.y) < r + q.r);
        if (!hitPlayers(m, a, touch, { damage: c.dmg, x: m.x, y: m.y, kb: c.kb })) return;
        for (const [x, y] of pts.slice(1)) if (Math.random() < 0.5) FX.burst(x, y, '#3a2a55', 2, 60, 5, 0.4);
        if (a.trav >= c.dist || (wall && a.trav > 80)) {
          for (const [x, y] of pts.slice(1)) FX.burst(x, y, '#a98cff', 12, 160, 4, 0.4);
          a.phase = 'rec'; a.t = 0;
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      if (a.phase !== 'tele') return;
      const c = a.cfg;
      const k = a.t / a.tele;
      drawTeleRect(ctx, m.x, m.y, m.facing, c.dist + m.r, m.r * 2, k, true);
      for (const [x, y, ang] of a.clones) drawTeleRect(ctx, x, y, ang, c.dist + m.r, m.r * 1.7, k, true);
    },
    drawAir(ctx, m, a) {
      if (a.phase === 'rec') return;
      const trav = a.phase === 'act' ? a.trav : 0;
      const k = a.phase === 'tele' ? Math.min(1, a.t / 0.4) : 1;
      for (const [x, y, ang] of a.clones) {
        const ghost = Object.create(m);
        ghost.facing = ang;
        ghost.flash = 0;
        ghost.ghost = true;
        ctx.save();
        ctx.globalAlpha = 0.55 * k;
        ctx.translate(x + Math.cos(ang) * trav, y + Math.sin(ang) * trav);
        ctx.scale(0.9, 0.9);
        m.type.draw(ctx, ghost);
        ctx.restore();
      }
    },
  },

  // ---------- Schattenwellen: Ringe breiten sich aus – nur durchrollen hilft ----------
  waves: {
    start() {},
    update(m, p, dt, a) {
      const c = a.cfg;
      if (a.phase === 'tele') {
        m.pose.lift = 0.3 * (a.t / a.tele);
        m.pose.mouth = a.t / a.tele;
        if (a.t >= a.tele) {
          for (let i = 0; i < c.count; i++) {
            m.hazards.push({ kind: 'wave', x: Math.round(m.x), y: Math.round(m.y), t: 0, fuse: i * c.gap, speed: c.speed,
              w: c.width, maxR: c.maxR, dmg: c.dmg, kb: c.kb, hit: [], unblockable: !!c.unblockable });
          }
          FX.shake(0.4);
          Sound.play('boom', 0.5);
          a.phase = 'rec'; a.t = 0;
        }
      } else if (a.t >= c.rec) {
        m.endAttack();
      }
    },
    drawGround(ctx, m, a) {
      if (a.phase === 'tele') drawTeleCircle(ctx, m.x, m.y, m.r * 1.5, a.t / a.tele);
    },
  },
};

// Flammenkegel (Feueratem) – rein optisch, aus der Zeit berechnet (läuft auch beim Mitspieler gleich)
function drawFlames(ctx, x, y, dir, range, arc, t, style) {
  const voidFire = style === 'void';
  ctx.fillStyle = voidFire ? 'rgba(150,60,255,0.25)' : 'rgba(255,120,30,0.25)';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, range, dir - arc / 2, dir + arc / 2);
  ctx.closePath();
  ctx.fill();
  const cols = voidFire ? ['#b04aff', '#e0a8ff', '#5a1a8a'] : ['#ff5a1a', '#ffb02a', '#ffe27a'];
  for (let i = 0; i < 26; i++) {
    const k = (t * 2.2 + i * 0.137) % 1;
    const side = Math.sin(i * 12.9898) * 0.5;
    const ang = dir + side * arc * 0.9;
    const d = 30 + k * (range - 30);
    ctx.globalAlpha = 0.85 * (1 - k * 0.7);
    ctx.fillStyle = cols[i % cols.length];
    fillCircle(ctx, x + Math.cos(ang) * d, y + Math.sin(ang) * d, 6 + k * 18);
  }
  ctx.globalAlpha = 1;
}

// Warnung vor dem Weltenbrand: Arena färbt sich lila, hinter Felsen liegen sichere Schatten
function drawNovaWarning(ctx, m, k) {
  ctx.fillStyle = `rgba(150,50,230,${0.08 + 0.22 * k + (k > 0.75 ? 0.08 * Math.sin(k * 80) : 0)})`;
  ctx.fillRect(0, 0, ARENA.w, ARENA.h);
  const covers = Arena.rocks.map((r) => [r.x, r.y, r.r * ROCK_COVER]).concat(Arena.falling.map((f) => [f.x, f.y, f.r * 0.8]));
  for (const [rx, ry, rr] of covers) {
    const d = dist(m.x, m.y, rx, ry);
    if (d <= rr + 5) continue;
    const base = Math.atan2(ry - m.y, rx - m.x);
    const half = Math.asin(rr / d);
    const tl = Math.sqrt(d * d - rr * rr);
    const far = 2600;
    ctx.fillStyle = 'rgba(20,30,50,0.55)';
    ctx.strokeStyle = 'rgba(160,230,255,0.7)';
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(m.x + Math.cos(base - half) * tl, m.y + Math.sin(base - half) * tl);
    ctx.lineTo(m.x + Math.cos(base - half) * far, m.y + Math.sin(base - half) * far);
    ctx.lineTo(m.x + Math.cos(base + half) * far, m.y + Math.sin(base + half) * far);
    ctx.lineTo(m.x + Math.cos(base + half) * tl, m.y + Math.sin(base + half) * tl);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

// Ranke (Rankenlasso): gewundene grüne Linie mit Blättchen
function drawVine(ctx, x1, y1, x2, y2, t) {
  const len = dist(x1, y1, x2, y2);
  if (len < 2) return;
  const nx = -(y2 - y1) / len;
  const ny = (x2 - x1) / len;
  const n = Math.max(2, Math.floor(len / 14));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const off = Math.sin(k * 12 + t * 8) * 5 * Math.sin(k * Math.PI);
    pts.push([lerp(x1, x2, k) + nx * off, lerp(y1, y2, k) + ny * off]);
  }
  ctx.lineCap = 'round';
  for (const [w, col] of [[9, '#2a4a1a'], [5, '#5e9a3a']]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  ctx.fillStyle = '#7fc04a';
  for (let i = 2; i < pts.length; i += 3) {
    const [x, y] = pts[i];
    fillEllipse(ctx, x + nx * 6, y + ny * 6, 5, 2.5, Math.atan2(ny, nx));
  }
  ctx.fillStyle = '#c9e09a';
  fillCircle(ctx, x2, y2, 5);
  ctx.lineCap = 'butt';
}

// Dornen, die aus dem Boden ragen (Dornenkreis, Dornenspur). k = wie weit sie heraus sind
function drawThorn(ctx, x, y, h, ang, col) {
  ctx.fillStyle = col || '#9acb5a';
  ctx.beginPath();
  ctx.moveTo(x - 6, y);
  ctx.quadraticCurveTo(x - 2 + Math.cos(ang) * h * 0.3, y - h * 0.6, x + Math.cos(ang) * h * 0.25, y - h);
  ctx.quadraticCurveTo(x + 2, y - h * 0.4, x + 6, y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,40,15,0.7)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawThornField(ctx, cx, cy, inner, outer, seed, fade, k, col) {
  const rnd = seededRandom(seed);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.fillStyle = 'rgba(60,45,25,0.35)';
  ctx.beginPath();
  ctx.arc(cx, cy, outer, 0, TAU);
  ctx.arc(cx, cy, inner, 0, TAU, true);
  ctx.fill();
  const n = Math.floor((outer * outer - inner * inner) / 2600);
  for (let i = 0; i < n; i++) {
    const ang = rnd() * TAU;
    const d = Math.sqrt(inner * inner + rnd() * (outer * outer - inner * inner));
    drawThorn(ctx, cx + Math.cos(ang) * d, cy + Math.sin(ang) * d, (14 + rnd() * 18) * k, rnd() * 2 - 1, col);
  }
  ctx.restore();
}
