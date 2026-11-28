# OC I · Karten

Kleine Lern-App (PWA) zum Üben von Reaktionsmechanismen. Statisches HTML/CSS/JS ohne Build-Schritt, läuft nach dem ersten Öffnen offline.

**Die App enthält keine Karten.** Decks werden als ZIP-Datei über „Deck importieren“ vom Gerät eingelesen; die App lädt nichts nach. Format: [DECK_FORMAT.md](DECK_FORMAT.md).

**Installation auf Android:** Seite in Chrome öffnen → Menü (⋮) → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.

**Bedienung**
- Deck importieren → Decks ankreuzen → Start.
- Karte: Frage → Tippen → Name → „Name richtig/falsch“ → „Mechanismus“ (Bedingungen und Bilder; Tippen auf ein Bild öffnet das Vollbild mit −/+) → „Mechanismus richtig/falsch“ → nächste Karte.
- „‹ Vorige“ geht eine Karte zurück und nimmt deren Bewertung zurück.
- „Nur Fehler“ wiederholt die Karten, deren letzte Bewertung „falsch“ war.
- Mechanismen und Grundlagen sind getrennte Bereiche und werden nie gemischt.
- „Decks verwalten“ → „Entfernen“ löscht ein Deck vom Gerät.

**Dateien:** `index.html`, `style.css`, `app.js` (Oberfläche), `logic.js` (Logik), `sw.js` (Offline), `manifest.webmanifest`, `icons/`.
