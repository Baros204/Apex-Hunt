'use strict';
// Sieben Waffen. Jede Waffe hat:
//  - Angriffsdaten (Ausholen / Treffer / Nachwirkung, Reichweite, Schaden, Hitstop ...)
//  - moves / start / hold: Zugbaum der Kombos (siehe Kombo-System unten)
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
    blunt: 0,            // Betäubung bei Kopftreffern
    gain: 4,             // füllt die Waffenleiste je Treffer
    wear: 1,             // Schärfeverlust je Treffer
    armor: false,        // während Ausholen + Treffer: kein Zurückzucken, weniger Schaden
    noBounce: false,     // prallt auch stumpf nie ab
  }, o);
  // rollAt: ab welchem Anteil der Erholung man ausrollen kann (statt dodgeCancel über die ganze Animation)
  if (o.rollAt != null) d.dodgeCancel = (d.windup + d.active + d.recovery * o.rollAt) / (d.windup + d.active + d.recovery);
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
// Kombo-System (alle Waffen)
// Eingaben: L = Angriff, R = Spezial, B = beide (eine Taste drücken, während die andere gehalten wird).
// Jede Waffe hat moves: { schlüssel: { name, def, next: { L, R, B }, on(p) } } und start: { L, R, B }.
// Ein Ziel ist ein Schlüssel aus moves oder eine Funktion(p) (mit .label für die Anzeige).
// p.move = zuletzt ausgeführter Zug; er bleibt kurz nach dem Angriff gültig, damit Kombos nachsichtig sind.
// Ist die Waffenleiste voll, löst B immer den großen Angriff aus (weapon.burst).
// =====================================================================
const GAUGE_MAX = 100;
const GAUGE_GAIN = 0.5;          // Tempo, mit dem Nahkampftreffer die Leiste füllen (× gain)
const MODE_TIME = 12;            // Dauer des Dämonenmodus (Doppelklingen)
const MODE_DANCE_COST = 3;       // so viele Sekunden davon kostet ein Klingentanz
const BOTH_WINDOW = 0.13;        // zweite Taste so kurz nach der ersten zählt noch als "beide"

// Schärfestufen von scharf nach stumpf: ab min gilt dmg; Trefferzonen unter bounce lassen die Waffe abprallen
const SHARP_LEVELS = [
  { min: 70, name: 'Scharf', color: '#6ab8ff', dmg: 1.08, bounce: 0 },
  { min: 40, name: 'Gut', color: '#7ed05a', dmg: 1, bounce: 0.65 },
  { min: 15, name: 'Stumpf', color: '#f0c83c', dmg: 0.85, bounce: 0.82 },
  { min: -1, name: 'Sehr stumpf', color: '#e8503a', dmg: 0.68, bounce: 0.95 },
];
const sharpLevel = (v) => SHARP_LEVELS.find((s) => v >= s.min);

const BOUNCE = atkDef({ windup: 0, active: 0.02, recovery: 0.5, noHit: true, kind: 'shot', lunge: -160, dodgeCancel: 0.6 });

function comboToken(p) {
  const c = p.ctrl;
  const l = c.wasPressed('attack');
  const r = c.wasPressed('special');
  if ((l && (r || c.isDown('special'))) || (r && c.isDown('attack'))) return 'B';
  return l ? 'L' : r ? 'R' : null;
}

function startMove(p, key, from = null) {
  const mv = p.weapon.moves[key];
  const cost = mv.def.cost * (p.mode > 0 ? 0.5 : 1);
  if (cost && !p.spendStamina(cost)) return false;
  p.move = key;
  p.moveFrom = from;
  p.moveCost = cost;
  p.queued = null;
  p.startAttack(mv.def);
  if (mv.on) mv.on(p);
  return true;
}

const burstReady = (p) => p.gauge >= GAUGE_MAX || p.mode > 0;

function tryBurst(p) {
  const w = p.weapon;
  if (p.mode > 0) {
    if (!startMove(p, w.modeMove)) return false;
    p.mode = Math.max(0.01, p.mode - MODE_DANCE_COST);
    return true;
  }
  if (p.gauge < GAUGE_MAX || !startMove(p, w.burst)) return false;
  p.gauge = 0;
  if (w.modeMove) p.mode = MODE_TIME;
  FX.number(p.x, p.y - 46, w.moves[w.burst].name + '!', w.color, 24);
  FX.ring(p.x, p.y, 44, w.color, 28);
  Sound.play('burst');
  return true;
}

// Führt die Folge für eine Eingabe aus: erst der Zweig des letzten Zugs, außerhalb von Angriffen sonst der Anfang
function followUp(p, tok) {
  if (tok === 'B' && burstReady(p) && tryBurst(p)) return true;
  const w = p.weapon;
  const table = (p.move && w.moves[p.move].next) || {};
  let from = table;
  let to = table[tok];
  if (!to && p.state !== 'attack') { from = w.start; to = from[tok]; }
  if (!to) return false;
  if (typeof to === 'function') { p.queued = null; to(p); return true; }
  return startMove(p, to, from);
}

// Beide Tasten treffen selten im selben Bild ein: Hat die erste gerade erst einen Zug begonnen, wird er ersetzt
function convertToBoth(p) {
  const a = p.atk;
  if (!a || !p.moveFrom || a.phase !== 'windup' || a.t > BOTH_WINDOW) return false;
  const to = p.moveFrom.B;
  if (!to && !burstReady(p)) return false;
  p.st = Math.min(p.maxSt, p.st + p.moveCost);
  if (burstReady(p) && tryBurst(p)) return true;
  if (!to) return false;
  if (typeof to === 'function') { to(p); return true; }
  return startMove(p, to, null);
}

function comboHandle(p) {
  const tok = comboToken(p);
  if (p.state === 'move') {
    if (tok) followUp(p, tok);
  } else if (p.state === 'attack') {
    if (tok) {
      if (tok === 'B' && convertToBoth(p)) return;
      p.queued = tok;
    }
    if (p.queued && p.canChain()) {
      const q = p.queued;
      p.queued = null;
      followUp(p, q);
    }
  }
}

// Mögliche nächste Züge fürs HUD: [[Eingabe, Name], …]
function comboOptions(p) {
  const w = p.weapon;
  const cur = p.move && w.moves[p.move];
  let table;
  if (p.state === 'charge' || p.state === 'block') table = w.hold || {};
  else if (cur && cur.next) table = p.state === 'attack' ? cur.next : Object.assign({}, w.start, cur.next);
  else if (p.state === 'attack') table = {};
  else table = w.start;
  const out = [];
  for (const tok of ['L', 'R', 'B']) {
    let to = table[tok];
    if (tok === 'B' && burstReady(p)) to = p.mode > 0 ? w.modeMove : w.burst;
    if (!to) continue;
    out.push([tok, typeof to === 'function' ? to.label : w.moves[to] ? w.moves[to].name : to]);
  }
  return out;
}


// =====================================================================
// Großschwert
// =====================================================================
const GS_LEVEL_TIME = 0.45;
const GS_LEVEL_COLORS = ['#ffffff', '#ffeaa8', '#ffc24a', '#ff8a2a'];
// Ladestärke in der Kombo: jeder weitere Ladehieb der Kette ist stärker und lädt schneller
const GS_TIERS = [
  { name: 'Ladehieb', dmg: 1, speed: 1 },
  { name: 'Starker Ladehieb', dmg: 1.2, speed: 1.2 },
  { name: 'Meister-Ladehieb', dmg: 1.45, speed: 1.4 },
];
const GS_SWINGS = [0, 1, 2, 3].map((l) => atkDef({
  windup: 0.14, active: 0.13,
  recovery: [0.4, 0.46, 0.54, 0.65][l],
  damage: [18, 42, 65, 96][l],
  range: 100 + l * 6,
  arc: 150 * DEG,
  lunge: [60, 80, 110, 150][l],
  hitstop: [0.06, 0.09, 0.13, 0.19][l],
  shake: [0.25, 0.35, 0.5, 0.75][l],
  sweep: 1, rollAt: 0.4, chainAt: l ? 0.25 : 0.7,
  color: GS_LEVEL_COLORS[l], big: l >= 2, gain: [6, 12, 20, 30][l], wear: 1.6,
}));
// Wirbelhieb: der Schwung trägt in eine volle Drehung
const GS_WHIRL = atkDef({
  windup: 0.1, active: 0.3, recovery: 0.5, damage: 34, range: 112, arc: TAU, lunge: 70,
  hitstop: 0.12, shake: 0.45, kind: 'spin', rollAt: 0.4, chainAt: 0.4, color: '#ffc24a', big: true, gain: 10, wear: 1.6,
});
// Schulterstoß: rempelt durch Angriffe hindurch (weniger Schaden, kein Zurückzucken)
const GS_TACKLE = atkDef({
  windup: 0.12, active: 0.14, recovery: 0.32, damage: 18, range: 66, arc: 90 * DEG, lunge: 280,
  hitstop: 0.09, shake: 0.35, staggerMult: 1.6, kind: 'smash', rollAt: 0.5, chainAt: 0.15,
  color: '#dfe6ee', blunt: 26, gain: 10, wear: 0, armor: true, noBounce: true,
});
const GS_TRUE = atkDef({
  windup: 0.6, active: 0.14, recovery: 0.8, damage: 175, range: 132, arc: 110 * DEG, lunge: 130,
  hitstop: 0.28, shake: 1, rollAt: 0.6, color: '#ff8a2a', big: true, gain: 0, wear: 3, armor: true, noBounce: true,
});

