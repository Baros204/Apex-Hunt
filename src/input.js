'use strict';
// Eingabe: Tastatur und Maus werden auf "Aktionen" abgebildet.
// Eine Aktion kann von mehreren Quellen gehalten werden (z. B. J und linke Maustaste).

const Input = {
  down: {},
  pressed: {},
  released: {},
  sources: {},
  pressCount: {},   // zählt jedes Drücken – Steuerungsobjekte merken sich, was sie schon verarbeitet haben
  mouse: { x: W / 2, y: H / 2, wx: 0, wy: 0 },
  mouseMoved: false, // Maus wurde seit dem letzten Bild wirklich bewegt (nur dann wählt Hover in Menüs aus)
  wheel: 0,          // Mausrad seit dem letzten Bild in Pixeln (> 0 = nach unten)
  aimMode: 'mouse', // 'mouse' = Maus zielt, 'keys' = automatisch aufs Monster
  textHandler: null, // aktives Textfeld (Name, Lobbycode): bekommt Zeichen statt Aktionen
  blocked: false,

  keyMap: {
    KeyW: 'up', ArrowUp: 'up',
    KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    KeyJ: 'attack',
    KeyK: 'special',
    Space: 'dodge', ShiftLeft: 'dodge', ShiftRight: 'dodge', KeyL: 'dodge',
    Escape: 'pause', KeyP: 'pause',
    Backspace: 'back',
    KeyR: 'restart',
    KeyM: 'menu',
    KeyN: 'music',
    KeyB: 'sfx',
    KeyO: 'options',
    KeyE: 'interact',
    KeyQ: 'heal',
    KeyF: 'whet',
    KeyC: 'copy',
    KeyT: 'arena',
    Digit1: 'n1', Digit2: 'n2', Digit3: 'n3', Digit4: 'n4', Digit5: 'n5', Digit6: 'n6', Digit7: 'n7', Digit8: 'n8', Digit9: 'n9',
    Numpad1: 'n1', Numpad2: 'n2', Numpad3: 'n3', Numpad4: 'n4', Numpad5: 'n5', Numpad6: 'n6', Numpad7: 'n7', Numpad8: 'n8', Numpad9: 'n9',
    Enter: 'confirm', NumpadEnter: 'confirm',
  },

  init(canvas) {
    const unlockAudio = () => { if (typeof Sound !== 'undefined') Sound.unlock(); };

    window.addEventListener('keydown', (e) => {
      unlockAudio();
      // Textfeld aktiv: Buchstaben, Ziffern und Rücktaste gehen ins Feld
      if (this.textHandler && !e.ctrlKey && !e.metaKey && !e.altKey
        && (e.key.length === 1 || e.key === 'Backspace')) {
        e.preventDefault();
        this.textHandler(e.key === 'Backspace' ? '\b' : e.key);
        return;
      }
      const action = this.keyMap[e.code];
      if (!action) return;
      e.preventDefault();
      if (e.repeat) return;
      if (action === 'attack' || action === 'special') this.aimMode = 'keys';
      this._press(action, e.code);
    });
    window.addEventListener('keyup', (e) => {
      const action = this.keyMap[e.code];
      if (action) this._release(action, e.code);
    });
    // Einfügen (Strg+V) in Textfelder, z. B. für den Lobbycode
    window.addEventListener('paste', (e) => {
      if (!this.textHandler) return;
      const txt = (e.clipboardData && e.clipboardData.getData('text')) || '';
      for (const ch of txt) this.textHandler(ch);
      e.preventDefault();
    });

    const updateMouse = (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) * W) / rect.width;
      const y = ((e.clientY - rect.top) * H) / rect.height;
      if (x !== this.mouse.x || y !== this.mouse.y) this.mouseMoved = true;
      this.mouse.x = x;
      this.mouse.y = y;
    };
    canvas.addEventListener('mousemove', (e) => {
      updateMouse(e);
      this.aimMode = 'mouse';
    });
    canvas.addEventListener('mousedown', (e) => {
      unlockAudio();
      updateMouse(e);
      this.aimMode = 'mouse';
      if (e.button === 0) {
        this._press('attack', 'm0');
        this._press('click', 'm0');
      } else if (e.button === 2) {
        this._press('special', 'm2');
      }
      e.preventDefault();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this._release('attack', 'm0');
        this._release('click', 'm0');
      } else if (e.button === 2) {
        this._release('special', 'm2');
      }
    });
    canvas.addEventListener('wheel', (e) => {
      if (e.ctrlKey) return;   // Browser-Zoom nicht stören
      e.preventDefault();
      // je nach Browser in Pixeln, Zeilen oder Seiten angegeben
      this.wheel += e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => this.clearAll());
  },

  _press(action, src) {
    const s = this.sources[action] || (this.sources[action] = new Set());
    if (s.size === 0) {
      this.pressed[action] = true;
      this.down[action] = true;
      this.pressCount[action] = (this.pressCount[action] || 0) + 1;
    }
    s.add(src);
  },

  _release(action, src) {
    const s = this.sources[action];
    if (!s || !s.has(src)) return;
    s.delete(src);
    if (s.size === 0) {
      this.down[action] = false;
      this.released[action] = true;
    }
  },

  isDown(a) { return !!this.down[a]; },
  wasPressed(a) { return !!this.pressed[a]; },
  wasReleased(a) { return !!this.released[a]; },

  // Menüs und Spielschleife: einmal pro Bild
  endFrame() {
    this.pressed = {};
    this.released = {};
    this.mouseMoved = false;
    this.wheel = 0;
  },

  clearAll() {
    for (const a in this.sources) {
      if (this.sources[a].size > 0) this.released[a] = true;
      this.sources[a].clear();
    }
    this.down = {};
  },
};

