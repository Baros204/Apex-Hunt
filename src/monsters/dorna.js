'use strict';
// Dorna – mittleres Monster. Ein wandelnder Dornenbusch mit Wurzelbeinen.
// Lässt Dornen in einer Spur auf dich zuwachsen, fängt dich mit dem Rankenlasso ein
// und lässt beim Dornenkreis die ganze Umgebung aufbrechen – sicher ist nur die Nähe zu ihr.
// Schwachstelle: der Blütenkelch auf dem Rücken.

MONSTER_TYPES.dorna = {
  name: 'Dorna',
  difficulty: 2,
  desc: ['Wandelnder Dornenbusch.', 'Fängt Jäger mit Ranken ein –', 'beim Dornenkreis: ganz nah ran!'],
  weakText: 'Schwachstelle: Blütenkelch (Rücken)',
  special: 'Dornenkreis: sicher nur direkt bei Dorna',
  hp: 1700,
  r: 50,
  speed: 85,
  runMult: 1.6,
  turn: 1.6,
  turnRage: 2.0,
  rageSpeed: 1.2,
  delay: [0.8, 1.4],
  rageDelay: [0.5, 0.95],
  stagger: 260,
  chip: 0.1,
  guardCost: 1.2,
  parry: 0.2,
  dust: '#6b5a3a',
  thorn: '#c9d68a',
  moundColor: '#4a5a2a',
  emberColors: ['#e06a9a', '#ffd84a', '#9acb5a'],
  parts: [
    { name: 'Dornenmaul', max: 40, mult: 0.9 },
    { name: 'Ranken', max: 125, mult: 0.85 },
    { name: 'Blütenkelch', max: 180, mult: 1.45 },
  ],
  breaks: [
    { key: 'bloom', name: 'Blüte', part: 'Blütenkelch', hp: 220, text: 'Blüte zerfetzt!',
      effectText: 'Dornenkreis kleiner · Dornensaat fällt weg',
      disable: ['Dornensaat'], mods: { 'Dornenkreis': { outer: 0.75, dmg: 0.8 } } },
    { key: 'vines', name: 'Ranken', part: 'Ranken', hp: 240, text: 'Ranken abgerissen!',
      effectText: 'Kein Rankenlasso mehr · Rankenpeitsche schwächer',
      disable: ['Rankenlasso'], mods: { 'Rankenpeitsche': { dmg: 0.7, range: 0.85 } } },
  ],
  counter: 'Wurzelschlag',
  feint: 0.1,
  chains: [
    { after: 'Rankenpeitsche', then: 'Wurzelschlag', p: 0.25, rage: 0.4 },
    { after: 'Rankenlasso', then: 'Rankenpeitsche', p: 0.3, rage: 0.5 },
    { after: 'Dornenspur', then: 'Rankenlasso', p: 0.3, rage: 0.5 },
    { after: 'Dornenkreis', then: 'Wurzelschlag', p: 0.35, rage: 0.6 },
  ],
  attacks: [
    { kind: 'cone', name: 'Rankenpeitsche', dir: 'front', maxD: 200, w: 5,
      cfg: { tele: 0.65, range: 170, arc: 140, dmg: 15, lunge: 60, count: 2, followTele: 0.45 }, rage: { count: 3 } },
    { kind: 'trail', name: 'Dornenspur', dir: 'front', minD: 130, w: 3, wFar: 4,
      cfg: { tele: 0.7, dmg: 18 }, rage: { trails: 2, count: 9 } },
    { kind: 'pull', name: 'Rankenlasso', dir: 'front', minD: 190, w: 2.5, wFar: 4,
      cfg: { tele: 0.6, dmg: 8, biteDmg: 24 }, rage: { tele: 0.5, biteTele: 0.4 } },
    { kind: 'donut', name: 'Dornenkreis', dir: 'any', maxD: 420, w: 1.6, wRear: 2.5, cd: 11,
      cfg: { tele: 1.4, dmg: 26 }, rage: { tele: 1.15 } },
    { kind: 'stomp', name: 'Wurzelschlag', dir: 'any', maxD: 190, w: 0.5, wRear: 5,
      cfg: { tele: 0.6, radius: 165, dmg: 16, kb: 400, rec: 0.7 } },
    // Nur wütend: Samen regnen auf die Jäger, Dornen brechen dort hervor
    { kind: 'rain', name: 'Dornensaat', dir: 'any', minD: 150, w: 2.5, rageOnly: true,
      cfg: { tele: 0.7, count: 5, radius: 58, fuse: 1.0, gap: 0.12, dmg: 18, style: 'thorn', spreadMin: 70, spreadMax: 220 } },
  ],

  draw(ctx, m) {
    const r = m.r;
    const P = m.pose;
    const C = monsterColors(m,
      { body: '#4a6a2e', bodyHi: '#7fa04a', bodyDk: '#22341a', bark: '#5a4028', thorn: '#d8e0a0', petal: '#e8709e', petalDk: '#a83a6a', core: '#ffd84a', maw: '#1a1208' },
      { body: '#4a5a2a', bodyHi: '#7a8a3a', bodyDk: '#1e2a12', bark: '#4a2a1a', thorn: '#f0e0a0', petal: '#ff4a5a', petalDk: '#a01a2a', core: '#ffb02a', maw: '#2a0808' });
    const t = m.anim;
    ctx.rotate(m.facing);
    const sink = Math.max(0, -P.lift);           // beim Verwurzeln sinkt sie etwas ein
    ctx.scale(P.stretch * (1 - sink * 0.15), (2 - P.stretch) * (1 - sink * 0.15));

    // Wurzelbeine
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const s = i % 2 ? 1 : -1;
      const row = Math.floor(i / 2);
      const bx = r * 0.3 - row * r * 0.4;
      const ph = Math.sin(m.walk * 0.09 + i * 1.9) * 8;
      const fx = bx + ph - r * 0.1;
      const fy = s * (r * 1.12 + sink * 14);
      ctx.strokeStyle = C.bark;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(bx, s * r * 0.4);
      ctx.quadraticCurveTo(bx + r * 0.25, s * r * 0.85, fx, fy);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx - 8, fy + s * 6);
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + 6, fy + s * 8);
      ctx.stroke();
    }

    // Ranken (Tentakel mit Dornen) – peitschen beim Angriff nach vorn
    const vineLen = m.broken.vines ? 0.55 : 1;
    const swing = P.swingK === null ? 0 : P.swingK;
    for (let i = 0; i < 6; i++) {
      const s = i % 2 ? 1 : -1;
      const base = (0.5 + Math.floor(i / 2) * 0.45) * s;          // Winkel am Körper
      const wig = Math.sin(t * 2.4 + i * 1.3) * 0.25;
      const fwd = swing > 0 && Math.floor(i / 2) === 0 ? swing * 0.9 * -s : 0;
      const ang = base + wig * s + fwd;
      const L = r * (1.05 + 0.15 * Math.sin(i * 3.1)) * vineLen;
      const x0 = Math.cos(ang) * r * 0.55;
      const y0 = Math.sin(ang) * r * 0.55;
      const cx = Math.cos(ang + 0.4 * s) * (r * 0.55 + L * 0.6);
      const cy = Math.sin(ang + 0.4 * s) * (r * 0.55 + L * 0.6);
      const ex = Math.cos(ang + wig) * (r * 0.55 + L);
      const ey = Math.sin(ang + wig) * (r * 0.55 + L);
      for (const [w, col] of [[9, C.bodyDk], [5.5, C.body]]) {
        ctx.strokeStyle = col;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, ex, ey);
        ctx.stroke();
      }
      // Dornen entlang der Ranke
      ctx.fillStyle = C.thorn;
      for (let k = 1; k <= 3; k++) {
        const u = k / 4;
        const px = (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * cx + u * u * ex;
        const py = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * cy + u * u * ey;
        const na = Math.atan2(py, px) + (k % 2 ? 0.9 : -0.9);
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(na + 1.4) * 2.5, py + Math.sin(na + 1.4) * 2.5);
        ctx.lineTo(px + Math.cos(na) * 9, py + Math.sin(na) * 9);
        ctx.lineTo(px + Math.cos(na - 1.4) * 2.5, py + Math.sin(na - 1.4) * 2.5);
        ctx.fill();
      }
    }
    ctx.lineCap = 'butt';

    // Körper: knorriger Buschballen aus mehreren Blattlappen
    ctx.fillStyle = C.bodyDk;
    fillEllipse(ctx, 0, 0, r * 0.82, r * 0.72);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + 0.3;
      const rr = r * (0.3 + 0.05 * Math.sin(i * 5.3));
      const x = Math.cos(a) * r * 0.48;
      const y = Math.sin(a) * r * 0.42;
      ctx.fillStyle = litGradient(ctx, m, x, y, rr, [C.bodyHi, C.body, C.bodyDk]);
      fillCircle(ctx, x, y, rr);
    }
    ctx.fillStyle = litGradient(ctx, m, 0, 0, r * 0.45, [C.bodyHi, C.body, C.bodyDk]);
    fillCircle(ctx, 0, 0, r * 0.45);
    // kleine Dornen auf dem Rücken
    ctx.fillStyle = C.thorn;
    for (let i = 0; i < 12; i++) {
      const a = i * 2.39;
      const d = r * (0.2 + 0.5 * ((i * 0.37) % 1));
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d * 0.85;
      ctx.beginPath();
      ctx.moveTo(x - 3, y + 2);
      ctx.lineTo(x + Math.cos(a) * 7, y + Math.sin(a) * 7);
      ctx.lineTo(x + 3, y - 2);
      ctx.fill();
    }

    // Dornenmaul vorn – öffnet sich beim Lasso und beim Biss
    const open = Math.max(P.mouth || 0, swing > 0 ? swing : 0) * 0.8 + 0.15;
    const mx = r * 0.66;
    ctx.fillStyle = C.bark;
    fillEllipse(ctx, mx, 0, r * 0.3, r * 0.34);
    ctx.fillStyle = C.maw;
    fillEllipse(ctx, mx + r * 0.05, 0, r * 0.18, r * 0.22 * open + 2);
    ctx.fillStyle = C.thorn;
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const x = mx - r * 0.08 + k * r * 0.07;
        const y = s * (r * 0.22 * open + 1);
        ctx.beginPath();
        ctx.moveTo(x - 3, y);
        ctx.lineTo(x, y - s * 7);
        ctx.lineTo(x + 3, y);
        ctx.fill();
      }
    }

    // Blütenkelch auf dem Rücken (Schwachstelle)
    this.drawBloom(ctx, m, C, -r * 0.42, 0, r * 0.36);
  },

  drawBloom(ctx, m, C, x, y, R) {
    const broken = m.broken.bloom;
    const wear = m.wear('bloom');
    const pulse = 1 + 0.05 * Math.sin(m.anim * 3);
    const n = 6;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(m.anim * 0.3);
    for (let i = 0; i < n; i++) {
      if (broken && i % 3) continue;                 // zerfetzt: nur noch Reste
      if (!broken && wear > 0.6 && i === 2) continue;
      const a = (i / n) * TAU;
      ctx.save();
      ctx.rotate(a);
      const g = ctx.createLinearGradient(0, 0, R * pulse, 0);
      g.addColorStop(0, broken ? '#6a5a4a' : C.petalDk);
      g.addColorStop(1, broken ? '#8a7a6a' : C.petal);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(R * 0.5, -R * 0.45, R * pulse * (broken ? 0.6 : 1), 0);
      ctx.quadraticCurveTo(R * 0.5, R * 0.45, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = broken ? '#7a6a3a' : C.core;
    fillCircle(ctx, 0, 0, R * 0.32);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    fillCircle(ctx, -R * 0.08, -R * 0.08, R * 0.1);
    ctx.restore();
  },
};
