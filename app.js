/* OC-Karten – Oberfläche. Logik in logic.js (OCLogic). */
(function () {
  "use strict";
  var L = window.OCLogic;
  var LS_F = "oc.fortschritt", LS_E = "oc.einstellungen", LS_S = "oc.sitzung";
  var REF_PX = 340; // 12 cm Zeilenbreite = 340 pt (SVG-Maße sind pt, der Browser liest sie als px)
  var BILD_SKALA = 4 / 3; // pt -> CSS-px: 10-pt-Formelschrift ≈ 13 px; breite Zeilen werden per max-width auf Kartenbreite begrenzt
  var VERLAUF_MAX = 30;

  var zustand = {
    deck: { version: 1, karten: [] },
    bildUrls: {},
    fortschritt: lade(LS_F, {}),
    einst: lade(LS_E, null),
    sitzung: lade(LS_S, null),
    schritt: null
  };
  if (!zustand.einst) {
    var st = {};
    L.STAPEL.forEach(function (s) { st[s.id] = s.standard; });
    zustand.einst = { stapel: st, modus: "alle", mischen: true };
  }

  function $(id) { return document.getElementById(id); }
  function lade(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function speichere(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function meldung(t) { $("meldung").textContent = t || ""; }

  /* ---------- IndexedDB ---------- */
  var dbPromise = null;
  function db() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (res, rej) {
      var r = indexedDB.open("oc-karten", 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains("deck")) d.createObjectStore("deck");
        if (!d.objectStoreNames.contains("bilder")) d.createObjectStore("bilder");
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbPromise;
  }
  function idb(store, modus, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction(store, modus);
        var out = fn(tx.objectStore(store));
        tx.oncomplete = function () { res(out && out.result !== undefined ? out.result : out); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  function ladeDeckDB() { return idb("deck", "readonly", function (s) { return s.get("aktuell"); }); }
  function speichereDeckDB(deck) { return idb("deck", "readwrite", function (s) { s.put(deck, "aktuell"); }); }
  function speichereBilderDB(bilder) {
    return idb("bilder", "readwrite", function (s) {
      Object.keys(bilder).forEach(function (p) { s.put(bilder[p], p); });
    });
  }
  function ladeBilderDB() {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var out = {};
        var tx = d.transaction("bilder", "readonly");
        var req = tx.objectStore("bilder").openCursor();
        req.onsuccess = function () {
          var c = req.result;
          if (c) { out[c.key] = c.value; c.continue(); }
        };
        tx.oncomplete = function () { res(out); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  function raeumeBilderAuf(deck) { // Bilder löschen, die keine Karte mehr benutzt
    var benutzt = {};
    deck.karten.forEach(function (k) { (k.bilder || []).forEach(function (b) { benutzt[b] = 1; }); });
    return db().then(function (d) {
      return new Promise(function (res) {
        var tx = d.transaction("bilder", "readwrite");
        var req = tx.objectStore("bilder").openCursor();
        req.onsuccess = function () {
          var c = req.result;
          if (!c) return;
          if (!benutzt[c.key]) {
            if (zustand.bildUrls[c.key]) { URL.revokeObjectURL(zustand.bildUrls[c.key]); delete zustand.bildUrls[c.key]; }
            c.delete();
          }
          c.continue();
        };
        tx.oncomplete = function () { res(); };
        tx.onerror = function () { res(); };
      });
    });
  }
  function setzeBildUrls(bilder) {
    Object.keys(bilder).forEach(function (p) {
      if (zustand.bildUrls[p]) URL.revokeObjectURL(zustand.bildUrls[p]);
      zustand.bildUrls[p] = URL.createObjectURL(bilder[p]);
    });
  }

  /* ---------- Karten laden / aktualisieren / importieren ---------- */
  function holeMitWiederholung(url, versuche) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error(url.split("?")[0] + ": HTTP " + r.status);
      return r.blob();
    }).catch(function (e) {
      if (versuche > 1) return new Promise(function (res) { setTimeout(res, 600); }).then(function () { return holeMitWiederholung(url, versuche - 1); });
      throw e;
    });
  }

  /* Bevorzugt: eine Datei deck.zip (ein Download, robust im Mobilnetz). Rückfall: Einzeldateien. */
  function holeVomServer() {
    var t = Date.now();
    return holeMitWiederholung("deck.zip?t=" + t, 2)
      .then(function (blob) { return blob.arrayBuffer(); })
      .then(function (buf) { return paketAusZip(buf); })
      .catch(function () { return holeEinzeln(t); });
  }

  function paketAusZip(buf) {
    return L.leseZip(buf, inflateRaw).then(function (dateien) {
      var p = L.deckAusZip(dateien);
      var bilder = {};
      Object.keys(p.bilder).forEach(function (k) { bilder[k] = new Blob([p.bilder[k]], { type: L.bildTyp(k) }); });
      return { deck: p.deck, bilder: bilder };
    });
  }

  function holeEinzeln(t) {
    return fetch("deck/deck.json?t=" + t, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("deck.json: HTTP " + r.status);
      return r.json();
    }).then(function (neu) {
      var pfade = {};
      neu.karten.forEach(function (k) { (k.bilder || []).forEach(function (b) { pfade[b] = 1; }); });
      var bilder = {}, liste = Object.keys(pfade), i = 0;
      function gruppe() { // je 12 Bilder gleichzeitig, jedes mit bis zu 3 Versuchen
        if (i >= liste.length) return Promise.resolve();
        var teil = liste.slice(i, i + 12); i += 12;
        return Promise.all(teil.map(function (p) {
          return holeMitWiederholung("deck/" + p + "?t=" + t, 3).then(function (b) { bilder[p] = new Blob([b], { type: L.bildTyp(p) }); });
        })).then(gruppe);
      }
      return gruppe().then(function () { return { deck: neu, bilder: bilder }; });
    });
  }

  function uebernehme(paket) {
    var fehler = L.pruefeDeck(paket.deck);
    if (fehler.length) throw new Error("Deck ungültig: " + fehler.slice(0, 3).join("; "));
    var m = L.mergeDecks(zustand.deck, paket.deck);
    zustand.deck = m.deck;
    return speichereBilderDB(paket.bilder).then(function () {
      setzeBildUrls(paket.bilder);
      return speichereDeckDB(m.deck);
    }).then(function () { return raeumeBilderAuf(m.deck); }).then(function () { return m.info; });
  }

  function aktualisieren() {
    meldung("Lade Karten …");
    return holeVomServer().then(uebernehme).then(function (info) {
      meldung(info.gesamt + " Karten geladen (" + info.ersetzt + " ersetzt, " + info.neu + " neu). Fortschritt bleibt erhalten.");
      zeigeStart();
    }).catch(function (e) { meldung("Aktualisieren fehlgeschlagen: " + e.message); });
  }

  function inflateRaw(u8) {
    if (typeof DecompressionStream === "undefined") return Promise.reject(new Error("Entpacken nicht unterstützt"));
    var ds = new DecompressionStream("deflate-raw");
    var stream = new Blob([u8]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  function importiere(datei) {
    meldung("Importiere " + datei.name + " …");
    return datei.arrayBuffer().then(paketAusZip).then(uebernehme)
      .then(function (info) {
        meldung("Import: " + info.gesamt + " Karten (" + info.ersetzt + " ersetzt, " + info.neu + " neu). Fortschritt bleibt erhalten.");
        zeigeStart();
      })
      .catch(function (e) { meldung("Import fehlgeschlagen: " + e.message); });
  }

  /* ---------- Startseite ---------- */
  function zeigeStart() {
    $("lernen").hidden = true; $("start").hidden = false;
    var k = zustand.deck.karten;
    var d = zustand.deck.erstellt ? " · Stand " + String(zustand.deck.erstellt).slice(0, 10) : "";
    $("deckinfo").textContent = k.length ? k.length + " Karten" + d : "Keine Karten geladen – „Karten aktualisieren“ tippen.";
    var liste = $("stapelliste"); liste.innerHTML = "";
    L.STAPEL.forEach(function (s) {
      var n = k.filter(function (x) { return x.stapel === s.id; }).length;
      var f = k.filter(function (x) { return x.stapel === s.id && L.istFehler(zustand.fortschritt, x.id); }).length;
      var row = document.createElement("div"); row.className = "stapel";
      var lab = document.createElement("label");
      var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = !!zustand.einst.stapel[s.id];
      cb.addEventListener("change", function () { zustand.einst.stapel[s.id] = cb.checked; speichere(LS_E, zustand.einst); zeigeStart(); });
      var sp = document.createElement("span"); sp.textContent = s.label;
      lab.appendChild(cb); lab.appendChild(sp);
      var z = document.createElement("span"); z.className = "grau";
      z.textContent = n + (f ? " · " + f + " Fehler" : "");
      row.appendChild(lab); row.appendChild(z); liste.appendChild(row);
    });
    Array.prototype.forEach.call(document.querySelectorAll(".seg"), function (b) {
      b.setAttribute("aria-checked", b.dataset.modus === zustand.einst.modus ? "true" : "false");
    });
    var fz = L.zaehleFehler(zustand.deck, zustand.fortschritt, zustand.einst);
    $("fehlerzahl").textContent = "(" + fz + ")";
    $("mischen").checked = !!zustand.einst.mischen;
    var s = zustand.sitzung;
    if (s && s.ids && s.pos < s.ids.length) {
      $("fortsetzen").hidden = false;
      $("btn-fortsetzen").textContent = "Fortsetzen (" + (s.pos + 1) + " / " + s.ids.length + ")";
    } else $("fortsetzen").hidden = true;
  }

  /* ---------- Lernen ---------- */
  function karteNachId(id) {
    for (var i = 0; i < zustand.deck.karten.length; i++) if (zustand.deck.karten[i].id === id) return zustand.deck.karten[i];
    return null;
  }

  function starte() {
    zustand.sitzung = L.baueSitzung(zustand.deck, zustand.fortschritt, zustand.einst);
    speichere(LS_S, zustand.sitzung);
    if (!zustand.sitzung.ids.length) {
      meldung(zustand.einst.modus === "fehler" ? "Keine Fehler in den gewählten Stapeln." : "Keine Karten in den gewählten Stapeln.");
      return;
    }
    zeigeKarte();
  }

  function zeigeKarte() {
    if ($("lernen").hidden) { try { history.pushState({ oc: "lernen" }, ""); } catch (e) {} }
    $("start").hidden = true; $("lernen").hidden = false; window.scrollTo(0, 0);
    var s = zustand.sitzung;
    if (!s.verlauf) s.verlauf = [];
    // Karten überspringen, die es nicht mehr gibt
    while (s.pos < s.ids.length && !karteNachId(s.ids[s.pos])) s.pos++;
    if (s.pos >= s.ids.length) return zeigeEnde();
    var k = karteNachId(s.ids[s.pos]);
    $("karte").hidden = false; $("ende").hidden = true;
    $("zaehler").textContent = (s.pos + 1) + " / " + s.ids.length;
    $("k-frage").textContent = k.frage;
    $("k-zeigen").hidden = false;
    ["k-name", "k-mech-zeigen", "k-mech", "k-antwort", "k-nachfragen"].forEach(function (i) { $(i).hidden = true; });
    $("k-nachfragen").open = false;
    Array.prototype.forEach.call(document.querySelectorAll(".bew"), function (b) { b.classList.remove("gewaehlt", "abgeblendet"); });
    var fuss = [k.id]; if (k.quelle) fuss.push(k.quelle);
    $("k-fuss").textContent = fuss.join(" · ");
    // Stand dieser Karte vor der Bewertung merken (für „Vorige“)
    s.aktuell = { id: k.id, vorher: zustand.fortschritt[k.id] ? Object.assign({}, zustand.fortschritt[k.id]) : null };
    $("btn-vorige").disabled = !s.verlauf.length;
    zustand.schritt = "frage";
  }

  function zeigeAntwort() {
    var k = karteNachId(zustand.sitzung.ids[zustand.sitzung.pos]);
    $("k-zeigen").hidden = true;
    if (k.typ === "konzept") {
      var box = $("k-antwort-text"); box.innerHTML = "";
      String(k.antwort).split(/\n\n+/).forEach(function (abs) { var p = document.createElement("p"); p.textContent = abs; box.appendChild(p); });
      $("k-antwort").hidden = false;
      zeigeNachfragen(k);
      zustand.schritt = "antwort";
    } else {
      $("k-name-text").textContent = k.name;
      $("k-name").hidden = false;
      zustand.schritt = "name";
    }
  }

  function zeigeMechanismus() {
    var k = karteNachId(zustand.sitzung.ids[zustand.sitzung.pos]);
    $("k-mech-zeigen").hidden = true;
    var ul = $("k-bed"); ul.innerHTML = "";
    (k.bedingungen || []).forEach(function (b) { var li = document.createElement("li"); li.textContent = b; ul.appendChild(li); });
    ul.hidden = !(k.bedingungen && k.bedingungen.length);
    var box = $("k-bilder"); box.innerHTML = "";
    (k.bilder || []).forEach(function (p) {
      var img = document.createElement("img");
      img.alt = k.name + " (" + p + ")";
      img.onload = function () {
        var w = img.naturalWidth || REF_PX;
        if (!/\.svg$/i.test(p)) w = w * 96 / 300;
        img.style.width = Math.round(w * BILD_SKALA) + "px"; // max-width: 100 % im CSS
      };
      img.src = zustand.bildUrls[p] || ("deck/" + p);
      box.appendChild(img);
    });
    if (!(k.bilder || []).length) { var x = document.createElement("p"); x.className = "grau"; x.textContent = "Kein Bild vorhanden."; box.appendChild(x); }
    else { var h = document.createElement("p"); h.className = "bildhinweis"; h.textContent = "Tippen für Vollbild"; box.appendChild(h); }
    $("k-mech").hidden = false;
    zeigeNachfragen(k);
    zustand.schritt = "mech";
  }

  function zeigeNachfragen(k) {
    var n = k.nachfragen || [];
    var liste = $("k-nachfragen-liste"); liste.innerHTML = "";
    n.forEach(function (x) {
      var d = document.createElement("div"); d.className = "nachfrage";
      var f = document.createElement("p"); f.className = "f"; f.textContent = x.f;
      var a = document.createElement("p"); a.className = "a"; a.textContent = x.a;
      d.appendChild(f); d.appendChild(a); liste.appendChild(d);
    });
    $("k-nachfragen").hidden = n.length === 0;
  }

  function bewertung(feld, ok, knopf) {
    var s = zustand.sitzung;
    var id = s.ids[s.pos];
    zustand.fortschritt = L.bewerte(zustand.fortschritt, id, feld, ok);
    speichere(LS_F, zustand.fortschritt);
    var gruppe = knopf.parentNode;
    Array.prototype.forEach.call(gruppe.querySelectorAll(".bew"), function (b) {
      b.classList.toggle("gewaehlt", b === knopf); b.classList.toggle("abgeblendet", b !== knopf);
    });
    if (feld === "name") {
      $("k-mech-zeigen").hidden = false;
      zustand.schritt = "name-bewertet";
    } else {
      // Mechanismus oder Konzept bewertet -> nächste Karte
      if (s.aktuell) { s.verlauf.push(s.aktuell); if (s.verlauf.length > VERLAUF_MAX) s.verlauf.shift(); }
      s.pos++; speichere(LS_S, s);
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
  var vbFaktor = 1;
  function oeffneVollbild() {
    var quelle = $("k-bilder").querySelectorAll("img");
    if (!quelle.length) return;
    var inhalt = $("vb-inhalt"); inhalt.innerHTML = "";
    var maxW = 0;
    Array.prototype.forEach.call(quelle, function (q) {
      var img = document.createElement("img"); img.src = q.src; img.alt = q.alt;
      img.dataset.w = q.naturalWidth || REF_PX; maxW = Math.max(maxW, +img.dataset.w);
      inhalt.appendChild(img);
    });
    var verfuegbar = Math.max(200, window.innerWidth - 24);
    // mindestens pt-genau (4/3), sonst auf Bildschirmbreite; ±-Knöpfe und Pinch-Zoom für mehr
    vbFaktor = Math.max(BILD_SKALA * 1.1, Math.min(3, verfuegbar / maxW));
    setzeVb();
    $("vollbild").hidden = false;
    try { history.pushState({ oc: "vollbild" }, ""); } catch (e) {}
  }
  function schliesseVollbild() {
    if (history.state && history.state.oc === "vollbild") history.back(); // popstate schließt
    else $("vollbild").hidden = true;
  }
  function zurUebersicht() {
    if (history.state && history.state.oc === "lernen") history.back(); // popstate zeigt Startseite
    else zeigeStart();
  }
  function setzeVb() {
    Array.prototype.forEach.call($("vb-inhalt").querySelectorAll("img"), function (img) {
      img.style.width = Math.round(+img.dataset.w * vbFaktor) + "px";
    });
    $("vb-stufe").textContent = Math.round(vbFaktor * 100) + " %";
  }

  /* ---------- Ereignisse ---------- */
  function verbinde() {
    $("btn-start").addEventListener("click", starte);
    $("btn-fortsetzen").addEventListener("click", zeigeKarte);
    $("btn-zurueck").addEventListener("click", zurUebersicht);
    $("btn-vorige").addEventListener("click", vorige);
    $("btn-ende").addEventListener("click", function () { zustand.sitzung = null; speichere(LS_S, null); zurUebersicht(); });
    // Android-Zurück: erst Vollbild schließen, dann zur Übersicht
    window.addEventListener("popstate", function () {
      if (!$("vollbild").hidden) { $("vollbild").hidden = true; return; }
      if (!$("lernen").hidden) zeigeStart();
    });
    $("k-zeigen").addEventListener("click", zeigeAntwort);
    $("k-mech-zeigen").addEventListener("click", zeigeMechanismus);
    Array.prototype.forEach.call(document.querySelectorAll(".bew"), function (b) {
      b.addEventListener("click", function () { bewertung(b.dataset.feld, b.dataset.ok === "1", b); });
    });
    Array.prototype.forEach.call(document.querySelectorAll(".seg"), function (b) {
      b.addEventListener("click", function () { zustand.einst.modus = b.dataset.modus; speichere(LS_E, zustand.einst); zeigeStart(); });
    });
    $("mischen").addEventListener("change", function () { zustand.einst.mischen = $("mischen").checked; speichere(LS_E, zustand.einst); });
    $("btn-aktualisieren").addEventListener("click", aktualisieren);
    $("datei").addEventListener("change", function () { var f = $("datei").files[0]; if (f) importiere(f); $("datei").value = ""; });
    $("btn-reset").addEventListener("click", function () {
      if (!window.confirm("Alle Bewertungen und die laufende Sitzung löschen? Die Karten bleiben.")) return;
      zustand.fortschritt = {}; zustand.sitzung = null;
      speichere(LS_F, {}); speichere(LS_S, null);
      meldung("Fortschritt zurückgesetzt."); zeigeStart();
    });
    $("k-bilder").addEventListener("click", oeffneVollbild);
    $("vb-zu").addEventListener("click", schliesseVollbild);
    $("vb-groesser").addEventListener("click", function () { vbFaktor = Math.min(4, vbFaktor * 1.25); setzeVb(); });
    $("vb-kleiner").addEventListener("click", function () { vbFaktor = Math.max(0.4, vbFaktor / 1.25); setzeVb(); });
  }

  function init() {
    verbinde();
    Promise.all([ladeDeckDB(), ladeBilderDB()]).then(function (r) {
      if (r[0] && r[0].karten && r[0].karten.length) {
        zustand.deck = r[0]; setzeBildUrls(r[1]); zeigeStart();
      } else {
        zeigeStart();
        return aktualisieren();
      }
    }).catch(function (e) { meldung("Speicher nicht verfügbar: " + e.message); zeigeStart(); });
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
  }

  window.OCApp = { zustand: zustand, importiere: importiere, aktualisieren: aktualisieren };
  init();
})();
