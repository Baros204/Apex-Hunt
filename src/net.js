'use strict';
// Mehrspieler über WebRTC (Bibliothek PeerJS, wird erst geladen, wenn man Mehrspieler wählt).
//
// Aufbau: Der Host (wer die Lobby erstellt) berechnet das komplette Spiel. Mitspieler (Clients)
// schicken nur ihre Eingaben und bekommen ~30× pro Sekunde den Spielstand plus die
// Effekte/Sounds, die seitdem passiert sind. Der Lobbycode ist Teil der Peer-ID des Hosts.
// Ein kostenloser öffentlicher PeerJS-Server vermittelt nur den Verbindungsaufbau,
// die Spieldaten laufen direkt zwischen den Browsern.

const NET_PREFIX = 'apex-hunt-v2-';
const NET_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  // ohne I, O, 0, 1 (Verwechslungsgefahr)
const NET_CODE_LEN = 5;
const NET_MAX_PLAYERS = 4;
const NET_SEND_RATE = 1 / 30;
const PEERJS_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';

// Felder, die nie übertragen werden (lokale Objekte, Funktionen, nur für den Host wichtig)
const NET_SKIP = new Set(['ctrl', 'weapon', 'type', 'entry', 'lastAtk', 'lastBump', 'vis', 'target',
  'aggro', 'retargetT', 'netX', 'netY', 'netF', 'hasNet', 'moveFrom']);

function netReplacer(k, v) {
  if (NET_SKIP.has(k)) return undefined;
  if (k === 'def' && v && v._id != null) return v._id;       // Angriffsdefinition → Nummer
  if (typeof v === 'number') return Number.isInteger(v) ? v : Math.round(v * 100) / 100;
  if (typeof Player !== 'undefined' && (v instanceof Player || v instanceof Monster)) return undefined;
  return v;
}

// Felder von Spielern/Monster, die nur der Host zum Rechnen braucht (spart Bandbreite)
const NET_HOST_ONLY = new Set(['moveAngle', 'stDelay', 'stunDur', 'vx', 'vy', 'kbx', 'kby', 'inX', 'inY',
  'dodgeBuf', 'healBuf', 'whetBuf', 'whetN', 'moveCost', 'koAcc', 'koMax', 'legAcc', 'legMax', 'chainN', 'pressure', 'flankT', 'blockN', 'counterCd', 'hopCd', 'punishCd', 'combo', 'comboTimer', 'queued', 'msgCd', 'freeze', 'farT', 'behindT', 'nextAtk', 'staggerAcc',
  'staggerThreshold', 'roarPushed', 'dmgMult', 'delayMult', 'staggerMult', 'players', 'stateDur',
  'lastWeak', 'resonanceCd', 'fatigue', 'reviveLast', 'reviving', 'rollAtk', 'perfectDone', 'cdT', 'poisonTick', 'beamT']);

function packEntity(e) {
  const o = {};
  for (const k of Object.keys(e)) if (!NET_SKIP.has(k) && !NET_HOST_ONLY.has(k)) o[k] = e[k];
  return o;
}

function randomLobbyCode() {
  let s = '';
  for (let i = 0; i < NET_CODE_LEN; i++) s += NET_CODE_CHARS[Math.floor(Math.random() * NET_CODE_CHARS.length)];
  return s;
}

function netErrorText(err) {
  switch (err && err.type) {
    case 'browser-incompatible': return 'Dein Browser unterstützt kein WebRTC.';
    case 'peer-unavailable': return 'Lobby nicht gefunden – stimmt der Code?';
    case 'unavailable-id': return 'Lobbycode ist schon vergeben.';
    case 'network': case 'server-error': case 'socket-error': case 'socket-closed':
      return 'Keine Verbindung zum Vermittlungsserver (Internet?).';
    default: return 'Netzwerkfehler' + (err && err.type ? ` (${err.type})` : '') + '.';
  }
}

