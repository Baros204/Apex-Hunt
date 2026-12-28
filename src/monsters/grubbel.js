'use strict';
// Grubbel – leichtes Monster. Ein mürrisches Wühlschwein mit dicken Hauern.
// Langsam, lange Ankündigungen. Schwachstelle: das weiche Hinterteil.

MONSTER_TYPES.grubbel = {
  name: 'Grubbel',
  difficulty: 1,
  desc: ['Mürrischer Wühler mit dicken', 'Hauern. Langsam und gut zu', 'lesen – ideal zum Üben.'],
  weakText: 'Schwachstelle: Hinterteil',
  special: 'Alle Angriffe blockbar',
  hp: 1100,
  r: 48,
  speed: 95,
  runMult: 1.5,
  turn: 1.3,
  turnRage: 1.7,
  rageSpeed: 1.2,
  delay: [1.0, 1.7],
  rageDelay: [0.6, 1.1],
  stagger: 220,
  chip: 0.05,
  guardCost: 1.0,
  parry: 0.24,
  dust: '#8c7a5c',
  emberColors: ['#ff7a2a', '#d9a05a'],
  parts: [
    { name: 'Kopf', max: 40, mult: 1.0 },
    { name: 'Flanke', max: 125, mult: 1.1 },
    { name: 'Hinterteil', max: 180, mult: 1.5 },
  ],
  breaks: [
    { key: 'tusks', name: 'Hauer', part: 'Kopf', hp: 150, text: 'Hauer abgebrochen!',
      effectText: 'Hauerstoß und Rammstoß sind schwächer',
      mods: { 'Hauerstoß': { dmg: 0.6, kb: 0.6 }, 'Rammstoß': { dmg: 0.7 } } },
    { key: 'bristles', name: 'Borstenkamm', part: 'Flanke', hp: 220, text: 'Borstenkamm zerfetzt!',
      effectText: 'Die Flanke ist jetzt verwundbar', partMult: { 'Flanke': 1.35 } },
  ],
  counter: 'Wühlstampfer',
  chains: [
    { after: 'Hauerstoß', then: 'Wühlstampfer', p: 0.2, rage: 0.4 },
    { after: 'Rammstoß', then: 'Hufkick', p: 0.4, rage: 0.6 },
  ],
  attacks: [
    { kind: 'cone', name: 'Hauerstoß', dir: 'front', maxD: 190, w: 5,
      cfg: { tele: 0.85, range: 135, arc: 90, dmg: 16, kb: 320, lunge: 260 }, rage: { count: 2, followTele: 0.55 } },
    { kind: 'cone', name: 'Hufkick', dir: 'rear', maxD: 150, w: 0, wRear: 5,
      cfg: { tele: 0.7, range: 125, arc: 110, offset: 180, dmg: 14, kb: 400, trackRate: 1.2, track: 0.4 } },
    { kind: 'charge', name: 'Rammstoß', dir: 'front', minD: 170, w: 3, wFar: 4,
      cfg: { tele: 1.1, speed: 600, dist: 560, dmg: 20, wallStun: 1.8 }, rage: { repeats: 2 } },
    { kind: 'spit', name: 'Schlammwurf', dir: 'front', minD: 200, w: 2, wFar: 3,
      cfg: { tele: 0.8, speed: 400, radius: 17, dmg: 14, color: '#6b5233', style: 'blob' }, rage: { count: 3, spread: 30 } },
    { kind: 'stomp', name: 'Wühlstampfer', dir: 'any', maxD: 200, w: 1.5, wRear: 1.5,
      cfg: { tele: 1.2, radius: 170, dmg: 18 } },
  ],

  draw(ctx, m) {
    const r = m.r;
    const P = m.pose;
    const C = monsterColors(m,
      { body: '#6e4b33', dark: '#33231a', patch: '#c49276', snout: '#c98b7a', tusk: '#efe6cf', eye: '#1a1a1a' },
      { body: '#7a3f2a', dark: '#3a1d12', patch: '#d39a7a', snout: '#d98b7a', tusk: '#fff4dc', eye: '#ff3b1f' });
    ctx.rotate(m.facing);
    ctx.scale(P.stretch, 2 - P.stretch);

    // Kopfbewegung (Hauerstoß) und Hinterbeine (Hufkick)
    let headOff = 0;
    let kick = 0;
    if (P.swingK !== null) {
      if (P.rear) kick = P.swingK < 0 ? -P.swingK * r * 0.12 : -P.swingK * r * 0.5;
      else headOff = P.swingK < 0 ? P.swingK * r * 0.25 : P.swingK * r * 0.35;
    }

    // Beine
    const wk = Math.sin(m.walk * 0.08);
    ctx.fillStyle = C.dark;
    const legs = [[r * 0.55, -r * 0.72, 1], [r * 0.55, r * 0.72, -1], [-r * 0.55, -r * 0.72, -1], [-r * 0.55, r * 0.72, 1]];
    for (const [lx, ly, ph] of legs) {
      const ox = wk * 8 * ph + (lx < 0 ? kick : 0);
      fillEllipse(ctx, lx + ox, ly, r * 0.24, r * 0.16);
    }

    // Ringelschwanz
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(-r * 1.18, 0, 7, 0, Math.PI * 1.6 + Math.sin(m.anim * 6) * 0.4);
    ctx.stroke();

    // Körper
    ctx.fillStyle = litFill(ctx, m, 0, 0, r * 1.1, C.body);
    fillEllipse(ctx, 0, 0, r * 1.15, r * 0.85);
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 3;
    ctx.stroke();
    bodyTexture(ctx, 0, 0, r * 1.15, r * 0.85, 46, 'rgba(40,24,14,0.35)', 'fur', 11);
    bodyTexture(ctx, 0, 0, r * 1.15, r * 0.85, 18, 'rgba(255,225,190,0.14)', 'fur', 12);

    // Weiches Hinterteil (Schwachstelle)
    ctx.fillStyle = litFill(ctx, m, -r * 0.72, 0, r * 0.45, C.patch);
    fillEllipse(ctx, -r * 0.72, 0, r * 0.36, r * 0.52);

    // Borstenkamm (zerfetzt: nur noch Stummel)
    ctx.fillStyle = C.dark;
    const bw = m.wear('bristles');
    for (let i = 0; i < 7; i++) {
      if (m.broken.bristles && i % 3 !== 0) continue;
      if ((bw > 0.4 && i === 2) || (bw > 0.75 && i === 5)) continue;   // erste Borsten fehlen schon
      const x = -r * 0.45 + i * r * 0.15;
      ctx.beginPath();
      ctx.moveTo(x - 6, -4);
      ctx.lineTo(x - 14, 0);
      ctx.lineTo(x - 6, 4);
      ctx.lineTo(x + 3, 0);
      ctx.closePath();
      ctx.fill();
    }

    // Kopf
    const hx = r * 0.95 + headOff;
    ctx.fillStyle = litFill(ctx, m, hx, 0, r * 0.5, C.body);
    fillEllipse(ctx, hx, 0, r * 0.5, r * 0.48);
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 3;
    ctx.stroke();
    // Ohren
    ctx.fillStyle = C.dark;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.1, s * r * 0.32);
      ctx.lineTo(hx - r * 0.45, s * r * 0.62);
      ctx.lineTo(hx - r * 0.3, s * r * 0.25);
      ctx.closePath();
      ctx.fill();
    }
    // Schnauze
    ctx.fillStyle = litFill(ctx, m, hx + r * 0.42, 0, r * 0.24, C.snout);
    fillEllipse(ctx, hx + r * 0.42, 0, r * 0.2, r * 0.26);
    ctx.fillStyle = C.dark;
    fillCircle(ctx, hx + r * 0.5, -5, 3);
    fillCircle(ctx, hx + r * 0.5, 5, 3);
    // Hauer (abgebrochen: kurze Stümpfe)
    ctx.fillStyle = C.tusk;
    const tw = m.wear('tusks');
    const tipK = tw > 0.7 ? 0.85 : 1;   // Spitzen splittern ab
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.3, s * r * 0.22);
      if (!m.broken.tusks && tipK < 1) {
        ctx.quadraticCurveTo(hx + r * 0.56, s * r * 0.3, hx + r * 0.62, s * r * 0.44);
        ctx.lineTo(hx + r * 0.55, s * r * 0.45);
      } else if (m.broken.tusks) {
        ctx.lineTo(hx + r * 0.42, s * r * 0.3);
        ctx.lineTo(hx + r * 0.36, s * r * 0.38);
      } else {
        ctx.quadraticCurveTo(hx + r * 0.6, s * r * 0.3, hx + r * 0.68, s * r * 0.5);
      }
      ctx.lineTo(hx + r * 0.3, s * r * 0.36);
      ctx.closePath();
      ctx.fill();
      if (tw > 0.35) {   // Risse
        ctx.strokeStyle = 'rgba(70,50,30,0.8)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(hx + r * 0.4, s * r * 0.26);
        ctx.lineTo(hx + r * 0.47, s * r * 0.34);
        ctx.lineTo(hx + r * 0.44, s * r * 0.4);
        ctx.stroke();
      }
    }
    // Augen
    ctx.fillStyle = C.eye;
    fillCircle(ctx, hx + r * 0.12, -r * 0.2, 4);
    fillCircle(ctx, hx + r * 0.12, r * 0.2, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    fillCircle(ctx, hx + r * 0.14, -r * 0.2 - 1.3, 1.3);
    fillCircle(ctx, hx + r * 0.14, r * 0.2 - 1.3, 1.3);
  },
};
