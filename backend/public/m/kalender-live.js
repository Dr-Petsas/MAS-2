/**
 * Kalender fuellen ueber Lisa, live auf dem Flipscreen (Michael 07.12.2026: "Auf der Flipscreen. Sollte die
 * Telefonliste in real-time laufen wie beim FillR" und "auflegen und neustarten sollten die Daten sich auch
 * aktualisieren und zeigen, weil das ja ein laufender Prozess ist").
 *
 * Die Anzeige haengt NICHT am Gespraech mit Clara: die Seite fragt selbst bei MAS nach
 * (POST /clara/devices/kalender-live). Laeuft ein Zeitraum, erscheint die Liste, auch nach Auflegen und Neustart.
 * Waehrenddessen redet man mit Clara normal weiter; die Liste steht oben auf der Kartenseite.
 */

const LANGSAM_MS = 15000; // ohne sichtbare Liste: nur schauen, ob ein Lauf begonnen hat
const SCHNELL_MS = 4000; // Liste sichtbar: wie die FillR-Maske

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function injectCss() {
  if (document.getElementById("kalender-live-css")) return;
  const st = document.createElement("style");
  st.id = "kalender-live-css";
  st.textContent = `
    .kal-live { display:none; flex-direction:column; gap:8px; padding:10px 12px 12px; margin:0 0 10px;
      border-radius:16px; background:rgba(46,230,200,.06); border:1px solid rgba(46,230,200,.25);
      max-height:62vh; min-height:0; }
    .kal-live.is-on { display:flex; }
    .kal-live .kl-top { display:flex; align-items:center; justify-content:space-between; gap:10px; }
    .kal-live .kl-tag { font-size:11px; font-weight:800; letter-spacing:.08em; text-transform:uppercase; color:#2ee6c8; }
    .kal-live .kl-tag i { display:inline-block; width:8px; height:8px; border-radius:50%; background:#2ee6c8;
      margin-right:6px; animation:klPuls 1.4s ease-in-out infinite; vertical-align:1px; }
    .kal-live.is-fertig .kl-tag i { animation:none; background:#8fa3bd; }
    @keyframes klPuls { 50% { opacity:.25; } }
    .kal-live .kl-close { border:0; background:transparent; color:#8fa3bd; font:inherit; font-size:13px;
      font-weight:700; cursor:pointer; padding:4px; }
    .kal-live .kl-titel { font-size:18px; font-weight:800; letter-spacing:-.02em; }
    .kal-live .kl-zahl { font-size:13px; color:#8fa3bd; }
    .kal-live .kl-zahl b { color:#34d399; }
    .kal-live .kl-probe { font-size:12px; font-weight:800; color:#ffb347; }
    .kal-live .kl-scroll { overflow:auto; min-height:0; display:flex; flex-direction:column; gap:10px;
      -webkit-overflow-scrolling:touch; }
    .kal-live .kl-h { font-size:11px; font-weight:800; letter-spacing:.06em; text-transform:uppercase; color:#8fa3bd; margin-top:2px; }
    .kal-live .kl-zeile { display:flex; justify-content:space-between; gap:10px; align-items:baseline;
      padding:7px 10px; border-radius:10px; background:rgba(255,255,255,.04); font-size:14px; line-height:1.35; }
    .kal-live .kl-zeile .n { font-weight:700; }
    .kal-live .kl-zeile .g { display:block; font-size:12px; color:#8fa3bd; font-weight:500; }
    .kal-live .kl-zeile .s { font-size:12px; font-weight:800; white-space:nowrap; color:#8fa3bd; }
    .kal-live .kl-zeile.ruft { border:1px solid rgba(46,230,200,.5); }
    .kal-live .kl-zeile.ruft .s { color:#2ee6c8; }
    .kal-live .kl-zeile.gut .s { color:#34d399; }
    .kal-live .kl-zeile.nein .s { color:#ff8a8a; }
    .kal-live .kl-zeile.jetzt { border:1px solid rgba(46,230,200,.5); }
    .kal-live .kl-zeile.zu .s { color:#34d399; }
    .kal-live .kl-warte { font-size:12px; color:#ffb347; }
    .kal-live .kl-bericht { font-size:14px; line-height:1.45; }
    /* Wortlaut live (Michael 10.12.2026: "Transkripte in real-time mitlesen") */
    .kal-live .kl-gespraech { display:flex; flex-direction:column; gap:6px; padding:8px 10px; border-radius:12px;
      background:rgba(255,255,255,.03); border:1px solid rgba(46,230,200,.25); }
    .kal-live .kl-zug { max-width:88%; padding:6px 10px; border-radius:12px; font-size:14px; line-height:1.4; }
    .kal-live .kl-zug small { display:block; font-size:10.5px; font-weight:800; letter-spacing:.04em; text-transform:uppercase; opacity:.65; margin-bottom:1px; }
    .kal-live .kl-zug.lisa { align-self:flex-start; background:rgba(46,230,200,.14); }
    .kal-live .kl-zug.du { align-self:flex-end; background:rgba(255,255,255,.08); }
    .kal-live .kl-absprachen { margin:0; padding-left:20px; font-size:14px; line-height:1.45; }
    .kal-live .kl-absprachen li { margin:3px 0; }
    .kal-live .kl-frei { padding:8px 10px; border-radius:10px; background:rgba(52,211,153,.14); color:#34d399; font-weight:800; font-size:14px; }
    /* Lisas Vorschlag zum Antippen (Michael 11.12.2026): alle gewaehlt, antippen stellt nach hinten */
    .kal-live .kl-wahl { display:flex; align-items:center; gap:10px; width:100%; text-align:left; cursor:pointer;
      padding:9px 10px; min-height:48px; border-radius:10px; border:1px solid transparent; background:rgba(255,255,255,.05);
      color:inherit; font:inherit; font-size:14px; line-height:1.3; -webkit-tap-highlight-color:transparent; }
    .kal-live .kl-wahl:active { transform:scale(.99); }
    .kal-live .kl-wahl .h { flex:none; width:22px; height:22px; border-radius:6px; display:grid; place-items:center;
      background:#2ee6c8; color:#06231e; font-weight:900; font-size:14px; }
    .kal-live .kl-wahl .nr { flex:none; width:2.2em; color:#8fa3bd; font-size:12px; font-variant-numeric:tabular-nums; }
    .kal-live .kl-wahl .n { flex:1; min-width:0; font-weight:700; }
    .kal-live .kl-wahl .g { display:block; font-size:12px; color:#8fa3bd; font-weight:500; }
    .kal-live .kl-wahl.hinten { opacity:.6; background:rgba(255,255,255,.025); border-style:dashed; border-color:rgba(255,255,255,.14); }
    .kal-live .kl-wahl.hinten .h { background:transparent; border:2px solid #8fa3bd; color:transparent; }
    .kal-live .kl-wahl .m { flex:none; font-size:11px; font-weight:800; color:#ffb347; white-space:nowrap; }
    .kal-live .kl-mehr { font-size:12px; color:#8fa3bd; text-align:center; padding:6px; }
    .kal-live .kl-fuss { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
    .kal-live .kl-knopf { min-height:48px; padding:0 18px; border-radius:12px; border:0; cursor:pointer;
      background:#2ee6c8; color:#06231e; font:inherit; font-size:15px; font-weight:800; }
    .kal-live .kl-knopf[disabled] { opacity:.5; cursor:default; }
    .kal-live .kl-meldung { font-size:13px; line-height:1.4; color:#e7edf6; }
  `;
  document.head.appendChild(st);
}

