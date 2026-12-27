'use strict';
// Allgemeine Monster-Logik. Das Aussehen, die Werte und die Angriffsliste kommen
// aus MONSTER_TYPES (je eine Datei pro Monster in src/monsters/).
//
// Trefferzonen: Je nachdem, von welcher Seite ein Treffer kommt (relativ zur Blickrichtung),
// gilt ein anderer Schadensmultiplikator – z. B. Kopf ×1,5, gepanzerter Rücken ×0,6.
// Monster drehen sich bewusst träge, damit man in ihren Rücken kommen kann –
// dafür haben sie eigene Angriffe nach hinten.

const MONSTER_TYPES = {};
const MONSTER_ORDER = ['grubbel', 'kragmor', 'vexra'];

// Mehrspieler-Skalierung nach Spielerzahl (1–4): mehr Leben, mehr Schaden, kürzere Pausen
const MP_HP_MULT = [1, 1.7, 2.3, 2.9];
function mpScaling(n) {
  n = clamp(n || 1, 1, 4);
  return {
    hp: MP_HP_MULT[n - 1],
    dmg: 1 + 0.1 * (n - 1),
    delay: 1 - 0.07 * (n - 1),
    stagger: 1 + 0.35 * (n - 1),
  };
}

class Monster {
  constructor(typeKey, x, y, players = 1) {
    const T = MONSTER_TYPES[typeKey];
    const sc = mpScaling(players);
    this.type = T;
    this.key = typeKey;
    this.name = T.name;
    this.players = players;
    this.dmgMult = sc.dmg;
    this.delayMult = sc.delay;
    this.staggerMult = sc.stagger;
    this.x = x;
    this.y = y;
    this.r = T.r;
    this.maxHp = Math.round(T.hp * sc.hp);
    this.hp = this.maxHp;
    this.facing = Math.PI / 2;
    this.state = 'intro';
    this.t = 0;
    this.stateDur = 1.6;
    this.enraged = false;
    this.atk = null;
    this.lastAtk = null;
    this.nextAtk = 1.0;
    this.staggerAcc = 0;
    this.staggerThreshold = (T.stagger || 260) * sc.stagger;
    this.freeze = 0;
    this.target = null;      // aktuelles Ziel (Mehrspieler: wechselt je nach Wut auf einzelne Jäger)
    this.aggro = {};
    this.retargetT = 0;
    this.flash = 0;
    this.anim = 0;
    this.walk = 0;
    this.farT = 0;
    this.behindT = 0;
    this.msgCd = 0;
    this.hazards = [];
    this.projectiles = [];
    this.roarPushed = false;
    this.airborne = false;
    this.vis = {};           // typ-eigene Animationsdaten (z. B. Schwanzglieder)
    this.resetPose();
    if (T.init) T.init(this);
  }

  get alive() { return this.state !== 'dead'; }
  get spd() { return this.enraged ? this.type.rageSpeed : 1; }

  resetPose() {
    this.pose = { lift: 0, stretch: 1, swingK: null, swingSide: 1, rear: false, spin: false, air: 0, mouth: 0 };
  }

  setState(s) {
    this.state = s;
    this.t = 0;
  }

  angleTo(p) { return Math.atan2(p.y - this.y, p.x - this.x); }

  turnTo(p, rate, dt, offset = 0) {
    this.facing = rotateTowards(this.facing, this.angleTo(p) + offset, rate * dt);
  }

  // Bewegt das Monster, gibt true zurück, wenn es an eine Wand stößt
  move(dx, dy) {
    const nx = this.x + dx;
    const ny = this.y + dy;
    this.x = clamp(nx, ARENA.wall + this.r, ARENA.w - ARENA.wall - this.r);
    this.y = clamp(ny, ARENA.wall + this.r, ARENA.h - ARENA.wall - this.r);
    const wall = this.x !== nx || this.y !== ny;
    this.lastBump = this.airborne ? null : Arena.collide(this);
    return wall || !!this.lastBump;
  }