const Net = {
  role: null,          // null | 'host' | 'client'
  peer: null,
  code: '',
  slot: 0,             // eigener Spielerplatz (Host = 0)
  status: '',          // Statuszeile beim Verbinden
  error: '',           // letzte Fehlermeldung (wird im Mehrspielermenü angezeigt)
  mute: 0,             // > 0: Effekte nicht an Mitspieler senden (persönliche Effekte)
  recording: false,
  events: [],          // Effekte/Sounds seit dem letzten Spielstand
  personal: {},        // Spielerplatz → persönliche Effekte
  clients: {},         // nur Host: Spielerplatz → { conn, ctrl }
  hostConn: null,      // nur Client
  welcomed: false,
  lobby: { players: [], monsterKey: 'grubbel', arenaKey: 'random' },
  sendT: 0,
  rockShapes: {},

  get active() { return this.role !== null; },
  get isHost() { return this.role === 'host'; },

  // ---------------- Bibliothek nachladen ----------------
  loadLib() {
    return new Promise((resolve, reject) => {
      if (window.Peer) { resolve(); return; }
      const s = document.createElement('script');
      s.src = PEERJS_URL;
      s.onload = () => (window.Peer ? resolve() : reject(new Error('peerjs')));
      s.onerror = () => reject(new Error('peerjs'));
      document.head.appendChild(s);
    });
  },

  reset() {
    if (this.peer) { try { this.peer.destroy(); } catch (e) { /* egal */ } }
    this.peer = null;
    this.role = null;
    this.code = '';
    this.slot = 0;
    this.status = '';
    this.recording = false;
    this.events = [];
    this.personal = {};
    this.clients = {};
    this.hostConn = null;
    this.welcomed = false;
    this.lobby = { players: [], monsterKey: Game.monsterKey, arenaKey: Game.arenaPick };
  },

  fail(msg) {
    this.reset();
    this.error = msg;
    Game.backToMpMenu();
  },

  // ---------------- Host ----------------
  async host() {
    this.reset();
    this.error = '';
    this.role = 'host';
    this.status = 'Lade Netzwerk …';
    try { await this.loadLib(); } catch (e) {
      this.fail('Netzwerk-Bibliothek konnte nicht geladen werden (Internet?).');
      return;
    }
    if (this.role !== 'host') return;   // inzwischen abgebrochen
    this.status = 'Erstelle Lobby …';
    const tryOpen = (attempt) => {
      const code = randomLobbyCode();
      const peer = new Peer(NET_PREFIX + code, { debug: 0 });
      this.peer = peer;
      let opened = false;
      peer.on('open', () => {
        if (this.peer !== peer) return;
        opened = true;
        this.code = code;
        this.slot = 0;
        this.status = '';
        this.lobby = { players: [{ id: 0, name: Settings.name, weapon: Game.weaponKey }], monsterKey: Game.monsterKey, arenaKey: Game.arenaPick };
        Game.enterLobby();
      });
      peer.on('connection', (conn) => { if (this.peer === peer) this.onConnection(conn); });
      peer.on('disconnected', () => {
        // Nur die Vermittlung ist weg – bestehende Verbindungen laufen weiter
        if (this.peer === peer && !peer.destroyed) { try { peer.reconnect(); } catch (e) { /* egal */ } }
      });
      peer.on('error', (err) => {
        if (this.peer !== peer) return;
        if (!opened && err.type === 'unavailable-id' && attempt < 5) {
          peer.destroy();
          tryOpen(attempt + 1);
        } else if (!opened) {
          this.fail(netErrorText(err));
        }
      });
    };
    tryOpen(0);
  },

  onConnection(conn) {
    conn.on('open', () => {
      const deny = (why) => {
        conn.send(JSON.stringify({ t: 'deny', why }));
        setTimeout(() => conn.close(), 400);
      };
      if (Game.state !== 'lobby') { deny('Der Kampf läuft schon – warte, bis die Gruppe wieder in der Lobby ist.'); return; }
      let slot = -1;
      for (let i = 1; i < NET_MAX_PLAYERS; i++) if (!this.clients[i]) { slot = i; break; }
      if (slot < 0) { deny(`Die Lobby ist voll (max. ${NET_MAX_PLAYERS} Spieler).`); return; }
      conn.slot = slot;
      this.clients[slot] = { conn, ctrl: new RemoteControls() };
    });
    conn.on('data', (raw) => {
      let msg;
      try { msg = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
      this.onClientMsg(conn, msg);
    });
    conn.on('close', () => this.dropClient(conn));
    conn.on('error', () => this.dropClient(conn));
  },

  onClientMsg(conn, msg) {
    const slot = conn.slot;
    const c = this.clients[slot];
    if (slot == null || !c || c.conn !== conn) return;
    if (msg.t === 'in') {
      c.ctrl.receive(msg.p);
    } else if (msg.t === 'hello') {
      const name = cleanName(msg.name) || `Jäger ${slot + 1}`;
      const weapon = WEAPONS[msg.weapon] ? msg.weapon : 'greatsword';
      this.lobby.players = this.lobby.players.filter((p) => p.id !== slot);
      this.lobby.players.push({ id: slot, name, weapon });
      this.lobby.players.sort((a, b) => a.id - b.id);
      this.sendTo(slot, { t: 'welcome', slot, code: this.code });
      this.broadcastLobby();
      UI.toast(`${name} ist beigetreten`);
      Sound.play('chime');
    } else if (msg.t === 'weapon') {
      const e = this.lobby.players.find((p) => p.id === slot);
      if (e && WEAPONS[msg.weapon] && Game.state === 'lobby') {
        e.weapon = msg.weapon;
        this.broadcastLobby();
      }
    } else if (msg.t === 'bye') {
      this.dropClient(conn);
    }
  },

  dropClient(conn) {
    const slot = conn.slot;
    if (slot == null || !this.clients[slot] || this.clients[slot].conn !== conn) return;
    delete this.clients[slot];
    const e = this.lobby.players.find((p) => p.id === slot);
    this.lobby.players = this.lobby.players.filter((p) => p.id !== slot);
    if (e) UI.toast(`${e.name} hat das Spiel verlassen`);
    if (Game.players) Game.players = Game.players.filter((p) => p.id !== slot);
    this.broadcastLobby();
  },

  broadcastLobby() {
    this.broadcast({ t: 'lobby', players: this.lobby.players, monsterKey: this.lobby.monsterKey, arenaKey: this.lobby.arenaKey });
  },

  sendTo(slot, msg) {
    const c = this.clients[slot];
    if (c && c.conn.open) c.conn.send(JSON.stringify(msg));
  },

  // Normale Nachrichten (Lobby, Start …) – der Spielstand läuft über hostTick mit netReplacer
  broadcast(msg) {
    const str = JSON.stringify(msg);
    for (const k in this.clients) {
      const c = this.clients[k];
      if (c.conn.open) c.conn.send(str);
    }
  },

  // Persönliche Effekte (Wackeln, Aufblitzen) für genau einen Mitspieler
  sendPersonal(slot, name, args) {
    (this.personal[slot] || (this.personal[slot] = [])).push(['f', name, args]);
  },

  // Host: Spielstand regelmäßig an alle schicken
  hostTick(dt) {
    this.sendT -= dt;
    if (this.sendT > 0) return;
    this.sendT = NET_SEND_RATE;
    const snap = {
      t: 's',
      g: { state: Game.state, time: Game.time, lives: Game.lives },
      ps: Game.players.map(packEntity),
      m: packEntity(Game.monster),
      ar: Arena.pack(),
      ev: this.events,
    };
    for (const k in this.clients) {
      const c = this.clients[k];
      if (!c.conn.open) continue;
      snap.pe = this.personal[k] || [];
      c.conn.send(JSON.stringify(snap, netReplacer));
    }
    this.events = [];
    this.personal = {};
  },

  // ---------------- Client ----------------
  async join(code) {
    this.reset();
    this.error = '';
    this.role = 'client';
    this.status = 'Lade Netzwerk …';
    try { await this.loadLib(); } catch (e) {
      this.fail('Netzwerk-Bibliothek konnte nicht geladen werden (Internet?).');
      return;
    }
    if (this.role !== 'client') return;
    this.status = `Verbinde mit Lobby ${code} …`;
    const peer = new Peer({ debug: 0 });
    this.peer = peer;
    const timeout = setTimeout(() => {
      if (this.peer === peer && !this.welcomed) this.fail('Keine Antwort von der Lobby – stimmt der Code?');
    }, 15000);
    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(NET_PREFIX + code, { reliable: true, serialization: 'raw' });
      this.hostConn = conn;
      conn.on('open', () => {
        conn.send(JSON.stringify({ t: 'hello', name: Settings.name, weapon: Game.weaponKey }));
      });
      conn.on('data', (raw) => {
        if (this.hostConn !== conn) return;
        let msg;
        try { msg = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
        this.onHostMsg(msg);
      });
      const lost = () => {
        if (this.hostConn !== conn) return;
        clearTimeout(timeout);
        if (this.welcomed) this.fail('Die Verbindung zum Host wurde getrennt.');
      };
      conn.on('close', lost);
      conn.on('error', lost);
    });
    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      clearTimeout(timeout);
      if (!this.welcomed) this.fail(err.type === 'peer-unavailable' ? `Lobby „${code}“ nicht gefunden – stimmt der Code?` : netErrorText(err));
    });
  },

  send(msg) {
    const c = this.hostConn;
    if (c && c.open) c.send(JSON.stringify(msg));
  },

  onHostMsg(msg) {
    switch (msg.t) {
      case 'welcome':
        this.welcomed = true;
        this.slot = msg.slot;
        this.code = msg.code;
        this.status = '';
        Game.enterLobby();
        Sound.play('chime');
        break;
      case 'deny':
        this.fail(msg.why);
        break;
      case 'lobby':
        this.lobby = { players: msg.players, monsterKey: msg.monsterKey, arenaKey: msg.arenaKey || 'random' };
        break;
      case 'start':
        Game.startClientFight(msg);
        break;
      case 's':
        if (Game.mp && Game.monster && ['fight', 'win', 'lose'].includes(Game.state)) this.applySnapshot(msg);
        break;
      case 'toLobby':
        Game.enterLobby();
        break;
    }
  },

  // Verlassen (beide Rollen)
  leave() {
    if (this.role === 'client') this.send({ t: 'bye' });
    const peer = this.peer;
    this.peer = null;
    setTimeout(() => { if (peer) { try { peer.destroy(); } catch (e) { /* egal */ } } }, 150);
    this.reset();
  },

  // ---------------- Spielstand anwenden (Client) ----------------
  applyEntity(e, data) {
    const px = e.x, py = e.y, pf = e.facing;
    Object.assign(e, data);
    e.netX = data.x;
    e.netY = data.y;
    e.netF = data.facing;
    // weich nachziehen statt springen – außer bei großen Sprüngen (Wiedereinstieg)
    if (e.hasNet && dist(px, py, data.x, data.y) < 160) {
      e.x = px; e.y = py; e.facing = pf;
    }
    e.hasNet = true;
  },

  smooth(e, dt) {
    if (!e.hasNet) return;
    const k = 1 - Math.exp(-22 * dt);
    e.x += (e.netX - e.x) * k;
    e.y += (e.netY - e.y) * k;
    e.facing += angleDiff(e.facing, e.netF) * k;
  },

  rockShape(seed) {
    return this.rockShapes[seed] || (this.rockShapes[seed] = Arena.rockShape(seed));
  },

  applySnapshot(s) {
    const prevState = Game.state;
    for (const d of s.ps) {
      const p = Game.players.find((q) => q.id === d.id);
      if (!p) continue;
      this.applyEntity(p, d);
      if (p.atk && typeof p.atk.def === 'number') p.atk.def = ATK_DEFS[p.atk.def];
    }
    Game.players = Game.players.filter((p) => s.ps.some((d) => d.id === p.id));
    this.applyEntity(Game.monster, s.m);
    if (Game.monster.atk && Game.monster.atk.cfg == null) Game.monster.atk = null;

    Arena.unpack(s.ar, (seed) => this.rockShape(seed));

    for (const list of [s.ev, s.pe || []]) {
      for (const ev of list) {
        if (ev[0] === 'f' && FX[ev[1]]) FX[ev[1]](...ev[2]);
        else if (ev[0] === 's') Sound.play(ev[1], ev[2]);
      }
    }

    Game.time = s.g.time;
    Game.lives = s.g.lives;
    if (s.g.state !== prevState && ['fight', 'win', 'lose'].includes(s.g.state)) Game.state = s.g.state;
  },
};

// Effekte und Sounds mitschneiden, die der Host auslöst – sie werden mit dem nächsten
// Spielstand an alle geschickt. Persönliche Effekte laufen über personalFX (effects.js).
(function wrapForNetwork() {
  for (const name of ['number', 'burst', 'ring', 'banner', 'shake', 'screenFlash', 'spark']) {
    const orig = FX[name];
    FX[name] = function (...args) {
      if (Net.recording && Net.mute === 0) Net.events.push(['f', name, args]);
      return orig.apply(FX, args);
    };
  }
  const play = Sound.play;
  Sound.play = function (name, k = 1) {
    if (Net.recording && Net.mute === 0) Net.events.push(['s', name, k]);
    return play.call(Sound, name, k);
  };
})();
