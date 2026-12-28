'use strict';
// HUD, Hauptmenü, Waffen-/Monsterauswahl, Mehrspieler-Menüs und Lobby, Optionen,
// Pause- und Endbildschirm.

const FONT = '"Segoe UI", system-ui, sans-serif';

function drawText(ctx, str, x, y, o = {}) {
  ctx.font = `${o.weight || 'normal'} ${o.size || 16}px ${FONT}`;
  ctx.textAlign = o.align || 'left';
  ctx.textBaseline = o.baseline || 'middle';
  if (o.stroke) {
    ctx.lineWidth = o.strokeWidth || 4;
    ctx.strokeStyle = o.stroke;
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = o.color || '#ffffff';
  ctx.fillText(str, x, y);
}

function drawBar(ctx, x, y, w, h, frac, trail, color, trailColor) {
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = '#2a2420';
  ctx.fillRect(x, y, w, h);
  if (trail > frac) {
    ctx.fillStyle = trailColor;
    ctx.fillRect(x, y, w * trail, h);
  }
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * Math.max(0, frac), h);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(x, y, w * Math.max(0, frac), Math.max(2, h * 0.35));
}

function drawStars(ctx, x, y, n, max, color) {
  for (let i = 0; i < max; i++) {
    const sx = x + i * 20;
    ctx.fillStyle = i < n ? color : 'rgba(255,255,255,0.15)';
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a1 = -Math.PI / 2 + (k * TAU) / 5;
      const a2 = a1 + TAU / 10;
      ctx.lineTo(sx + Math.cos(a1) * 8, y + Math.sin(a1) * 8);
      ctx.lineTo(sx + Math.cos(a2) * 3.5, y + Math.sin(a2) * 3.5);
    }
    ctx.closePath();
    ctx.fill();
  }
}


// Eingabefolge als Tastenkappen: 'L', 'R', 'B' (= L+R), 'h' davor = halten. Gibt die Breite zurück.
function drawKeys(ctx, seq, x, y, size = 13) {
  const x0 = x;
  for (const k of seq.split(' ')) {
    const label = k.replace('h', '').replace('B', 'L+R');
    const hold = k[0] === 'h';
    ctx.font = `bold ${size}px ${FONT}`;
    const w = ctx.measureText(label).width + 12;
    const h = size + 7;
    ctx.fillStyle = label === 'L' ? '#3d5f86' : label === 'R' ? '#86503d' : '#6d4a86';
    roundRectPath(ctx, x, y - h / 2, w, h, 4);
    ctx.fill();
    if (hold) {                       // halten: heller Balken unter der Taste
      ctx.fillStyle = '#ffe9c0';
      ctx.fillRect(x + 2, y + h / 2 + 1, w - 4, 2.5);
    }
    drawText(ctx, label, x + w / 2, y + 0.5, { size, weight: 'bold', align: 'center', color: '#ffffff' });
    x += w + 4;
  }
  return x - x0;
}

function drawComboList(ctx, w, x, y, rowH, nameX) {
  w.combos.forEach(([seq, name], i) => {
    drawKeys(ctx, seq, x, y + i * rowH);
    drawText(ctx, name, x + nameX, y + i * rowH, { size: 15, color: '#e8dccb' });
  });
  return y + w.combos.length * rowH;
}

const MONSTER_ROWS = 5;   // sichtbare Zeilen der Monsterliste

