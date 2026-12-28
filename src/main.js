'use strict';
// Spielschleife, Zustände, Kamera.
// Zustände:
//   title (Hauptmenü) → weapons → monsters → fight → win | lose          (Einzelspieler)
//   title → mpmenu → join / connecting → lobby → fight → win | lose     (Mehrspieler)
// Optionen sind ein Fenster, das über allem liegen kann (Game.optionsOpen).

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const MP_LIVES = 3;   // gemeinsame Ohnmachten im Mehrspieler

const Game = {
  state: 'title',
  mp: false,            // Mehrspielerkampf läuft
  paused: false,        // Einzelspieler: Pause / Mehrspieler: Menüfenster (Spiel läuft weiter)
  optionsOpen: false,
  player: null,         // eigene Figur
  players: [],          // alle Figuren
  monster: null,
  weaponKey: 'greatsword',
  monsterKey: 'grubbel',
  arenaPick: 'random',  // gewählte Arena ('random' = Zufall)
  time: 0,
  realTime: 0,
  lives: MP_LIVES,
  loseT: 0,
  slowmo: 0,            // Einzelspieler: Zeitlupe nach perfektem Ausweichen             // Mehrspieler: Countdown bis zur Niederlage nach der letzten Ohnmacht
  joinCode: '',
  cam: { x: 0, y: 0, cx: 0, cy: 0 },

  // ---------- Übergänge, die auch das Netzwerk auslöst ----------
  toTitle() {
    if (Net.active) Net.leave();
    this.mp = false;
    this.paused = false;
    this.state = 'title';
    Input.textHandler = null;
  },

  backToMpMenu() {
    this.mp = false;
    this.paused = false;
    this.players = [];
    Input.textHandler = null;
    this.state = 'mpmenu';
  },

  enterLobby() {
    this.mp = false;
    this.paused = false;
    Net.recording = false;
    Input.textHandler = null;
    this.state = 'lobby';
  },

  // Mehrspieler: ein Jäger ist umgekippt (nur beim Host aufgerufen). Er liegt erst am Boden –
  // Mitspieler können ihn mit E aufrichten. Liegen alle, zählt es sofort als Ohnmacht.
  onFaint(p) {
    const standing = this.players.filter((q) => q.alive);
    if (!standing.length) {
      for (const q of this.players) if (q.state === 'dead' && (q.downT > 0 || q === p)) this.onBleedOut(q);
      return;
    }
    p.downT = DOWN_TIME;
    p.reviveT = 0;
    FX.banner(`${p.name} ist am Boden!`, '#ff8a6a', 2.0, 'In der Nähe E halten zum Aufhelfen');
  },

  // Keiner hat geholfen: Ohnmacht zählt, Wiedereinstieg am Rand
  onBleedOut(p) {
    p.downT = 0;
    p.stats.faints++;
    p.reviveT = 0;
    if (this.lives <= 0) return;
    this.lives -= 1;
    if (this.lives > 0) {
      p.respawnT = 3;
      FX.banner(`${p.name} ist ohnmächtig!`, '#ff8a6a', 2.0,
        this.lives === 1 ? 'Noch eine Ohnmacht – dann ist der Kampf verloren!' : `Noch ${this.lives} Ohnmachten bis zur Niederlage`);
    } else {
      this.loseT = 1.6;
    }
  },
};

// ---------------- Kampfstart ----------------
function beginFight() {
  FX.reset();
  UI.reset();
  Game.time = 0;
  Game.lives = MP_LIVES;
  Game.loseT = 0;
  Game.slowmo = 0;
  Game.paused = false;
  Game.state = 'fight';
  Game.cam.cx = Game.player.x;
  Game.cam.cy = (Game.player.y + Game.monster.y) / 2;
  updateCamera(1);
  const T = Game.monster.type;
  const sub = Arena.type.name + (Game.mp && Game.players.length > 1 ? ` · verstärkt für ${Game.players.length} Jäger` : '');
  FX.banner(`${T.name} erscheint!`, '#ffb347', 2.2, sub);
  FX.shake(0.3);
  Sound.play('roar');
}

