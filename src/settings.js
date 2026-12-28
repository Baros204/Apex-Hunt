'use strict';
// Einstellungen (Optionen-Menü). Werden im Browser gespeichert (localStorage).

const SETTINGS_KEY = 'apex-hunt-settings';

const Settings = {
  master: 0.8,      // Gesamtlautstärke 0..1
  music: 0.6,       // Musik 0..1
  sfx: 0.8,         // Soundeffekte 0..1
  shake: 1,         // Bildschirmwackeln 0..1
  numbers: true,    // Schadenszahlen anzeigen
  comboHints: true, // mögliche Kombo-Züge im Kampf anzeigen
  name: '',         // Spielername für den Mehrspielermodus

  load() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        for (const k of ['master', 'music', 'sfx', 'shake']) if (typeof s[k] === 'number') this[k] = clamp(s[k], 0, 1);
        if (typeof s.numbers === 'boolean') this.numbers = s.numbers;
        if (typeof s.comboHints === 'boolean') this.comboHints = s.comboHints;
        if (typeof s.name === 'string') this.name = cleanName(s.name);
      }
    } catch (e) { /* z. B. privater Modus: dann eben ohne Speichern */ }
    if (!this.name) this.name = 'Jäger' + Math.floor(rand(10, 100));
  },

  save() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        master: this.master, music: this.music, sfx: this.sfx,
        shake: this.shake, numbers: this.numbers, comboHints: this.comboHints, name: this.name,
      }));
    } catch (e) { /* ignorieren */ }
  },
};

const NAME_MAX = 12;
function cleanName(s) {
  return String(s).replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, NAME_MAX);
}

Settings.load();
