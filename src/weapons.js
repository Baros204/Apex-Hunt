'use strict';
// Fünf Waffen. Jede Waffe hat:
//  - Angriffsdaten (Ausholen / Treffer / Nachwirkung, Reichweite, Schaden, Hitstop ...)
//  - handle(p, dt): verarbeitet Angriff/Spezial-Eingaben (über p.ctrl) je nach Spielerzustand
//  - draw(ctx, p): zeichnet die Waffe in lokalen Koordinaten (Blickrichtung = +x)
//  - drawCharge(ctx, p): optionale Anzeige beim Aufladen (Weltkoordinaten)

// Alle Angriffsdefinitionen bekommen eine Nummer, damit im Mehrspieler nur die Nummer
// übertragen werden muss (alle Rechner erzeugen dieselbe Liste in derselben Reihenfolge).
const ATK_DEFS = [];

function atkDef(o) {
  const d = Object.assign({
    windup: 0.1, active: 0.1, recovery: 0.3,
    damage: 10, range: 80, arc: 120 * DEG,
    lunge: 0,            // Vorwärtsbewegung während Ausholen + Treffer (negativ = rückwärts)
    hitstop: 0.05, shake: 0.2,
    stagger: null,       // fester Taumelwert (Standard = Schaden × staggerMult)
    staggerMult: 1,
    kind: 'swing',       // swing | thrust | spin | double | smash | pound | shot
    sweep: 1,            // Schwungrichtung
    tick: 0,             // > 0 = Mehrfachtreffer in diesem Abstand
    dodgeCancel: 0.6,    // ab welchem Anteil der Animation Ausweichen erlaubt ist
    cost: 0,             // Ausdauerkosten
    chainAt: 0,          // ab welchem Anteil der Erholung der nächste Kombo-Angriff startet
    color: '#ffffff',
    big: false,
    noHit: false,
  }, o);
  d._id = ATK_DEFS.length;
  ATK_DEFS.push(d);
  return d;
}

