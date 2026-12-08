/* OC-Karten – reine Logik (ohne DOM), auch in Node testbar. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OCLogic = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* Zwei getrennte Bereiche: Mechanismen und Grundlagen werden nie in einer Sitzung gemischt. */
  var BEREICHE = [
    { id: "mechanismen", label: "Mechanismen" },
    { id: "grundlagen", label: "Grundlagen" }
  ];

  function vergleicheId(a, b) {
    return String(a).localeCompare(String(b), "de", { numeric: true });
  }

  function slug(s) {
    return String(s || "deck").replace(/\.zip$/i, "").toLowerCase()
      .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "deck";
  }

  /* Prüft die Rohdaten einer deck.json grob auf Gültigkeit. Gibt eine Liste von Fehlermeldungen zurück. */
  function pruefeDeck(deck) {
    var f = [];
    if (!deck || typeof deck !== "object") return ["Deck ist kein Objekt"];
    if (!Array.isArray(deck.karten)) return ["Feld 'karten' fehlt"];
    if (!deck.karten.length) f.push("Deck enthält keine Karten");
    var ids = {};
    deck.karten.forEach(function (k, i) {
      if (!k.id) f.push("Karte " + i + " ohne id");
      else if (ids[k.id]) f.push("doppelte id " + k.id);
      ids[k.id] = 1;
      if (!k.frage) f.push((k.id || i) + ": frage fehlt");
      if (k.typ === "mechanismus" && !k.name) f.push(k.id + ": name fehlt");
      if (k.typ === "konzept" && !k.antwort) f.push(k.id + ": antwort fehlt");
    });
    return f;
  }

  /* Macht aus den Rohdaten einer deck.json ein Deck-Objekt der App.
     Kopf: roh.deck = {id, name, bereich, reihenfolge, standard}. Fehlt er, wird er aus dem Dateinamen abgeleitet. */
  function normalisiereDeck(roh, dateiname) {
    var kopf = roh.deck || {};
    var nurKonzepte = roh.karten.every(function (k) { return k.typ === "konzept"; });
    var bereich = kopf.bereich === "grundlagen" || kopf.bereich === "mechanismen" ? kopf.bereich
      : (nurKonzepte ? "grundlagen" : "mechanismen");
    var name = kopf.name || String(dateiname || "Deck").replace(/\.zip$/i, "").replace(/_/g, " ");
    return {
      id: String(kopf.id || slug(dateiname || name)),
      name: name,
      bereich: bereich,
      reihenfolge: typeof kopf.reihenfolge === "number" ? kopf.reihenfolge : 99,
      standard: kopf.standard !== false,
      erstellt: roh.erstellt || "",
      // Decks mit Gruppen (Themen, Kapitel) behalten ihre Reihenfolge, sonst nach ID sortieren
      karten: roh.karten.some(function (k) { return k.gruppe; }) ? roh.karten.slice()
        : roh.karten.slice().sort(function (a, b) { return vergleicheId(a.id, b.id); })
    };
  }

  function sortDecks(decks) {
    return Object.keys(decks).map(function (id) { return decks[id]; }).sort(function (a, b) {
      var ba = a.bereich === "grundlagen" ? 1 : 0, bb = b.bereich === "grundlagen" ? 1 : 0;
      return (ba - bb) || (a.reihenfolge - b.reihenfolge) || String(a.name).localeCompare(String(b.name), "de");
    });
  }

  /* Übernimmt ein importiertes Deck.
     - Gibt es schon ein Deck mit derselben Deck-ID, wird es vollständig ersetzt (Karten über die ID:
       gleiche ID = ersetzt, neue ID = neu, fehlende ID = entfällt).
     - Eine Karten-ID gibt es nur in einem Deck: steht sie schon in einem anderen Deck, wandert sie ins neue.
     Der Fortschritt liegt getrennt (nach Karten-ID) und wird hier nicht angefasst. */
  function uebernehmeDeck(decks, neu) {
    var out = {}, geaendert = [];
    var neuIds = {};
    neu.karten.forEach(function (k) { neuIds[k.id] = 1; });
    var altIds = {};
    if (decks[neu.id]) decks[neu.id].karten.forEach(function (k) { altIds[k.id] = 1; });
    var verschoben = 0;
    Object.keys(decks).forEach(function (id) {
      if (id === neu.id) return;
      var d = decks[id];
      var rest = d.karten.filter(function (k) { return !neuIds[k.id]; });
      if (rest.length !== d.karten.length) {
        verschoben += d.karten.length - rest.length;
        d = Object.assign({}, d, { karten: rest });
        geaendert.push(id);
      }
      out[id] = d;
    });
    out[neu.id] = neu;
    var ersetzt = 0, neuAnz = 0, entfallen = 0;
    neu.karten.forEach(function (k) { if (altIds[k.id]) ersetzt++; else neuAnz++; });
    Object.keys(altIds).forEach(function (id) { if (!neuIds[id]) entfallen++; });
    return {
      decks: out, geaendert: geaendert,
      info: { ersetzt: ersetzt, neu: neuAnz, entfallen: entfallen, verschoben: verschoben, gesamt: neu.karten.length, warNeu: !decks[neu.id] }
    };
  }

  function entferneDeck(decks, id) {
    var out = {};
    Object.keys(decks).forEach(function (k) { if (k !== id) out[k] = decks[k]; });
    return out;
  }

  /* Karten der gewählten Decks eines Bereichs, in Deck-Reihenfolge und darin nach ID.
     einst.aus: {kartenId: true} für einzeln ausgeschaltete Karten. */
  function kartenDerAuswahl(decks, einst) {
    var out = [], gesehen = {};
    sortDecks(decks).forEach(function (d) {
      if (d.bereich !== einst.bereich || !einst.decks[d.id]) return;
      d.karten.forEach(function (k) {
        if (einst.aus && einst.aus[k.id]) return; // einzeln ausgeschaltete Karte
        if (!gesehen[k.id]) { gesehen[k.id] = 1; out.push(k); }
      });
    });
    return out;
  }

  /* Bewertung speichern. feld: "name" | "mech" | "konzept"; ok: true/false */
  function bewerte(fortschritt, id, feld, ok, jetzt) {
    var f = Object.assign({}, fortschritt);
    var e = Object.assign({}, f[id] || {});
    e[feld] = ok ? 1 : 0;
    e.t = jetzt || Date.now();
    f[id] = e;
    return f;
  }

  /* Eine Karte gilt als Fehler, wenn die letzte Bewertung eines Feldes "falsch" war. */
  function istFehler(fortschritt, id) {
    var e = fortschritt[id];
    if (!e) return false;
    return e.name === 0 || e.mech === 0 || e.konzept === 0;
  }

  function mische(arr, zufall) {
    var a = arr.slice();
    var r = zufall || Math.random;
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* Baut die Warteschlange einer Sitzung.
     einst: {bereich: "mechanismen"|"grundlagen", decks: {deckId: bool}, modus: "alle"|"fehler", mischen: bool} */
  function baueSitzung(decks, fortschritt, einst, zufall) {
    var karten = kartenDerAuswahl(decks, einst);
    if (einst.modus === "fehler") {
      karten = karten.filter(function (k) { return istFehler(fortschritt, k.id); });
    }
    var ids = karten.map(function (k) { return k.id; });
    if (einst.mischen) ids = mische(ids, zufall);
    return { ids: ids, pos: 0, modus: einst.modus, bereich: einst.bereich };
  }

  function zaehleFehler(decks, fortschritt, einst) {
    return kartenDerAuswahl(decks, einst).filter(function (k) { return istFehler(fortschritt, k.id); }).length;
  }

  /* --- Minimaler ZIP-Leser (gespeicherte und deflate-Einträge) ---
     inflateRaw: function(Uint8Array) -> Promise<Uint8Array> (nur für Methode 8 nötig) */
  function leseZip(buffer, inflateRaw) {
    var u8 = new Uint8Array(buffer);
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    var eocd = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error("Keine ZIP-Datei"));
    var anzahl = dv.getUint16(eocd + 10, true);
    var cdOff = dv.getUint32(eocd + 16, true);
    var p = cdOff;
    var eintraege = [];
    for (var n = 0; n < anzahl; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) return Promise.reject(new Error("ZIP-Verzeichnis beschädigt"));
      var methode = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var nlen = dv.getUint16(p + 28, true);
      var xlen = dv.getUint16(p + 30, true);
      var clen = dv.getUint16(p + 32, true);
      var lho = dv.getUint32(p + 42, true);
      var name = new TextDecoder("utf-8").decode(u8.subarray(p + 46, p + 46 + nlen));
      eintraege.push({ name: name, methode: methode, csize: csize, lho: lho });
      p += 46 + nlen + xlen + clen;
    }
    var dateien = {};
    var jobs = eintraege.filter(function (e) { return !/\/$/.test(e.name); }).map(function (e) {
      var l = e.lho;
      var nlen = dv.getUint16(l + 26, true), xlen = dv.getUint16(l + 28, true);
      var start = l + 30 + nlen + xlen;
      var daten = u8.slice(start, start + e.csize);
      if (e.methode === 0) { dateien[e.name] = daten; return Promise.resolve(); }
      if (e.methode === 8) {
        if (!inflateRaw) return Promise.reject(new Error("Deflate nicht unterstützt"));
        return inflateRaw(daten).then(function (out) { dateien[e.name] = out; });
      }
      return Promise.reject(new Error("ZIP-Methode " + e.methode + " nicht unterstützt"));
    });
    return Promise.all(jobs).then(function () { return dateien; });
  }

  /* Sucht deck.json im ZIP und ordnet Bildpfade zu (img/... relativ zu deck.json). */
  function deckAusZip(dateien) {
    var jsonName = null;
    Object.keys(dateien).forEach(function (n) {
      if (/(^|\/)deck\.json$/.test(n) && (jsonName === null || n.length < jsonName.length)) jsonName = n;
    });
    if (!jsonName) throw new Error("deck.json fehlt in der ZIP-Datei");
    var basis = jsonName.slice(0, jsonName.length - "deck.json".length);
    var deck = JSON.parse(new TextDecoder("utf-8").decode(dateien[jsonName]));
    var bilder = {};
    deck.karten.forEach(function (k) {
      (k.bilder || []).forEach(function (b) {
        var d = dateien[basis + b] || dateien[b];
        if (d) bilder[b] = d;
      });
    });
    return { deck: deck, bilder: bilder };
  }

  function bildTyp(pfad) {
    if (/\.svg$/i.test(pfad)) return "image/svg+xml";
    if (/\.png$/i.test(pfad)) return "image/png";
    if (/\.jpe?g$/i.test(pfad)) return "image/jpeg";
    return "application/octet-stream";
  }

  return {
    BEREICHE: BEREICHE, pruefeDeck: pruefeDeck, normalisiereDeck: normalisiereDeck, sortDecks: sortDecks,
    uebernehmeDeck: uebernehmeDeck, entferneDeck: entferneDeck, kartenDerAuswahl: kartenDerAuswahl,
    bewerte: bewerte, istFehler: istFehler, mische: mische, baueSitzung: baueSitzung,
    zaehleFehler: zaehleFehler, leseZip: leseZip, deckAusZip: deckAusZip, bildTyp: bildTyp, slug: slug
  };
});
