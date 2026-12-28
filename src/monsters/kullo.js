'use strict';
// Kullo – leichtes Monster. Ein stacheliges Kugeltier mit Panzerbändern.
// Rollt sich zusammen und prallt von Wänden und Felsen ab, verschießt einen Stachelkranz
// und geht in die Igelstellung: Wer dann weiter draufhaut, löst eine größere Stachelexplosion aus.
// Schwachstelle: der ungeschützte Kopf.

MONSTER_TYPES.kullo = {
  name: 'Kullo',
  difficulty: 1,
  desc: ['Stacheliges Kugeltier.', 'Rollt als Ball durch die Arena', 'und prallt von Wänden ab.'],
  weakText: 'Schwachstelle: Kopf',
  special: 'Igelstellung: lieber abwarten statt draufhauen',
  hp: 1000,
  r: 44,
  speed: 100,
  runMult: 1.5,
  turn: 1.5,
  turnRage: 1.9,
  rageSpeed: 1.2,
  delay: [0.95, 1.6],
  rageDelay: [0.6, 1.05],
  stagger: 220,
  chip: 0.05,
  guardCost: 1.0,
  parry: 0.24,
  dust: '#a89470',
  emberColors: ['#efe2c0', '#d8b880'],
  parts: [
    { name: 'Kopf', max: 42, mult: 1.4 },
    { name: 'Flanke', max: 120, mult: 1.0 },
    { name: 'Panzer', max: 180, mult: 0.75 },
  ],
  breaks: [
    { key: 'shell', name: 'Panzerbänder', part: 'Panzer', hp: 200, text: 'Panzer gesprengt!',
      effectText: 'Kullerball prallt seltener ab · Panzer verwundbarer',
      partMult: { 'Panzer': 1.1 }, mods: { 'Kullerball': { bounces: 0.5 } } },
    { key: 'quills', name: 'Stacheln', part: 'Flanke', hp: 170, text: 'Stacheln abgebrochen!',
      effectText: 'Stachelkranz und Igelstellung schwächer',
      mods: { 'Stachelkranz': { count: 0.6, dmg: 0.7 }, 'Igelstellung': { dmg: 0.6, radius: 0.8 } } },
  ],
  counter: 'Igelstellung',
  chains: [
    { after: 'Schnauzenstoß', then: 'Stachelkranz', p: 0.25, rage: 0.45 },
    { after: 'Stachelkranz', then: 'Kullerball', p: 0.25, rage: 0.4 },
  ],
  attacks: [
    { kind: 'cone', name: 'Schnauzenstoß', dir: 'front', maxD: 180, w: 5,
      cfg: { tele: 0.8, range: 120, arc: 80, dmg: 14, kb: 320, lunge: 230 }, rage: { count: 2, followTele: 0.5 } },
    { kind: 'roll', name: 'Kullerball', dir: 'front', minD: 140, w: 3, wFar: 4.5,
      cfg: { tele: 0.9, dmg: 18, speed: 600, bounces: 2, rec: 1.5 }, rage: { bounces: 3, speed: 700, rec: 1.2 } },
    { kind: 'spit', name: 'Stachelkranz', dir: 'any', maxD: 320, w: 2, wRear: 3,
      cfg: { tele: 0.85, ring: true, count: 12, speed: 380, radius: 9, dmg: 10, kb: 200, color: '#efe2c0', style: 'quill', life: 2 },
      rage: { volleys: 2, volleyGap: 0.5 } },
    { kind: 'curl', name: 'Igelstellung', dir: 'any', maxD: 200, w: 1.5, wRear: 3.5, cd: 9,
      cfg: { tele: 0.45, hold: 2.2, radius: 160, dmg: 18 }, rage: { hold: 1.8 } },
  ],

  init(m) { m.vis.roll = 0; m.vis.ball = 0; },

  animate(m, dt) {
    const want = m.pose.ball || 0;
    m.vis.ball += (want - m.vis.ball) * (1 - Math.exp(-14 * dt));
    const a = m.atk;
    if (a && a.kind === 'roll' && a.phase === 'act') m.vis.roll += dt * (a.cfg.speed / m.r);
    else if (m.vis.ball > 0.5) m.vis.roll += dt * 1.5;
  },

  draw(ctx, m) {
    const r = m.r;
    const P = m.pose;
    const C = monsterColors(m,
      { shell: '#b8925e', shellHi: '#e0c48e', shellDk: '#6e5234', skin: '#d9a58a', skinDk: '#9a6a52', quill: '#efe2c0', eye: '#1a120c' },
      { shell: '#b8784e', shellHi: '#e8b07e', shellDk: '#6e3a24', skin: '#e08a7a', skinDk: '#a0524a', quill: '#fff0d0', eye: '#3a0a0a' });
    const ball = m.vis.ball || 0;
    ctx.rotate(m.facing);
    ctx.scale(P.stretch, 2 - P.stretch);
    if (ball > 0.5) this.drawBall(ctx, m, C, ball);
    else this.drawWalk(ctx, m, C, 1 - ball * 2);
  },

  // Stacheln rund um eine Ellipse (nur dort, wo start..end im Bogenmaß liegt)
  drawQuills(ctx, m, C, rx, ry, start, end, n, len, rot = 0) {
    const broken = m.broken.quills;
    ctx.fillStyle = C.quill;
    ctx.strokeStyle = 'rgba(60,40,20,0.6)';
    ctx.lineWidth = 1;
    for (let i = 0; i < n; i++) {
      if (broken && i % 2) continue;
      const a = start + ((end - start) * (i + 0.5)) / n + rot;
      const l = (broken ? len * 0.45 : len) * (0.8 + 0.2 * Math.sin(i * 2.7));
      const bx = Math.cos(a) * rx;
      const by = Math.sin(a) * ry;
      const tx = Math.cos(a) * (rx + l);
      const ty = Math.sin(a) * (ry + l);
      const px = -Math.sin(a) * 3.5;
      const py = Math.cos(a) * 3.5;
      ctx.beginPath();
      ctx.moveTo(bx + px, by + py);
      ctx.lineTo(tx, ty);
      ctx.lineTo(bx - px, by - py);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  },

  drawWalk(ctx, m, C, k) {
    const r = m.r;
    // Füße
    ctx.fillStyle = C.skinDk;
    for (let i = 0; i < 4; i++) {
      const s = i < 2 ? 1 : -1;
      const fx = i % 2 ? -r * 0.45 : r * 0.35;
      const ph = Math.sin(m.walk * 0.1 + i * 1.7) * 6;
      fillEllipse(ctx, fx + ph, s * r * 0.78, 9, 7);
      ctx.fillStyle = C.quill;
      for (const c of [-1, 0, 1]) fillCircle(ctx, fx + ph + 7, s * r * 0.78 + c * 3.5, 1.6);
      ctx.fillStyle = C.skinDk;
    }
    // Stummelschwanz
    fillEllipse(ctx, -r * 1.02, 0, 10, 6);
    // Stachelsaum hinten und an den Seiten
    this.drawQuills(ctx, m, C, r * 0.95, r * 0.75, Math.PI * 0.42, Math.PI * 1.58, 16, 13);
    // Panzer
    ctx.fillStyle = litGradient(ctx, m, -r * 0.1, 0, r, [C.shellHi, C.shell, C.shellDk]);
    ctx.strokeStyle = C.shellDk;
    ctx.lineWidth = 3;
    fillEllipse(ctx, -r * 0.1, 0, r * 0.95, r * 0.78);
    ctx.stroke();
    // Panzerbänder
    const sw = m.wear('shell');
    for (let i = 0; i < 4; i++) {
      const x = -r * 0.62 + i * r * 0.3;
      const h = Math.sqrt(Math.max(0, 1 - ((x + r * 0.1) / (r * 0.95)) ** 2)) * r * 0.78;
      ctx.strokeStyle = C.shellDk;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, -h * 0.96);
      ctx.quadraticCurveTo(x + r * 0.1, 0, x, h * 0.96);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,240,200,0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 4, -h * 0.85);
      ctx.quadraticCurveTo(x + r * 0.1 + 4, 0, x + 4, h * 0.85);
      ctx.stroke();
    }
    if (sw > 0.35 || m.broken.shell) this.drawShellCracks(ctx, r, m.broken.shell || sw > 0.7);
    // Kopf
    const hx = r * 0.82 + (kulloLunge(m) * r * 0.12);
    ctx.fillStyle = C.skinDk;
    for (const s of [-1, 1]) fillEllipse(ctx, hx - r * 0.16, s * r * 0.3, r * 0.12, r * 0.08, s * 0.5);
    ctx.fillStyle = litGradient(ctx, m, hx, 0, r * 0.4, ['#f4c8ac', C.skin, C.skinDk]);
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.25, -r * 0.3);
    ctx.quadraticCurveTo(hx + r * 0.3, -r * 0.28, hx + r * 0.48, 0);
    ctx.quadraticCurveTo(hx + r * 0.3, r * 0.28, hx - r * 0.25, r * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.skinDk;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Nase und Augen
    ctx.fillStyle = '#4a2a22';
    fillCircle(ctx, hx + r * 0.46, 0, 4.5);
    ctx.fillStyle = m.state === 'dead' ? '#555' : C.eye;
    for (const s of [-1, 1]) {
      fillCircle(ctx, hx + r * 0.12, s * r * 0.15, 3.6);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      fillCircle(ctx, hx + r * 0.13, s * r * 0.15 - 1.2, 1.2);
      ctx.fillStyle = m.state === 'dead' ? '#555' : C.eye;
    }
    // benommen nach dem Kullerball
    const a = m.atk;
    if (a && a.kind === 'roll' && a.phase === 'rec') this.drawDizzy(ctx, m, hx);
  },

  drawBall(ctx, m, C, k) {
    const r = m.r;
    const roll = m.vis.roll || 0;
    const curl = m.atk && m.atk.kind === 'curl' ? m.atk : null;
    let len = 14;
    if (curl && curl.phase === 'hold') len = 14 + 10 * (curl.t / curl.cfg.hold) + 2 * Math.sin(m.anim * 40);
    // Stacheln rundum (drehen beim Rollen mit)
    this.drawQuills(ctx, m, C, r * 0.86, r * 0.86, 0, TAU, 22, len, -roll * 0.6);
    ctx.fillStyle = litGradient(ctx, m, 0, 0, r * 0.88, [C.shellHi, C.shell, C.shellDk]);
    ctx.strokeStyle = C.shellDk;
    ctx.lineWidth = 3;
    fillCircle(ctx, 0, 0, r * 0.88);
    ctx.stroke();
    // Bänder laufen beim Rollen über die Kugel
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, TAU);
    ctx.clip();
    for (let i = 0; i < 5; i++) {
      const u = (((i / 5 + roll / TAU) % 1) + 1) % 1;
      const x = (u * 2 - 1) * r;
      const h = Math.sqrt(Math.max(0, r * r - x * x));
      ctx.strokeStyle = C.shellDk;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, -h);
      ctx.quadraticCurveTo(x - x * 0.35, 0, x, h);
      ctx.stroke();
    }
    ctx.restore();
    if (m.broken.shell) this.drawShellCracks(ctx, r * 0.8, true);
    ctx.fillStyle = 'rgba(255,245,220,0.25)';
    fillEllipse(ctx, -r * 0.25, -r * 0.3, r * 0.35, r * 0.18, -0.5 - m.facing);
  },

  drawShellCracks(ctx, r, deep) {
    ctx.strokeStyle = 'rgba(40,25,10,0.85)';
    ctx.lineWidth = deep ? 2.5 : 1.5;
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, -r * 0.4);
    ctx.lineTo(-r * 0.3, -r * 0.15);
    ctx.lineTo(-r * 0.42, r * 0.1);
    ctx.moveTo(r * 0.05, r * 0.45);
    ctx.lineTo(-r * 0.1, r * 0.25);
    if (deep) {
      ctx.moveTo(-r * 0.3, -r * 0.15);
      ctx.lineTo(-r * 0.05, -r * 0.25);
      ctx.moveTo(-r * 0.7, r * 0.2);
      ctx.lineTo(-r * 0.5, r * 0.35);
    }
    ctx.stroke();
  },

  drawDizzy(ctx, m, hx) {
    ctx.fillStyle = '#ffe27a';
    for (let i = 0; i < 3; i++) {
      const a = m.anim * 6 + (i * TAU) / 3;
      fillCircle(ctx, hx + Math.cos(a) * 16, Math.sin(a) * 16, 3);
    }
  },
};

// Vorschnellen des Kopfes beim Schnauzenstoß
function kulloLunge(m) {
  const k = m.pose.swingK;
  return k === null || k === undefined ? 0 : k < 0 ? k * 0.5 : k;
}
