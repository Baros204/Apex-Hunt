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

function drawLightning(ctx, x1, y1, x2, y2, alpha) {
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
  ctx.strokeStyle = '#7fdcff';
  ctx.lineWidth = 12;
  path();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#f0fcff';
  ctx.lineWidth = 4;
  path();
  ctx.globalAlpha = 1;
}

// Treffer auf einen Spieler mit Absicherung gegen Konter (Konter beendet den Angriff).
// a.hits merkt sich, wer von dieser Angriffsphase schon getroffen wurde.
function tryHit(m, p, a, h) {
  h.unblockable = !!a.cfg.unblockable;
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
            a.phase = 'rec'; a.t = 0; a.slide = c.speed * 0.45;
          }
        }
      } else {
        a.slide *= Math.exp(-6 * dt);
        m.move(cx * a.slide * dt, cy * a.slide * dt);
        if (a.t >= c.rec) m.endAttack();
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
            const ang = m.facing + off * DEG;
            m.projectiles.push({
              x: m.x + Math.cos(m.facing) * m.r, y: m.y + Math.sin(m.facing) * m.r,
              vx: Math.cos(ang) * c.speed, vy: Math.sin(ang) * c.speed,
              r: c.radius, dmg: c.dmg, kb: c.kb, color: c.color, style: c.style, life: c.life,
            });
          }
          Sound.play('spit');
          if (a.volley < c.volleys) {
            a.volley++;
            a.t = 0;
            a.tele = 0.35 / m.spd;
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
        const ang = m.facing + off * DEG;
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
};
