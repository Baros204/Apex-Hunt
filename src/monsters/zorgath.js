'use strict';
// Zorgath – Endgegner (Extrem). Uralter Leerendrache, kämpft in drei Phasen:
//   Phase 1: Klauen, Schwanz, Ansturm, Feueratem, Erdbeben
//   Phase 2 (ab 70 %): erhebt sich – Sturzflug, Schattenmeteore, Leerenblitze
//   Phase 3 (ab 35 %): Weltenbrand – die ganze Arena explodiert, nur Felsdeckung schützt
// Schwachstellen: Kopf und Flügelansätze. Der Schwanz ist schwer gepanzert.

const ZORGATH_SEG = 18;
const ZORGATH_SEGMENTS = 10;

MONSTER_TYPES.zorgath = {
  name: 'Zorgath',
  difficulty: 5,
  desc: ['Uralter Leerendrache. Kämpft', 'in drei Phasen und setzt am', 'Ende die ganze Arena in Brand.'],
  weakText: 'Schwachstelle: Kopf & Flügel',
  special: 'Endgegner · Weltenbrand: nur Felsen schützen',
  phasesText: 'Phasen: 3 (ab 70 % und 35 % Leben)',
  hp: 3800,
  r: 60,
  spriteSize: 8.6,
  speed: 120,
  runMult: 1.7,
  turn: 1.8,
  turnRage: 2.3,
  rageSpeed: 1.25,
  delay: [0.7, 1.2],
  rageDelay: [0.45, 0.8],
  stagger: 420,
  chip: 0.25,
  guardCost: 1.8,
  parry: 0.13,
  fatigueMax: 130,
  tiredTime: 3,
  dust: '#7a6a8a',
  emberColors: ['#b04aff', '#ff4aa0', '#e0a8ff'],
  parts: [
    { name: 'Kopf', max: 30, mult: 1.35 },
    { name: 'Flügel', max: 110, mult: 1.1 },
    { name: 'Schwanzpanzer', max: 180, mult: 0.7 },
  ],
  phases: [
    { at: 0.7, text: 'Zorgath erhebt sich!', sub: 'Phase 2 · Sturzflug, Schattenmeteore und Leerenblitze',
      color: '#c77dff' },
    { at: 0.35, text: 'WELTENBRAND', sub: 'Phase 3 · Glüht die Arena lila: ab hinter einen Felsen!',
      color: '#ff4aa0', flash: 'rgba(255,60,160,0.35)' },
  ],
  breaks: [
    { key: 'horns', name: 'Hörner', part: 'Kopf', hp: 300, text: 'Hörner abgebrochen!',
      effectText: 'Kopf noch verwundbarer · Feueratem schwächer',
      partMult: { 'Kopf': 1.6 }, mods: { 'Feueratem': { dmg: 0.7, range: 0.8 } } },
    { key: 'wings', name: 'Flügel', part: 'Flügel', hp: 380, text: 'Flügel zerrissen!',
      effectText: 'Kein Sturzflug mehr · weniger Schattenmeteore',
      disable: ['Sturzflug'], mods: { 'Schattenmeteore': { count: 0.5 } } },
    { key: 'tail', name: 'Schwanzpanzer', part: 'Schwanzpanzer', hp: 340, text: 'Schwanzpanzer gesprengt!',
      effectText: 'Schwanzschlag schwächer · Schwanz nicht mehr gepanzert',
      partMult: { 'Schwanzpanzer': 1.0 }, mods: { 'Schwanzschlag': { dmg: 0.6, range: 0.8 } } },
  ],
  counter: 'Schwanzschlag',
  hop: ['Leerenansturm', 'Feueratem', 'Sturzflug'],
  feint: 0.2,
  chains: [
    { after: 'Klauenhieb', then: 'Schwanzschlag', p: 0.45, rage: 0.60 },
    { after: 'Leerenansturm', then: 'Schwanzschlag', p: 0.55, rage: 0.75 },
    { after: 'Sturzflug', then: 'Erdbeben', p: 0.55, rage: 0.75 },
    { after: 'Schwanzschlag', then: 'Feueratem', p: 0.45, rage: 0.60, phase: 3 },
  ],
  attacks: [
    { kind: 'cone', name: 'Klauenhieb', dir: 'front', maxD: 195, w: 5,
      cfg: { tele: 0.55, range: 150, arc: 120, dmg: 20, lunge: 180, count: 2, followTele: 0.38 }, rage: { count: 3 } },
    { kind: 'cone', name: 'Schwanzschlag', dir: 'any', maxD: 245, w: 1, wRear: 6,
      cfg: { tele: 0.6, range: 230, arc: 360, dmg: 24, kb: 480, act: 0.32, track: 0, rec: 0.6 } },
    { kind: 'breath', name: 'Feueratem', dir: 'front', maxD: 380, w: 3, wFar: 1,
      cfg: { tele: 0.8, dur: 1.5, range: 330, arc: 50, dmg: 9, tick: 0.3 }, rage: { dur: 2.0, trackRate: 1.2 } },
    { kind: 'charge', name: 'Leerenansturm', dir: 'front', minD: 180, w: 2, wFar: 2.5,
      cfg: { tele: 0.7, speed: 820, dist: 620, dmg: 26, wallStun: 1.4 }, rage: { repeats: 2 } },
    { kind: 'stomp', name: 'Erdbeben', dir: 'any', maxD: 250, w: 2, wRear: 2.5,
      cfg: { tele: 0.8, radius: 220, dmg: 24, kb: 480 } },
    // ab Phase 2
    { kind: 'leap', name: 'Sturzflug', dir: 'front', minD: 200, w: 2.5, wFar: 4, phase: 2,
      cfg: { tele: 0.8, air: 1.0, height: 260, radius: 150, dmg: 32, maxDist: 700, fatigue: 18 } },
    { kind: 'rain', name: 'Schattenmeteore', dir: 'any', w: 2, wFar: 3, phase: 2,
      cfg: { tele: 0.9, count: 6, radius: 70, dmg: 22, fuse: 1.3, gap: 0.12, spreadMin: 60, spreadMax: 260, style: 'void' },
      rage: { count: 8 } },
    { kind: 'lines', name: 'Leerenblitze', dir: 'front', w: 1.5, wFar: 2.5, phase: 2,
      cfg: { tele: 0.7, count: 3, spread: 60, dmg: 26, width: 50, unblockable: true, style: 'void' }, rage: { count: 5, spread: 80 } },
    // Phase 3: Weltenbrand alle ~24 s
    { kind: 'nova', name: 'Weltenbrand', dir: 'any', w: 1, phase: 3, cd: 24, priority: true,
      cfg: { tele: 3.2, dmg: 75, rocks: 2, coverDist: 150, bannerText: 'WELTENBRAND!', bannerSub: 'Versteck dich hinter einem Felsen!' } },
  ],

  init(m) {
    m.vis.tail = [];
    m.vis.flap = 0;
    for (let i = 0; i < ZORGATH_SEGMENTS; i++) {
      const d = m.r * 0.9 + i * ZORGATH_SEG;
      m.vis.tail.push({ x: m.x - Math.cos(m.facing) * d, y: m.y - Math.sin(m.facing) * d });
    }
  },

  // Phase 3 beginnt direkt mit dem ersten Weltenbrand
  onPhase(m, n) {
    if (n === 3) m.cdT['Weltenbrand'] = m.anim + 1.5;
  },

  animate(m, dt) {
    const pts = m.vis.tail;
    const f = m.facing;
    pts[0].x = m.x - Math.cos(f) * m.r * 0.9;
    pts[0].y = m.y - Math.sin(f) * m.r * 0.9;
    const k = 1 - Math.exp(-4 * dt);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const pp = i >= 2 ? pts[i - 2] : { x: m.x, y: m.y };
      const l0 = Math.hypot(prev.x - pp.x, prev.y - pp.y) || 1;
      const sway = Math.sin(m.anim * 2.5 - i * 0.5) * 1.4;
      const nx = -(prev.y - pp.y) / l0;
      const ny = (prev.x - pp.x) / l0;
      const tx = prev.x + ((prev.x - pp.x) / l0) * ZORGATH_SEG + nx * sway;
      const ty = prev.y + ((prev.y - pp.y) / l0) * ZORGATH_SEG + ny * sway;
      pts[i].x += (tx - pts[i].x) * k;
      pts[i].y += (ty - pts[i].y) * k;
      const dx = pts[i].x - prev.x;
      const dy = pts[i].y - prev.y;
      const l = Math.hypot(dx, dy) || 1;
      pts[i].x = prev.x + (dx / l) * ZORGATH_SEG;
      pts[i].y = prev.y + (dy / l) * ZORGATH_SEG;
    }
    // Flügelschlag: in der Luft kräftig, sonst langsames Atmen
    const flying = m.pose.air > 0 || (m.atk && m.atk.kind === 'nova');
    m.vis.flap += dt * (flying ? 9 : 1.6);
  },

  draw(ctx, m) {
    const r = m.r;
    const P = m.pose;
    const C = monsterColors(m,
      { body: '#2d2238', dark: '#140e1c', plate: '#43325a', membrane: '#4a2a66', bone: '#6a5880', glow: '#b04aff', horn: '#d8cbe8', eye: '#ff4aa0' },
      { body: '#3a1f38', dark: '#1c0c1a', plate: '#5a2a50', membrane: '#6a2050', bone: '#8a4a78', glow: '#ff4aa0', horn: '#f0d0e8', eye: '#ffffff' });
    const glowA = m.phase >= 3 ? 0.9 : m.phase >= 2 ? 0.6 : 0.3;

    // Schwanz (Weltkoordinaten relativ zur Körpermitte) mit Stachelreihe und Klinge
    const pts = m.vis.tail;
    ctx.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      ctx.strokeStyle = C.dark;
      ctx.lineWidth = Math.max(8, 30 - i * 2.4) + 4;
      ctx.beginPath();
      ctx.moveTo(pts[i - 1].x - m.x, pts[i - 1].y - m.y);
      ctx.lineTo(pts[i].x - m.x, pts[i].y - m.y);
      ctx.stroke();
      ctx.strokeStyle = C.body;
      ctx.lineWidth = Math.max(8, 30 - i * 2.4);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    const tw = m.wear('tail');
    ctx.fillStyle = m.broken.tail ? C.bone : C.plate;
    for (let i = 1; i < pts.length - 1; i++) {
      if (m.broken.tail && i % 2) continue;
      if (tw > 0.5 && i === 4) continue;
      fillCircle(ctx, pts[i].x - m.x, pts[i].y - m.y, Math.max(3, 9 - i * 0.6));
    }
    const tip = pts[pts.length - 1];
    const tb = pts[pts.length - 2];
    ctx.save();
    ctx.translate(tip.x - m.x, tip.y - m.y);
    ctx.rotate(Math.atan2(tip.y - tb.y, tip.x - tb.x));
    ctx.fillStyle = m.broken.tail ? C.bone : C.horn;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(8, -14);
    ctx.lineTo(m.broken.tail ? 12 : 26, 0);
    ctx.lineTo(8, 14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.rotate(m.facing);
    ctx.scale(P.stretch, 2 - P.stretch);

    // Beine mit Klauen (unter den Flügeln)
    const wk = Math.sin(m.walk * 0.07) * 9;
    ctx.fillStyle = C.dark;
    for (const [lx, s, ph] of [[r * 0.45, -1, 1], [r * 0.45, 1, -1], [-r * 0.5, -1, -1], [-r * 0.5, 1, 1]]) {
      const fx = lx + wk * ph;
      const fy = s * r * 0.66;
      fillEllipse(ctx, fx, fy, r * 0.22, r * 0.15);
      ctx.fillStyle = C.horn;
      for (const c of [-1, 0, 1]) fillCircle(ctx, fx + r * 0.2, fy + c * 5, 2.5);
      ctx.fillStyle = C.dark;
    }

    // Flügel
    const flap = Math.sin(m.vis.flap || 0);
    const spread = (P.air > 0 ? 1 + flap * 0.25 : 0.82 + flap * 0.04) + P.lift * 0.2;
    const ww = m.wear('wings');
    for (const s of [-1, 1]) this.drawWing(ctx, m, C, s, spread, ww);

    // Körper mit Rückenplatten und (ab Phase 2) glühenden Rissen
    ctx.fillStyle = litFill(ctx, m, 0, 0, r * 1.05, C.body);
    fillEllipse(ctx, 0, 0, r * 1.05, r * 0.7);
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 3;
    ctx.stroke();
    bodyTexture(ctx, 0, 0, r * 1.05, r * 0.7, 70, 'rgba(8,4,14,0.45)', 'scale', 41);
    bodyTexture(ctx, 0, 0, r * 1.05, r * 0.7, 24, 'rgba(200,170,255,0.14)', 'scale', 42);
    ctx.fillStyle = litFill(ctx, m, -r * 0.1, 0, r * 0.8, C.plate);
    for (let i = 0; i < 5; i++) {
      const x = -r * 0.7 + i * r * 0.32;
      ctx.beginPath();
      ctx.moveTo(x - 10, -7);
      ctx.lineTo(x + 8, 0);
      ctx.lineTo(x - 10, 7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = C.glow;
    ctx.globalAlpha *= glowA;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-r * 0.6, -r * 0.35);
    ctx.lineTo(-r * 0.3, -r * 0.2);
    ctx.lineTo(-r * 0.1, -r * 0.4);
    ctx.moveTo(-r * 0.2, r * 0.38);
    ctx.lineTo(r * 0.1, r * 0.22);
    ctx.lineTo(r * 0.35, r * 0.4);
    if (m.phase >= 2) {
      ctx.moveTo(r * 0.3, -r * 0.45);
      ctx.lineTo(r * 0.5, -r * 0.2);
      ctx.moveTo(-r * 0.75, r * 0.15);
      ctx.lineTo(-r * 0.5, r * 0.3);
    }
    ctx.stroke();
    ctx.globalAlpha /= glowA;

    // Hals und Kopf (Hieb stößt nach vorn)
    let headOff = 0;
    if (P.swingK !== null && !P.rear && !P.spin) headOff = P.swingK < 0 ? P.swingK * r * 0.15 : P.swingK * r * 0.3;
    const hx = r * 1.45 + headOff;
    ctx.fillStyle = litFill(ctx, m, hx - r * 0.3, 0, r * 0.7, C.body);
    ctx.beginPath();
    ctx.moveTo(r * 0.75, -r * 0.32);
    ctx.lineTo(hx - r * 0.2, -r * 0.2);
    ctx.lineTo(hx - r * 0.2, r * 0.2);
    ctx.lineTo(r * 0.75, r * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(hx - r * 0.35, -r * 0.3);
    ctx.lineTo(hx + r * 0.35, -r * 0.16);
    ctx.lineTo(hx + r * 0.55, 0);
    ctx.lineTo(hx + r * 0.35, r * 0.16);
    ctx.lineTo(hx - r * 0.35, r * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Hörner (abgebrochen: Stümpfe)
    const hw = m.wear('horns');
    const hl = m.broken.horns ? 0.3 : hw > 0.7 ? 0.8 : 1;
    ctx.fillStyle = C.horn;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.2, s * r * 0.18);
      ctx.quadraticCurveTo(hx - r * 0.55 * hl, s * r * 0.45 * hl, hx - r * (0.2 + 0.75 * hl), s * r * (0.25 + 0.35 * hl));
      ctx.lineTo(hx - r * 0.3, s * r * 0.08);
      ctx.closePath();
      ctx.fill();
      if (hw > 0.35 || m.broken.horns) {
        ctx.strokeStyle = 'rgba(40,20,50,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(hx - r * 0.35, s * r * 0.2);
        ctx.lineTo(hx - r * 0.42, s * r * 0.28);
        ctx.stroke();
      }
    }

    // Maul glüht beim Atem / Weltenbrand
    if (P.mouth > 0) {
      ctx.fillStyle = m.phase >= 3 ? `rgba(255,74,160,${0.3 + 0.5 * P.mouth})` : `rgba(255,140,40,${0.3 + 0.5 * P.mouth})`;
      fillCircle(ctx, hx + r * 0.5, 0, 6 + P.mouth * 14);
    }
    ctx.fillStyle = m.state === 'dead' ? '#333' : C.eye;
    fillEllipse(ctx, hx + r * 0.08, -r * 0.14, 5, 3);
    fillEllipse(ctx, hx + r * 0.08, r * 0.14, 5, 3);
  },

  // Fledermausflügel: Knochenfinger mit Flughaut; zerrissen = Löcher und kürzere Spitzen
  drawWing(ctx, m, C, s, spread, wear) {
    const r = m.r;
    const torn = m.broken.wings;
    const sx = r * 0.25;
    const sy = s * r * 0.45;
    const span = r * 2.0 * spread;
    const elbow = [sx - r * 0.15, s * (r * 0.45 + span * 0.5)];
    const tips = [
      [elbow[0] + r * 0.35, s * (r * 0.45 + span)],
      [elbow[0] - r * 0.25, s * (r * 0.45 + span * 0.95)],
      [elbow[0] - r * 0.85, s * (r * 0.45 + span * 0.75)],
    ];
    if (torn) tips[1] = [lerp(elbow[0], tips[1][0], 0.6), lerp(elbow[1], tips[1][1], 0.6)];
    // Flughaut
    // Flughaut: zum Körper hin dunkler, außen heller und leicht durchscheinend
    const mg = ctx.createLinearGradient(sx, sy, tips[1][0], tips[1][1]);
    mg.addColorStop(0, shade(C.membrane, -30));
    mg.addColorStop(0.6, C.membrane);
    mg.addColorStop(1, shade(C.membrane, 45));
    ctx.fillStyle = mg;
    ctx.globalAlpha *= 0.92;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(elbow[0], elbow[1]);
    ctx.lineTo(tips[0][0], tips[0][1]);
    ctx.quadraticCurveTo(lerp(tips[0][0], tips[1][0], 0.5) - r * 0.1, lerp(tips[0][1], tips[1][1], 0.5) - s * r * 0.15, tips[1][0], tips[1][1]);
    ctx.quadraticCurveTo(lerp(tips[1][0], tips[2][0], 0.5) - r * 0.05, lerp(tips[1][1], tips[2][1], 0.5) - s * r * 0.2, tips[2][0], tips[2][1]);
    ctx.quadraticCurveTo(-r * 0.8, s * r * 0.9, -r * 0.55, s * r * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha /= 0.92;
    // Risse/Löcher je nach Verschleiß
    if (wear > 0.35 || torn) {
      ctx.fillStyle = 'rgba(10,6,14,0.85)';
      fillEllipse(ctx, elbow[0] - r * 0.35, elbow[1] - s * r * 0.05, r * 0.12, r * 0.07, 0.5);
      if (wear > 0.7 || torn) fillEllipse(ctx, elbow[0] - r * 0.05, elbow[1] + s * r * 0.3, r * 0.1, r * 0.06, -0.4);
      if (torn) fillEllipse(ctx, elbow[0] - r * 0.6, elbow[1] + s * r * 0.15, r * 0.14, r * 0.08, 0.2);
    }
    // Knochen
    ctx.strokeStyle = C.bone;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(elbow[0], elbow[1]);
    ctx.stroke();
    ctx.lineWidth = 3;
    for (const t of tips) {
      ctx.beginPath();
      ctx.moveTo(elbow[0], elbow[1]);
      ctx.lineTo(t[0], t[1]);
      ctx.stroke();
    }
    ctx.fillStyle = C.horn;
    fillCircle(ctx, elbow[0], elbow[1], 5);
    ctx.lineCap = 'butt';
  },
};
