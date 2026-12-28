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
- **Aufhelfen:** Wer umkippt, liegt 10 Sekunden am Boden. Stellt sich ein Mitspieler daneben und hält `E`
  (2 Sekunden, mehrere Helfer = schneller), geht es ohne Ohnmacht weiter.
- Hilft niemand (oder liegen alle gleichzeitig), zählt es als Ohnmacht. Das Team hat **3 gemeinsame Ohnmachten**;
  danach steigt man nach 3 Sekunden am Rand wieder ein.
- **Jägerresonanz** (selten): Treffen zwei Jäger fast im selben Augenblick eine Schwachstelle, während das
  Monster taumelt oder erschöpft ist, gibt es Bonusschaden und das Monster wird niedergeworfen (2 Min. Abklingzeit).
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
| Mitspieler aufhelfen (Mehrspieler) | E halten |
| Arena-Objekt benutzen | E |
| Pause (Mehrspieler: Menü) | Esc |
| Optionen (in der Pause) | O |
| Musik / Soundeffekte an/aus | N / B |

## Inhalt

- **7 Waffen**, jede mit eigenen Zusatzaktionen:
  - *Großschwert*: Aufladen in 3 Stufen · nach starkem Hieb Wirbelhieb · Klingenblock (ohne Konter)
  - *Doppelklingen*: schnelle Kombo · Klingenwirbel · danach Kreuzschnitt
  - *Schild & Speer*: Stöße, Block und Konter · nach dem 3. Stoß Sturmangriff
  - *Kampfhammer*: Kombo · Aufladen (Stampfer/Wirbel) · beim Laden Sprungschlag
  - *Bogen*: Spannen in 3 Stufen, kritische Distanz · Rücksprung-Schuss · voll gespannt Pfeilhagel
  - *Runenstab* (neu, Fernkampf): Funken · gehaltener Strahl · Runen als Fallen – ein Funke auf die Rune zündet sie stärker
  - *Kettenklinge* (neu): weite Peitschenhiebe, die Spitze trifft am härtesten · Kettenhaken zieht dich mit einem Sprunghieb ans Monster
- **8 Monster** in steigender Schwierigkeit (Skala bis 6 Sterne, Platz für mehr):
  Grubbel und Kullo (leicht), Kragmor und Dorna (mittel), Vexra und Umbra (schwer),
  Skarn (sehr schwer), Zorgath (extrem, Endgegner)
- **Kullo:** rollt als Stachelball durch die Arena und prallt von Wänden und Felsen ab, verschießt einen
  Stachelkranz und geht in die Igelstellung – wer dann weiter draufhaut, löst eine größere Explosion aus
- **Dorna:** wandelnder Dornenbusch – Dornen wachsen in einer Spur auf dich zu, das Rankenlasso zieht dich heran,
  und beim Dornenkreis bricht alles um sie herum auf: sicher ist nur die Nähe zu ihr
- **Umbra:** Schattenwolf – taucht hinter dir auf, schickt Schattenkopien von allen Seiten, wirft zurückkehrende
  Mondsicheln und sendet Schattenwellen aus, durch die man hindurchrollen muss
- **Skarn:** Riesenskorpion – gräbt sich ein und bricht unter dir hervor, Gift wirkt nach
  (zehrt an den Lebenspunkten, bringt dich aber nie ganz zu Boden), hinterlässt Giftlachen
- **Zorgath:** Endgegner in drei Phasen (ab 70 % und 35 % Leben). In Phase 3 kommt regelmäßig
  der *Weltenbrand*: Die Arena glüht lila, Felsen stürzen herab – nur wer im Schatten eines Felsens steht,
  bleibt verschont
- **Trefferzonen:** Schwachstellen machen mehr Schaden, gepanzerte Stellen weniger
- **Bruchteile:** Hörner, Hauer, Stacheln oder Kristalle zerbrechen nach genug Schaden an ihrer Stelle –
  das Monster taumelt, und Angriffe werden schwächer, fallen weg oder die Stelle wird verwundbarer
