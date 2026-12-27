'use strict';
// Spielfigur: Bewegung, Ausweichrolle, Ausdauer, Angriffssystem, Pfeile, Treffer einstecken.
// Zustände: move | charge | block | attack | dodge | hitstun | dead
// Eingaben kommen ausschließlich über this.ctrl (siehe LocalControls in input.js).

const PLAYER_SPEED = 215;
const DODGE_DUR = 0.38;
const DODGE_IFRAMES = 0.27;   // Unverwundbarkeit ab Beginn der Rolle
const DODGE_SPEED = 560;
const STAMINA_REGEN = 32;

// Farben je Spielerplatz (Umhang, Umhang-Rand, Helmbusch) – im Mehrspieler erkennbar
const PLAYER_COLORS = [
  { cape: '#9b2f2f', edge: '#5e1b1b', crest: '#c23b2b', ui: '#ff6a5a' },
  { cape: '#2f5f9b', edge: '#1b355e', crest: '#3b7fc2', ui: '#6aa8ff' },
  { cape: '#3f8a3a', edge: '#1f4a1c', crest: '#5cb34a', ui: '#7ee06a' },
  { cape: '#a8862a', edge: '#5e4a14', crest: '#e0b53a', ui: '#ffd84a' },
];

function newStats() {
  return { damage: 0, maxHit: 0, weakHits: 0, hitsTaken: 0, dodges: 0, counters: 0, faints: 0 };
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

    this.atk = null;
    this.combo = 0;
    this.comboTimer = 0;
    this.queued = null;
    this.charge = 0;
    this.chargeLevel = 0;
    this.blockT = 0;
    this.projectiles = [];         // eigene Pfeile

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

    this.updateProjectiles(dt, m);

    if (this.state === 'dead') {
      this.applyKnockback(dt);
      if (this.respawnT > 0) {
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
    if (c.wasPressed('dodge')) this.dodgeBuf = 0.18;

    // Ausdauer regeneriert nach kurzer Pause
    if (this.stDelay > 0) this.stDelay -= dt;
    else if (this.state !== 'dodge') {
      const k = this.state === 'block' ? 0.35 : 1;
      this.st = Math.min(this.maxSt, this.st + STAMINA_REGEN * k * dt);
    }

    if (this.state !== 'attack') {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    switch (this.state) {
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
    const mult = { move: 1, charge: this.weapon.chargeMove || 0.3, block: 0.4 }[this.state] || 0;
    const sp = PLAYER_SPEED * mult;
    const blend = 1 - Math.exp(-20 * dt);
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

    this.applyKnockback(dt);
    this.clampArena();
    Arena.collide(this);
    this.ctrl.endFrame();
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
    this.queued = null;
    this.charge = 0;
    this.chargeLevel = 0;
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
    if (this.t >= DODGE_DUR) this.setState('move');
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
    a.t += dt;
    const prev = a.phase;
    const total = d.windup + d.active + d.recovery;
    if (a.t < d.windup) a.phase = 'windup';
    else if (a.t < d.windup + d.active) a.phase = 'active';
    else if (a.t < total) a.phase = 'recovery';
    else a.phase = 'done';

    if (prev === 'windup' && a.phase !== 'windup' && d.kind !== 'shot') Sound.play('swing', d.big ? 1 : 0);

    if (d.lunge && (a.phase === 'windup' || a.phase === 'active')) {
      this.x += Math.cos(a.angle) * d.lunge * dt;
      this.y += Math.sin(a.angle) * d.lunge * dt;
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
      this.comboTimer = 0.45;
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
      if (!best || part.mult > best.part.mult) best = { x: hx, y: hy, part };
    }
    return best;
  }

  dealDamage(m, d, tg) {
    const res = m.takeDamage(d.damage * rand(0.92, 1.08), {
      x: tg.x, y: tg.y, part: tg.part,
      stagger: d.stagger, staggerMult: d.staggerMult, big: d.big, by: this,
    });
    if (!res) return;
    const boost = res.weak ? 1.3 : 1;
    hitStopOn(d.hitstop * boost, this, m);
    personalFX(this, 'shake', d.shake * boost);
    FX.burst(tg.x, tg.y, d.color, d.big ? 20 : 9, d.big ? 340 : 240, d.big ? 4 : 3, 0.35);
    FX.burst(tg.x, tg.y, res.tough ? '#c9d1d9' : '#c0392b', d.big ? 10 : 4, 180, 4, 0.5);
    if (d.kind === 'pound') FX.ring(this.x, this.y, d.range * 0.8, '#c9a97a', 24);
    Sound.play('hit', clamp(res.dmg / 60, 0, 1));
    if (res.weak) Sound.play('crit');
  }

  // ---------------- Pfeile ----------------
  updateProjectiles(dt, m) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const a = this.projectiles[i];
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.traveled += Math.hypot(a.vx, a.vy) * dt;
      let remove = a.traveled > BOW_MAX;
      if (a.x < ARENA.wall || a.x > ARENA.w - ARENA.wall || a.y < ARENA.wall || a.y > ARENA.h - ARENA.wall) {
        FX.burst(a.x, a.y, '#b8a27a', 4, 100, 2, 0.25);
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
          const res = m.takeDamage(a.dmg * dm * rand(0.95, 1.05), {
            x: a.x, y: a.y, part: tg.part, big: a.lvl >= 2 && dm > 1, by: this,
          });
          hitStopOn(a.lvl >= 2 ? 0.045 : 0.025, m);
          personalFX(this, 'shake', 0.06 + 0.04 * a.lvl);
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
      if (h.counterable !== false && this.blockT <= this.parryWindow() && h.src) {
        this.doCounter(h.src);
        return 'countered';
      }
      const cost = h.damage * (T ? T.guardCost : 1) * (rage ? 1.3 : 1);
      if (this.st >= cost) {
        const chip = Math.max(1, Math.round(h.damage * ((T ? T.chip : 0.05) + (rage ? 0.08 : 0))));
        this.st -= cost;
        this.stDelay = 0.75;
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
    this.hp = Math.max(0, this.hp - dmg);
    this.stats.hitsTaken++;
    this.atk = null;
    this.queued = null;
    this.charge = 0;
    this.chargeLevel = 0;
    this.push(h.x, h.y, h.kb);
    this.hurtFlash = 0.2;
    FX.number(this.x, this.y - 24, dmg, '#ff5a4a', 26);
    FX.burst(this.x, this.y, '#ff6b5a', 12, 260, 3, 0.4);
    hitStopOn(0.08, this);
    personalFX(this, 'shake', 0.5);
    personalFX(this, 'screenFlash', 'rgba(200,20,10,0.28)', 0.25);
    Sound.play('hurt');
    if (this.hp <= 0) {
      this.setState('dead');
      this.stats.faints++;
      hitStopOn(0.25, this);
      personalFX(this, 'shake', 0.6);
      if (Game.mp) Game.onFaint(this);
      return;
    }
    this.setState('hitstun');
    this.stunDur = stun;
    this.invuln = 0.7;
  }

  doCounter(m) {
    this.stats.counters++;
    this.invuln = 0.4;
    this.facing = Math.atan2(m.y - this.y, m.x - this.x);
    this.setState('attack');
    this.atk = { def: LANCE_COUNTER, t: 0, phase: 'windup', hit: true, tick: 0, angle: this.facing };
    this.queued = null;
    this.blockFlash = 0.2;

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
    ctx.translate(this.x, this.y);

    const armor = this.hurtFlash > 0 ? '#d0645a' : '#4b6b78';
    if (dodge) {
      // Zusammengerollt: Umhang umschließt den Körper
      ctx.rotate(this.dodgeDir);
      ctx.scale(1.15, 0.85);
      ctx.fillStyle = this.colors.cape;
      fillCircle(ctx, 0, 0, r * 1.05);
      ctx.fillStyle = armor;
      fillCircle(ctx, r * 0.15, 0, r * 0.6);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.85, this.t * 30, this.t * 30 + 3);
      ctx.stroke();
    } else {
      ctx.rotate(this.facing);
      if (this.state === 'dead') ctx.scale(1.1, 0.6);
      this.drawBody(ctx, armor);
      if (this.state !== 'dead') this.weapon.draw(ctx, this);
    }
    ctx.restore();

    this.drawSlash(ctx);
    if (this.state === 'charge' && this.weapon.drawCharge) this.weapon.drawCharge(ctx, this);
  }

  // Jäger von oben: Füße, Umhang, Rüstung mit Schulterplatten, Helm mit Busch
  drawBody(ctx, armor) {
    const r = this.r;
    const stride = Math.sin(this.walk) * 7 * Math.min(1, this.moveAmt);

    ctx.fillStyle = '#3a2a1e';
    ctx.beginPath();
    ctx.ellipse(stride, -r * 0.42, 6, 4.5, 0, 0, TAU);
    ctx.ellipse(-stride, r * 0.42, 6, 4.5, 0, 0, TAU);
    ctx.fill();

    const sway = Math.sin(this.anim * 3) * 2 + this.moveAmt * 7;
    const flap = Math.sin(this.anim * 6) * 3 * (0.3 + this.moveAmt);
    ctx.fillStyle = this.colors.cape;
    ctx.strokeStyle = this.colors.edge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-2, -r * 0.85);
    ctx.quadraticCurveTo(-r * 1.15 - sway, -r * 1.0, -r * 1.35 - sway, flap);
    ctx.quadraticCurveTo(-r * 1.15 - sway, r * 1.0, -2, r * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = armor;
    ctx.strokeStyle = '#24353d';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.7, r * 0.95, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#8fa3ad';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(-1, s * r * 0.78, r * 0.36, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = '#b7bdc0';
    ctx.strokeStyle = '#555d61';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r * 0.12, 0, r * 0.5, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = this.colors.crest;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, 0);
    ctx.lineTo(r * 0.28, 0);
    ctx.stroke();
    ctx.strokeStyle = '#2b2f33';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(r * 0.12, 0, r * 0.4, -0.6, 0.6);
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  drawProjectiles(ctx) {
    for (const a of this.projectiles) {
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
    ctx.globalAlpha = 0.5 * fade;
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
      ctx.beginPath();
      ctx.arc(0, 0, d.range, start, end, sweep < 0);
      ctx.arc(0, 0, d.range * 0.45, end, start, sweep > 0);
      ctx.closePath();
      ctx.fill();
    } else if (d.kind === 'thrust') {
      ctx.rotate(a.angle);
      const len = this.r + (d.range - this.r) * Math.min(1, prog * 1.6);
      ctx.beginPath();
      ctx.moveTo(this.r, -9);
      ctx.lineTo(len, 0);
      ctx.lineTo(this.r, 9);
      ctx.closePath();
      ctx.fill();
    } else if (d.kind === 'spin') {
      const rot = a.t * 26;
      ctx.beginPath();
      ctx.arc(0, 0, d.range, rot, rot + Math.PI * 1.5);
      ctx.arc(0, 0, d.range * 0.5, rot + Math.PI * 1.5, rot, true);
      ctx.closePath();
      ctx.fill();
    } else if (d.kind === 'smash') {
      ctx.rotate(a.angle);
      fillCircle(ctx, d.range * 0.75, 0, 12 + 22 * prog);
    } else if (d.kind === 'pound') {
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, 0, d.range * (0.3 + 0.7 * prog), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }
}