function drawBlade(ctx, x0, len, width, color) {
  ctx.fillStyle = '#5a3d22';                         // Griff
  ctx.fillRect(x0, -2.5, 15, 5);
  ctx.fillStyle = '#8a8f98';                         // Parierstange
  ctx.fillRect(x0 + 13, -width * 0.8, 5, width * 1.6);
  ctx.fillStyle = color;                             // Klinge
  ctx.beginPath();
  ctx.moveTo(x0 + 18, -width / 2);
  ctx.lineTo(x0 + 18 + len - 10, -width / 2);
  ctx.lineTo(x0 + 18 + len, 0);
  ctx.lineTo(x0 + 18 + len - 10, width / 2);
  ctx.lineTo(x0 + 18, width / 2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function swingAngle(a) {
  const d = a.def;
  const half = (d.arc / 2) * d.sweep;
  if (a.phase === 'windup') return -half - 0.4 * d.sweep * (a.t / Math.max(0.001, d.windup));
  if (a.phase === 'active') return -half + d.sweep * d.arc * ((a.t - d.windup) / d.active);
  return half;
}

// Ladering mit Stufen-Punkten (Großschwert, Hammer)
function drawLevelRing(ctx, p, levels, levelTime, colors) {
  const lvl = p.chargeLevel;
  const prog = lvl >= levels ? 1 : (p.charge % levelTime) / levelTime;
  const r = p.r + 14;
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = colors[Math.min(levels, lvl + (lvl >= levels ? 0 : 1))];
  if (lvl >= levels) ctx.globalAlpha = 0.6 + Math.sin(p.t * 25) * 0.4;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + TAU * prog);
  ctx.stroke();
  ctx.globalAlpha = 1;
  for (let i = 0; i < levels; i++) {
    ctx.fillStyle = i < lvl ? colors[i + 1] : 'rgba(0,0,0,0.45)';
    fillCircle(ctx, p.x - (levels - 1) * 6 + i * 12, p.y - p.r - 26, 4);
  }
}

function levelUpFx(p, color, lvl) {
  FX.burst(p.x, p.y, color, 8 + lvl * 4, 160, 3, 0.35);
  Sound.play('chime', lvl);
}

// =====================================================================
// Großschwert
// =====================================================================
const GS_LEVEL_TIME = 0.45;
const GS_LEVEL_COLORS = ['#ffffff', '#ffeaa8', '#ffc24a', '#ff8a2a'];
const GS_SWINGS = [0, 1, 2, 3].map((l) => atkDef({
  windup: 0.12, active: 0.13,
  recovery: [0.38, 0.42, 0.48, 0.55][l],
  damage: [26, 40, 58, 85][l],
  range: 100 + l * 6,
  arc: 150 * DEG,
  lunge: [60, 80, 110, 150][l],
  hitstop: [0.06, 0.09, 0.12, 0.18][l],
  shake: [0.25, 0.35, 0.5, 0.75][l],
  kind: 'swing', sweep: 1,
  dodgeCancel: 0.75,
  color: GS_LEVEL_COLORS[l],
  big: l >= 2,
}));

function gsHandle(p, dt) {
  const c = p.ctrl;
  if (p.state === 'move') {
    if (c.wasPressed('attack') || c.wasPressed('special')) {
      p.setState('charge');
      p.charge = 0;
      p.chargeLevel = 0;
    }
  } else if (p.state === 'charge') {
    p.charge += dt;
    const lvl = Math.min(3, Math.floor(p.charge / GS_LEVEL_TIME));
    if (lvl > p.chargeLevel) {
      p.chargeLevel = lvl;
      levelUpFx(p, GS_LEVEL_COLORS[lvl], lvl);
      if (lvl === 3) FX.number(p.x, p.y - 40, 'MAX!', '#ff8a2a', 18);
    }
    if (!c.isDown('attack') && !c.isDown('special')) {
      p.startAttack(GS_SWINGS[p.chargeLevel]);
      p.charge = 0;
    }
  }
}

function gsDraw(ctx, p) {
  let ang = 2.5;                        // Ruheposition: über der Schulter nach hinten
  let color = '#dfe6ee';
  if (p.state === 'charge') {
    ang = -2.2 + Math.sin(p.t * 40) * 0.04 * p.chargeLevel;
    if (p.chargeLevel > 0) color = GS_LEVEL_COLORS[p.chargeLevel];
  } else if (p.atk && p.atk.def.kind === 'swing') {
    ang = swingAngle(p.atk);
  }
  ctx.save();
  ctx.rotate(ang);
  drawBlade(ctx, p.r * 0.3, 62, 11, color);
  ctx.restore();
}

// =====================================================================
// Doppelklingen
// =====================================================================
const DUAL_COMBO = [
  atkDef({ windup: 0.05, active: 0.08, recovery: 0.16, damage: 10, range: 74, arc: 130 * DEG,
    lunge: 140, hitstop: 0.035, shake: 0.12, sweep: 1, cost: 7, dodgeCancel: 0, color: '#bff3ff' }),
  atkDef({ windup: 0.05, active: 0.08, recovery: 0.16, damage: 10, range: 74, arc: 130 * DEG,
    lunge: 140, hitstop: 0.035, shake: 0.12, sweep: -1, cost: 7, dodgeCancel: 0, color: '#bff3ff' }),
  atkDef({ windup: 0.06, active: 0.18, recovery: 0.26, damage: 8, tick: 0.09, range: 82, arc: 160 * DEG,
    lunge: 180, hitstop: 0.045, shake: 0.18, sweep: 1, cost: 9, dodgeCancel: 0, kind: 'double', color: '#8fe8ff' }),
];
const DUAL_SPIN = atkDef({
  windup: 0.08, active: 0.6, recovery: 0.22, damage: 6, tick: 0.1, range: 88, arc: TAU,
  lunge: 150, hitstop: 0.03, shake: 0.12, kind: 'spin', cost: 30, dodgeCancel: 0, color: '#8fe8ff',
});

function dualAttack(p) {
  const step = p.combo % 3;
  const def = DUAL_COMBO[step];
  if (!p.spendStamina(def.cost)) return;
  p.combo = step + 1;
  p.startAttack(def);
}

function dualSpin(p) {
  if (!p.spendStamina(DUAL_SPIN.cost)) return;
  p.combo = 0;
  p.startAttack(DUAL_SPIN);
}

function dualHandle(p) {
  const c = p.ctrl;
  if (p.state === 'move') {
    if (c.wasPressed('attack')) dualAttack(p);
    else if (c.wasPressed('special')) dualSpin(p);
  } else if (p.state === 'attack') {
    if (c.wasPressed('attack')) p.queued = 'attack';
    if (c.wasPressed('special')) p.queued = 'special';
    if (p.queued && p.canChain()) {
      const q = p.queued;
      p.queued = null;
      if (q === 'attack') dualAttack(p); else dualSpin(p);
    }
  }
}

function dualDraw(ctx, p) {
  const a = p.atk;
  const drawSmall = (ang, side) => {
    ctx.save();
    ctx.translate(0, side * p.r * 0.55);
    ctx.rotate(ang);
    drawBlade(ctx, p.r * 0.3, 30, 7, '#d6f6ff');
    ctx.restore();
  };
  if (a && a.def.kind === 'spin') {
    drawSmall(-Math.PI / 2, -1);
    drawSmall(Math.PI / 2, 1);
  } else if (a && (a.def.kind === 'swing' || a.def.kind === 'double')) {
    const d = a.def;
    let sweep = d.sweep;
    let ang;
    if (d.kind === 'double' && a.phase === 'active') {
      const k = (a.t - d.windup) / d.tick;
      sweep = Math.floor(k) % 2 === 0 ? 1 : -1;
      ang = (-sweep * d.arc) / 2 + sweep * d.arc * (k % 1);
    } else {
      ang = swingAngle(a);
    }
    drawSmall(ang, sweep > 0 ? -1 : 1);
    drawSmall(sweep > 0 ? 0.9 : -0.9, sweep > 0 ? 1 : -1);
  } else {
    drawSmall(-0.6, -1);
    drawSmall(0.6, 1);
  }
}

// =====================================================================
// Schild und Speer
// =====================================================================
const LANCE_PERFECT = 0.2; // Sekunden nach Blockbeginn, in denen ein Konter ausgelöst wird
const LANCE_THRUSTS = [
  atkDef({ windup: 0.12, active: 0.1, recovery: 0.24, damage: 11, range: 122, arc: 36 * DEG,
    lunge: 60, hitstop: 0.05, shake: 0.15, kind: 'thrust', dodgeCancel: 0.5, chainAt: 0.5, color: '#e6f0ff' }),
  atkDef({ windup: 0.12, active: 0.1, recovery: 0.24, damage: 11, range: 122, arc: 36 * DEG,
    lunge: 60, hitstop: 0.05, shake: 0.15, kind: 'thrust', dodgeCancel: 0.5, chainAt: 0.5, color: '#e6f0ff' }),
  atkDef({ windup: 0.16, active: 0.12, recovery: 0.36, damage: 18, range: 132, arc: 40 * DEG,
    lunge: 150, hitstop: 0.08, shake: 0.3, kind: 'thrust', dodgeCancel: 0.5, chainAt: 0.5, color: '#ffffff' }),
];
const LANCE_COUNTER = atkDef({
  windup: 0.02, active: 0.14, recovery: 0.25, damage: 0, noHit: true, range: 140, arc: 40 * DEG,
  lunge: 120, kind: 'thrust', color: '#ffd84a', dodgeCancel: 0,
});

function lanceThrust(p) {
  const step = p.combo % 3;
  p.combo = step + 1;
  p.startAttack(LANCE_THRUSTS[step]);
}

function lanceBlock(p) {
  p.atk = null;
  p.queued = null;
  p.setState('block');
  p.blockT = 0;
}

function lanceHandle(p, dt) {
  const c = p.ctrl;
  if (p.state === 'move') {
    if (c.wasPressed('special')) lanceBlock(p);
    else if (c.isDown('special')) { lanceBlock(p); p.blockT = 1; } // gehalten: kein Konterfenster
    else if (c.wasPressed('attack')) lanceThrust(p);
  } else if (p.state === 'block') {
    p.blockT += dt;
    if (!c.isDown('special')) p.setState('move');
    else if (c.wasPressed('attack')) lanceThrust(p);
  } else if (p.state === 'attack') {
    // Blocken bricht alles außer dem Trefferzeitpunkt ab
    if (c.wasPressed('special') && p.atk.phase !== 'active') { lanceBlock(p); return; }
    if (c.wasPressed('attack')) p.queued = 'attack';
    if (p.queued && p.canChain()) {
      p.queued = null;
      lanceThrust(p);
    }
  }
}

function lanceDraw(ctx, p) {
  let ext = 0;
  const a = p.atk;
  if (a && a.def.kind === 'thrust') {
    const d = a.def;
    if (a.phase === 'windup') ext = -12 * (a.t / d.windup);
    else if (a.phase === 'active') ext = -12 + 60 * ((a.t - d.windup) / d.active);
    else ext = 48 * (1 - (a.t - d.windup - d.active) / d.recovery);
  }
  const y = p.r * 0.7;
  ctx.fillStyle = '#7a5a36';
  ctx.fillRect(-18 + ext, y - 2.5, 72, 5);
  ctx.fillStyle = a && a.def === LANCE_COUNTER ? '#ffd84a' : '#d8e2ec';
  ctx.beginPath();
  ctx.moveTo(54 + ext, y - 6);
  ctx.lineTo(74 + ext, y);
  ctx.lineTo(54 + ext, y + 6);
  ctx.closePath();
  ctx.fill();

  ctx.lineCap = 'round';
  if (p.state === 'block') {
    const perfect = p.blockT <= p.parryWindow();
    ctx.strokeStyle = p.blockFlash > 0 ? '#ffffff' : perfect ? '#ffe27a' : '#8fb3d9';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, p.r + 9, -1.05, 1.05);
    ctx.stroke();
    if (perfect) {
      ctx.strokeStyle = 'rgba(255,226,122,0.45)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, p.r + 17, -1.1, 1.1);
      ctx.stroke();
    }
  } else {
    ctx.strokeStyle = '#6f8fb3';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, 0, p.r + 6, -2.3, -0.9);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

// =====================================================================
// Kampfhammer – wuchtig, bringt Monster schnell ins Taumeln.
// Spezial halten lädt auf, während man sich (fast) normal bewegt.
// =====================================================================
const HAMMER_LEVEL_TIME = 0.55;
const HAMMER_COLORS = ['#ffffff', '#ffe0a0', '#ffb347'];
const HAMMER_COMBO = [
  atkDef({ windup: 0.2, active: 0.1, recovery: 0.32, damage: 14, range: 88, arc: 110 * DEG, lunge: 90,
    hitstop: 0.08, shake: 0.3, staggerMult: 1.8, sweep: 1, chainAt: 0.35, dodgeCancel: 0.55, color: '#ffe0a0' }),
  atkDef({ windup: 0.2, active: 0.1, recovery: 0.32, damage: 16, range: 88, arc: 110 * DEG, lunge: 90,
    hitstop: 0.08, shake: 0.3, staggerMult: 1.8, sweep: -1, chainAt: 0.35, dodgeCancel: 0.55, color: '#ffe0a0' }),
  atkDef({ windup: 0.26, active: 0.1, recovery: 0.45, damage: 25, range: 92, arc: 60 * DEG, lunge: 130,
    hitstop: 0.13, shake: 0.5, staggerMult: 2.2, kind: 'smash', dodgeCancel: 0.6, color: '#ffc870', big: true }),
];
const HAMMER_POUND = atkDef({
  windup: 0.08, active: 0.12, recovery: 0.42, damage: 30, range: 100, arc: TAU,
  hitstop: 0.12, shake: 0.55, staggerMult: 2.2, kind: 'pound', dodgeCancel: 0.6, color: '#ffd27a', big: true,
});
const HAMMER_SPIN = atkDef({
  windup: 0.06, active: 0.72, recovery: 0.42, damage: 19, tick: 0.24, range: 98, arc: TAU, lunge: 210,
  hitstop: 0.09, shake: 0.35, staggerMult: 1.8, kind: 'spin', dodgeCancel: 0.75, color: '#ffd27a', big: true,
});

function hammerCombo(p) {
  const step = p.combo % 3;
  p.combo = step + 1;
  p.startAttack(HAMMER_COMBO[step]);
}

function hammerRelease(p) {
  const lvl = p.chargeLevel;
  p.charge = 0;
  if (lvl === 0) p.setState('move');
  else p.startAttack(lvl === 1 ? HAMMER_POUND : HAMMER_SPIN);
}

function hammerHandle(p, dt) {
  const c = p.ctrl;
  if (p.state === 'move') {
    if (c.wasPressed('attack')) hammerCombo(p);
    else if (c.wasPressed('special')) {
      p.setState('charge');
      p.charge = 0;
      p.chargeLevel = 0;
    }
  } else if (p.state === 'charge') {
    p.charge += dt;
    const lvl = Math.min(2, Math.floor(p.charge / HAMMER_LEVEL_TIME));
    if (lvl > p.chargeLevel) {
      p.chargeLevel = lvl;
      levelUpFx(p, HAMMER_COLORS[lvl], lvl);
    }
    p.st = Math.max(0, p.st - 10 * dt);
    p.stDelay = 0.5;
    if (!c.isDown('special') || p.st <= 0) hammerRelease(p);
  } else if (p.state === 'attack') {
    if (c.wasPressed('attack')) p.queued = 'attack';
    if (p.queued && p.canChain()) {
      p.queued = null;
      hammerCombo(p);
    }
  }
}

function hammerDraw(ctx, p) {
  let ang = 2.3;
  let ext = 0;
  const a = p.atk;
  if (p.state === 'charge') {
    ang = 2.7 + Math.sin(p.t * 30) * 0.04 * p.chargeLevel;
  } else if (a) {
    const d = a.def;
    if (d.kind === 'swing') ang = swingAngle(a);
    else if (d.kind === 'smash' || d.kind === 'pound') {
      ang = 0;
      if (a.phase === 'windup') ext = -16 * (a.t / Math.max(0.001, d.windup));
      else if (a.phase === 'active') ext = -16 + 26 * ((a.t - d.windup) / d.active);
      else ext = 10;
    } else if (d.kind === 'spin') ang = Math.PI / 2;
  }
  ctx.save();
  ctx.rotate(ang);
  const x0 = p.r * 0.2 + ext;
  ctx.fillStyle = '#6b4a2a';
  ctx.fillRect(x0, -3, 46, 6);
  ctx.fillStyle = '#7d858c';
  ctx.fillRect(x0 + 40, -14, 20, 28);
  ctx.fillStyle = '#a9b1b8';
  ctx.fillRect(x0 + 40, -14, 20, 6);
  ctx.strokeStyle = '#3d4247';
  ctx.lineWidth = 2;
  ctx.strokeRect(x0 + 40, -14, 20, 28);
  ctx.restore();
}

// =====================================================================
// Bogen – Fernkampf. Halten spannt den Bogen (3 Stufen), Loslassen schießt.
// Kritische Distanz: Pfeile treffen auf mittlere Entfernung am stärksten.
// =====================================================================
const BOW_LEVEL_TIME = 0.4;
const BOW_COLORS = ['#ffffff', '#ffffff', '#ffe9a8', '#ffb347'];
const BOW_SHOTS = {
  1: { n: 1, dmg: 6, speed: 900 },
  2: { n: 1, dmg: 16, speed: 1150 },
  3: { n: 3, dmg: 11, speed: 1050, spread: 8 * DEG },
};
const BOW_CRIT_MIN = 130;
const BOW_CRIT_MAX = 420;
const BOW_MAX = 720;
const BOW_RELEASE = atkDef({ windup: 0, active: 0.05, recovery: 0.3, noHit: true, kind: 'shot', dodgeCancel: 0 });
const BOW_BACKSTEP = atkDef({ windup: 0, active: 0.18, recovery: 0.15, noHit: true, kind: 'shot', lunge: -430, dodgeCancel: 0.5 });

function bowFire(p, lvl, angle) {
  const s = BOW_SHOTS[lvl];
  for (let i = 0; i < s.n; i++) {
    const ang = angle + (s.n > 1 ? (i - (s.n - 1) / 2) * s.spread : 0);
    p.projectiles.push({
      x: p.x + Math.cos(angle) * 22, y: p.y + Math.sin(angle) * 22,
      vx: Math.cos(ang) * s.speed, vy: Math.sin(ang) * s.speed,
      dmg: s.dmg, lvl, traveled: 0,
    });
  }
  Sound.play('shoot', lvl);
}

function bowHandle(p, dt) {
  const c = p.ctrl;
  if (p.state === 'move') {
    if (c.wasPressed('attack')) {
      p.setState('charge');
      p.charge = 0;
      p.chargeLevel = 1;
    } else if (c.wasPressed('special') && p.spendStamina(20)) {
      const ang = p.aimAngle();
      p.startAttack(BOW_BACKSTEP);
      bowFire(p, 1, ang);
    }
  } else if (p.state === 'charge') {
    p.charge += dt;
    const lvl = 1 + Math.min(2, Math.floor(p.charge / BOW_LEVEL_TIME));
    if (lvl > p.chargeLevel) {
      p.chargeLevel = lvl;
      levelUpFx(p, BOW_COLORS[lvl], lvl);
    }
    let release = !c.isDown('attack');
    if (p.chargeLevel >= 2) {
      p.st = Math.max(0, p.st - 9 * dt);
      p.stDelay = 0.5;
      if (p.st <= 0) release = true;
    }
    if (release) {
      bowFire(p, p.chargeLevel, p.facing);
      p.startAttack(BOW_RELEASE);
      p.charge = 0;
    }
  }
}

function bowDraw(ctx, p) {
  const charging = p.state === 'charge';
  const pull = charging ? Math.min(1, 0.4 + p.charge / (BOW_LEVEL_TIME * 2)) * 14 : 0;
  const bx = p.r * 0.55 - 10;
  // Köcher auf dem Rücken
  ctx.fillStyle = '#5a3d22';
  ctx.fillRect(-p.r * 0.9, p.r * 0.1, 14, 8);
  ctx.fillStyle = '#e8e0d0';
  for (let i = 0; i < 3; i++) ctx.fillRect(-p.r * 0.9 - 5, p.r * 0.12 + i * 2.5, 5, 1.6);
  // Bogen
  ctx.strokeStyle = '#7a5230';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(bx, 0, 22, -1.15, 1.15);
  ctx.stroke();
  const ex = bx + Math.cos(1.15) * 22;
  const ey = Math.sin(1.15) * 22;
  ctx.strokeStyle = '#e8e0d0';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(ex, -ey);
  ctx.lineTo(ex - pull, 0);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  if (charging) {
    ctx.strokeStyle = BOW_COLORS[p.chargeLevel];
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(ex - pull, 0);
    ctx.lineTo(ex - pull + 38, 0);
    ctx.stroke();
    ctx.fillStyle = BOW_COLORS[p.chargeLevel];
    ctx.beginPath();
    ctx.moveTo(ex - pull + 44, 0);
    ctx.lineTo(ex - pull + 36, -4);
    ctx.lineTo(ex - pull + 36, 4);
    ctx.closePath();
    ctx.fill();
  }
}

// Ziellinie: heller Abschnitt = kritische Distanz
function bowDrawCharge(ctx, p) {
  const cx = Math.cos(p.facing);
  const cy = Math.sin(p.facing);
  const seg = (from, to, color, w) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(p.x + cx * from, p.y + cy * from);
    ctx.lineTo(p.x + cx * to, p.y + cy * to);
    ctx.stroke();
  };
  ctx.setLineDash([8, 8]);
  seg(30, BOW_CRIT_MIN, 'rgba(255,255,255,0.18)', 2);
  seg(BOW_CRIT_MAX, BOW_MAX * 0.85, 'rgba(255,255,255,0.12)', 2);
  ctx.setLineDash([]);
  seg(BOW_CRIT_MIN, BOW_CRIT_MAX, 'rgba(255,214,120,0.45)', 3);
  if (p.chargeLevel === 3) {
    for (const s of [-1, 1]) {
      const a = p.facing + s * BOW_SHOTS[3].spread;
      ctx.strokeStyle = 'rgba(255,180,80,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(a) * 30, p.y + Math.sin(a) * 30);
      ctx.lineTo(p.x + Math.cos(a) * BOW_CRIT_MAX, p.y + Math.sin(a) * BOW_CRIT_MAX);
      ctx.stroke();
    }
  }
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < p.chargeLevel ? BOW_COLORS[i + 1] : 'rgba(0,0,0,0.45)';
    fillCircle(ctx, p.x - 12 + i * 12, p.y - p.r - 26, 4);
  }
}

