'use strict';
// Umbra – schweres Monster. Ein Schattenwolf mit Knochenmaske.
// Verschwindet und taucht hinter dir wieder auf, schickt Schattenkopien von allen Seiten,
// wirft Mondsicheln, die zurückkehren, und sendet Schattenwellen aus, durch die man rollen muss.
// Schwachstelle: die leuchtende Maske – also gefährlich von vorn.

MONSTER_TYPES.umbra = {
  name: 'Umbra',
  difficulty: 3,
  ghost: true,          // verschwindet beim Schattensprung ganz (kein Erdhügel)
  desc: ['Schattenwolf mit Knochenmaske.', 'Springt in deinen Rücken und', 'greift mit Kopien von allen Seiten an.'],
  weakText: 'Schwachstelle: Maske (vorn)',
  special: 'Schattenwellen: nicht blockbar – durchrollen!',
  hp: 2100,
  r: 40,
  speed: 165,
  runMult: 1.5,
  turn: 2.6,
  turnRage: 3.2,
  rageSpeed: 1.25,
  delay: [0.5, 0.95],
  rageDelay: [0.3, 0.6],
  stagger: 300,
  chip: 0.18,
  guardCost: 1.5,
  parry: 0.16,
  dust: '#3a2f4a',
  emberColors: ['#a98cff', '#2a1f3a', '#e0d0ff'],
  parts: [
    { name: 'Maske', max: 35, mult: 1.4 },
    { name: 'Flanke', max: 125, mult: 1.0 },
    { name: 'Rauchschweif', max: 180, mult: 0.8 },
  ],
  breaks: [
    { key: 'mask', name: 'Knochenmaske', part: 'Maske', hp: 200, text: 'Maske zersplittert!',
      effectText: 'Schattensprung nur noch einmal · Mondsicheln weniger',
      mods: { 'Schattensprung': { count: 0.5 }, 'Mondsicheln': { count: 0.6 } } },
    { key: 'tail', name: 'Rauchschweif', part: 'Rauchschweif', hp: 230, text: 'Schweif zerstoben!',
      effectText: 'Weniger Schattenkopien · Schweif verwundbar',
      partMult: { 'Rauchschweif': 1.15 }, mods: { 'Spiegelbilder': { n: 0.5 } } },
  ],
  counter: 'Schattenwellen',
  hop: ['Mondsicheln', 'Schattensprung'],
  feint: 0.22,
  chains: [
    { after: 'Schattenklaue', then: 'Schattensprung', p: 0.50, rage: 0.65 },
    { after: 'Schattensprung', then: 'Schattenklaue', p: 0.45, rage: 0.65 },
    { after: 'Mondsicheln', then: 'Schattensprung', p: 0.50, rage: 0.70 },
    { after: 'Spiegelbilder', then: 'Schattenwellen', p: 0.45, rage: 0.65 },
  ],
  attacks: [
    { kind: 'cone', name: 'Schattenklaue', dir: 'front', maxD: 170, w: 5,
      cfg: { tele: 0.42, range: 125, arc: 110, dmg: 16, lunge: 280, count: 2, followTele: 0.3 }, rage: { count: 3 } },
    { kind: 'blink', name: 'Schattensprung', dir: 'any', w: 2.5, wRear: 4, wFar: 3.5,
      cfg: { tele: 0.45, dmg: 22 }, rage: { count: 2, tele: 0.4 } },
    { kind: 'clones', name: 'Spiegelbilder', dir: 'front', minD: 150, w: 2, wFar: 3, cd: 9,
      cfg: { tele: 1.1, dmg: 20 }, rage: { n: 3, tele: 0.95 } },
    { kind: 'spit', name: 'Mondsicheln', dir: 'front', minD: 170, w: 2.5, wFar: 3,
      cfg: { tele: 0.6, count: 3, spread: 50, speed: 640, radius: 13, dmg: 14, kb: 260, color: '#e8e0ff', style: 'crescent',
        boomerang: true, out: 0.75, life: 4 }, rage: { count: 5, spread: 70 } },
    { kind: 'waves', name: 'Schattenwellen', dir: 'any', maxD: 280, w: 1.5, wRear: 3.5,
      cfg: { tele: 0.8, dmg: 18, unblockable: true }, rage: { count: 4, gap: 0.45 } },
  ],

  init(m) {
    m.vis.fade = 1;
    m.vis.wisps = [];
  },

  animate(m, dt) {
    // Sichtbarkeit beim Schattensprung
    const a = m.atk;
    let want = 1;
    if (a && a.kind === 'blink') {
      if (a.phase === 'tele') want = 1 - Math.min(1, a.t / a.tele);
      else if (a.phase === 'gone') want = 0;
    }
    m.vis.fade += (want - m.vis.fade) * (1 - Math.exp(-(want < m.vis.fade ? 10 : 18) * dt));
    // Rauchfetzen am Schweif (nur fürs Aussehen)
    const w = m.vis.wisps;
    for (const p of w) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    while (w.length && w[0].t > 0.9) w.shift();
    if (!m.hidden && Math.random() < dt * 22) {
      const back = m.facing + Math.PI + rand(-0.4, 0.4);
      w.push({ x: m.x + Math.cos(back) * m.r * 1.5, y: m.y + Math.sin(back) * m.r * 1.5, vx: rand(-20, 20), vy: rand(-30, -10), t: 0, s: rand(6, 12) });
    }
  },

  draw(ctx, m) {
    const r = m.r;
    const P = m.pose;
    const ghost = !!m.ghost;
    const C = monsterColors(m,
      { fur: '#2e2640', furHi: '#5a4a7e', furDk: '#120e1c', mask: '#e8e0d0', maskDk: '#9a8e7a', eye: '#b48cff', glow: 'rgba(180,140,255,' },
      { fur: '#33203a', furHi: '#6a3a6e', furDk: '#140812', mask: '#f0d8d0', maskDk: '#a07a70', eye: '#ff5a7a', glow: 'rgba(255,90,120,' });
    const fade = ghost ? 1 : (m.vis.fade == null ? 1 : m.vis.fade);
    if (fade <= 0.02) return;

    // Rauchfetzen (Weltkoordinaten → vor der Drehung zeichnen)
    if (!ghost) {
      ctx.save();
      ctx.translate(-m.x, -m.y + (P.lift || 0) * 20);
      for (const p of m.vis.wisps || []) {
        ctx.fillStyle = `rgba(60,45,90,${0.35 * (1 - p.t / 0.9) * fade})`;
        fillCircle(ctx, p.x, p.y, p.s * (1 + p.t));
      }
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha *= fade;
    ctx.rotate(m.facing);
    ctx.scale(P.stretch, 2 - P.stretch);

    // Rauchschweif
    const tw = m.broken.tail ? 0.5 : 1;
    for (let i = 0; i < 6; i++) {
      const k = i / 5;
      const x = -r * (0.9 + k * 1.1 * tw);
      const y = Math.sin(m.anim * 4 - i * 0.7) * r * 0.22 * k;
      ctx.fillStyle = `rgba(${ghost ? '120,90,200' : '40,32,60'},${0.9 - k * 0.55})`;
      fillCircle(ctx, x, y, r * (0.32 - k * 0.12) * (1 + 0.1 * Math.sin(m.anim * 7 + i)));
    }

    // Beine (schlanke Wolfsläufe)
    ctx.strokeStyle = C.furDk;
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    for (let i = 0; i < 4; i++) {
      const s = i % 2 ? 1 : -1;
      const front = i < 2;
      const bx = front ? r * 0.45 : -r * 0.5;
      const ph = Math.sin(m.walk * 0.08 + i * 1.6 + (front ? 0 : Math.PI)) * 12;
      ctx.beginPath();
      ctx.moveTo(bx, s * r * 0.3);
      ctx.lineTo(bx + ph * 0.5 + 4, s * r * 0.62);
      ctx.lineTo(bx + ph + 8, s * r * 0.72);
      ctx.stroke();
      ctx.fillStyle = C.furDk;
      fillEllipse(ctx, bx + ph + 10, s * r * 0.72, 6, 4.5);
      ctx.fillStyle = C.mask;
      for (const c of [-1, 0, 1]) fillCircle(ctx, bx + ph + 15, s * r * 0.72 + c * 2.5, 1.3);
    }
    ctx.lineCap = 'butt';

    // Körper: gestreckt, Mähne zum Kopf hin
    ctx.fillStyle = litGradient(ctx, m, -r * 0.05, 0, r * 0.95, [C.furHi, C.fur, C.furDk]);
    fillEllipse(ctx, -r * 0.05, 0, r * 0.98, r * 0.56);
    // Fellzacken auf dem Rücken
    ctx.fillStyle = C.furDk;
    for (let i = 0; i < 7; i++) {
      const x = -r * 0.7 + i * r * 0.2;
      const h = 8 + 4 * Math.sin(i * 2.1 + m.anim * 3);
      ctx.beginPath();
      ctx.moveTo(x - 6, -2);
      ctx.lineTo(x - 2, -h);
      ctx.lineTo(x + 6, 0);
      ctx.lineTo(x - 2, h);
      ctx.closePath();
      ctx.fill();
    }
    // Mähne
    ctx.fillStyle = litGradient(ctx, m, r * 0.45, 0, r * 0.55, [C.furHi, C.fur, C.furDk]);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI + (i - 3) * 0.42;
      fillEllipse(ctx, r * 0.5 + Math.cos(a) * r * 0.25, Math.sin(a) * r * 0.42, r * 0.28, r * 0.17, a);
    }

    // Kopf mit Knochenmaske – schnappt beim Angriff vor
    const swing = P.swingK === null ? 0 : P.swingK;
    const hx = r * 0.82 + (swing > 0 ? swing * r * 0.2 : swing * r * 0.08);
    ctx.fillStyle = C.furDk;
    for (const s of [-1, 1]) {                       // Ohren
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.2, s * r * 0.14);
      ctx.lineTo(hx - r * 0.46, s * r * 0.34);
      ctx.lineTo(hx - r * 0.12, s * r * 0.3);
      ctx.closePath();
      ctx.fill();
    }
    const mw = m.wear('mask');
    ctx.fillStyle = litGradient(ctx, m, hx, 0, r * 0.38, ['#ffffff', C.mask, C.maskDk]);
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.18, -r * 0.27);
    ctx.quadraticCurveTo(hx + r * 0.2, -r * 0.24, hx + r * 0.5, -r * 0.06);
    ctx.lineTo(hx + r * 0.56, 0);
    ctx.lineTo(hx + r * 0.5, r * 0.06);
    ctx.quadraticCurveTo(hx + r * 0.2, r * 0.24, hx - r * 0.18, r * 0.27);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.maskDk;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Hörner der Maske (zerbrochen: Stummel)
    ctx.fillStyle = C.mask;
    for (const s of [-1, 1]) {
      const L = m.broken.mask ? 0.12 : 0.38;
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.12, s * r * 0.2);
      ctx.quadraticCurveTo(hx - r * 0.3, s * r * (0.3 + L), hx - r * (0.2 + L), s * r * (0.26 + L * 0.9));
      ctx.lineTo(hx - r * 0.02, s * r * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (mw > 0.35 || m.broken.mask) {
      ctx.strokeStyle = 'rgba(40,30,20,0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.05, -r * 0.24);
      ctx.lineTo(hx + r * 0.12, -r * 0.08);
      ctx.lineTo(hx + r * 0.04, 0);
      if (m.broken.mask) { ctx.moveTo(hx + r * 0.3, r * 0.15); ctx.lineTo(hx + r * 0.2, r * 0.02); }
      ctx.stroke();
    }
    // leuchtende Augen
    if (m.state !== 'dead' && !ghost) {
      for (const s of [-1, 1]) {
        ctx.fillStyle = C.glow + '0.35)';
        fillCircle(ctx, hx + r * 0.16, s * r * 0.11, 8);
        ctx.fillStyle = C.eye;
        fillEllipse(ctx, hx + r * 0.16, s * r * 0.11, 4.5, 2.6, s * 0.3);
        ctx.fillStyle = '#ffffff';
        fillCircle(ctx, hx + r * 0.17, s * r * 0.11, 1.3);
      }
    } else {
      ctx.fillStyle = '#1a1424';
      for (const s of [-1, 1]) fillEllipse(ctx, hx + r * 0.16, s * r * 0.11, 4.5, 2.6, s * 0.3);
    }
    // Maul: glüht beim Aussenden der Wellen
    if (P.mouth > 0) {
      ctx.fillStyle = C.glow + (0.3 + 0.6 * P.mouth) + ')';
      fillCircle(ctx, hx + r * 0.58, 0, 4 + P.mouth * 10);
    }
    ctx.restore();
  },
};
