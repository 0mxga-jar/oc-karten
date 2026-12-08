/* OC-Karten – Oberfläche. Logik in logic.js (OCLogic).
   Die Karten werden mitgeliefert: decks/index.json listet die Deck-ZIPs. Beim Start installiert die App
   fehlende Decks und ersetzt veraltete (Vergleich über „erstellt“); der Lernfortschritt hängt an der
   Karten-ID und bleibt erhalten. Vom Nutzer entfernte mitgelieferte Decks werden nicht wieder geladen,
   bis er sie wiederherstellt. Eigene Decks lassen sich zusätzlich als ZIP importieren. */
(function () {
  "use strict";
  var L = window.OCLogic;
  var LS_F = "oc.fortschritt", LS_E = "oc.einstellungen.v2", LS_S = "oc.sitzung.v2", LS_A = "oc.ausgeblendet";
  var REF_PX = 340; // 12 cm Zeilenbreite = 340 pt (SVG-Maße sind pt, der Browser liest sie als px)
  var BILD_SKALA = 4 / 3; // pt -> CSS-px: 10-pt-Formelschrift ≈ 13 px; breite Zeilen werden per max-width begrenzt
  var VERLAUF_MAX = 30;

  var zustand = {
    decks: {},          // deckId -> {id, name, bereich, reihenfolge, standard, erstellt, karten}
    bildUrls: {},       // deckId|pfad -> Objekt-URL
    fortschritt: lade(LS_F, {}),
    einst: lade(LS_E, null),
    sitzung: lade(LS_S, null),
    ausgeblendet: lade(LS_A, {}),   // vom Nutzer entfernte mitgelieferte Decks
    mitgeliefert: {},               // deckId -> true (laut decks/index.json)
    laedt: false,
    schritt: null
  };
  if (!zustand.einst || !zustand.einst.decks) {
    zustand.einst = { bereich: "mechanismen", decks: {}, modus: "alle", mischen: true };
  }
  if (!zustand.einst.aus) zustand.einst.aus = {}; // einzeln ausgeschaltete Karten
  // Neuordnung der Decks (Dez. 2026), einmalig: im Bereich Mechanismen nur die Prüfungsfragen vorauswählen
  // und eine laufende Sitzung verwerfen (Fortschritt bleibt erhalten)
  if ((zustand.einst.version || 0) < 3) {
    var MECH_STANDARD = { "mech-pruefungsauswahl": true, "grundmechanismen": false, "mech-wahrscheinlich": false, "regio": false,
                          "mech-unwahrscheinlich": false, "biochemie-mech": false };
    Object.keys(MECH_STANDARD).forEach(function (id) { zustand.einst.decks[id] = MECH_STANDARD[id]; });
    zustand.einst.version = 3;
    zustand.sitzung = null;
    try { localStorage.setItem(LS_E, JSON.stringify(zustand.einst)); localStorage.removeItem(LS_S); } catch (e) {}
  }
  var deckSicht = { id: null, pos: 0, scroll: 0 };

  function $(id) { return document.getElementById(id); }
  function lade(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function speichere(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function meldung(t) { $("meldung").textContent = t || ""; }
  function el(tag, klasse, text) {
    var e = document.createElement(tag);
    if (klasse) e.className = klasse;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  /* ---------- IndexedDB: Decks und Bilder ---------- */
  var dbPromise = null;
  function db() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (res, rej) {
      var r = indexedDB.open("oc-karten", 2);
      r.onupgradeneeded = function () {
        var d = r.result;
        // Version 1 hatte ein einziges, automatisch geladenes Gesamt-Deck: verwerfen.
        ["deck", "bilder", "decks"].forEach(function (n) { if (d.objectStoreNames.contains(n)) d.deleteObjectStore(n); });
        d.createObjectStore("decks");
        d.createObjectStore("bilder");
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbPromise;
  }
  function tx(stores, modus, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(stores, modus);
        fn(t);
        t.oncomplete = function () { res(); };
        t.onerror = function () { rej(t.error); };
        t.onabort = function () { rej(t.error || new Error("Speichern abgebrochen")); };
      });
    });
  }
  function bildBereich(deckId) { return IDBKeyRange.bound(deckId + "|", deckId + "|￿"); }
  function ladeAllesDB() {
    var decks = {}, bilder = {};
    return tx(["decks", "bilder"], "readonly", function (t) {
      t.objectStore("decks").openCursor().onsuccess = function (ev) {
        var c = ev.target.result; if (c) { decks[c.key] = c.value; c.continue(); }
      };
      t.objectStore("bilder").openCursor().onsuccess = function (ev) {
        var c = ev.target.result; if (c) { bilder[c.key] = c.value; c.continue(); }
      };
    }).then(function () { return { decks: decks, bilder: bilder }; });
  }
  /* Speichert ein importiertes Deck samt Bildern (alte Bilder dieses Decks werden ersetzt)
     und die übrigen Decks, aus denen Karten in das neue Deck gewandert sind. */
  function speichereImportDB(deck, bilder, weitere) {
    return tx(["decks", "bilder"], "readwrite", function (t) {
      var ds = t.objectStore("decks"), bs = t.objectStore("bilder");
      ds.put(deck, deck.id);
      weitere.forEach(function (d) { ds.put(d, d.id); });
      bs.delete(bildBereich(deck.id));
      Object.keys(bilder).forEach(function (p) { bs.put(bilder[p], deck.id + "|" + p); });
    });
  }
  function loescheDeckDB(id) {
    return tx(["decks", "bilder"], "readwrite", function (t) {
      t.objectStore("decks").delete(id);
      t.objectStore("bilder").delete(bildBereich(id));
    });
  }
  function setzeBildUrls(deckId, bilder) {
    var vor = deckId + "|";
    Object.keys(zustand.bildUrls).forEach(function (k) {
      if (k.indexOf(vor) === 0) { URL.revokeObjectURL(zustand.bildUrls[k]); delete zustand.bildUrls[k]; }
    });
    Object.keys(bilder).forEach(function (p) { zustand.bildUrls[vor + p] = URL.createObjectURL(bilder[p]); });
  }

  /* ---------- Deck importieren / entfernen ---------- */
  function inflateRaw(u8) {
    if (typeof DecompressionStream === "undefined") return Promise.reject(new Error("Entpacken wird von diesem Browser nicht unterstützt"));
    var ds = new DecompressionStream("deflate-raw");
    var stream = new Blob([u8]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  function importiereDatei(datei) {
    return datei.arrayBuffer().then(function (buf) { return L.leseZip(buf, inflateRaw); }).then(function (dateien) {
      var p = L.deckAusZip(dateien);
      var fehler = L.pruefeDeck(p.deck);
      if (fehler.length) throw new Error("Deck ungültig: " + fehler.slice(0, 3).join("; "));
      var deck = L.normalisiereDeck(p.deck, datei.name);
      var bilder = {};
      Object.keys(p.bilder).forEach(function (k) { bilder[k] = new Blob([p.bilder[k]], { type: L.bildTyp(k) }); });
      var u = L.uebernehmeDeck(zustand.decks, deck);
      var weitere = u.geaendert.map(function (id) { return u.decks[id]; });
      return speichereImportDB(deck, bilder, weitere).then(function () {
        zustand.decks = u.decks;
        setzeBildUrls(deck.id, bilder);
        if (u.info.warNeu || zustand.einst.decks[deck.id] === undefined) zustand.einst.decks[deck.id] = deck.standard;
        if (!hatDecks(zustand.einst.bereich)) zustand.einst.bereich = deck.bereich;
        speichere(LS_E, zustand.einst);
        var i = u.info, t = "„" + deck.name + "“: " + i.gesamt + " Karten";
        t += i.warNeu ? " importiert" : " (" + i.ersetzt + " ersetzt, " + i.neu + " neu" + (i.entfallen ? ", " + i.entfallen + " entfallen" : "") + ")";
        return t + ".";
      });
    });
  }

  function importiere(dateien) {
    var liste = Array.prototype.slice.call(dateien), texte = [], fehler = [];
    meldung("Importiere " + (liste.length === 1 ? liste[0].name : liste.length + " Dateien") + " …");
    var kette = Promise.resolve();
    liste.forEach(function (d) {
      kette = kette.then(function () { return importiereDatei(d); })
        .then(function (t) { texte.push(t); })
        .catch(function (e) { fehler.push(d.name + ": " + e.message); });
    });
    return kette.then(function () {
      var t = "";
      if (texte.length) t = "Import: " + texte.join(" ") + " Der Fortschritt bleibt erhalten.";
      if (fehler.length) t += (t ? " " : "") + "Import fehlgeschlagen: " + fehler.join("; ");
      meldung(t);
      zeigeStart();
    });
  }

  /* ---------- Mitgelieferte Decks ---------- */
  /* Nach einer Änderung der Decks im Hintergrund nur die gerade sichtbare Ansicht auffrischen.
     Eine laufende Sitzung oder Vorschau bleibt offen (die Karten werden ohnehin über die ID nachgeschlagen). */
  function frischeAuf() {
    if (!$("start").hidden) zeigeStart();
    else if (!$("deckansicht").hidden) { deckSicht.scroll = window.scrollY; zeigeDeck(deckSicht.id, false); }
  }

  function ladeMitgelieferte() {
    zustand.laedt = true; frischeAuf();
    return fetch("decks/index.json", { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (idx) {
      var liste = (idx && idx.decks) || [], neu = 0, akt = 0;
      liste.forEach(function (e) { zustand.mitgeliefert[e.id] = true; });
      var kette = Promise.resolve();
      liste.forEach(function (e) {
        if (zustand.ausgeblendet[e.id]) return;
        var da = zustand.decks[e.id];
        if (da && da.erstellt === e.erstellt) return;
        kette = kette.then(function () {
          return fetch("decks/" + e.datei, { cache: "no-store" }).then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r.arrayBuffer();
          }).then(function (buf) {
            return importiereDatei({ name: e.datei, arrayBuffer: function () { return Promise.resolve(buf); } });
          }).then(function () { if (da) akt++; else neu++; })
            .catch(function (err) { meldung("Deck „" + e.datei + "“ konnte nicht geladen werden: " + err.message); });
        });
      });
      return kette.then(function () {
        if (neu && !akt) meldung(neu === 1 ? "1 Deck geladen." : neu + " Decks geladen.");
        else if (neu || akt) meldung("Karten aktualisiert (" + (neu + akt) + (neu + akt === 1 ? " Deck" : " Decks") + "). Der Fortschritt bleibt erhalten.");
      });
    }).catch(function () {
      if (!Object.keys(zustand.decks).length) meldung("Keine Karten geladen: Beim ersten Start braucht die App eine Internetverbindung.");
    }).then(function () { zustand.laedt = false; frischeAuf(); });
  }

  function stelleWiederHer() {
    zustand.ausgeblendet = {}; speichere(LS_A, {});
    return ladeMitgelieferte();
  }

  function entferne(id) {
    var d = zustand.decks[id];
    if (!d) return Promise.resolve();
    var mit = !!zustand.mitgeliefert[id];
    var frage = "Deck „" + d.name + "“ entfernen? Der Lernfortschritt bleibt gespeichert." +
      (mit ? " Unter „Decks verwalten“ kannst du es wiederherstellen." : "");
    if (!window.confirm(frage)) return Promise.resolve();
    if (mit) { zustand.ausgeblendet[id] = true; speichere(LS_A, zustand.ausgeblendet); }
    return loescheDeckDB(id).then(function () {
      zustand.decks = L.entferneDeck(zustand.decks, id);
      setzeBildUrls(id, {});
      delete zustand.einst.decks[id];
      speichere(LS_E, zustand.einst);
      meldung("Deck „" + d.name + "“ entfernt.");
      zeigeStart();
    }).catch(function (e) { meldung("Entfernen fehlgeschlagen: " + e.message); });
  }

  /* ---------- Startseite ---------- */
  function hatDecks(bereich) {
    return L.sortDecks(zustand.decks).some(function (d) { return d.bereich === bereich; });
  }

  function zeigeStart() {
    ["lernen", "deckansicht", "vorschau"].forEach(function (i) { $(i).hidden = true; }); $("start").hidden = false;
    var alle = L.sortDecks(zustand.decks);
    var leer = alle.length === 0;
    var zahl = alle.reduce(function (s, d) { return s + d.karten.length; }, 0);
    $("deckinfo").textContent = leer ? (zustand.laedt ? "Karten werden geladen …" : "Keine Karten vorhanden.") : alle.length + (alle.length === 1 ? " Deck · " : " Decks · ") + zahl + " Karten";
    $("leer").hidden = !leer || zustand.laedt;
    $("auswahl").hidden = leer;
    $("verwaltung").hidden = leer && !Object.keys(zustand.ausgeblendet).length;
    $("btn-wiederherstellen").hidden = !Object.keys(zustand.ausgeblendet).length;
    $("btn-reset").hidden = leer;
    if (!leer) {
      if (!hatDecks(zustand.einst.bereich)) {
        zustand.einst.bereich = alle[0].bereich; speichere(LS_E, zustand.einst);
      }
      // Bereichswahl nur zeigen, wenn es beide Bereiche gibt
      var beide = hatDecks("mechanismen") && hatDecks("grundlagen");
      $("bereich").hidden = !beide;
      Array.prototype.forEach.call(document.querySelectorAll(".seg-bereich"), function (b) {
        b.setAttribute("aria-checked", b.dataset.bereich === zustand.einst.bereich ? "true" : "false");
      });
      $("decks-titel").textContent = zustand.einst.bereich === "grundlagen" ? "Grundlagen" : "Mechanismen";
      var liste = $("deckliste"); liste.innerHTML = "";
      alle.forEach(function (d) {
        if (d.bereich !== zustand.einst.bereich) return;
        var aktiv = d.karten.filter(function (k) { return istAktiv(k.id); });
        var f = aktiv.filter(function (k) { return L.istFehler(zustand.fortschritt, k.id); }).length;
        var row = el("div", "stapel");
        var lab = el("label", "wahl");
        var cb = el("input"); cb.type = "checkbox"; cb.checked = !!zustand.einst.decks[d.id]; cb.dataset.deck = d.id;
        cb.setAttribute("aria-label", d.name + " abfragen");
        cb.addEventListener("change", function () { zustand.einst.decks[d.id] = cb.checked; speichere(LS_E, zustand.einst); zeigeStart(); });
        lab.appendChild(cb);
        var b = el("button", "deckoeffnen"); b.dataset.deck = d.id;
        b.appendChild(el("span", "", d.name));
        var zahl = (aktiv.length < d.karten.length ? aktiv.length + "/" : "") + d.karten.length;
        b.appendChild(el("span", "grau", zahl + (f ? " · " + f + " Fehler" : "") + " ›"));
        b.addEventListener("click", function () { zeigeDeck(d.id, true); });
        row.appendChild(lab); row.appendChild(b);
        liste.appendChild(row);
      });
      Array.prototype.forEach.call(document.querySelectorAll(".seg-modus"), function (b) {
        b.setAttribute("aria-checked", b.dataset.modus === zustand.einst.modus ? "true" : "false");
      });
      $("fehlerzahl").textContent = "(" + L.zaehleFehler(zustand.decks, zustand.fortschritt, zustand.einst) + ")";
      $("mischen").checked = !!zustand.einst.mischen;
      // Verwaltung
      var vl = $("verwaltungsliste"); vl.innerHTML = "";
      alle.forEach(function (d) {
        var row = el("div", "stapel");
        var info = el("div", "deckname");
        info.appendChild(el("span", "", d.name));
        info.appendChild(el("span", "grau klein", d.karten.length + " Karten" + (d.erstellt ? " · Stand " + String(d.erstellt).slice(0, 10) : "")));
        var b = el("button", "leise entfernen", "Entfernen"); b.dataset.deck = d.id;
        b.addEventListener("click", function () { entferne(d.id); });
        row.appendChild(info); row.appendChild(b); vl.appendChild(row);
      });
    }
    var s = zustand.sitzung;
    if (s && s.ids && s.pos < s.ids.length && s.ids.slice(s.pos).some(function (id) { return !!karteNachId(id) && istAktiv(id); })) {
      $("fortsetzen").hidden = false;
      $("btn-fortsetzen").textContent = "Fortsetzen (" + (s.pos + 1) + " / " + s.ids.length + ")";
    } else $("fortsetzen").hidden = true;
  }

  /* ---------- Lernen ---------- */
  function karteNachId(id) {
    var ids = Object.keys(zustand.decks);
    for (var i = 0; i < ids.length; i++) {
      var k = zustand.decks[ids[i]].karten;
      for (var j = 0; j < k.length; j++) if (k[j].id === id) return { karte: k[j], deck: ids[i] };
    }
    return null;
  }

  function starte() {
    zustand.sitzung = L.baueSitzung(zustand.decks, zustand.fortschritt, zustand.einst);
    speichere(LS_S, zustand.sitzung);
    if (!zustand.sitzung.ids.length) {
      meldung(zustand.einst.modus === "fehler" ? "Keine Fehler in den gewählten Decks." : "Kein Deck ausgewählt.");
      return;
    }
    meldung("");
    zeigeKarte();
  }

  function aktuelle() { return karteNachId(zustand.sitzung.ids[zustand.sitzung.pos]); }

  function zeigeKarte() {
    if ($("lernen").hidden) { try { history.pushState({ oc: "lernen" }, ""); } catch (e) {} }
    $("start").hidden = true; $("lernen").hidden = false; window.scrollTo(0, 0);
    var s = zustand.sitzung;
    if (!s.verlauf) s.verlauf = [];
    // Karten überspringen, die es nicht mehr gibt (Deck entfernt oder ersetzt) oder die inzwischen ausgeschaltet sind
    while (s.pos < s.ids.length && (!karteNachId(s.ids[s.pos]) || !istAktiv(s.ids[s.pos]))) s.pos++;
    if (s.pos >= s.ids.length) return zeigeEnde();
    var k = aktuelle().karte;
    $("karte").hidden = false; $("ende").hidden = true;
    $("zaehler").textContent = (s.pos + 1) + " / " + s.ids.length;
    $("k-frage").textContent = k.frage;
    $("k-unter").textContent = k.unterzeile || "";
    $("k-unter").hidden = !k.unterzeile;
    $("k-zeigen").textContent = k.direkt ? "Tippen für Mechanismus" : "Tippen für Antwort";
    $("k-zeigen").hidden = false;
    ["k-name", "k-mech-zeigen", "k-mech", "k-antwort", "k-extra", "b-mech", "b-konzept"].forEach(function (i) { $(i).hidden = true; });
    // Beschriftung des zweiten Schritts: „Mechanismus“ oder z. B. „Struktur“ (Feld bildname)
    var bl = k.bildname || "Mechanismus";
    $("k-mech-zeigen").textContent = bl;
    $("b-mech").querySelector(".falsch").textContent = bl + " falsch";
    $("b-mech").querySelector(".richtig").textContent = bl + " richtig";
    Array.prototype.forEach.call(document.querySelectorAll(".bew"), function (b) { b.classList.remove("gewaehlt", "abgeblendet"); });
    $("k-fuss").textContent = k.id;
    // Stand dieser Karte vor der Bewertung merken (für „Vorige“)
    s.aktuell = { id: k.id, vorher: zustand.fortschritt[k.id] ? Object.assign({}, zustand.fortschritt[k.id]) : null };
    $("btn-vorige").disabled = !s.verlauf.length;
    zustand.schritt = "frage";
  }

  function zeigeAntwort() {
    if (!aktuelle()) return zeigeKarte();
    var k = aktuelle().karte;
    $("k-zeigen").hidden = true;
    if (k.typ === "konzept") {
      var box = $("k-antwort-text"); box.innerHTML = "";
      String(k.antwort).split(/\n\n+/).forEach(function (abs) { box.appendChild(el("p", "", abs)); });
      $("k-antwort").hidden = false;
      baueExtras($("k-extra"), k, false);
      $("b-konzept").hidden = false;
      zustand.schritt = "antwort";
    } else if (k.direkt) {
      // Mechanismus-Karten: vorne steht schon der Name, also gleich den Mechanismus zeigen
      zeigeMechanismus();
    } else {
      $("k-name-text").textContent = k.name;
      $("k-name").hidden = false;
      zustand.schritt = "name";
    }
  }

  function zeigeMechanismus() {
    var a = aktuelle();
    if (!a) return zeigeKarte();
    var k = a.karte;
    $("k-mech-zeigen").hidden = true;
    var ul = $("k-bed"); ul.innerHTML = "";
    (k.bedingungen || []).forEach(function (b) { ul.appendChild(el("li", "", b)); });
    ul.hidden = !(k.bedingungen && k.bedingungen.length);
    fuelleBilder($("k-bilder"), a.deck, k);
    $("k-mech").hidden = false;
    baueExtras($("k-extra"), k, false);
    $("b-mech").hidden = false;
    zustand.schritt = "mech";
  }

  /* Mechanismus-Bilder einer Karte in einen Behälter setzen */
  function fuelleBilder(box, deckId, k) {
    box.innerHTML = "";
    // Hinweis, wenn die Zeichnung ein anderes Beispiel zeigt als die Frage
    if (k.bildhinweis) box.appendChild(el("p", "bildinfo", k.bildhinweis));
    // Mehrere Mechanismen auf einer Karte: je Gruppe eine Überschrift („Schritt 1: …“, „Alternative: …“)
    var gruppen = k.bildgruppen && k.bildgruppen.length ? k.bildgruppen : [{ titel: "", bilder: k.bilder || [] }];
    var mitTitel = gruppen.length > 1 || (k.bildgruppen && k.typ === "mechanismus" && !k.direkt);
    gruppen.forEach(function (g) {
      if (mitTitel && g.titel) box.appendChild(el("h4", "bildtitel", g.titel));
      (g.bilder || []).forEach(function (p) { bildRein(box, deckId, k, p); });
    });
    if (!box.querySelector("img")) box.appendChild(el("p", "grau", "Kein Bild vorhanden."));
    else box.appendChild(el("p", "bildhinweis", "Tippen für Vollbild"));
  }
  function bildRein(box, deckId, k, p) {
      var url = zustand.bildUrls[deckId + "|" + p];
      if (!url) return;
      var img = document.createElement("img");
      img.alt = k.name + " (" + p + ")";
      img.onload = function () {
        var w = img.naturalWidth || REF_PX;
        if (!/\.svg$/i.test(p)) w = w * 96 / 300;
        img.style.width = Math.round(w * BILD_SKALA) + "px"; // max-width: 100 % im CSS
      };
      img.src = url;
      box.appendChild(img);
  }

  /* „Label: Text“ -> Label fett */
  function absatz(text) {
    var p = el("p");
    var m = /^([^:\n]{2,60}):\s+([\s\S]+)$/.exec(text);
    if (m) { p.appendChild(el("strong", "", m[1] + ": ")); p.appendChild(document.createTextNode(m[2])); }
    else p.textContent = text;
    return p;
  }

  /* Varianten, erklärte Bedingungen und Nachfragen. offen: Antworten der Nachfragen gleich zeigen */
  function baueExtras(box, k, offen) {
    box.innerHTML = "";
    var teile = 0;
    function abschnitt(titel, eintraege, klasse) {
      if (!eintraege || !eintraege.length) return;
      var sec = el("section", "abschnitt " + klasse);
      sec.appendChild(el("h3", "", titel));
      eintraege.forEach(function (t) { sec.appendChild(absatz(t)); });
      box.appendChild(sec); teile++;
    }
    abschnitt("Varianten und Alternativen", k.varianten, "varianten");
    abschnitt("Bedingungen erklärt", k.warum, "warum");
    var n = k.nachfragen || [];
    if (n.length) {
      var sec = el("section", "abschnitt nachfragen");
      sec.appendChild(el("h3", "", "Nachfragen"));
      n.forEach(function (x) {
        var d = el("details", "nachfrage"); if (offen) d.open = true;
        d.appendChild(el("summary", "f", x.f));
        d.appendChild(el("p", "a", x.a));
        sec.appendChild(d);
      });
      box.appendChild(sec); teile++;
    }
    box.hidden = teile === 0;
  }

  /* ---------- Deck-Ansicht ---------- */
  function istAktiv(id) { return !zustand.einst.aus[id]; }
  function setzeAktiv(id, an) {
    if (an) delete zustand.einst.aus[id]; else zustand.einst.aus[id] = true;
    speichere(LS_E, zustand.einst);
  }
  function deckZahl() {
    var d = zustand.decks[deckSicht.id]; if (!d) return;
    var n = d.karten.filter(function (k) { return istAktiv(k.id); }).length;
    $("deck-zahl").textContent = n + " von " + d.karten.length + " aktiv";
  }
  function zeigeDeck(id, neu) {
    var d = zustand.decks[id];
    if (!d) return zeigeStart();
    deckSicht.id = id;
    if (neu) { deckSicht.scroll = 0; try { history.pushState({ oc: "deck" }, ""); } catch (e) {} }
    ["start", "lernen", "vorschau"].forEach(function (i) { $(i).hidden = true; });
    $("deckansicht").hidden = false;
    $("deck-titel").textContent = d.name;
    deckZahl();
    var liste = $("kartenliste"); liste.innerHTML = "";
    var letzte = null;
    d.karten.forEach(function (k, i) {
      if (k.gruppe && k.gruppe !== letzte) { liste.appendChild(el("h2", "gruppenkopf", k.gruppe)); letzte = k.gruppe; }
      var row = el("div", "kartenzeile");
      row.dataset.suche = [k.frage, k.unterzeile, k.name, k.id].join(" ").toLowerCase();
      row.classList.toggle("aus", !istAktiv(k.id));
      var lab = el("label", "wahl");
      var cb = el("input"); cb.type = "checkbox"; cb.checked = istAktiv(k.id); cb.dataset.karte = k.id;
      cb.setAttribute("aria-label", k.id + " abfragen");
      cb.addEventListener("change", function () { setzeAktiv(k.id, cb.checked); row.classList.toggle("aus", !cb.checked); deckZahl(); });
      lab.appendChild(cb);
      var b = el("button", "kartentext"); b.dataset.karte = k.id;
      b.appendChild(el("span", "kf", k.frage));
      if (k.unterzeile) b.appendChild(el("span", "ku", k.unterzeile));
      b.appendChild(el("span", "grau klein", k.id + (L.istFehler(zustand.fortschritt, k.id) ? " · Fehler" : "")));
      b.addEventListener("click", function () { zeigeVorschau(i, true); });
      row.appendChild(lab); row.appendChild(b); liste.appendChild(row);
    });
    if (neu) $("deck-suche").value = "";
    filtereDeck();
    window.scrollTo(0, neu ? 0 : deckSicht.scroll);
  }
  /* Suche in der Deck-Liste: Zeilen und leere Gruppenköpfe ausblenden */
  function filtereDeck() {
    var q = $("deck-suche").value.trim().toLowerCase();
    var kopf = null, kopfSichtbar = false, treffer = 0;
    Array.prototype.forEach.call($("kartenliste").children, function (n) {
      if (n.classList.contains("gruppenkopf")) {
        if (kopf) kopf.hidden = !kopfSichtbar;
        kopf = n; kopfSichtbar = false; return;
      }
      var an = !q || n.dataset.suche.indexOf(q) >= 0;
      n.hidden = !an; if (an) { kopfSichtbar = true; treffer++; }
    });
    if (kopf) kopf.hidden = !kopfSichtbar;
    $("deck-leer").hidden = treffer > 0;
  }
  function alleSetzen(an) {
    var d = zustand.decks[deckSicht.id]; if (!d) return;
    d.karten.forEach(function (k) { if (an) delete zustand.einst.aus[k.id]; else zustand.einst.aus[k.id] = true; });
    speichere(LS_E, zustand.einst);
    deckSicht.scroll = window.scrollY;
    zeigeDeck(deckSicht.id, false);
  }

  /* Eine Karte vollständig ansehen (Antwort, Bilder, Nachfragen), ohne Bewertung */
  function zeigeVorschau(i, neu) {
    var d = zustand.decks[deckSicht.id];
    if (!d) return zeigeStart();
    if (neu) { deckSicht.scroll = window.scrollY; try { history.pushState({ oc: "vorschau" }, ""); } catch (e) {} }
    i = Math.max(0, Math.min(d.karten.length - 1, i));
    deckSicht.pos = i;
    var k = d.karten[i];
    $("deckansicht").hidden = true; $("vorschau").hidden = false; window.scrollTo(0, 0);
    $("v-zaehler").textContent = (i + 1) + " / " + d.karten.length;
    $("btn-v-vor").disabled = i === 0; $("btn-v-nach").disabled = i === d.karten.length - 1;
    $("v-aktiv").checked = istAktiv(k.id);
    var box = $("v-inhalt"); box.innerHTML = "";
    box.appendChild(el("p", "frage", k.frage));
    if (k.unterzeile) box.appendChild(el("p", "unterzeile", k.unterzeile));
    if (k.typ === "konzept") {
      var t = el("div", "antworttext");
      String(k.antwort).split(/\n\n+/).forEach(function (abs) { t.appendChild(el("p", "", abs)); });
      box.appendChild(t);
    } else {
      if (!k.direkt) box.appendChild(el("p", "antwortname", k.name));
      var ul = el("ul", "bedingungen");
      (k.bedingungen || []).forEach(function (b) { ul.appendChild(el("li", "", b)); });
      if (ul.childNodes.length) box.appendChild(ul);
      var bb = el("div", "bilder"); bb.id = "v-bilder"; bb.title = "Tippen für Vollbild";
      fuelleBilder(bb, deckSicht.id, k);
      bb.addEventListener("click", function () { oeffneVollbild(bb); });
      box.appendChild(bb);
    }
    var ex = el("div", "extra"); baueExtras(ex, k, true); box.appendChild(ex);
    box.appendChild(el("p", "fuss grau", k.id));
  }
  function zurueckZumDeck() {
    if (history.state && history.state.oc === "vorschau") history.back(); // popstate zeigt das Deck
    else zeigeDeck(deckSicht.id, false);
  }

  function bewertung(feld, ok, knopf) {
    if (zustand.schritt === "weiter") return; // zweiter Tipp, während schon zur nächsten Karte gewechselt wird
    var s = zustand.sitzung;
    var id = s.ids[s.pos];
    zustand.fortschritt = L.bewerte(zustand.fortschritt, id, feld, ok);
    var ak = aktuelle();
    if (ak && ak.karte.direkt && zustand.fortschritt[id].name !== undefined) delete zustand.fortschritt[id].name; // früher noch mit Namensschritt
    speichere(LS_F, zustand.fortschritt);
    var gruppe = knopf.parentNode;
    Array.prototype.forEach.call(gruppe.querySelectorAll(".bew"), function (b) {
      b.classList.toggle("gewaehlt", b === knopf); b.classList.toggle("abgeblendet", b !== knopf);
    });
    if (feld === "name") {
      // Namensbewertung nachträglich geändert, während der Mechanismus schon offen ist: nichts weiter einblenden
      if ($("k-mech").hidden) { $("k-mech-zeigen").hidden = false; zustand.schritt = "name-bewertet"; }
    } else {
      // Mechanismus oder Konzept bewertet -> nächste Karte
      if (s.aktuell) { s.verlauf.push(s.aktuell); if (s.verlauf.length > VERLAUF_MAX) s.verlauf.shift(); }
      s.pos++; speichere(LS_S, s);
      zustand.schritt = "weiter";
      setTimeout(zeigeKarte, 180);
    }
  }

  /* Zur vorigen Karte: deren Bewertung (und die halbe der aktuellen) wird zurückgenommen */
  function vorige() {
    var s = zustand.sitzung;
    if (!s || !s.verlauf || !s.verlauf.length) return;
    var f = Object.assign({}, zustand.fortschritt);
    function zurueck(e) { if (!e) return; if (e.vorher) f[e.id] = e.vorher; else delete f[e.id]; }
    if (s.pos < s.ids.length) zurueck(s.aktuell);
    var e = s.verlauf.pop();
    zurueck(e);
    zustand.fortschritt = f; speichere(LS_F, f);
    var idx = s.ids.indexOf(e.id, 0);
    s.pos = idx >= 0 ? idx : Math.max(0, s.pos - 1);
    speichere(LS_S, s);
    zeigeKarte();
  }

  function zeigeEnde() {
    $("karte").hidden = true; $("ende").hidden = false;
    $("zaehler").textContent = zustand.sitzung.ids.length + " / " + zustand.sitzung.ids.length;
    $("btn-vorige").disabled = !(zustand.sitzung.verlauf && zustand.sitzung.verlauf.length);
    var f = zustand.sitzung.ids.filter(function (id) { return L.istFehler(zustand.fortschritt, id); }).length;
    $("ende-info").textContent = f ? f + " davon mit Fehlern – Modus „Nur Fehler“ wiederholt sie." : "Keine Fehler.";
  }

  /* ---------- Vollbild ---------- */
  var vbFaktor = 1; // Zoom relativ zur Startgröße
  function oeffneVollbild(behaelter) {
    var quelle = (behaelter || $("k-bilder")).querySelectorAll("img");
    if (!quelle.length) return;
    var inhalt = $("vb-inhalt"); inhalt.innerHTML = "";
    var verfuegbar = Math.max(200, window.innerWidth - 24);
    Array.prototype.forEach.call(quelle, function (q) {
      var img = document.createElement("img"); img.src = q.src; img.alt = q.alt;
      var w = q.naturalWidth || REF_PX;
      // Start: jede Zeile so groß wie möglich, aber ganz sichtbar (höchstens doppelte pt-Größe)
      img.dataset.w = Math.min(verfuegbar, w * BILD_SKALA * 1.5);
      inhalt.appendChild(img);
    });
    vbFaktor = 1;
    setzeVb();
    $("vollbild").hidden = false;
    try { history.pushState({ oc: "vollbild" }, ""); } catch (e) {}
  }
  function setzeVb() {
    Array.prototype.forEach.call($("vb-inhalt").querySelectorAll("img"), function (img) {
      img.style.width = Math.round(+img.dataset.w * vbFaktor) + "px";
    });
    $("vb-stufe").textContent = Math.round(vbFaktor * 100) + " %";
  }
  function schliesseVollbild() {
    if (history.state && history.state.oc === "vollbild") history.back(); // popstate schließt
    else $("vollbild").hidden = true;
  }
  function zurUebersicht() {
    if (history.state && history.state.oc === "lernen") history.back(); // popstate zeigt Startseite
    else zeigeStart();
  }

  /* ---------- Ereignisse ---------- */
  function verbinde() {
    $("btn-start").addEventListener("click", starte);
    $("btn-fortsetzen").addEventListener("click", zeigeKarte);
    $("btn-zurueck").addEventListener("click", zurUebersicht);
    $("btn-vorige").addEventListener("click", vorige);
    $("btn-ende").addEventListener("click", function () { zustand.sitzung = null; speichere(LS_S, null); zurUebersicht(); });
    // Android-Zurück: erst Vollbild schließen, dann Vorschau -> Deck -> Übersicht
    window.addEventListener("popstate", function () {
      if (!$("vollbild").hidden) { $("vollbild").hidden = true; return; }
      if (!$("vorschau").hidden) { zeigeDeck(deckSicht.id, false); return; }
      if (!$("deckansicht").hidden || !$("lernen").hidden) zeigeStart();
    });
    $("btn-deck-zurueck").addEventListener("click", function () {
      if (history.state && history.state.oc === "deck") history.back(); else zeigeStart();
    });
    $("btn-alle-an").addEventListener("click", function () { alleSetzen(true); });
    $("deck-suche").addEventListener("input", filtereDeck);
    $("btn-alle-aus").addEventListener("click", function () { alleSetzen(false); });
    $("btn-vorschau-zurueck").addEventListener("click", zurueckZumDeck);
    $("btn-v-vor").addEventListener("click", function () { zeigeVorschau(deckSicht.pos - 1, false); });
    $("btn-v-nach").addEventListener("click", function () { zeigeVorschau(deckSicht.pos + 1, false); });
    $("v-aktiv").addEventListener("change", function () {
      var d = zustand.decks[deckSicht.id]; if (!d) return;
      setzeAktiv(d.karten[deckSicht.pos].id, $("v-aktiv").checked);
    });
    $("k-zeigen").addEventListener("click", zeigeAntwort);
    $("k-mech-zeigen").addEventListener("click", zeigeMechanismus);
    Array.prototype.forEach.call(document.querySelectorAll(".bew"), function (b) {
      b.addEventListener("click", function () { bewertung(b.dataset.feld, b.dataset.ok === "1", b); });
    });
    Array.prototype.forEach.call(document.querySelectorAll(".seg-modus"), function (b) {
      b.addEventListener("click", function () { zustand.einst.modus = b.dataset.modus; speichere(LS_E, zustand.einst); zeigeStart(); });
    });
    Array.prototype.forEach.call(document.querySelectorAll(".seg-bereich"), function (b) {
      b.addEventListener("click", function () { zustand.einst.bereich = b.dataset.bereich; speichere(LS_E, zustand.einst); zeigeStart(); });
    });
    $("mischen").addEventListener("change", function () { zustand.einst.mischen = $("mischen").checked; speichere(LS_E, zustand.einst); });
    $("btn-wiederherstellen").addEventListener("click", stelleWiederHer);
    $("datei").addEventListener("change", function () { var f = $("datei").files; if (f && f.length) importiere(f); $("datei").value = ""; });
    $("btn-reset").addEventListener("click", function () {
      if (!window.confirm("Alle Bewertungen und die laufende Sitzung löschen? Die Decks bleiben.")) return;
      zustand.fortschritt = {}; zustand.sitzung = null;
      speichere(LS_F, {}); speichere(LS_S, null);
      meldung("Fortschritt zurückgesetzt."); zeigeStart();
    });
    $("k-bilder").addEventListener("click", function () { oeffneVollbild($("k-bilder")); });
    $("vb-zu").addEventListener("click", schliesseVollbild);
    $("vb-groesser").addEventListener("click", function () { vbFaktor = Math.min(3, vbFaktor * 1.25); setzeVb(); });
    $("vb-kleiner").addEventListener("click", function () { vbFaktor = Math.max(0.5, vbFaktor / 1.25); setzeVb(); });
  }

  function init() {
    verbinde();
    ladeAllesDB().then(function (r) {
      zustand.decks = r.decks;
      Object.keys(r.bilder).forEach(function (k) { zustand.bildUrls[k] = URL.createObjectURL(r.bilder[k]); });
      zeigeStart();
    }).catch(function (e) { meldung("Speicher nicht verfügbar: " + e.message); zeigeStart(); })
      .then(ladeMitgelieferte);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
  }

  window.OCApp = { zustand: zustand, importiere: importiere, entferne: entferne, ladeMitgelieferte: ladeMitgelieferte };
  init();
})();