function spawnX(i, n) { return ARENA.w / 2 + (i - (n - 1) / 2) * 90; }

// Arena für den nächsten Kampf: Zufall oder feste Wahl, dazu ein neuer Startwert
function rollArena(pick) {
  const key = ARENA_TYPES[pick] ? pick : ARENA_ORDER[Math.floor(Math.random() * ARENA_ORDER.length)];
  return { key, seed: Math.floor(Math.random() * 1e9) };
}

function startFight() {
  Game.mp = false;
  Game.player = new Player(Game.weaponKey, ARENA.w / 2, ARENA.h * 0.74, new LocalControls(), 0, Settings.name);
  Game.players = [Game.player];
  Game.monster = new Monster(Game.monsterKey, ARENA.w / 2, ARENA.h * 0.32);
  const ar = rollArena(Game.arenaPick);
  Arena.setup(ar.key, ar.seed);
  Arena.reset(Game);
  beginFight();
}

// Host: Kampf für alle in der Lobby starten
function startHostFight() {
  const lp = Net.lobby.players;
  const n = lp.length;
  Game.mp = true;
  Game.players = lp.map((e, i) => {
    let ctrl;
    if (e.id === Net.slot) ctrl = new LocalControls();
    else {
      const c = Net.clients[e.id];
      ctrl = new RemoteControls();
      if (c) c.ctrl = ctrl;
    }
    return new Player(e.weapon, spawnX(i, n), ARENA.h * 0.76, ctrl, e.id, e.name);
  });
  Game.player = Game.players.find((p) => p.id === Net.slot);
  Game.monster = new Monster(Net.lobby.monsterKey, ARENA.w / 2, ARENA.h * 0.32, n);
  const ar = rollArena(Net.lobby.arenaKey);
  Arena.setup(ar.key, ar.seed);
  Arena.reset(Game);
  Net.events = [];
  Net.personal = {};
  Net.broadcast({ t: 'start', monsterKey: Net.lobby.monsterKey, players: lp, arenaKey: ar.key, arenaSeed: ar.seed });
  Net.recording = true;
  Net.sendT = 0;
  beginFight();
}

// Client: Der Host hat den Kampf gestartet – Figuren anlegen, der Rest kommt per Spielstand
Game.startClientFight = function (msg) {
  const n = msg.players.length;
  Game.mp = true;
  Game.players = msg.players.map((e, i) => new Player(e.weapon, spawnX(i, n), ARENA.h * 0.76, null, e.id, e.name));
  Game.player = Game.players.find((p) => p.id === Net.slot) || Game.players[0];
  Game.monster = new Monster(msg.monsterKey, ARENA.w / 2, ARENA.h * 0.32, n);
  Arena.setup(msg.arenaKey, msg.arenaSeed || 1);
  Arena.rocks = [];
  Arena.rubble = [];
  Arena.falling = [];
  Input.textHandler = null;
  Game.optionsOpen = false;
  UI.editingName = false;
  beginFight();
};

// ---------------- Kamera ----------------
function updateCamera(blend) {
  const p = Game.player;
  const m = Game.monster;
  let tx = p.x;
  let ty = p.y;
  if (m.alive) {
    tx = lerp(p.x, m.x, 0.3);
    ty = lerp(p.y, m.y, 0.3);
  }
  Game.cam.cx = lerp(Game.cam.cx, tx, blend);
  Game.cam.cy = lerp(Game.cam.cy, ty, blend);
  Game.cam.x = clamp(Game.cam.cx - W / 2, 0, ARENA.w - W);
  Game.cam.y = clamp(Game.cam.cy - H / 2, 0, ARENA.h - H);
}

// ---------------- Update ----------------
function updateMusicMood() {
  let mood = 'menu';
  if (Game.state === 'fight') mood = Game.monster.enraged ? 'rage' : 'fight';
  else if (Game.state === 'win') mood = 'victory';
  else if (Game.state === 'lose') mood = 'defeat';
  Music.setMood(mood);
  Music.update();
}