function gsStartCharge(p) {
  const rammed = p.move === 'tackle' || p.move === 'roll';
  p.combo = p.move ? (p.combo + 1) % GS_TIERS.length : 0;   // nach dem Meister-Ladehieb beginnt die Kette neu
  p.atk = null;
  p.queued = null;
  p.setState('charge');
  p.charge = rammed ? GS_LEVEL_TIME : 0;   // nach dem Rempler direkt Stufe 1
  p.chargeLevel = 0;
}
gsStartCharge.label = 'Aufladen (halten)';
function gsBlock(p) { p.setState('block'); p.blockT = 1; }   // Klingenblock (kein Konter)
gsBlock.label = 'Klingenblock (halten)';

const GS_NEXT = { L: gsStartCharge, R: 'tackle', B: 'whirl' };
const GS_MOVES = {
  s0: { name: 'Ladehieb', def: GS_SWINGS[0], next: GS_NEXT },
  s1: { name: 'Ladehieb', def: GS_SWINGS[1], next: GS_NEXT },
  s2: { name: 'Ladehieb', def: GS_SWINGS[2], next: GS_NEXT },
  s3: { name: 'Ladehieb', def: GS_SWINGS[3], next: GS_NEXT },
  tackle: { name: 'Schulterstoß', def: GS_TACKLE, next: { L: gsStartCharge, B: 'whirl' } },
  roll: { name: 'Schulterstoß', def: GS_TACKLE, next: { L: gsStartCharge, B: 'whirl' } },
  whirl: { name: 'Wirbelhieb', def: GS_WHIRL, next: { L: gsStartCharge, R: 'tackle' } },
  burst: { name: 'Wahrer Ladehieb', def: GS_TRUE },
};

function gsHandle(p, dt) {
  const c = p.ctrl;
  if (p.state === 'attack') { comboHandle(p); return; }
  const tok = comboToken(p);
  if (p.state === 'move') {
    if (tok === 'L' || tok === 'B') { if (tok === 'L' || !tryBurst(p)) gsStartCharge(p); }
    else if (tok === 'R' && p.move && GS_MOVES[p.move].next) followUp(p, 'R');
    else if (c.isDown('special')) gsBlock(p);
  } else if (p.state === 'block') {
    if (tok === 'B') { if (!tryBurst(p)) gsStartCharge(p); }                // aus der Deckung aufladen
    else if (!c.isDown('special')) p.setState('move');
  } else if (p.state === 'charge') {
    if (tok === 'B') {                                                      // beim Laden R: durchrempeln
      p.charge = 0;
      if (!tryBurst(p)) startMove(p, 'tackle');
      return;
    }
    const tier = GS_TIERS[p.combo];
    p.charge += dt * tier.speed;
    const lvl = Math.min(3, Math.floor(p.charge / GS_LEVEL_TIME));
    if (lvl > p.chargeLevel) {
      p.chargeLevel = lvl;
      levelUpFx(p, GS_LEVEL_COLORS[lvl], lvl);
      if (lvl === 3) FX.number(p.x, p.y - 40, 'MAX!', '#ff8a2a', 18);
    }
    if (!c.isDown('attack')) {
      startMove(p, 's' + p.chargeLevel);
      const strong = p.combo > 0 && p.chargeLevel > 0;   // nur wer wirklich auflädt, bekommt den Bonus
      if (strong) p.atk.mult = tier.dmg;
      if (strong) FX.number(p.x, p.y - 40, tier.name, '#ffd27a', 16);
      p.charge = 0;
    }
  }
}

function gsDraw(ctx, p) {
  let ang = 2.5;                        // Ruheposition: über der Schulter nach hinten
  let color = '#dfe6ee';
  if (p.state === 'block') {
    // Klinge quer vor dem Körper
    ctx.save();
    ctx.translate(p.r + 6, 0);
    ctx.rotate(Math.PI / 2);
    drawBlade(ctx, -40, 62, 14, p.blockFlash > 0 ? '#ffffff' : '#dfe6ee');
    ctx.restore();
    return;
  }
  if (p.state === 'charge') {
    ang = -2.2 + Math.sin(p.t * 40) * 0.04 * p.chargeLevel;
    if (p.chargeLevel > 0) color = GS_LEVEL_COLORS[p.chargeLevel];
  } else if (p.atk && p.atk.def.kind === 'swing') {
    ang = swingAngle(p.atk);
  } else if (p.atk && p.atk.def.kind === 'spin') {
    ang = p.atk.angle - p.facing + p.atk.t * 22;
    color = '#ffd27a';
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
  atkDef({ windup: 0.05, active: 0.08, recovery: 0.18, damage: 9, range: 74, arc: 130 * DEG, lunge: 140,
    hitstop: 0.035, shake: 0.12, sweep: 1, cost: 4, dodgeCancel: 0, color: '#bff3ff', gain: 4.5, wear: 0.4 }),
  atkDef({ windup: 0.05, active: 0.08, recovery: 0.18, damage: 9, range: 74, arc: 130 * DEG, lunge: 140,
    hitstop: 0.035, shake: 0.12, sweep: -1, cost: 4, dodgeCancel: 0, color: '#bff3ff', gain: 4.5, wear: 0.4 }),
  atkDef({ windup: 0.06, active: 0.18, recovery: 0.24, damage: 8, tick: 0.09, range: 82, arc: 160 * DEG, lunge: 180,
    hitstop: 0.045, shake: 0.18, cost: 5, dodgeCancel: 0, kind: 'double', color: '#8fe8ff', gain: 4.5, wear: 0.4 }),
  atkDef({ windup: 0.08, active: 0.36, recovery: 0.36, damage: 9, tick: 0.09, range: 84, arc: 150 * DEG, lunge: 90,
    hitstop: 0.045, shake: 0.2, cost: 7, rollAt: 0, kind: 'double', color: '#ffffff', gain: 4.5, wear: 0.4 }),
];
const DUAL_DASH = atkDef({
  windup: 0.06, active: 0.21, recovery: 0.22, damage: 7, tick: 0.07, range: 78, arc: 140 * DEG, lunge: 440,
  hitstop: 0.03, shake: 0.12, kind: 'double', cost: 9, dodgeCancel: 0, color: '#8fe8ff', gain: 4.5, wear: 0.4,
});
const DUAL_SPIN = atkDef({
  windup: 0.08, active: 0.6, recovery: 0.24, damage: 6, tick: 0.1, range: 88, arc: TAU, lunge: 150,
  hitstop: 0.03, shake: 0.12, kind: 'spin', cost: 18, dodgeCancel: 0, color: '#8fe8ff', gain: 4, wear: 0.35,
});
// Kreuzschnitt: zwei schwere Schnitte über Kreuz
const DUAL_CROSS = atkDef({
  windup: 0.12, active: 0.1, recovery: 0.32, damage: 14, tick: 0.05, range: 86, arc: 100 * DEG, lunge: 140,
  hitstop: 0.07, shake: 0.3, kind: 'double', cost: 10, dodgeCancel: 0, color: '#ffffff', big: true, gain: 4, wear: 0.5,
});
const DUAL_DEMON = atkDef({
  windup: 0.12, active: 0.12, recovery: 0.2, damage: 20, range: 100, arc: TAU, hitstop: 0.08, shake: 0.4,
  kind: 'spin', dodgeCancel: 0.5, color: '#ff6a8a', big: true, gain: 0, wear: 0, armor: true, noBounce: true,
});
// Klingentanz: nur im Dämonenmodus
const DUAL_DANCE = atkDef({
  windup: 0.12, active: 0.98, recovery: 0.4, damage: 8, tick: 0.07, range: 86, arc: 160 * DEG, lunge: 60,
  hitstop: 0.025, shake: 0.14, kind: 'double', cost: 24, rollAt: 0.2, color: '#ff6a8a', gain: 0, wear: 0.3, noBounce: true,
});
const DUAL_ROLL = atkDef({
  windup: 0.03, active: 0.2, recovery: 0.22, damage: 9, tick: 0.1, range: 80, arc: 170 * DEG, lunge: 240,
  hitstop: 0.03, shake: 0.12, kind: 'double', cost: 6, dodgeCancel: 0.3, color: '#8fe8ff', gain: 4.5, wear: 0.4,
});

const DUAL_MOVES = {
  l1: { name: 'Schnitt', def: DUAL_COMBO[0], next: { L: 'l2', R: 'dash', B: 'cross' } },
  l2: { name: 'Rückschnitt', def: DUAL_COMBO[1], next: { L: 'l3', R: 'dash', B: 'cross' } },
  l3: { name: 'Doppelschnitt', def: DUAL_COMBO[2], next: { L: 'l4', R: 'spin', B: 'cross' } },
  l4: { name: 'Klingenhagel', def: DUAL_COMBO[3], next: { R: 'spin', B: 'cross' } },
  dash: { name: 'Vorstoß', def: DUAL_DASH, next: { L: 'l3', R: 'spin', B: 'cross' } },
  spin: { name: 'Klingenwirbel', def: DUAL_SPIN, next: { L: 'cross', B: 'cross' } },
  cross: { name: 'Kreuzschnitt', def: DUAL_CROSS, next: { L: 'l1', R: 'dash' } },
  roll: { name: 'Rollschnitt', def: DUAL_ROLL, next: { L: 'l3', R: 'spin', B: 'cross' } },
  burst: { name: 'Dämonenmodus', def: DUAL_DEMON, next: { L: 'l1', R: 'dash' } },
  dance: { name: 'Klingentanz', def: DUAL_DANCE, next: { R: 'dash' } },
};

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
  atkDef({ windup: 0.12, active: 0.1, recovery: 0.26, damage: 12, range: 122, arc: 36 * DEG, lunge: 60,
    hitstop: 0.05, shake: 0.15, kind: 'thrust', rollAt: 0.1, chainAt: 0.4, color: '#e6f0ff', gain: 3, wear: 0.7 }),
  atkDef({ windup: 0.12, active: 0.1, recovery: 0.26, damage: 12, range: 122, arc: 36 * DEG, lunge: 60,
    hitstop: 0.05, shake: 0.15, kind: 'thrust', rollAt: 0.1, chainAt: 0.4, color: '#e6f0ff', gain: 3, wear: 0.7 }),
  atkDef({ windup: 0.16, active: 0.12, recovery: 0.38, damage: 20, range: 132, arc: 40 * DEG, lunge: 150,
    hitstop: 0.08, shake: 0.3, kind: 'thrust', rollAt: 0.25, chainAt: 0.4, color: '#ffffff', gain: 5, wear: 0.8 }),
];
const LANCE_COUNTER = atkDef({
  windup: 0.02, active: 0.14, recovery: 0.25, damage: 0, noHit: true, range: 140, arc: 40 * DEG,
  lunge: 120, kind: 'thrust', color: '#ffd84a', dodgeCancel: 0,
});
// Sturmangriff: mit vorgehaltenem Speer nach vorn stürmen
const LANCE_RUSH = atkDef({
  windup: 0.18, active: 0.5, recovery: 0.38, damage: 9, tick: 0.14, range: 96, arc: 60 * DEG, lunge: 400,
  hitstop: 0.05, shake: 0.2, staggerMult: 1.4, kind: 'thrust', cost: 22, rollAt: 0.3, color: '#ffffff', gain: 3, wear: 0.6,
});
const LANCE_SWEEP = atkDef({
  windup: 0.18, active: 0.14, recovery: 0.36, damage: 24, range: 122, arc: 170 * DEG, lunge: 50,
  hitstop: 0.08, shake: 0.3, rollAt: 0.25, chainAt: 0.35, color: '#dbe9ff', gain: 5, wear: 0.9,
});
const LANCE_BASH = atkDef({
  windup: 0.07, active: 0.1, recovery: 0.28, damage: 13, range: 72, arc: 90 * DEG, lunge: 200,
  hitstop: 0.08, shake: 0.3, staggerMult: 1.6, kind: 'smash', rollAt: 0.1, chainAt: 0.2, color: '#dbe9ff',
  blunt: 24, gain: 5, wear: 0, noBounce: true,
});
const LANCE_BURST = atkDef({
  windup: 0.35, active: 0.55, recovery: 0.6, damage: 27, tick: 0.11, range: 145, arc: 50 * DEG, lunge: 160,
  hitstop: 0.07, shake: 0.45, kind: 'thrust', rollAt: 0.5, color: '#ffd84a', big: true, gain: 0, wear: 0.5, armor: true, noBounce: true,
});

