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

const DIFF_COLORS = ['#ffffff', '#8fd36a', '#f0b23c', '#ff5a3a'];

const UI = {
  trailP: 1,
  trailM: 1,
  weaponIndex: 0,
  monsterIndex: 0,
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
    return this.cards.findIndex((c) => mx >= c.x && mx <= c.x + c.w && my >= c.y && my <= c.y + c.h);
  },

  // ---------------- Kampf-HUD ----------------
  drawHUD(ctx, game) {
    const p = game.player;
    const m = game.monster;

    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    roundRectPath(ctx, 14, 14, 344, 86, 8);
    ctx.fill();
    const title = game.mp ? `${p.name} · ${p.weapon.name}` : p.weapon.name;
    drawText(ctx, title, 28, 32, { size: 16, weight: 'bold', color: game.mp ? p.colors.ui : p.weapon.color });
    drawText(ctx, `${Math.ceil(p.hp)} / ${p.maxHp}`, 342, 32, { size: 14, align: 'right', color: '#e8dcd0' });
    drawBar(ctx, 28, 46, 314, 18, p.hp / p.maxHp, this.trailP, '#d9463a', '#f3d6a0');
    const lowSt = p.st < p.weapon.dodgeCost;
    const stColor = lowSt ? (Math.floor(game.realTime * 6) % 2 ? '#8a7a30' : '#c9a83a') : '#e8c547';
    drawBar(ctx, 28, 74, 314, 10, p.st / p.maxSt, 0, stColor, '#000');
    drawText(ctx, 'Ausdauer', 28, 92, { size: 11, color: '#bfb39a' });

    if (game.mp) this.drawTeam(ctx, game);

    // Monster-Leiste unten
    const T = m.type;
    const bw = 620;
    const bx = (W - bw) / 2;
    const by = H - 52;
    drawText(ctx, m.name, bx, by - 16, { size: 20, weight: 'bold', color: '#f0e2c8', stroke: 'rgba(0,0,0,0.8)' });
    ctx.font = `bold 20px ${FONT}`;
    drawStars(ctx, bx + ctx.measureText(m.name).width + 22, by - 16, T.difficulty, 3, DIFF_COLORS[T.difficulty]);
    if (m.enraged && m.alive) {
      ctx.globalAlpha = 0.6 + Math.sin(game.realTime * 8) * 0.4;
      drawText(ctx, 'WÜTEND', bx + bw, by - 16, { size: 18, weight: 'bold', align: 'right', color: '#ff4a2a', stroke: 'rgba(0,0,0,0.8)' });
      ctx.globalAlpha = 1;
    }
    drawBar(ctx, bx, by, bw, 16, m.hp / m.maxHp, this.trailM, m.enraged ? '#e0452c' : '#b5602d', '#f3d6a0');
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillRect(bx + bw / 2 - 1, by - 3, 2, 22);
    drawText(ctx, T.weakText, W / 2, by + 30, { size: 13, align: 'center', color: '#ffc890', stroke: 'rgba(0,0,0,0.7)', strokeWidth: 3 });

    // Steuerungshinweise + Zeit oben rechts
    p.weapon.hint.forEach((line, i) => {
      drawText(ctx, line, W - 18, 26 + i * 20, { size: 14, align: 'right', color: 'rgba(240,230,210,0.85)', stroke: 'rgba(0,0,0,0.6)', strokeWidth: 3 });
    });
    const music = Sound.musicOn ? 'an' : 'aus';
    const sfx = Sound.sfxOn ? 'an' : 'aus';
    drawText(ctx, `Zeit ${formatTime(game.time)}  ·  Esc: ${game.mp ? 'Menü' : 'Pause'}  ·  N: Musik ${music}  ·  B: Effekte ${sfx}`, W - 18, 70,
      { size: 13, align: 'right', color: 'rgba(240,230,210,0.6)', stroke: 'rgba(0,0,0,0.6)', strokeWidth: 3 });

    // Mehrspieler: eigene Ohnmacht
    if (game.mp && !p.alive && game.state === 'fight') {
      const txt = p.respawnT > 0 ? `Ohnmächtig – Wiedereinstieg in ${Math.ceil(p.respawnT)} s` : 'Ohnmächtig';
      drawText(ctx, txt, W / 2, H / 2 + 60, { size: 26, weight: 'bold', align: 'center', color: '#ffb0a0', stroke: '#000', strokeWidth: 5 });
    }
  },

  // Mitspieler-Liste und gemeinsame Ohnmachten (Mehrspieler)
  drawTeam(ctx, game) {
    const others = game.players.filter((q) => q !== game.player);
    let y = 112;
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
        const t = q.respawnT > 0 ? `zurück in ${Math.ceil(q.respawnT)} s` : 'K.O.';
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
    for (const q of game.players) {
      if (q === game.player) continue;
      drawText(ctx, q.name, q.x, q.y - 36, { size: 13, weight: 'bold', align: 'center', color: q.colors.ui, stroke: 'rgba(0,0,0,0.8)', strokeWidth: 3 });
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
    drawText(ctx, 'Schritt 1 von 2: Wähle deine Waffe', W / 2, 124, { size: 20, align: 'center', color: '#d8c8b0' });

    const cw = 228, ch = 368, gap = 12;
    const x0 = (W - (cw * 5 + gap * 4)) / 2;
    const y0 = 158;
    this.cards = [];
    WEAPON_ORDER.forEach((key, i) => {
      const w = WEAPONS[key];
      const x = x0 + i * (cw + gap);
      const sel = this.weaponIndex === i;
      this.cards.push({ x, y: y0, w: cw, h: ch });
      this.drawCard(ctx, x, y0, cw, ch, sel, w.color);

      drawText(ctx, `[${i + 1}]`, x + 14, y0 + 22, { size: 14, color: '#a08c70' });
      this.drawWeaponIcon(ctx, key, x + cw / 2, y0 + 72, sel ? game.realTime : 0);
      drawText(ctx, w.name, x + cw / 2, y0 + 130, { size: 22, weight: 'bold', align: 'center', color: w.color });
      drawText(ctx, w.tagline, x + cw / 2, y0 + 156, { size: 13, align: 'center', color: '#cbbba0' });

      let sy = y0 + 188;
      for (const [label, val] of Object.entries(w.stats)) {
        drawText(ctx, label, x + 16, sy, { size: 13, color: '#bfae92' });
        for (let k = 0; k < 3; k++) {
          ctx.fillStyle = k < val ? w.color : 'rgba(255,255,255,0.12)';
          ctx.fillRect(x + 104 + k * 37, sy - 4, 31, 8);
        }
        sy += 21;
      }
      sy += 12;
      for (const line of w.info) {
        drawText(ctx, '• ' + line, x + 14, sy, { size: 13, color: '#e8dccb' });
        sy += 20;
      }
    });

    drawText(ctx, 'Klicken oder 1–5 drücken  ·  A / D + Enter  ·  Esc: zurück', W / 2, y0 + ch + 34, { size: 17, align: 'center', color: '#f3d6a0' });
    drawText(ctx, 'WASD bewegen  ·  Maus zielen  ·  Linke/rechte Maustaste (oder J/K)  ·  Leertaste/Shift ausweichen  ·  Esc Pause  ·  N Musik  ·  B Effekte',
      W / 2, y0 + ch + 64, { size: 13, align: 'center', color: '#9c8b74' });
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
    }
    ctx.restore();
  },

  // ---------------- Schritt 2: Monsterauswahl ----------------
  drawMonsterSelect(ctx, game) {
    this.drawBackground(ctx, game);
    const wName = WEAPONS[game.weaponKey].name;
    drawText(ctx, `Schritt 2 von 2: Wähle deinen Gegner  (Waffe: ${wName})`, W / 2, 124, { size: 20, align: 'center', color: '#d8c8b0' });

    const cw = 380, ch = 400, gap = 24;
    const x0 = (W - (cw * 3 + gap * 2)) / 2;
    const y0 = 158;
    this.cards = [];
    MONSTER_ORDER.forEach((key, i) => {
      const T = MONSTER_TYPES[key];
      const x = x0 + i * (cw + gap);
      const sel = this.monsterIndex === i;
      const col = DIFF_COLORS[T.difficulty];
      this.cards.push({ x, y: y0, w: cw, h: ch });
      this.drawCard(ctx, x, y0, cw, ch, sel, col);

      // Vorschau
      ctx.save();
      roundRectPath(ctx, x + 4, y0 + 4, cw - 8, 190, 10);
      ctx.clip();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(x, y0, cw, 200);
      this.drawPreview(ctx, key, x + cw / 2 + 30, y0 + 105, sel, game);
      ctx.restore();

      drawText(ctx, `[${i + 1}]`, x + 14, y0 + 22, { size: 14, color: '#a08c70' });
      drawText(ctx, T.name, x + 24, y0 + 228, { size: 30, weight: 'bold', color: '#f3d6a0' });
      drawStars(ctx, x + cw - 72, y0 + 228, T.difficulty, 3, col);
      drawText(ctx, T.diffName, x + cw - 24, y0 + 252, { size: 14, weight: 'bold', align: 'right', color: col });
      let sy = y0 + 280;
      for (const line of T.desc) {
        drawText(ctx, line, x + 24, sy, { size: 15, color: '#e8dccb' });
        sy += 22;
      }
      drawText(ctx, T.special, x + 24, y0 + ch - 52, { size: 13, color: '#d9a0ff' });
      drawText(ctx, T.weakText, x + 24, y0 + ch - 28, { size: 14, weight: 'bold', color: '#ffb070' });
    });

    drawText(ctx, 'Klicken oder 1–3 drücken  ·  A / D + Enter  ·  Esc: zurück', W / 2, y0 + ch + 36, { size: 17, align: 'center', color: '#f3d6a0' });
    drawText(ctx, 'Tipp: Treffer auf Schwachstellen machen mehr Schaden – geh dem Monster in den Rücken, aber pass auf Gegenangriffe auf!',
      W / 2, y0 + ch + 66, { size: 13, align: 'center', color: '#9c8b74' });
  },

  drawPreview(ctx, key, cx, cy, sel, game) {
    let m = this.previews[key];
    if (!m) {
      m = this.previews[key] = new Monster(key, cx, cy);
      m.facing = Math.PI + Math.sin(game.realTime * 0.7) * 0.5;
      if (m.type.init) m.type.init(m);
      for (let i = 0; i < 60; i++) if (m.type.animate) m.type.animate(m, 1 / 60);
    }
    m.x = cx;
    m.y = cy;
    m.anim = game.realTime;
    m.facing = Math.PI + Math.sin(game.realTime * 0.7) * 0.5;
    if (sel) m.walk += 1.5;
    if (m.type.animate) for (let i = 0; i < 4; i++) m.type.animate(m, 1 / 60);
    m.resetPose();
    m.draw(ctx);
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
      return;
    }
    drawText(ctx, 'PAUSE', W / 2, H / 2 - 50, { size: 56, weight: 'bold', align: 'center', color: '#f3d6a0' });
    drawText(ctx, 'Esc: Weiter   ·   R: Neustart   ·   O: Optionen   ·   M: Hauptmenü', W / 2, H / 2 + 10, { size: 20, align: 'center', color: '#e0d4c0' });
    drawText(ctx, `N: Musik ${Sound.musicOn ? 'an' : 'aus'}   ·   B: Soundeffekte ${Sound.sfxOn ? 'an' : 'aus'}`, W / 2, H / 2 + 45, { size: 17, align: 'center', color: '#bfae92' });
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
      ['Gegner', `${m.name} (${m.type.diffName})`],
      ['Kampfzeit', formatTime(game.time)],
      ['Schaden ausgeteilt', String(s.damage)],
      ['Stärkster Treffer', String(s.maxHit)],
      ['Schwachstellen-Treffer', String(s.weakHits)],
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
    drawText(ctx, `${m.type.diffName} · ${game.players.length} Jäger · Kampfzeit ${formatTime(game.time)}`
      + (win ? '' : ` · Restleben ${Math.ceil((m.hp / m.maxHp) * 100)} %`), W / 2, 248, { size: 17, align: 'center', color: '#bfae92' });
    const cols = [['Jäger', 250, 'left'], ['Waffe', 470, 'left'], ['Schaden', 700, 'right'], ['Schwachst.', 820, 'right'],
      ['Eingesteckt', 950, 'right'], ['Ohnmachten', 1070, 'right']];
    let y = 300;
    for (const [label, x, align] of cols) drawText(ctx, label, x, y, { size: 15, weight: 'bold', align, color: '#a08c70' });
    const best = Math.max(...game.players.map((q) => q.stats.damage));
    for (const q of game.players) {
      y += 36;
      const s = q.stats;
      const vals = [q.name, q.weapon.name, String(s.damage), String(s.weakHits), String(s.hitsTaken), String(s.faints)];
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
    drawText(ctx, 'WASD bewegen  ·  Maus zielen  ·  Linke/rechte Maustaste (oder J/K)  ·  Leertaste/Shift ausweichen  ·  Esc Pause',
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

    // eigene Waffe (Klickflächen 0–4)
    const me = lobby.players.find((p) => p.id === Net.slot);
    const myWeapon = me ? me.weapon : game.weaponKey;
    drawText(ctx, 'Deine Waffe  (A / D, 1–5 oder klicken)', W / 2, 330, { size: 16, align: 'center', color: '#c8b89c' });
    const ww = 150, wh = 92, wg = 12;
    const wx0 = (W - (ww * 5 + wg * 4)) / 2;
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

    // Monster (Host wählt: Klickflächen 5 und 6)
    const T = MONSTER_TYPES[lobby.monsterKey] || MONSTER_TYPES.grubbel;
    const n = Math.max(1, lobby.players.length);
    const sc = mpScaling(n);
    const mw = 560, mh = 96, my = 462;
    const mx = (W - mw) / 2;
    const host = Net.isHost;
    this.drawCard(ctx, mx, my, mw, mh, false, '#f3d6a0');
    drawText(ctx, 'Gegner', mx + 20, my + 22, { size: 13, color: '#a08c70' });
    drawText(ctx, T.name, mx + 20, my + 52, { size: 28, weight: 'bold', color: '#f3d6a0' });
    ctx.font = `bold 28px ${FONT}`;
    drawStars(ctx, mx + 36 + ctx.measureText(T.name).width, my + 52, T.difficulty, 3, DIFF_COLORS[T.difficulty]);
    drawText(ctx, T.diffName, mx + mw - 20, my + 52, { size: 16, weight: 'bold', align: 'right', color: DIFF_COLORS[T.difficulty] });
    const scaleText = n === 1 ? 'Allein: normale Stärke'
      : `Für ${n} Jäger: Leben ×${sc.hp.toFixed(1).replace('.', ',')}  ·  Schaden +${Math.round((sc.dmg - 1) * 100)} %  ·  kürzere Pausen`;
    drawText(ctx, scaleText, mx + 20, my + 80, { size: 13, color: '#ffb070' });
    if (host) {
      for (const [i, ax, sym] of [[5, mx - 62, '◀'], [6, mx + mw + 12, '▶']]) {
        this.cards[i] = { x: ax, y: my + 18, w: 50, h: 60 };
        this.drawCard(ctx, ax, my + 18, 50, 60, false, '#f3d6a0');
        drawText(ctx, sym, ax + 25, my + 48, { size: 22, align: 'center', color: '#f3d6a0' });
      }
      const sx = W / 2 - 180;
      this.cards[7] = { x: sx, y: 584, w: 360, h: 56 };
      this.drawCard(ctx, sx, 584, 360, 56, true, '#8fd36a');
      drawText(ctx, 'Kampf starten (Enter)', W / 2, 612, { size: 22, weight: 'bold', align: 'center', color: '#d8ffc0' });
      drawText(ctx, 'W / S: Gegner wechseln  ·  O: Optionen  ·  Esc: Lobby schließen', W / 2, 668, { size: 14, align: 'center', color: '#9c8b74' });
    } else {
      drawText(ctx, 'Warte, bis der Host den Kampf startet …', W / 2, 612, { size: 20, align: 'center', color: '#f3d6a0' });
      drawText(ctx, 'O: Optionen  ·  Esc: Lobby verlassen', W / 2, 668, { size: 14, align: 'center', color: '#9c8b74' });
    }
    drawText(ctx, `${lobby.players.length} / ${NET_MAX_PLAYERS} Jäger`, W - 24, 128, { size: 16, align: 'right', color: '#c8b89c' });
  },

  // ---------------- Optionen ----------------
  drawOptions(ctx, game) {
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(0, 0, W, H);
    const pw = 700, ph = 560;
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