const FIGHT_STATES = ['fight', 'win', 'lose'];

function update(dt) {
  if (!Input.textHandler) {
    if (Input.wasPressed('music')) { Sound.toggleMusic(); UI.toast(`Musik ${Sound.musicOn ? 'an' : 'aus'}`); }
    if (Input.wasPressed('sfx')) { Sound.toggleSfx(); UI.toast(`Soundeffekte ${Sound.sfxOn ? 'an' : 'aus'}`); }
  }
  updateMusicMood();
  UI.updateToasts(dt);

  // Eingaben für die eigene Figur sperren, solange ein Menüfenster offen ist
  Input.blocked = Game.optionsOpen || (Game.paused && Game.mp);

  const optionsWereOpen = Game.optionsOpen;
  if (optionsWereOpen) updateOptions();

  if (FIGHT_STATES.includes(Game.state)) {
    if (Net.role === 'client') updateClientFight(dt, optionsWereOpen);
    else updateFight(dt, optionsWereOpen);
  } else if (!optionsWereOpen) {
    updateMenus();
  }
  Input.endFrame();
}

// Kampf berechnen: Einzelspieler und Mehrspieler-Host
function updateFight(dt, menuBusy) {
  const end = Game.state !== 'fight';
  if (!menuBusy) handleFightMenu(end);
  if (!FIGHT_STATES.includes(Game.state)) return;   // Menü hat den Kampf verlassen

  if (Game.paused && !Game.mp) return;   // Einzelspieler-Pause hält alles an

  FX.updateAlways(dt);
  UI.update(dt, Game);
  if (FX.hitstop > 0) {
    FX.hitstop -= dt;
    return; // Tastendrücke bleiben gezählt, bis die Figur sie verarbeitet
  }

  Input.mouse.wx = Input.mouse.x + Game.cam.x;
  Input.mouse.wy = Input.mouse.y + Game.cam.y;

  // Zeitlupe: Spiel läuft kurz mit 30 % Tempo
  if (Game.slowmo > 0) {
    Game.slowmo -= dt;
    dt *= 0.3;
  }

  const m = Game.monster;
  if (end) {
    m.update(dt);
  } else {
    for (const p of Game.players) p.update(dt, Game);
    m.update(dt);
    Arena.update(dt, Game);
    if (Game.players.some((p) => p.alive) && m.alive) Game.time += dt;
  }
  FX.update(dt);
  updateCamera(1 - Math.exp(-5 * dt));

  if (!end) {
    const me = Game.player;
    if (!m.alive && m.t > 2.2) {
      Game.state = 'win';
      Sound.play('fanfare');
    } else if (!Game.mp && !me.alive && me.t > 1.6) {
      Game.state = 'lose';
      Sound.play('defeat');
    } else if (Game.mp && Game.loseT > 0 && (Game.loseT -= dt) <= 0) {
      Game.state = 'lose';
      Sound.play('defeat');
    }
  }
  if (Net.isHost) Net.hostTick(dt);
}

// Mitspieler: nichts berechnen, nur Eingaben schicken und den Spielstand weich darstellen
function updateClientFight(dt, menuBusy) {
  if (!menuBusy) handleFightMenu(Game.state !== 'fight');
  if (Net.role !== 'client' || !FIGHT_STATES.includes(Game.state)) return;
  FX.updateAlways(dt);
  FX.update(dt);
  UI.update(dt, Game);
  Input.mouse.wx = Input.mouse.x + Game.cam.x;
  Input.mouse.wy = Input.mouse.y + Game.cam.y;
  const me = Game.player;
  const pkt = readLocalInputPacket(me.x, me.y);
  if (Input.blocked) { pkt.mx = 0; pkt.my = 0; pkt.aim = null; pkt.down = {}; }
  Net.send({ t: 'in', p: pkt });
  for (const p of Game.players) {
    Net.smooth(p, dt);
    p.anim += dt;
  }
  const m = Game.monster;
  Net.smooth(m, dt);
  if (m.type.animate) m.type.animate(m, dt);
  m.emitEmbers(dt);
  updateCamera(1 - Math.exp(-5 * dt));
}