// Aktionen, die eine Spielfigur abfragt
const PLAYER_ACTIONS = ['attack', 'special', 'dodge', 'interact', 'heal', 'whet'];

// Steuerung einer Spielfigur. Die Figur fragt nur dieses Objekt ab – nie direkt Input.
// Tastendrücke werden gezählt und erst mit endFrame() als verarbeitet markiert. So geht kein
// Druck verloren, während die Figur im Hitstop eingefroren ist.
class LocalControls {
  constructor() {
    this.seen = Object.assign({}, Input.pressCount); // Klicks aus dem Menü nicht mitzählen
  }
  // Input.blocked: ein Menüfenster ist offen (Mehrspieler läuft weiter) – Figur steht still
  isDown(a) { return !Input.blocked && Input.isDown(a); }
  wasPressed(a) { return !Input.blocked && (Input.pressCount[a] || 0) > (this.seen[a] || 0); }
  endFrame() { for (const a of PLAYER_ACTIONS) this.seen[a] = Input.pressCount[a] || 0; }
  moveX() { return Input.blocked ? 0 : (Input.isDown('right') ? 1 : 0) - (Input.isDown('left') ? 1 : 0); }
  moveY() { return Input.blocked ? 0 : (Input.isDown('down') ? 1 : 0) - (Input.isDown('up') ? 1 : 0); }
  // Zielrichtung: Maus, sonst automatisch der übergebene Ersatzwinkel (Richtung Monster)
  aim(px, py, fallback) {
    if (Input.aimMode === 'mouse') return Math.atan2(Input.mouse.wy - py, Input.mouse.wx - px);
    return fallback;
  }
}

// Eingabepaket, das ein Mitspieler (Client) jedes Bild an den Host schickt
function readLocalInputPacket(px, py) {
  const down = {};
  const count = {};
  for (const a of PLAYER_ACTIONS) {
    down[a] = Input.isDown(a);
    count[a] = Input.pressCount[a] || 0;
  }
  const c = LocalControls.prototype;
  return {
    mx: c.moveX(), my: c.moveY(),
    aim: Input.aimMode === 'mouse' ? Math.round(Math.atan2(Input.mouse.wy - py, Input.mouse.wx - px) * 1000) / 1000 : null,
    down, count,
  };
}

// Steuerung eines entfernten Mitspielers: gleiche Schnittstelle wie LocalControls,
// gefüttert mit den Eingabepaketen aus dem Netzwerk.
class RemoteControls {
  constructor() {
    this.pkt = null;
    this.seen = null;
  }
  receive(pkt) {
    this.pkt = pkt;
    if (!this.seen) this.seen = Object.assign({}, pkt.count);
  }
  isDown(a) { return !!(this.pkt && this.pkt.down[a]); }
  wasPressed(a) { return !!(this.pkt && this.seen && (this.pkt.count[a] || 0) > (this.seen[a] || 0)); }
  endFrame() { if (this.pkt) this.seen = Object.assign({}, this.pkt.count); }
  moveX() { return this.pkt ? clamp(this.pkt.mx, -1, 1) : 0; }
  moveY() { return this.pkt ? clamp(this.pkt.my, -1, 1) : 0; }
  aim(px, py, fallback) { return this.pkt && typeof this.pkt.aim === 'number' ? this.pkt.aim : fallback; }
}