const UI = {
  trailP: 1,
  trailM: 1,
  weaponIndex: 0,
  monsterIndex: 0,
  monsterScroll: 0,   // oberste sichtbare Zeile der Monsterliste
  wheelRest: 0,       // angefangene Mausrad-Raste
  arenaIndex: 0,
  cards: [],
  previews: {},
  titleIndex: 0,
  mpIndex: 0,
  optionIndex: 0,
  editingName: false,
  savedTextHandler: null,
  sliderRect: { x: 0, w: 1 },
  toasts: [],

  reset() {
    this.trailP = 1;
    this.trailM = 1;
  },

  update(dt, game) {
    const p = game.player;
    const m = game.monster;
    const fp = p.hp / p.maxHp;
    const fm = m.hp / m.maxHp;
    this.trailP = fp > this.trailP ? fp : Math.max(fp, this.trailP - dt * 0.4);
    this.trailM = fm > this.trailM ? fm : Math.max(fm, this.trailM - dt * 0.25);
  },

  hitTest(mx, my) {
    return this.cards.findIndex((c) => c && mx >= c.x && mx <= c.x + c.w && my >= c.y && my <= c.y + c.h);
  },

  // ---------------- Kampf-HUD ----------------
  drawHUD(ctx, game) {
    const p = game.player;
    const m = game.monster;

    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRectPath(ctx, 14, 14, 344, 124, 8);
    ctx.fill();
    const title = game.mp ? `${p.name} · ${p.weapon.name}` : p.weapon.name;
    drawText(ctx, title, 28, 32, { size: 16, weight: 'bold', color: game.mp ? p.colors.ui : p.weapon.color });
    drawText(ctx, `${Math.ceil(p.hp)} / ${p.maxHp}`, 342, 32, { size: 14, align: 'right', color: '#e8dcd0' });
    drawBar(ctx, 28, 46, 314, 18, p.hp / p.maxHp, this.trailP, p.poison > 0 ? '#6fae3a' : '#d9463a', '#f3d6a0');
    const lowSt = p.st < p.weapon.dodgeCost;
    const stColor = lowSt ? (Math.floor(game.realTime * 6) % 2 ? '#8a7a30' : '#c9a83a') : '#e8c547';
    drawBar(ctx, 28, 73, 240, 9, p.st / p.maxSt, 0, stColor, '#000');
    drawText(ctx, 'Ausdauer', 276, 78, { size: 12, color: '#bfb39a' });
    // Waffenleiste (im Dämonenmodus: Restzeit)
    const G = p.weapon.gauge;
    const full = burstReady(p);
    const gk = p.mode > 0 ? p.mode / MODE_TIME : p.gauge / GAUGE_MAX;
    const gCol = p.mode > 0 ? '#ff5a7a' : full && Math.floor(game.realTime * 5) % 2 ? '#ffffff' : p.weapon.color;
    drawBar(ctx, 28, 91, 240, 9, gk, 0, gCol, '#000');
    drawText(ctx, full ? 'L+R!' : G.name, 276, 96, { size: 12, weight: full ? 'bold' : 'normal', color: full ? '#ffe9a8' : '#bfb39a' });
    // Heiltränke: volle und leere Fläschchen
    for (let i = 0; i < POTION_COUNT; i++) drawPotion(ctx, 54 + i * 22, 121, 0.95, i < p.potions);
    drawText(ctx, 'Q', 30, 123, { size: 13, weight: 'bold', color: p.potions > 0 ? '#e8dcd0' : '#8a7c6a' });
    // Schärfe: vier Stufen, Marke zeigt den Stand
    if (!p.weapon.ranged) {
      const S = sharpLevel(p.sharp);
      const blunt = S.dmg < 1 && Math.floor(game.realTime * 4) % 2;
      drawText(ctx, 'F', 138, 123, { size: 13, weight: 'bold', color: blunt ? '#ffffff' : '#e8dcd0' });
      const sx = 152, sw = 116;
      let hi = 100;
      for (const L of SHARP_LEVELS) {
        const lo = Math.max(0, L.min);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(sx + (sw * lo) / 100, 117, (sw * (hi - lo)) / 100, 10);
        ctx.fillStyle = L.color;
        ctx.fillRect(sx + (sw * lo) / 100, 118, (sw * Math.max(0, Math.min(hi, p.sharp) - lo)) / 100, 8);
        hi = lo;
      }
      drawText(ctx, S.name, 276, 123, { size: 12, color: S.color });
    }

    if (game.mp) this.drawTeam(ctx, game);

    if (Settings.comboHints && p.alive && game.state === 'fight') this.drawComboHelp(ctx, p);

    // Monster-Leiste unten
    const T = m.type;
    const bw = 620;
    const bx = (W - bw) / 2;
    const by = H - 52;
    drawText(ctx, m.name, bx, by - 16, { size: 20, weight: 'bold', color: '#f0e2c8', stroke: 'rgba(0,0,0,0.8)' });
    if (m.enraged && m.alive) {
      ctx.globalAlpha = 0.6 + Math.sin(game.realTime * 8) * 0.4;
      drawText(ctx, 'WÜTEND', bx + bw, by - 16, { size: 18, weight: 'bold', align: 'right', color: '#ff4a2a', stroke: 'rgba(0,0,0,0.8)' });
      ctx.globalAlpha = 1;
    }
    drawBar(ctx, bx, by, bw, 16, m.hp / m.maxHp, this.trailM, m.enraged ? '#e0452c' : '#b5602d', '#f3d6a0');
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillRect(bx + bw / 2 - 1, by - 3, 2, 22);
    this.drawBreaks(ctx, m, bx + bw, by + 30);

    // Steuerungshinweise + Zeit oben rechts
    const hints = ['L: LMT / J   ·   R: RMT / K   ·   L+R: beide', ...p.weapon.hint,
      'Leertaste / Shift: Ausweichrolle, dabei angreifen: ' + p.weapon.moves.roll.name,
      p.weapon.ranged ? 'Q: Heiltrank' : 'Q: Heiltrank   ·   F: Waffe wetzen'];
    // dunkle Unterlage, damit die Hinweise auch auf hellem Boden (Schnee) lesbar sind
    ctx.font = `14px ${FONT}`;
    const hw = Math.max(...hints.map((l) => ctx.measureText(l).width)) + 28;
    const bgx = W - hw - 6;
    const hg = ctx.createLinearGradient(bgx, 0, W, 0);
    hg.addColorStop(0, 'rgba(15,10,6,0)');
    hg.addColorStop(0.25, 'rgba(15,10,6,0.45)');
    hg.addColorStop(1, 'rgba(15,10,6,0.55)');
    ctx.fillStyle = hg;
    ctx.fillRect(bgx, 10, W - bgx, 16 + (hints.length + 1) * 20);
    hints.forEach((line, i) => {
      drawText(ctx, line, W - 18, 26 + i * 20, { size: 14, align: 'right', color: 'rgba(240,230,210,0.85)', stroke: 'rgba(0,0,0,0.6)', strokeWidth: 3 });
    });
    const music = Sound.musicOn ? 'an' : 'aus';
    const sfx = Sound.sfxOn ? 'an' : 'aus';
    drawText(ctx, `Zeit ${formatTime(game.time)}  ·  Esc: ${game.mp ? 'Menü' : 'Pause'}  ·  N: Musik ${music}  ·  B: Effekte ${sfx}`, W - 18, 30 + hints.length * 20,
      { size: 13, align: 'right', color: 'rgba(240,230,210,0.6)', stroke: 'rgba(0,0,0,0.6)', strokeWidth: 3 });

    // Mehrspieler: eigene Ohnmacht
    if (game.mp && !p.alive && game.state === 'fight') {
      const txt = p.downT > 0 ? `Am Boden – Mitspieler können dir aufhelfen (${Math.ceil(p.downT)} s)`
        : p.respawnT > 0 ? `Ohnmächtig – Wiedereinstieg in ${Math.ceil(p.respawnT)} s` : 'Ohnmächtig';
      drawText(ctx, txt, W / 2, H / 2 + 60, { size: 26, weight: 'bold', align: 'center', color: '#ffb0a0', stroke: '#000', strokeWidth: 5 });
    }
  },

  // Unten links: aktueller Zug und was man daraus machen kann
  drawComboHelp(ctx, p) {
    const opts = comboOptions(p);
    const cur = p.move && p.weapon.moves[p.move];
    const h = opts.length * 24 + (cur ? 26 : 0) + 10;
    if (h <= 10) return;
    let y = H - 14 - h;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    roundRectPath(ctx, 14, y, 262, h, 8);
    ctx.fill();
    y += 17;
    if (cur) {
      drawText(ctx, cur.name, 26, y, { size: 15, weight: 'bold', color: p.weapon.color });
      y += 26;
    }
    for (const [tok, name] of opts) {
      drawKeys(ctx, tok, 26, y, 12);
      drawText(ctx, name, 80, y, { size: 14, color: tok === 'B' && burstReady(p) ? '#ffe27a' : '#e8dcd0' });
      y += 24;
    }
  },

  // Bruchteile rechtsbündig: was zerbrechen kann – zerbrochen = grün mit Haken (ohne Fortschritt)
  drawBreaks(ctx, m, right, y) {
    const breaks = m.type.breaks || [];
    if (!breaks.length) return;
    let x = right;
    for (let i = breaks.length - 1; i >= 0; i--) {
      const b = breaks[i];
      const done = !!m.broken[b.key];
      const label = done ? '✓ ' + b.name : b.name;
      ctx.font = `bold 13px ${FONT}`;
      const w = ctx.measureText(label).width;
      drawText(ctx, label, x, y, { size: 13, weight: 'bold', align: 'right', color: done ? '#8fe08a' : '#cbbba0', stroke: 'rgba(0,0,0,0.7)', strokeWidth: 3 });
      x -= w + 16;
    }
    drawText(ctx, 'Zerbrechbar:', x, y, { size: 13, align: 'right', color: '#8fb8c8', stroke: 'rgba(0,0,0,0.7)', strokeWidth: 3 });
  },

  // Mitspieler-Liste und gemeinsame Ohnmachten (Mehrspieler)
  drawTeam(ctx, game) {
    const others = game.players.filter((q) => q !== game.player);
    let y = 148;
    for (const q of others) {
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      roundRectPath(ctx, 14, y, 250, 30, 6);
      ctx.fill();
      ctx.fillStyle = q.colors.ui;
      ctx.fillRect(22, y + 9, 12, 12);
      drawText(ctx, q.name, 42, y + 15, { size: 13, weight: 'bold', color: '#f0e2c8' });
      if (q.alive) {
        drawBar(ctx, 140, y + 10, 112, 9, q.hp / q.maxHp, 0, '#d9463a', '#000');
      } else {
        const t = q.downT > 0 ? `am Boden! ${Math.ceil(q.downT)} s` : q.respawnT > 0 ? `zurück in ${Math.ceil(q.respawnT)} s` : 'K.O.';
        drawText(ctx, t, 252, y + 15, { size: 12, align: 'right', color: '#ff9a8a' });
      }
      y += 36;
    }
    // Ohnmachten oben in der Mitte
    drawText(ctx, 'Ohnmachten übrig', W / 2, 22, { size: 13, align: 'center', color: '#e8dcc8', stroke: 'rgba(0,0,0,0.7)', strokeWidth: 3 });
    for (let i = 0; i < MP_LIVES; i++) {
      const cx = W / 2 + (i - (MP_LIVES - 1) / 2) * 26;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      fillCircle(ctx, cx, 44, 10);
      ctx.fillStyle = i < game.lives ? '#ffd84a' : 'rgba(255,255,255,0.12)';
      fillCircle(ctx, cx, 44, 7);
    }
  },

  // Namen über den Mitspielern (Weltkoordinaten)
  drawNameTags(ctx, game) {
    const me = game.player;
    for (const q of game.players) {
      if (q === me) continue;
      drawText(ctx, q.name, q.x, q.y - 36, { size: 13, weight: 'bold', align: 'center', color: q.colors.ui, stroke: 'rgba(0,0,0,0.8)', strokeWidth: 3 });
      // Hinweis zum Aufhelfen, wenn man nah genug dran ist
      if (q.state === 'dead' && q.downT > 0 && me.alive) {
        const near = dist(q.x, q.y, me.x, me.y) <= REVIVE_RANGE;
        drawText(ctx, near ? 'E halten: aufhelfen' : 'Hilf mir auf!', q.x, q.y - 54,
          { size: 14, weight: 'bold', align: 'center', color: near ? '#9fffb0' : '#ffb0a0', stroke: 'rgba(0,0,0,0.85)', strokeWidth: 3 });
      }
    }
  },

  drawBackground(ctx, game) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#2a1d16');
    g.addColorStop(1, '#0f0c0a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) {
      const t = game.realTime * (0.2 + (i % 7) * 0.05) + i * 13.7;
      const x = (i * 97.3 + Math.sin(t) * 30) % W;
      const y = H - ((t * 60) % (H + 40));
      ctx.globalAlpha = 0.25 + (i % 3) * 0.15;
      ctx.fillStyle = i % 2 ? '#ff7a2a' : '#ffc04a';
      ctx.fillRect(x, y, 3, 3);
    }
    ctx.globalAlpha = 1;
    drawText(ctx, 'APEX HUNT', W / 2, 70, { size: 56, weight: 'bold', align: 'center', color: '#f3d6a0', stroke: '#3a1a10', strokeWidth: 8 });
  },

  drawCard(ctx, x, y, w, h, sel, color) {
    ctx.fillStyle = sel ? 'rgba(70,50,36,0.95)' : 'rgba(40,30,24,0.9)';
    roundRectPath(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.lineWidth = sel ? 4 : 2;
    ctx.strokeStyle = sel ? color : 'rgba(255,255,255,0.15)';
    ctx.stroke();
  },

  // ---------------- Schritt 1: Waffenauswahl ----------------
  drawWeaponSelect(ctx, game) {
    this.drawBackground(ctx, game);
    drawText(ctx, 'Schritt 1 von 3: Wähle deine Waffe', W / 2, 124, { size: 20, align: 'center', color: '#d8c8b0' });

    // Kachelreihe
    const n = WEAPON_ORDER.length;
    const gap = 10;
    const tw = Math.min(170, (W - 100 - gap * (n - 1)) / n);
    const th = 138;
    const x0 = (W - (tw * n + gap * (n - 1))) / 2;
    const y0 = 146;
    this.cards = [];
    WEAPON_ORDER.forEach((key, i) => {
      const w = WEAPONS[key];
      const x = x0 + i * (tw + gap);
      const sel = this.weaponIndex === i;
      this.cards.push({ x, y: y0, w: tw, h: th });
      this.drawCard(ctx, x, y0, tw, th, sel, w.color);
      drawText(ctx, `[${i + 1}]`, x + 10, y0 + 18, { size: 12, color: '#a08c70' });
      if (key === 'bow' || key === 'staff') drawText(ctx, 'Fernkampf', x + tw - 10, y0 + 18, { size: 11, align: 'right', color: '#8fc8a0' });
      ctx.save();
      ctx.translate(x + tw / 2, y0 + 64);
      ctx.scale(0.72, 0.72);
      this.drawWeaponIcon(ctx, key, 0, 0, sel ? game.realTime : 0);
      ctx.restore();
      drawText(ctx, w.name, x + tw / 2, y0 + th - 16, { size: 16, weight: sel ? 'bold' : 'normal', align: 'center', color: sel ? w.color : '#d8c8b0' });
    });

    // Detailfeld der gewählten Waffe
    const key = WEAPON_ORDER[clamp(this.weaponIndex, 0, n - 1)];
    const w = WEAPONS[key];
    const px = x0, pw = tw * n + gap * (n - 1), py = y0 + th + 16, ph = 262;
    this.drawCard(ctx, px, py, pw, ph, false, w.color);
    ctx.save();
    ctx.translate(px + 120, py + 100);
    ctx.scale(1.25, 1.25);
    this.drawWeaponIcon(ctx, key, 0, 0, game.realTime);
    ctx.restore();
    drawText(ctx, w.name, px + 120, py + 196, { size: 26, weight: 'bold', align: 'center', color: w.color });
    drawText(ctx, w.tagline, px + 120, py + 224, { size: 14, align: 'center', color: '#cbbba0' });

    let sy = py + 40;
    const sx = px + 260;
    drawText(ctx, 'Werte', sx, sy - 14, { size: 13, color: '#a08c70' });
    for (const [label, val] of Object.entries(w.stats)) {
      drawText(ctx, label, sx, sy + 12, { size: 14, color: '#bfae92' });
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = k < val ? w.color : 'rgba(255,255,255,0.12)';
        ctx.fillRect(sx + 96 + k * 40, sy + 8, 34, 9);
      }
      sy += 30;
    }
    drawText(ctx, `Ausweichen: ${w.dodgeCost} Ausdauer`, sx, sy + 22, { size: 13, color: '#9c8b74' });

    const ix = px + 540;
    drawText(ctx, 'Kombos  (Balken unter der Taste = halten)', ix, py + 26, { size: 13, color: '#a08c70' });
    let cy = drawComboList(ctx, w, ix, py + 56, 29, 156);
    drawKeys(ctx, 'B', ix, cy);
    drawText(ctx, `Leiste „${w.gauge.name}“ voll: ${w.moves[w.burst].name}`, ix + 156, cy, { size: 15, weight: 'bold', color: w.color });
    drawText(ctx, w.gauge.how + `  ·  Angriff in der Rolle: ${w.moves.roll.name}`, ix, cy + 29, { size: 13, color: '#8fd8ef' });

    const by = py + ph + 30;
    drawText(ctx, `Klicken oder 1–${n} drücken  ·  A / D + Enter  ·  Esc: zurück`, W / 2, by, { size: 17, align: 'center', color: '#f3d6a0' });
    drawText(ctx, 'WASD bewegen  ·  Maus zielen  ·  Linke/rechte Maustaste (oder J/K)  ·  Leertaste/Shift ausweichen  ·  E Arena-Objekt  ·  Q Heiltrank  ·  F Wetzen  ·  Esc Pause',
      W / 2, by + 28, { size: 13, align: 'center', color: '#9c8b74' });
    drawText(ctx, 'Tipp: Erst im letzten Moment ausweichen = PERFEKT (Ausdauer + Schadensbonus)  ·  Angriff während der Rolle = Rollangriff',
      W / 2, by + 52, { size: 13, align: 'center', color: '#8fd8ef' });
  },
  drawWeaponIcon(ctx, key, cx, cy, t) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin(t * 2) * 0.08);
    if (key === 'greatsword') {
      ctx.rotate(-Math.PI / 4);
      drawBlade(ctx, -55, 80, 16, '#dfe6ee');
    } else if (key === 'dual') {
      ctx.save();
      ctx.rotate(-Math.PI / 4);
      drawBlade(ctx, -30, 44, 9, '#d6f6ff');
      ctx.restore();
      ctx.rotate(-Math.PI * 3 / 4);
      drawBlade(ctx, -30, 44, 9, '#d6f6ff');
    } else if (key === 'lance') {
      ctx.save();
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = '#7a5a36';
      ctx.fillRect(-50, -3, 90, 6);
      ctx.fillStyle = '#d8e2ec';
      ctx.beginPath();
      ctx.moveTo(40, -8);
      ctx.lineTo(62, 0);
      ctx.lineTo(40, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#6f8fb3';
      ctx.beginPath();
      ctx.arc(-14, 6, 28, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#d8e2ec';
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (key === 'hammer') {
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = '#6b4a2a';
      ctx.fillRect(-50, -4, 80, 8);
      ctx.fillStyle = '#7d858c';
      ctx.fillRect(22, -24, 30, 48);
      ctx.fillStyle = '#a9b1b8';
      ctx.fillRect(22, -24, 30, 10);
      ctx.strokeStyle = '#3d4247';
      ctx.lineWidth = 2;
      ctx.strokeRect(22, -24, 30, 48);
    } else if (key === 'bow') {
      ctx.rotate(-Math.PI / 4);
      ctx.strokeStyle = '#7a5230';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(-20, 0, 44, -1.15, 1.15);
      ctx.stroke();
      ctx.strokeStyle = '#e8e0d0';
      ctx.lineWidth = 1.5;
      const ex = -20 + Math.cos(1.15) * 44;
      const ey = Math.sin(1.15) * 44;
      ctx.beginPath();
      ctx.moveTo(ex, -ey);
      ctx.lineTo(ex - 10, 0);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.strokeStyle = '#d8c9a8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(ex - 10, 0);
      ctx.lineTo(40, 0);
      ctx.stroke();
      ctx.fillStyle = '#e8e8e8';
      ctx.beginPath();
      ctx.moveTo(48, 0);
      ctx.lineTo(38, -6);
      ctx.lineTo(38, 6);
      ctx.closePath();
      ctx.fill();
    } else if (key === 'staff') {
      ctx.rotate(-Math.PI / 4);
      ctx.strokeStyle = '#4a3324';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-52, 0);
      ctx.lineTo(34, 0);
      ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.strokeStyle = '#c9a25a';
      ctx.lineWidth = 3;
      for (const x of [-30, 20]) {
        ctx.beginPath();
        ctx.moveTo(x, -5);
        ctx.lineTo(x, 5);
        ctx.stroke();
      }
      const gl = 0.35 + 0.2 * Math.sin(t * 5);
      ctx.fillStyle = `rgba(181,140,255,${gl})`;
      fillCircle(ctx, 46, 0, 22);
      ctx.fillStyle = '#c9a8ff';
      ctx.beginPath();
      ctx.moveTo(32, 0);
      ctx.lineTo(46, -13);
      ctx.lineTo(62, 0);
      ctx.lineTo(46, 13);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#6d4fb0';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#f6f0ff';
      fillCircle(ctx, 44, -3, 3);
    } else if (key === 'chain') {
      ctx.rotate(-0.3);
      drawChainLine(ctx, -46, 26, 30, -18, 0.18);
      ctx.fillStyle = '#5a3d22';
      ctx.fillRect(-58, 20, 16, 10);
      ctx.save();
      ctx.translate(30, -18);
      ctx.rotate(-0.6);
      ctx.scale(2.2, 2.2);
      chainBladeShape(ctx, '#dfe6ee');
      ctx.restore();
    }
    ctx.restore();
  },

  // ---------------- Schritt 2: Monsterauswahl ----------------
  drawMonsterSelect(ctx, game) {
    this.drawBackground(ctx, game);
    const wName = WEAPONS[game.weaponKey].name;
    drawText(ctx, `Schritt 2 von 3: Wähle deinen Gegner  (Waffe: ${wName})`, W / 2, 124, { size: 20, align: 'center', color: '#d8c8b0' });

    // Liste links (scrollt, sobald mehr Monster da sind, als hineinpassen)
    const lx = 56, ly = 152, lw = 380, ih = 74, gap = 8, visible = MONSTER_ROWS;
    const n = MONSTER_ORDER.length;
    const sel = this.monsterIndex;
    const first = clamp(this.monsterScroll, 0, Math.max(0, n - visible));
    this.cards = [];
    for (let i = first; i < Math.min(n, first + visible); i++) {
      const T = MONSTER_TYPES[MONSTER_ORDER[i]];
      const D = diffInfo(T);
      const y = ly + (i - first) * (ih + gap);
      const on = i === sel;
      this.cards[i] = { x: lx, y, w: lw, h: ih };
      this.drawCard(ctx, lx, y, lw, ih, on, D.color);
      drawText(ctx, `[${i + 1}]`, lx + 14, y + 22, { size: 13, color: '#a08c70' });
      drawText(ctx, T.name, lx + 52, y + 34, { size: 26, weight: 'bold', color: on ? '#f3d6a0' : '#d8c8b0' });
      drawStars(ctx, lx + 60, y + 56, T.difficulty, DIFF_MAX, D.color);
      drawText(ctx, D.name, lx + lw - 18, y + 34, { size: 15, weight: 'bold', align: 'right', color: D.color });
      if (T.phases) drawText(ctx, 'Endgegner', lx + lw - 18, y + 58, { size: 12, align: 'right', color: '#d9a0ff' });
    }
    if (first > 0) drawText(ctx, '▲', lx + lw / 2, ly - 8, { size: 14, align: 'center', color: '#a08c70' });
    if (first + visible < n) drawText(ctx, '▼', lx + lw / 2, ly + visible * (ih + gap) + 6, { size: 14, align: 'center', color: '#a08c70' });

    if (n > visible) {
      // Scrollleiste
      const th = visible * (ih + gap) - gap;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(lx + lw + 9, ly, 5, th);
      ctx.fillStyle = '#a08c70';
      ctx.fillRect(lx + lw + 9, ly + (th * first) / n, 5, (th * visible) / n);
    }

    // Details rechts
    const T = MONSTER_TYPES[MONSTER_ORDER[sel]];
    const D = diffInfo(T);
    const px = lx + lw + 24, py = ly, pw = W - px - 56, ph = visible * (ih + gap) - gap;
    this.drawCard(ctx, px, py, pw, ph, true, D.color);
    ctx.save();
    roundRectPath(ctx, px + 4, py + 4, pw - 8, 200, 10);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(px, py, pw, 210);
    this.drawPreview(ctx, MONSTER_ORDER[sel], px + pw / 2 + 40, py + 104, true, game, Math.min(1.25, 52 / T.r));
    ctx.restore();

    drawText(ctx, T.name, px + 24, py + 244, { size: 34, weight: 'bold', color: '#f3d6a0' });
    drawStars(ctx, px + pw - 24 - (DIFF_MAX - 1) * 20, py + 232, T.difficulty, DIFF_MAX, D.color);
    drawText(ctx, D.name, px + pw - 24, py + 258, { size: 15, weight: 'bold', align: 'right', color: D.color });
    let sy = py + 280;
    drawText(ctx, T.desc.join(' '), px + 24, sy, { size: 15, color: '#e8dccb' });
    sy += 28;
    drawText(ctx, T.special, px + 24, sy, { size: 14, color: '#d9a0ff' });
    sy += 24;
    drawText(ctx, T.weakText, px + 24, sy, { size: 14, weight: 'bold', color: '#ffb070' });
    sy += 24;
    if (T.breaks) {
      drawText(ctx, 'Zerbrechbar: ' + T.breaks.map((b) => b.name).join(', '), px + 24, sy, { size: 14, color: '#8fe0ff' });
      sy += 24;
    }
    if (T.phasesText) drawText(ctx, T.phasesText, px + 24, sy, { size: 14, color: '#ff8ac8' });

    drawText(ctx, `Klicken oder 1–${Math.min(9, n)} drücken  ·  W / S + Enter  ·  Mausrad: scrollen  ·  Esc: zurück`, W / 2, ly + ph + 40, { size: 17, align: 'center', color: '#f3d6a0' });
    drawText(ctx, 'Tipp: Treffer auf Schwachstellen machen mehr Schaden – geh dem Monster in den Rücken, aber pass auf Gegenangriffe auf!',
      W / 2, ly + ph + 68, { size: 13, align: 'center', color: '#9c8b74' });
  },

  // ---------------- Schritt 3: Arenawahl ----------------
  drawArenaSelect(ctx, game) {
    this.drawBackground(ctx, game);
    const mName = MONSTER_TYPES[game.monsterKey].name;
    drawText(ctx, `Schritt 3 von 3: Wähle die Arena  (Gegner: ${mName})`, W / 2, 124, { size: 20, align: 'center', color: '#d8c8b0' });
    const lx = 56, ly = 152, lw = 380, ih = 74, gap = 8;
    const keys = ['random', ...ARENA_ORDER];
    const sel = this.arenaIndex;
    this.cards = [];
    keys.forEach((key, i) => {
      const A = ARENA_TYPES[key];
      const y = ly + i * (ih + gap);
      const on = i === sel;
      const col = A ? A.color : '#e8dcc8';
      this.cards[i] = { x: lx, y, w: lw, h: ih };
      this.drawCard(ctx, lx, y, lw, ih, on, col);
      drawText(ctx, `[${i + 1}]`, lx + 14, y + 22, { size: 13, color: '#a08c70' });
      drawText(ctx, A ? A.name : 'Zufällig', lx + 52, y + 34, { size: 24, weight: 'bold', color: on ? col : '#d8c8b0' });
      drawText(ctx, A ? A.hazardText : 'Jeder Kampf in einer anderen Arena', lx + 52, y + 58, { size: 12, color: '#a8957a' });
    });

    const px = lx + lw + 24, py = ly, pw = W - px - 56, ph = keys.length * (ih + gap) - gap;
    const A = ARENA_TYPES[keys[sel]];
    this.drawCard(ctx, px, py, pw, ph, true, A ? A.color : '#e8dcc8');
    const tx = px + 14, ty = py + 14, tw = pw - 28, th = 230;
    ctx.save();
    roundRectPath(ctx, tx, ty, tw, th, 10);
    ctx.clip();
    if (A) {
      const floor = Arena.buildFloor(keys[sel], 777);
      // Ausschnitt aus der Arenamitte
      const sw = ARENA.w * 0.62;
      const sh = (sw * th) / tw;
      ctx.drawImage(floor, (ARENA.w - sw) / 2, (ARENA.h - sh) / 2, sw, sh, tx, ty, tw, th);
    } else {
      ARENA_ORDER.forEach((k, i) => {
        const floor = Arena.buildFloor(k, 777);
        const qw = tw / 2, qh = th / 2;
        ctx.drawImage(floor, ARENA.w * 0.3, ARENA.h * 0.3, ARENA.w * 0.4, ARENA.h * 0.4, tx + (i % 2) * qw, ty + Math.floor(i / 2) * qh, qw, qh);
      });
      drawText(ctx, '?', tx + tw / 2, ty + th / 2 + 30, { size: 90, weight: 'bold', align: 'center', color: '#fff2c0', stroke: '#2a1a10', strokeWidth: 8 });
    }
    ctx.restore();
    let sy = ty + th + 42;
    drawText(ctx, A ? A.name : 'Zufällige Arena', px + 24, sy, { size: 32, weight: 'bold', color: A ? A.color : '#f3d6a0' });
    sy += 32;
    drawText(ctx, A ? A.desc : 'Lass dich überraschen – jede Arena hat eigene Gefahren und Hilfsmittel.', px + 24, sy, { size: 15, color: '#e8dccb' });
    if (A) {
      sy += 28;
      drawText(ctx, 'Gefahr: ' + A.hazardText, px + 24, sy, { size: 14, color: '#ff9a7a' });
      sy += 24;
      drawText(ctx, 'Hilfe: ' + A.interactText, px + 24, sy, { size: 14, weight: 'bold', color: '#9fe08a' });
    }
    drawText(ctx, `Klicken oder 1–${keys.length} drücken  ·  W / S + Enter  ·  Esc: zurück`, W / 2, ly + ph + 40, { size: 17, align: 'center', color: '#f3d6a0' });
  },

  drawPreview(ctx, key, cx, cy, sel, game, scale = 1) {
    let m = this.previews[key];
    if (!m) {
      m = this.previews[key] = new Monster(key, 0, 0);
      m.facing = Math.PI + Math.sin(game.realTime * 0.7) * 0.5;
      if (m.type.init) m.type.init(m);
      for (let i = 0; i < 60; i++) if (m.type.animate) m.type.animate(m, 1 / 60);
    }
    m.x = 0;
    m.y = 0;
    m.anim = game.realTime;
    m.facing = Math.PI + Math.sin(game.realTime * 0.7) * 0.5;
    if (sel) m.walk += 1.5;
    if (m.type.animate) for (let i = 0; i < 4; i++) m.type.animate(m, 1 / 60);
    m.resetPose();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    m.draw(ctx);
    ctx.restore();
  },

  // ---------------- Overlays ----------------
  drawPause(ctx, game) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, W, H);
    if (game.mp) {
      drawText(ctx, 'MENÜ', W / 2, H / 2 - 70, { size: 56, weight: 'bold', align: 'center', color: '#f3d6a0' });
      drawText(ctx, 'Der Kampf läuft weiter!', W / 2, H / 2 - 20, { size: 20, align: 'center', color: '#ff9a7a' });
      const leave = Net.isHost ? 'M: Kampf abbrechen (alle zurück in die Lobby)' : 'M: Lobby verlassen';
      drawText(ctx, `Esc: Zurück zum Kampf   ·   O: Optionen   ·   ${leave}`, W / 2, H / 2 + 25, { size: 19, align: 'center', color: '#e0d4c0' });
      this.drawPauseCombos(ctx, game.player, H / 2 + 60);
      return;
    }
    drawText(ctx, 'PAUSE', W / 2, 150, { size: 56, weight: 'bold', align: 'center', color: '#f3d6a0' });
    drawText(ctx, 'Esc: Weiter   ·   R: Neustart   ·   O: Optionen   ·   M: Hauptmenü', W / 2, 210, { size: 20, align: 'center', color: '#e0d4c0' });
    drawText(ctx, `N: Musik ${Sound.musicOn ? 'an' : 'aus'}   ·   B: Soundeffekte ${Sound.sfxOn ? 'an' : 'aus'}`, W / 2, 242, { size: 17, align: 'center', color: '#bfae92' });
    this.drawPauseCombos(ctx, game.player, 290);
  },

  drawPauseCombos(ctx, p, y) {
    const w = p.weapon;
    const x = W / 2 - 260;
    ctx.fillStyle = 'rgba(36,26,20,0.92)';
    roundRectPath(ctx, x - 24, y, 568, 228, 10);
    ctx.fill();
    drawText(ctx, `Kombos: ${w.name}`, x, y + 24, { size: 17, weight: 'bold', color: w.color });
    const cy = drawComboList(ctx, w, x, y + 58, 28, 170);
    drawKeys(ctx, 'B', x, cy);
    drawText(ctx, `${w.moves[w.burst].name} (Leiste „${w.gauge.name}“ voll)`, x + 170, cy, { size: 15, weight: 'bold', color: w.color });
  },

  drawEnd(ctx, game) {
    const win = game.state === 'win';
    const m = game.monster;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(0, 0, W, H);
    drawText(ctx, win ? 'SIEG!' : 'NIEDERLAGE', W / 2, 150, { size: 72, weight: 'bold', align: 'center', color: win ? '#ffe27a' : '#ff6a4a', stroke: '#000', strokeWidth: 8 });
    drawText(ctx, win ? `${m.name} wurde bezwungen.` : `${m.name} war diesmal stärker.`, W / 2, 212, { size: 22, align: 'center', color: '#e8dcc8' });

    if (game.mp) { this.drawTeamResults(ctx, game, win); return; }

    const s = game.player.stats;
    const rows = [
      ['Waffe', game.player.weapon.name],
      ['Gegner', `${m.name} (${diffInfo(m.type).name})`],
      ['Kampfzeit', formatTime(game.time)],
      ['Schaden ausgeteilt', String(s.damage)],
      ['Stärkster Treffer', String(s.maxHit)],
      ['Schwachstellen-Treffer', String(s.weakHits)],
      ['Teile zerbrochen', `${Object.keys(m.broken).length} / ${(m.type.breaks || []).length}`],
      ['Treffer eingesteckt', String(s.hitsTaken)],
      ['Ausweichrollen', String(s.dodges)],
    ];
    if (game.player.weaponKey === 'lance') rows.push(['Konter', String(s.counters)]);
    if (!win) rows.push([`Restleben ${m.name}`, Math.ceil((m.hp / m.maxHp) * 100) + ' %']);

    let y = 268;
    for (const [k, v] of rows) {
      drawText(ctx, k, W / 2 - 20, y, { size: 19, align: 'right', color: '#bfae92' });
      drawText(ctx, v, W / 2 + 20, y, { size: 19, weight: 'bold', color: '#ffffff' });
      y += 30;
    }
    drawText(ctx, 'R: Nochmal   ·   M: Hauptmenü', W / 2, y + 30, { size: 22, align: 'center', color: '#f3d6a0' });
  },

  drawTeamResults(ctx, game, win) {
    const m = game.monster;
    drawText(ctx, `${diffInfo(m.type).name} · ${game.players.length} Jäger · Kampfzeit ${formatTime(game.time)}`
      + (win ? '' : ` · Restleben ${Math.ceil((m.hp / m.maxHp) * 100)} %`), W / 2, 248, { size: 17, align: 'center', color: '#bfae92' });
    const cols = [['Jäger', 190, 'left'], ['Waffe', 390, 'left'], ['Schaden', 620, 'right'], ['Schwachst.', 740, 'right'],
      ['Brüche', 840, 'right'], ['Aufgeholfen', 960, 'right'], ['Eingesteckt', 1070, 'right'], ['Ohnm.', 1150, 'right']];
    let y = 300;
    for (const [label, x, align] of cols) drawText(ctx, label, x, y, { size: 15, weight: 'bold', align, color: '#a08c70' });
    const best = Math.max(...game.players.map((q) => q.stats.damage));
    for (const q of game.players) {
      y += 36;
      const s = q.stats;
      const vals = [q.name, q.weapon.name, String(s.damage), String(s.weakHits), String(s.breaks || 0), String(s.revives || 0), String(s.hitsTaken), String(s.faints)];
      cols.forEach(([, x, align], i) => {
        const color = i === 0 ? q.colors.ui : (i === 2 && s.damage === best && best > 0 ? '#ffe27a' : '#ffffff');
        drawText(ctx, vals[i], x, y, { size: 19, weight: i === 0 ? 'bold' : 'normal', align, color });
      });
    }
    const footer = Net.isHost ? 'R: Nochmal   ·   Enter / M: Zurück in die Lobby' : 'Warte auf den Host …   ·   Esc: Lobby verlassen';
    drawText(ctx, footer, W / 2, y + 70, { size: 22, align: 'center', color: '#f3d6a0' });
  },

  // ---------------- Kurzmeldungen ----------------
  toast(text) {
    this.toasts.push({ text, life: 2.6 });
    if (this.toasts.length > 4) this.toasts.shift();
  },

  updateToasts(dt) {
    for (const t of this.toasts) t.life -= dt;
    this.toasts = this.toasts.filter((t) => t.life > 0);
  },

  drawToasts(ctx) {
    this.toasts.forEach((t, i) => {
      const y = H - 120 - (this.toasts.length - 1 - i) * 38;
      ctx.globalAlpha = Math.min(1, t.life / 0.4);
      ctx.font = `bold 17px ${FONT}`;
      const w = ctx.measureText(t.text).width + 36;
      ctx.fillStyle = 'rgba(20,14,10,0.88)';
      roundRectPath(ctx, W / 2 - w / 2, y - 16, w, 32, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(243,214,160,0.5)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      drawText(ctx, t.text, W / 2, y, { size: 17, weight: 'bold', align: 'center', color: '#f3d6a0' });
      ctx.globalAlpha = 1;
    });
  },

  // ---------------- Menülisten ----------------
  drawMenuList(ctx, items, sel, y0, w = 440) {
    const h = 64;
    const gap = 14;
    const x = (W - w) / 2;
    this.cards = [];
    items.forEach((it, i) => {
      const y = y0 + i * (h + gap);
      this.cards.push({ x, y, w, h });
      this.drawCard(ctx, x, y, w, h, sel === i, '#f3d6a0');
      drawText(ctx, it.label, W / 2, y + (it.sub ? 24 : h / 2), { size: 24, weight: 'bold', align: 'center', color: sel === i ? '#ffe9c0' : '#d8c8b0' });
      if (it.sub) drawText(ctx, it.sub, W / 2, y + 47, { size: 13, align: 'center', color: '#a8957a' });
    });
  },

  drawTitle(ctx, game) {
    this.drawBackground(ctx, game);
    drawText(ctx, 'Ein Monster-Kampfspiel', W / 2, 118, { size: 20, align: 'center', color: '#c8b89c' });
    this.drawMenuList(ctx, [
      { label: 'Einzelspieler', sub: 'Allein gegen ein Monster deiner Wahl' },
      { label: 'Mehrspieler', sub: `Bis zu ${NET_MAX_PLAYERS} Jäger – Lobby per Code` },
      { label: 'Optionen', sub: 'Lautstärke, Name, Bildschirm' },
    ], this.titleIndex, 200);
    drawText(ctx, 'W / S + Enter oder klicken', W / 2, 470, { size: 16, align: 'center', color: '#f3d6a0' });
    drawText(ctx, 'WASD bewegen  ·  Maus zielen  ·  Linke/rechte Maustaste (oder J/K)  ·  Leertaste/Shift ausweichen  ·  Q Heiltrank  ·  Esc Pause',
      W / 2, 640, { size: 13, align: 'center', color: '#9c8b74' });
    drawText(ctx, `Spielername: ${Settings.name}`, W / 2, 668, { size: 13, align: 'center', color: '#7c6b54' });
  },

  drawMpMenu(ctx, game) {
    this.drawBackground(ctx, game);
    drawText(ctx, 'Mehrspieler', W / 2, 124, { size: 24, weight: 'bold', align: 'center', color: '#d8c8b0' });
    drawText(ctx, `Du spielst als „${Settings.name}“`, W / 2, 156, { size: 16, align: 'center', color: '#a8957a' });
    this.drawMenuList(ctx, [
      { label: 'Lobby erstellen', sub: 'Du bekommst einen Code für deine Freunde' },
      { label: 'Lobby beitreten', sub: 'Code eingeben, den dir jemand geschickt hat' },
      { label: 'Optionen', sub: 'z. B. Spielername ändern' },
      { label: 'Zurück' },
    ], this.mpIndex, 190);
    if (Net.error) {
      drawText(ctx, Net.error, W / 2, 530, { size: 18, weight: 'bold', align: 'center', color: '#ff7a5a' });
    }
    drawText(ctx, 'Im Kampf: Liegt ein Mitspieler am Boden, stell dich neben ihn und halte E, um ihm aufzuhelfen.',
      W / 2, 578, { size: 14, align: 'center', color: '#9fd8a8' });
    drawText(ctx, 'Braucht eine Internetverbindung. Wer die Lobby erstellt, ist Host und berechnet den Kampf –',
      W / 2, 600, { size: 14, align: 'center', color: '#9c8b74' });
    drawText(ctx, 'der Host sollte das Spiel deshalb im Vordergrund lassen. Je mehr Jäger, desto stärker das Monster.',
      W / 2, 622, { size: 14, align: 'center', color: '#9c8b74' });
    drawText(ctx, 'Esc: zurück', W / 2, 670, { size: 15, align: 'center', color: '#7c6b54' });
  },

  drawJoin(ctx, game) {
    this.drawBackground(ctx, game);
    drawText(ctx, 'Lobby beitreten', W / 2, 140, { size: 28, weight: 'bold', align: 'center', color: '#d8c8b0' });
    drawText(ctx, 'Gib den Lobbycode ein (Strg+V zum Einfügen geht auch)', W / 2, 186, { size: 17, align: 'center', color: '#a8957a' });
    const bw = 72, gap = 14;
    const x0 = (W - (bw * NET_CODE_LEN + gap * (NET_CODE_LEN - 1))) / 2;
    for (let i = 0; i < NET_CODE_LEN; i++) {
      const x = x0 + i * (bw + gap);
      const active = i === game.joinCode.length;
      this.drawCard(ctx, x, 230, bw, 92, active, '#f3d6a0');
      const ch = game.joinCode[i];
      if (ch) drawText(ctx, ch, x + bw / 2, 278, { size: 48, weight: 'bold', align: 'center', color: '#ffe9c0' });
      else if (active && Math.floor(game.realTime * 2) % 2 === 0) {
        ctx.fillStyle = '#f3d6a0';
        ctx.fillRect(x + bw / 2 - 14, 300, 28, 4);
      }
    }
    const ready = game.joinCode.length === NET_CODE_LEN;
    this.cards = [{ x: W / 2 - 160, y: 370, w: 320, h: 58 }];
    this.drawCard(ctx, W / 2 - 160, 370, 320, 58, ready, '#8fd36a');
    drawText(ctx, 'Beitreten (Enter)', W / 2, 399, { size: 22, weight: 'bold', align: 'center', color: ready ? '#d8ffc0' : '#6c6050' });
    drawText(ctx, 'Esc: zurück', W / 2, 470, { size: 15, align: 'center', color: '#7c6b54' });
  },

  drawConnecting(ctx, game) {
    this.drawBackground(ctx, game);
    const dots = '.'.repeat(1 + (Math.floor(game.realTime * 3) % 3));
    drawText(ctx, (Net.status || 'Verbinde') + dots, W / 2, H / 2 - 10, { size: 26, weight: 'bold', align: 'center', color: '#f3d6a0' });
    drawText(ctx, 'Esc: abbrechen', W / 2, H / 2 + 40, { size: 16, align: 'center', color: '#9c8b74' });
  },

  // ---------------- Lobby ----------------
  drawLobby(ctx, game) {
    this.drawBackground(ctx, game);
    const lobby = Net.lobby;
    this.cards = [];

    drawText(ctx, 'Lobbycode:', W / 2 - 80, 128, { size: 22, align: 'right', color: '#c8b89c' });
    drawText(ctx, Net.code, W / 2 - 66, 128, { size: 38, weight: 'bold', color: '#ffe9c0', stroke: '#3a1a10', strokeWidth: 5 });
    drawText(ctx, `C: Einladungslink kopieren  ·  ${inviteLink()}`, W / 2, 162, { size: 13, align: 'center', color: '#9c8b74' });

    // Spielerplätze
    const cw = 270, ch = 118, gap = 16;
    const x0 = (W - (cw * NET_MAX_PLAYERS + gap * (NET_MAX_PLAYERS - 1))) / 2;
    for (let i = 0; i < NET_MAX_PLAYERS; i++) {
      const x = x0 + i * (cw + gap);
      const y = 186;
      const e = lobby.players[i];
      const col = e ? PLAYER_COLORS[e.id].ui : 'rgba(255,255,255,0.2)';
      this.drawCard(ctx, x, y, cw, ch, e && e.id === Net.slot, col);
      if (!e) {
        drawText(ctx, 'frei', x + cw / 2, y + ch / 2, { size: 18, align: 'center', color: 'rgba(255,255,255,0.25)' });
        continue;
      }
      ctx.fillStyle = col;
      ctx.fillRect(x + 12, y + 14, 8, ch - 28);
      const tag = (e.id === 0 ? 'Host' : '') + (e.id === Net.slot ? (e.id === 0 ? ' · Du' : 'Du') : '');
      drawText(ctx, e.name, x + 32, y + 28, { size: 20, weight: 'bold', color: col });
      if (tag) drawText(ctx, tag, x + cw - 14, y + 28, { size: 13, align: 'right', color: '#a8957a' });
      ctx.save();
      ctx.translate(x + 74, y + 78);
      ctx.scale(0.5, 0.5);
      this.drawWeaponIcon(ctx, e.weapon, 0, 0, 0);
      ctx.restore();
      drawText(ctx, WEAPONS[e.weapon].name, x + 118, y + 80, { size: 16, color: WEAPONS[e.weapon].color });
    }

    // eigene Waffe (Klickflächen 0 … Anzahl-1)
    const me = lobby.players.find((p) => p.id === Net.slot);
    const myWeapon = me ? me.weapon : game.weaponKey;
    drawText(ctx, `Deine Waffe  (A / D, 1–${WEAPON_ORDER.length} oder klicken)`, W / 2, 330, { size: 16, align: 'center', color: '#c8b89c' });
    const wg = 10, wh = 92;
    const ww = Math.min(150, (W - 80 - wg * (WEAPON_ORDER.length - 1)) / WEAPON_ORDER.length);
    const wx0 = (W - (ww * WEAPON_ORDER.length + wg * (WEAPON_ORDER.length - 1))) / 2;
    WEAPON_ORDER.forEach((key, i) => {
      const x = wx0 + i * (ww + wg);
      const y = 348;
      const sel = key === myWeapon;
      this.cards.push({ x, y, w: ww, h: wh });
      this.drawCard(ctx, x, y, ww, wh, sel, WEAPONS[key].color);
      ctx.save();
      ctx.translate(x + ww / 2, y + 38);
      ctx.scale(0.45, 0.45);
      this.drawWeaponIcon(ctx, key, 0, 0, sel ? game.realTime : 0);
      ctx.restore();
      drawText(ctx, WEAPONS[key].name, x + ww / 2, y + 76, { size: 14, weight: sel ? 'bold' : 'normal', align: 'center', color: sel ? WEAPONS[key].color : '#bfae92' });
    });

    // Monster und Arena (Host wählt; Klickflächen siehe LOBBY_CARDS)
    const T = MONSTER_TYPES[lobby.monsterKey] || MONSTER_TYPES.grubbel;
    const n = Math.max(1, lobby.players.length);
    const sc = mpScaling(n);
    const mw = 560, mh = 78, my = 452;
    const mx = (W - mw) / 2;
    const host = Net.isHost;
    this.drawCard(ctx, mx, my, mw, mh, false, '#f3d6a0');
    drawText(ctx, 'Gegner', mx + 20, my + 20, { size: 13, color: '#a08c70' });
    drawText(ctx, T.name, mx + 20, my + 48, { size: 26, weight: 'bold', color: '#f3d6a0' });
    ctx.font = `bold 26px ${FONT}`;
    const D = diffInfo(T);
    drawStars(ctx, mx + 36 + ctx.measureText(T.name).width, my + 46, T.difficulty, T.difficulty, D.color);
    drawText(ctx, D.name, mx + mw - 20, my + 46, { size: 16, weight: 'bold', align: 'right', color: D.color });
    const scaleText = n === 1 ? 'Allein: normale Stärke'
      : `Für ${n} Jäger: Leben ×${sc.hp.toFixed(1).replace('.', ',')}  ·  Schaden +${Math.round((sc.dmg - 1) * 100)} %  ·  kürzere Pausen`;
    drawText(ctx, scaleText, mx + 20, my + 68, { size: 13, color: '#ffb070' });

    const AT = ARENA_TYPES[lobby.arenaKey];
    const ay = 538, ah = 44;
    this.drawCard(ctx, mx, ay, mw, ah, false, AT ? AT.color : '#d8c8b0');
    drawText(ctx, 'Arena', mx + 20, ay + 28, { size: 13, color: '#a08c70' });
    drawText(ctx, AT ? AT.name : 'Zufällig', mx + 80, ay + 29, { size: 19, weight: 'bold', color: AT ? AT.color : '#e8dcc8' });
    drawText(ctx, AT ? AT.hazardText : 'Jeder Kampf in einer anderen Arena', mx + mw - 18, ay + 28, { size: 12, align: 'right', color: '#bfae92' });

    if (host) {
      for (const [i, ax, sym, y, h] of [[LOBBY_CARDS.mPrev, mx - 62, '◀', my + 9, 60], [LOBBY_CARDS.mNext, mx + mw + 12, '▶', my + 9, 60],
        [LOBBY_CARDS.aPrev, mx - 62, '◀', ay, ah], [LOBBY_CARDS.aNext, mx + mw + 12, '▶', ay, ah]]) {
        this.cards[i] = { x: ax, y, w: 50, h };
        this.drawCard(ctx, ax, y, 50, h, false, '#f3d6a0');
        drawText(ctx, sym, ax + 25, y + h / 2 + 7, { size: 20, align: 'center', color: '#f3d6a0' });
      }
      const sx = W / 2 - 180;
      this.cards[LOBBY_CARDS.start] = { x: sx, y: 596, w: 360, h: 50 };
      this.drawCard(ctx, sx, 596, 360, 50, true, '#8fd36a');
      drawText(ctx, 'Kampf starten (Enter)', W / 2, 621 + 7, { size: 22, weight: 'bold', align: 'center', color: '#d8ffc0' });
      drawText(ctx, 'W / S: Gegner  ·  T: Arena  ·  O: Optionen  ·  Esc: Lobby schließen', W / 2, 676, { size: 14, align: 'center', color: '#9c8b74' });
    } else {
      drawText(ctx, 'Warte, bis der Host den Kampf startet …', W / 2, 624, { size: 20, align: 'center', color: '#f3d6a0' });
      drawText(ctx, 'O: Optionen  ·  Esc: Lobby verlassen', W / 2, 676, { size: 14, align: 'center', color: '#9c8b74' });
    }
    drawText(ctx, `${lobby.players.length} / ${NET_MAX_PLAYERS} Jäger`, W - 24, 128, { size: 16, align: 'right', color: '#c8b89c' });
  },

  // ---------------- Optionen ----------------
  drawOptions(ctx, game) {
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(0, 0, W, H);
    const pw = 700, ph = 620;
    const px = (W - pw) / 2, py = (H - ph) / 2;
    ctx.fillStyle = 'rgba(36,26,20,0.97)';
    roundRectPath(ctx, px, py, pw, ph, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(243,214,160,0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
    drawText(ctx, 'OPTIONEN', W / 2, py + 40, { size: 32, weight: 'bold', align: 'center', color: '#f3d6a0' });

    this.cards = [];
    this.sliderRect = { x: px + 330, w: 250 };
    const rh = 50;
    OPTION_ITEMS.forEach((it, i) => {
      const y = py + 78 + i * (rh + 6);
      const sel = this.optionIndex === i;
      this.cards.push({ x: px + 20, y, w: pw - 40, h: rh });
      ctx.fillStyle = sel ? 'rgba(90,64,44,0.9)' : 'rgba(255,255,255,0.03)';
      roundRectPath(ctx, px + 20, y, pw - 40, rh, 8);
      ctx.fill();
      const cy = y + rh / 2;
      drawText(ctx, it.label, px + 44, cy, { size: 19, weight: sel ? 'bold' : 'normal', color: sel ? '#ffe9c0' : '#d8c8b0' });
      const s = this.sliderRect;
      if (it.kind === 'slider') {
        const v = Settings[it.key];
        ctx.fillStyle = '#2a2420';
        ctx.fillRect(s.x, cy - 5, s.w, 10);
        ctx.fillStyle = sel ? '#f3c060' : '#b89048';
        ctx.fillRect(s.x, cy - 5, s.w * v, 10);
        ctx.fillStyle = '#ffe9c0';
        fillCircle(ctx, s.x + s.w * v, cy, 9);
        drawText(ctx, Math.round(v * 100) + ' %', px + pw - 44, cy, { size: 17, align: 'right', color: '#e8dccb' });
      } else if (it.kind === 'toggle') {
        drawText(ctx, Settings[it.key] ? 'An' : 'Aus', s.x, cy, { size: 19, weight: 'bold', color: Settings[it.key] ? '#8fd36a' : '#ff8a6a' });
      } else if (it.kind === 'text') {
        ctx.fillStyle = this.editingName ? '#1a1410' : 'rgba(0,0,0,0.3)';
        ctx.fillRect(s.x, cy - 17, s.w + 60, 34);
        if (this.editingName) {
          ctx.strokeStyle = '#f3c060';
          ctx.lineWidth = 2;
          ctx.strokeRect(s.x, cy - 17, s.w + 60, 34);
        }
        const caret = this.editingName && Math.floor(game.realTime * 2) % 2 === 0 ? '|' : '';
        drawText(ctx, Settings.name + caret, s.x + 10, cy, { size: 18, color: '#ffffff' });
      } else if (it.key === 'fullscreen') {
        drawText(ctx, document.fullscreenElement ? 'An' : 'Aus', s.x, cy, { size: 19, weight: 'bold', color: '#d8c8b0' });
      }
    });
    const hint = this.editingName
      ? 'Name eintippen  ·  Enter: fertig'
      : 'W / S wählen  ·  A / D ändern  ·  Enter / Klick  ·  Esc schließen';
    drawText(ctx, hint, W / 2, py + ph - 24, { size: 14, align: 'center', color: '#a8957a' });
  },
};