function lanceBlock(p) {
  p.atk = null;
  p.queued = null;
  p.comboTimer = 0.6;          // die Kombo geht aus der Deckung heraus weiter
  p.setState('block');
  p.blockT = 0;
}
lanceBlock.label = 'Blocken (halten)';

const LANCE_MOVES = {
  l1: { name: 'Stoß', def: LANCE_THRUSTS[0], next: { L: 'l2', R: lanceBlock, B: 'sweep' } },
  l2: { name: 'Zweiter Stoß', def: LANCE_THRUSTS[1], next: { L: 'l3', R: lanceBlock, B: 'sweep' } },
  l3: { name: 'Schwerer Stoß', def: LANCE_THRUSTS[2], next: { L: 'rush', R: lanceBlock, B: 'sweep' } },
  rush: { name: 'Sturmangriff', def: LANCE_RUSH, on: () => Sound.play('dash'), next: { R: lanceBlock, B: 'sweep' } },
  sweep: { name: 'Speerfeger', def: LANCE_SWEEP, next: { L: 'l3', R: lanceBlock, B: 'bash' } },
  bash: { name: 'Schildstoß', def: LANCE_BASH, next: { L: 'l3', R: lanceBlock, B: 'sweep' } },
  roll: { name: 'Schildstoß', def: LANCE_BASH, next: { L: 'l2', R: lanceBlock, B: 'sweep' } },
  counter: { name: 'Konter', def: LANCE_COUNTER, next: { L: 'l3', R: lanceBlock, B: 'sweep' } },
  burst: { name: 'Vergeltung', def: LANCE_BURST },
};

function lanceHandle(p, dt) {
  const c = p.ctrl;
  if (p.state === 'attack') {
    // Blocken bricht alles außer dem Trefferzeitpunkt ab (nicht die Vergeltung)
    if (c.wasPressed('special') && p.move !== 'burst') {
      if (comboToken(p) === 'B' && convertToBoth(p)) return;
      if (p.atk.phase !== 'active') { lanceBlock(p); return; }
    }
    comboHandle(p);
    return;
  }
  const tok = comboToken(p);
  if (p.state === 'move') {
    if (tok === 'B' || tok === 'L') followUp(p, tok);
    else if (tok === 'R') lanceBlock(p);
    else if (c.isDown('special')) { lanceBlock(p); p.blockT = 1; }          // gehalten: kein Konterfenster
  } else if (p.state === 'block') {
    p.blockT += dt;
    if (tok === 'B') followUp(p, 'B');
    else if (!c.isDown('special')) p.setState('move');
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
  const y = a && a.def.kind === 'swing' ? 0 : p.r * 0.7;
  ctx.save();
  if (a && a.def.kind === 'swing') { ctx.rotate(swingAngle(a)); ext = 36; }
  ctx.fillStyle = '#7a5a36';
  ctx.fillRect(-18 + ext, y - 2.5, 72, 5);
  ctx.fillStyle = a && a.def === LANCE_COUNTER ? '#ffd84a' : '#d8e2ec';
  ctx.beginPath();
  ctx.moveTo(54 + ext, y - 6);
  ctx.lineTo(74 + ext, y);
  ctx.lineTo(54 + ext, y + 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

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
    hitstop: 0.08, shake: 0.3, staggerMult: 1.4, sweep: 1, chainAt: 0.35, rollAt: 0.15, color: '#ffe0a0', blunt: 16, gain: 5 }),
  atkDef({ windup: 0.2, active: 0.1, recovery: 0.32, damage: 16, range: 88, arc: 110 * DEG, lunge: 90,
    hitstop: 0.08, shake: 0.3, staggerMult: 1.4, sweep: -1, chainAt: 0.35, rollAt: 0.15, color: '#ffe0a0', blunt: 16, gain: 5 }),
  atkDef({ windup: 0.26, active: 0.1, recovery: 0.45, damage: 25, range: 92, arc: 60 * DEG, lunge: 130,
    hitstop: 0.13, shake: 0.5, staggerMult: 1.5, kind: 'smash', chainAt: 0.3, rollAt: 0.35, color: '#ffc870', big: true, blunt: 28, gain: 8 }),
];
// Golfschwung: Abschluss der Kombo, größte Betäubungswirkung
const HAMMER_GOLF = atkDef({
  windup: 0.34, active: 0.12, recovery: 0.62, damage: 46, range: 98, arc: 120 * DEG, lunge: 120,
  hitstop: 0.18, shake: 0.7, staggerMult: 1.5, rollAt: 0.45, color: '#ff9a4a', big: true, blunt: 50, gain: 12, wear: 1.4,
});
const HAMMER_SIDE = atkDef({
  windup: 0.06, active: 0.08, recovery: 0.24, damage: 9, range: 76, arc: 70 * DEG, lunge: 120,
  hitstop: 0.05, shake: 0.2, kind: 'smash', rollAt: 0, chainAt: 0.2, color: '#ffe0a0', blunt: 10, gain: 3, wear: 0.5,
});
const HAMMER_POUND = atkDef({
  windup: 0.08, active: 0.12, recovery: 0.42, damage: 30, range: 100, arc: TAU,
  hitstop: 0.12, shake: 0.55, staggerMult: 1.6, kind: 'pound', chainAt: 0.3, rollAt: 0.3, color: '#ffd27a', big: true, blunt: 26, gain: 8,
});
const HAMMER_SPIN = atkDef({
  windup: 0.06, active: 0.72, recovery: 0.42, damage: 19, tick: 0.24, range: 98, arc: TAU, lunge: 210,
  hitstop: 0.09, shake: 0.35, staggerMult: 1.4, kind: 'spin', chainAt: 0.1, rollAt: 0.4, color: '#ffd27a', big: true, blunt: 14, gain: 5,
});
// Sprungschlag: Satz nach vorn, Stärke je nach Ladestufe
const HAMMER_LEAP = [0, 1, 2].map((l) => atkDef({
  windup: 0.22, active: 0.1, recovery: 0.48, damage: [20, 30, 44][l], range: 96, arc: 120 * DEG,
  lunge: [300, 340, 380][l], hitstop: [0.09, 0.12, 0.15][l], shake: [0.35, 0.45, 0.6][l],
  staggerMult: 1.6, kind: 'smash', chainAt: 0.4, rollAt: 0.4, color: HAMMER_COLORS[l], big: l >= 1, blunt: [20, 30, 42][l], gain: 6 + l * 3,
}));
const HAMMER_UPPER = atkDef({
  windup: 0.08, active: 0.12, recovery: 0.4, damage: 26, range: 92, arc: 80 * DEG, lunge: 160,
  hitstop: 0.12, shake: 0.5, staggerMult: 1.6, kind: 'smash', chainAt: 0.4, rollAt: 0.35, color: '#ffc870', big: true, blunt: 30, gain: 7,
});
const HAMMER_BURST = atkDef({
  windup: 0.55, active: 0.14, recovery: 0.75, damage: 150, range: 125, arc: TAU, lunge: 160,
  hitstop: 0.28, shake: 1, staggerMult: 1.2, kind: 'pound', rollAt: 0.6, color: '#ff9a4a', big: true,
  blunt: 130, gain: 0, wear: 2, armor: true, noBounce: true,
});

function hammerCharge(p) {
  p.atk = null;
  p.queued = null;
  p.setState('charge');
  p.charge = 0;
  p.chargeLevel = 0;
}
hammerCharge.label = 'Aufladen (halten)';