  hitPlayer(p, h) {
    const hit = Object.assign({ src: this, counterable: true }, h);
    hit.damage = Math.round(hit.damage * this.dmgMult);
    return p.receiveHit(hit);
  }

  // Zielwahl: wer viel Schaden macht und nah ist, wird bevorzugt – mit etwas Zufall
  updateTarget(dt) {
    const players = Game.players;
    const alive = players.filter((q) => q.alive);
    if (!alive.length) return this.target || players[0];
    this.retargetT -= dt;
    const lost = !this.target || !this.target.alive || !alive.includes(this.target);
    if (lost || (this.retargetT <= 0 && this.state === 'idle')) {
      let best = alive[0];
      let bestScore = -Infinity;
      for (const q of alive) {
        const score = (this.aggro[q.id] || 0) - dist(this.x, this.y, q.x, q.y) * 0.5
          + rand(0, 200) + (q === this.target ? 120 : 0);
        if (score > bestScore) { bestScore = score; best = q; }
      }
      for (const k in this.aggro) this.aggro[k] *= 0.5;
      this.target = best;
      this.retargetT = rand(4, 7);
    }
    return this.target;
  }

  emitEmbers(dt) {
    if (!this.enraged || this.state === 'dead' || Math.random() >= dt * 14) return;
    const a = rand(0, TAU);
    const cols = this.type.emberColors || ['#ff7a2a', '#ffc04a'];
    FX.particles.push({
      x: this.x + Math.cos(a) * this.r * 0.8, y: this.y + Math.sin(a) * this.r * 0.8,
      vx: rand(-20, 20), vy: rand(-70, -30), size: rand(2, 4),
      color: cols[Math.floor(Math.random() * cols.length)], life: 0.7, max: 0.7,
    });
  }

  // ---------------- Trefferzonen ----------------
  partAt(hx, hy) {
    const rel = Math.abs(angleDiff(this.facing, Math.atan2(hy - this.y, hx - this.x))) / DEG;
    const parts = this.type.parts;
    for (const part of parts) if (rel <= part.max) return part;
    return parts[parts.length - 1];
  }

  // Trefferkreise: zusätzliche Zonen (z. B. Schwanzspitze) zuerst, dann der Körper
  hitTargets() {
    if (this.airborne || !this.alive) return [];
    const extra = this.type.extraTargets ? this.type.extraTargets(this) : [];
    return extra.concat([{ x: this.x, y: this.y, r: this.r, part: null }]);
  }

  // ---------------- Update ----------------
  update(dt) {
    if (this.freeze > 0) { this.freeze -= dt; return; }
    const p = this.updateTarget(dt);
    this.anim += dt;
    this.t += dt;
    this.flash -= dt;
    this.msgCd -= dt;
    this.resetPose();
    this.updateHazards(dt);
    this.updateProjectiles(dt);
    if (this.state === 'dead') {
      if (this.type.animate) this.type.animate(this, dt);
      return;
    }

    if (!Game.mp || Net.role !== 'client') this.emitEmbers(dt);

    switch (this.state) {
      case 'intro':
        this.turnTo(p, 2, dt);
        if (this.t >= this.stateDur) this.setState('idle');
        break;
      case 'idle':
        this.updateIdle(dt, p);
        break;
      case 'attack':
        this.atk.t += dt;
        MONSTER_ATTACKS[this.atk.kind].update(this, p, dt, this.atk);
        break;
      case 'stagger':
        if (this.t >= this.stateDur) {
          this.setState('idle');
          this.nextAtk = 0.4;
        }
        break;
      case 'roar':
        this.pose.lift = 0.3 + Math.sin(this.t * 40) * 0.05;
        this.pose.mouth = 1;
        if (!this.roarPushed && this.t > 0.3) {
          this.roarPushed = true;
          FX.shake(0.8);
          FX.ring(this.x, this.y, this.r * 2, '#ff6a3a', 40);
          for (const q of Game.players) {
            if (q.alive && dist(this.x, this.y, q.x, q.y) < 260 && !q.isIframe()) q.push(this.x, this.y, 560);
          }
        }
        if (this.t >= 1.3) {
          this.setState('idle');
          this.nextAtk = 0.3;
        }
        break;
    }
    if (!this.airborne) for (const q of Game.players) this.collideWith(q);
    if (this.type.animate) this.type.animate(this, dt);
  }