// Pause / Menüfenster während des Kampfes und Tasten auf dem Endbildschirm
function handleFightMenu(end) {
  const host = Net.isHost;
  const client = Net.role === 'client';
  if (end) {
    if (Game.mp) {
      if (host && Input.wasPressed('restart')) startHostFight();
      else if (host && (Input.wasPressed('confirm') || Input.wasPressed('menu'))) backToLobbyAll();
      else if (client && (Input.wasPressed('pause') || Input.wasPressed('menu'))) Game.toTitle();
    } else if (Input.wasPressed('restart') || Input.wasPressed('confirm')) startFight();
    else if (Input.wasPressed('menu')) Game.toTitle();
    return;
  }
  if (Input.wasPressed('pause')) { Game.paused = !Game.paused; Sound.play('ui'); }
  if (!Game.paused) return;
  if (Input.wasPressed('options')) { openOptions(); return; }
  if (Game.mp) {
    if (Input.wasPressed('menu')) {
      if (host) backToLobbyAll();
      else Game.toTitle();
    }
  } else if (Input.wasPressed('restart')) startFight();
  else if (Input.wasPressed('menu')) Game.toTitle();
}

function backToLobbyAll() {
  Net.broadcast({ t: 'toLobby' });
  Game.enterLobby();
}

// ---------------- Menüs ----------------
// Hover wählt nur aus, wenn die Maus bewegt wurde – sonst würde ein ruhender Zeiger die Tasten übersteuern.
// Liste mit W/S bzw. Pfeiltasten, Maus-Hover, Enter oder Klick. Gibt den gewählten Index oder -1 zurück.
function menuNav(count, key) {
  const hover = UI.hitTest(Input.mouse.x, Input.mouse.y);
  if (hover >= 0 && hover < count && Input.mouseMoved) UI[key] = hover;
  if (Input.wasPressed('up')) { UI[key] = (UI[key] + count - 1) % count; Sound.play('ui'); }
  if (Input.wasPressed('down')) { UI[key] = (UI[key] + 1) % count; Sound.play('ui'); }
  for (let i = 0; i < count && i < 5; i++) if (Input.wasPressed('n' + (i + 1))) return i;
  if (Input.wasPressed('confirm')) return UI[key];
  if (Input.wasPressed('click') && hover >= 0 && hover < count) return hover;
  return -1;
}

function menuSelect(count, indexKey, onPick, vertical = false) {
  const hover = UI.hitTest(Input.mouse.x, Input.mouse.y);
  if (hover >= 0 && Input.mouseMoved) UI[indexKey] = hover;
  if (Input.wasPressed('left')) { UI[indexKey] = (UI[indexKey] + count - 1) % count; Sound.play('ui'); }
  if (Input.wasPressed('right')) { UI[indexKey] = (UI[indexKey] + 1) % count; Sound.play('ui'); }
  if (vertical && Input.wasPressed('up')) { UI[indexKey] = (UI[indexKey] + count - 1) % count; Sound.play('ui'); }
  if (vertical && Input.wasPressed('down')) { UI[indexKey] = (UI[indexKey] + 1) % count; Sound.play('ui'); }
  for (let i = 0; i < count; i++) {
    if (Input.wasPressed('n' + (i + 1))) return onPick(i);
  }
  if (Input.wasPressed('confirm')) return onPick(UI[indexKey]);
  if (Input.wasPressed('click') && hover >= 0) return onPick(hover);
}

