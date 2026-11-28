# OC I · Karten

Kleine Lern-App (PWA) für die mündliche Prüfung OC I. Statisches HTML/CSS/JS ohne Build-Schritt, läuft offline.

**Installation auf Android:** Seite in Chrome öffnen → Menü (⋮) → „Zum Startbildschirm hinzufügen“ bzw. „App installieren“.

- `index.html`, `style.css`, `app.js` (Oberfläche), `logic.js` (Logik), `sw.js` (Offline), `manifest.webmanifest`
- `deck/deck.json` + `deck/img/` – Kartendeck; `deck.zip` – dasselbe als Importdatei
- Kartenformat: [DECK_FORMAT.md](DECK_FORMAT.md)

Fortschritt liegt im Browser (localStorage), importierte Karten in IndexedDB.
