/**
 * Lena 01 · Worksheet, Info-Videos aus ClonR (Michael 12.12.2026).
 *
 * Jeder Termin im Worksheet hat einen Besuchsgrund der Praxis; gezeigt wird das
 * Video, das in ClonR an diesem Besuchsgrund haengt. Abgespielt wird am Stuhl,
 * verschickt wird nichts. ?demo=1: ein Video laeuft, sobald es als
 * video/<Nummer des Besuchsgrunds>.mp4 neben dieser Datei liegt.
 */
(function (g) {
  "use strict";
  if (!g.Lena01Speicher || !g.Lena01Kalender) return;
  var demo = Lena01Speicher.demo, da = {}, laeuft = {}, dlg = null;
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }
  var V = g.Lena01Videos = {
    /** Laedt, was noch fehlt. Ein Ausfall wird beim naechsten Mal neu versucht. */
    hole: function (motive) {
      var neu = motive.filter(function (id, i) { return id && motive.indexOf(id) === i && !(id in da) && !laeuft[id]; }).slice(0, 30);
      if (!neu.length) return Promise.resolve();
      if (demo) {
        return Promise.all(neu.map(function (id) {
          var url = "/m/lena-01/video/" + id + ".mp4";
          return fetch(url, { method: "HEAD" }).then(function (r) { return r.ok && /^video\//.test(r.headers.get("content-type") || ""); }).catch(function () { return false; })
            .then(function (ok) { da[id] = ok ? [{ kalenderId: "", fassungen: [{ sprache: "de", url: url, bild: "" }] }] : []; });
        }));
      }
      neu.forEach(function (id) { laeuft[id] = true; });
      return Lena01Speicher.ruf("videos", { motive: neu }).then(function (j) { if (j.ok) Object.assign(da, j.videos); })
        .catch(function () {}).then(function () { setTimeout(function () { neu.forEach(function (id) { delete laeuft[id]; }); }, 30000); });
    },
    /** null = noch nicht geladen, {fassungen:[]} = keines. kalender: Behandler in der Reihenfolge ihres Vorrangs. */
    finde: function (motivId, kalender) {
      var l = da[motivId];
      if (!l) return null;
      for (var i = 0; i < kalender.length; i++) {
        var x = l.filter(function (v) { return v.kalenderId === kalender[i]; })[0];
        if (kalender[i] && x) return x;
      }
      return l[0] || { kalenderId: "", fassungen: [] };
    },
    zeigen: zeigen,
  };

  function sprache(k) { try { return new Intl.DisplayNames(["de"], { type: "language" }).of(k); } catch (_) { return k.toUpperCase(); } }
  function zeigen(titel, video) {
    var i = 0;
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "wsVideo";
      dlg.setAttribute("aria-labelledby", "wsVideoTitel");
      document.body.appendChild(dlg);
      // Beim Schliessen muss der Ton aus sein.
      dlg.addEventListener("close", function () { dlg.innerHTML = ""; });
    }
    function malen() {
      var f = video.fassungen[i];
      dlg.innerHTML = '<header><h2 id="wsVideoTitel">' + esc(titel) + '</h2><button type="button" class="ws-btn ghost" data-k="zu">Schließen</button></header>' +
        '<video controls autoplay playsinline src="' + esc(f.url) + '"' + (f.bild ? ' poster="' + esc(f.bild) + '"' : "") + "></video>" +
        '<p class="fehler" role="alert" hidden>Das Video lässt sich hier nicht abspielen. <a target="_blank" rel="noopener" href="' + esc(f.url) + '">In neuem Fenster öffnen</a></p>' +
        (video.fassungen.length > 1 ? '<div class="spr" role="group" aria-label="Sprache">' + video.fassungen.map(function (x, n) {
          return '<button type="button" data-k="' + n + '" aria-pressed="' + (n === i) + '">' + esc(sprache(x.sprache)) + "</button>";
        }).join("") + "</div>" : "");
      var v = dlg.querySelector("video");
      if (v) v.addEventListener("error", function () { v.hidden = true; dlg.querySelector(".fehler").hidden = false; });
    }
    dlg.onclick = function (e) {
      var b = e.target.closest("button[data-k]"), k = b && b.getAttribute("data-k");
      if (!b) return;
      if (k === "zu") return dlg.close();
      i = Number(k); malen();
      dlg.querySelector('[data-k="' + k + '"]').focus();
    };
    malen();
    if (!dlg.open) dlg.showModal();
  }
})(window);
