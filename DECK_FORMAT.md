# Deck-Format

Die App enthält keine Karten und lädt nichts aus dem Netz nach. Jedes Deck ist eine ZIP-Datei, die über „Deck importieren“ vom Gerät eingelesen wird. Karten und Bilder liegen danach im Gerätespeicher (IndexedDB), die App läuft offline.

## Aufbau einer Deck-ZIP

```
Mechanismen_Pruefungsauswahl.zip
├── deck.json
└── img/
    ├── M003-1.svg
    └── …
```

`deck.json` darf auch in einem Unterordner liegen; Bildpfade gelten relativ zu `deck.json`. Unterstützt werden gespeicherte und Deflate-komprimierte ZIP-Einträge.

## deck.json

```json
{
  "version": 2,
  "deck": {
    "id": "mech-pruefungsauswahl",
    "name": "Prüfungsauswahl",
    "bereich": "mechanismen",
    "reihenfolge": 1,
    "standard": true
  },
  "erstellt": "2026-11-28 20:00",
  "karten": [
    {
      "id": "M030",
      "typ": "mechanismus",
      "frage": "Wie stellen Sie aus Anilin über ein Diazoniumsalz Phenol her?",
      "name": "Phenolverkochung",
      "bedingungen": ["1. NaNO₂, H₂SO₄ (aq), 0–5 °C", "2. H₂O, Δ"],
      "bilder": ["img/M030-1.svg", "img/M030-2.svg"],
      "nachfragen": [{"f": "Warum ist das Phenylkation so instabil?", "a": "…"}]
    },
    {
      "id": "G01",
      "typ": "konzept",
      "frage": "…",
      "antwort": "Absatz 1\n\nAbsatz 2",
      "nachfragen": []
    }
  ]
}
```

### Kopf `deck`

| Feld | Bedeutung |
|---|---|
| `id` | feste Kennung des Decks. **Gleiche `id` = dasselbe Deck:** ein erneuter Import ersetzt es. |
| `name` | Anzeigename in der App |
| `bereich` | `"mechanismen"` oder `"grundlagen"`. Die beiden Bereiche werden in der App getrennt geübt und nie gemischt. |
| `reihenfolge` | Position in der Deck-Liste (Zahl) |
| `standard` | `false` = Deck ist nach dem Import zunächst abgewählt |

Fehlt der Kopf, leitet die App `id` und `name` aus dem Dateinamen ab; der Bereich ist „grundlagen“, wenn alle Karten vom Typ `konzept` sind, sonst „mechanismen“.

### Karten

| Feld | Typ | Bedeutung |
|---|---|---|
| `id` | Text | feste Kennung (M001 …, G01 …). Der Lernfortschritt hängt an dieser ID. |
| `typ` | `mechanismus` / `konzept` | Ablauf der Karte |
| `frage` | Text | Vorderseite |
| `name` | Text | nur `mechanismus`: Name der Reaktion (erste Antwortstufe) |
| `bedingungen` | Liste | nur `mechanismus`: Reaktionsbedingungen |
| `bilder` | Liste | nur `mechanismus`: Zeilen des Mechanismus als SVG, in Reihenfolge |
| `antwort` | Text | nur `konzept`: Antwort; Absätze durch Leerzeile getrennt |
| `nachfragen` | Liste `{f, a}` | optional, höchstens 5; die App zeigt die Fragen vor der Bewertung, die Antwort nach Tippen |
| `varianten` | Liste Text | optional: Substratklassen (primär, sekundär, tertiär), Alternativen, Namen anderer Methoden. „Label: Text“ zeigt das Label fett |
| `bildname` | Text | optional, nur `mechanismus`: Beschriftung des zweiten Schritts statt „Mechanismus“ (z. B. „Struktur“) |
| `bildhinweis` | Text | optional, nur `mechanismus`: kurzer Satz über den Bildern, wenn die Zeichnung ein anderes Beispiel zeigt als die Frage |
| `direkt` | true | optional, nur `mechanismus`: Die Vorderseite ist schon der Name; ein Tippen zeigt gleich Mechanismus und Bewertung (kein Namensschritt) |
| `unterzeile` | Text | optional: zweite Zeile unter der Frage, z. B. die Umwandlung „prim. Alkohol → Aldehyd“ |
| `gruppe` | Text | optional: Gruppe in der Deck-Liste (Thema, Kapitel). Hat ein Deck Gruppen, behält die App die Reihenfolge der Datei; sonst sortiert sie nach ID |
| `bildgruppen` | Liste von `{titel, bilder}` | optional, nur `mechanismus`: Bilder mit Überschrift („Schritt 1: Nitrierung“, „Alternative: Glycolspaltung“). `bilder` bleibt die vollständige Liste |
| `warum` | Liste Text | optional: Lösungsmittel und Reaktionsbedingungen erklärt, gleiche Schreibweise |

## Import, Aktualisieren, Entfernen

- **Import:** Eine oder mehrere ZIP-Dateien auswählen. Jedes Deck erscheint in seinem Bereich.
- **Aktualisieren:** Eine neuere ZIP mit derselben Deck-`id` importieren. Das Deck wird ersetzt: Karten mit gleicher ID bekommen den neuen Inhalt, neue IDs kommen dazu, fehlende IDs entfallen. Der Lernfortschritt bleibt erhalten, weil er getrennt nach Karten-ID gespeichert ist (`localStorage`, Schlüssel `oc.fortschritt`).
- **Eine Karten-ID gibt es nur in einem Deck.** Steht eine importierte Karte schon in einem anderen Deck, wandert sie in das neu importierte.
- **Entfernen:** „Decks verwalten“ → „Entfernen“ löscht das Deck und seine Bilder vom Gerät. Der Fortschritt bleibt gespeichert und gilt wieder, wenn das Deck erneut importiert wird.
- **Zurücksetzen** löscht nur den Lernfortschritt, nicht die Decks.
- **Einzelne Karten aus- und einschalten:** in der Deck-Ansicht (Deck antippen). Gespeichert in `oc.einstellungen.v2` unter `aus` (`{kartenId: true}`); ausgeschaltete Karten kommen in keiner Sitzung vor.

## Decks erzeugen

Die Decks werden im privaten Repo `oc-pruefung` mit `tools/build_deck.py` aus `data/pruefungsfragen.json`, `data/mechanismen.json`, `data/konzepte.json` und den Zeichnungen erzeugt und zusätzlich nach `decks/` dieses Repos kopiert (mitgelieferte Decks). `decks/index.json` listet sie: `{"decks": [{"id", "datei", "erstellt", "hash"}]}`. Ändert sich der Inhalt eines Decks, ändert sich `erstellt`, und die App lädt es beim nächsten Start neu.