const HAMMER_LEAP_NEXT = { L: 'l3', R: hammerCharge };
const HAMMER_MOVES = {
  l1: { name: 'Hammerhieb', def: HAMMER_COMBO[0], next: { L: 'l2', R: hammerCharge, B: 'leap1' } },
  l2: { name: 'Rückhieb', def: HAMMER_COMBO[1], next: { L: 'l3', R: hammerCharge, B: 'leap1' } },
  l3: { name: 'Überkopfschlag', def: HAMMER_COMBO[2], next: { L: 'golf', R: hammerCharge, B: 'leap1' } },
  golf: { name: 'Golfschwung', def: HAMMER_GOLF },
  side: { name: 'Schaftstoß', def: HAMMER_SIDE, next: { L: 'l2', R: hammerCharge, B: 'leap0' } },
  pound: { name: 'Stampfer', def: HAMMER_POUND, next: { L: 'l3', R: hammerCharge, B: 'leap1' } },
  spin: { name: 'Hammerwirbel', def: HAMMER_SPIN, next: { L: 'golf' } },
  leap0: { name: 'Sprungschlag', def: HAMMER_LEAP[0], next: HAMMER_LEAP_NEXT },
  leap1: { name: 'Sprungschlag', def: HAMMER_LEAP[1], next: HAMMER_LEAP_NEXT },
  leap2: { name: 'Sprungschlag', def: HAMMER_LEAP[2], next: { L: 'golf', R: hammerCharge } },
  roll: { name: 'Aufwärtshieb', def: HAMMER_UPPER, next: { L: 'l3', R: hammerCharge, B: 'leap1' } },
  burst: { name: 'Bergbrecher', def: HAMMER_BURST },
};

