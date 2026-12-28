'use strict';
// Skarn – sehr schweres Monster. Gepanzerter Riesenskorpion: Scheren vorn (zäh), Gift im
// Schwanzstachel. Gräbt sich ein und bricht unter Fernkämpfern hervor. Gift wirkt nach,
// bringt einen aber nie ganz zu Boden. Schwachstelle: die weichen Flanken und der Stachel.

const SKARN_STING = { name: 'Giftstachel', mult: 1.4 };
const SKARN_STUMP = { name: 'Stachelstumpf', mult: 1.1 };
const SKARN_TAIL_N = 7;

// Schwanzpunkte in lokalen Koordinaten (Blick nach +x).
// k = 0: Schwanz liegt hinten eingerollt, k = 1: über den Rücken nach vorn geschwungen (Stich)
function skarnTail(m, k) {
  const r = m.r;
  const pts = [];
  const sway = Math.sin(m.anim * 2.2) * 0.12;
  for (let i = 0; i <= SKARN_TAIL_N; i++) {
    const s = i / SKARN_TAIL_N;
    // Ruhe: nach hinten, am Ende zur Seite gerollt
    const rx = -r * 0.85 - Math.sin(s * 1.9) * r * 1.6;
    const ry = (Math.sin(s * 2.6) * r * 0.55 + s * s * r * 0.3) * (1 + sway);
    // Stich: Bogen über den Rücken bis vor den Kopf
    const sx = -r * 0.85 + s * r * 2.7;
    const sy = -Math.sin(s * Math.PI) * r * 0.25;
    pts.push([lerp(rx, sx, k), lerp(ry, sy, k)]);
  }
  return pts;
}

