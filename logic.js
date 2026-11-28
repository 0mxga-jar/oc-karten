/* OC-Karten – reine Logik (ohne DOM), auch in Node testbar. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.OCLogic = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var STAPEL = [
    { id: "pruefungsauswahl", label: "Prüfungsauswahl", standard: true },
    { id: "wahrscheinlich", label: "Weitere wahrscheinliche", standard: true },
    { id: "grundlagen", label: "Grundlagen", standard: true },
    { id: "unwahrscheinlich", label: "Unwahrscheinliche", standard: false }
  ];

  function stapelIndex(s) {
    for (var i = 0; i < STAPEL.length; i++) if (STAPEL[i].id === s) return i;
    return STAPEL.length;
  }

  function sortKarten(karten) {
    return karten.slice().sort(function (a, b) {
      var d = stapelIndex(a.stapel) - stapelIndex(b.stapel);
      if (d) return d;
      return String(a.id).localeCompare(String(b.id), "de", { numeric: true });
    });
  }

  /* Prüft ein Deck grob auf Gültigkeit. Gibt eine Liste von Fehlermeldungen zurück. */
  function pruefeDeck(deck) {
    var f = [];
    if (!deck || typeof deck !== "object") return ["Deck ist kein Objekt"];
    if (!Array.isArray(deck.karten)) return ["Feld 'karten' fehlt"];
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

  /* Führt ein neues Deck über die ID mit dem alten zusammen.
     - Karten mit gleicher ID: Inhalt wird ersetzt.
     - Neue IDs: werden ergänzt.
     - Alte IDs, die im neuen Deck fehlen: bleiben erhalten, außer sie stehen in neu.entfernen
       oder neu.vollstaendig === true (dann gilt nur das neue Deck).
     Der Fortschritt liegt getrennt (nach ID) und wird hier nicht angefasst. */
  function mergeDecks(alt, neu) {
    var map = {};
    var vorher = {};
    var entfernen = {};
    if (alt && Array.isArray(alt.karten)) alt.karten.forEach(function (k) { vorher[k.id] = 1; });
    (neu.entfernen || []).forEach(function (id) { entfernen[id] = 1; });
    if (alt && Array.isArray(alt.karten) && !neu.vollstaendig) {
      alt.karten.forEach(function (k) { if (!entfernen[k.id]) map[k.id] = k; });
    }
    var ersetzt = 0, neuAnz = 0;
    neu.karten.forEach(function (k) {
      if (vorher[k.id]) ersetzt++; else neuAnz++;
      map[k.id] = k;
    });
    var karten = sortKarten(Object.keys(map).map(function (id) { return map[id]; }));
    return {
      deck: { version: neu.version || 1, erstellt: neu.erstellt || "", karten: karten },
      info: { ersetzt: ersetzt, neu: neuAnz, gesamt: karten.length }
    };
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
     einst: {stapel: {id: bool}, modus: "alle"|"fehler", mischen: bool} */
  function baueSitzung(deck, fortschritt, einst, zufall) {
    var karten = sortKarten(deck.karten).filter(function (k) {
      return einst.stapel[k.stapel];
    });
    if (einst.modus === "fehler") {
      karten = karten.filter(function (k) { return istFehler(fortschritt, k.id); });
    }
    var ids = karten.map(function (k) { return k.id; });
    if (einst.mischen) ids = mische(ids, zufall);
    return { ids: ids, pos: 0, modus: einst.modus };
  }

  function zaehleFehler(deck, fortschritt, einst) {
    return deck.karten.filter(function (k) {
      return (!einst || einst.stapel[k.stapel]) && istFehler(fortschritt, k.id);
    }).length;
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
    STAPEL: STAPEL, sortKarten: sortKarten, pruefeDeck: pruefeDeck, mergeDecks: mergeDecks,
    bewerte: bewerte, istFehler: istFehler, mische: mische, baueSitzung: baueSitzung,
    zaehleFehler: zaehleFehler, leseZip: leseZip, deckAusZip: deckAusZip, bildTyp: bildTyp
  };
});
