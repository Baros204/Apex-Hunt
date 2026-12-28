'use strict';
// Allgemeine Monster-Logik. Das Aussehen, die Werte und die Angriffsliste kommen
// aus MONSTER_TYPES (je eine Datei pro Monster in src/monsters/).
//
// Trefferzonen: Je nachdem, von welcher Seite ein Treffer kommt (relativ zur Blickrichtung),
// gilt ein anderer Schadensmultiplikator – z. B. Kopf ×1,5, gepanzerter Rücken ×0,6.
// Monster drehen sich bewusst träge, damit man in ihren Rücken kommen kann –
// dafür haben sie eigene Angriffe nach hinten.
//
// Bruchteile (type.breaks): Körperteile, die nach genug Schaden an ihrer Trefferzone zerbrechen.
//   { key, name, part: 'Name der Trefferzone', hp, text,
//     disable: ['Angriffsname', …],                       – Angriff fällt weg
//     mods: { 'Angriffsname': { dmg: 0.6, radius: 0.8 } }, – Zahlenwerte des Angriffs × Faktor
//     partMult: { 'Trefferzone': 1.2 } }                    – Trefferzone wird verwundbarer
// Das Aussehen fragt m.broken[key] ab.
//
// Phasen (type.phases, optional): ab einem Lebensanteil wechselt das Monster in die nächste Phase.
//   [{ at: 0.66, text: 'Banner', sub: 'Untertitel' }, …]  – m.phase startet bei 1.
//   Angriffe mit { phase: 2 } gibt es erst ab Phase 2. Die Wut bei 50 % gibt es zusätzlich.
//   { cd: 25 } = Abklingzeit in Sekunden; { priority: true } = sobald bereit, kommt er als Nächstes.
//
// Kampfverhalten (alles optional):
//   chains: [{ after: 'Angriff', then: 'Angriff', p: 0.3, rage: 0.5, phase: 2 }, …]
//     – setzt nach 'after' mit Wahrscheinlichkeit p (wütend: rage) direkt nach. Nach einer Kette ist die Lücke länger.
//   counter: 'Angriff'  – Befreiungsschlag, wenn es zu lange am Stück getroffen wird, und nach dem Aufstehen
//   hop: ['Angriff', …] – springt zurück, wenn jemand lange an der Flanke klebt, und setzt damit nach
//   feint: 0.2          – Anteil der Hiebe, Stampfer und Anstürme, die verzögert kommen
//
// Schwierigkeit (type.difficulty): Stufe aus DIFFICULTIES – Platz nach oben für spätere Monster.

const MONSTER_TYPES = {};
const MONSTER_ORDER = ['grubbel', 'kullo', 'kragmor', 'dorna', 'vexra', 'umbra', 'skarn', 'zorgath'];

const DIFFICULTIES = [
  null,
  { name: 'Leicht', color: '#8fd36a' },
  { name: 'Mittel', color: '#f0b23c' },
  { name: 'Schwer', color: '#ff5a3a' },
  { name: 'Sehr schwer', color: '#e0306a' },
  { name: 'Extrem', color: '#b04aff' },
  { name: 'Legendär', color: '#ffd84a' },
];
const DIFF_MAX = DIFFICULTIES.length - 1;
const diffInfo = (T) => DIFFICULTIES[clamp(T.difficulty || 1, 1, DIFF_MAX)];