  updateIdle(dt, p) {
    if (!p.alive) return;
    const T = this.type;
    const d = dist(this.x, this.y, p.x, p.y);
    const rel = Math.abs(angleDiff(this.facing, this.angleTo(p)));
    this.farT = d > 320 ? this.farT + dt : Math.max(0, this.farT - dt * 2);
    this.behindT = rel > 110 * DEG ? this.behindT + dt : 0;
    // Spieler steht länger im Rücken: schnelle Drehung (kurzes Zeitfenster bleibt)
    const pivot = this.behindT > 1.0 ? 2.5 : 1;
    this.turnTo(p, (this.enraged ? T.turnRage : T.turn) * pivot, dt);
    if (d > 110 + this.r) {
      let sp = T.speed * this.spd;
      if (d > 380) sp *= T.runMult || 1.6;     // weit weg: rennt hinterher
      if (rel > Math.PI / 2) sp *= 0.3;         // Spieler im Rücken: eher drehen als laufen
      this.move(Math.cos(this.facing) * sp * dt, Math.sin(this.facing) * sp * dt);
      this.walk += sp * dt;
      // Fels im Weg: seitlich daran vorbei, auf die Seite des Spielers
      const rock = this.lastBump;
      if (rock) {
        let tx = -(this.y - rock.y);
        let ty = this.x - rock.x;
        if (tx * (p.x - this.x) + ty * (p.y - this.y) < 0) { tx = -tx; ty = -ty; }
        const l = Math.hypot(tx, ty) || 1;
        this.move((tx / l) * sp * 0.8 * dt, (ty / l) * sp * 0.8 * dt);
      }
    }
    this.nextAtk -= dt;
    if (this.nextAtk <= 0) this.chooseAttack(p, d, rel);
  }

  // Wählt per Gewichtung einen passenden Angriff. Ohne passenden Angriff dreht es weiter.
  chooseAttack(p, d, rel) {
    const front = rel < 55 * DEG;
    const rear = rel > 115 * DEG;
    const opts = [];
    for (const e of this.type.attacks) {
      if (e.rageOnly && !this.enraged) continue;
      if (d < (e.minD || 0) || d > (e.maxD || 1e9)) continue;
      if (e.dir === 'front' && !front) continue;
      if (e.dir === 'rear' && !rear) continue;
      let w = e.w;
      if (rear && e.wRear != null) w = e.wRear;
      if (d > 300 && e.wFar != null) w = e.wFar;
      if (this.farT > 2.5 && (e.minD || 0) >= 150) w *= 3;  // Gegen Weglaufen: Distanz schließen
      if (e === this.lastAtk) w *= 0.25;
      if (w > 0) opts.push([e, w]);
    }
    if (!opts.length) return false;
    this.startAttack(pickWeighted(opts), p);
    return true;
  }

  startAttack(e, p) {
    const cfg = Object.assign({}, ATTACK_DEFAULTS[e.kind], e.cfg, this.enraged && e.rage ? e.rage : {});
    this.lastAtk = e;
    this.atk = { kind: e.kind, entry: e, cfg, phase: 'tele', t: 0, hits: [], tele: cfg.tele / this.spd };
    MONSTER_ATTACKS[e.kind].start(this, p, this.atk);
    this.setState('attack');
    this.farT = 0;
    if (cfg.unblockable) {
      FX.number(this.x, this.y - this.r - 34, 'Nicht blockbar!', '#d9a0ff', 20);
      Sound.play('warn');
    } else {
      Sound.play('tell');
    }
  }

  endAttack() {
    const T = this.type;
    const range = this.enraged ? T.rageDelay : T.delay;
    this.atk = null;
    this.airborne = false;
    this.setState('idle');
    this.nextAtk = rand(range[0], range[1]) * this.delayMult;
  }

