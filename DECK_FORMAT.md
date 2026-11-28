# Kartenformat (deck.json)

„Karten aktualisieren“ lädt zuerst `deck.zip` (eine Datei, ohne Cache) und entpackt sie; gelingt das nicht, lädt die App `deck/deck.json` und die darin genannten Bilder einzeln (Pfade relativ zu `deck/`). Eine importierte `deck.zip` enthält dieselbe Struktur (`deck/deck.json`, `deck/img/…`; `deck.json` darf auch im ZIP-Wurzelverzeichnis liegen, Bildpfade sind dann relativ dazu).

Erzeugt wird das Deck im privaten Repo mit `python3 tools/build_deck.py <pfad/zu/oc-karten>` aus `data/mechanismen.json`, `data/konzepte.json` und den Mechanismus-SVGs (`out/mech/svg/`). Spätere Sessions ändern die Daten dort und bauen neu.

```json
{
  "version": 1,
  "erstellt": "2026-11-28 18:00",
  "vollstaendig": true,
  "entfernen": ["M045"],
  "karten": [
    { "id": "M030", "stapel": "pruefungsauswahl", "typ": "mechanismus",
      "frage": "Wie stellen Sie aus Anilin Phenol her?",
      "name": "Diazotierung und Phenolverkochung",
      "bedingungen": ["H₂O", "H₂SO₄ (verd.)", "Δ"],
      "bilder": ["img/M029-1.svg", "img/M030-1.svg"],
      "nachfragen": [{ "f": "Warum ist das Phenylkation so instabil?", "a": "…" }],
      "quelle": "Skript S. 62, 63" },
    { "id": "G01", "stapel": "grundlagen", "typ": "konzept",
      "frage": "…", "antwort": "Absatz 1\n\nAbsatz 2", "nachfragen": [], "quelle": "Skript S. 34" }
  ]
}
```

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `id` | ja | Feste ID (`M001`… Mechanismen in Skriptreihenfolge, `G01`… Konzepte). Fortschritt hängt an der ID. |
| `stapel` | ja | `pruefungsauswahl`, `wahrscheinlich`, `grundlagen`, `unwahrscheinlich` |
| `typ` | ja | `mechanismus` (Frage → Name → Mechanismus) oder `konzept` (Frage → Antwort) |
| `frage` | ja | So formuliert, wie der Prüfer fragt; muss eindeutig auf einen Mechanismus führen |
| `name` | bei `mechanismus` | Wird nach dem ersten Tippen gezeigt |
| `bedingungen` | nein | Liste kurzer Texte (Reagenzien, Temperatur, …) |
| `bilder` | nein | Liste von Bildpfaden (SVG oder PNG, relativ zu `deck/`), werden untereinander gezeigt |
| `antwort` | bei `konzept` | Text; Leerzeile (`\n\n`) trennt Absätze |
| `nachfragen` | nein | Höchstens 3 Objekte `{f, a}` |
| `quelle` | nein | Fußzeile, z. B. „Skript S. 87“ |

**Zusammenführen:** Beim Aktualisieren/Import werden Karten über die `id` zusammengeführt. Gleiche ID → Inhalt wird ersetzt. Neue ID → wird ergänzt. IDs in `entfernen` werden gelöscht. Mit `"vollstaendig": true` gilt nur das neue Deck (alte Karten, die fehlen, verschwinden; nicht mehr benutzte Bilder werden aus dem Speicher gelöscht). Der Lernfortschritt liegt getrennt im Browser (`localStorage`, Schlüssel `oc.fortschritt`, nach ID) und bleibt bei gleicher ID erhalten.

**Bilder:** Eine Mechanismus-Zeile = ein Bild (`<ID>-<n>.svg`), Zeilen höchstens ca. 12 cm breit, damit sie auf dem Handy lesbar sind. In der App werden sie in natürlicher Größe gezeigt (bei Bedarf auf Kartenbreite verkleinert); Tippen öffnet die Vollbildansicht mit Zoom.
