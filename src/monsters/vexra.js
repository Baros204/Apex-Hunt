'use strict';
// Vexra – schweres Monster. Flinke Blitzechse mit kurzen Ankündigungen und vielen
// Fernangriffen. Schwachstelle: der leuchtende Kristall an der Schwanzspitze
// (eigene Trefferzone, die beim Drehen mitschwingt). Der Schuppenpanzer ist zäh.

const VEXRA_CRYSTAL = { name: 'Schwanzkristall', mult: 1.8 };
const VEXRA_STUMP = { name: 'Schwanzstumpf', mult: 1.1 };
const VEXRA_SEG = 15;
const VEXRA_SEGMENTS = 9;

MONSTER_TYPES.vexra = {
  name: 'Vexra',
  difficulty: 3,
  desc: ['Flinke Blitzechse. Kurze', 'Ankündigungen, viele Angriffe', 'aus der Ferne. Für Profis.'],
  weakText: 'Schwachstelle: Schwanzkristall',
  special: 'Blitzlinien & Sturmentladung: nicht blockbar',
  hp: 2000,
  r: 42,
  spriteSize: 9,
  speed: 150,
  runMult: 1.5,
  turn: 2.4,
  turnRage: 3.0,
  rageSpeed: 1.3,
  delay: [0.55, 1.0],
  rageDelay: [0.3, 0.65],
  stagger: 300,
  chip: 0.2,
  guardCost: 1.6,
  parry: 0.15,
  dust: '#7fa8c9',
  emberColors: ['#7fdcff', '#e6f9ff', '#c77dff'],
  parts: [
    { name: 'Kopf', max: 40, mult: 1.25 },
    { name: 'Schuppenpanzer', max: 180, mult: 0.85 },
  ],
  breaks: [
    { key: 'crystal', name: 'Schwanzkristall', part: 'Schwanzkristall', hp: 200, text: 'Schwanzkristall zersplittert!',
      effectText: 'Keine Blitzlinien mehr · Sturmentladung kleiner',
      disable: ['Blitzlinien'], mods: { 'Sturmentladung': { radius: 0.75, dmg: 0.8 } } },
    { key: 'collar', name: 'Kragenstacheln', part: 'Kopf', hp: 220, text: 'Kragenstacheln abgebrochen!',
      effectText: 'Kopf verwundbarer · Funkenschwarm schwächer',
      partMult: { 'Kopf': 1.5 }, mods: { 'Funkenschwarm': { count: 0.6 } } },
  ],
  counter: 'Schwanzpeitsche',
  hop: ['Funkenschwarm', 'Sturmlauf', 'Blitzsprung'],
  feint: 0.18,
  chains: [
    { after: 'Klauenbiss', then: 'Schwanzpeitsche', p: 0.45, rage: 0.65 },
    { after: 'Blitzsprung', then: 'Klauenbiss', p: 0.55, rage: 0.75 },
    { after: 'Sturmlauf', then: 'Schwanzpeitsche', p: 0.50, rage: 0.70 },
  ],
  attacks: [
    { kind: 'cone', name: 'Klauenbiss', dir: 'front', maxD: 170, w: 5,
      cfg: { tele: 0.45, range: 125, arc: 100, dmg: 15, lunge: 300, count: 2, followTele: 0.3 }, rage: { count: 3 } },
    { kind: 'cone', name: 'Schwanzpeitsche', dir: 'any', maxD: 215, w: 1.2, wRear: 6,
      cfg: { tele: 0.5, range: 200, arc: 360, dmg: 20, kb: 440, act: 0.3, track: 0, rec: 0.5 } },
    { kind: 'leap', name: 'Blitzsprung', dir: 'front', minD: 220, w: 3, wFar: 4,
      cfg: { tele: 0.5, air: 0.55, radius: 120, dmg: 24, maxDist: 600 } },
    { kind: 'spit', name: 'Funkenschwarm', dir: 'front', minD: 140, w: 2.5, wFar: 3,
      cfg: { tele: 0.6, count: 5, spread: 60, speed: 520, radius: 11, dmg: 12, color: '#7fdcff', style: 'spark' },
      rage: { count: 7, volleys: 2 } },
    { kind: 'lines', name: 'Blitzlinien', dir: 'front', w: 1.5, wFar: 3,
      cfg: { tele: 0.5, count: 3, spread: 50, dmg: 22, unblockable: true }, rage: { count: 5, spread: 70 } },
    // Nur wütend: Sturmentladung rund um Vexra – nicht blockbar
    { kind: 'stomp', name: 'Sturmentladung', dir: 'any', maxD: 300, w: 3, wRear: 3, rageOnly: true,
      cfg: { tele: 0.9, radius: 260, dmg: 30, kb: 500, rec: 0.9, unblockable: true } },
    { kind: 'charge', name: 'Sturmlauf', dir: 'front', minD: 160, w: 2, wFar: 2.5,
      cfg: { tele: 0.55, speed: 950, dist: 520, dmg: 20, wallStun: 0.9, repeats: 2, followTele: 0.4 }, rage: { repeats: 3 } },
  ],

  init(m) {
    m.vis.tail = [];
    for (let i = 0; i < VEXRA_SEGMENTS; i++) {
      const d = m.r * 0.8 + i * VEXRA_SEG;
      m.vis.tail.push({ x: m.x - Math.cos(m.facing) * d, y: m.y - Math.sin(m.facing) * d });
    }
  },

  // Schwanz als Gliederkette: folgt dem Körper mit Verzögerung und schwingt beim Drehen nach
  animate(m, dt) {
    const pts = m.vis.tail;
    const f = m.facing;
    pts[0].x = m.x - Math.cos(f) * m.r * 0.8;
    pts[0].y = m.y - Math.sin(f) * m.r * 0.8;
    const k = 1 - Math.exp(-5 * dt);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const pp = i >= 2 ? pts[i - 2] : { x: m.x, y: m.y };
      const l0 = Math.hypot(prev.x - pp.x, prev.y - pp.y) || 1;
      const sway = Math.sin(m.anim * 4 - i * 0.6) * 1.2;
      const nx = -(prev.y - pp.y) / l0;
      const ny = (prev.x - pp.x) / l0;
      const tx = prev.x + ((prev.x - pp.x) / l0) * VEXRA_SEG + nx * sway;
      const ty = prev.y + ((prev.y - pp.y) / l0) * VEXRA_SEG + ny * sway;
      pts[i].x += (tx - pts[i].x) * k;
      pts[i].y += (ty - pts[i].y) * k;
      const dx = pts[i].x - prev.x;
      const dy = pts[i].y - prev.y;
      const l = Math.hypot(dx, dy) || 1;
      pts[i].x = prev.x + (dx / l) * VEXRA_SEG;
      pts[i].y = prev.y + (dy / l) * VEXRA_SEG;
    }
  },

  extraTargets(m) {
    const tip = m.vis.tail[m.vis.tail.length - 1];
    return [{ x: tip.x, y: tip.y, r: 18, part: m.broken.crystal ? VEXRA_STUMP : VEXRA_CRYSTAL }];
  },

  draw(ctx, m) {
    const r = m.r;
    const P = m.pose;
    const C = monsterColors(m,
      { body: '#2b3a5c', dark: '#151d33', accent: '#5fd3ff', crystal: '#7fe8ff', eye: '#aef4ff' },
      { body: '#3b2a5c', dark: '#1d1233', accent: '#c77dff', crystal: '#e0a8ff', eye: '#ffffff' });

    // Schwanz (Weltkoordinaten relativ zur Körpermitte)
    const pts = m.vis.tail;
    ctx.lineCap = 'round';
    ctx.strokeStyle = C.body;
    for (let i = 1; i < pts.length; i++) {
      ctx.lineWidth = Math.max(5, 18 - i * 1.5);
      ctx.beginPath();
      ctx.moveTo(pts[i - 1].x - m.x, pts[i - 1].y - m.y);
      ctx.lineTo(pts[i].x - m.x, pts[i].y - m.y);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    // Kristall an der Spitze (Schwachstelle)
    const tip = pts[pts.length - 1];
    const before = pts[pts.length - 2];
    const ta = Math.atan2(tip.y - before.y, tip.x - before.x);
    ctx.save();
    ctx.translate(tip.x - m.x, tip.y - m.y);
    ctx.rotate(ta);
    if (m.broken.crystal) {
      // zersplittert: dunkler Stumpf ohne Leuchten
      ctx.fillStyle = '#4a5a70';
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(3, -7);
      ctx.lineTo(8, -2);
      ctx.lineTo(5, 6);
      ctx.closePath();
      ctx.fill();
    } else {
      const cw = m.wear('crystal');
      // beschädigt: Leuchten flackert und wird schwächer
      const glow = (0.35 + Math.sin(m.anim * 5) * 0.15) * (1 - cw * 0.6) * (cw > 0.5 && Math.sin(m.anim * 37) > 0.6 ? 0.3 : 1);
      ctx.fillStyle = `rgba(127,232,255,${glow})`;
      fillCircle(ctx, 4, 0, 18);
      ctx.fillStyle = C.crystal;
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(6, -9);
      ctx.lineTo(20, 0);
      ctx.lineTo(6, 9);
      ctx.closePath();
      ctx.fill();
      if (cw > 0.35) {
        ctx.strokeStyle = 'rgba(20,40,70,0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(2, -4);
        ctx.lineTo(9, 1);
        ctx.lineTo(7, 6);
        if (cw > 0.7) { ctx.moveTo(12, -3); ctx.lineTo(15, 2); }
        ctx.stroke();
      }
    }
    ctx.restore();

    ctx.rotate(m.facing);
    ctx.scale(P.stretch, 2 - P.stretch);

    // Beine
    const wk = Math.sin(m.walk * 0.1) * 8;
    ctx.strokeStyle = C.dark;
    ctx.fillStyle = C.dark;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (const [lx, s, ph] of [[r * 0.45, -1, 1], [r * 0.45, 1, -1], [-r * 0.45, -1, -1], [-r * 0.45, 1, 1]]) {
      const fx = lx + r * 0.25 * Math.sign(lx) + wk * ph;
      const fy = s * r * 1.05;
      ctx.beginPath();
      ctx.moveTo(lx, s * r * 0.4);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      fillCircle(ctx, fx, fy, 6);
    }
    ctx.lineCap = 'butt';

    // Körper
    ctx.fillStyle = litFill(ctx, m, 0, 0, r * 1.05, C.body);
    fillEllipse(ctx, 0, 0, r * 1.1, r * 0.62);
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 3;
    ctx.stroke();
    bodyTexture(ctx, 0, 0, r * 1.1, r * 0.62, 55, 'rgba(10,14,30,0.4)', 'scale', 31);
    bodyTexture(ctx, 0, 0, r * 1.1, r * 0.62, 20, 'rgba(170,230,255,0.16)', 'scale', 32);
    ctx.strokeStyle = C.accent;
    ctx.globalAlpha *= 0.8;
    ctx.lineWidth = 3;
    for (const x of [-r * 0.55, -r * 0.15, r * 0.25]) {
      ctx.beginPath();
      ctx.moveTo(x - 5, -r * 0.4);
      ctx.lineTo(x + 5, 0);
      ctx.lineTo(x - 5, r * 0.4);
      ctx.stroke();
    }
    ctx.globalAlpha /= 0.8;

    // Kopf (Biss stößt nach vorn)
    let headOff = 0;
    if (P.swingK !== null && !P.rear && !P.spin) headOff = P.swingK < 0 ? P.swingK * r * 0.2 : P.swingK * r * 0.4;
    const hx = r * 1.15 + headOff;
    ctx.fillStyle = litFill(ctx, m, hx, 0, r * 0.5, C.body);
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.4, -r * 0.36);
    ctx.lineTo(hx + r * 0.45, -r * 0.14);
    ctx.lineTo(hx + r * 0.6, 0);
    ctx.lineTo(hx + r * 0.45, r * 0.14);
    ctx.lineTo(hx - r * 0.4, r * 0.36);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    // Kragenstacheln
    ctx.fillStyle = C.accent;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.3, s * r * 0.28);
      const cl = m.broken.collar ? 0 : 1 - m.wear('collar') * 0.25;
      ctx.lineTo(hx - r * (0.5 + 0.3 * cl), s * r * (0.4 + 0.22 * cl));
      ctx.lineTo(hx - r * 0.45, s * r * 0.2);
      ctx.closePath();
      ctx.fill();
    }
    // Leuchtendes Maul beim Spucken / Blitzen
    if (P.mouth > 0) {
      ctx.fillStyle = `rgba(127,220,255,${0.3 + 0.5 * P.mouth})`;
      fillCircle(ctx, hx + r * 0.55, 0, 6 + P.mouth * 10);
    }
    ctx.fillStyle = m.state === 'dead' ? '#333' : C.eye;
    fillCircle(ctx, hx + r * 0.1, -r * 0.17, 4);
    fillCircle(ctx, hx + r * 0.1, r * 0.17, 4);
  },
};