// Monsterliste: Das Mausrad verschiebt nur den sichtbaren Ausschnitt. Tasten holen die Auswahl wieder ins Bild.
const WHEEL_ROW = 100;   // so viele Pixel Mausrad = eine Zeile (eine Raste bei üblichen Mäusen)
function scrollMonsterList() {
  if (!Input.wheel) return;
  const max = Math.max(0, MONSTER_ORDER.length - MONSTER_ROWS);
  UI.wheelRest += Input.wheel;
  const rows = Math.trunc(UI.wheelRest / WHEEL_ROW);
  UI.wheelRest -= rows * WHEEL_ROW;
  UI.monsterScroll = clamp(UI.monsterScroll + rows, 0, max);
}

const goBack = () => Input.wasPressed('pause') || Input.wasPressed('back');

function updateMenus() {
  switch (Game.state) {
    case 'title': {
      const pick = menuNav(3, 'titleIndex');
      if (pick === 0) { Game.state = 'weapons'; Sound.play('ui'); }
      else if (pick === 1) { Game.state = 'mpmenu'; Net.error = ''; Sound.play('ui'); }
      else if (pick === 2) openOptions();
      break;
    }
    case 'weapons':
      if (goBack()) { Game.state = 'title'; Sound.play('ui'); return; }
      menuSelect(WEAPON_ORDER.length, 'weaponIndex', (i) => {
        Game.weaponKey = WEAPON_ORDER[i];
        UI.weaponIndex = i;
        Game.state = 'monsters';
        Sound.play('ui');
      });
      break;
    case 'monsters': {
      if (goBack()) { Game.state = 'weapons'; Sound.play('ui'); return; }
      const before = UI.monsterIndex;
      menuSelect(MONSTER_ORDER.length, 'monsterIndex', (i) => {
        Game.monsterKey = MONSTER_ORDER[i];
        UI.monsterIndex = i;
        Game.state = 'arenas';
        Sound.play('ui');
      }, true);
      if (UI.monsterIndex !== before) {
        UI.monsterScroll = clamp(UI.monsterScroll, UI.monsterIndex - MONSTER_ROWS + 1, UI.monsterIndex);
      }
      scrollMonsterList();
      break;
    }
    case 'arenas':
      if (goBack()) { Game.state = 'monsters'; Sound.play('ui'); return; }
      menuSelect(ARENA_ORDER.length + 1, 'arenaIndex', (i) => {
        UI.arenaIndex = i;
        Game.arenaPick = i === 0 ? 'random' : ARENA_ORDER[i - 1];
        startFight();
      }, true);
      break;
    case 'mpmenu': {
      if (goBack()) { Game.state = 'title'; Sound.play('ui'); return; }
      const pick = menuNav(4, 'mpIndex');
      if (pick === 0) { Sound.play('ui'); Game.state = 'connecting'; Net.host(); }
      else if (pick === 1) { Sound.play('ui'); openJoin(''); }
      else if (pick === 2) openOptions();
      else if (pick === 3) { Sound.play('ui'); Game.state = 'title'; }
      break;
    }
    case 'join': {
      if (Input.wasPressed('pause')) { Input.textHandler = null; Game.state = 'mpmenu'; Sound.play('ui'); return; }
      const clickJoin = Input.wasPressed('click') && UI.hitTest(Input.mouse.x, Input.mouse.y) === 0;
      if ((Input.wasPressed('confirm') || clickJoin) && Game.joinCode.length === NET_CODE_LEN) startJoin(Game.joinCode);
      break;
    }
    case 'connecting':
      if (Input.wasPressed('pause') || Input.wasPressed('back')) {
        Net.leave();
        Game.state = 'mpmenu';
        Sound.play('ui');
      }
      break;
    case 'lobby':
      updateLobby();
      break;
  }
}

function openJoin(code) {
  Game.joinCode = code;
  Net.error = '';
  Game.state = 'join';
  Input.textHandler = (ch) => {
    if (ch === '\b') { Game.joinCode = Game.joinCode.slice(0, -1); return; }
    const c = ch.toUpperCase();
    if (/[A-Z0-9]/.test(c) && Game.joinCode.length < NET_CODE_LEN) {
      Game.joinCode += c;
      Sound.play('ui');
    }
  };
}

