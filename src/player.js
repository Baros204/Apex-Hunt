'use strict';
// Spielfigur: Bewegung, Ausweichrolle, Ausdauer, Angriffssystem, Pfeile, Treffer einstecken.
// Zustände: move | charge | block | attack | dodge | drink | whet | hitstun | dead
// Eingaben kommen ausschließlich über this.ctrl (siehe LocalControls in input.js).

const PLAYER_SPEED = 215;
const DODGE_DUR = 0.38;
const DODGE_IFRAMES = 0.27;   // Unverwundbarkeit ab Beginn der Rolle
const DODGE_SPEED = 560;
const STAMINA_REGEN = 32;
const PERFECT_WINDOW = 0.14;  // Treffer so kurz nach Rollenbeginn = perfektes Ausweichen
const EMPOWER_TIME = 3;       // so lange hält der Schadensbonus danach
const EMPOWER_MULT = 1.3;
const DOWN_TIME = 10;         // Mehrspieler: so lange liegt man am Boden und kann wiederbelebt werden
const REVIVE_TIME = 2;        // so lange muss ein Mitspieler E halten
const REVIVE_RANGE = 70;
const POISON_DPS = 5;         // Gift: Schaden pro Sekunde (bringt einen nie ganz zu Boden)
const POISON_MAX = 8;
const POTION_COUNT = 3;       // Heiltränke pro Kampf und Jäger (werden nicht aufgefüllt)
const POTION_HEAL = 50;       // Lebenspunkte je Trank
const POTION_TIME = 1.1;      // Trinkdauer – wer vorher getroffen wird oder rollt, behält den Trank

const WHET_STROKE = 0.55;      // Wetzen: Dauer eines Zugs über den Wetzstein
const WHET_STROKES = 3;       // … und Anzahl; jeder Zug zählt sofort, auch wenn man danach abbricht
const WHET_GAIN = 36;
const ARMOR_DAMAGE = 0.7;     // Schadensanteil bei Angriffen mit Superpanzerung

// Fläschchen, Mitte bei (x, y); auch fürs HUD
function drawPotion(ctx, x, y, s, full) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = full ? '#e0453a' : 'rgba(255,255,255,0.08)';
  ctx.strokeStyle = full ? '#ffe0d0' : 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 3, 6.5, -1.1, Math.PI + 1.1);
  ctx.lineTo(-3, -7);
  ctx.lineTo(3, -7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (full) {
    ctx.fillStyle = '#b98a52';
    ctx.fillRect(-3, -10, 6, 3.5);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    fillCircle(ctx, -2.2, 1.5, 1.6);
  }
  ctx.restore();
}

// Farben je Spielerplatz (Umhang, Umhang-Rand, Helmbusch) – im Mehrspieler erkennbar
const PLAYER_COLORS = [
  { cape: '#9b2f2f', edge: '#5e1b1b', crest: '#c23b2b', ui: '#ff6a5a' },
  { cape: '#2f5f9b', edge: '#1b355e', crest: '#3b7fc2', ui: '#6aa8ff' },
  { cape: '#3f8a3a', edge: '#1f4a1c', crest: '#5cb34a', ui: '#7ee06a' },
  { cape: '#a8862a', edge: '#5e4a14', crest: '#e0b53a', ui: '#ffd84a' },
];

function newStats() {
  return { damage: 0, maxHit: 0, weakHits: 0, hitsTaken: 0, dodges: 0, counters: 0, faints: 0, breaks: 0, perfect: 0, revives: 0, resonance: 0 };
}

class Player {
  constructor(weaponKey, x, y, ctrl, id = 0, name = '') {
    this.weaponKey = weaponKey;
    this.weapon = WEAPONS[weaponKey];
    this.ctrl = ctrl;
    this.id = id;                  // Spielerplatz 0–3 (bestimmt auch die Farbe)
    this.name = name;
    this.stats = newStats();
    this.freeze = 0;               // Hitstop nur für diese Figur (Mehrspieler)
    this.respawnT = 0;
    this.downT = 0;                // Mehrspieler: am Boden, Mitspieler können helfen
    this.reviveT = 0;              // Fortschritt der Wiederbelebung (an der liegenden Figur)
    this.reviveLast = -1;
    this.reviving = false;         // hilft gerade jemandem auf
    this.x = x;
    this.y = y;
    this.r = 17;
    this.facing = -Math.PI / 2;
    this.moveAngle = this.facing;
    this.maxHp = 150;
    this.hp = this.maxHp;
    this.maxSt = 100;
    this.st = this.maxSt;
    this.stDelay = 0;

    this.state = 'move';
    this.t = 0;
    this.stunDur = 0;
    this.vx = 0; this.vy = 0;      // Laufgeschwindigkeit
    this.kbx = 0; this.kby = 0;    // Rückstoß
    this.inX = 0; this.inY = 0;    // aktuelle Richtungseingabe
    this.invuln = 0;               // Unverwundbarkeit nach einem Treffer
    this.dodgeBuf = 0;             // Eingabepuffer für Ausweichen
    this.dodgeDir = 0;
    this.rollAtk = false;          // Angriff während der Rolle gedrückt → Rollangriff
    this.perfectDone = false;
    this.empower = 0;              // Schadensbonus nach perfektem Ausweichen
    this.poison = 0;               // verbleibende Giftdauer in Sekunden
    this.poisonTick = 0;
    this.potions = POTION_COUNT;
    this.healBuf = 0;              // Eingabepuffer für den Heiltrank

    this.atk = null;
    this.combo = 0;
    this.comboTimer = 0;
    this.queued = null;            // vorgemerkte Eingabe: 'L' | 'R' | 'B'
    this.move = null;              // letzter Zug (Schlüssel aus weapon.moves), solange die Kombo weitergehen kann
    this.moveFrom = null;          // Verzweigung, aus der er kam
    this.moveCost = 0;
    this.gauge = 0;                // Waffenleiste 0–100
    this.mode = 0;                 // Restzeit des Dämonenmodus (Doppelklingen)
    this.sharp = 100;              // Schärfe 0–100 (nur Nahkampf)
    this.whetN = 0;                // Züge beim Wetzen
    this.whetBuf = 0;
    this.charge = 0;
    this.chargeLevel = 0;
    this.blockT = 0;
    this.projectiles = [];         // eigene Geschosse (Pfeile, Funken, Runen, Kettenhaken …)
    this.beamT = 0;                // Runenstab: Zeit bis zum nächsten Strahl-Treffer
    this.beamLen = 0;              // Runenstab: aktuelle Strahllänge (fürs Zeichnen)

    this.anim = 0;
    this.walk = 0;
    this.moveAmt = 0;
    this.msgCd = 0;
    this.hurtFlash = 0;
    this.blockFlash = 0;
  }

