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
  // wird der Satz NICHT geraten (keine festen Textmuster, Michael 10.12.):
  // er bleibt als Freitext im Transkript und Lena sagt Bescheid.
  let queue = Promise.resolve();
  let booted = false;
  const onlyNew = new URLSearchParams(location.search).get("neu") === "1";
  const recent = [];

  function showRueckfrage(list, prefix, ok, sprich) {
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
    el.textContent = (prefix || "Lena fragt: ") + msg;
    el.style.background = ok ? "#e8f6ee" : "#fff8e1";
    el.style.borderColor = ok ? "#7cc49a" : "#e6c35a";
    el.style.color = ok ? "#1f5a37" : "#5a4300";
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, 9000);
    // Laut nur am iPad (Headset). Am Rechner hört das Raummikro mit, dort nur
    // die Anzeige, sonst landet Lenas Stimme im Transkript.
    const amIpad = !!(creds() || {}).deviceKey;
    try {
      if (amIpad && window.speechSynthesis) {
        const u = new SpeechSynthesisUtterance(sprich || msg);
        u.lang = "de-DE";
        window.speechSynthesis.speak(u);
      }
    } catch (_) {}
  }

  // Vorlesen (Michael 11.12.2026): jeder erkannte Befund wird kurz bestätigt,
  // damit ein falscher Zahn sofort auffällt. Zahnnummern Ziffer für Ziffer
  // („drei sechs“), wie Zahnärzte sie sagen.
  const FL_KURZ = { okklusal: "okklusal", mesial: "mesial", distal: "distal", vestibulaer: "vestibulär", lingual_palatinal: "lingual" };
  function befundLabel(id) {
    const L = window.PerioLegend && PerioLegend.LEGENDS;
    if (L) for (const tab of Object.keys(L)) for (const it of L[tab]) if (it.id === id) return it.label;
    return id;
  }
  function vorlesen(list) {
    const anzeige = [];
    const sprache = [];
    list.forEach((b) => {
      const lab = befundLabel(b.befund);
      const fl = (b.flaechen || []).map((f) => FL_KURZ[f] || f).join(" ");
      const zs = (b.zaehne || []);
      anzeige.push((zs.length ? zs.join(", ") + " " : "") + lab + (fl ? " " + fl : ""));
      sprache.push((zs.length ? zs.map((z) => String(z).split("").join(" ")).join(", ") + ": " : "") + lab + (fl ? " " + fl : ""));
    });
    if (!anzeige.length) return;
    showRueckfrage([anzeige.join(" · ")], "Eingetragen: ", true, sprache.join(". ") + ".");
  }

  async function handleText(ctx, text) {
    const context = recent.slice(-4);
    recent.push(text);
    try {
      const resp = await fetch("/treatment/befund01-parse", {
        method: "POST",
        headers: window.Lena01Zugang ? await Lena01Zugang.kopf() : { "Content-Type": "application/json" },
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
        else if (list.length) vorlesen(list);
        // Abfrage-Modus: „keine / weiter“ versteht das Sprachmodell, nicht ein Muster.
        if (data.steuer === "weiter" && !list.length && window.Lena01Ask && Lena01Ask.isActive()) Lena01Ask.next();
        return;
      }
    } catch (_) { /* Netz/Dienst weg */ }
    showRueckfrage(["„" + text + "“ steht als Freitext im Transkript, bitte von Hand eintragen."],
      "Lena konnte den Satz gerade nicht auswerten: ");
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
        // Die qwen-Korrektur (textCorrected) wird genommen, wenn sie schon da ist.
        const corrected = typeof s.textCorrected === "string" ? s.textCorrected.trim() : "";
        const text = corrected || (typeof s.text === "string" ? s.text.trim() : "");
        if (!text) continue;
        if (known.has(s.id)) continue;
        known.add(s.id);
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
