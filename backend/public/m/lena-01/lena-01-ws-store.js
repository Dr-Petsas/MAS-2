/**
 * Lena 01 · Zugang und Speicher (Michael 11.12.2026).
 *
 * Lena01Zugang.kopf()  Kopfzeilen fuer MAS. Am iPad reicht die Geraetekennung
 *   im Koerper. In der Web-App laeuft die 01 im iframe ohne Anmeldung; die
 *   Web-App gibt ihr Anmelde-Token auf Nachfrage per postMessage herein.
 * Lena01Speicher       Worksheet am Patienten laden/speichern. Ist der Server
 *   nicht da, wird das ehrlich angezeigt, nie still verworfen.
 */
(function (g) {
  "use strict";
  var qs = new URLSearchParams(location.search);
  var eingebettet = g.parent && g.parent !== g;

  function geraet() {
    try { return JSON.parse(localStorage.getItem("pickadoc.ipad.v1") || "null") || {}; } catch (_) { return {}; }
  }
  function ids() {
    var c = geraet();
    return {
      clientId: String((c.deviceKey && c.clientId) || qs.get("c") || "").trim(),
      locationId: String(qs.get("locationId") || "").trim(),
      appointmentId: String(qs.get("appointmentId") || "").trim(),
      deviceId: c.deviceKey ? String(c.deviceId || "") : "",
      deviceKey: String(c.deviceKey || ""),
    };
  }

  // ── Anmelde-Token aus der Web-App ───────────────────────────────────────
  var token = "", tokenZeit = 0, warten = [], eltern = "";
  g.addEventListener("message", function (e) {
    if (e.source !== g.parent || !e.data || e.data.type !== "lena-token") return;
    token = String(e.data.token || "");
    eltern = e.origin;
    tokenZeit = Date.now();
    warten.splice(0).forEach(function (f) { f(); });
  });
  function tokenHolen() {
    if (!eingebettet || geraet().deviceKey) return Promise.resolve("");
    // Firebase-Token gelten eine Stunde; alle 5 Minuten frisch holen.
    if (token && Date.now() - tokenZeit < 300000) return Promise.resolve(token);
    return new Promise(function (ok) {
      var t = setTimeout(function () { ok(token); }, 4000);
      warten.push(function () { clearTimeout(t); ok(token); });
      g.parent.postMessage({ type: "lena-token-bitte" }, "*");
    });
  }
  function kopf() {
    return tokenHolen().then(function (t) {
      var h = { "Content-Type": "application/json" };
      if (t) h.Authorization = "Bearer " + t;
      return h;
    });
  }
  // eltern() = Adresse der Web-App, sobald sie geantwortet hat.
  g.Lena01Zugang = { kopf: kopf, ids: ids, eltern: function () { return eltern; } };

  // ── Worksheet ───────────────────────────────────────────────────────────
  var rev = 0, geladen = false, laeuft = false, nochmal = null, timer = 0;
  var demo = qs.get("demo") === "1";
  function ruf(was, mehr) {
    return kopf().then(function (h) {
      return fetch("/treatment/lena-worksheet/" + was, {
        method: "POST", headers: h, cache: "no-store",
        body: JSON.stringify(Object.assign(ids(), mehr || {})),
      });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j.status = r.status; return j; });
    });
  }
  var S = g.Lena01Speicher = {
    demo: demo,
    ruf: ruf,
    melden: function () {},
    laden: function () {
      var k = ids();
      if (demo) { S.melden("demo"); return Promise.resolve(null); }
      if (!k.clientId || !k.locationId || !k.appointmentId) { S.melden("ohne"); return Promise.resolve(null); }
      return ruf("laden").then(function (j) {
        if (!j.ok) throw new Error(j.error || j.status);
        rev = j.rev || 0; geladen = true;
        S.melden(rev ? "gespeichert" : "bereit", j.updatedAt);
        return j.stand;
      }).catch(function () { S.melden("ladefehler"); return null; });
    },
    // stand = Funktion, damit immer der neueste Stand geschrieben wird.
    speichern: function (stand) {
      if (demo || !geladen) return;
      nochmal = stand;
      clearTimeout(timer);
      timer = setTimeout(schreiben, 900);
    },
    veraltet: function () {},
  };
  function schreiben() {
    if (laeuft || !nochmal) return;
    var stand = nochmal; nochmal = null; laeuft = true;
    S.melden("speichert");
    ruf("speichern", { rev: rev, stand: stand() }).then(function (j) {
      laeuft = false;
      if (j.ok) {
        rev = j.rev; S.melden("gespeichert", j.updatedAt);
      } else if (j.status === 409) {
        // Anderes Fenster war schneller: dessen Stand gilt, nichts ueberschreiben.
        nochmal = null; rev = j.rev || 0;
        S.veraltet(j.stand);
        S.melden("veraltet");
      } else {
        throw new Error(j.error || j.status);
      }
      if (nochmal) schreiben();
    }).catch(function () {
      laeuft = false;
      if (!nochmal) nochmal = stand;
      S.melden("fehler");
      clearTimeout(timer);
      timer = setTimeout(schreiben, 15000);
    });
  }
})(window);