  get alive() { return this.state !== 'dead'; }
  get colors() { return PLAYER_COLORS[this.id % PLAYER_COLORS.length]; }

  setState(s) {
    this.state = s;
    this.t = 0;
  }

  aimAngle() {
    const m = Game.monster;
    const fallback = m && m.alive ? Math.atan2(m.y - this.y, m.x - this.x) : this.moveAngle;
    return this.ctrl.aim(this.x, this.y, fallback);
  }

  isIframe() { return this.state === 'dodge' && this.t <= DODGE_IFRAMES; }

  // Konterfenster nach Blockbeginn – bei schweren Monstern kürzer
  parryWindow() {
    const m = Game.monster;
    return m ? m.type.parry : LANCE_PERFECT;
  }

  spendStamina(n) {
    if (this.st < n) {
      this.noStamina();
      return false;
    }
    this.st -= n;
    this.stDelay = 0.75;
    return true;
  }

  noStamina() {
    if (this.msgCd <= 0) {
      FX.number(this.x, this.y - 36, 'Keine Ausdauer!', '#b8e07a', 16);
      this.msgCd = 0.7;
    }
  }

  // ---------------- Update ----------------
  update(dt, game) {
    const m = game.monster;
    if (this.freeze > 0) { this.freeze -= dt; return; }
    this.t += dt;
    this.anim += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.msgCd -= dt;
    this.hurtFlash -= dt;
    this.blockFlash -= dt;
    this.dodgeBuf -= dt;
    this.healBuf -= dt;
    this.whetBuf -= dt;
    this.empower = Math.max(0, this.empower - dt);
    if (this.mode > 0) this.mode = Math.max(0, this.mode - dt);

    this.updateProjectiles(dt, m);
    if (this.state === 'dead') this.poison = 0;
    else if (this.poison > 0) this.updatePoison(dt);

    if (this.state === 'dead') {
      this.applyKnockback(dt);
      if (this.downT > 0) {
        this.downT -= dt;
        if (Game.time - this.reviveLast > 0.15) this.reviveT = Math.max(0, this.reviveT - dt);
        if (this.downT <= 0) Game.onBleedOut(this);
      } else if (this.respawnT > 0) {
        this.respawnT -= dt;
        if (this.respawnT <= 0) this.respawn(game);
      }
      this.ctrl.endFrame();
      return;
    }

    // Richtungseingabe
    const c = this.ctrl;
    let mx = c.moveX();
    let my = c.moveY();
    if (mx || my) {
      const l = Math.hypot(mx, my);
      mx /= l;
      my /= l;
      this.moveAngle = Math.atan2(my, mx);
    }
    this.inX = mx;
    this.inY = my;
    if (c.wasPressed('dodge')) this.dodgeBuf = 0.25;
    if (c.wasPressed('heal')) this.healBuf = 0.3;
    if (c.wasPressed('whet')) this.whetBuf = 0.3;
    this.updateRevive(dt);
    // E an einem Arena-Objekt (Stützbalken, Ventil, Ranke …) – Aufhelfen geht vor
    if (c.wasPressed('interact') && this.state === 'move' && !this.findDowned()) Arena.tryInteract(this);

    // Ausdauer regeneriert nach kurzer Pause
    if (this.stDelay > 0) this.stDelay -= dt;
    else if (this.state !== 'dodge') {
      const k = this.state === 'block' ? 0.35 : 1;
      this.st = Math.min(this.maxSt, this.st + STAMINA_REGEN * k * dt);
    }

    if (this.state !== 'attack' && this.state !== 'charge') {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) { this.combo = 0; this.move = null; }
    }

    if (this.healBuf > 0 && this.dodgeBuf <= 0 && !this.reviving && (this.state === 'move' || this.state === 'block')) this.startDrink();
    if (this.whetBuf > 0 && this.dodgeBuf <= 0 && !this.reviving && (this.state === 'move' || this.state === 'block')) this.startWhet();

    switch (this.state) {
      case 'drink':
        this.facing = rotateTowards(this.facing, this.aimAngle(), 9 * dt);
        if (this.dodgeBuf > 0) { this.tryDodge(); break; }
        if (this.t >= POTION_TIME) this.finishDrink();
        break;
      case 'whet':
        if (this.dodgeBuf > 0) { this.tryDodge(); break; }
        this.updateWhet();
        break;
      case 'move':
        this.facing = rotateTowards(this.facing, this.aimAngle(), 18 * dt);
        if (this.dodgeBuf > 0) { this.tryDodge(); break; }
        this.weapon.handle(this, dt);
        break;
      case 'charge':
        this.facing = rotateTowards(this.facing, this.aimAngle(), (this.weapon.chargeTurn || 5) * dt);
        if (this.dodgeBuf > 0) { this.tryDodge(); break; }
        this.weapon.handle(this, dt);
        break;
      case 'block':
        this.facing = rotateTowards(this.facing, this.aimAngle(), 9 * dt);
        if (this.dodgeBuf > 0) { this.tryDodge(); break; }
        this.weapon.handle(this, dt);
        break;
      case 'dodge':
        if (this.t >= DODGE_DUR * 0.35 && (c.wasPressed('attack') || c.wasPressed('special'))) this.rollAtk = true;
        this.updateDodge(dt);
        break;
      case 'attack': {
        this.updateAttack(dt, m);
        if (this.state !== 'attack') break;
        const d = this.atk.def;
        const total = d.windup + d.active + d.recovery;
        if (this.dodgeBuf > 0 && this.atk.t / total >= d.dodgeCancel) { this.tryDodge(); break; }
        this.weapon.handle(this, dt);
        break;
      }
      case 'hitstun':
        if (this.t >= this.stunDur) this.setState('move');
        break;
    }