function hammerHandle(p, dt) {
  const c = p.ctrl;
  if (p.state !== 'charge') { comboHandle(p); return; }
  p.charge += dt;
  const lvl = Math.min(2, Math.floor(p.charge / HAMMER_LEVEL_TIME));
  if (lvl > p.chargeLevel) {
    p.chargeLevel = lvl;
    levelUpFx(p, HAMMER_COLORS[lvl], lvl);
  }
  p.st = Math.max(0, p.st - 10 * dt);
  p.stDelay = 0.5;
  if (c.wasPressed('attack')) {
    p.charge = 0;
    if (tryBurst(p)) return;
    startMove(p, 'leap' + p.chargeLevel);
    Sound.play('dash');
  } else if (!c.isDown('special') || p.st <= 0) {
    p.charge = 0;
    startMove(p, ['side', 'pound', 'spin'][p.chargeLevel]);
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
const BOW_RELEASE = atkDef({ windup: 0, active: 0.05, recovery: 0.3, noHit: true, kind: 'shot', dodgeCancel: 0, chainAt: 0.35 });
const BOW_POWER = atkDef({ windup: 0, active: 0.05, recovery: 0.46, noHit: true, kind: 'shot', rollAt: 0.3, chainAt: 0.5, cost: 24 });
const BOW_BACKSTEP = atkDef({ windup: 0, active: 0.18, recovery: 0.15, noHit: true, kind: 'shot', lunge: -430, dodgeCancel: 0.5, cost: 20 });
const BOW_STEP = atkDef({ windup: 0, active: 0.16, recovery: 0.04, noHit: true, kind: 'shot', lunge: 520, dodgeCancel: 0.8, cost: 16 });
const BOW_ROLL = atkDef({ windup: 0, active: 0.05, recovery: 0.3, noHit: true, kind: 'shot', dodgeCancel: 0, chainAt: 0.35, cost: 12 });
const BOW_BURST = atkDef({ windup: 0, active: 0.1, recovery: 0.8, noHit: true, kind: 'shot', lunge: -220, rollAt: 0.5 });
const BOW_HEADSTART = 0.6;        // Folgeschuss: Anteil der ersten Spannstufe, der schon geschafft ist
const DRAGON = { speed: 780, dmg: 25, tick: 0.03, r: 16 };

// Pfeilhagel: bei voller Spannung Spezial → Salve in den Himmel, die kurz darauf auf das Zielgebiet regnet
const BOW_RAIN = { cost: 28, delay: 0.7, arrows: 10, every: 0.07, r: 72, dmg: 7 };

function bowRain(p) {
  const m = Game.monster;
  const d = m && m.alive ? clamp(dist(p.x, p.y, m.x, m.y), 140, 460) : 320;
  const x = clamp(p.x + Math.cos(p.facing) * d, ARENA.wall + 20, ARENA.w - ARENA.wall - 20);
  const y = clamp(p.y + Math.sin(p.facing) * d, ARENA.wall + 20, ARENA.h - ARENA.wall - 20);
  p.projectiles.push({ kind: 'rain', ground: true, x, y, t: 0, n: 0, hits: [] });
  for (let i = 0; i < 5; i++) FX.burst(p.x, p.y - 10, '#ffe9a8', 2, 200, 2, 0.3);
  Sound.play('shoot', 3);
}

// Einzelner Pfeil, off = Abweichung von der Zielrichtung
function bowArrow(p, angle, off, dmg, speed, lvl) {
  p.projectiles.push({
    x: p.x + Math.cos(angle) * 22, y: p.y + Math.sin(angle) * 22,
    vx: Math.cos(angle + off) * speed, vy: Math.sin(angle + off) * speed,
    dmg, lvl, traveled: 0,
  });
}

function bowFire(p, lvl, angle) {
  const s = BOW_SHOTS[lvl];
  for (let i = 0; i < s.n; i++) {
    bowArrow(p, angle, s.n > 1 ? (i - (s.n - 1) / 2) * s.spread : 0, s.dmg, s.speed, lvl);
  }
  Sound.play('shoot', lvl);
}

function bowCharge(p) {
  const step = p.move === 'step';
  p.atk = null;
  p.queued = null;
  p.setState('charge');
  // nach einem Schuss schneller wieder gespannt; der Seitschritt behält die Spannung
  p.charge = step ? p.combo : p.move ? BOW_LEVEL_TIME * BOW_HEADSTART : 0;
  p.chargeLevel = 1;
}
bowCharge.label = 'Spannen (halten)';

const BOW_NEXT = { L: bowCharge, R: 'power' };
const BOW_MOVES = {
  shot: { name: 'Schuss', def: BOW_RELEASE, next: BOW_NEXT },
  power: { name: 'Kraftsalve', def: BOW_POWER, next: { L: bowCharge, R: 'back' },
    on(p) {
      for (let i = -2; i <= 2; i++) bowArrow(p, p.facing, i * 5 * DEG, 8, 1050, 2);
      Sound.play('shoot', 3);
    } },
  back: { name: 'Rücksprung-Schuss', def: BOW_BACKSTEP, next: { L: bowCharge, R: 'power' }, on: (p) => bowFire(p, 1, p.facing) },
  step: { name: 'Seitschritt', def: BOW_STEP, next: {},
    on(p) {
      p.combo = p.charge + 0.2;
      p.charge = 0;
      if (p.inX || p.inY) p.atk.angle = Math.atan2(p.inY, p.inX);
      else p.atk.angle = p.facing + Math.PI / 2;
      p.invuln = Math.max(p.invuln, 0.2);
      Sound.play('dodge');
    } },
  rain: { name: 'Pfeilhagel', def: BOW_RELEASE, next: BOW_NEXT },
  roll: { name: 'Rollschuss', def: BOW_ROLL, next: BOW_NEXT, on: (p) => bowFire(p, 2, p.facing) },
  // Drachenpfeil: durchbohrt das ganze Monster
  burst: { name: 'Drachenpfeil', def: BOW_BURST, on(p) {
    p.projectiles.push({ kind: 'dragon', x: p.x + Math.cos(p.facing) * 26, y: p.y + Math.sin(p.facing) * 26,
      vx: Math.cos(p.facing) * DRAGON.speed, vy: Math.sin(p.facing) * DRAGON.speed, tick: 0 });
    personalFX(p, 'shake', 0.6);
    Sound.play('shoot', 3);
    Sound.play('zap');
  } },
};

function bowHandle(p, dt) {
  const c = p.ctrl;
  if (p.state !== 'charge') {
    if (p.state === 'move' && p.move === 'step' && c.isDown('attack')) { bowCharge(p); return; }
    comboHandle(p);
    return;
  }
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
  if (c.wasPressed('special')) {
    if (tryBurst(p)) { p.charge = 0; return; }
    if (p.chargeLevel < 3) { startMove(p, 'step'); return; }
    if (p.spendStamina(BOW_RAIN.cost)) {
      bowRain(p);
      startMove(p, 'rain');
      p.charge = 0;
      return;
    }
  }
  if (release) {
    const ang = p.facing;
    const l = p.chargeLevel;
    startMove(p, 'shot');
    bowFire(p, l, ang);
    p.charge = 0;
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
// Runenstab – Fernkampf mit Magie. Antippen: Funke. Halten: Strahl (zehrt Ausdauer).
// Spezial: Rune vor sich auf den Boden setzen – explodiert, wenn das Monster darauf tritt
// oder ein eigener Funke sie trifft (dann stärker).
// =====================================================================
const STAFF_COLOR = '#b58cff';
const STAFF_BOLT = { dmg: 6, speed: 980, range: 540 };
const STAFF_HOLD = 0.22;          // länger gehalten = Strahl statt Funke
const STAFF_BEAM_LEN = 390;
const STAFF_BEAM_TICK = 0.12;
const STAFF_BEAM_DMG = 4;
const STAFF_BEAM_COST = 26;       // Ausdauer pro Sekunde
const RUNE = { max: 3, arm: 0.8, life: 30, r: 95, dmg: 28, cost: 22, trigger: 30, ignite: 1.35 };
const STAFF_CAST = atkDef({ windup: 0, active: 0.04, recovery: 0.26, noHit: true, kind: 'shot', dodgeCancel: 0, chainAt: 0.4 });
const STAFF_TRIPLE = atkDef({ windup: 0, active: 0.04, recovery: 0.42, noHit: true, kind: 'shot', dodgeCancel: 0, chainAt: 0.5 });
const STAFF_BEAM_END = atkDef({ windup: 0, active: 0.05, recovery: 0.25, noHit: true, kind: 'shot', dodgeCancel: 0 });
const STAFF_RUNE = atkDef({ windup: 0.14, active: 0.05, recovery: 0.2, noHit: true, kind: 'shot', dodgeCancel: 0, cost: RUNE.cost });
const STAFF_IGNITE = atkDef({ windup: 0.1, active: 0.05, recovery: 0.35, noHit: true, kind: 'shot', dodgeCancel: 0.5, chainAt: 0.3 });
const STAFF_FAN = atkDef({ windup: 0, active: 0.04, recovery: 0.26, noHit: true, kind: 'shot', dodgeCancel: 0, chainAt: 0.4, cost: 12 });
const STAFF_BURST = atkDef({ windup: 0.3, active: 0.1, recovery: 0.5, noHit: true, kind: 'shot', dodgeCancel: 0.7 });
// Runensturm (volle Leiste): Einschläge rund ums Monster
const STORM = { delay: 0.4, n: 7, every: 0.16, r: 70, dmg: 19 };

function staffTip(p) {
  return { x: p.x + Math.cos(p.facing) * (p.r + 22), y: p.y + Math.sin(p.facing) * (p.r + 22) };
}

function staffBolt(p, ang, dmg = STAFF_BOLT.dmg) {
  p.projectiles.push({
    kind: 'bolt', x: p.x + Math.cos(ang) * 26, y: p.y + Math.sin(ang) * 26,
    vx: Math.cos(ang) * STAFF_BOLT.speed, vy: Math.sin(ang) * STAFF_BOLT.speed, dmg, traveled: 0,
  });
}

function staffPlaceRune(p, d) {
  const runes = p.projectiles.filter((a) => a.kind === 'rune' && !a.dead);
  if (runes.length >= RUNE.max) runes[0].dead = true;          // älteste Rune verpufft
  const x = clamp(p.x + Math.cos(p.facing) * d, ARENA.wall + 20, ARENA.w - ARENA.wall - 20);
  const y = clamp(p.y + Math.sin(p.facing) * d, ARENA.wall + 20, ARENA.h - ARENA.wall - 20);
  p.projectiles.push({ kind: 'rune', ground: true, x, y, t: 0 });
  FX.ring(x, y, 34, STAFF_COLOR, 14);
  Sound.play('rune');
}

// Rune explodiert: Schaden und Taumeln im Umkreis
function runeBoom(p, rune, mult) {
  if (rune.dead) return;
  rune.dead = true;
  FX.ring(rune.x, rune.y, RUNE.r, '#d9c2ff', 26);
  FX.burst(rune.x, rune.y, STAFF_COLOR, 22, 320, 4, 0.5);
  FX.burst(rune.x, rune.y, '#ffffff', 8, 200, 3, 0.3);
  Sound.play('runeBoom');
  Arena.hitProps(rune.x, rune.y, RUNE.r * 0.5, p);
  const res = blastHit(p, rune.x, rune.y, RUNE.r, RUNE.dmg * mult * p.useEmpower(), 70 * mult);
  if (!res) return;
  p.addGauge(8);
  hitStopOn(0.08, p, Game.monster);
  personalFX(p, 'shake', 0.35);
  if (mult > 1) FX.number(rune.x, rune.y - 30, 'Zündung!', '#e2d0ff', 18);
  if (res.weak) Sound.play('crit');
}

// Explosion im Umkreis: trifft die nächstgelegene Trefferzone des Monsters
function blastHit(p, x, y, r, dmg, stagger) {
  const m = Game.monster;
  if (!m || !m.alive) return null;
  let best = null;
  for (const tg of m.hitTargets()) {
    const d = dist(tg.x, tg.y, x, y) - tg.r;
    if (d <= r && (!best || d < best.d)) best = { tg, d };
  }
  if (!best) return null;
  const tg = best.tg;
  const dd = Math.max(1, dist(tg.x, tg.y, x, y));
  return m.takeDamage(dmg * rand(0.95, 1.05), {
    x: tg.x + ((x - tg.x) / dd) * tg.r * 0.8, y: tg.y + ((y - tg.y) / dd) * tg.r * 0.8,
    part: tg.part, stagger, big: true, by: p,
  });
}

// Strahl: trifft den ersten Monsterkreis auf der Linie (und zündet Runen darauf)
function staffBeamTick(p, m) {
  const tip = staffTip(p);
  const ex = tip.x + Math.cos(p.facing) * STAFF_BEAM_LEN;
  const ey = tip.y + Math.sin(p.facing) * STAFF_BEAM_LEN;
  let best = null;
  if (m && m.alive) {
    for (const tg of m.hitTargets()) {
      const c = closestOnSegment(tg.x, tg.y, tip.x, tip.y, ex, ey);
      if (dist(c.x, c.y, tg.x, tg.y) > tg.r + 6) continue;
      const along = dist(tip.x, tip.y, c.x, c.y);
      if (!best || along < best.along) best = { tg, along };
    }
  }
  p.beamLen = best ? Math.max(10, best.along - best.tg.r * 0.4) : STAFF_BEAM_LEN;
  const bx = tip.x + Math.cos(p.facing) * p.beamLen;
  const by = tip.y + Math.sin(p.facing) * p.beamLen;
  for (const a of p.projectiles) {
    if (a.kind !== 'rune' || a.dead) continue;
    const c = closestOnSegment(a.x, a.y, tip.x, tip.y, bx, by);
    if (dist(c.x, c.y, a.x, a.y) < 22) runeBoom(p, a, RUNE.ignite);
  }
  if (Arena.hitProps(bx, by, 6, p)) FX.burst(bx, by, '#e8f8ff', 6, 120, 2, 0.3);
  if (!best) return;
  const res = m.takeDamage(STAFF_BEAM_DMG * rand(0.9, 1.1), { x: bx, y: by, part: best.tg.part, by: p });
  p.addGauge(1.2);
  FX.burst(bx, by, '#e2d0ff', 4, 160, 2.5, 0.25);
  Sound.play('beam');
  if (res && res.weak && Math.random() < 0.3) Sound.play('crit');
}

function staffSpark(p) {
  const third = p.combo % 3 === 2;
  if (startMove(p, third ? 'triple' : 'spark')) p.combo++;
}
staffSpark.label = 'Funke';

const STAFF_NEXT = { L: staffSpark, R: 'toss', B: 'ignite' };
const STAFF_MOVES = {
  spark: { name: 'Funke', def: STAFF_CAST, next: STAFF_NEXT,
    on(p) { staffBolt(p, p.facing); Sound.play('spark'); } },
  triple: { name: 'Dreifachfunke', def: STAFF_TRIPLE, next: STAFF_NEXT,
    on(p) { for (let i = -1; i <= 1; i++) staffBolt(p, p.facing + i * 5 * DEG, 4.5); Sound.play('spark', 1); } },
  rune: { name: 'Rune setzen', def: STAFF_RUNE, next: STAFF_NEXT, on: (p) => staffPlaceRune(p, 46) },
  // nach einem Funken: Rune fliegt bis vor das Monster
  toss: { name: 'Runenwurf', def: STAFF_RUNE, next: STAFF_NEXT, on(p) {
    const m = Game.monster;
    staffPlaceRune(p, m && m.alive ? clamp(dist(p.x, p.y, m.x, m.y) - m.r, 46, 260) : 160);
  } },
  ignite: { name: 'Runenzündung', def: STAFF_IGNITE, next: { L: staffSpark, R: 'rune' }, on(p) {
    const runes = p.projectiles.filter((a) => a.kind === 'rune' && !a.dead);
    if (!runes.length) FX.number(p.x, p.y - 36, 'Keine Runen gelegt', '#d9c2ff', 15);
    for (const r of runes) runeBoom(p, r, RUNE.ignite);
  } },
  roll: { name: 'Funkenfächer', def: STAFF_FAN, next: STAFF_NEXT, on(p) {
    for (let i = -2; i <= 2; i++) staffBolt(p, p.facing + i * 9 * DEG, 5);
    Sound.play('spark', 1);
  } },
  burst: { name: 'Runensturm', def: STAFF_BURST, on(p) {
    p.projectiles.push({ kind: 'storm', x: p.x, y: p.y, t: 0, n: 0 });
  } },
};

function staffHandle(p, dt) {
  const c = p.ctrl;
  const m = Game.monster;
  if (p.state === 'attack') { comboHandle(p); return; }
  const tok = comboToken(p);
  if (p.state === 'move') {
    if (tok === 'L') {
      p.setState('charge');
      p.charge = 0;
      p.chargeLevel = 0;
      p.beamT = 0;
      p.beamLen = STAFF_BEAM_LEN;
    } else if (tok) followUp(p, tok);
  } else if (p.state === 'charge') {
    if (tok === 'B') {
      p.charge = 0;
      p.chargeLevel = 0;
      if (!tryBurst(p)) startMove(p, 'ignite');
      return;
    }
    p.charge += dt;
    if (p.chargeLevel === 0 && p.charge >= STAFF_HOLD) {
      p.chargeLevel = 1;                                   // Strahl beginnt
      Sound.play('zap');
    }
    if (p.chargeLevel >= 1) {
      p.st = Math.max(0, p.st - STAFF_BEAM_COST * dt);
      p.stDelay = 0.6;
      p.beamT -= dt;
      if (p.beamT <= 0) {
        p.beamT += STAFF_BEAM_TICK;
        staffBeamTick(p, m);
      }
    }
    if (!c.isDown('attack') || (p.chargeLevel >= 1 && p.st <= 0)) {
      if (p.chargeLevel === 0) staffSpark(p);
      else { p.move = null; p.startAttack(STAFF_BEAM_END); }
      p.charge = 0;
      p.chargeLevel = 0;
    }
  }
}

function staffDraw(ctx, p) {
  const a = p.atk;
  let push = 0;
  if (a && (a.def === STAFF_CAST || a.def === STAFF_RUNE)) push = 6 * (1 - clamp(a.t / 0.2, 0, 1));
  const beam = p.state === 'charge' && p.chargeLevel >= 1;
  const y = p.r * 0.55;
  ctx.save();
  ctx.translate(push, 0);
  // Schaft
  ctx.strokeStyle = '#4a3324';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-10, y);
  ctx.lineTo(p.r + 14, y - 2);
  ctx.stroke();
  ctx.strokeStyle = '#c9a25a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(p.r + 6, y - 4);
  ctx.lineTo(p.r + 6, y + 3);
  ctx.stroke();
  ctx.lineCap = 'butt';
  // Kristall
  const glow = beam ? 1 : p.state === 'charge' ? 0.7 : 0.35 + 0.15 * Math.sin(p.anim * 4);
  ctx.fillStyle = `rgba(181,140,255,${0.25 * glow})`;
  fillCircle(ctx, p.r + 20, y - 2, 12);
  ctx.fillStyle = beam ? '#f2eaff' : '#c9a8ff';
  ctx.beginPath();
  ctx.moveTo(p.r + 12, y - 2);
  ctx.lineTo(p.r + 20, y - 9);
  ctx.lineTo(p.r + 29, y - 2);
  ctx.lineTo(p.r + 20, y + 5);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#6d4fb0';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

// Strahl bzw. aufglimmender Funke an der Stabspitze (Weltkoordinaten)
function staffDrawCharge(ctx, p) {
  const tip = staffTip(p);
  if (p.chargeLevel < 1) {
    ctx.fillStyle = 'rgba(226,208,255,0.8)';
    fillCircle(ctx, tip.x, tip.y, 3 + 5 * Math.min(1, p.charge / STAFF_HOLD));
    return;
  }
  const len = p.beamLen || STAFF_BEAM_LEN;
  const ex = tip.x + Math.cos(p.facing) * len;
  const ey = tip.y + Math.sin(p.facing) * len;
  const flick = 0.8 + 0.2 * Math.sin(p.anim * 60);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'lighter';
  for (const [w, col] of [[18 * flick, 'rgba(140,90,255,0.25)'], [9 * flick, 'rgba(190,150,255,0.55)'], [3, 'rgba(255,255,255,0.95)']]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(220,200,255,0.6)';
  fillCircle(ctx, ex, ey, 10 * flick);
  ctx.restore();
}

// =====================================================================
// Kettenklinge – eine Sichelklinge an einer langen Kette. Mittlere Distanz:
// Treffer mit der Spitze (äußerer Bereich) richten mehr Schaden an, ganz nah weniger.
// Spezial: Kettenhaken – trifft er, zieht man sich mit einem Sprunghieb heran.
// =====================================================================
const CHAIN_COLOR = '#e08a5a';
const CHAIN_COMBO = [
  atkDef({ windup: 0.14, active: 0.12, recovery: 0.26, damage: 12, range: 150, arc: 110 * DEG, lunge: 30,
    hitstop: 0.05, shake: 0.15, sweep: 1, chainAt: 0.35, rollAt: 0.1, tip: true, color: '#ffd2b0', gain: 4, wear: 0.8 }),
  atkDef({ windup: 0.14, active: 0.12, recovery: 0.26, damage: 12, range: 150, arc: 110 * DEG, lunge: 30,
    hitstop: 0.05, shake: 0.15, sweep: -1, chainAt: 0.35, rollAt: 0.1, tip: true, color: '#ffd2b0', gain: 4, wear: 0.8 }),
  atkDef({ windup: 0.18, active: 0.1, recovery: 0.36, damage: 21, range: 192, arc: 26 * DEG, lunge: 40,
    hitstop: 0.08, shake: 0.28, staggerMult: 1.2, kind: 'thrust', chainAt: 0.35, rollAt: 0.2, tip: true, color: '#ffffff', gain: 6, wear: 0.9 }),
];
const CHAIN_WHIRL = atkDef({
  windup: 0.08, active: 0.45, recovery: 0.36, damage: 10, tick: 0.15, range: 150, arc: TAU, lunge: 80,
  hitstop: 0.04, shake: 0.15, kind: 'spin', cost: 10, chainAt: 0.3, rollAt: 0.2, tip: true, color: '#ffd2b0', gain: 4, wear: 0.6,
});
// Kettenschlag: Klinge senkrecht von oben auf den Boden
const CHAIN_SLAM = atkDef({
  windup: 0.26, active: 0.1, recovery: 0.42, damage: 28, range: 168, arc: 36 * DEG, lunge: 30,
  hitstop: 0.12, shake: 0.45, staggerMult: 1.4, kind: 'smash', chainAt: 0.4, rollAt: 0.35, color: '#ffc9a0', big: true, gain: 8, wear: 1.2,
});
// Rückzugsschnitt: Hieb im Zurückspringen – bringt dich wieder auf Spitzenabstand
const CHAIN_BACK = atkDef({
  windup: 0.08, active: 0.16, recovery: 0.2, damage: 13, range: 155, arc: 120 * DEG, lunge: -430,
  hitstop: 0.05, shake: 0.18, sweep: -1, cost: 14, chainAt: 0.1, rollAt: 0, color: '#ffd2b0', gain: 4, wear: 0.8,
});
const CHAIN_HOOK = { speed: 1250, range: 440, cost: 18 };
const CHAIN_THROW = atkDef({ windup: 0.06, active: 0.4, recovery: 0.22, noHit: true, kind: 'shot', dodgeCancel: 0, cost: CHAIN_HOOK.cost });
const CHAIN_YANK = atkDef({
  windup: 0.22, active: 0.1, recovery: 0.32, damage: 24, range: 84, arc: 130 * DEG,
  hitstop: 0.11, shake: 0.45, staggerMult: 1.6, kind: 'smash', chainAt: 0.2, rollAt: 0.2, color: '#ffc9a0', big: true, gain: 8,
});
const CHAIN_YANK_TIME = CHAIN_YANK.windup + CHAIN_YANK.active;
const CHAIN_BURST = atkDef({
  windup: 0.3, active: 0.96, recovery: 0.6, damage: 17, tick: 0.12, range: 175, arc: TAU, lunge: 90,
  hitstop: 0.05, shake: 0.35, kind: 'spin', rollAt: 0.5, color: '#ff9a5a', big: true, gain: 0, wear: 0.4, armor: true, noBounce: true,
});

const CHAIN_MOVES = {
  l1: { name: 'Peitschenhieb', def: CHAIN_COMBO[0], next: { L: 'l2', R: 'slam', B: 'back' } },
  l2: { name: 'Rückhieb', def: CHAIN_COMBO[1], next: { L: 'l3', R: 'slam', B: 'back' } },
  l3: { name: 'Kettenstich', def: CHAIN_COMBO[2], next: { L: 'whirl', R: 'hook', B: 'back' } },
  whirl: { name: 'Kettenwirbel', def: CHAIN_WHIRL, next: { R: 'slam', B: 'back' } },
  slam: { name: 'Kettenschlag', def: CHAIN_SLAM, next: { L: 'l2', R: 'hook', B: 'back' } },
  back: { name: 'Rückzugsschnitt', def: CHAIN_BACK, next: { L: 'l3', R: 'hook' } },
  hook: { name: 'Kettenhaken', def: CHAIN_THROW, on(p) {
    const ang = p.atk.angle;
    p.projectiles.push({
      kind: 'hook', x: p.x + Math.cos(ang) * 20, y: p.y + Math.sin(ang) * 20,
      vx: Math.cos(ang) * CHAIN_HOOK.speed, vy: Math.sin(ang) * CHAIN_HOOK.speed, traveled: 0,
    });
    Sound.play('chain');
  } },
  yank: { name: 'Sprunghieb', def: CHAIN_YANK, next: { L: 'l2', R: 'slam', B: 'back' } },
  roll: { name: 'Kettenwirbel', def: CHAIN_WHIRL, next: { L: 'l3', R: 'slam', B: 'back' } },
  burst: { name: 'Sichelsturm', def: CHAIN_BURST },
};

// Haken sitzt: Sprung zum Monster, am Ende ein schwerer Hieb
function chainYank(p, tg) {
  if (!p.atk || p.atk.def !== CHAIN_THROW) return;
  const ang = Math.atan2(tg.y - p.y, tg.x - p.x);
  const d = Math.max(0, dist(p.x, p.y, tg.x, tg.y) - tg.r - 26);
  p.setState('attack');
  p.facing = ang;
  p.move = 'yank';
  p.moveFrom = null;
  p.atk = { def: CHAIN_YANK, t: 0, phase: 'windup', hit: false, tick: 0, angle: ang, lunge: d / CHAIN_YANK_TIME };
  Sound.play('dash');
}

function chainHandle(p) {
  if (p.state === 'attack' && p.atk.def === CHAIN_THROW) return;
  comboHandle(p);
}

function chainBladeShape(ctx, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-6, -4);
  ctx.quadraticCurveTo(8, -14, 18, -4);
  ctx.quadraticCurveTo(8, -6, 2, 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.fillStyle = '#5a3d22';
  ctx.fillRect(-10, -2, 8, 4);
}

function drawChainLine(ctx, x0, y0, x1, y1, sag) {
  const mx = (x0 + x1) / 2 - (y1 - y0) * sag;
  const my = (y0 + y1) / 2 + (x1 - x0) * sag;
  ctx.strokeStyle = '#3d3a36';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(mx, my, x1, y1);
  ctx.stroke();
  ctx.strokeStyle = '#a7a29a';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
}

function chainDraw(ctx, p) {
  const a = p.atk;
  const hx = p.r * 0.5;
  const hy = p.r * 0.6;
  let bx, by, rot;
  if (a && a.def.kind === 'swing') {
    const ang = swingAngle(a);
    const reach = a.phase === 'windup' ? 40 : a.def.range - 16;
    bx = Math.cos(ang) * reach;
    by = Math.sin(ang) * reach;
    rot = ang + Math.PI / 2 * a.def.sweep;
  } else if (a && (a.def.kind === 'thrust' || a.def === CHAIN_SLAM)) {
    const d = a.def;
    let ext;
    if (a.phase === 'windup') ext = 20;
    else if (a.phase === 'active') ext = 20 + (d.range - 36) * ((a.t - d.windup) / d.active);
    else ext = (d.range - 16) * (1 - (a.t - d.windup - d.active) / d.recovery) + 30;
    bx = ext; by = hy * 0.3; rot = 0;
  } else if (a && a.def.kind === 'spin') {
    const ang = a.t * 24;
    bx = Math.cos(ang) * (a.def.range - 16);
    by = Math.sin(ang) * (a.def.range - 16);
    rot = ang + Math.PI / 2;
  } else if (a && (a.def === CHAIN_THROW || a.def === CHAIN_YANK)) {
    bx = p.r + 10; by = 0; rot = 0;
    if (a.def === CHAIN_THROW && p.projectiles.some((q) => q.kind === 'hook')) bx = null;
  } else {
    // Ruhe: Klinge baumelt an kurzer Kette neben dem Körper
    bx = hx + 10 + Math.sin(p.anim * 3) * 3;
    by = hy + 14;
    rot = 1.2 + Math.sin(p.anim * 3) * 0.2;
  }
  if (bx == null) return;
  drawChainLine(ctx, hx, hy, bx, by, Math.hypot(bx - hx, by - hy) > 60 ? 0.08 : 0.25);
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(rot);
  chainBladeShape(ctx, '#dfe6ee');
  ctx.restore();
}

// =====================================================================
// Geschosse der neuen Waffen (Pfeile ohne kind laufen über den alten Weg)
// update(p, a, dt, m) → true = entfernen;  draw(ctx, p, a)
// =====================================================================
function projWallOrRock(p, a) {
  if (a.x < ARENA.wall || a.x > ARENA.w - ARENA.wall || a.y < ARENA.wall || a.y > ARENA.h - ARENA.wall) return true;
  if (Arena.hitProps(a.x, a.y, 4, p)) { FX.burst(a.x, a.y, '#e8f8ff', 6, 120, 2, 0.3); return true; }
  const rock = Arena.blockProjectile(a.x, a.y, 3);
  if (rock) { Arena.damageRock(rock, 0.2); return true; }
  return false;
}

function projHitTarget(m, a, pad) {
  if (!m || !m.alive) return null;
  for (const tg of m.hitTargets()) if (dist(a.x, a.y, tg.x, tg.y) <= tg.r + pad) return tg;
  return null;
}

const PROJ_KINDS = {
  bolt: {
    update(p, a, dt, m) {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.traveled += STAFF_BOLT.speed * dt;
      if (a.traveled > STAFF_BOLT.range) { FX.burst(a.x, a.y, STAFF_COLOR, 4, 80, 2, 0.25); return true; }
      if (projWallOrRock(p, a)) { FX.burst(a.x, a.y, STAFF_COLOR, 5, 100, 2, 0.25); return true; }
      for (const r of p.projectiles) {
        if (r.kind === 'rune' && !r.dead && dist(a.x, a.y, r.x, r.y) < 24) { runeBoom(p, r, RUNE.ignite); return true; }
      }
      const tg = projHitTarget(m, a, 3);
      if (!tg) return false;
      const res = m.takeDamage(a.dmg * rand(0.95, 1.05) * p.useEmpower(), { x: a.x, y: a.y, part: tg.part, by: p });
      p.addGauge(1.4);
      hitStopOn(0.02, m);
      personalFX(p, 'shake', 0.05);
      FX.burst(a.x, a.y, '#e2d0ff', 7, 200, 2.5, 0.3);
      Sound.play('arrowHit');
      if (res && res.weak) Sound.play('crit');
      return true;
    },
    draw(ctx, p, a) {
      const ang = Math.atan2(a.vy, a.vx);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(a.x - Math.cos(ang) * 30, a.y - Math.sin(ang) * 30, a.x, a.y);
      g.addColorStop(0, 'rgba(140,90,255,0)');
      g.addColorStop(1, 'rgba(200,170,255,0.8)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x - Math.cos(ang) * 30, a.y - Math.sin(ang) * 30);
      ctx.lineTo(a.x, a.y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(181,140,255,0.45)';
      fillCircle(ctx, a.x, a.y, 8);
      ctx.fillStyle = '#ffffff';
      fillCircle(ctx, a.x, a.y, 3.2);
      ctx.restore();
    },
  },

  rune: {
    update(p, a, dt, m) {
      if (a.dead) return true;
      a.t += dt;
      if (a.t > RUNE.life) { FX.burst(a.x, a.y, STAFF_COLOR, 6, 60, 2, 0.4); return true; }
      if (a.t >= RUNE.arm && projHitTarget(m, a, RUNE.trigger)) runeBoom(p, a, 1);
      return a.dead;
    },
    draw(ctx, p, a) {
      const armed = a.t >= RUNE.arm;
      const fade = a.t > RUNE.life - 3 ? (Math.floor(a.t * 8) % 2 ? 0.4 : 1) : 1;
      const grow = Math.min(1, a.t / 0.25);
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.globalAlpha = fade;
      ctx.scale(grow, grow * 0.62);
      ctx.fillStyle = armed ? 'rgba(160,110,255,0.22)' : 'rgba(160,110,255,0.1)';
      fillCircle(ctx, 0, 0, 30);
      ctx.strokeStyle = armed ? '#c9a8ff' : 'rgba(201,168,255,0.5)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, TAU);
      ctx.stroke();
      ctx.rotate(a.t * 0.8);
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const t0 = (i / 3) * TAU;
        const t1 = t0 + TAU / 3;
        ctx.moveTo(Math.cos(t0) * 18, Math.sin(t0) * 18);
        ctx.lineTo(Math.cos(t1) * 18, Math.sin(t1) * 18);
      }
      ctx.stroke();
      if (armed) {
        ctx.fillStyle = `rgba(240,225,255,${0.6 + 0.4 * Math.sin(a.t * 6)})`;
        fillCircle(ctx, 0, 0, 4);
      }
      ctx.restore();
    },
  },

  // Drachenpfeil: fliegt durch das Monster hindurch und trifft dabei mehrfach
  dragon: {
    update(p, a, dt, m) {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.tick -= dt;
      if (a.x < 0 || a.x > ARENA.w || a.y < 0 || a.y > ARENA.h) return true;
      FX.burst(a.x, a.y, '#ff8a3a', 1, 60, 3, 0.35);
      const tg = a.tick <= 0 ? projHitTarget(m, a, DRAGON.r) : null;
      if (tg) {
        a.tick = DRAGON.tick;
        const res = m.takeDamage(DRAGON.dmg * rand(0.95, 1.05), { x: a.x, y: a.y, part: tg.part, big: true, by: p });
        hitStopOn(0.02, m);
        personalFX(p, 'shake', 0.12);
        FX.spark(a.x, a.y, '#ffb070', 24);
        Sound.play('arrowHit');
        if (res && res.weak) Sound.play('crit');
      }
      return false;
    },
    draw(ctx, p, a) {
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(Math.atan2(a.vy, a.vx));
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createLinearGradient(-110, 0, 20, 0);
      g.addColorStop(0, 'rgba(255,90,30,0)');
      g.addColorStop(1, 'rgba(255,190,90,0.9)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-110, 0);
      ctx.lineTo(4, -13);
      ctx.lineTo(26, 0);
      ctx.lineTo(4, 13);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-30, -2, 46, 4);
      ctx.restore();
    },
  },

  // Runensturm: Einschläge folgen dem Monster
  storm: {
    update(p, a, dt, m) {
      a.t += dt;
      while (a.n < STORM.n && a.t >= STORM.delay + a.n * STORM.every) {
        a.n++;
        if (!m || !m.alive) return true;
        const ang = rand(0, TAU);
        const x = m.x + Math.cos(ang) * m.r * 0.8;
        const y = m.y + Math.sin(ang) * m.r * 0.8;
        FX.ring(x, y, STORM.r * 0.7, '#d9c2ff', 16);
        FX.burst(x, y, STAFF_COLOR, 14, 300, 4, 0.45);
        FX.spark(x, y, '#d9c2ff', 40);
        Sound.play('runeBoom');
        personalFX(p, 'shake', 0.2);
        blastHit(p, x, y, STORM.r, STORM.dmg, 25);
      }
      return a.n >= STORM.n;
    },
    draw() {},
  },

  hook: {
    update(p, a, dt, m) {
      const throwing = p.atk && p.atk.def === CHAIN_THROW;
      const done = () => {
        if (throwing) p.atk.t = Math.max(p.atk.t, CHAIN_THROW.windup + CHAIN_THROW.active);  // ins Zurückziehen
        return true;
      };
      if (!throwing) return true;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.traveled += CHAIN_HOOK.speed * dt;
      if (a.traveled > CHAIN_HOOK.range || projWallOrRock(p, a)) return done();
      const tg = projHitTarget(m, a, 4);
      if (!tg) return false;
      FX.burst(a.x, a.y, '#ffd2b0', 8, 180, 2.5, 0.3);
      Sound.play('arrowHit');
      chainYank(p, tg);
      return true;
    },
    draw(ctx, p, a) {
      const ang = Math.atan2(a.vy, a.vx);
      drawChainLine(ctx, p.x, p.y, a.x, a.y, 0.03);
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(ang);
      chainBladeShape(ctx, '#ffe0c8');
      ctx.restore();
    },
  },

  rain: {
    update(p, a, dt, m) {
      a.t += dt;
      for (const h of a.hits) h[2] += dt;
      while (a.t >= BOW_RAIN.delay + a.n * BOW_RAIN.every && a.n < BOW_RAIN.arrows) {
        a.n++;
        const ang = rand(0, TAU);
        const rr = Math.sqrt(Math.random()) * BOW_RAIN.r;
        const pt = { x: a.x + Math.cos(ang) * rr, y: a.y + Math.sin(ang) * rr };
        a.hits.push([Math.round(pt.x), Math.round(pt.y), 0]);
        const tg = projHitTarget(m, pt, 6);
        if (tg) {
          const res = m.takeDamage(BOW_RAIN.dmg * rand(0.9, 1.1), { x: pt.x, y: pt.y, part: tg.part, by: p });
          FX.burst(pt.x, pt.y, '#ffe9b0', 5, 160, 2, 0.25);
          if (res && res.weak && Math.random() < 0.4) Sound.play('crit');
          Sound.play('arrowHit');
        } else FX.burst(pt.x, pt.y, '#b8a27a', 3, 80, 2, 0.25);
      }
      return a.t > BOW_RAIN.delay + BOW_RAIN.arrows * BOW_RAIN.every + 0.6;
    },
    draw(ctx, p, a) {
      const k = clamp(a.t / BOW_RAIN.delay, 0, 1);
      const end = BOW_RAIN.delay + BOW_RAIN.arrows * BOW_RAIN.every;
      const fade = a.t > end ? Math.max(0, 1 - (a.t - end) / 0.6) : 1;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.strokeStyle = `rgba(255,214,120,${0.35 + 0.35 * k})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.ellipse(a.x, a.y, BOW_RAIN.r, BOW_RAIN.r * 0.75, 0, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(255,214,120,${0.08 + 0.1 * k})`;
      ctx.beginPath();
      ctx.ellipse(a.x, a.y, BOW_RAIN.r * k, BOW_RAIN.r * 0.75 * k, 0, 0, TAU);
      ctx.fill();
      // eingeschlagene Pfeile: kurz von oben herabfallend, dann steckend
      for (const [x, y, age] of a.hits) {
        const fall = Math.max(0, 1 - age / 0.08);
        ctx.strokeStyle = '#d8c9a8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - 3, y - 14 - fall * 60);
        ctx.lineTo(x, y - fall * 60);
        ctx.stroke();
        ctx.fillStyle = p.colors.crest;
        ctx.fillRect(x - 5, y - 17 - fall * 60, 4, 4);
      }
      ctx.restore();
    },
  },
};

// =====================================================================
// Übersicht: Werte, Kombolisten (Anzeige in Waffenwahl und Pause) und Zugbäume
// combos: [Eingabefolge, Name] – h vor der Taste = halten, B = beide Tasten
// Angriff während der Ausweichrolle startet den Zug "roll" und führt in die Kombo hinein.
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
    gauge: { name: 'Wucht', how: 'Füllt sich durch geladene Hiebe' },
    combos: [['hL', 'Ladehieb (3 Stufen)'], ['hL hL hL', 'Ladehiebe werden immer stärker'], ['hL R hL', 'Schulterstoß, dann schnell weiterladen'],
      ['hL B', 'Wirbelhieb'], ['hR', 'Klingenblock (ohne Konter)']],
    hint: ['Beim Laden R: Schulterstoß durch Angriffe hindurch'],
    start: { L: gsStartCharge, R: gsBlock },
    hold: { L: 'Loslassen: Hieb', B: 'tackle' },
    moves: GS_MOVES, burst: 'burst',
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
    stats: { Tempo: 3, Schaden: 2, Schutz: 1, Reichweite: 1 },
    gauge: { name: 'Dämon', how: 'Füllt sich durch Treffer' },
    combos: [['L L L L', 'Klingenhagel'], ['R R L', 'Vorstoß, Wirbel, Kreuzschnitt'], ['L L R', 'Vorstoß aus der Kombo'],
      ['L L L R L', 'Hagel in Wirbel in Kreuzschnitt'], ['L B', 'Kreuzschnitt']],
    hint: ['Dämonenmodus: schneller, stärker, halbe Ausdauer · L+R: Klingentanz'],
    start: { L: 'l1', R: 'dash', B: 'cross' },
    moves: DUAL_MOVES, burst: 'burst', modeMove: 'dance',
    handle: comboHandle,
    draw: dualDraw,
  },
  lance: {
    key: 'lance',
    name: 'Schild & Speer',
    tagline: 'Eine Mauer, die zurückschlägt.',
    color: '#8fb3d9',
    dodgeCost: 22,
    stats: { Tempo: 2, Schaden: 2, Schutz: 3, Reichweite: 2 },
    gauge: { name: 'Zorn', how: 'Füllt sich durch Blocken, Konter und Treffer' },
    combos: [['L L L L', 'Stöße, dann Sturmangriff'], ['hR', 'Blocken – kurz vor dem Treffer: KONTER'], ['L L B', 'Speerfeger'],
      ['hR L', 'Schildstoß (betäubt am Kopf)'], ['hR L L', 'Schildstoß, dann schwerer Stoß']],
    hint: ['Block kurz vor dem Treffer = Konter', 'Lila Angriffe sind nicht blockbar'],
    start: { L: 'l1', R: lanceBlock, B: 'bash' },
    hold: { B: 'bash' },
    moves: LANCE_MOVES, burst: 'burst',
    handle: lanceHandle,
    draw: lanceDraw,
  },
  hammer: {
    key: 'hammer',
    name: 'Kampfhammer',
    tagline: 'Schlägt jedes Monster k. o.',
    color: '#d9b26a',
    dodgeCost: 24,
    chargeMove: 0.85,
    chargeTurn: 9,
    stats: { Tempo: 2, Schaden: 3, Schutz: 1, Reichweite: 1 },
    gauge: { name: 'Kraft', how: 'Füllt sich durch Treffer' },
    combos: [['L L L L', 'Golfschwung (starke Betäubung)'], ['hR', 'Stufe 1: Stampfer · Stufe 2: Wirbel'], ['hR L', 'Sprungschlag'],
      ['hR L L', 'Sprungschlag in Überkopfschlag'], ['R L L L', 'Schaftstoß, dann in die Kombo']],
    hint: ['Kopftreffer betäuben das Monster'],
    start: { L: 'l1', R: hammerCharge, B: 'leap0' },
    hold: { R: 'Loslassen: Schlag', B: 'leap0' },
    moves: HAMMER_MOVES, burst: 'burst',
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
    ranged: true,
    stats: { Tempo: 3, Schaden: 2, Schutz: 1, Reichweite: 3 },
    gauge: { name: 'Fokus', how: 'Füllt sich durch Treffer auf kritischer Distanz' },
    combos: [['hL hL hL', 'Folgeschüsse spannen schneller'], ['hL R', 'Schuss, dann Kraftsalve'], ['hL+R', 'Beim Spannen: Seitschritt, Spannung bleibt'],
      ['hL+R', 'Voll gespannt: Pfeilhagel'], ['R', 'Rücksprung-Schuss']],
    hint: ['Kritische Distanz: heller Abschnitt der Ziellinie'],
    start: { L: bowCharge, R: 'back' },
    hold: { L: 'Loslassen: Schuss', B: 'Seitschritt / Pfeilhagel' },
    moves: BOW_MOVES, burst: 'burst',
    handle: bowHandle,
    draw: bowDraw,
    drawCharge: bowDrawCharge,
  },
  staff: {
    key: 'staff',
    name: 'Runenstab',
    tagline: 'Fallen legen, Funken schleudern.',
    color: STAFF_COLOR,
    dodgeCost: 18,
    chargeMove: 0.35,
    chargeTurn: 4,
    ranged: true,
    stats: { Tempo: 2, Schaden: 2, Schutz: 1, Reichweite: 3 },
    gauge: { name: 'Arkana', how: 'Füllt sich durch Treffer' },
    combos: [['L L L', 'Jeder dritte Funke ist dreifach'], ['hL', 'Strahl (zehrt Ausdauer)'], ['R', 'Rune setzen (max. 3)'],
      ['L R', 'Runenwurf bis vor das Monster'], ['L R B', 'Alle Runen zünden']],
    hint: ['Ein Funke auf eine Rune zündet sie ebenfalls'],
    start: { L: staffSpark, R: 'rune', B: 'ignite' },
    hold: { B: 'ignite' },
    moves: STAFF_MOVES, burst: 'burst',
    handle: staffHandle,
    draw: staffDraw,
    drawCharge: staffDrawCharge,
  },
  chain: {
    key: 'chain',
    name: 'Kettenklinge',
    tagline: 'Trifft aus der mittleren Distanz.',
    color: CHAIN_COLOR,
    dodgeCost: 20,
    stats: { Tempo: 2, Schaden: 2, Schutz: 1, Reichweite: 2 },
    gauge: { name: 'Schwung', how: 'Füllt sich durch Treffer, mit der Spitze schneller' },
    combos: [['L L L L', 'Kettenwirbel'], ['L L R', 'Kettenschlag'], ['R', 'Kettenhaken zieht dich zum Monster'],
      ['R L L', 'Haken, dann in die Kombo'], ['L B', 'Rückzugsschnitt auf Spitzenabstand']],
    hint: ['Die Spitze trifft am stärksten, ganz nah am schwächsten'],
    start: { L: 'l1', R: 'hook', B: 'back' },
    moves: CHAIN_MOVES, burst: 'burst',
    handle: chainHandle,
    draw: chainDraw,
  },
};
const WEAPON_ORDER = ['greatsword', 'dual', 'lance', 'hammer', 'bow', 'staff', 'chain'];

// Block je Waffe: Großschwert blockt nur (kein Konter), teurer und mit mehr Chip-Schaden
const WEAPON_GUARD = { greatsword: { counter: false, cost: 1.35, chip: 2.2 } };
