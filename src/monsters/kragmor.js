'use strict';
// Kragmor – mittleres Monster. Gepanzerte Bestie mit Prankenhieben und Glutregen.
// Schwachstelle: Kopf. Der stachelige Rücken ist gepanzert, dafür gibt es den Schwanzfeger.

MONSTER_TYPES.kragmor = {
  name: 'Kragmor',
  difficulty: 2,
  desc: ['Gepanzerte Bestie mit', 'Prankenhieben und Glutregen.', 'Bestraft Unachtsamkeit.'],
  weakText: 'Schwachstelle: Kopf · Rücken gepanzert',
  special: 'Wütend: Glutbeben (nicht blockbar)',
  hp: 1600,
  r: 52,
  speed: 105,
  runMult: 1.6,
  turn: 1.8,
  turnRage: 2.4,
  rageSpeed: 1.3,
  delay: [0.7, 1.4],
  rageDelay: [0.35, 0.8],
  stagger: 260,
  chip: 0.12,
  guardCost: 1.3,
  parry: 0.2,
  dust: '#c9a97a',
  emberColors: ['#ff7a2a', '#ffc04a'],
  parts: [
    { name: 'Kopf', max: 45, mult: 1.5 },
    { name: 'Flanke', max: 120, mult: 1.0 },
    { name: 'Rückenstacheln', max: 180, mult: 0.6 },
  ],
  breaks: [
    { key: 'horns', name: 'Hörner', part: 'Kopf', hp: 220, text: 'Hörner abgebrochen!',
      effectText: 'Ansturm schwächer – kracht länger gegen Wände',
      mods: { 'Ansturm': { dmg: 0.65, wallStun: 1.5 }, 'Aschensprung': { dmg: 0.8 } } },
    { key: 'spikes', name: 'Rückenstacheln', part: 'Rückenstacheln', hp: 260, text: 'Rückenpanzer zerbrochen!',
      effectText: 'Rücken verwundbar · weniger Glutregen',
      partMult: { 'Rückenstacheln': 1.25 }, mods: { 'Glutregen': { count: 0.6 } } },
  ],
  counter: 'Bodenstampfer',
  hop: ['Ansturm', 'Glutregen'],
  feint: 0.12,
  chains: [
    { after: 'Prankenhieb', then: 'Bodenstampfer', p: 0.25, rage: 0.4 },
    { after: 'Ansturm', then: 'Schwanzfeger', p: 0.45, rage: 0.65 },
    { after: 'Aschensprung', then: 'Prankenhieb', p: 0.4, rage: 0.6 },
  ],
  attacks: [
    { kind: 'cone', name: 'Prankenhieb', dir: 'front', maxD: 200, w: 5,
      cfg: { tele: 0.7, range: 150, arc: 125, dmg: 18, lunge: 220 }, rage: { count: 2 } },
    { kind: 'cone', name: 'Schwanzfeger', dir: 'rear', maxD: 200, w: 0, wRear: 6,
      cfg: { tele: 0.6, range: 175, arc: 150, offset: 180, dmg: 20, kb: 420, trackRate: 1.5, track: 0.5, rec: 0.6 } },
    { kind: 'charge', name: 'Ansturm', dir: 'front', minD: 170, w: 2.5, wFar: 4,
      cfg: { tele: 0.95, speed: 680, dist: 640, dmg: 24, kb: 520 }, rage: { speed: 800 } },
    { kind: 'stomp', name: 'Bodenstampfer', dir: 'any', maxD: 250, w: 2, wRear: 2,
      cfg: { tele: 1.05, radius: 200, dmg: 28 }, rage: { radius: 245 } },
    { kind: 'rain', name: 'Glutregen', dir: 'any', w: 0.7, wFar: 3,
      cfg: { tele: 0.65, count: 3, dmg: 20 }, rage: { count: 5 } },
    { kind: 'leap', name: 'Aschensprung', dir: 'front', minD: 300, w: 0, wFar: 3,
      cfg: { tele: 0.7, air: 0.75, radius: 135, dmg: 26 } },
    // Nur wütend: gewaltiges Glutbeben – nicht blockbar, nur ausweichen oder weglaufen hilft
    { kind: 'stomp', name: 'Glutbeben', dir: 'any', maxD: 320, w: 2.5, rageOnly: true,
      cfg: { tele: 1.3, radius: 290, dmg: 32, kb: 520, rec: 1.1, unblockable: true } },
  ],

  draw(ctx, m) {
    const r = m.r;
    const P = m.pose;
    const C = monsterColors(m,
      { body: '#7b5a43', dark: '#3e2c21', plate: '#957055', horn: '#d9c9a8', claw: '#e8dcc0', eye: '#ffd84a' },
      { body: '#93412f', dark: '#4a1d14', plate: '#b5583a', horn: '#e8d4b0', claw: '#f2e4c8', eye: '#ff3b1f' });
    ctx.rotate(m.facing);
    ctx.scale(P.stretch, 2 - P.stretch);

    // Pranken und Schwanz je nach Angriff
    const claw = { '-1': 0, '1': 0 };
    let tailAng = 0;
    if (P.swingK !== null && !P.rear) {
      const k = P.swingK;
      claw[String(-P.swingSide)] = k < 0 ? r * 0.6 * k : -r * 0.6 + r * 1.2 * k;
    }
    if (P.swingK !== null && P.rear) {
      tailAng = (P.swingK < 0 ? -P.swingK * 0.7 : 0.7 - 1.6 * P.swingK) * P.swingSide;
    }

    // Schwanz
    ctx.save();
    ctx.rotate(tailAng);
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 16;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, 0);
    ctx.quadraticCurveTo(-r * 1.4, Math.sin(m.anim * 3) * 18, -r * 2.0, Math.sin(m.anim * 3 + 1) * 26);
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.restore();

    // Rückenstacheln (gepanzert; zerbrochen: nur Stümpfe)
    ctx.fillStyle = C.dark;
    const spikeLen = m.broken.spikes ? 1.02 : 1.3 - m.wear('spikes') * 0.12;
    for (let i = -3; i <= 3; i++) {
      const ang = Math.PI + i * 0.32;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang - 0.12) * r * 0.85, Math.sin(ang - 0.12) * r * 0.85);
      ctx.lineTo(Math.cos(ang) * r * spikeLen, Math.sin(ang) * r * spikeLen);
      ctx.lineTo(Math.cos(ang + 0.12) * r * 0.85, Math.sin(ang + 0.12) * r * 0.85);
      ctx.closePath();
      ctx.fill();
    }

    // Pranken
    const wk = Math.sin(m.walk * 0.07) * 6;
    for (const s of [-1, 1]) {
      const cx = r * 0.55 + claw[String(s)] + wk * s;
      const cy = s * r * 0.9;
      ctx.fillStyle = C.dark;
      fillCircle(ctx, cx, cy, r * 0.32);
      ctx.fillStyle = C.claw;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(cx + r * 0.22, cy + k * 7 - 3);
        ctx.lineTo(cx + r * 0.48, cy + k * 8);
        ctx.lineTo(cx + r * 0.22, cy + k * 7 + 3);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Körper
    ctx.fillStyle = litFill(ctx, m, 0, 0, r, C.body);
    fillCircle(ctx, 0, 0, r);
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 4;
    ctx.stroke();
    bodyTexture(ctx, 0, 0, r, r, 60, 'rgba(40,26,16,0.32)', 'fur', 21);
    bodyTexture(ctx, 0, 0, r, r, 22, 'rgba(255,230,200,0.13)', 'fur', 22);
    for (let i = 0; i < 3; i++) {
      const px = -r * 0.15 - i * r * 0.25;
      ctx.fillStyle = litFill(ctx, m, px, 0, r * 0.5, C.plate);
      fillEllipse(ctx, px, 0, r * 0.18, r * 0.5 - i * 6);
      ctx.strokeStyle = 'rgba(30,20,12,0.5)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Kopf (Schwachstelle)
    ctx.fillStyle = litFill(ctx, m, r * 0.85, 0, r * 0.5, C.body);
    fillCircle(ctx, r * 0.85, 0, r * 0.5);
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = C.horn;
    const hw = m.wear('horns');
    const hornK = m.broken.horns ? 0.35 : hw > 0.7 ? 0.85 : 1;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.8, s * r * 0.3);
      ctx.lineTo(r * (0.8 - 0.45 * hornK), s * r * (0.3 + 0.45 * hornK));
      ctx.lineTo(r * 0.95, s * r * 0.42);
      ctx.closePath();
      ctx.fill();
      if (hw > 0.35) {   // Risse im Horn
        ctx.strokeStyle = 'rgba(60,40,30,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(r * 0.72, s * r * 0.4);
        ctx.lineTo(r * 0.62, s * r * 0.47);
        ctx.lineTo(r * 0.6, s * r * 0.56);
        ctx.stroke();
      }
    }
    // Maul (beim Brüllen/Glutregen offen)
    if (P.mouth > 0 || P.lift > 0.2) {
      ctx.fillStyle = '#ff8a3a';
      fillEllipse(ctx, r * 1.25, 0, 6 + 6 * Math.max(P.mouth, P.lift), 9);
    }
    ctx.fillStyle = m.state === 'dead' ? '#333' : C.eye;
    fillCircle(ctx, r * 1.1, -r * 0.2, 5);
    fillCircle(ctx, r * 1.1, r * 0.2, 5);
  },
};
