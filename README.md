# OC I · Karten

Kleine Lern-App (PWA) zum Üben von Reaktionsmechanismen. Statisches HTML/CSS/JS ohne Build-Schritt, läuft nach dem ersten Öffnen offline.

**Die Karten sind mitgeliefert.** Beim Start liest die App `decks/index.json`, installiert fehlende Decks und ersetzt veraltete; der Lernfortschritt bleibt erhalten. Offline arbeitet sie mit dem gespeicherten Stand. Zusätzliche Decks lassen sich als ZIP über „Deck importieren“ einlesen. Format: [DECK_FORMAT.md](DECK_FORMAT.md).

**Installation auf Android:** Seite in Chrome öffnen → Menü (⋮) → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.

**Bedienung**
- Decks ankreuzen → Start.
- Deck antippen (Name oder ›): Liste aller Karten. Haken = Karte wird abgefragt; Text antippen zeigt die ganze Karte mit Antwort, Bildern und Nachfragen, mit ‹ › blättern.
- Karte: Frage → Tippen → Name → „Name richtig/falsch“ → „Mechanismus“ (Bedingungen, Bilder, darunter Varianten, erklärte Bedingungen und Nachfragen; Antwort einer Nachfrage durch Tippen) → „Mechanismus richtig/falsch“ → nächste Karte. Tippen auf ein Bild öffnet das Vollbild mit −/+.
- „‹ Vorige“ geht eine Karte zurück und nimmt deren Bewertung zurück.
- „Nur Fehler“ wiederholt die Karten, deren letzte Bewertung „falsch“ war.
- Mechanismen und Grundlagen sind getrennte Bereiche und werden nie gemischt.
- „Decks verwalten“ → „Entfernen“ löscht ein Deck vom Gerät; mitgelieferte Decks bleiben dann entfernt, bis man „Mitgelieferte Decks wiederherstellen“ wählt.

**Dateien:** `index.html`, `style.css`, `app.js` (Oberfläche), `logic.js` (Logik), `sw.js` (Offline), `manifest.webmanifest`, `icons/`, `decks/` (mitgelieferte Decks, erzeugt im privaten Repo mit `tools/build_deck.py`).

## Stand Dezember 2026

Bereich Mechanismen: „Prüfungsfragen“ (Standard, nach Themen gruppiert), „Grundmechanismen“ (ganz einfache Mechanismen), „Mechanismen“ (vorne nur der Name, nach Kapiteln, mit Suche),
„Regio- und Stereochemie“, „Weitere Mechanismen“, „Biochemie-Mechanismen“. Beim ersten Start dieser Version wird die Deckauswahl im
Bereich Mechanismen einmalig auf „nur Prüfungsfragen“ gesetzt (`einst.version = 3`); der Fortschritt bleibt.