function startJoin(code) {
  Input.textHandler = null;
  Game.state = 'connecting';
  Net.join(code);
}

// Lobby-Klickflächen (UI.cards): Waffen 0 … n-1, dazu die Knöpfe aus LOBBY_CARDS
const LOBBY_CARDS = { mPrev: 20, mNext: 21, start: 22, aPrev: 23, aNext: 24 };
function updateLobby() {
  if (goBack()) { Sound.play('ui'); Game.toTitle(); Game.state = 'mpmenu'; return; }
  if (Input.wasPressed('options')) { openOptions(); return; }
  if (Input.wasPressed('copy')) copyInvite();

  // eigene Waffe wechseln
  const me = Net.lobby.players.find((p) => p.id === Net.slot);
  let wi = Math.max(0, WEAPON_ORDER.indexOf(me ? me.weapon : Game.weaponKey));
  const hover = UI.hitTest(Input.mouse.x, Input.mouse.y);
  let changed = false;
  if (Input.wasPressed('left')) { wi = (wi + WEAPON_ORDER.length - 1) % WEAPON_ORDER.length; changed = true; }
  if (Input.wasPressed('right')) { wi = (wi + 1) % WEAPON_ORDER.length; changed = true; }
  for (let i = 0; i < WEAPON_ORDER.length; i++) if (Input.wasPressed('n' + (i + 1))) { wi = i; changed = true; }
  if (Input.wasPressed('click') && hover >= 0 && hover < WEAPON_ORDER.length) { wi = hover; changed = true; }
  if (changed) {
    Sound.play('ui');
    Game.weaponKey = WEAPON_ORDER[wi];
    if (me) me.weapon = Game.weaponKey;
    if (Net.isHost) Net.broadcastLobby();
    else Net.send({ t: 'weapon', weapon: Game.weaponKey });
  }

  if (!Net.isHost) return;
  // Host: Monster wählen und starten
  let mi = Math.max(0, MONSTER_ORDER.indexOf(Net.lobby.monsterKey));
  let mChanged = false;
  if (Input.wasPressed('up') || (Input.wasPressed('click') && hover === LOBBY_CARDS.mPrev)) { mi = (mi + MONSTER_ORDER.length - 1) % MONSTER_ORDER.length; mChanged = true; }
  if (Input.wasPressed('down') || (Input.wasPressed('click') && hover === LOBBY_CARDS.mNext)) { mi = (mi + 1) % MONSTER_ORDER.length; mChanged = true; }
  if (mChanged) {
    Sound.play('ui');
    Net.lobby.monsterKey = MONSTER_ORDER[mi];
    Game.monsterKey = Net.lobby.monsterKey;
    Net.broadcastLobby();
  }
  // Arena wählen (T oder Klick auf die Pfeile 8/9): Zufall, dann alle Arenen
  const arenas = ['random', ...ARENA_ORDER];
  let ai = Math.max(0, arenas.indexOf(Net.lobby.arenaKey || 'random'));
  let aChanged = false;
  if (Input.wasPressed('click') && hover === LOBBY_CARDS.aPrev) { ai = (ai + arenas.length - 1) % arenas.length; aChanged = true; }
  if (Input.wasPressed('arena') || (Input.wasPressed('click') && hover === LOBBY_CARDS.aNext)) { ai = (ai + 1) % arenas.length; aChanged = true; }
  if (aChanged) {
    Sound.play('ui');
    Net.lobby.arenaKey = arenas[ai];
    Game.arenaPick = arenas[ai];
    Net.broadcastLobby();
  }
  if (Input.wasPressed('confirm') || (Input.wasPressed('click') && hover === LOBBY_CARDS.start)) startHostFight();
}

function inviteLink() {
  return `${location.href.split('#')[0]}#join=${Net.code}`;
}

function copyInvite() {
  const done = () => UI.toast('Einladungslink kopiert!');
  const fail = () => UI.toast('Kopieren nicht möglich – sag einfach den Code weiter');
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(inviteLink()).then(done, fail);
  else fail();
}