  // ---------------- Gefahrenzonen & Geschosse ----------------
  updateHazards(dt) {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      if (h.done) {
        h.vis -= dt;
        if (h.vis <= 0) this.hazards.splice(i, 1);
        continue;
      }
      h.t += dt;
      if (h.t < h.fuse) continue;

      if (h.kind === 'circle') {
        this.hazards.splice(i, 1);
        FX.burst(h.x, h.y, '#ff8a3a', 22, 320, 4, 0.5);
        FX.burst(h.x, h.y, '#5a4a3a', 12, 200, 5, 0.6);
        FX.shake(0.25);
        Sound.play('boom', 0.25);
        Arena.damageCircle(h.x, h.y, h.r, 1);
        for (const p of Game.players) {
          if (p.alive && dist(h.x, h.y, p.x, p.y) <= h.r + p.r * 0.5) {
            this.hitPlayer(p, { damage: h.dmg, x: h.x, y: h.y, kb: h.kb, counterable: false });
          }
        }
      } else if (h.kind === 'line') {
        h.done = true;
        h.vis = 0.22;
        const ex = h.x + Math.cos(h.ang) * h.len;
        const ey = h.y + Math.sin(h.ang) * h.len;
        FX.shake(0.3);
        Sound.play('zap');
        for (let k = 0; k < 6; k++) {
          const f = Math.random();
          FX.burst(lerp(h.x, ex, f), lerp(h.y, ey, f), '#bff3ff', 3, 160, 3, 0.3);
        }
        Arena.damageSegment(h.x, h.y, ex, ey, h.w, 1);
        for (const p of Game.players) {
          const q = closestOnSegment(p.x, p.y, h.x, h.y, ex, ey);
          if (p.alive && dist(q.x, q.y, p.x, p.y) <= h.w / 2 + p.r * 0.6) {
            this.hitPlayer(p, { damage: h.dmg, x: q.x, y: q.y, kb: h.kb, counterable: false, unblockable: h.unblockable });
          }
        }
      }
    }
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const b = this.projectiles[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      let remove = b.life <= 0;
      if (b.x < ARENA.wall || b.x > ARENA.w - ARENA.wall || b.y < ARENA.wall || b.y > ARENA.h - ARENA.wall) {
        FX.burst(b.x, b.y, b.color, 6, 120, 3, 0.3);
        remove = true;
      }
      const rock = remove ? null : Arena.blockProjectile(b.x, b.y, b.r);
      if (rock) {
        FX.burst(b.x, b.y, b.color, 8, 150, 3, 0.3);
        Arena.damageRock(rock, 0.5);
        remove = true;
      }
      for (const p of Game.players) {
        if (remove || !p.alive || dist(b.x, b.y, p.x, p.y) >= b.r + p.r) continue;
        const sp = Math.hypot(b.vx, b.vy) || 1;
        const res = this.hitPlayer(p, {
          damage: b.dmg, x: b.x - (b.vx / sp) * 20, y: b.y - (b.vy / sp) * 20,
          kb: b.kb, counterable: false,
        });
        if (res !== 'dodged') {
          FX.burst(b.x, b.y, b.color, 10, 180, 3, 0.35);
          remove = true;
        }
      }
      if (remove) this.projectiles.splice(i, 1);
    }
  }

  collideWith(p) {
    if (!p.alive || !this.alive) return;
    const d = dist(this.x, this.y, p.x, p.y);
    const min = this.r + p.r;
    if (d < min) {
      const nx = d > 0.01 ? (p.x - this.x) / d : 1;
      const ny = d > 0.01 ? (p.y - this.y) / d : 0;
      p.x = this.x + nx * min;
      p.y = this.y + ny * min;
      p.clampArena();
      Arena.collide(p);
      // Spieler steckt an der Wand fest: dann weicht stattdessen das Monster zurück
      const d2 = dist(this.x, this.y, p.x, p.y);
      if (d2 < min - 0.5) {
        const mx = d2 > 0.01 ? (this.x - p.x) / d2 : -nx;
        const my = d2 > 0.01 ? (this.y - p.y) / d2 : -ny;
        this.move(mx * (min - d2), my * (min - d2));
      }
    }
  }

  // ---------------- Schaden ----------------
  // info: { x, y (Trefferpunkt), part (optional), stagger, staggerMult, big }
  // Rückgabe: { dmg, part, weak, tough } oder null
  takeDamage(base, info) {
    if (!this.alive) return null;
    const part = info.part || this.partAt(info.x, info.y);
    const dmg = Math.max(1, Math.round(base * part.mult));
    const weak = part.mult > 1.05;
    const tough = part.mult < 0.95;
    this.hp = Math.max(0, this.hp - dmg);
    this.flash = 0.09;
    const by = info.by;
    if (by) {
      by.stats.damage += dmg;
      by.stats.maxHit = Math.max(by.stats.maxHit, dmg);
      if (weak) by.stats.weakHits++;
      this.aggro[by.id] = (this.aggro[by.id] || 0) + dmg;
    }

    let color = '#ffffff';
    let size = 24;
    if (weak) { color = '#ff9a3a'; size = 28; }
    if (tough) { color = '#9aa6b2'; size = 20; }
    if (info.big) { color = weak ? '#ff7a1a' : '#ffb347'; size += 8; }
    FX.number(info.x, info.y - 10, weak ? dmg + '!' : dmg, color, size);
    if (this.msgCd <= 0 && (weak || tough)) {
      FX.number(info.x, info.y - 40, weak ? 'Schwachstelle!' : 'Gepanzert', weak ? '#ffb070' : '#aab4bd', 15);
      this.msgCd = 2.5;
    }

    if (this.hp <= 0) {
      this.die();
      return { dmg, part, weak, tough };
    }
    if (!this.enraged && this.hp <= this.maxHp / 2) {
      this.startEnrage();
      return { dmg, part, weak, tough };
    }
    this.staggerAcc += info.stagger != null ? info.stagger : dmg * (info.staggerMult || 1);
    if (this.staggerAcc >= this.staggerThreshold) {
      this.staggerAcc = 0;
      this.staggerThreshold += 80 * this.staggerMult;
      this.stagger(1.6, `${this.name} taumelt!`);
    }
    return { dmg, part, weak, tough };
  }

  interrupt(dur) {
    if (!this.alive) return;
    this.atk = null;
    this.airborne = false;
    this.setState('stagger');
    this.stateDur = dur;
  }

  stagger(dur, text) {
    this.interrupt(dur);
    if (text) FX.number(this.x, this.y - this.r - 30, text, '#ffe27a', 24);
  }

  startEnrage() {
    this.enraged = true;
    this.atk = null;
    this.airborne = false;
    this.roarPushed = false;
    this.setState('roar');
    FX.banner(`${this.name} wird wütend!`, '#ff5a33', 2.0, 'Seine Angriffe werden schneller und heftiger');
    FX.screenFlash('rgba(255,60,20,0.25)', 0.4);
    FX.shake(0.5);
    Sound.play('roar');
  }

  die() {
    this.atk = null;
    this.airborne = false;
    this.hazards = [];
    this.projectiles = [];
    this.setState('dead');
    FX.banner(`${this.name} wurde bezwungen!`, '#ffe27a', 2.4);
    hitStopOn(0.35, this);
    FX.shake(1);
    FX.burst(this.x, this.y, '#c0392b', 40, 380, 5, 0.8);
    FX.burst(this.x, this.y, '#ffd84a', 30, 300, 4, 0.7);
    Sound.play('roar');
  }

  // ---------------- Zeichnen ----------------
  drawGround(ctx) {
    for (const h of this.hazards) {
      TELE_UNB = !!h.unblockable;
      if (h.kind === 'circle') drawTeleCircle(ctx, h.x, h.y, h.r, h.t / h.fuse);
      else if (h.kind === 'line') {
        if (h.done) {
          drawLightning(ctx, h.x, h.y, h.x + Math.cos(h.ang) * h.len, h.y + Math.sin(h.ang) * h.len, h.vis / 0.22);
        } else {
          drawTeleRect(ctx, h.x, h.y, h.ang, h.len, h.w, h.t / h.fuse, false);
        }
      }
    }
    TELE_UNB = !!(this.atk && this.atk.cfg.unblockable);
    if (this.atk) MONSTER_ATTACKS[this.atk.kind].drawGround(ctx, this, this.atk);
    TELE_UNB = false;
  }

  drawAir(ctx) {
    // Fallende Brocken
    for (const h of this.hazards) {
      if (h.kind !== 'circle') continue;
      const remain = h.fuse - h.t;
      if (remain > 0.45) continue;
      const y = h.y - (remain / 0.45) * 320;
      ctx.fillStyle = 'rgba(255,140,60,0.35)';
      fillCircle(ctx, h.x, y, 26);
      ctx.fillStyle = '#4a3428';
      fillCircle(ctx, h.x, y, 17);
      ctx.fillStyle = '#ff8a3a';
      fillCircle(ctx, h.x - 4, y - 4, 7);
    }
    // Geschosse
    for (const b of this.projectiles) {
      if (b.style === 'spark') {
        ctx.fillStyle = 'rgba(127,220,255,0.35)';
        fillCircle(ctx, b.x, b.y, b.r * 1.9);
        ctx.fillStyle = b.color;
        fillCircle(ctx, b.x, b.y, b.r);
        ctx.fillStyle = '#ffffff';
        fillCircle(ctx, b.x, b.y, b.r * 0.45);
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        fillCircle(ctx, b.x + 4, b.y + 10, b.r * 0.9);
        ctx.fillStyle = b.color;
        fillCircle(ctx, b.x, b.y, b.r);
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        fillCircle(ctx, b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.4);
      }
    }
  }

  draw(ctx) {
    const P = this.pose;
    const air = P.air;
    const shrink = 1 - Math.min(0.5, air / 300) - P.lift * 0.15;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(this.x, this.y + this.r * 0.45, this.r * 1.2 * shrink, this.r * 0.62 * shrink, 0, 0, TAU);
    ctx.fill();

    // Lila Aura: nicht blockbarer Angriff wird vorbereitet
    if (this.atk && this.atk.cfg.unblockable && this.atk.phase === 'tele') {
      const k = this.atk.t / this.atk.tele;
      ctx.strokeStyle = `rgba(200,120,255,${0.4 + 0.4 * Math.sin(this.anim * 30)})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(this.x, this.y - P.lift * 20, this.r * (1.25 + 0.25 * k), 0, TAU);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(this.x, this.y - air - P.lift * 20);
    if (this.state === 'dead') ctx.globalAlpha = Math.max(0.3, 1 - this.t / 1.5);
    const s = 1 + P.lift * 0.1 + air / 900;
    ctx.scale(s, s);
    this.type.draw(ctx, this);
    ctx.restore();

    if (this.state === 'stagger') {
      ctx.fillStyle = '#ffe27a';
      for (let i = 0; i < 3; i++) {
        const ang = this.anim * 5 + (i * TAU) / 3;
        const sx = this.x + Math.cos(ang) * 30;
        const sy = this.y - this.r - 18 + Math.sin(ang) * 8;
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const a1 = -Math.PI / 2 + (k * TAU) / 5;
          const a2 = a1 + TAU / 10;
          ctx.lineTo(sx + Math.cos(a1) * 7, sy + Math.sin(a1) * 7);
          ctx.lineTo(sx + Math.cos(a2) * 3, sy + Math.sin(a2) * 3);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

// Hilfen für die Zeichenfunktionen der Monster
function monsterColors(m, normal, rage) {
  if (m.flash > 0) {
    const white = {};
    for (const k in normal) white[k] = '#ffffff';
    return white;
  }
  return m.enraged ? rage : normal;
}

function fillEllipse(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  ctx.fill();
}