- Wutmodus ab 50 % Leben, Taumeln durch angesammelten Schaden
- **Perfektes Ausweichen:** Wer erst im letzten Moment rollt, bekommt Zeitlupe (Einzelspieler),
  30 Ausdauer zurück und +30 % Schaden auf den nächsten Treffer. Ein Funkeln am Monster zeigt den Moment an.
- **Rollangriffe:** Angriff während der Ausweichrolle – Schulterstoß, Rollschnitt, Schildstoß, Aufwärtshieb, Rollschuss, Funkenfächer, Kettenwirbel
- **Erschöpfung:** Nach vielen Angriffen oder langem Hinterherrennen schnauft das Monster ein paar Sekunden
  und gerät leichter ins Taumeln
- Blocken kostet je nach Monster Ausdauer und etwas Leben; lila markierte Angriffe sind nicht blockbar
- **4 Arenen** (oder zufällig), jede mit eigener Gefahr und eigenem Hilfsmittel (E am Objekt):
  - *Felsenkessel*: Felsen stürzen herab · Stützbalken lösen → Felslawine verschüttet das Monster
  - *Glutkessel*: Lavarisse flammen auf (trifft auch das Monster) · Magmaventil → alle Risse brechen aus
  - *Moorgrund*: Schlamm bremst alle, Gasblasen vergiften · Würgeranke scharf machen → fesselt das Monster
  - *Frostkluft*: Glatteis und Frostwind · Eiszapfen abschießen oder lockern → friert das Monster ein
- Hindernisse (Felsen, Basaltsäulen, Baumstümpfe, Eiskristalle) sind Deckung gegen Geschosse,
  Monster krachen beim Ansturm dagegen und taumeln; sie zerfallen mit der Zeit, neue entstehen mit Vorwarnung
- Prozedurale Musik und Soundeffekte (Web Audio, keine Audiodateien)
- Grafik: schattierte Sprites mit Lichtverlauf, Kontur und Oberflächenstruktur (Fell, Schuppen, Risse),
  Schwung-Spuren mit Verlauf, Funken bei Treffern, Arena-Farbstimmung und Vignette – alles live gezeichnet, keine Bilddateien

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
    attacks.js   allgemeine Angriffsarten (Kegel, Ansturm, Sprung, Geschosse, Rollen, Dornenspur,
                 Lasso, Dornenkreis, Schattensprung, Spiegelbilder, Wellen …)
    monster.js   allgemeine Monster-KI, Trefferzonen
    grubbel.js   } je Monster: Werte, Angriffsliste, Aussehen
    kragmor.js   }
    vexra.js     }
    skarn.js     }
    zorgath.js   }
    kullo.js     }
    dorna.js     }
    umbra.js     }
  arena.js       Arena-Kern: Hindernisse, Zonen, interaktive Objekte, Netzabgleich
  arenas/        je Arena: Boden, Gefahren, Interaktion (quarry, volcano, swamp, frost)
  ui.js          Menüs, Lobby, Optionen und HUD
  net.js         Mehrspieler: Lobby, Eingaben, Spielstand-Übertragung
  main.js        Spielschleife, Zustände, Kamera
```

Ein neues Monster = eine neue Datei in `src/monsters/`, die `MONSTER_TYPES.<name>` füllt,
plus Eintrag in `MONSTER_ORDER` und ein `<script>`-Tag in `index.html`.
Bruchteile werden dort als `breaks: [...]` beschrieben, Kampfphasen als `phases: [...]`,
die Schwierigkeit als Stufe aus `DIFFICULTIES` (Format siehe Kommentar oben in `monster.js`).

Die Spielfigur liest Eingaben nur über ein Steuerungsobjekt: `LocalControls` (eigene Tastatur/Maus)
oder `RemoteControls` (Eingaben eines Mitspielers aus dem Netzwerk). Im Mehrspieler rechnet nur der Host;
Mitspieler schicken Eingaben und zeigen den empfangenen Spielstand (~30×/s) an.