// Mehrspieler-Skalierung nach Spielerzahl (1–4): mehr Leben, mehr Schaden, kürzere Pausen
// Ausgleich dafür, dass Kombos, Finisher und liegende Monster mehr Schaden zulassen
const MONSTER_HP = 1.1;
// Reaktionen aufs Spielerverhalten (Zeiten in Sekunden)
const REACT = {
  pressure: 0.075,       // Anteil des Lebens, der in kurzer Zeit weg sein muss → Befreiungsschlag
  pressureDecay: 0.012,  // so viel davon vergisst es pro Sekunde
  counterCd: 13,
  flankTime: 1.7,        // so lange an der Flanke kleben → Absetzen
  hopCd: 10,
  punishCd: 9,           // Heilen/Wetzen bestrafen (ab 'Schwer')
  punishChance: 0.6,
  blocks: 3,             // so viele Blocks hintereinander → nicht blockbare Angriffe bevorzugt
};
const HOP = { kind: 'hop', name: 'Absetzen', cfg: { tele: 0.22 } };
const CHAIN_MAX = [2, 3];      // Angriffe pro Kette: normal / wütend
const FEINT_KINDS = ['cone', 'stomp', 'charge'];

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
    this.maxHp = Math.round(T.hp * MONSTER_HP * sc.hp);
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
    this.down = null;        // liegt am Boden: 'ko' (betäubt) | 'trip' (gestürzt)
    this.koAcc = 0;          // Betäubung durch stumpfe Kopftreffer
    this.koMax = (T.stagger || 260) * 0.95 * sc.stagger;
    this.legAcc = 0;         // Schaden an den Beinen (Seiten des Körpers)
    this.legMax = (T.stagger || 260) * 1.5 * sc.stagger;
    this.chainN = 1;         // Stelle in der laufenden Angriffskette
    this.pressure = 0;       // zuletzt eingesteckter Schaden (klingt ab)
    this.flankT = 0;
    this.blockN = 0;         // Blocks in Folge
    this.counterCd = 0;
    this.hopCd = 4;
    this.punishCd = 0;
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
    this.broken = {};        // zerbrochene Teile (key → true)
    this.breakDmg = {};      // angesammelter Schaden je Bruchteil
    this.breakHpMult = sc.hp;
    this.lastWeak = null;    // Mehrspieler: letzter Schwachstellen-Treffer (für die Jägerresonanz)
    this.resonanceCd = 0;
    this.fatigue = 0;        // steigt mit jedem Angriff und beim Hinterherrennen; voll = erschöpft
    this.phase = 1;          // Kampfphase (nur Monster mit type.phases)
    this.hidden = false;     // eingegraben: unverwundbar, wird als Erdhügel gezeichnet
    this.cdT = {};           // Abklingzeiten einzelner Angriffe (Angriffsname → bereit ab m.anim)
    this.status = null;      // Zustand durch die Arena: { kind: 'frozen'|'rooted'|'burn'|'buried', t }
    this.resetPose();
    if (T.init) T.init(this);
  }

  get alive() { return this.state !== 'dead'; }
  get spd() { return this.enraged ? this.type.rageSpeed : 1; }

  resetPose() {
    this.pose = { lift: 0, stretch: 1, swingK: null, swingSide: 1, rear: false, spin: false, air: 0, mouth: 0, ball: 0 };
  }

  setState(s) {
    if (s !== 'stagger') this.down = null;
    this.state = s;
    this.t = 0;
  }

  angleTo(p) { return Math.atan2(p.y - this.y, p.x - this.x); }

  turnTo(p, rate, dt, offset = 0) {
    this.facing = rotateTowards(this.facing, this.angleTo(p) + offset, rate * dt);
  }

  // Bewegt das Monster, gibt true zurück, wenn es an eine Wand stößt
  move(dx, dy) {
    if (!this.airborne) {
      const k = Arena.speedMult(this.x, this.y);   // Schlamm bremst auch das Monster
      dx *= k;
      dy *= k;
    }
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
    const res = p.receiveHit(hit);
    if (res === 'blocked') this.blockN++;
    else if (res === 'hit') this.blockN = 0;
    return res;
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
    if (!this.enraged || this.hidden || this.state === 'dead' || Math.random() >= dt * 14) return;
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

  // Schadensmultiplikator einer Trefferzone – zerbrochene Teile können ihn ändern
  partMult(part) {
    let mult = part.mult;
    for (const b of this.type.breaks || []) {
      if (this.broken[b.key] && b.partMult && b.partMult[part.name] != null) mult = b.partMult[part.name];
    }
    return mult;
  }

  // Verschleiß eines Bruchteils 0..1 – nur fürs Aussehen (Risse, abgesplitterte Spitzen)
  wear(key) {
    if (this.broken[key]) return 0;
    const b = (this.type.breaks || []).find((x) => x.key === key);
    return b ? clamp((this.breakDmg[key] || 0) / (b.hp * (this.breakHpMult || 1)), 0, 1) : 0;
  }

  isDisabled(name) {
    return (this.type.breaks || []).some((b) => this.broken[b.key] && b.disable && b.disable.includes(name));
  }

  // Schaden an Bruchteilen sammeln; gibt das gerade zerbrochene Teil zurück
  damageBreaks(part, dmg, by) {
    for (const b of this.type.breaks || []) {
      if (this.broken[b.key] || b.part !== part.name) continue;
      this.breakDmg[b.key] = (this.breakDmg[b.key] || 0) + dmg;
      if (this.breakDmg[b.key] >= b.hp * this.breakHpMult) {
        this.broken[b.key] = true;
        if (by) by.stats.breaks = (by.stats.breaks || 0) + 1;
        return b;
      }
    }
    return null;
  }

  // Jägerresonanz: zwei verschiedene Jäger treffen fast gleichzeitig eine Schwachstelle,
  // während das Monster taumelt oder erschöpft ist. Selten (enges Zeitfenster, nur in einer
  // Öffnung, 2 Minuten Abklingzeit), dafür heftig.
  checkResonance(by, x, y) {
    const lw = this.lastWeak;
    this.lastWeak = { id: by.id, t: Game.time };
    const opening = this.state === 'stagger' || this.state === 'tired';
    if (!opening || !lw || lw.id === by.id || Game.time - lw.t > 0.2 || this.resonanceCd > 0 || !this.alive) return false;
    this.resonanceCd = 120;
    this.lastWeak = null;
    const bonus = Math.round(this.maxHp * 0.06);
    this.hp = Math.max(0, this.hp - bonus);
    for (const q of Game.players) if (q.id === by.id || q.id === lw.id) q.stats.resonance++;
    by.stats.damage += bonus;
    FX.banner('JÄGERRESONANZ!', '#ffe27a', 2.2, 'Zwei Schwachstellen-Treffer im selben Augenblick');
    FX.number(x, y - 30, bonus + '!!', '#ffe27a', 40);
    FX.ring(this.x, this.y, this.r * 2.2, '#ffe27a', 50);
    FX.burst(x, y, '#fff4c0', 40, 420, 5, 0.8);
    FX.screenFlash('rgba(255,230,140,0.3)', 0.35);
    FX.shake(0.9);
    Sound.play('counter');
    Sound.play('crit');
    if (this.hp <= 0) { this.die(); return true; }
    this.staggerAcc = 0;
    this.stagger(3, `${this.name} wird niedergeworfen!`);
    return true;
  }

  breakFx(b, x, y) {
    FX.banner(b.text || `${b.name} zerbrochen!`, '#8fe0ff', 1.8, b.effectText || '');
    FX.burst(x, y, '#e8dcc0', 26, 360, 5, 0.7);
    FX.burst(x, y, this.type.dust || '#c9a97a', 18, 260, 4, 0.6);
    FX.shake(0.6);
    Sound.play('crumble');
    Sound.play('roar');
  }

  // Trefferkreise: zusätzliche Zonen (z. B. Schwanzspitze) zuerst, dann der Körper
  hitTargets() {
    if (this.airborne || this.hidden || !this.alive) return [];
    const extra = this.type.extraTargets ? this.type.extraTargets(this) : [];
    return extra.concat([{ x: this.x, y: this.y, r: this.r, part: null }]);
  }

  // ---------------- Update ----------------
  update(dt) {
    this.resonanceCd -= dt;
    if (this.status && (this.status.t -= dt) <= 0) this.status = null;
    if (this.freeze > 0) { this.freeze -= dt; return; }
    const p = this.updateTarget(dt);
    this.anim += dt;
    this.t += dt;
    this.flash -= dt;
    this.msgCd -= dt;
    this.counterCd -= dt;
    this.hopCd -= dt;
    this.punishCd -= dt;
    this.pressure = Math.max(0, this.pressure - this.maxHp * REACT.pressureDecay * dt);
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
        // verzögerter Schlag: hält in der Ausholbewegung kurz inne
        if (this.atk.hold > 0 && this.atk.phase === 'tele' && this.atk.t >= this.atk.holdAt) this.atk.hold -= dt;
        else this.atk.t += dt;
        MONSTER_ATTACKS[this.atk.kind].update(this, p, dt, this.atk);
        break;
      case 'tired':
        // erschöpft: schnauft auf der Stelle, dreht sich nur langsam
        this.pose.lift = 0.12 + Math.sin(this.t * 7) * 0.08;
        this.pose.mouth = 0.6;
        this.turnTo(p, 0.6, dt);
        if (Math.random() < dt * 5) FX.burst(this.x + Math.cos(this.facing) * this.r, this.y + Math.sin(this.facing) * this.r, '#cfe8ff', 1, 60, 3, 0.5);
        if (this.t >= this.stateDur) {
          this.setState('idle');
          this.nextAtk = 0.3;
        }
        break;
      case 'stagger':
        if (this.t >= this.stateDur) {
          const wasDown = this.down;
          this.pressure = 0;
          this.setState('idle');
          this.nextAtk = 0.4;
          // schwere Monster schlagen beim Aufstehen um sich
          if (wasDown && this.type.difficulty >= 3) this.tryCounter(p, dist(this.x, this.y, p.x, p.y));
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
    if (!this.airborne && !this.hidden) for (const q of Game.players) this.collideWith(q);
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
      if (d > 380) {
        sp *= T.runMult || 1.6;                 // weit weg: rennt hinterher …
        this.fatigue += dt * 6;                 // … und wird davon müde
      }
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
    if (this.react(dt, p, d, rel)) return;
    if (this.nextAtk <= 0) this.chooseAttack(p, d, rel);
  }

  // ---------------- Reaktionen & Ketten ----------------
  react(dt, p, d, rel) {
    const T = this.type;
    // zu lange ungestraft draufgehauen
    if (this.pressure > this.maxHp * REACT.pressure && this.tryCounter(p, d)) return true;
    // klebt an der Flanke
    const flank = d < this.r + 130 && rel > 50 * DEG && rel < 135 * DEG;
    this.flankT = flank ? this.flankT + dt : Math.max(0, this.flankT - dt);
    if (T.hop && this.flankT > REACT.flankTime && this.hopCd <= 0) {
      this.flankT = 0;
      this.hopCd = REACT.hopCd;
      this.startAttack(HOP, p);
      return true;
    }
    // heilt oder wetzt in Sichtweite: schneller Angriff auf Distanz
    if (T.difficulty >= 3 && this.punishCd <= 0 && (p.state === 'drink' || p.state === 'whet') && p.t > 0.2) {
      this.punishCd = REACT.punishCd;
      if (Math.random() < REACT.punishChance) {
        const e = T.attacks.filter((x) => (x.minD || 0) >= 100 && !x.cd && x.cfg.tele <= 0.8 && this.usable(x, d, rel));
        if (e.length) { this.startAttack(e[Math.floor(Math.random() * e.length)], p); return true; }
      }
    }
    return false;
  }

  tryCounter(p, d) {
    const e = this.type.attacks.find((x) => x.name === this.type.counter);
    if (!e || this.counterCd > 0 || this.isDisabled(e.name) || d > (e.maxD || 1e9)) return false;
    this.counterCd = REACT.counterCd;
    this.pressure = 0;
    this.startAttack(e, p);
    return true;
  }

  // Passt ein Angriff gerade? (etwas großzügiger als chooseAttack, weil beim Ausholen noch gezielt wird)
  usable(e, d, rel) {
    if ((e.rageOnly && !this.enraged) || (e.phase && this.phase < e.phase) || this.isDisabled(e.name)) return false;
    if (e.cd && this.anim < (this.cdT[e.name] || 0)) return false;
    if (d < (e.minD || 0) || d > (e.maxD || 1e9) + 30) return false;
    if (e.dir === 'front' && rel > 75 * DEG) return false;
    if (e.dir === 'rear' && rel < 100 * DEG) return false;
    return true;
  }

  chainsAfter(name) {
    return (this.type.chains || []).filter((c) => c.after === name && (!c.phase || this.phase >= c.phase));
  }

  // Nach einem Angriff direkt nachsetzen; false = nichts passt, Kette endet
  continueChain(a) {
    const p = this.target;
    if (!a || !a.chain || !p || !p.alive) return false;
    const d = dist(this.x, this.y, p.x, p.y);
    const rel = Math.abs(angleDiff(this.facing, this.angleTo(p)));
    const names = a.kind === 'hop' ? this.type.hop : this.chainsAfter(a.name).map((c) => c.then);
    const opts = this.type.attacks.filter((e) => names.includes(e.name) && this.usable(e, d, rel));
    if (!opts.length) return false;
    this.startAttack(opts[Math.floor(Math.random() * opts.length)], p, this.chainN + 1);
    return true;
  }

  // Wählt per Gewichtung einen passenden Angriff. Ohne passenden Angriff dreht es weiter.
  chooseAttack(p, d, rel) {
    const front = rel < 55 * DEG;
    const rear = rel > 115 * DEG;
    const opts = [];
    for (const e of this.type.attacks) {
      if (e.rageOnly && !this.enraged) continue;
      if (e.phase && this.phase < e.phase) continue;
      if (e.cd && this.anim < (this.cdT[e.name] || 0)) continue;
      if (e.priority) { this.startAttack(e, p); return true; }   // bereit: kommt sofort
      if (this.isDisabled(e.name)) continue;
      if (d < (e.minD || 0) || d > (e.maxD || 1e9)) continue;
      if (e.dir === 'front' && !front) continue;
      if (e.dir === 'rear' && !rear) continue;
      let w = e.w;
      if (rear && e.wRear != null) w = e.wRear;
      if (d > 300 && e.wFar != null) w = e.wFar;
      if (this.farT > 2.5 && (e.minD || 0) >= 150) w *= 3;  // Gegen Weglaufen: Distanz schließen
      if (e === this.lastAtk) w *= 0.25;
      if (this.blockN >= REACT.blocks && e.cfg.unblockable) w *= 4;   // wer nur blockt, bekommt das hier
      if (w > 0) opts.push([e, w]);
    }
    if (!opts.length) return false;
    this.startAttack(pickWeighted(opts), p);
    return true;
  }

  // n = Stelle in einer Angriffskette (1 = einzelner Angriff oder Auftakt)
  startAttack(e, p, n = 1) {
    const cfg = Object.assign({}, ATTACK_DEFAULTS[e.kind], e.cfg, this.enraged && e.rage ? e.rage : {});
    // zerbrochene Teile schwächen Angriffe ab
    for (const b of this.type.breaks || []) {
      const mod = this.broken[b.key] && b.mods && b.mods[e.name];
      if (!mod) continue;
      for (const k in mod) if (typeof cfg[k] === 'number') cfg[k] = k === 'count' ? Math.max(1, Math.round(cfg[k] * mod[k])) : cfg[k] * mod[k];
    }
    // Wird nachgesetzt? Dann kurze Erholung – am Ende einer Kette dafür eine längere
    this.chainN = n;
    let chain = e === HOP;
    if (!chain && n < CHAIN_MAX[this.enraged ? 1 : 0]) {
      const best = Math.max(0, ...this.chainsAfter(e.name).map((c) => (this.enraged ? c.rage : c.p)));
      chain = Math.random() < best;
    }
    if (chain && e !== HOP) cfg.rec *= 0.35;
    else if (n > 1) cfg.rec = cfg.rec * 1.25 + 0.25;
    if (n > 1) cfg.tele = Math.max(Math.min(cfg.tele, 0.4), cfg.tele * 0.8);
    if (cfg.unblockable) this.blockN = 0;
    this.lastAtk = e;
    if (e.cd) this.cdT[e.name] = this.anim + e.cd;
    this.fatigue += (cfg.fatigue || 12) * (this.enraged ? 0.75 : 1);
    this.atk = { kind: e.kind, entry: e, cfg, phase: 'tele', t: 0, hits: [], tele: cfg.tele / this.spd, name: e.name, chain };
    if (this.type.feint && FEINT_KINDS.includes(e.kind) && Math.random() < this.type.feint) {
      this.atk.hold = rand(0.28, 0.45);
      this.atk.holdAt = Math.max(0, Math.min(this.atk.tele * 0.6, this.atk.tele - 0.34));   // vor dem Funkeln
    }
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
    const done = this.atk;
    this.atk = null;
    this.airborne = false;
    this.hidden = false;
    if (this.fatigue < (T.fatigueMax || 100) && this.continueChain(done)) return;
    this.setState('idle');
    this.nextAtk = rand(range[0], range[1]) * this.delayMult;
    if (this.fatigue >= (T.fatigueMax || 100)) this.tire();
  }

  // Erschöpfung: kurze Pause, in der das Monster leichter ins Taumeln gerät
  tire() {
    this.fatigue = 0;
    this.setState('tired');
    this.stateDur = this.type.tiredTime || 3.5;
    FX.number(this.x, this.y - this.r - 30, `${this.name} ist erschöpft!`, '#bfe6ff', 22);
    Sound.play('tell');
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
      if (h.kind === 'pool') {
        // Giftlache: bleibt eine Weile liegen und vergiftet, wer hineintritt
        if (h.t >= h.life) { this.hazards.splice(i, 1); continue; }
        for (const p of Game.players) {
          if (p.alive && !p.isIframe() && dist(h.x, h.y, p.x, p.y) <= h.r + p.r * 0.3) p.addPoison(h.poison, false);
        }
        continue;
      }
      if (h.t < h.fuse) continue;

      if (h.kind === 'wave') {
        // Schattenwelle: Ring wächst nach außen, trifft jeden einmal
        const R = (h.t - h.fuse) * h.speed;
        if (R > h.maxR) { this.hazards.splice(i, 1); continue; }
        for (const p of Game.players) {
          if (!p.alive || h.hit.includes(p.id)) continue;
          if (Math.abs(dist(h.x, h.y, p.x, p.y) - R) > h.w / 2 + p.r * 0.5) continue;
          h.hit.push(p.id);
          const a = Math.atan2(p.y - h.y, p.x - h.x);
          this.hitPlayer(p, { damage: h.dmg, x: p.x - Math.cos(a) * 20, y: p.y - Math.sin(a) * 20, kb: h.kb, counterable: false, unblockable: h.unblockable });
        }
        continue;
      }
      if (h.kind === 'circle') {
        if (h.style === 'thorn') {
          // Dornen bleiben kurz sichtbar stehen
          h.done = true;
          h.vis = 0.55;
          FX.burst(h.x, h.y, '#9acb5a', 8, 200, 3, 0.35);
          FX.burst(h.x, h.y, '#5a4a3a', 6, 140, 4, 0.4);
          Sound.play('vine');
        } else {
          this.hazards.splice(i, 1);
          FX.burst(h.x, h.y, h.style === 'void' ? '#c77dff' : '#ff8a3a', 22, 320, 4, 0.5);
          FX.burst(h.x, h.y, '#5a4a3a', 12, 200, 5, 0.6);
          Sound.play('boom', 0.25);
        }
        FX.shake(h.style === 'thorn' ? 0.1 : 0.25);
        Arena.damageCircle(h.x, h.y, h.r, 1);
        for (const p of Game.players) {
          if (p.alive && dist(h.x, h.y, p.x, p.y) <= h.r + p.r * 0.5) {
            this.hitPlayer(p, { damage: h.dmg, x: h.x, y: h.y, kb: h.kb, counterable: false, unblockable: h.unblockable });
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
      if (b.boomerang) {
        // Mondsichel: fliegt hinaus, wird langsamer und kehrt zum Monster zurück
        b.age = (b.age || 0) + dt;
        const sp = b.speed;
        if (b.age < b.out) {
          const k = 1 - (b.age / b.out) * 0.7;
          const l = Math.hypot(b.vx, b.vy) || 1;
          b.vx = (b.vx / l) * sp * k;
          b.vy = (b.vy / l) * sp * k;
        } else {
          const a = Math.atan2(this.y - b.y, this.x - b.x);
          const k = Math.min(1.2, 0.15 + (b.age - b.out) * 1.6);
          b.vx = lerp(b.vx, Math.cos(a) * sp * k, Math.min(1, dt * 6));
          b.vy = lerp(b.vy, Math.sin(a) * sp * k, Math.min(1, dt * 6));
          if (dist(b.x, b.y, this.x, this.y) < this.r) { this.projectiles.splice(i, 1); continue; }
        }
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      let remove = b.life <= 0;
      if (b.x < ARENA.wall || b.x > ARENA.w - ARENA.wall || b.y < ARENA.wall || b.y > ARENA.h - ARENA.wall) {
        if (b.boomerang && b.age < b.out) {
          b.age = b.out;                 // prallt an der Wand ab und kommt sofort zurück
          b.x = clamp(b.x, ARENA.wall + 1, ARENA.w - ARENA.wall - 1);
          b.y = clamp(b.y, ARENA.wall + 1, ARENA.h - ARENA.wall - 1);
        } else if (!b.boomerang) {
          FX.burst(b.x, b.y, b.color, 6, 120, 3, 0.3);
          remove = true;
        }
      }
      const rock = remove || b.boomerang ? null : Arena.blockProjectile(b.x, b.y, b.r);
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
          kb: b.kb, counterable: false, poison: b.poison,
        });
        if (res !== 'dodged') {
          FX.burst(b.x, b.y, b.color, 10, 180, 3, 0.35);
          remove = true;
        }
      }
      if (remove) {
        this.projectiles.splice(i, 1);
        if (b.pool) this.addPool(b.x, b.y, b.pool, b.poison || 3);
      }
    }
  }

  addPool(x, y, r, poison) {
    // höchstens 5 Lachen gleichzeitig – die älteste verschwindet
    const pools = this.hazards.filter((h) => h.kind === 'pool');
    if (pools.length >= 5) this.hazards.splice(this.hazards.indexOf(pools[0]), 1);
    this.hazards.push({
      kind: 'pool', t: 0, life: 5.5, r, poison,
      x: clamp(x, ARENA.wall + r, ARENA.w - ARENA.wall - r),
      y: clamp(y, ARENA.wall + r, ARENA.h - ARENA.wall - r),
    });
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
    // Schutzhaltung (z. B. Igelstellung): kaum Schaden, aber jeder Treffer zählt
    if (this.atk && this.atk.guard) {
      base *= this.atk.cfg.guard;
      this.atk.struck = (this.atk.struck || 0) + 1;
      if (this.msgCd <= 0) { FX.number(info.x, info.y - 40, 'Prallt ab!', '#aab4bd', 15); this.msgCd = 1.2; }
    }
    const part = info.part || this.partAt(info.x, info.y);
    const mult = this.partMult(part);
    const dmg = Math.max(1, Math.round(base * mult));
    const weak = mult > 1.05;
    const tough = mult < 0.95;
    this.hp = Math.max(0, this.hp - dmg);
    this.flash = 0.09;
    const by = info.by;
    if (by && !this.down) this.pressure += dmg;
    if (by) {
      by.stats.damage += dmg;
      by.stats.maxHit = Math.max(by.stats.maxHit, dmg);
      if (weak) by.stats.weakHits++;
      this.aggro[by.id] = (this.aggro[by.id] || 0) + dmg;
    }
    if (weak && by && Game.mp && this.checkResonance(by, info.x, info.y)) return { dmg, part, weak, tough };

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
    // Reihenfolge: Bruch-Effekt → Phasenwechsel / Wut (brüllt) → sonst Taumeln durch den Bruch
    const broke = this.damageBreaks(part, dmg, by);
    if (broke) this.breakFx(broke, info.x, info.y);
    const ph = this.type.phases && this.type.phases[this.phase - 1];
    if (ph && this.hp <= this.maxHp * ph.at) {
      this.startPhase(ph);
      return { dmg, part, weak, tough, broke };
    }
    if (!this.enraged && this.hp <= this.maxHp / 2) {
      this.startEnrage();
      return { dmg, part, weak, tough, broke };
    }
    if (broke) {
      this.stagger(1.5, '');
      return { dmg, part, weak, tough, broke };
    }
    if (this.down) return { dmg, part, weak, tough };       // liegt schon: nichts weiter ansammeln
    if (this.checkTopple(part, dmg, info)) return { dmg, part, weak, tough };
    this.staggerAcc += (info.stagger != null ? info.stagger : dmg * (info.staggerMult || 1)) * (this.state === 'tired' ? 1.6 : 1);
    if (this.staggerAcc >= this.staggerThreshold) {
      this.staggerAcc = 0;
      this.staggerThreshold += 80 * this.staggerMult;
      this.stagger(1.6, `${this.name} taumelt!`);
    }
    return { dmg, part, weak, tough };
  }

  // Stumpfe Treffer am Kopf betäuben, viel Schaden an den Beinen bringt zu Fall
  checkTopple(part, dmg, info) {
    const parts = this.type.parts;
    if (part === parts[0]) {
      if (!info.blunt) return false;
      this.koAcc += info.blunt;
      if (this.koAcc < this.koMax) return false;
      this.koAcc = 0;
      this.koMax *= 1.5;                       // jedes Mal schwerer
      this.topple('ko', 4, 'ist betäubt!');
      return true;
    }
    if (!parts.includes(part)) return false;   // Schwanzspitze, Umgebung …
    const rel = Math.abs(angleDiff(this.facing, Math.atan2(info.y - this.y, info.x - this.x))) / DEG;
    if (rel > 125) return false;
    this.legAcc += dmg;
    if (this.legAcc < this.legMax) return false;
    this.legAcc = 0;
    this.legMax *= 1.4;
    this.topple('trip', 3.4, 'stürzt zu Boden!');
    return true;
  }

  topple(kind, dur, text) {
    this.staggerAcc = 0;
    this.stagger(dur, '');
    this.down = kind;
    FX.banner(`${this.name} ${text}`, '#ffe27a', 1.6, 'Jetzt draufhauen!');
    FX.ring(this.x, this.y, this.r * 1.6, this.type.dust || '#c9a97a', 40);
    FX.burst(this.x, this.y + this.r * 0.4, this.type.dust || '#c9a97a', 24, 260, 5, 0.7);
    FX.shake(0.6);
    Sound.play('boom', 0.6);
  }

  interrupt(dur) {
    if (!this.alive) return;
    if (this.down) dur = Math.max(dur, this.stateDur - this.t);   // liegt schon: nie früher aufstehen
    this.atk = null;
    this.airborne = false;
    this.hidden = false;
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
    this.hidden = false;
    this.roarPushed = false;
    this.setState('roar');
    FX.banner(`${this.name} wird wütend!`, '#ff5a33', 2.0, 'Seine Angriffe werden schneller und heftiger');
    FX.screenFlash('rgba(255,60,20,0.25)', 0.4);
    FX.shake(0.5);
    Sound.play('roar');
  }

  // Nächste Kampfphase: Brüllen mit Banner, danach neue Angriffe
  startPhase(ph) {
    this.phase++;
    this.atk = null;
    this.airborne = false;
    this.hidden = false;
    this.roarPushed = false;
    this.staggerAcc = 0;
    this.setState('roar');
    FX.banner(ph.text || `${this.name}: Phase ${this.phase}`, ph.color || '#c77dff', 2.4, ph.sub || '');
    FX.screenFlash(ph.flash || 'rgba(150,60,255,0.3)', 0.5);
    FX.shake(0.8);
    Sound.play('roar');
    if (this.type.onPhase) this.type.onPhase(this, this.phase);
  }

  die() {
    this.atk = null;
    this.airborne = false;
    this.hidden = false;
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
      if (h.kind === 'pool') drawPool(ctx, h);
      else if (h.kind === 'wave') drawWave(ctx, h);
      else if (h.kind === 'circle' && h.done) drawThornBurst(ctx, h, this.type.thorn);
      else if (h.kind === 'circle') drawTeleCircle(ctx, h.x, h.y, h.r, h.t / h.fuse);
      else if (h.kind === 'line') {
        if (h.done) {
          if (h.style === 'void') drawLightning(ctx, h.x, h.y, h.x + Math.cos(h.ang) * h.len, h.y + Math.sin(h.ang) * h.len, h.vis / 0.22, '#b04aff', '#f4e0ff');
          else drawLightning(ctx, h.x, h.y, h.x + Math.cos(h.ang) * h.len, h.y + Math.sin(h.ang) * h.len, h.vis / 0.22);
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
    if (this.atk && MONSTER_ATTACKS[this.atk.kind].drawAir) MONSTER_ATTACKS[this.atk.kind].drawAir(ctx, this, this.atk);
    for (const h of this.hazards) {
      if (h.kind !== 'circle' || h.style === 'thorn') continue;
      const remain = h.fuse - h.t;
      if (remain > 0.45) continue;
      const y = h.y - (remain / 0.45) * 320;
      const v = h.style === 'void';
      ctx.fillStyle = v ? 'rgba(176,74,255,0.4)' : 'rgba(255,140,60,0.35)';
      fillCircle(ctx, h.x, y, 26);
      ctx.fillStyle = v ? '#24102e' : '#4a3428';
      fillCircle(ctx, h.x, y, 17);
      ctx.fillStyle = v ? '#d9a0ff' : '#ff8a3a';
      fillCircle(ctx, h.x - 4, y - 4, 7);
    }
    // Geschosse
    for (const b of this.projectiles) {
      if (b.style === 'quill') {
        const ang = Math.atan2(b.vy, b.vx);
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(ang);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        fillEllipse(ctx, 2, 8, 12, 3);
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.moveTo(14, 0);
        ctx.lineTo(-12, -3.5);
        ctx.lineTo(-12, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#3a2e22';
        ctx.fillRect(-12, -3.5, 7, 7);
        ctx.restore();
        continue;
      }
      if (b.style === 'crescent') {
        const rot = (b.age || 0) * 14;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(rot);
        ctx.fillStyle = 'rgba(169,140,255,0.3)';
        fillCircle(ctx, 0, 0, b.r * 1.7);
        ctx.fillStyle = '#e8e0ff';
        ctx.beginPath();
        ctx.arc(0, 0, b.r * 1.2, -1.9, 1.9);
        ctx.arc(-b.r * 0.55, 0, b.r * 0.95, 1.6, -1.6, true);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        continue;
      }
      if (b.style === 'spark') {
        ctx.fillStyle = 'rgba(127,220,255,0.35)';
        fillCircle(ctx, b.x, b.y, b.r * 1.9);
        ctx.fillStyle = b.color;
        fillCircle(ctx, b.x, b.y, b.r);
        ctx.fillStyle = '#ffffff';
        fillCircle(ctx, b.x, b.y, b.r * 0.45);
      } else if (b.style === 'void') {
        ctx.fillStyle = 'rgba(176,74,255,0.35)';
        fillCircle(ctx, b.x, b.y, b.r * 1.8);
        ctx.fillStyle = '#2a0a3a';
        fillCircle(ctx, b.x, b.y, b.r);
        ctx.strokeStyle = '#d9a0ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * 0.75, 0, TAU);
        ctx.stroke();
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
    if (this.hidden) { if (!this.type.ghost) drawBurrowMound(ctx, this); return; }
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

    // Ankündigung: Zittern, das zum Treffer hin stärker wird
    let jx = 0;
    let jy = 0;
    const tele = this.atk && this.atk.phase === 'tele' ? this.atk.t / this.atk.tele : 0;
    if (tele > 0.4) {
      const amp = (tele - 0.4) * 5;
      jx = Math.sin(this.anim * 90) * amp;
      jy = Math.cos(this.anim * 77) * amp * 0.6;
    }

    ctx.save();
    if (this.state === 'dead') ctx.globalAlpha = Math.max(0.3, 1 - this.t / 1.5);
    const s = 1 + P.lift * 0.1 + air / 900;
    // Zwischenfläche groß genug für Flügel, Schwänze und Ranken
    const size = this.r * (this.type.spriteSize || 7.5) * s + 40;
    drawShaded(ctx, this.x + jx, this.y - air - P.lift * 20 + jy, size, this.r * 1.3, (c) => {
      c.scale(s, s);
      if (this.down) {
        // auf der Seite: flachgedrückt und zappelnd
        const a = this.facing;
        c.rotate(a + Math.sin(this.t * 13) * 0.07);
        c.scale(1.04, 0.72);
        c.rotate(-a);
      }
      this.type.draw(c, this);
    }, { w: 2.5, slot: 'm' });
    ctx.restore();

    if (this.status) drawMonsterStatus(ctx, this);
    this.drawGlint(ctx);

    if (this.state === 'tired') {
      // Schweißtropfen über dem Kopf
      ctx.fillStyle = '#bfe6ff';
      for (let i = 0; i < 3; i++) {
        const k = (this.t * 1.4 + i / 3) % 1;
        const sx = this.x - 18 + i * 18;
        const sy = this.y - this.r - 10 - k * 22;
        ctx.globalAlpha = 1 - k;
        ctx.beginPath();
        ctx.moveTo(sx, sy - 6);
        ctx.quadraticCurveTo(sx + 5, sy + 2, sx, sy + 4);
        ctx.quadraticCurveTo(sx - 5, sy + 2, sx, sy - 6);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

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

// Funkeln kurz vor dem Treffer von Nahkampf-Angriffen: "Jetzt ausweichen!"
Monster.prototype.drawGlint = function (ctx) {
  const a = this.atk;
  if (!a || a.phase !== 'tele' || !['cone', 'stomp', 'charge'].includes(a.kind)) return;
  const left = a.tele - a.t;
  if (left > 0.3 || left < 0) return;
  const k = 1 - left / 0.3;                       // 0 → 1
  const off = (a.cfg.offset || 0) * DEG;
  const gx = this.x + Math.cos(this.facing + off) * this.r * 1.1;
  const gy = this.y + Math.sin(this.facing + off) * this.r * 1.1 - 10;
  const size = 10 + 16 * Math.sin(k * Math.PI);
  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(k * 1.5);
  ctx.fillStyle = a.cfg.unblockable ? 'rgba(230,180,255,0.95)' : 'rgba(255,255,240,0.95)';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rr = i % 2 === 0 ? size : size * 0.22;
    const ang = (i * Math.PI) / 4;
    ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
};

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

// Giftlache am Boden (blubbert, verblasst am Ende)
function drawPool(ctx, h) {
  const fade = Math.min(1, (h.life - h.t) / 1.2, h.t / 0.3);
  ctx.globalAlpha = Math.max(0, fade);
  ctx.fillStyle = 'rgba(90,200,60,0.32)';
  fillEllipse(ctx, h.x, h.y, h.r, h.r * 0.8);
  ctx.fillStyle = 'rgba(140,240,80,0.35)';
  fillEllipse(ctx, h.x - h.r * 0.15, h.y - h.r * 0.1, h.r * 0.55, h.r * 0.4);
  ctx.fillStyle = 'rgba(200,255,140,0.7)';
  for (let i = 0; i < 3; i++) {
    const k = (h.t * 0.8 + i / 3) % 1;
    const a = i * 2.1 + h.x;
    fillCircle(ctx, h.x + Math.cos(a) * h.r * 0.5, h.y + Math.sin(a) * h.r * 0.35, 2 + k * 3);
  }
  ctx.globalAlpha = 1;
}

// Eingegrabenes Monster: wandernder Erdhügel mit Staub
function drawBurrowMound(ctx, m) {
  const r = m.r * 0.8;
  const wob = Math.sin(m.anim * 18) * 3;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  fillEllipse(ctx, m.x, m.y + 6, r * 1.2, r * 0.6);
  ctx.fillStyle = m.type.moundColor || '#6b5236';
  fillEllipse(ctx, m.x, m.y + wob * 0.3, r, r * 0.62 + wob);
  ctx.fillStyle = 'rgba(255,240,200,0.12)';
  fillEllipse(ctx, m.x - r * 0.25, m.y - r * 0.2, r * 0.5, r * 0.25);
  ctx.fillStyle = '#4a3826';
  for (let i = 0; i < 5; i++) {
    const a = i * 1.3 + m.anim * 2;
    fillCircle(ctx, m.x + Math.cos(a) * r * 0.7, m.y + Math.sin(a) * r * 0.4, 4);
  }
}

// Zustände durch die Arena: eingefroren, gefesselt, brennend, verschüttet
function drawMonsterStatus(ctx, m) {
  const s = m.status;
  const r = m.r;
  const fade = Math.min(1, s.t / 0.4);
  ctx.save();
  ctx.globalAlpha = fade;
  if (s.kind === 'frozen') {
    ctx.fillStyle = 'rgba(170,220,255,0.45)';
    fillEllipse(ctx, m.x, m.y, r * 1.25, r * 0.95);
    ctx.strokeStyle = 'rgba(230,248,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(235,250,255,0.9)';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + 0.3;
      const x = m.x + Math.cos(a) * r * 1.05;
      const y = m.y + Math.sin(a) * r * 0.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a - 0.3) * 18, y + Math.sin(a - 0.3) * 18);
      ctx.lineTo(x + Math.cos(a + 0.3) * 14, y + Math.sin(a + 0.3) * 14);
      ctx.closePath();
      ctx.fill();
    }
  } else if (s.kind === 'rooted') {
    ctx.strokeStyle = '#3e6a2a';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + m.anim * 0.2;
      ctx.beginPath();
      ctx.ellipse(m.x, m.y, r * (0.9 + i * 0.08), r * 0.5, a, 0.3, 2.4);
      ctx.stroke();
    }
    ctx.fillStyle = '#5e9a3a';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      fillEllipse(ctx, m.x + Math.cos(a) * r, m.y + Math.sin(a) * r * 0.6, 7, 4, a);
    }
    ctx.lineCap = 'butt';
  } else if (s.kind === 'burn') {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const h = 16 + 10 * Math.sin(m.anim * 20 + i * 2);
      const x = m.x + Math.cos(a) * r * 0.7;
      const y = m.y + Math.sin(a) * r * 0.5;
      ctx.fillStyle = 'rgba(255,120,30,0.75)';
      fillEllipse(ctx, x, y - h * 0.5, 8, h * 0.6);
      ctx.fillStyle = 'rgba(255,220,120,0.85)';
      fillEllipse(ctx, x, y - h * 0.3, 4, h * 0.35);
    }
  } else if (s.kind === 'buried') {
    ctx.fillStyle = '#7d7466';
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + 0.5;
      const sr = 12 + (i % 3) * 5;
      const x = m.x + Math.cos(a) * r * 0.75;
      const y = m.y + Math.sin(a) * r * 0.55;
      fillCircle(ctx, x, y, sr);
      ctx.strokeStyle = '#3a342c';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(220,210,190,0.35)';
      fillCircle(ctx, x - sr * 0.3, y - sr * 0.3, sr * 0.4);
      ctx.fillStyle = '#7d7466';
    }
  }
  ctx.restore();
}

// Schattenwelle: wachsender lila Ring mit Schimmer
function drawWave(ctx, h) {
  if (h.t < h.fuse) {
    const k = h.t / Math.max(0.01, h.fuse);
    ctx.strokeStyle = `rgba(180,130,255,${0.25 + 0.35 * k})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(h.x, h.y, 30 + 20 * k, 0, TAU);
    ctx.stroke();
    return;
  }
  const R = (h.t - h.fuse) * h.speed;
  const fade = Math.min(1, (h.maxR - R) / 120);
  ctx.save();
  ctx.globalAlpha = Math.max(0, fade);
  ctx.strokeStyle = 'rgba(120,60,220,0.35)';
  ctx.lineWidth = h.w + 14;
  ctx.beginPath();
  ctx.arc(h.x, h.y, R, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(205,160,255,0.85)';
  ctx.lineWidth = h.w * 0.55;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

// Dornen der Dornenspur: schießen hoch und sinken wieder ein
function drawThornBurst(ctx, h, col) {
  const k = Math.max(0, h.vis / 0.55);
  const up = Math.min(1, (1 - k) * 8) * Math.min(1, k * 3);
  ctx.fillStyle = `rgba(60,45,25,${0.4 * k})`;
  fillEllipse(ctx, h.x, h.y, h.r * 0.9, h.r * 0.6);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26 + h.x * 0.1;
    const d = (i === 0 ? 0 : h.r * 0.5);
    drawThorn(ctx, h.x + Math.cos(a) * d, h.y + Math.sin(a) * d * 0.6 + 6, (i === 0 ? 42 : 26) * up, Math.sin(a) * 0.6, col);
  }
}

// Radialer Farbverlauf mit fester Lichtrichtung (oben links in der Welt), auch wenn das
// Monster gedreht ist – lässt Körper plastisch wirken. cols = [hell, mittel, dunkel]
function litGradient(ctx, m, x, y, r, cols) {
  const f = -m.facing;
  const wx = -0.42 * r;
  const wy = -0.5 * r;
  const lx = x + Math.cos(f) * wx - Math.sin(f) * wy;
  const ly = y + Math.sin(f) * wx + Math.cos(f) * wy;
  const g = ctx.createRadialGradient(lx, ly, r * 0.08, x, y, r * 1.15);
  g.addColorStop(0, cols[0]);
  g.addColorStop(0.45, cols[1]);
  g.addColorStop(1, cols[2]);
  return g;
}

// Kurzform: plastischer Verlauf aus einer Grundfarbe
function litFill(ctx, m, x, y, rad, col) {
  return litGradient(ctx, m, x, y, rad, [shade(col, 48), col, shade(col, -42)]);
}

// Oberflächenstruktur auf einer Ellipse: 'fur' = Fellstriche, 'scale' = Schuppen, 'crack' = Gesteinsrisse
function bodyTexture(ctx, cx, cy, rx, ry, n, color, kind, seed) {
  const rnd = seededRandom(seed);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.95, ry * 0.95, 0, 0, TAU);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = cx + (rnd() * 2 - 1) * rx;
    const y = cy + (rnd() * 2 - 1) * ry;
    if (kind === 'fur') {
      const l = 6 + rnd() * 6;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - l * 0.6, y + (rnd() - 0.5) * 4, x - l, y + (y - cy) * 0.08);
    } else if (kind === 'scale') {
      const s = 3.5 + rnd() * 2.5;
      ctx.moveTo(x - s, y);
      ctx.arc(x, y, s, Math.PI, 0, true);
    } else {
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * 14, y + (rnd() - 0.5) * 14);
    }
  }
  ctx.stroke();
  ctx.restore();
}
