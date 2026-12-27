# Apex Hunt

Ein kleines 2D-Action-Kampfspiel im Browser (Ansicht von oben): ein Jäger, ein Monster, eine Arena.
Reines HTML5-Canvas + JavaScript, keine Abhängigkeiten, kein Build-Schritt.

## Starten

`index.html` im Browser öffnen – fertig. Im Hauptmenü: **Einzelspieler**, **Mehrspieler** oder **Optionen**.

Online spielen: Über GitHub Pages ist das Spiel unter `https://<benutzername>.github.io/<repo>/` erreichbar
(Einstellungen des Repos → *Pages* → Branch `main`, Ordner `/ (root)`).

## Mehrspieler (bis 4 Jäger)

- **Lobby erstellen:** Du bekommst einen 5-stelligen Code. Mit `C` kopierst du einen Einladungslink
  (`…/#join=CODE`), wer ihn öffnet, tritt direkt bei.
- **Lobby beitreten:** Code eintippen oder einfügen.
- In der Lobby wählt jeder seine Waffe, der Host wählt das Monster und startet.
- Je mehr Jäger, desto stärker das Monster: Leben ×1 / 1,7 / 2,3 / 2,9, Schaden +10 % pro weiterem Jäger,
  kürzere Pausen zwischen den Angriffen, schwerer ins Taumeln zu bringen.
- Das Team hat **3 gemeinsame Ohnmachten**. Wer umkippt, steigt nach 6 Sekunden wieder ein.
- Technik: WebRTC über [PeerJS](https://peerjs.com/) (wird nur im Mehrspieler aus dem Internet geladen).
  Der kostenlose PeerJS-Server vermittelt nur den Verbindungsaufbau, danach laufen die Daten direkt
  zwischen den Browsern. Der Host berechnet das Spiel – sein Tab sollte im Vordergrund bleiben,
  sonst bremst der Browser ihn aus und der Kampf stockt für alle.
- Sehr strenge Netzwerke (manche Firmen-/Uni-Netze) können direkte Verbindungen blockieren.

## Optionen

Gesamtlautstärke, Musik, Soundeffekte, Bildschirmwackeln, Schadenszahlen an/aus, Spielername, Vollbild.
Werden im Browser gespeichert.

## Steuerung

| Aktion | Taste |
|---|---|
| Bewegen | WASD / Pfeiltasten |
| Zielen | Maus (ohne Maus: automatisch aufs Monster) |
| Angriff | Linke Maustaste / J |
| Spezial | Rechte Maustaste / K |
| Ausweichrolle | Leertaste / Shift |
| Pause (Mehrspieler: Menü) | Esc |
| Optionen (in der Pause) | O |
| Musik / Soundeffekte an/aus | N / B |

## Inhalt

- **5 Waffen:** Großschwert, Doppelklingen, Schild & Speer, Kampfhammer, Bogen
- **3 Monster** in steigender Schwierigkeit: Grubbel (leicht), Kragmor (mittel), Vexra (schwer)
- **Trefferzonen:** Schwachstellen machen mehr Schaden, gepanzerte Stellen weniger
- Wutmodus ab 50 % Leben, Taumeln durch angesammelten Schaden
- Blocken kostet je nach Monster Ausdauer und etwas Leben; lila markierte Angriffe sind nicht blockbar
- Zerstörbare Felsen: Deckung gegen Geschosse, Monster krachen beim Ansturm dagegen und taumeln;
  Felsen zerbrechen mit der Zeit, neue stürzen mit Vorwarnung herab
- Prozedurale Musik und Soundeffekte (Web Audio, keine Audiodateien)

## Aufbau

```
src/
  util.js        Mathe-Helfer, Arenagröße, Zufall mit Startwert
  settings.js    Optionen (im Browser gespeichert)
  input.js       Tastatur/Maus → Aktionen; LocalControls / RemoteControls (Steuerung einer Figur)
  audio.js       Soundeffekte + Musik
  effects.js     Hitstop, Bildschirmwackeln, Schadenszahlen, Partikel
  weapons.js     alle Waffen (Werte, Eingabelogik, Zeichnung)
  player.js      Spielfigur
  monsters/
    attacks.js   allgemeine Angriffsarten (Kegel, Ansturm, Sprung, Geschosse …)
    monster.js   allgemeine Monster-KI, Trefferzonen
    grubbel.js   } je Monster: Werte, Angriffsliste, Aussehen
    kragmor.js   }
    vexra.js     }
  arena.js       Boden, Deko, Feuerschalen, zerstörbare Felsen
  ui.js          Menüs, Lobby, Optionen und HUD
  net.js         Mehrspieler: Lobby, Eingaben, Spielstand-Übertragung
  main.js        Spielschleife, Zustände, Kamera
```

Ein neues Monster = eine neue Datei in `src/monsters/`, die `MONSTER_TYPES.<name>` füllt,
plus Eintrag in `MONSTER_ORDER` und ein `<script>`-Tag in `index.html`.

Die Spielfigur liest Eingaben nur über ein Steuerungsobjekt: `LocalControls` (eigene Tastatur/Maus)
oder `RemoteControls` (Eingaben eines Mitspielers aus dem Netzwerk). Im Mehrspieler rechnet nur der Host;
Mitspieler schicken Eingaben und zeigen den empfangenen Spielstand (~30×/s) an.