// ---------------- Optionen ----------------
const OPTION_ITEMS = [
  { key: 'master', label: 'Gesamtlautstärke', kind: 'slider' },
  { key: 'music', label: 'Musik', kind: 'slider' },
  { key: 'sfx', label: 'Soundeffekte', kind: 'slider' },
  { key: 'shake', label: 'Bildschirmwackeln', kind: 'slider' },
  { key: 'numbers', label: 'Schadenszahlen', kind: 'toggle' },
  { key: 'comboHints', label: 'Kombo-Hilfe', kind: 'toggle' },
  { key: 'name', label: 'Spielername', kind: 'text' },
  { key: 'fullscreen', label: 'Vollbild', kind: 'action' },
  { key: 'back', label: 'Zurück', kind: 'action' },
];

function openOptions() {
  Game.optionsOpen = true;
  UI.optionIndex = 0;
  UI.editingName = false;
  UI.savedTextHandler = Input.textHandler;
  Input.textHandler = null;
  Sound.play('ui');
}

function closeOptions() {
  stopNameEdit();
  Game.optionsOpen = false;
  Input.textHandler = UI.savedTextHandler || null;
  UI.savedTextHandler = null;
  Settings.save();
  Sound.play('ui');
}

function startNameEdit() {
  UI.editingName = true;
  Input.textHandler = (ch) => {
    if (ch === '\b') Settings.name = Settings.name.slice(0, -1);
    else if (Settings.name.length < NAME_MAX) Settings.name = cleanName(Settings.name + ch) || Settings.name;
  };
}

function stopNameEdit() {
  if (!UI.editingName) return;
  UI.editingName = false;
  Input.textHandler = null;
  Settings.name = cleanName(Settings.name) || 'Jäger';
  Settings.save();
}

function setOption(key, value) {
  Settings[key] = value;
  Sound.applyVolumes();
  Sound.play('ui');
  Settings.save();
}

function changeOption(item, dir) {
  if (item.kind === 'slider') setOption(item.key, clamp(Math.round((Settings[item.key] + dir * 0.1) * 10) / 10, 0, 1));
  else if (item.kind === 'toggle') setOption(item.key, !Settings[item.key]);
}

function activateOption(item) {
  if (item.kind === 'toggle') changeOption(item, 1);
  else if (item.kind === 'text') { startNameEdit(); Sound.play('ui'); }
  else if (item.key === 'fullscreen') {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    Sound.play('ui');
  } else if (item.key === 'back') closeOptions();
}

function updateOptions() {
  if (UI.editingName) {
    if (Input.wasPressed('confirm') || Input.wasPressed('pause') || Input.wasPressed('click')) { stopNameEdit(); Sound.play('ui'); }
    return;
  }
  if (Input.wasPressed('pause') || Input.wasPressed('back') || Input.wasPressed('options')) { closeOptions(); return; }
  const n = OPTION_ITEMS.length;
  const hover = UI.hitTest(Input.mouse.x, Input.mouse.y);
  if (hover >= 0 && Input.mouseMoved) UI.optionIndex = hover;
  if (Input.wasPressed('up')) { UI.optionIndex = (UI.optionIndex + n - 1) % n; Sound.play('ui'); }
  if (Input.wasPressed('down')) { UI.optionIndex = (UI.optionIndex + 1) % n; Sound.play('ui'); }
  const item = OPTION_ITEMS[UI.optionIndex];
  if (Input.wasPressed('left')) changeOption(item, -1);
  if (Input.wasPressed('right')) changeOption(item, 1);
  if (Input.wasPressed('confirm')) activateOption(item);
  if (Input.wasPressed('click') && hover >= 0) {
    const it = OPTION_ITEMS[hover];
    const s = UI.sliderRect;
    if (it.kind === 'slider' && Input.mouse.x >= s.x - 12) {
      setOption(it.key, clamp(Math.round(((Input.mouse.x - s.x) / s.w) * 10) / 10, 0, 1));
    } else activateOption(it);
  }
}

