/**
 * 01-Modus: Stimme → Zahnauswahl / KZBV-Marks.
 * Pollt /treatment/heartbeat (gleiche Device-Creds wie iPad-App).
 */
(function () {
  "use strict";

  let known = new Set();
  let lastFdi = null;
  let timer = null;

  function creds() {
    try { return JSON.parse(localStorage.getItem("pickadoc.ipad.v1") || "null"); }
    catch (_) { return null; }
  }

  function treatmentCtx() {
    // iPad: gekoppelte Geraete-Creds. Desktop (Lena-Seite der Web-App bettet
    // die 01 per iframe ein): dort gibt es keine Creds, die clientId kommt als
    // ?c= (lena01Link.ts). Damit laeuft das 01-Diktat auch am Rechner.
    const q = new URLSearchParams(location.search);
    const c = creds() || {};
    const qc = String(q.get("c") || "").trim();
    if (!(c.clientId && c.deviceKey) && !qc) return null;
    if (!(c.clientId && c.deviceKey)) { c.clientId = qc; c.deviceId = ""; c.deviceKey = ""; }
    // URL ?appointmentId=&locationId= optional; sonst last from sessionStorage
    let locationId = q.get("locationId") || sessionStorage.getItem("lena01.locationId") || "";
    let appointmentId = q.get("appointmentId") || sessionStorage.getItem("lena01.appointmentId") || "";
    return {
      clientId: c.clientId,
      deviceId: c.deviceId || "",
      deviceKey: c.deviceKey,
      locationId,
      appointmentId,
    };
  }

  // 01-Diktat ueber das Sprachmodell (Michael 11.12.2026): jeder Satz geht an
  // /treatment/befund01-parse. Qwen ordnet jeden Befund dem richtigen Reiter zu.
  // Saetze laufen nacheinander (Reihenfolge = Diktat). Faellt der Dienst aus,
  // nimmt die Seite die alten festen Muster (LenaVoiceChart.parseUtterance).
  let queue = Promise.resolve();
  let booted = false;
  const onlyNew = new URLSearchParams(location.search).get("neu") === "1";
  const recent = [];

  function fallbackParse(text) {
    const events = window.LenaVoiceChart.parseUtterance(text);
    events.forEach((ev) => {
      if (ev.fdi) {
        lastFdi = ev.fdi;
        window.Lena01.selectTooth(ev.fdi);
      }
      const payload = { fdi: ev.fdi || lastFdi, codes: ev.codes || [], surfaces: ev.surfaces || [] };
      if (payload.fdi && (payload.codes.length || payload.surfaces.length)) {
        window.Lena01.applyVoiceEvent(payload);
      }
    });
  }

  function showRueckfrage(list) {
    const msg = (list || []).filter(Boolean).join(" ");
    if (!msg) return;
    let el = document.getElementById("l01Rueckfrage");
    if (!el) {
      el = document.createElement("div");
      el.id = "l01Rueckfrage";
      el.setAttribute("role", "status");
      el.style.cssText = "position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:60;" +
        "max-width:560px;padding:11px 16px;border-radius:12px;background:#fff8e1;border:1px solid #e6c35a;" +
        "color:#5a4300;font:600 14px/1.35 system-ui,sans-serif;box-shadow:0 10px 26px rgba(0,0,0,.14)";
      document.body.appendChild(el);
    }
    el.textContent = "Lena fragt: " + msg;
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, 9000);
    try {
      if (window.speechSynthesis) {
        const u = new SpeechSynthesisUtterance(msg);
        u.lang = "de-DE";
        window.speechSynthesis.speak(u);
      }
    } catch (_) {}
  }

  async function handleText(ctx, text) {
    const context = recent.slice(-4);
    recent.push(text);
    try {
      const resp = await fetch("/treatment/befund01-parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          clientId: ctx.clientId, locationId: ctx.locationId, appointmentId: ctx.appointmentId,
          deviceId: ctx.deviceId, deviceKey: ctx.deviceKey, text, context,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.ok) {
        const list = Array.isArray(data.befunde) ? data.befunde : [];
        const last = list.length ? list[list.length - 1] : null;
        if (last && last.zaehne && last.zaehne.length) {
          lastFdi = last.zaehne[last.zaehne.length - 1];
          window.Lena01.selectTooth(lastFdi);
        }
        if (list.length && window.Lena01.applyBefund01) window.Lena01.applyBefund01(list);
        if (Array.isArray(data.unklar) && data.unklar.length) showRueckfrage(data.unklar);
        return;
      }
    } catch (_) { /* Netz/Dienst weg -> Muster */ }
    fallbackParse(text);
  }

  async function pull() {
    if (!window.Lena01 || !window.LenaVoiceChart) return;
    const ctx = treatmentCtx();
    if (!ctx?.locationId || !ctx?.appointmentId) return;
    try {
      const resp = await fetch("/treatment/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          clientId: ctx.clientId,
          locationId: ctx.locationId,
          appointmentId: ctx.appointmentId,
          deviceLabel: "iPad-01",
          presence: false,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.ok || !Array.isArray(data.segments)) return;
      // ?neu=1 (01-Kachel im Doku-Schritt der Web-App): was vor dem Oeffnen
      // gesagt wurde, gehoert nicht in die 01. Nur neue Saetze auswerten.
      if (!booted) {
        booted = true;
        if (onlyNew) { data.segments.forEach((s) => { if (s && s.id) known.add(s.id); }); return; }
      }
      for (const s of data.segments) {
        if (!s || s.struck || !s.id) continue;
        // SOFORT reagieren wie bisher (Chef 24.07.: Speed). Die qwen-Korrektur
        // (textCorrected) wird OPPORTUNISTISCH genommen, wenn sie schon da ist —
        // aber NIE darauf gewartet. parseUtterance mappt gesprochene Zahlen
        // ohnehin ins FDI-Schema, also kostet Roh keine Genauigkeit.
        const corrected = typeof s.textCorrected === "string" ? s.textCorrected.trim() : "";
        const text = corrected || (typeof s.text === "string" ? s.text.trim() : "");
        if (!text) continue;
        if (known.has(s.id)) continue;
        known.add(s.id);
        if (window.Lena01Ask && Lena01Ask.isActive() && Lena01Ask.hear(text)) continue;
        queue = queue.then(() => handleText(ctx, text)).catch(() => {});
      }
    } catch (_) {}
  }

  function boot() {
    // Kontext von der iPad-App übernehmen, falls als Query gesetzt
    const q = new URLSearchParams(location.search);
    if (q.get("locationId")) sessionStorage.setItem("lena01.locationId", q.get("locationId"));
    if (q.get("appointmentId")) sessionStorage.setItem("lena01.appointmentId", q.get("appointmentId"));
    timer = setInterval(() => {
      if (document.hidden) return;
      pull();
    }, 1500);
    pull();
  }

  window.addEventListener("DOMContentLoaded", boot);
})();