const GUT = new Set(["termin", "termin_anders"]);
const NEIN = new Set(["nicht_erreicht", "erreicht", "nicht_angerufen"]);

export function mountKalenderLive(host, { getAuth, onShow } = {}) {
  injectCss();
  if (!host) return { start() {}, stop() {} };
  host.classList.add("kal-live");
  host.innerHTML = `
    <div class="kl-top"><span class="kl-tag"><i></i>Lisa füllt den Kalender</span>
      <button type="button" class="kl-close" data-kl-close>Ausblenden</button></div>
    <div class="kl-titel" data-kl-titel></div>
    <div class="kl-zahl" data-kl-zahl></div>
    <div class="kl-scroll" data-kl-body></div>
    <div class="kl-fuss" data-kl-fuss></div>`;
  const els = {
    titel: host.querySelector("[data-kl-titel]"),
    zahl: host.querySelector("[data-kl-zahl]"),
    body: host.querySelector("[data-kl-body]"),
    close: host.querySelector("[data-kl-close]"),
    fuss: host.querySelector("[data-kl-fuss]"),
  };
  let timer = 0;
  let sichtbar = false;
  let ausgeblendet = ""; // Zeitraum-Kennung, die der Chef weggeklickt hat
  let letzteSig = "";
  let aktuelleId = "";
  let wahl = null;      // Vorschlag auf dem Bildschirm: { wo, gesamt, hintenZahl, probe, zeilen: [...] }
  let wahlLaedt = false;
  let meldung = "";
  let fussSig = "";
  let letzteArt = "";

  function fussZeigen(knopf) {
    const sig = JSON.stringify([knopf, meldung]);
    if (sig === fussSig) return;
    fussSig = sig;
    els.fuss.innerHTML = (knopf ? `<button type="button" class="kl-knopf" data-kl-ja>${esc(knopf)}</button>` : "")
      + (meldung ? `<span class="kl-meldung">${esc(meldung)}</span>` : "");
  }

  async function vorschlagRufen(body) {
    const auth = typeof getAuth === "function" ? getAuth() : null;
    if (!auth) return null;
    const resp = await fetch("/clara/devices/luecke-vorschlag", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth, ...body }),
    });
    return resp.ok ? resp.json() : null;
  }

  // Lisas Vorschlag: die ganze Reihe, aelteste zuerst, alle gewaehlt. Antippen stellt nach hinten (oder holt zurueck).
  // Endlosliste: beim Scrollen kommen weitere Zeilen dazu.
  function zeichnenVorschlag(v, { anhaengen = false } = {}) {
    const zeilen = anhaengen ? [...(wahl?.zeilen || []), ...v.patienten] : v.patienten;
    const neu = { wo: v.wo, gesamt: v.gesamt, hintenZahl: v.hintenZahl, probe: !!v.probe, trocken: !!v.trocken, zeilen };
    const sig = JSON.stringify(["wahl", neu]);
    wahl = neu;
    if (sig !== letzteSig) {
      letzteSig = sig;
      host.classList.remove("is-fertig");
      host.querySelector(".kl-tag").lastChild.textContent = "Lisas Vorschlag";
      els.titel.textContent = `Lücke ${v.wo}`;
      els.zahl.innerHTML = `${v.gesamt} in der Reihe, älteste zuerst`
        + (v.hintenZahl ? ` · ${v.hintenZahl} hinten angestellt` : "")
        + (v.trocken ? ` · <span class="kl-probe">Probebetrieb</span>` : "");
      const oben = els.body.scrollTop;
      els.body.innerHTML = `<div class="kl-zahl">Alle sind gewählt, wer am längsten nicht da war, zuerst. Tippen Sie jemanden an, kommt er ganz nach hinten: Lisa ruft ihn erst an, wenn alle anderen durch sind. Nochmal tippen holt ihn zurück.</div>`
        + zeilen.map((p) => `<button type="button" class="kl-wahl${p.hinten ? " hinten" : ""}" data-pid="${esc(p.patientId)}" aria-pressed="${p.hinten ? "false" : "true"}">`
          + `<span class="h">✓</span><span class="nr">${p.nr}.</span><span class="n">${esc(p.name)}${p.grund ? `<span class="g">${esc(p.grund)}</span>` : ""}</span>`
          + `${p.hinten ? `<span class="m">hinten angestellt</span>` : ""}</button>`).join("")
        + (zeilen.length < v.gesamt ? `<div class="kl-mehr">weitere werden geladen …</div>` : "");
      els.body.scrollTop = oben;
    }
    fussZeigen(v.probe ? "" : "Probeanruf an mich");
  }

  async function mehrLaden() {
    if (!wahl || wahlLaedt || wahl.zeilen.length >= wahl.gesamt) return;
    wahlLaedt = true;
    try {
      const r = await vorschlagRufen({ aktion: "liste", ab: wahl.zeilen.length, anzahl: 40 });
      if (r?.vorschlag) zeichnenVorschlag(r.vorschlag, { anhaengen: true });
    } catch { /* naechstes Scrollen */ } finally { wahlLaedt = false; }
  }

  function zeigen(an) {
    sichtbar = !!an;
    host.classList.toggle("is-on", sichtbar);
    planen();
  }

  function wortlaut(zuege, gegenueber) {
    return (zuege || []).map((z) => `<div class="kl-zug ${z.wer === "lisa" ? "lisa" : "du"}"><small>${z.wer === "lisa" ? "Lisa" : esc(gegenueber)}</small>${esc(z.text)}</div>`).join("");
  }

  // Probeanruf an den Arzt: das Skript entsteht im Gespraech (Michael 10.12.2026). Wortlaut live, Absprachen
  // nummeriert, nach seiner Freigabe das Skript schriftlich, bevor Lisa die Patienten anruft.
  function zeichnenProbe(p) {
    const sig = JSON.stringify(["probe", p]);
    if (sig === letzteSig) return;
    letzteSig = sig;
    const laeuft = ["angenommen", "waehlt", "klingelt", "laeuft"].includes(p.zustand);
    host.classList.toggle("is-fertig", !laeuft);
    host.querySelector(".kl-tag").lastChild.textContent = laeuft ? "Probeanruf: Lisa spricht mit Ihnen" : "Probeanruf beendet";
    els.titel.textContent = "Skript für die Patientenanrufe";
    els.zahl.innerHTML = `${p.neubeginn ? `${p.neubeginn}× von vorne · ` : ""}${p.absprachen.length} ${p.absprachen.length === 1 ? "Absprache" : "Absprachen"}`
      + (p.freigegeben ? " · <b>freigegeben</b>" : "");
    const teile = [];
    if (p.freigegeben) teile.push(`<div class="kl-frei">Freigegeben${p.gespeichert ? " und gespeichert" : ""}. Bitte das Skript unten lesen. Passt es, sagen Sie Clara „passt, leg los“ oder tippen Sie unten auf „Passt, los“.</div>`);
    teile.push(`<div class="kl-h">Ihre Absprachen mit Lisa</div>`);
    teile.push(p.absprachen.length
      ? `<ol class="kl-absprachen">${p.absprachen.map((a) => `<li>${esc(a)}</li>`).join("")}</ol>`
      : `<div class="kl-zahl">Noch keine. Unterbrechen Sie Lisa, wo etwas nicht passt: sie übernimmt es und fängt von vorne an.</div>`);
    if (p.zuege.length) {
      teile.push(`<div class="kl-h">${laeuft ? "Gespräch live" : "Gespräch"}</div>`);
      teile.push(`<div class="kl-gespraech">${wortlaut(p.zuege, `Sie (als ${p.beispiel || "Patient"})`)}</div>`);
    }
    els.body.innerHTML = teile.join("");
    els.body.scrollTop = els.body.scrollHeight;
  }

  function probeFuss(p, wartet) {
    const laeuft = ["angenommen", "waehlt", "klingelt", "laeuft"].includes(p.zustand);
    fussZeigen(wartet && !laeuft ? "Passt, los: Lisa ruft die Patienten an" : "");
  }

  function zeichnen(z) {
    const sig = JSON.stringify([z.status, z.luecken, z.aktuell, z.andereTage, z.warteGrund]);  // aktuell enthaelt den Wortlaut
    if (sig === letzteSig) return;
    letzteSig = sig;
    host.classList.toggle("is-fertig", z.status !== "laeuft");
    // Eine einzelne Luecke laeuft seit 10.12.2026 auf demselben Weg (Michael: "Ich will ein Feedback haben zu den
    // laufenden Telefonaten. Auf der Flipscreen."): dann von der Luecke sprechen, nicht vom Kalender.
    const wartend = (z.aktuell?.patienten || []).filter((p) => p.status === "wartet").length;
    host.querySelector(".kl-tag").lastChild.textContent = z.einzeln
      ? (z.status === "laeuft" ? "Lisa telefoniert für die Lücke" : "Lücke füllen: fertig")
      : (z.status === "laeuft" ? "Lisa füllt den Kalender" : "Kalender füllen: fertig");
    els.titel.textContent = z.titel || "Kalender füllen";
    els.zahl.innerHTML = (z.einzeln
      ? `${z.zuZahl ? "<b>Lücke gefüllt</b>" : "Lücke noch offen"} · ${z.angerufen} angerufen${z.status === "laeuft" && wartend ? ` · ${wartend} warten in dieser Runde` : ""}`
      : `<b>${z.zuZahl}</b> von ${z.lueckenZahl} Lücken gefüllt · ${z.angerufen} angerufen`)
      + ((z.trocken || z.aktuell?.trocken) ? ` · <span class="kl-probe">Probelauf, niemand wird wirklich angerufen</span>` : "");
    const teile = [];
    if (z.status !== "laeuft" && z.bericht) teile.push(`<div class="kl-bericht">${esc(z.bericht)}</div>`);
    if (z.warteGrund && z.status === "laeuft") {
      teile.push(`<div class="kl-warte">Lisa wartet: ${esc(z.warteGrund === "plattform_nicht_erreichbar" ? "Pickadoc gerade nicht erreichbar, nächster Versuch in einer Minute" : z.warteGrund)}</div>`);
    }
    if (z.aktuell) {
      teile.push(`<div class="kl-h">Telefonliste für ${esc(z.aktuell.zeit)}</div>`);
      for (const p of z.aktuell.patienten) {
        const art = p.status === "wird_angerufen" ? "ruft" : GUT.has(p.status) ? "gut" : NEIN.has(p.status) ? "nein" : "";
        const unten = [p.grund, GUT.has(p.status) ? p.hinweis : ""].filter(Boolean).join(" · ");
        teile.push(`<div class="kl-zeile ${art}"><span class="n">${esc(p.name)}${unten ? `<span class="g">${esc(unten)}</span>` : ""}</span><span class="s">${esc(p.wort)}</span></div>`);
        // Unter dem, den Lisa gerade anruft: das Gespraech live.
        if (p.status === "wird_angerufen" && z.aktuell.gespraech?.zuege?.length) {
          teile.push(`<div class="kl-gespraech">${wortlaut(z.aktuell.gespraech.zuege, z.aktuell.gespraech.name || p.name)}</div>`);
        }
      }
    }
    if (z.luecken?.length) {
      teile.push(`<div class="kl-h">Lücken</div>`);
      for (const l of z.luecken) {
        const art = l.jetzt ? "jetzt" : l.status === "zu" ? "zu" : "";
        teile.push(`<div class="kl-zeile ${art}"><span class="n">${esc(l.zeit)}</span><span class="s">${esc(l.jetzt ? "Lisa ruft dafür an" : l.wort)}</span></div>`);
      }
    }
    if (z.andereTage?.length) {
      teile.push(`<div class="kl-h">Anderer Termin gebucht</div>`);
      for (const a of z.andereTage) teile.push(`<div class="kl-zeile gut"><span class="n">${esc(a.name)}</span><span class="s">${esc(a.zeit)}</span></div>`);
    }
    els.body.innerHTML = teile.join("");
  }

  async function abfragen() {
    const auth = typeof getAuth === "function" ? getAuth() : null;
    if (!auth) return;
    try {
      const resp = await fetch("/clara/devices/kalender-live", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(auth),
      });
      if (!resp.ok) return;
      const d = await resp.json();
      const z = d?.zeitraum;
      // Eine Meldung gilt fuer die Ansicht, in der getippt wurde: wechselt sie (Vorschlag, Probeanruf, Telefonliste), geht sie.
      const art = d?.vorschlag && !d.vorschlag.probe ? "wahl" : d?.probe ? "probe" : z ? `z-${z.id}` : "";
      if (art !== letzteArt) { letzteArt = art; meldung = ""; fussSig = ""; }
      // Ein Vorschlag, der auf das Ja wartet und noch keinen Probeanruf hatte: die Reihe zum Antippen.
      if (d?.vorschlag && !d.vorschlag.probe) {
        aktuelleId = `wahl-${d.vorschlag.wo}`;
        if (wahl && wahl.wo === d.vorschlag.wo && wahl.zeilen.length > d.vorschlag.patienten.length) {
          const r = await vorschlagRufen({ aktion: "liste", ab: 0, anzahl: wahl.zeilen.length }).catch(() => null);
          if (r?.vorschlag) zeichnenVorschlag(r.vorschlag);
        } else zeichnenVorschlag(d.vorschlag);
        if (!sichtbar && ausgeblendet !== aktuelleId) {
          zeigen(true);
          if (typeof onShow === "function") onShow();
        }
        return;
      }
      wahl = null;
      if (d?.probe) {
        aktuelleId = `probe-${d.probe.anrufId}`;
        zeichnenProbe(d.probe);
        probeFuss(d.probe, !!d.vorschlag?.probe);
        if (!sichtbar && ausgeblendet !== aktuelleId) {
          zeigen(true);
          if (typeof onShow === "function") onShow();
        }
        return;
      }
      fussZeigen("");
      if (!z) { if (sichtbar) zeigen(false); return; }
      aktuelleId = z.id;
      zeichnen(z);
      if (!sichtbar && z.status === "laeuft" && ausgeblendet !== z.id) {
        zeigen(true);
        if (typeof onShow === "function") onShow();
      }
    } catch { /* Netz weg: naechste Runde */ }
  }

  function planen() {
    clearInterval(timer);
    timer = setInterval(abfragen, sichtbar ? SCHNELL_MS : LANGSAM_MS);
  }

  // "Ausblenden" gilt nur fuer diesen Lauf; ein neuer Lauf erscheint wieder von selbst.
  els.close.addEventListener("click", () => { ausgeblendet = aktuelleId; zeigen(false); });

  // Antippen: nach hinten / zurueck. Sofort sichtbar, der Server bestaetigt.
  els.body.addEventListener("click", async (ev) => {
    const knopf = ev.target.closest?.("[data-pid]");
    if (!knopf || !wahl) return;
    knopf.classList.toggle("hinten");
    try {
      const r = await vorschlagRufen({ aktion: "umschalten", patientId: knopf.dataset.pid, anzahl: wahl.zeilen.length });
      meldung = r?.message || "";
      if (r?.vorschlag) zeichnenVorschlag(r.vorschlag);
      else { wahl = null; fussZeigen(""); }
    } catch { knopf.classList.toggle("hinten"); }
  });
  els.body.addEventListener("scroll", () => {
    if (wahl && els.body.scrollTop + els.body.clientHeight > els.body.scrollHeight - 300) mehrLaden();
  }, { passive: true });

  // Probeanruf an mich / Los: dasselbe Ja wie per Sprache bei Clara.
  els.fuss.addEventListener("click", async (ev) => {
    const knopf = ev.target.closest?.("[data-kl-ja]");
    if (!knopf) return;
    knopf.disabled = true;
    meldung = "Einen Moment …";
    fussSig = "";
    try {
      const r = await vorschlagRufen({ aktion: "ja" });
      meldung = r?.message || "Das hat gerade nicht geklappt.";
    } catch { meldung = "Das hat gerade nicht geklappt. Bitte noch einmal tippen."; }
    fussSig = "";
    fussZeigen("");
    letzteSig = "";
    abfragen();
  });

  planen();
  setTimeout(abfragen, 1500);
  return {
    /** Karte von Clara (Start oder "wie weit ist Lisa?"): sofort zeigen. */
    start(card) {
      ausgeblendet = "";
      zeigen(true);
      abfragen();
    },
    stop() { zeigen(false); },
  };
}