// ---------------- Render ----------------
function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);

  switch (Game.state) {
    case 'title': UI.drawTitle(ctx, Game); break;
    case 'weapons': UI.drawWeaponSelect(ctx, Game); break;
    case 'monsters': UI.drawMonsterSelect(ctx, Game); break;
    case 'arenas': UI.drawArenaSelect(ctx, Game); break;
    case 'mpmenu': UI.drawMpMenu(ctx, Game); break;
    case 'join': UI.drawJoin(ctx, Game); break;
    case 'connecting': UI.drawConnecting(ctx, Game); break;
    case 'lobby': UI.drawLobby(ctx, Game); break;
    default: renderFight();
  }
  if (Game.optionsOpen) UI.drawOptions(ctx, Game);
  UI.drawToasts(ctx);
}

// Bildschirmränder leicht abdunkeln – lenkt den Blick zur Mitte (einmal erzeugt, dann nur kopiert)
let vignetteCanvas = null;
function drawScreenVignette(c) {
  if (!vignetteCanvas) {
    vignetteCanvas = document.createElement('canvas');
    vignetteCanvas.width = W;
    vignetteCanvas.height = H;
    const g = vignetteCanvas.getContext('2d');
    const grad = g.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.62);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.38)');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  }
  c.drawImage(vignetteCanvas, 0, 0);
}

function renderFight() {
  const m = Game.monster;
  const sh = FX.shakeOffset();

  ctx.save();
  ctx.translate(Math.round(-Game.cam.x + sh.x), Math.round(-Game.cam.y + sh.y));
  ctx.drawImage(Arena.floor, 0, 0);
  Arena.drawGround(ctx, Game.realTime);
  m.drawGround(ctx);
  for (const p of Game.players) p.drawGroundProjectiles(ctx);
  Arena.drawRocks(ctx);
  // nach y sortiert zeichnen, damit Überlappungen stimmen (springende Monster immer oben)
  const sortY = (e) => (e === m && m.airborne ? 1e9 : e.y);
  const ents = [...Game.players, m].sort((a, b) => sortY(a) - sortY(b));
  for (const e of ents) e.draw(ctx);
  for (const p of Game.players) p.drawProjectiles(ctx);
  m.drawAir(ctx);
  Arena.drawAir(ctx);
  Arena.drawOver(ctx, Game.realTime);
  if (Game.state === 'fight') Arena.drawPrompts(ctx, Game.player);
  if (Game.mp) UI.drawNameTags(ctx, Game);
  FX.drawWorld(ctx);
  ctx.restore();

  // Farbstimmung der Arena (weiches Licht), dann Vignette
  if (Arena.type && Arena.type.tint) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = Arena.type.tint;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
  drawScreenVignette(ctx);
  FX.drawScreen(ctx);
  UI.drawHUD(ctx, Game);

  if (Game.paused) UI.drawPause(ctx, Game);
  if (Game.state === 'win' || Game.state === 'lose') UI.drawEnd(ctx, Game);
}

// ---------------- Start ----------------
let lastTs = 0;
function frame(ts) {
  const dt = Math.min(0.033, (ts - lastTs) / 1000 || 0);
  lastTs = ts;
  Game.realTime += dt;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

window.addEventListener('blur', () => {
  if (Game.state === 'fight' && !Game.mp) Game.paused = true;
});
window.addEventListener('beforeunload', () => { if (Net.active) Net.leave(); });

Arena.init();
Input.init(canvas);

// Einladungslink: index.html#join=CODE → direkt der Lobby beitreten
(function checkInviteLink() {
  const match = /join=([A-Za-z0-9]{5})/.exec(location.hash);
  if (!match) return;
  history.replaceState(null, '', location.href.split('#')[0]);
  openJoin(match[1].toUpperCase());
  startJoin(Game.joinCode);
})();

requestAnimationFrame((ts) => {
  lastTs = ts;
  requestAnimationFrame(frame);
});