    // Laufen (nur in Zuständen, die Bewegung erlauben)
    let mult = { move: 1, charge: this.weapon.chargeMove || 0.3, block: 0.4, drink: 0.35 }[this.state] || 0;
    if (this.reviving) mult = 0;
    const sp = PLAYER_SPEED * mult * Arena.speedMult(this.x, this.y);
    const blend = 1 - Math.exp(-20 * Arena.friction(this.x, this.y) * dt);   // Eis: kaum bremsen
    this.vx = lerp(this.vx, this.inX * sp, blend);
    this.vy = lerp(this.vy, this.inY * sp, blend);
    let speedNow = 0;
    if (mult > 0) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      speedNow = Math.hypot(this.vx, this.vy);
    }
    this.moveAmt = lerp(this.moveAmt, speedNow / PLAYER_SPEED, 1 - Math.exp(-10 * dt));
    this.walk += speedNow * dt * 0.09;

    // Frostwind schiebt
    if (Arena.wind.x || Arena.wind.y) {
      this.x += Arena.wind.x * dt;
      this.y += Arena.wind.y * dt;
    }
    this.applyKnockback(dt);
    this.clampArena();
    Arena.collide(this);
    this.ctrl.endFrame();
  }

  // ---------------- Heiltrank ----------------
  startDrink() {
    this.healBuf = 0;
    if (this.potions <= 0 || this.hp >= this.maxHp) {
      if (this.msgCd <= 0) {
        FX.number(this.x, this.y - 36, this.potions <= 0 ? 'Keine Heiltränke mehr!' : 'Leben ist schon voll!', '#ffb0a0', 16);
        this.msgCd = 0.7;
      }
      return;
    }
    this.queued = null;
    this.setState('drink');
    Sound.play('drink');
  }

  // Erst nach dem Austrinken wird der Trank verbraucht
  finishDrink() {
    const heal = Math.ceil(Math.min(POTION_HEAL, this.maxHp - this.hp));
    this.potions--;
    this.hp = Math.min(this.maxHp, this.hp + POTION_HEAL);
    this.setState('move');
    FX.number(this.x, this.y - 36, '+' + heal, '#8fe08a', 26);
    FX.ring(this.x, this.y, 34, '#9fffb0', 20);
    Sound.play('chime');
  }

  // ---------------- Schärfe & Waffenleiste ----------------
  startWhet() {
    this.whetBuf = 0;
    if (this.weapon.ranged || this.sharp >= 99) {
      if (this.msgCd <= 0) {
        FX.number(this.x, this.y - 36, this.weapon.ranged ? 'Muss nicht gewetzt werden' : 'Schon scharf!', '#cfd8e3', 16);
        this.msgCd = 0.7;
      }
      return;
    }
    this.queued = null;
    this.whetN = 0;
    this.setState('whet');
  }

  updateWhet() {
    if (this.t < (this.whetN + 1) * WHET_STROKE) return;
    this.whetN++;
    this.sharp = Math.min(100, this.sharp + WHET_GAIN);
    const x = this.x + Math.cos(this.facing) * 22;
    const y = this.y + Math.sin(this.facing) * 22;
    FX.burst(x, y, '#ffe9a8', 12, 220, 2.5, 0.35);
    FX.spark(x, y, '#ffe9a8', 16);
    Sound.play('whet');
    if (this.whetN >= WHET_STROKES || this.sharp >= 100) {
      FX.number(this.x, this.y - 36, 'Geschärft!', sharpLevel(this.sharp).color, 18);
      this.setState('move');
    }
  }

  addGauge(n) {
    if (this.mode > 0 || !n) return;
    const was = this.gauge;
    this.gauge = Math.min(GAUGE_MAX, this.gauge + n);
    if (was < GAUGE_MAX && this.gauge >= GAUGE_MAX) {
      FX.number(this.x, this.y - 48, `${this.weapon.gauge.name} voll! L+R`, this.weapon.color, 18);
      Sound.play('chime', 2);
    }
  }

  // Treffer nutzt die Klinge ab; ist sie zu stumpf für die Trefferzone, prallt der Angriff ab
  wearWeapon(m, d, part) {
    if (this.weapon.ranged) return;
    const before = sharpLevel(this.sharp);
    const mult = m.partMult(part);
    this.sharp = Math.max(0, this.sharp - d.wear * (mult < 0.95 ? 1.6 : 1));
    const now = sharpLevel(this.sharp);
    if (now !== before && now.dmg < 1) FX.number(this.x, this.y - 48, `Waffe ${now.name.toLowerCase()} – F: wetzen`, now.color, 17);
    if (d.noBounce || mult >= before.bounce || !m.alive || this.state !== 'attack') return;
    this.move = null;
    this.moveFrom = null;
    this.queued = null;
    this.startAttack(BOUNCE);
    FX.number(this.x, this.y - 36, 'Abgeprallt!', '#d5dde5', 18);
    Sound.play('clank');
  }

  // Gift zehrt langsam an den Lebenspunkten, lässt aber immer 1 übrig
  updatePoison(dt) {
    this.poison = Math.max(0, this.poison - dt);
    this.hp = Math.max(1, this.hp - POISON_DPS * dt);
    this.poisonTick -= dt;
    if (this.poisonTick <= 0) {
      this.poisonTick = 1;
      FX.number(this.x + rand(-10, 10), this.y - 28, '-' + POISON_DPS, '#9be05a', 15);
      if (Math.random() < 0.6) FX.burst(this.x, this.y - 6, '#8fe05a', 3, 50, 3, 0.5);
    }
  }

  addPoison(sec, fromHit) {
    if (!this.alive) return;
    const was = this.poison;
    this.poison = Math.min(POISON_MAX, Math.max(this.poison, sec));
    if (was <= 0) {
      this.poisonTick = 0.5;
      if (fromHit || this.msgCd <= 0) {
        FX.number(this.x, this.y - 46, 'Vergiftet!', '#9be05a', 17);
        this.msgCd = 0.6;
      }
    }
  }

  // Mehrspieler: liegender Mitspieler in Reichweite?
  findDowned() {
    if (!Game.mp) return null;
    let best = null;
    for (const q of Game.players) {
      if (q === this || q.state !== 'dead' || q.downT <= 0) continue;
      const d = dist(q.x, q.y, this.x, this.y);
      if (d <= REVIVE_RANGE && (!best || d < dist(best.x, best.y, this.x, this.y))) best = q;
    }
    return best;
  }

  // E halten neben einem liegenden Mitspieler: aufhelfen (mehrere Helfer = schneller)
  updateRevive(dt) {
    const q = this.state === 'move' ? this.findDowned() : null;
    this.reviving = !!(q && this.ctrl.isDown('interact'));
    if (!this.reviving) return;
    this.facing = Math.atan2(q.y - this.y, q.x - this.x);
    q.reviveT += dt;
    q.reviveLast = Game.time;
    if (q.reviveT >= REVIVE_TIME) {
      this.stats.revives++;
      q.revive(this);
    }
  }

  revive(helper) {
    this.downT = 0;
    this.reviveT = 0;
    this.hp = Math.round(this.maxHp * 0.4);
    this.st = this.maxSt * 0.5;
    this.invuln = 1.5;
    this.setState('move');
    FX.ring(this.x, this.y, 46, '#9fffb0', 24);
    FX.number(this.x, this.y - 40, `${helper.name} hilft ${this.name} auf!`, '#9fffb0', 18);
    Sound.play('chime');
  }

  // Mehrspieler: nach einer Ohnmacht am Arenarand weit weg vom Monster wieder einsteigen
  respawn(game) {
    const m = game.monster;
    const spots = [[0.5, 0.88], [0.5, 0.12], [0.1, 0.5], [0.9, 0.5]];
    let best = spots[0];
    let bd = -1;
    for (const [fx, fy] of spots) {
      const d = m ? dist(fx * ARENA.w, fy * ARENA.h, m.x, m.y) : 0;
      if (d > bd) { bd = d; best = [fx, fy]; }
    }
    this.x = best[0] * ARENA.w;
    this.y = best[1] * ARENA.h;
    this.kbx = this.kby = 0;
    this.hp = this.maxHp;
    this.st = this.maxSt;
    this.atk = null;
    this.poison = 0;
    this.invuln = 2;
    this.setState('move');
    Arena.collide(this);
    FX.ring(this.x, this.y, 50, '#fff2c0', 24);
    FX.number(this.x, this.y - 40, this.name + ' ist zurück!', '#fff2c0', 18);
    Sound.play('chime');
  }

  applyKnockback(dt) {
    this.x += this.kbx * dt;
    this.y += this.kby * dt;
    const k = Math.exp(-9 * dt);
    this.kbx *= k;
    this.kby *= k;
    this.clampArena();
  }

  clampArena() {
    this.x = clamp(this.x, ARENA.wall + this.r, ARENA.w - ARENA.wall - this.r);
    this.y = clamp(this.y, ARENA.wall + this.r, ARENA.h - ARENA.wall - this.r);
  }

  push(fromX, fromY, strength) {
    const a = Math.atan2(this.y - fromY, this.x - fromX);
    this.kbx += Math.cos(a) * strength;
    this.kby += Math.sin(a) * strength;
  }

  // ---------------- Ausweichen ----------------
  tryDodge() {
    this.dodgeBuf = 0;
    if (!this.spendStamina(this.weapon.dodgeCost)) return false;
    this.dodgeDir = (this.inX || this.inY) ? Math.atan2(this.inY, this.inX) : this.facing;
    this.atk = null;
    this.move = null;
    this.queued = null;
    this.charge = 0;
    this.chargeLevel = 0;
    this.combo = 0;
    this.rollAtk = false;
    this.perfectDone = false;
    this.setState('dodge');
    this.stats.dodges++;
    FX.burst(this.x, this.y + 8, '#9c8a6a', 6, 90, 4, 0.35);
    Sound.play('dodge');
    return true;
  }

  updateDodge(dt) {
    const k = 1 - this.t / DODGE_DUR;
    const sp = DODGE_SPEED * (0.3 + 0.7 * Math.max(0, k));
    this.x += Math.cos(this.dodgeDir) * sp * dt;
    this.y += Math.sin(this.dodgeDir) * sp * dt;
    if (this.t >= DODGE_DUR) {
      this.setState('move');
      if (this.rollAtk) {
        this.rollAtk = false;
        startMove(this, 'roll');
      }
    }
  }

  // Treffer ganz am Anfang der Rolle: Zeitlupe (Einzelspieler), Ausdauer zurück, Schadensbonus
  perfectDodge() {
    this.perfectDone = true;
    this.stats.perfect++;
    this.st = Math.min(this.maxSt, this.st + 30);
    this.empower = EMPOWER_TIME;
    FX.number(this.x, this.y - 40, 'Perfekt!', '#9ff0ff', 22);
    FX.ring(this.x, this.y, 40, '#bff6ff', 22);
    Sound.play('chime');
    if (!Game.mp) Game.slowmo = 0.45;
    personalFX(this, 'screenFlash', 'rgba(140,230,255,0.22)', 0.3);
  }

  // ---------------- Angreifen ----------------
  startAttack(def) {
    this.setState('attack');
    const angle = this.aimAngle();
    this.facing = angle;
    this.atk = { def, t: 0, phase: 'windup', hit: false, tick: 0, angle };
  }

  // Darf der nächste Kombo-Angriff schon starten?
  canChain() {
    const a = this.atk;
    if (!a || a.phase !== 'recovery') return false;
    const d = a.def;
    return a.t - d.windup - d.active >= d.recovery * d.chainAt;
  }

  updateAttack(dt, m) {
    const a = this.atk;
    const d = a.def;
    if (this.mode > 0) dt *= 1.15;            // Dämonenmodus: schneller
    a.t += dt;
    const prev = a.phase;
    const total = d.windup + d.active + d.recovery;
    if (a.t < d.windup) a.phase = 'windup';
    else if (a.t < d.windup + d.active) a.phase = 'active';
    else if (a.t < total) a.phase = 'recovery';
    else a.phase = 'done';

    if (prev === 'windup' && a.phase !== 'windup' && d.kind !== 'shot') Sound.play('swing', d.big ? 1 : 0);

    const lunge = a.lunge != null ? a.lunge : d.lunge;   // a.lunge: z. B. Kettenhaken-Sprung
    if (lunge && (a.phase === 'windup' || a.phase === 'active')) {
      this.x += Math.cos(a.angle) * lunge * dt;
      this.y += Math.sin(a.angle) * lunge * dt;
    }

    if (a.phase === 'active' && !d.noHit && m && m.alive) {
      if (d.tick) {
        a.tick -= dt;
        if (a.tick <= 0) {
          a.tick += d.tick;
          a.hit = false;
        }
      }
      if (!a.hit) {
        const tg = this.findMeleeHit(m, a, d);
        if (tg) {
          a.hit = true;
          this.dealDamage(m, d, tg);
        }
      }
    }

    if (a.phase === 'done') {
      this.atk = null;
      this.comboTimer = 0.5;
      this.setState('move');
    }
  }

  // Sucht unter allen Trefferzonen des Monsters die lohnendste im Angriffsbereich
  findMeleeHit(m, a, d) {
    let best = null;
    for (const tg of m.hitTargets()) {
      if (!circleInCone(this.x, this.y, a.angle, d.range, d.arc / 2, tg.x, tg.y, tg.r)) continue;
      const dd = Math.max(1, dist(tg.x, tg.y, this.x, this.y));
      const hx = tg.x + ((this.x - tg.x) / dd) * tg.r * 0.8;
      const hy = tg.y + ((this.y - tg.y) / dd) * tg.r * 0.8;
      const part = tg.part || m.partAt(hx, hy);
      if (!best || m.partMult(part) > m.partMult(best.part)) best = { x: hx, y: hy, part };
    }
    return best;
  }

  // Schadensbonus nach perfektem Ausweichen (wird beim Treffer verbraucht)
  useEmpower() {
    if (this.empower <= 0) return 1;
    this.empower = 0;
    return EMPOWER_MULT;
  }

  dealDamage(m, d, tg) {
    // Kettenklinge: Treffer mit der Spitze stärker, ganz nah schwächer
    let tip = 1;
    if (d.tip) {
      const hd = dist(tg.x, tg.y, this.x, this.y);
      tip = hd >= d.range * 0.6 ? 1.25 : hd < d.range * 0.35 ? 0.75 : 1;
      if (tip > 1) FX.ring(tg.x, tg.y, 22, '#ffe0c8', 10);
    }
    const res = m.takeDamage(d.damage * tip * (this.atk.mult || 1) * sharpLevel(this.sharp).dmg * (this.mode > 0 ? 1.15 : 1) * rand(0.92, 1.08) * this.useEmpower(), {
      x: tg.x, y: tg.y, part: tg.part,
      stagger: d.stagger, staggerMult: d.staggerMult, big: d.big, blunt: d.blunt, by: this,
    });
    if (!res) return;
    this.addGauge(d.gain * GAUGE_GAIN * (tip > 1 ? 1.5 : 1));
    const boost = res.weak ? 1.3 : 1;
    hitStopOn(d.hitstop * boost, this, m);
    personalFX(this, 'shake', d.shake * boost);
    FX.spark(tg.x, tg.y, res.weak ? '#ffb070' : d.color, d.big ? 34 : 22);
    FX.burst(tg.x, tg.y, d.color, d.big ? 20 : 9, d.big ? 340 : 240, d.big ? 4 : 3, 0.35);
    FX.burst(tg.x, tg.y, res.tough ? '#c9d1d9' : '#c0392b', d.big ? 10 : 4, 180, 4, 0.5);
    if (d.kind === 'pound') FX.ring(this.x, this.y, d.range * 0.8, '#c9a97a', 24);
    Sound.play('hit', clamp(res.dmg / 60, 0, 1));
    if (res.weak) Sound.play('crit');
    this.wearWeapon(m, d, tg.part);
  }

  // ---------------- Pfeile ----------------
  updateProjectiles(dt, m) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const a = this.projectiles[i];
      if (a.kind) {
        if (PROJ_KINDS[a.kind].update(this, a, dt, m)) this.projectiles.splice(this.projectiles.indexOf(a), 1);
        continue;
      }
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.traveled += Math.hypot(a.vx, a.vy) * dt;
      let remove = a.traveled > BOW_MAX;
      if (a.x < ARENA.wall || a.x > ARENA.w - ARENA.wall || a.y < ARENA.wall || a.y > ARENA.h - ARENA.wall) {
        FX.burst(a.x, a.y, '#b8a27a', 4, 100, 2, 0.25);
        remove = true;
      }
      if (!remove && Arena.hitProps(a.x, a.y, 4, this)) {
        FX.burst(a.x, a.y, '#e8f8ff', 6, 120, 2, 0.3);
        remove = true;
      }
      const rock = remove ? null : Arena.blockProjectile(a.x, a.y, 3);
      if (rock) {
        FX.burst(a.x, a.y, '#a89e8c', 4, 100, 2, 0.25);
        Arena.damageRock(rock, 0.25);
        remove = true;
      }
      if (!remove && m && m.alive) {
        for (const tg of m.hitTargets()) {
          if (dist(a.x, a.y, tg.x, tg.y) > tg.r + 3) continue;
          const dm = a.traveled < BOW_CRIT_MIN ? 0.8
            : a.traveled <= BOW_CRIT_MAX ? 1.2
              : lerp(1.0, 0.7, (a.traveled - BOW_CRIT_MAX) / (BOW_MAX - BOW_CRIT_MAX));
          const res = m.takeDamage(a.dmg * dm * rand(0.95, 1.05) * this.useEmpower(), {
            x: a.x, y: a.y, part: tg.part, big: a.lvl >= 2 && dm > 1, by: this,
          });
          if (dm > 1) this.addGauge([0, 1, 4, 2.5][a.lvl]);
          hitStopOn(a.lvl >= 2 ? 0.045 : 0.025, m);
          personalFX(this, 'shake', 0.06 + 0.04 * a.lvl);
          FX.spark(a.x, a.y, '#ffe9b0', a.lvl >= 2 ? 20 : 14);
          FX.burst(a.x, a.y, '#ffe9b0', 6, 200, 2.5, 0.3);
          Sound.play('arrowHit');
          if (res && res.weak) Sound.play('crit');
          remove = true;
          break;
        }
      }
      if (remove) this.projectiles.splice(i, 1);
    }
  }

  // ---------------- Getroffen werden ----------------
  // h: { damage, x, y, kb, counterable, src }
  // Rückgabe: 'hit' | 'blocked' | 'countered' | 'dodged' | 'none'
  receiveHit(h) {
    if (!this.alive || this.invuln > 0) return 'none';

    if (this.isIframe()) {
      if (!this.perfectDone && h.src && this.t <= PERFECT_WINDOW) {
        this.perfectDodge();
        return 'dodged';
      }
      if (this.msgCd <= 0) {
        FX.number(this.x, this.y - 32, 'Ausgewichen!', '#cfd8e3', 16);
        this.msgCd = 0.5;
      }
      return 'dodged';
    }

    const angTo = Math.atan2(h.y - this.y, h.x - this.x);
    const frontal = Math.abs(angleDiff(this.facing, angTo)) < 70 * DEG || dist(h.x, h.y, this.x, this.y) < 5;
    if (this.state === 'block' && frontal && h.unblockable) {
      FX.number(this.x, this.y - 40, 'Nicht blockbar!', '#d9a0ff', 18);
    }
    if (this.state === 'block' && frontal && !h.unblockable) {
      // Stärkere (und wütende) Monster: kürzeres Konterfenster, mehr Ausdauerkosten, mehr Chip-Schaden
      const m = Game.monster;
      const T = m ? m.type : null;
      const rage = m && m.enraged;
      const G = WEAPON_GUARD[this.weaponKey] || {};
      if (G.counter !== false && h.counterable !== false && this.blockT <= this.parryWindow() && h.src) {
        this.doCounter(h.src);
        return 'countered';
      }
      const cost = h.damage * (T ? T.guardCost : 1) * (rage ? 1.3 : 1) * (G.cost || 1);
      if (this.st >= cost) {
        const chip = Math.max(1, Math.round(h.damage * ((T ? T.chip : 0.05) + (rage ? 0.08 : 0)) * (G.chip || 1)));
        this.st -= cost;
        this.stDelay = 0.75;
        if (this.weaponKey === 'lance') this.addGauge(14);
        this.blockFlash = 0.15;
        this.push(h.x, h.y, h.kb * 0.45);
        hitStopOn(0.05, this);
        personalFX(this, 'shake', 0.2);
        FX.burst(this.x + Math.cos(this.facing) * 24, this.y + Math.sin(this.facing) * 24, '#dbe9ff', 12, 260, 3, 0.3);
        FX.number(this.x, this.y - 32, 'Geblockt -' + chip, '#e8b0a8', 15);
        Sound.play('block');
        this.hp = Math.max(0, this.hp - chip);
        if (this.hp <= 0) this.takeHit(0, h, 0.4);
        return 'blocked';
      }
      // Ausdauer reicht nicht: Deckung bricht
      this.st = 0;
      this.stDelay = 1;
      FX.number(this.x, this.y - 40, 'Deckung gebrochen!', '#ff9a6a', 18);
      this.takeHit(Math.round(h.damage * 0.6), h, 0.8);
      return 'hit';
    }

    this.takeHit(h.damage, h, 0.4);
    return 'hit';
  }

  takeHit(dmg, h, stun) {
    // Superpanzerung: Schulterstoß und große Finisher laufen durch, solange man es überlebt
    const a = this.atk;
    if (a && a.def.armor && a.phase !== 'recovery' && this.hp > dmg * ARMOR_DAMAGE) {
      const cut = Math.max(1, Math.round(dmg * ARMOR_DAMAGE));
      this.hp -= cut;
      this.stats.hitsTaken++;
      this.invuln = 0.5;
      this.hurtFlash = 0.15;
      FX.number(this.x, this.y - 24, cut, '#ffb05a', 22);
      FX.ring(this.x, this.y, 30, '#ffe0a0', 14);
      personalFX(this, 'shake', 0.4);
      Sound.play('block');
      if (h.poison) this.addPoison(h.poison, true);
      return;
    }
    this.hp = Math.max(0, this.hp - dmg);
    this.stats.hitsTaken++;
    this.atk = null;
    this.move = null;
    this.queued = null;
    this.charge = 0;
    this.chargeLevel = 0;
    this.push(h.x, h.y, h.kb);
    this.hurtFlash = 0.2;
    FX.number(this.x, this.y - 24, dmg, '#ff5a4a', 26);
    FX.spark(this.x, this.y, '#ff6b5a', 26);
    FX.burst(this.x, this.y, '#ff6b5a', 12, 260, 3, 0.4);
    hitStopOn(0.08, this);
    personalFX(this, 'shake', 0.5);
    personalFX(this, 'screenFlash', 'rgba(200,20,10,0.28)', 0.25);
    Sound.play('hurt');
    if (this.hp <= 0) {
      this.setState('dead');
      hitStopOn(0.25, this);
      personalFX(this, 'shake', 0.6);
      if (Game.mp) Game.onFaint(this);
      return;
    }
    this.setState('hitstun');
    this.stunDur = stun;
    this.invuln = 0.7;
    if (h.poison) this.addPoison(h.poison, true);
  }

  doCounter(m) {
    this.stats.counters++;
    this.invuln = 0.4;
    this.facing = Math.atan2(m.y - this.y, m.x - this.x);
    this.setState('attack');
    this.atk = { def: LANCE_COUNTER, t: 0, phase: 'windup', hit: true, tick: 0, angle: this.facing };
    this.move = 'counter';
    this.moveFrom = null;
    this.queued = null;
    this.blockFlash = 0.2;

    this.addGauge(35);
    m.interrupt(0.9);
    const dd = Math.max(1, dist(m.x, m.y, this.x, this.y));
    const hx = m.x + ((this.x - m.x) / dd) * m.r * 0.8;
    const hy = m.y + ((this.y - m.y) / dd) * m.r * 0.8;
    m.takeDamage(45, { x: hx, y: hy, stagger: 160, big: true, by: this });

    personalFX(this, 'banner', 'KONTER!', '#ffd84a', 1.0);
    hitStopOn(0.2, this, m);
    personalFX(this, 'shake', 0.6);
    personalFX(this, 'screenFlash', 'rgba(255,225,120,0.3)', 0.18);
    FX.burst(hx, hy, '#ffd84a', 26, 380, 4, 0.5);
    Sound.play('counter');
  }

  // ---------------- Zeichnen ----------------
  draw(ctx) {
    const r = this.r;
    const dodge = this.state === 'dodge';

    // Schatten
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(this.x, this.y + r * 0.6, r * 1.15, r * 0.5, 0, 0, TAU);
    ctx.fill();

    ctx.save();
    let alpha = 1;
    if (this.invuln > 0 && Math.floor(this.invuln * 16) % 2 === 0) alpha = 0.45;
    if (dodge && this.isIframe()) alpha = 0.65;
    if (this.state === 'dead') alpha = 0.55;
    ctx.globalAlpha = alpha;

    const armor = this.hurtFlash > 0 ? '#d0645a' : this.poison > 0 ? '#5f8a4a' : '#4b6b78';
    // Körper schattiert und mit Kontur; die Waffe darüber ohne Zwischenfläche
    drawShaded(ctx, this.x, this.y, 110, r * 1.2, (c) => {
      if (dodge) {
        // Zusammengerollt: Umhang umschließt den Körper
        c.rotate(this.dodgeDir);
        c.scale(1.15, 0.85);
        const g = c.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r * 1.1);
        g.addColorStop(0, shade(this.colors.cape, 40));
        g.addColorStop(1, this.colors.edge);
        c.fillStyle = g;
        fillCircle(c, 0, 0, r * 1.05);
        c.fillStyle = armor;
        fillCircle(c, r * 0.15, 0, r * 0.6);
        c.strokeStyle = 'rgba(255,255,255,0.45)';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(0, 0, r * 0.85, this.t * 30, this.t * 30 + 3);
        c.stroke();
      } else {
        c.rotate(this.facing);
        if (this.state === 'dead') c.scale(1.1, 0.6);
        this.drawBody(c, armor);
      }
    }, { w: 1.6, slot: 'p', light: 0.22, shadow: 0.3 });
    if (!dodge && this.state !== 'dead') {
      ctx.translate(this.x, this.y);
      ctx.rotate(this.facing);
      if (this.state === 'drink') drawPotion(ctx, this.r * 0.95, 0, 0.9, true);
      else this.weapon.draw(ctx, this);
    }
    ctx.restore();

    // am Boden: Countdown-Ring und Fortschritt der Wiederbelebung
    if (this.state === 'dead' && this.downT > 0) {
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r + 14, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,120,100,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r + 14, -Math.PI / 2, -Math.PI / 2 + TAU * (this.downT / DOWN_TIME));
      ctx.stroke();
      if (this.reviveT > 0) {
        ctx.strokeStyle = '#9fffb0';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(this.x, this.y, r + 14, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, this.reviveT / REVIVE_TIME));
        ctx.stroke();
      }
    }

    if (this.state === 'drink') {
      // Fortschritt beim Trinken
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r + 14, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = '#8fe08a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r + 14, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, this.t / POTION_TIME));
      ctx.stroke();
    }

    if (this.poison > 0 && this.state !== 'dead') {
      // giftgrüne Bläschen über dem Kopf
      ctx.fillStyle = '#9be05a';
      for (let i = 0; i < 3; i++) {
        const k = (this.anim * 1.2 + i / 3) % 1;
        ctx.globalAlpha = 1 - k;
        fillCircle(ctx, this.x - 8 + i * 8, this.y - r - 6 - k * 16, 2.5 + k * 1.5);
      }
      ctx.globalAlpha = 1;
    }
    if (this.mode > 0 && this.state !== 'dead') {
      // Dämonenmodus: rote Glut um die Figur
      ctx.fillStyle = `rgba(255,70,100,${0.16 + 0.06 * Math.sin(this.anim * 10)})`;
      fillCircle(ctx, this.x, this.y, r + 12);
      ctx.fillStyle = '#ff6a8a';
      for (let i = 0; i < 5; i++) {
        const k = (this.anim * 1.5 + i / 5) % 1;
        ctx.globalAlpha = 1 - k;
        fillCircle(ctx, this.x + Math.sin(i * 2.4) * (r + 4), this.y + Math.cos(i * 2.4) * 8 - k * 26, 3 - k * 2);
      }
      ctx.globalAlpha = 1;
    }
    if (this.empower > 0) {
      ctx.strokeStyle = `rgba(150,235,255,${0.35 + 0.25 * Math.sin(this.anim * 14)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r + 8, 0, TAU);
      ctx.stroke();
    }
    this.drawSlash(ctx);
    if (this.state === 'charge' && this.weapon.drawCharge) this.weapon.drawCharge(ctx, this);
  }

  // Jäger von oben: Stiefel, Umhang mit Falten, Brustpanzer mit Gurt, Schulterplatten, Helm mit Federbusch
  drawBody(ctx, armor) {
    const r = this.r;
    const C = this.colors;
    const stride = Math.sin(this.walk) * 7 * Math.min(1, this.moveAmt);

    // Stiefel
    for (const [sx, sy] of [[stride, -r * 0.42], [-stride, r * 0.42]]) {
      ctx.fillStyle = '#2e2118';
      fillEllipse(ctx, sx, sy, 6.5, 4.8);
      ctx.fillStyle = '#5a4230';
      fillEllipse(ctx, sx + 2.5, sy - 1, 3, 2.2);
    }

    // Umhang: weht hinterher, mit Faltenwurf
    const sway = Math.sin(this.anim * 3) * 2 + this.moveAmt * 7;
    const flap = Math.sin(this.anim * 6) * 3 * (0.3 + this.moveAmt);
    const cg = ctx.createLinearGradient(0, 0, -r * 1.4 - sway, 0);
    cg.addColorStop(0, shade(C.cape, 30));
    cg.addColorStop(1, C.edge);
    ctx.fillStyle = cg;
    ctx.strokeStyle = C.edge;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-2, -r * 0.85);
    ctx.quadraticCurveTo(-r * 1.15 - sway, -r * 1.0, -r * 1.35 - sway, flap);
    ctx.quadraticCurveTo(-r * 1.15 - sway, r * 1.0, -2, r * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1.5;
    for (const f of [-0.45, 0, 0.45]) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.3, f * r * 0.8);
      ctx.quadraticCurveTo(-r * 0.8 - sway * 0.5, f * r * 0.9, -r * 1.2 - sway, f * r * 0.7 + flap * 0.6);
      ctx.stroke();
    }

    // Brustpanzer
    const ag = ctx.createRadialGradient(r * 0.15, -r * 0.3, 1, 0, 0, r);
    ag.addColorStop(0, shade(armor, 45));
    ag.addColorStop(0.6, armor);
    ag.addColorStop(1, shade(armor, -40));
    ctx.fillStyle = ag;
    ctx.strokeStyle = '#1e2e35';
    ctx.lineWidth = 2;
    fillEllipse(ctx, 0, 0, r * 0.7, r * 0.95);
    ctx.stroke();
    // Ledergurt quer über die Brust
    ctx.strokeStyle = '#5a3d22';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-r * 0.45, -r * 0.65);
    ctx.lineTo(r * 0.4, r * 0.7);
    ctx.stroke();
    ctx.fillStyle = '#d8b25a';
    fillCircle(ctx, -r * 0.02, 0, 2.2);

    // Schulterplatten mit Nieten
    for (const s of [-1, 1]) {
      const sg = ctx.createRadialGradient(-r * 0.1, s * r * 0.7 - r * 0.12, 1, -1, s * r * 0.78, r * 0.4);
      sg.addColorStop(0, '#dfe8ee');
      sg.addColorStop(0.5, '#8fa3ad');
      sg.addColorStop(1, '#4e5e66');
      ctx.fillStyle = sg;
      ctx.strokeStyle = '#2e3a40';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(-1, s * r * 0.78, r * 0.36, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e8d8a8';
      fillCircle(ctx, -1 + r * 0.16, s * r * 0.78, 1.4);
      fillCircle(ctx, -1 - r * 0.16, s * r * 0.78, 1.4);
    }

    // Helm
    const hg = ctx.createRadialGradient(r * 0.02, -r * 0.18, 1, r * 0.12, 0, r * 0.55);
    hg.addColorStop(0, '#f4f6f7');
    hg.addColorStop(0.45, '#b7bdc0');
    hg.addColorStop(1, '#5e666a');
    ctx.fillStyle = hg;
    ctx.strokeStyle = '#3e4548';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(r * 0.12, 0, r * 0.5, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // Federbusch: mehrere Federstriche, wippt beim Laufen
    const bob = Math.sin(this.walk * 2) * 1.5 * Math.min(1, this.moveAmt);
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = i % 2 ? C.crest : shade(C.crest, 35);
      ctx.lineWidth = 3.2 - i * 0.4;
      ctx.beginPath();
      ctx.moveTo(r * 0.3, (i - 1.5) * 0.8);
      ctx.quadraticCurveTo(-r * 0.2, (i - 1.5) * 1.6 + bob, -r * (0.62 + i * 0.05), (i - 1.5) * 2.4 + bob * 1.5);
      ctx.stroke();
    }
    // Sehschlitz
    ctx.strokeStyle = '#1c2023';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(r * 0.12, 0, r * 0.4, -0.6, 0.6);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  // Bodenobjekte (Runen, Pfeilhagel-Zielkreis) – unter den Figuren
  drawGroundProjectiles(ctx) {
    for (const a of this.projectiles) if (a.ground) PROJ_KINDS[a.kind].draw(ctx, this, a);
  }

  drawProjectiles(ctx) {
    for (const a of this.projectiles) {
      if (a.kind) {
        if (!a.ground) PROJ_KINDS[a.kind].draw(ctx, this, a);
        continue;
      }
      const ang = Math.atan2(a.vy, a.vx);
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(ang);
      ctx.strokeStyle = BOW_COLORS[a.lvl];
      ctx.lineWidth = a.lvl >= 2 ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(-24, 0);
      ctx.lineTo(4, 0);
      ctx.stroke();
      ctx.fillStyle = '#e8e8e8';
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(2, -4);
      ctx.lineTo(2, 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = this.colors.crest;
      ctx.fillRect(-24, -3, 6, 6);
      ctx.restore();
    }
  }

  drawSlash(ctx) {
    const a = this.atk;
    if (!a) return;
    const d = a.def;
    if (d.kind === 'shot') return;
    const afterActive = a.t - d.windup - d.active;
    if (!(a.phase === 'active' || (a.phase === 'recovery' && afterActive < 0.09))) return;
    const prog = clamp((a.t - d.windup) / d.active, 0, 1);
    const fade = a.phase === 'recovery' ? 1 - afterActive / 0.09 : 1;

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.globalAlpha = fade;
    ctx.fillStyle = d.color;
    ctx.strokeStyle = d.color;

    if (d.kind === 'swing' || d.kind === 'double') {
      let sweep = d.sweep;
      let p = prog;
      if (d.kind === 'double' && a.phase === 'active') {
        const k = (a.t - d.windup) / d.tick;
        sweep = Math.floor(k) % 2 === 0 ? 1 : -1;
        p = k % 1;
      }
      const start = a.angle - (sweep * d.arc) / 2;
      const end = start + sweep * d.arc * p;
      const inner = d.range * 0.45;
      // Schwungband: verläuft von durchsichtig (hinten) zu kräftig (Schneide)
      ctx.fillStyle = sweepGradient(ctx, start, end, sweep, d.color, 0, 0.55);
      ctx.beginPath();
      ctx.arc(0, 0, d.range, start, end, sweep < 0);
      ctx.arc(0, 0, inner, end, start, sweep > 0);
      ctx.closePath();
      ctx.fill();
      // helle Schneidkante außen
      ctx.strokeStyle = sweepGradient(ctx, start, end, sweep, '#ffffff', 0, 0.95);
      ctx.lineWidth = d.big ? 4 : 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, d.range - 2, start, end, sweep < 0);
      ctx.stroke();
      ctx.lineCap = 'butt';
      // Spitze des Schwungs leuchtet
      ctx.fillStyle = hexA('#ffffff', 0.7);
      fillCircle(ctx, Math.cos(end) * (d.range - 3), Math.sin(end) * (d.range - 3), d.big ? 5 : 3.5);
    } else if (d.kind === 'thrust') {
      ctx.rotate(a.angle);
      const len = this.r + (d.range - this.r) * Math.min(1, prog * 1.6);
      const g = ctx.createLinearGradient(this.r, 0, len, 0);
      g.addColorStop(0, hexA(d.color, 0));
      g.addColorStop(1, hexA(d.color, 0.6));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(this.r, -10);
      ctx.lineTo(len, 0);
      ctx.lineTo(this.r, 10);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = hexA('#ffffff', 0.85);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(len * 0.55, 0);
      ctx.lineTo(len, 0);
      ctx.stroke();
    } else if (d.kind === 'spin') {
      ctx.globalAlpha = 0.5 * fade;
      const rot = a.t * 26;
      ctx.beginPath();
      ctx.arc(0, 0, d.range, rot, rot + Math.PI * 1.5);
      ctx.arc(0, 0, d.range * 0.5, rot + Math.PI * 1.5, rot, true);
      ctx.closePath();
      ctx.fill();
    } else if (d.kind === 'smash') {
      ctx.globalAlpha = 0.5 * fade;
      ctx.rotate(a.angle);
      fillCircle(ctx, d.range * 0.75, 0, 12 + 22 * prog);
    } else if (d.kind === 'pound') {
      ctx.globalAlpha = 0.5 * fade;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, 0, d.range * (0.3 + 0.7 * prog), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}