MONSTER_TYPES.skarn = {
  name: 'Skarn',
  difficulty: 4,
  desc: ['Gepanzerter Riesenskorpion.', 'Gräbt sich ein, vergiftet dich', 'und jagt dich durch die Arena.'],
  weakText: 'Schwachstelle: Flanken & Giftstachel',
  special: 'Gift wirkt nach · Giftnebel: nicht blockbar',
  hp: 2400,
  r: 46,
  speed: 130,
  runMult: 1.5,
  turn: 2.2,
  turnRage: 2.8,
  rageSpeed: 1.25,
  delay: [0.6, 1.1],
  rageDelay: [0.35, 0.7],
  stagger: 320,
  chip: 0.18,
  guardCost: 1.5,
  parry: 0.15,
  dust: '#a08860',
  moundColor: '#7a5e3a',
  emberColors: ['#8fe05a', '#d8ff9a', '#4a8a2a'],
  parts: [
    { name: 'Scheren', max: 45, mult: 0.75 },
    { name: 'Flanke', max: 125, mult: 1.2 },
    { name: 'Hinterleib', max: 180, mult: 0.9 },
  ],
  breaks: [
    { key: 'claws', name: 'Scheren', part: 'Scheren', hp: 240, text: 'Scheren zertrümmert!',
      effectText: 'Scherenhieb schwächer · Scheren nicht mehr gepanzert',
      partMult: { 'Scheren': 1.0 }, mods: { 'Scherenhieb': { dmg: 0.65, kb: 0.7 } } },
    { key: 'sting', name: 'Giftstachel', part: 'Giftstachel', hp: 200, text: 'Giftstachel abgebrochen!',
      effectText: 'Kein Giftstich mehr · Gift schwächer',
      disable: ['Giftstich'], mods: { 'Giftspucke': { poison: 0.5, pool: 0.6 }, 'Giftnebel': { poison: 0.5 } } },
  ],
  counter: 'Schwanzfeger',
  feint: 0.18,
  chains: [
    { after: 'Scherenhieb', then: 'Giftstich', p: 0.50, rage: 0.70 },
    { after: 'Untergraben', then: 'Schwanzfeger', p: 0.55, rage: 0.75 },
    { after: 'Giftspucke', then: 'Untergraben', p: 0.40, rage: 0.55 },
  ],
  attacks: [
    { kind: 'cone', name: 'Scherenhieb', dir: 'front', maxD: 170, w: 5,
      cfg: { tele: 0.5, range: 130, arc: 110, dmg: 16, lunge: 200, count: 2, followTele: 0.35 }, rage: { count: 3 } },
    { kind: 'cone', name: 'Giftstich', dir: 'front', maxD: 270, w: 3.5,
      cfg: { tele: 0.65, range: 255, arc: 26, dmg: 20, act: 0.12, lunge: 120, poison: 4, sting: true, trackRate: 3 },
      rage: { tele: 0.55 } },
    { kind: 'cone', name: 'Schwanzfeger', dir: 'any', maxD: 200, w: 1, wRear: 6,
      cfg: { tele: 0.55, range: 190, arc: 360, dmg: 18, kb: 420, act: 0.3, track: 0, rec: 0.55 } },
    { kind: 'spit', name: 'Giftspucke', dir: 'front', minD: 160, w: 2.5, wFar: 3,
      cfg: { tele: 0.6, count: 3, spread: 30, speed: 480, radius: 13, dmg: 12, color: '#8fe05a', poison: 3, pool: 55 },
      rage: { count: 5, volleys: 2 } },
    { kind: 'burrow', name: 'Untergraben', dir: 'any', minD: 260, w: 2, wFar: 5,
      cfg: { tele: 0.7, dmg: 26, radius: 140, travel: 2.0, speed: 430, emerge: 0.8 }, rage: { emerge: 0.65, speed: 520 } },
    // Nur wütend: Giftwolke rund um Skarn – nicht blockbar
    { kind: 'stomp', name: 'Giftnebel', dir: 'any', maxD: 280, w: 2.5, wRear: 3, rageOnly: true,
      cfg: { tele: 1.0, radius: 240, dmg: 20, kb: 420, poison: 6, rec: 1.0, unblockable: true } },
  ],

  init(m) { m.vis.sting = 0; },

  animate(m, dt) {
    const a = m.atk;
    const want = a && a.cfg.sting && (a.phase === 'tele' || a.phase === 'act') ? 1 : 0;
    m.vis.sting += (want - m.vis.sting) * (1 - Math.exp(-(want ? 9 : 5) * dt));
  },

  extraTargets(m) {
    const pts = skarnTail(m, m.vis.sting || 0);
    const [lx, ly] = pts[pts.length - 1];
    const c = Math.cos(m.facing);
    const s = Math.sin(m.facing);
    return [{ x: m.x + lx * c - ly * s, y: m.y + lx * s + ly * c, r: 17, part: m.broken.sting ? SKARN_STUMP : SKARN_STING }];
  },

  draw(ctx, m) {
    const r = m.r;
    const P = m.pose;
    const C = monsterColors(m,
      { body: '#5a4632', dark: '#2e2218', plate: '#7a6044', claw: '#6e5236', soft: '#a88a5a', venom: '#8fe05a', eye: '#d8ff9a' },
      { body: '#5e3a2a', dark: '#2e1a12', plate: '#86503a', claw: '#7a4430', soft: '#b8805a', venom: '#c4ff5a', eye: '#ffffff' });
    const sting = m.vis.sting || 0;

    ctx.rotate(m.facing);
    ctx.scale(P.stretch, 2 - P.stretch);

    // Schwanz: unter dem Körper, solange er hinten liegt
    if (sting < 0.4) this.drawTail(ctx, m, C, sting);

    // 8 Beine
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      for (const s of [-1, 1]) {
        const ph = Math.sin(m.walk * 0.12 + i * 1.6 + (s > 0 ? Math.PI : 0)) * 7;
        const bx = r * 0.35 - i * r * 0.3;
        const kx = bx + r * 0.1 + ph * 0.4;
        const ky = s * r * 0.85;
        const fx = bx - r * 0.1 + ph;
        const fy = s * r * 1.2;
        ctx.beginPath();
        ctx.moveTo(bx, s * r * 0.35);
        ctx.lineTo(kx, ky);
        ctx.lineTo(fx, fy);
        ctx.stroke();
      }
    }

    // Scheren an langen Armen – öffnen sich beim Ausholen, schnappen beim Hieb zu
    let reach = 0;
    let open = 0.35 + Math.sin(m.anim * 3) * 0.08;
    if (P.swingK !== null && !P.rear && !P.spin && sting < 0.3) {
      reach = P.swingK < 0 ? P.swingK * r * 0.15 : P.swingK * r * 0.45;
      open = P.swingK < 0 ? 0.35 - P.swingK * 0.5 : 0.85 * (1 - P.swingK);
    }
    const cw = m.wear('claws');
    for (const s of [-1, 1]) {
      const sx = r * 0.55;
      const sy = s * r * 0.4;
      const cx = r * 1.3 + reach;
      const cy = s * r * 0.75;
      ctx.strokeStyle = C.dark;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(r * 0.95 + reach * 0.5, s * r * 0.9);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-s * 0.25);
      ctx.scale(1.3, 1.3);
      ctx.fillStyle = C.claw;
      fillEllipse(ctx, 0, 0, r * 0.34, r * 0.24);
      ctx.strokeStyle = C.dark;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // zwei Zangenfinger (zerbrochen: abgesplittert und kürzer)
      const len = m.broken.claws ? 0.45 : cw > 0.7 ? 0.8 : 1;
      ctx.fillStyle = C.plate;
      for (const f of [-1, 1]) {
        const ang = f * open * 0.6;
        ctx.save();
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(r * 0.18, f * r * 0.12);
        ctx.quadraticCurveTo(r * 0.5 * len, f * r * 0.2, r * 0.62 * len, f * r * 0.02);
        ctx.lineTo(r * 0.2, f * r * 0.02);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      if (cw > 0.35 || m.broken.claws) {
        ctx.strokeStyle = 'rgba(30,20,10,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-r * 0.15, -r * 0.08);
        ctx.lineTo(r * 0.02, r * 0.04);
        ctx.lineTo(-r * 0.04, r * 0.14);
        if (cw > 0.7 || m.broken.claws) { ctx.moveTo(r * 0.1, -r * 0.15); ctx.lineTo(r * 0.18, -r * 0.02); }
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.lineCap = 'butt';

    // Körper: Kopfbruststück vorn, gegliederter Hinterleib
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 3;
    for (let i = 3; i >= 0; i--) {
      const sx = -r * 0.55 + i * r * 0.18;
      ctx.fillStyle = litFill(ctx, m, sx, 0, r * 0.5, i % 2 ? C.body : C.plate);
      fillEllipse(ctx, sx, 0, r * 0.42, r * (0.5 + i * 0.04));
      ctx.stroke();
    }
    // weiche Flanken (Schwachstelle)
    ctx.fillStyle = C.soft;
    for (const s of [-1, 1]) fillEllipse(ctx, -r * 0.15, s * r * 0.55, r * 0.42, r * 0.14);
    ctx.fillStyle = litFill(ctx, m, r * 0.45, 0, r * 0.55, C.plate);
    fillEllipse(ctx, r * 0.45, 0, r * 0.55, r * 0.5);
    ctx.stroke();
    bodyTexture(ctx, r * 0.45, 0, r * 0.55, r * 0.5, 18, 'rgba(30,20,10,0.35)', 'crack', 51);
    // Augenhöcker
    ctx.fillStyle = m.state === 'dead' ? '#333' : C.eye;
    fillCircle(ctx, r * 0.72, -r * 0.1, 3.5);
    fillCircle(ctx, r * 0.72, r * 0.1, 3.5);
    fillCircle(ctx, r * 0.6, -r * 0.2, 2.5);
    fillCircle(ctx, r * 0.6, r * 0.2, 2.5);
    // grün glimmendes Maul beim Spucken
    if (P.mouth > 0) {
      ctx.fillStyle = `rgba(143,224,90,${0.3 + 0.5 * P.mouth})`;
      fillCircle(ctx, r * 0.95, 0, 5 + P.mouth * 9);
    }

    // Schwanz über dem Körper, wenn er zum Stich ausholt
    if (sting >= 0.4) this.drawTail(ctx, m, C, sting);
  },

  drawTail(ctx, m, C, k) {
    const pts = skarnTail(m, k);
    ctx.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      ctx.strokeStyle = C.dark;
      ctx.lineWidth = Math.max(8, 20 - i * 1.6) + 4;
      ctx.beginPath();
      ctx.moveTo(pts[i - 1][0], pts[i - 1][1]);
      ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
      ctx.strokeStyle = i % 2 ? C.body : C.plate;
      ctx.lineWidth = Math.max(8, 20 - i * 1.6);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    const [tx, ty] = pts[pts.length - 1];
    const [bx, by] = pts[pts.length - 2];
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(Math.atan2(ty - by, tx - bx));
    if (m.broken.sting) {
      ctx.fillStyle = C.dark;
      fillEllipse(ctx, 2, 0, 9, 7);
    } else {
      const sw = m.wear('sting');
      // Giftblase mit Stachel; tropft, wenn er gleich zusticht
      ctx.fillStyle = C.venom;
      ctx.save();
      ctx.globalAlpha *= 0.35 + 0.25 * Math.sin(m.anim * 4) + 0.3 * k;
      fillCircle(ctx, 2, 0, 16);
      ctx.restore();
      ctx.fillStyle = C.soft;
      fillEllipse(ctx, 0, 0, 11, 9);
      ctx.fillStyle = C.dark;
      ctx.beginPath();
      ctx.moveTo(6, -5);
      ctx.lineTo(sw > 0.7 ? 18 : 24, 0);
      ctx.lineTo(6, 5);
      ctx.closePath();
      ctx.fill();
      if (sw > 0.35) {
        ctx.strokeStyle = 'rgba(30,20,10,0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-6, -5);
        ctx.lineTo(0, 1);
        ctx.lineTo(-2, 6);
        ctx.stroke();
      }
    }
    ctx.restore();
  },
};