// =====================================================================
// Übersicht
// =====================================================================
const WEAPONS = {
  greatsword: {
    key: 'greatsword',
    name: 'Großschwert',
    tagline: 'Langsam, aber verheerend.',
    color: '#e0a948',
    dodgeCost: 25,
    chargeMove: 0.32,
    chargeTurn: 5,
    stats: { Tempo: 1, Schaden: 3, Schutz: 1, Reichweite: 2 },
    info: ['Halten: aufladen (3 Stufen)', 'Loslassen: wuchtiger Hieb', 'Volle Ladung = riesig', 'Kaum abbrechbar'],
    hint: ['LMT / J halten: Aufladen – loslassen: Hieb', 'Leertaste / Shift: Ausweichrolle'],
    handle: gsHandle,
    draw: gsDraw,
    drawCharge: (ctx, p) => drawLevelRing(ctx, p, 3, GS_LEVEL_TIME, GS_LEVEL_COLORS),
  },
  dual: {
    key: 'dual',
    name: 'Doppelklingen',
    tagline: 'Ein Wirbelsturm aus Stahl.',
    color: '#5fd3e8',
    dodgeCost: 18,
    stats: { Tempo: 3, Schaden: 1, Schutz: 1, Reichweite: 1 },
    info: ['Schnelle 3er-Kombo', 'Spezial: Klingenwirbel', 'Hiebe kosten Ausdauer', 'Ausweichen jederzeit'],
    hint: ['LMT / J: Kombo   RMT / K: Klingenwirbel', 'Leertaste / Shift: Ausweichrolle'],
    handle: dualHandle,
    draw: dualDraw,
  },
  lance: {
    key: 'lance',
    name: 'Schild & Speer',
    tagline: 'Eine Mauer, die zurückschlägt.',
    color: '#8fb3d9',
    dodgeCost: 22,
    stats: { Tempo: 2, Schaden: 2, Schutz: 3, Reichweite: 2 },
    info: ['Stoß-Kombo (3 Stöße)', 'Blocken (kostet Ausdauer)', 'Block kurz vor Treffer', '= KONTER! Lila = unblockbar'],
    hint: ['LMT / J: Stoß   RMT / K halten: Blocken', 'Block kurz vor dem Treffer = Konter  ·  Leertaste: Ausweichen'],
    handle: lanceHandle,
    draw: lanceDraw,
  },
  hammer: {
    key: 'hammer',
    name: 'Kampfhammer',
    tagline: 'Bringt jedes Monster ins Wanken.',
    color: '#d9b26a',
    dodgeCost: 24,
    chargeMove: 0.85,
    chargeTurn: 9,
    stats: { Tempo: 2, Schaden: 3, Schutz: 1, Reichweite: 1 },
    info: ['Wuchtige 3er-Kombo', 'Spezial halten: aufladen', 'Laden beim Laufen', 'Monster taumeln schnell'],
    hint: ['LMT / J: Kombo   RMT / K halten: Aufladen (2 Stufen)', 'Stufe 1: Stampfer · Stufe 2: Wirbel  ·  Leertaste: Ausweichen'],
    handle: hammerHandle,
    draw: hammerDraw,
    drawCharge: (ctx, p) => drawLevelRing(ctx, p, 2, HAMMER_LEVEL_TIME, HAMMER_COLORS),
  },
  bow: {
    key: 'bow',
    name: 'Bogen',
    tagline: 'Tödlich aus der Distanz.',
    color: '#9fd36a',
    dodgeCost: 18,
    chargeMove: 0.55,
    chargeTurn: 14,
    stats: { Tempo: 3, Schaden: 2, Schutz: 1, Reichweite: 3 },
    info: ['Halten: Bogen spannen', 'Stufe 3: Streuschuss', 'Krit. Distanz beachten', 'Spezial: Rücksprung'],
    hint: ['LMT / J halten: Spannen – loslassen: Schuss', 'RMT / K: Rücksprung-Schuss  ·  Leertaste: Ausweichen'],
    handle: bowHandle,
    draw: bowDraw,
    drawCharge: bowDrawCharge,
  },
};
const WEAPON_ORDER = ['greatsword', 'dual', 'lance', 'hammer', 'bow'];
