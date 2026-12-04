/** Shared Clara phone UI: Audio/Chat toggle, chat bubbles, action proofs,
 *  Übersichts-Karten (04.07.2026) im pickadoc.ai-Hero-Design. */

export function formatSlotDe(iso) {
  const raw = String(iso ?? "").trim().replace(" ", "T");
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw.replace("T", " ").slice(0, 16);
  return new Intl.DateTimeFormat("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Berlin",
  }).format(d);
}

const CHAT_VISUAL_STATES = ["idle", "connecting", "listening", "thinking", "writing"];

// ── Karten-Icons: Inline-SVG (kein CDN — die PWA muss offline zeichnen). ──
// Motive wie die FontAwesome-Icons im Website-Hero (Dreieck, Tropfen, Herz …).
const CARD_ICONS = {
  alert:    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2 1 21h22L12 2zm0 6 1 7h-2l1-7zm0 11.2a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6z"/></svg>',
  droplet:  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2s-7 8-7 13a7 7 0 0 0 14 0c0-5-7-13-7-13z"/></svg>',
  heart:    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21 4 13a5 5 0 0 1 7-7l1 1 1-1a5 5 0 0 1 7 7l-8 8z"/></svg>',
  scissors: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9.6 7.6a3 3 0 1 0-1.2 1.6L11 12l-2.6 2.8a3 3 0 1 0 1.2 1.6L12 13.6l7 7.4h3L9.6 7.6zM22 3h-3l-5.4 5.8 1.7 1.8L22 3zM6 6.5A1.5 1.5 0 1 1 6 3.4a1.5 1.5 0 0 1 0 3.1zm0 14.1a1.5 1.5 0 1 1 0-3.1 1.5 1.5 0 0 1 0 3.1z"/></svg>',
  mail:     '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M2 5h20v14H2V5zm10 7L4 7v10h16V7l-8 5zm0-2 8-4H4l8 4z"/></svg>',
  phone:    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.24 11 11 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1 11 11 0 0 0 .6 3.6 1 1 0 0 1-.25 1l-2.25 2.2z"/></svg>',
  pen:      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 17.2V21h3.8L17.9 9.9l-3.8-3.8L3 17.2zM20.7 7.1a1 1 0 0 0 0-1.4l-2.4-2.4a1 1 0 0 0-1.4 0l-1.8 1.8 3.8 3.8 1.8-1.8z"/></svg>',
  note:     '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 3h16v18l-4-3H4V3zm3 5h10v2H7V8zm0 4h7v2H7v-2z"/></svg>',
  ray:      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 12.5A2.5 2.5 0 1 1 12 9.5a2.5 2.5 0 0 1 0 5zM12 4l1.2 4.6a3.6 3.6 0 0 0-2.4 0L12 4zm-6.9 12 3.5-3.2c.2.8.7 1.5 1.4 2L5.1 16zm13.8 0-4.9-1.2c.7-.5 1.2-1.2 1.4-2l3.5 3.2z"/></svg>',
  euro:     '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M15.5 18.5A6.5 6.5 0 0 1 9.2 14H15v-2H8.7a6.6 6.6 0 0 1 0-2H15V8H9.2a6.5 6.5 0 0 1 10.4-2.3l1.4-1.4A8.5 8.5 0 0 0 7.1 8H4v2h2.6a8.7 8.7 0 0 0 0 2H4v2h3.1a8.5 8.5 0 0 0 13.9 3.7l-1.4-1.4a6.5 6.5 0 0 1-4.1 2.2z"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 2v2H4v18h16V4h-3V2h-2v2H9V2H7zm11 8v10H6V10h12z"/></svg>',
  check:    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m9 16.2-3.5-3.5L4 14.2 9 19 20 8l-1.4-1.4L9 16.2z"/></svg>',
  clock:    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 5h-2v6l5 3 1-1.7-4-2.3V7z"/></svg>',
  doc:      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 2h9l5 5v15H6V2zm8 1.5V8h4.5L14 3.5zM8 11h8v2H8v-2zm0 4h8v2H8v-2z"/></svg>',
  person:   '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0 2c-5 0-9 2.5-9 5.5V22h18v-2.5c0-3-4-5.5-9-5.5z"/></svg>',
  tooth:    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C9 3 8.5 2 6.5 2A4.5 4.5 0 0 0 2 6.5c0 2 .8 3 1.4 4.6.7 1.7.6 4.4 1.6 8.4.3 1.4 2.2 1.4 2.6 0 .6-2.4.7-5.5 2.2-5.5h4.4c1.5 0 1.6 3.1 2.2 5.5.4 1.4 2.3 1.4 2.6 0 1-4 1-6.7 1.6-8.4.6-1.6 1.4-2.6 1.4-4.6A4.5 4.5 0 0 0 17.5 2C15.5 2 15 3 12 3z"/></svg>',
  question: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 16h-2v-2h2v2zm1.1-6.3-.9.9c-.7.7-1.2 1.3-1.2 2.4h-2v-.5c0-1.1.5-2.1 1.2-2.8l1.2-1.3A2 2 0 0 0 10 8H8a4 4 0 1 1 8 0c0 .9-.4 1.7-.9 2.7z"/></svg>',
  mic:      '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V22h2v-3.1A7 7 0 0 0 19 12h-2z"/></svg>',
};
const LEVEL_FALLBACK_ICON = { alert: "alert", warn: "question", info: "note", ok: "check" };

// Muelltonne fuer Kandidaten-Zeilen der Anrufliste (Chef 28.07.2026: die
// Karten-Ansicht am Telefon hatte KEINE Bedienelemente — "keine muelltonnen").
const TRASH_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12H7L6 9zm4 2v8h1.6v-8H10zm3.4 0v8H15v-8h-1.6z"/></svg>';

// Sprechzeiten-Woche (Einrichtung per Clara, Michael 04.12.2026): aufgebaut wie die Arbeitszeiten in den
// Pickadoc-Einstellungen, von oben nach unten je Tag "Geöffnet von-bis" und "Pause von/bis". Darunter eine
// Tagesleiste; in der Vorschau lassen sich ihre Kanten anfassen und ziehen (15-Minuten-Schritte). Nach dem
// Loslassen geht der neue Stand als Satz an Clara, die daraus eine neue Vorschau macht.
function minutenVon(hhmm) {
  const teile = String(hhmm || "").split(":");
  if (teile.length !== 2) return null;
  const h = Number(teile[0]), m = Number(teile[1]);
  return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null;
}
const zweistellig = (n) => String(n).padStart(2, "0");
const alsUhr = (m) => `${zweistellig(Math.floor(m / 60))}:${zweistellig(m % 60)}`;
const alsSprache = (m) => (m % 60 ? `${Math.floor(m / 60)}:${zweistellig(m % 60)}` : String(m / 60));

/** Tag -> Punkte [Beginn, Pause-Beginn, Pause-Ende, ..., Ende] in Minuten (aus offen/pausen, sonst aus bloecke). */
function punkteVon(tag) {
  const bl = (Array.isArray(tag?.bloecke) ? tag.bloecke : [])
    .map((b) => [minutenVon(b?.von), minutenVon(b?.bis)]).filter(([a, z]) => a != null && z != null && z > a);
  return bl.flat();
}
function wocheSatz(tage) {
  const teile = tage.map((t) => {
    const p = t.punkte;
    if (!p.length) return `${t.tag} frei`;
    const pausen = [];
    for (let i = 1; i < p.length - 1; i += 2) pausen.push(`${alsSprache(p[i])} bis ${alsSprache(p[i + 1])}`);
    return `${t.tag} ${alsSprache(p[0])} bis ${alsSprache(p[p.length - 1])} Uhr${pausen.length ? `, Pause ${pausen.join(" und ")} Uhr` : ""}`;
  });
  return `Ich habe meine Sprechzeiten auf der Karte geändert. Neuer Stand: ${teile.join("; ")}. Bitte als neue Vorschau übernehmen.`;
}

// Einmal je Karte: welche Fokus-/Schliess-Kennungen schon ausgefuehrt sind (renderDeck zeichnet alle Karten neu).
const _szErledigt = new Set();
const SZ_ROSA = "#ff4f9a", SZ_MAGENTA = "#e91e63";
function szStil() {
  if (document.getElementById("sz-stil")) return;
  const st = document.createElement("style");
  st.id = "sz-stil";
  st.textContent = `
    @keyframes sz-rein { from { opacity: 0; transform: translateY(18px) scale(.96); } to { opacity: 1; transform: none; } }
    @keyframes sz-hinter { from { opacity: 0; } to { opacity: 1; } }
    @keyframes sz-puls { 0%,100% { box-shadow: 0 0 0 0 rgba(255,79,154,.55); } 50% { box-shadow: 0 0 0 6px rgba(255,79,154,0); } }
    .sz-block { position:absolute; border-radius:9px; box-sizing:border-box; overflow:hidden; color:#fff;
      background: linear-gradient(180deg, ${SZ_ROSA} 0%, ${SZ_MAGENTA} 100%);
      box-shadow: 0 0 16px rgba(233,30,99,.45), inset 0 1px 0 rgba(255,255,255,.35); }
    .sz-griff { position:absolute; left:0; right:0; display:grid; place-items:center; cursor:ns-resize; touch-action:none; z-index:3; }
    .sz-griff i { display:block; width:58px; height:8px; border-radius:6px; background:#fff;
      box-shadow: 0 0 0 3px rgba(233,30,99,.55), 0 0 18px rgba(255,79,154,.9); }
    .sz-griff.zieht i { width:72px; animation:none; }
    .sz-blase { position:absolute; right:10px; transform:translateY(-50%); padding:4px 10px; border-radius:999px;
      background:#fff; color:#0b1020; font:800 13px 'JetBrains Mono',ui-monospace,monospace; box-shadow:0 6px 18px rgba(0,0,0,.4); z-index:4; }
  `;
  document.head.appendChild(st);
}

function mountSprechzeitenWoche(host, card) {
  // Michael 04.12.2026: die Sprechzeiten senkrecht und rosa (Wiedererkennung), aber eigenstaendig und cooler als
  // der Kalender. Alle Tage auf einmal; einen Tag antippen holt ihn gross nach vorne, dort lassen sich die Kanten
  // ziehen (15 Minuten). Aendert Clara per Stimme einen Tag, kommt genau der nach vorne (card.fokus).
  // "Fertig" schickt den neuen Stand als Satz an Clara, sie macht daraus die neue Vorschau.
  szStil();
  const tage = (Array.isArray(card?.woche) ? card.woche.slice(0, 7) : []).map((t) => ({
    tag: String(t?.tag || ""), geaendert: t?.geaendert === true, punkte: punkteVon(t),
  }));
  const ziehbar = card?.bearbeitbar === true;
  const alle = tage.flatMap((t) => t.punkte);
  let start = 7 * 60, ende = 19 * 60;
  for (const m of alle) { start = Math.min(start, Math.floor(m / 60) * 60); ende = Math.max(ende, Math.ceil(m / 60) * 60); }
  const spanne = Math.max(60, ende - start);
  const y = (m) => `${(((m - start) / spanne) * 100).toFixed(3)}%`;
  const stunden = [];
  for (let m = start; m <= ende; m += 60) stunden.push(m);
  const linien = (alpha) => stunden.map((m) => `<div style="position:absolute;left:0;right:0;top:${y(m)};border-top:1px ${m % 120 ? "dashed" : "solid"} rgba(255,255,255,${alpha})"></div>`).join("");
  const summe = (p) => { let s = 0; for (let k = 0; k + 1 < p.length; k += 2) s += p[k + 1] - p[k]; return s; };
  const stundenText = (min) => (min % 60 ? `${Math.floor(min / 60)}:${zweistellig(min % 60)} h` : `${min / 60} h`);

  function zeichnenWoche() {
    const HOEHE = (spanne / 60) * 22;
    const achse = stunden.filter((m) => !(m % 120) || m === start || m === ende).map((m) => `<span style="position:absolute;right:5px;top:${y(m)};transform:translateY(-50%);font:600 9.5px 'JetBrains Mono',ui-monospace,monospace;color:rgba(231,237,246,.4)">${m / 60}</span>`).join("");
    const spalten = tage.map((t, i) => {
      const p = t.punkte;
      let bl = "";
      for (let k = 0; k + 1 < p.length; k += 2) bl += `<div class="sz-block" style="left:3px;right:3px;top:${y(p[k])};height:calc(${y(p[k + 1])} - ${y(p[k])})"></div>`;
      return `<div data-oeffnen="${i}" style="display:flex;flex-direction:column;align-items:stretch;min-width:0;${ziehbar ? "cursor:pointer" : ""}">
        <div style="height:26px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px">
          <span style="font:800 10.5px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:${t.geaendert ? SZ_ROSA : p.length ? "#e7edf6" : "rgba(231,237,246,.35)"}">${escapeHtml(t.tag.slice(0, 2))}</span>
          <i style="width:5px;height:5px;border-radius:50%;background:${t.geaendert ? SZ_ROSA : "transparent"};${t.geaendert ? "box-shadow:0 0 8px #ff4f9a" : ""}"></i>
        </div>
        <div style="position:relative;height:${HOEHE}px;border-radius:8px;background:rgba(255,255,255,${p.length ? .035 : .015})">${bl}</div>
        <div style="height:16px;text-align:center;font:700 9.5px 'JetBrains Mono',ui-monospace,monospace;color:rgba(231,237,246,.5);margin-top:4px">${p.length ? stundenText(summe(p)) : "–"}</div>
      </div>`;
    }).join("");
    const geaendert = tage.some((t) => t.geaendert);
    const woche = tage.reduce((s, t) => s + summe(t.punkte), 0);
    host.innerHTML = `<div style="position:relative">
      <div style="display:grid;grid-template-columns:22px repeat(${tage.length || 7},1fr);gap:0 3px">
        <div><div style="height:26px"></div><div style="position:relative;height:${HOEHE}px">${achse}</div></div>
        ${spalten}
      </div>
      <div style="position:absolute;left:25px;right:0;top:26px;height:${HOEHE}px;pointer-events:none">${linien(.05)}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;font-size:10.5px;color:rgba(231,237,246,.6)">
        <span>${geaendert ? `<b style="color:${SZ_ROSA}">●</b> geändert` : ""}${ziehbar ? `${geaendert ? " · " : ""}Tag antippen zum Einstellen` : ""}</span>
        <span style="font:700 11px 'JetBrains Mono',ui-monospace,monospace;color:#fff">${stundenText(woche)}/Woche</span>
      </div>
    </div>`;
  }
  zeichnenWoche();

  // Gespeichert (keine Vorschau mehr): eine offene Tagesansicht schliesst sich, einmal je Karte.
  if (!ziehbar) {
    const id = String(card?.schliessId || "");
    if (id && !_szErledigt.has(id)) { _szErledigt.add(id); document.getElementById("sz-vordergrund")?.remove(); }
    return;
  }

  for (const art of ["touchstart", "touchend"]) {
    host.addEventListener(art, (e) => { if (e.target.closest?.("[data-oeffnen]")) e.stopPropagation(); }, { passive: true });
  }
  host.addEventListener("click", (e) => {
    const sp = e.target.closest?.("[data-oeffnen]");
    if (!sp) return;
    e.stopPropagation();
    vordergrund(Number(sp.dataset.oeffnen));
  });

  // ── Ein Tag gross im Vordergrund ──
  let ebene = null, tagNr = 0, zug = null;
  const stand = () => tage.map((t) => t.punkte.join(",")).join("|");

  function zeichnenTag() {
    const t = tage[tagNr];
    ebene.dataset.tag = String(tagNr);
    const p = t.punkte;
    const achse = stunden.map((m) => `<span style="position:absolute;right:10px;top:${y(m)};transform:translateY(-50%);font:600 11px 'JetBrains Mono',ui-monospace,monospace;color:rgba(231,237,246,${m % 120 ? .3 : .55})">${zweistellig(m / 60)}:00</span>`).join("");
    let inhalt = "";
    for (let k = 0; k + 1 < p.length; k += 2) {
      const a = p[k], z = p[k + 1];
      inhalt += `<div class="sz-block" style="left:12px;right:12px;top:${y(a)};height:calc(${y(z)} - ${y(a)});padding:10px 14px">
        <div style="font:800 17px 'JetBrains Mono',ui-monospace,monospace;letter-spacing:-.02em">${alsUhr(a)} – ${alsUhr(z)}</div>
        <div style="font-size:12px;opacity:.85;margin-top:2px">${stundenText(z - a)} Sprechzeit</div></div>`;
      if (k + 2 < p.length) {
        const pa = z, pz = p[k + 2];
        inhalt += `<div style="position:absolute;left:12px;right:12px;top:${y(pa)};height:calc(${y(pz)} - ${y(pa)});display:grid;place-items:center;pointer-events:none"><span style="padding:2px 10px;border-radius:999px;border:1px dashed rgba(255,79,154,.6);color:${SZ_ROSA};font:700 11px system-ui,sans-serif;background:rgba(6,10,20,.6)">Pause ${alsSprache(pa)}–${alsSprache(pz)}</span></div>`;
      }
      for (const [kk, m] of [[k, a], [k + 1, z]]) {
        const ziehtHier = zug && zug.k === kk;
        inhalt += `<span data-griff="${kk}" class="sz-griff${ziehtHier ? " zieht" : ""}" style="top:${y(m)};height:40px;margin-top:-20px"><i></i></span>`;
        if (ziehtHier) inhalt += `<span class="sz-blase" style="top:${y(m)}">${alsUhr(m)}</span>`;
      }
    }
    const knopf = (attr, text, haupt) => `<button type="button" ${attr} style="flex:${haupt ? 1.5 : 1};height:50px;border-radius:14px;border:${haupt ? "none" : "1px solid rgba(255,255,255,.16)"};background:${haupt ? `linear-gradient(135deg,${SZ_ROSA},${SZ_MAGENTA})` : "rgba(255,255,255,.06)"};color:#fff;font:800 15px system-ui,sans-serif;${haupt ? "box-shadow:0 10px 24px -8px rgba(233,30,99,.8)" : ""}">${text}</button>`;
    const pfeil = (r, z) => `<button type="button" data-tag-schritt="${r}" aria-label="${r < 0 ? "Vortag" : "Folgetag"}" style="width:42px;height:42px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#fff;font-size:20px">${z}</button>`;
    // Einblenden nur beim Oeffnen, nicht bei jedem Neuzeichnen (Ziehen, Werkzeuge, Tageswechsel).
    const erst = !ebene.dataset.gezeigt;
    ebene.dataset.gezeigt = "1";
    ebene.innerHTML = `<div data-sz-zu style="position:absolute;inset:0;background:rgba(4,6,14,.6);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);${erst ? "animation:sz-hinter .2s ease" : ""}"></div>
      <div style="position:absolute;left:12px;right:12px;top:max(14px,env(safe-area-inset-top));bottom:max(14px,env(safe-area-inset-bottom));border-radius:24px;display:flex;flex-direction:column;overflow:hidden;color:#fff;font-family:Inter,system-ui,sans-serif;
        background:radial-gradient(120% 70% at 50% 0%, #2a1030 0%, #0b1020 50%, #060a14 100%);border:1px solid rgba(255,255,255,.1);box-shadow:0 30px 80px rgba(0,0,0,.6),0 0 60px -20px rgba(233,30,99,.5);${erst ? "animation:sz-rein .28s cubic-bezier(.2,.9,.3,1.2)" : ""}">
        <div style="display:flex;align-items:center;gap:10px;padding:16px 16px 12px">
          ${pfeil(-1, "‹")}
          <div style="flex:1;text-align:center">
            <div style="font:800 10px system-ui,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#cfa3ff">Sprechzeiten${card?.title ? ` · ${escapeHtml(String(card.title).replace(/^Sprechzeiten\s*/, ""))}` : ""}</div>
            <div style="font:800 26px Sora,Inter,system-ui,sans-serif;letter-spacing:-.02em;margin-top:2px">${escapeHtml(t.tag)}${t.geaendert ? ` <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${SZ_ROSA};box-shadow:0 0 10px ${SZ_ROSA};vertical-align:middle"></span>` : ""}</div>
            <div style="font:700 12px 'JetBrains Mono',ui-monospace,monospace;color:rgba(231,237,246,.65);margin-top:2px">${p.length ? `${stundenText(summe(p))} · ${alsUhr(p[0])}–${alsUhr(p[p.length - 1])}` : "frei"}</div>
          </div>
          ${pfeil(1, "›")}
        </div>
        <div style="display:flex;gap:5px;justify-content:center;padding-bottom:10px">${tage.map((x, i) => `<button type="button" data-tag-wahl="${i}" style="width:36px;height:28px;border-radius:9px;border:none;font:800 10.5px system-ui,sans-serif;color:${i === tagNr ? "#0b1020" : x.geaendert ? SZ_ROSA : "rgba(231,237,246,.7)"};background:${i === tagNr ? "#fff" : "rgba(255,255,255,.06)"}">${escapeHtml(x.tag.slice(0, 2))}</button>`).join("")}</div>
        <div style="flex:1;min-height:0;display:grid;grid-template-columns:56px 1fr;padding:12px 16px 12px 0">
          <div style="position:relative">${achse}</div>
          <div data-tagspalte style="position:relative;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.07)">${linien(.06)}${inhalt}${p.length ? "" : `<div style="position:absolute;inset:0;display:grid;place-items:center;color:rgba(231,237,246,.5);font-size:14px;text-align:center;padding:20px">Keine Sprechzeit.<br>Sagen Sie Clara zum Beispiel:<br>„${escapeHtml(t.tag)} 8 bis 12 Uhr“</div>`}</div>
        </div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;padding:0 16px 8px">${werkzeuge(p).map(([w, text]) => `<button type="button" data-sz-werk="${w}" style="height:34px;padding:0 14px;border-radius:999px;border:1px solid rgba(255,79,154,.45);background:rgba(255,79,154,.1);color:#ffd1e4;font:700 12.5px system-ui,sans-serif">${text}</button>`).join("")}</div>
        <div style="padding:0 16px 6px;font-size:12px;color:rgba(231,237,246,.55);text-align:center">Kanten ziehen oder Clara sagen, was sich ändern soll.</div>
        <div style="display:flex;gap:10px;padding:8px 16px 16px">${knopf("data-sz-zu", "Abbrechen", false)}${knopf("data-sz-fertig", "Fertig", true)}</div>
      </div>`;
  }

  // Finger-Werkzeuge im Tag (Michael: bequem einstellen): Tag frei, Sprechzeit anlegen, Pause rein/raus.
  function werkzeuge(p) {
    if (!p.length) return [["neu", "+ Sprechzeit"]];
    const w = [];
    if (p.length > 2) w.push(["ohnepause", "Pause weg"]);
    else if (p[1] - p[0] >= 90) w.push(["pause", "+ Pause"]);
    w.push(["frei", "Tag frei"]);
    return w;
  }
  function werkzeug(w) {
    const t = tage[tagNr];
    const p = t.punkte;
    if (w === "frei") t.punkte = [];
    else if (w === "ohnepause") t.punkte = [p[0], p[p.length - 1]];
    else if (w === "neu") {
      // Wie der naechste Tag davor mit Sprechzeit, sonst ein Vormittag zum Zurechtziehen.
      let vor = null;
      for (let i = 1; i < tage.length && !vor; i++) { const x = tage[(tagNr - i + tage.length) % tage.length]; if (x.punkte.length) vor = x.punkte; }
      t.punkte = vor ? [...vor] : [Math.max(start, 8 * 60), Math.min(ende, 12 * 60)];
    } else if (w === "pause" && p.length === 2) {
      const dauer = p[1] - p[0] >= 180 ? 60 : 30;
      const mitte = Math.round((p[0] + p[1]) / 2 / 15) * 15;
      const a = Math.max(p[0] + 15, mitte - dauer / 2), z = Math.min(p[1] - 15, a + dauer);
      t.punkte = [p[0], a, z, p[1]];
    } else return;
    t.geaendert = true;
    zeichnenTag();
  }

  function vordergrund(nr) {
    document.getElementById("sz-vordergrund")?.remove();
    const vorher = stand();
    tagNr = nr;
    ebene = document.createElement("div");
    ebene.id = "sz-vordergrund";
    ebene.setAttribute("role", "dialog");
    ebene.style.cssText = "position:fixed;inset:0;z-index:9999;touch-action:none";
    document.body.appendChild(ebene);
    zeichnenTag();
    const gesichert = tage.map((t) => [...t.punkte]);
    const geaendertVorher = tage.map((t) => t.geaendert);
    const schliessen = (uebernehmen) => {
      if (!uebernehmen) tage.forEach((t, i) => { t.punkte = gesichert[i]; t.geaendert = geaendertVorher[i]; });
      ebene.remove();
      ebene = null;
      zeichnenWoche();
      if (uebernehmen && stand() !== vorher) host.dispatchEvent(new CustomEvent("clara-sprechzeiten", { bubbles: true, detail: { text: wocheSatz(tage) } }));
    };
    ebene.addEventListener("click", (e) => {
      if (e.target.closest("[data-sz-fertig]")) return schliessen(true);
      if (e.target.closest("[data-sz-zu]")) return schliessen(false);
      const werk = e.target.closest("[data-sz-werk]");
      if (werk) { werkzeug(werk.dataset.szWerk); return; }
      const schritt = e.target.closest("[data-tag-schritt]");
      if (schritt) { tagNr = (tagNr + Number(schritt.dataset.tagSchritt) + tage.length) % tage.length; zeichnenTag(); return; }
      const wahl = e.target.closest("[data-tag-wahl]");
      if (wahl) { tagNr = Number(wahl.dataset.tagWahl); zeichnenTag(); }
    });
    ebene.addEventListener("pointerdown", (e) => {
      const griff = e.target.closest?.("[data-griff]");
      if (!griff) return;
      zug = { k: Number(griff.dataset.griff) };
      e.preventDefault();
      ebene.setPointerCapture?.(e.pointerId);
      zeichnenTag();
    });
    ebene.addEventListener("pointermove", (e) => {
      if (!zug) return;
      const r = ebene.querySelector("[data-tagspalte]")?.getBoundingClientRect();
      if (!r?.height) return;
      const roh = start + ((e.clientY - r.top) / r.height) * spanne;
      const p = tage[tagNr].punkte;
      const unten = zug.k > 0 ? p[zug.k - 1] + 15 : start;
      const oben = zug.k < p.length - 1 ? p[zug.k + 1] - 15 : ende;
      const m = Math.min(oben, Math.max(unten, Math.round(roh / 15) * 15));
      if (m === p[zug.k]) return;
      p[zug.k] = m;
      tage[tagNr].geaendert = true;
      zeichnenTag();
    });
    const los = () => { if (zug) { zug = null; zeichnenTag(); } };
    ebene.addEventListener("pointerup", los);
    ebene.addEventListener("pointercancel", los);
  }

  // Clara hat per Stimme einen Tag geaendert: genau der kommt nach vorne (einmal je Vorschau).
  const fokusId = String(card?.fokusId || "");
  if (Number.isInteger(card?.fokus) && card.fokus >= 0 && card.fokus < tage.length && fokusId && !_szErledigt.has(fokusId)) {
    _szErledigt.add(fokusId);
    vordergrund(card.fokus);
  } else if (document.getElementById("sz-vordergrund") && fokusId === "" && !_szErledigt.has(`neu:${card?.title}:${stand()}`)) {
    // Neue Vorschau ohne Fokus (mehrere Tage geaendert) bei offener Tagesansicht: Ansicht mit neuem Stand neu oeffnen.
    _szErledigt.add(`neu:${card?.title}:${stand()}`);
    const offen = Number(document.getElementById("sz-vordergrund")?.dataset?.tag || 0);
    vordergrund(offen);
  }
}

// ── Einrichtungs-Cockpit (Michael 04.12.2026: "Einstellungen Punkt fuer Punkt, 10 mal cooler") ──
// Fortschrittsring, Gruppen wie im Pickadoc-Menue, jeder Punkt eine leuchtende Kachel. Antippen schickt den
// Satz des Punktes an Clara ("clara-sagen"), sie macht genau dort weiter.
function ecStil() {
  if (document.getElementById("ec-stil")) return;
  const st = document.createElement("style");
  st.id = "ec-stil";
  st.textContent = `
    @keyframes ec-puls { 0%,100% { box-shadow: 0 0 0 0 rgba(255,79,154,.6); } 60% { box-shadow: 0 0 0 7px rgba(255,79,154,0); } }
    @keyframes ec-glanz { from { background-position: 200% 0; } to { background-position: -200% 0; } }
    @keyframes ec-tipp { 0% { transform: scale(1); } 40% { transform: scale(.96); } 100% { transform: scale(1); } }
    .ec { font-family: Inter, system-ui, sans-serif; color: #fff; }
    .ec-kopf { display: flex; align-items: center; gap: 14px; margin: 2px 0 12px; }
    .ec-ring { position: relative; width: 84px; height: 84px; flex: none; }
    .ec-ring b { position: absolute; inset: 0; display: grid; place-items: center; font: 800 22px Sora, Inter, system-ui, sans-serif; letter-spacing: -.03em; }
    .ec-ring b small { display: block; font: 700 9px system-ui, sans-serif; letter-spacing: .14em; color: rgba(231,237,246,.55); text-align: center; margin-top: -2px; }
    .ec-zahl { font: 700 12px 'JetBrains Mono', ui-monospace, monospace; color: rgba(231,237,246,.6); }
    .ec-naechst { margin-top: 4px; font: 800 16px Sora, Inter, system-ui, sans-serif; letter-spacing: -.01em; }
    .ec-naechst span { background: linear-gradient(90deg,#ff4f9a,#cfa3ff,#ff4f9a); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: ec-glanz 4s linear infinite; }
    .ec-gruppe { margin-top: 12px; }
    .ec-gruppe h4 { display: flex; align-items: center; gap: 8px; margin: 0 0 7px; font: 800 10px system-ui, sans-serif; letter-spacing: .16em; text-transform: uppercase; color: #cfa3ff; }
    .ec-gruppe h4::after { content: ""; flex: 1; height: 1px; background: linear-gradient(90deg, rgba(207,163,255,.45), transparent); }
    .ec-gruppe h4 i { font-style: normal; color: rgba(231,237,246,.45); letter-spacing: .06em; }
    .ec-gruppe.ist-optional h4 { color: rgba(231,237,246,.55); }
    .ec-gruppe.ist-optional .ec-kachel:not(.ist-ok) .ec-punkt { border-style: dashed; }
    .ec-kacheln { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
    .ec-kachel { position: relative; display: flex; gap: 9px; align-items: flex-start; text-align: left; padding: 10px 10px; border-radius: 14px; cursor: pointer;
      background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.09); color: #fff; font: inherit; min-width: 0; }
    .ec-kachel:active, .ec-kachel.tipp { animation: ec-tipp .3s ease; }
    .ec-kachel.ist-ok { background: linear-gradient(160deg, rgba(46,230,200,.09), rgba(255,255,255,.03)); border-color: rgba(46,230,200,.22); }
    .ec-kachel.ist-naechst { border: 1px solid transparent; background:
      linear-gradient(#141226,#141226) padding-box, linear-gradient(135deg,#ff4f9a,#cfa3ff) border-box; box-shadow: 0 0 24px -6px rgba(233,30,99,.7); grid-column: 1 / -1; }
    .ec-punkt { flex: none; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; margin-top: 1px; font: 900 11px system-ui, sans-serif; }
    .ist-ok .ec-punkt { background: #2ee6c8; color: #062a24; box-shadow: 0 0 12px rgba(46,230,200,.7); }
    .ec-kachel:not(.ist-ok) .ec-punkt { border: 2px solid #ff4f9a; }
    .ec-kachel:not(.ist-ok) .ec-punkt::after { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #ff4f9a; }
    .ist-naechst .ec-punkt { animation: ec-puls 1.8s ease-out infinite; }
    .ec-text { min-width: 0; }
    .ec-text b { display: block; font: 800 13.5px Inter, system-ui, sans-serif; letter-spacing: -.01em; }
    .ec-text small { display: block; margin-top: 2px; font-size: 11.5px; line-height: 1.3; color: rgba(231,237,246,.6); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ist-naechst .ec-text small { white-space: normal; }
    .ec-los { margin-left: auto; align-self: center; flex: none; padding: 6px 12px; border-radius: 999px; font: 800 12px system-ui, sans-serif;
      background: linear-gradient(135deg,#ff4f9a,#e91e63); box-shadow: 0 6px 16px -6px rgba(233,30,99,.9); }
  `;
  document.head.appendChild(st);
}

function mountEinrichtung(host, card) {
  ecStil();
  const gruppen = (Array.isArray(card?.gruppen) ? card.gruppen : []).map((g) => ({
    titel: String(g?.titel || ""), optional: g?.optional === true, punkte: (Array.isArray(g?.punkte) ? g.punkte : []).slice(0, 12),
  }));
  // Zusatzmodule (optional) zeigen nur ihren Stand und zaehlen nicht zum Ring.
  const alle = gruppen.filter((g) => !g.optional).flatMap((g) => g.punkte);
  const gesamt = alle.length || 1;
  const erledigt = alle.filter((p) => p?.erledigt === true).length;
  const anteil = erledigt / gesamt;
  const naechster = String(card?.naechster || "");
  const umfang = 2 * Math.PI * 36;
  const ringId = `ec-v-${Math.random().toString(36).slice(2, 7)}`;
  const kachel = (p) => {
    const ok = p?.erledigt === true, vorn = !ok && String(p?.punkt) === naechster;
    return `<button type="button" class="ec-kachel${ok ? " ist-ok" : ""}${vorn ? " ist-naechst" : ""}" data-ec-sagen="${escapeHtml(String(p?.sagen || ""))}">
      <span class="ec-punkt">${ok ? "✓" : ""}</span>
      <span class="ec-text"><b>${escapeHtml(String(p?.titel || ""))}</b><small>${escapeHtml(String(p?.wert || ""))}</small></span>
      ${vorn ? `<span class="ec-los">Los</span>` : ""}
    </button>`;
  };
  host.innerHTML = `<div class="ec">
    <div class="ec-kopf">
      <div class="ec-ring">
        <svg viewBox="0 0 84 84" width="84" height="84" aria-hidden="true">
          <defs><linearGradient id="${ringId}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4f9a"/><stop offset="1" stop-color="#cfa3ff"/></linearGradient></defs>
          <circle cx="42" cy="42" r="36" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="8"/>
          <circle cx="42" cy="42" r="36" fill="none" stroke="url(#${ringId})" stroke-width="8" stroke-linecap="round"
            stroke-dasharray="${(umfang * anteil).toFixed(1)} ${umfang.toFixed(1)}" transform="rotate(-90 42 42)"
            style="filter:drop-shadow(0 0 6px rgba(255,79,154,.8));transition:stroke-dasharray .8s cubic-bezier(.2,.9,.3,1)"/>
        </svg>
        <b><span>${Math.round(anteil * 100)}%<small>FERTIG</small></span></b>
      </div>
      <div>
        <div class="ec-zahl">${erledigt} von ${alle.length} Punkten</div>
        <div class="ec-naechst">${naechster ? `Als Nächstes: <span>${escapeHtml(String(alle.find((p) => String(p?.punkt) === naechster)?.titel || ""))}</span>` : "<span>Alles eingerichtet</span>"}</div>
      </div>
    </div>
    ${gruppen.map((g) => `<div class="ec-gruppe${g.optional ? " ist-optional" : ""}">
      <h4>${escapeHtml(g.titel)} <i>${g.optional ? "optional" : `${g.punkte.filter((p) => p?.erledigt === true).length}/${g.punkte.length}`}</i></h4>
      <div class="ec-kacheln">${g.punkte.map(kachel).join("")}</div>
    </div>`).join("")}
  </div>`;
  for (const art of ["touchstart", "touchend"]) {
    host.addEventListener(art, (e) => { if (e.target.closest?.("[data-ec-sagen]")) e.stopPropagation(); }, { passive: true });
  }
  host.addEventListener("click", (e) => {
    const k = e.target.closest?.("[data-ec-sagen]");
    if (!k) return;
    e.stopPropagation();
    const text = k.dataset.ecSagen;
    if (!text) return;
    k.classList.remove("tipp"); void k.offsetWidth; k.classList.add("tipp");
    host.dispatchEvent(new CustomEvent("clara-sagen", { bubbles: true, detail: { text } }));
  });
}

// ── Formular-Karte (Einrichtung, z. B. Praxisdaten): Felder mit Stand, antippen und eintippen ──
// Eingetipptes geht als Satz an Clara (card.satz mit {label}/{wert}); sie macht daraus die neue Vorschau.
function fmStil() {
  if (document.getElementById("fm-stil")) return;
  const st = document.createElement("style");
  st.id = "fm-stil";
  st.textContent = `
    @keyframes fm-rein { from { opacity: 0; transform: translateX(-6px); } to { opacity: 1; transform: none; } }
    .fm { font-family: Inter, system-ui, sans-serif; color: #fff; }
    .fm-kopf { position: relative; padding: 14px 14px 12px; margin-bottom: 8px; border-radius: 16px; overflow: hidden;
      background: radial-gradient(120% 140% at 0% 0%, rgba(255,79,154,.28), transparent 55%), radial-gradient(120% 140% at 100% 100%, rgba(207,163,255,.22), transparent 55%), rgba(255,255,255,.04);
      border: 1px solid rgba(255,255,255,.1); }
    .fm-kopf b { display: block; font: 800 20px Sora, Inter, system-ui, sans-serif; letter-spacing: -.02em; }
    .fm-kopf small { display: block; margin-top: 3px; font: 600 12px 'JetBrains Mono', ui-monospace, monospace; color: rgba(231,237,246,.6); }
    .fm-zeile { display: block; width: 100%; box-sizing: border-box; text-align: left; margin-top: 6px; padding: 9px 12px; border-radius: 12px; cursor: pointer; font: inherit; color: #fff;
      background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.08); }
    .fm-zeile.ist-neu { border-color: rgba(255,79,154,.6); background: linear-gradient(90deg, rgba(255,79,154,.16), rgba(255,255,255,.03)); box-shadow: 0 0 18px -6px rgba(233,30,99,.8); animation: fm-rein .35s ease; }
    .fm-zeile.ist-fehlt { border-style: dashed; border-color: rgba(255,79,154,.45); background: transparent; }
    .fm-label { display: flex; align-items: center; gap: 6px; font: 800 9.5px system-ui, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: rgba(207,163,255,.85); }
    .fm-chip { padding: 1px 6px; border-radius: 999px; font-size: 8.5px; letter-spacing: .1em; background: #ff4f9a; color: #fff; }
    .fm-wert { display: block; margin-top: 2px; font: 700 15px Inter, system-ui, sans-serif; overflow-wrap: anywhere; }
    .ist-fehlt .fm-wert { color: rgba(255,157,184,.85); font-weight: 600; font-size: 13px; }
    .fm-alt { display: block; font-size: 11.5px; color: rgba(231,237,246,.45); text-decoration: line-through; }
    .fm-ein { display: flex; gap: 6px; margin-top: 6px; }
    .fm-ein input { flex: 1; min-width: 0; height: 40px; box-sizing: border-box; padding: 0 12px; border-radius: 10px; border: 1px solid rgba(255,79,154,.6);
      background: rgba(6,10,20,.85); color: #fff; font: 600 16px Inter, system-ui, sans-serif; outline: none; box-shadow: 0 0 0 3px rgba(255,79,154,.18); }
    .fm-ein button { flex: none; width: 44px; height: 40px; border: none; border-radius: 10px; color: #fff; font: 800 16px system-ui, sans-serif;
      background: linear-gradient(135deg,#ff4f9a,#e91e63); }
  `;
  document.head.appendChild(st);
}

const FM_TASTATUR = { phoneNumber: ["tel", "tel"], email: ["email", "email"], postalCode: ["text", "numeric"] };

function mountFormular(host, card) {
  fmStil();
  const felder = (Array.isArray(card?.felder) ? card.felder : []).slice(0, 16);
  const satz = String(card?.satz || "");
  const bearbeitbar = card?.bearbeitbar === true && !!satz;
  const ort = felder.filter((f) => ["street", "postalCode", "city"].includes(f?.key) && f?.wert).map((f) => f.wert);
  const zeile = (f, i) => {
    const st = ["neu", "fehlt"].includes(f?.status) ? f.status : "ok";
    return `<button type="button" class="fm-zeile ist-${st}" data-fm="${i}">
      <span class="fm-label">${escapeHtml(String(f?.label || ""))}${st === "neu" ? '<span class="fm-chip">NEU</span>' : ""}</span>
      ${f?.vorher ? `<span class="fm-alt">${escapeHtml(String(f.vorher))}</span>` : ""}
      <span class="fm-wert">${st === "fehlt" ? (bearbeitbar ? "fehlt · antippen oder Clara sagen" : "fehlt") : escapeHtml(String(f?.wert || ""))}</span>
    </button>`;
  };
  host.innerHTML = `<div class="fm">
    <div class="fm-kopf"><b>${escapeHtml(String(card?.heading || card?.title || ""))}</b>${ort.length ? `<small>${escapeHtml(ort.join(" · "))}</small>` : ""}</div>
    ${felder.map(zeile).join("")}
  </div>`;
  if (!bearbeitbar) return;
  for (const art of ["touchstart", "touchend"]) {
    host.addEventListener(art, (e) => { if (e.target.closest?.("[data-fm], .fm-ein")) e.stopPropagation(); }, { passive: true });
  }
  host.addEventListener("click", (e) => {
    if (e.target.closest?.(".fm-ein")) { e.stopPropagation(); return; }
    const z = e.target.closest?.("[data-fm]");
    if (!z) return;
    e.stopPropagation();
    host.querySelector(".fm-ein")?.remove();
    const f = felder[Number(z.dataset.fm)];
    if (!f) return;
    const [typ, modus] = FM_TASTATUR[f.key] || ["text", "text"];
    const form = document.createElement("form");
    form.className = "fm-ein";
    form.innerHTML = `<input type="${typ}" inputmode="${modus}" autocomplete="off" aria-label="${escapeHtml(String(f.label || ""))}"><button type="submit" aria-label="Übernehmen">✓</button>`;
    z.after(form);
    const feld = form.querySelector("input");
    feld.value = String(f.wert || "");
    feld.focus();
    feld.select?.();
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const wert = feld.value.trim();
      form.remove();
      if (!wert || wert === String(f.wert || "")) return;
      const text = satz.split("{label}").join(String(f.label || "")).split("{wert}").join(wert);
      host.dispatchEvent(new CustomEvent("clara-sagen", { bubbles: true, detail: { text } }));
      z.classList.add("ist-neu");
      z.querySelector(".fm-wert").textContent = `${wert} · an Clara`;
    });
  });
}

// ── Auswahl-Karte (Einrichtung): Kacheln antippen; einfach = sofort an Clara, mehrfach = waehlen und Fertig ──
function awStil() {
  if (document.getElementById("aw-stil")) return;
  const st = document.createElement("style");
  st.id = "aw-stil";
  st.textContent = `
    .aw { font-family: Inter, system-ui, sans-serif; color: #fff; }
    .aw-frage { margin: 2px 0 10px; font: 800 16px Sora, Inter, system-ui, sans-serif; letter-spacing: -.01em; }
    .aw-kacheln { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 7px; }
    .aw-kachel { position: relative; min-height: 50px; padding: 10px 12px 10px 34px; text-align: left; border-radius: 13px; cursor: pointer; font: 700 13px Inter, system-ui, sans-serif; color: #fff;
      background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.1); transition: transform .12s ease, background .15s ease, border-color .15s ease, box-shadow .15s ease; }
    .aw-kachel:active { transform: scale(.97); }
    .aw-kachel::before { content: ""; position: absolute; left: 11px; top: 50%; width: 14px; height: 14px; margin-top: -7px; border-radius: 50%; border: 2px solid rgba(255,79,154,.7); box-sizing: border-box; }
    .aw-kachel.an { border-color: transparent; background: linear-gradient(#1b1430,#1b1430) padding-box, linear-gradient(135deg,#ff4f9a,#cfa3ff) border-box; box-shadow: 0 0 20px -6px rgba(233,30,99,.8); }
    .aw-kachel.an::before { border: none; background: #ff4f9a; box-shadow: 0 0 10px #ff4f9a; }
    .aw-kachel small { display: block; margin-top: 2px; font-weight: 600; font-size: 11px; color: #ff9db8; }
    .aw-fertig { width: 100%; height: 48px; margin-top: 10px; border: none; border-radius: 14px; color: #fff; font: 800 15px system-ui, sans-serif; cursor: pointer;
      background: linear-gradient(135deg,#ff4f9a,#e91e63); box-shadow: 0 10px 24px -8px rgba(233,30,99,.8); }
    .aw-alle { margin: -2px 0 9px; padding: 7px 14px; border-radius: 999px; border: 1px solid rgba(207,163,255,.45); background: rgba(207,163,255,.08); color: #cfa3ff; font: 800 12px system-ui, sans-serif; letter-spacing: .04em; cursor: pointer; }
    .aw-fertig:disabled { opacity: .45; box-shadow: none; }
  `;
  document.head.appendChild(st);
}

function listeSatz(teile) {
  if (teile.length < 2) return teile.join("");
  return `${teile.slice(0, -1).join(", ")} und ${teile[teile.length - 1]}`;
}

function mountAuswahl(host, card) {
  awStil();
  const optionen = (Array.isArray(card?.optionen) ? card.optionen : []).slice(0, 80).map((o) => ({
    text: String(o?.text || ""), unter: String(o?.unter || ""), an: o?.gewaehlt === true,
  })).filter((o) => o.text);
  const mehrfach = card?.mehrfach === true;
  const satz = String(card?.satz || "");
  const vorher = optionen.map((o) => o.an).join(",");
  const zeichnen = () => {
    const geaendert = optionen.map((o) => o.an).join(",") !== vorher;
    host.innerHTML = `<div class="aw">
      ${card?.heading ? `<div class="aw-frage">${escapeHtml(String(card.heading))}</div>` : ""}
      ${mehrfach && card?.alleKnopf === true && optionen.length > 3 ? `<button type="button" class="aw-alle" data-aw-alle>${optionen.every((o) => o.an) ? "Keine" : "Alle"} wählen</button>` : ""}
      <div class="aw-kacheln">${optionen.map((o, i) => `<button type="button" class="aw-kachel${o.an ? " an" : ""}" data-aw="${i}">${escapeHtml(o.text)}${o.unter ? `<small>${escapeHtml(o.unter)}</small>` : ""}</button>`).join("")}</div>
      ${mehrfach && satz && optionen.length ? `<button type="button" class="aw-fertig" data-aw-fertig ${geaendert ? "" : "disabled"}>Fertig · ${optionen.filter((o) => o.an).length} gewählt</button>` : ""}
    </div>`;
  };
  zeichnen();
  if (!satz) return;
  for (const art of ["touchstart", "touchend"]) {
    host.addEventListener(art, (e) => { if (e.target.closest?.("[data-aw], [data-aw-fertig], [data-aw-alle]")) e.stopPropagation(); }, { passive: true });
  }
  host.addEventListener("click", (e) => {
    const fertig = e.target.closest?.("[data-aw-fertig]");
    const k = e.target.closest?.("[data-aw]");
    if (e.target.closest?.("[data-aw-alle]")) {
      e.stopPropagation();
      const an = !optionen.every((o) => o.an);
      optionen.forEach((o) => { o.an = an; });
      zeichnen();
      return;
    }
    if (!fertig && !k) return;
    e.stopPropagation();
    if (fertig) {
      const liste = optionen.filter((o) => o.an).map((o) => o.text);
      const text = liste.length ? satz.split("{liste}").join(listeSatz(liste)) : satz.split("{liste}").join("keine");
      host.dispatchEvent(new CustomEvent("clara-sagen", { bubbles: true, detail: { text } }));
      fertig.disabled = true;
      fertig.textContent = "An Clara geschickt";
      return;
    }
    const o = optionen[Number(k.dataset.aw)];
    if (!o) return;
    if (mehrfach) { o.an = !o.an; zeichnen(); return; }
    optionen.forEach((x) => { x.an = x === o; });
    zeichnen();
    host.dispatchEvent(new CustomEvent("clara-sagen", { bubbles: true, detail: { text: satz.split("{wahl}").join(o.text) } }));
  });
}

// ── Team-Karte (Einrichtung): Mitarbeiter als Kacheln, die neue Person leuchtet, Fehlendes gestrichelt ──
function tmStil() {
  if (document.getElementById("tm-stil")) return;
  const st = document.createElement("style");
  st.id = "tm-stil";
  st.textContent = `
    @keyframes tm-auf { from { opacity: 0; transform: translateY(8px) scale(.97); } to { opacity: 1; transform: none; } }
    .tm { font-family: Inter, system-ui, sans-serif; color: #fff; }
    .tm-neu { position: relative; display: flex; gap: 12px; align-items: center; padding: 12px; margin-bottom: 10px; border-radius: 16px; animation: tm-auf .35s ease;
      border: 1px solid transparent; background: linear-gradient(#171328,#171328) padding-box, linear-gradient(135deg,#ff4f9a,#cfa3ff) border-box; box-shadow: 0 0 26px -8px rgba(233,30,99,.8); }
    .tm-neu.ist-da { background: linear-gradient(#0f1f22,#0f1f22) padding-box, linear-gradient(135deg,#2ee6c8,#cfa3ff) border-box; box-shadow: 0 0 26px -8px rgba(46,230,200,.7); }
    .tm-bild { flex: none; width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; overflow: hidden;
      font: 800 15px Sora, Inter, system-ui, sans-serif; background: linear-gradient(135deg,#ff4f9a,#7c4dff); box-shadow: 0 0 0 2px rgba(255,255,255,.12); }
    .tm-bild img { width: 100%; height: 100%; object-fit: cover; }
    .tm-neu .tm-bild { width: 52px; height: 52px; font-size: 18px; }
    .tm-name { font: 800 15px Inter, system-ui, sans-serif; letter-spacing: -.01em; }
    .tm-neu .tm-name { font-size: 17px; }
    .tm-rolle { font-size: 12px; color: rgba(231,237,246,.6); margin-top: 1px; }
    .tm-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
    .tm-chips span { padding: 2px 8px; border-radius: 999px; font: 700 10.5px system-ui, sans-serif; background: rgba(255,255,255,.08); color: rgba(231,237,246,.85); }
    .tm-chips .fehlt { background: transparent; border: 1px dashed rgba(255,79,154,.7); color: #ff9db8; }
    .tm-chips .an { background: rgba(46,230,200,.15); color: #7ff3de; }
    .tm-marke { position: absolute; top: -8px; right: 12px; padding: 2px 9px; border-radius: 999px; font: 800 9.5px system-ui, sans-serif; letter-spacing: .12em; background: #ff4f9a; }
    .ist-da .tm-marke { background: #2ee6c8; color: #062a24; }
    .tm-liste { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
    .tm-kachel { display: flex; gap: 9px; align-items: center; padding: 9px; border-radius: 13px; background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.08); min-width: 0; }
    .tm-kachel .tm-bild { width: 34px; height: 34px; font-size: 12px; }
    .tm-kachel .tm-name { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tm-kachel > div:last-child { min-width: 0; }
    .tm-plus { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 52px; border-radius: 13px; cursor: pointer; font: 800 13px system-ui, sans-serif; color: #ffd1e4;
      border: 1px dashed rgba(255,79,154,.6); background: rgba(255,79,154,.06); }
  `;
  document.head.appendChild(st);
}

function kuerzel(name) {
  const w = String(name || "").split(" ").filter((x) => x && !x.endsWith("."));
  return ((w[0]?.[0] || "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase() || "?";
}

function mountTeam(host, card) {
  tmStil();
  const leute = (Array.isArray(card?.leute) ? card.leute : []).slice(0, 30);
  const neu = card?.neu && typeof card.neu === "object" ? card.neu : null;
  const bild = (p) => `<span class="tm-bild">${/^https:\/\//.test(String(p?.bild || "")) ? `<img src="${escapeHtml(p.bild)}" alt="">` : escapeHtml(kuerzel(p?.name))}</span>`;
  const neuHtml = neu ? `<div class="tm-neu${neu.angelegt ? " ist-da" : ""}">
      <span class="tm-marke">${neu.angelegt ? "ANGELEGT" : "NEU"}</span>
      ${bild(neu)}
      <div>
        <div class="tm-name">${escapeHtml(String(neu.name || ""))}</div>
        <div class="tm-rolle">${escapeHtml(String(neu.rolle || ""))}</div>
        <div class="tm-chips">
          ${(Array.isArray(neu.fehlt) ? neu.fehlt : []).map((f) => `<span class="fehlt">${escapeHtml(String(f))} fehlt</span>`).join("")}
          ${neu.kalender ? '<span class="an">eigener Kalender</span>' : ""}
          ${neu.email ? `<span class="an">Zugang ${escapeHtml(String(neu.email))}</span>` : '<span>ohne Zugang</span>'}
          ${neu.admin ? '<span class="an">Admin</span>' : ""}
        </div>
      </div>
    </div>` : "";
  host.innerHTML = `<div class="tm">${neuHtml}
    <div class="tm-liste">
      ${leute.map((p) => `<div class="tm-kachel">${bild(p)}<div><div class="tm-name">${escapeHtml(String(p?.name || ""))}</div><div class="tm-rolle">${escapeHtml(String(p?.rolle || ""))}${p?.admin ? " · Admin" : ""}</div></div></div>`).join("")}
      ${!neu && card?.neuSatz ? `<button type="button" class="tm-plus" data-tm-plus>＋ Mitarbeiter</button>` : ""}
    </div>
  </div>`;
  host.addEventListener("click", (e) => {
    if (!e.target.closest?.("[data-tm-plus]")) return;
    e.stopPropagation();
    host.dispatchEvent(new CustomEvent("clara-sagen", { bubbles: true, detail: { text: String(card.neuSatz) } }));
  });
}

// ── Besuchsgruende (Einrichtung): Schalter online buchbar und Minuten zum Antippen ──
function bgStil() {
  if (document.getElementById("bg-stil")) return;
  const st = document.createElement("style");
  st.id = "bg-stil";
  st.textContent = `
    .bg { font-family: Inter, system-ui, sans-serif; color: #fff; }
    .bg-kopf { display: flex; align-items: baseline; gap: 8px; margin-bottom: 6px; }
    .bg-kopf b { font: 800 30px Sora, Inter, system-ui, sans-serif; letter-spacing: -.03em; background: linear-gradient(90deg,#ff4f9a,#cfa3ff); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .bg-kopf span { font-size: 13px; color: rgba(231,237,246,.65); }
    .bg-balken { height: 6px; border-radius: 6px; background: rgba(255,255,255,.08); overflow: hidden; margin-bottom: 10px; }
    .bg-balken i { display: block; height: 100%; border-radius: 6px; background: linear-gradient(90deg,#ff4f9a,#cfa3ff); box-shadow: 0 0 12px rgba(255,79,154,.8); transition: width .5s ease; }
    .bg-zeile { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; margin-top: 5px; border-radius: 12px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.07); }
    .bg-zeile.neu { border-color: rgba(255,79,154,.6); box-shadow: 0 0 16px -6px rgba(233,30,99,.8); }
    .bg-name { flex: 1; min-width: 0; font: 700 13px Inter, system-ui, sans-serif; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bg-aus .bg-name { color: rgba(231,237,246,.5); }
    .bg-min { flex: none; padding: 4px 9px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.05); color: #fff; font: 700 11.5px 'JetBrains Mono', ui-monospace, monospace; cursor: pointer; }
    .bg-min.neu { border-color: #ff4f9a; color: #ffd1e4; }
    .bg-min s { color: rgba(231,237,246,.4); margin-right: 4px; }
    .bg-schalter { flex: none; position: relative; width: 42px; height: 24px; border-radius: 999px; border: none; cursor: pointer; background: rgba(255,255,255,.14); transition: background .2s ease; }
    .bg-schalter::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .2s ease; }
    .bg-schalter.an { background: linear-gradient(135deg,#ff4f9a,#e91e63); box-shadow: 0 0 12px rgba(255,79,154,.7); }
    .bg-schalter.an::after { transform: translateX(18px); }
    .bg-minuten { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 5px; padding: 4px 0 2px; }
    .bg-minuten button { padding: 6px 10px; border-radius: 999px; border: 1px solid rgba(255,79,154,.45); background: rgba(255,79,154,.08); color: #ffd1e4; font: 700 12px 'JetBrains Mono', ui-monospace, monospace; }
  `;
  document.head.appendChild(st);
}

function mountBesuchsgruende(host, card) {
  bgStil();
  const gruende = (Array.isArray(card?.gruende) ? card.gruende : []).slice(0, 80);
  const an = gruende.filter((g) => g?.online === true).length;
  const sOnline = String(card?.satzOnline || ""), sDauer = String(card?.satzDauer || "");
  const sende = (vorlage, name, wert) => host.dispatchEvent(new CustomEvent("clara-sagen", { bubbles: true, detail: { text: vorlage.split("{name}").join(name).split("{wert}").join(wert) } }));
  host.innerHTML = `<div class="bg">
    <div class="bg-kopf"><b>${an}/${gruende.length}</b><span>online buchbar</span></div>
    <div class="bg-balken"><i style="width:${gruende.length ? Math.round((an / gruende.length) * 100) : 0}%"></i></div>
    ${gruende.map((g, i) => `<div class="bg-zeile${g?.onlineNeu || g?.dauerNeu ? " neu" : ""}${g?.online ? "" : " bg-aus"}" data-bg="${i}">
      <span class="bg-name">${escapeHtml(String(g?.name || ""))}</span>
      <button type="button" class="bg-min${g?.dauerNeu ? " neu" : ""}" data-bg-min>${g?.dauerNeu ? `<s>${Number(g.dauerVorher) || ""}</s>` : ""}${Number(g?.dauer) || 0} min</button>
      <button type="button" class="bg-schalter${g?.online ? " an" : ""}" data-bg-an aria-label="online buchbar"></button>
    </div>`).join("")}
  </div>`;
  if (!sOnline) return;
  for (const art of ["touchstart", "touchend"]) {
    host.addEventListener(art, (e) => { if (e.target.closest?.("[data-bg]")) e.stopPropagation(); }, { passive: true });
  }
  host.addEventListener("click", (e) => {
    const zeile = e.target.closest?.("[data-bg]");
    if (!zeile) return;
    e.stopPropagation();
    const g = gruende[Number(zeile.dataset.bg)];
    if (!g) return;
    const wahl = e.target.closest?.("[data-bg-wahl]");
    if (wahl) { wahl.parentElement.remove(); sende(sDauer, g.name, wahl.dataset.bgWahl); zeile.querySelector("[data-bg-min]").textContent = `${wahl.dataset.bgWahl} min`; zeile.classList.add("neu"); return; }
    if (e.target.closest?.("[data-bg-an]")) {
      const schalter = e.target.closest("[data-bg-an]");
      const neu = !schalter.classList.contains("an");
      schalter.classList.toggle("an", neu);
      zeile.classList.toggle("bg-aus", !neu);
      zeile.classList.add("neu");
      sende(sOnline, g.name, neu ? "ja" : "nein");
      return;
    }
    if (e.target.closest?.("[data-bg-min]")) {
      host.querySelectorAll(".bg-minuten").forEach((x) => x.remove());
      const leiste = document.createElement("div");
      leiste.className = "bg-minuten";
      leiste.innerHTML = [10, 15, 20, 30, 45, 60, 90].map((m) => `<button type="button" data-bg-wahl="${m}">${m}</button>`).join("");
      zeile.appendChild(leiste);
    }
  });
}

// ── Benachrichtigungen (Einrichtung): der Weg des Patienten als leuchtende Zeitleiste ──
function bnStil() {
  if (document.getElementById("bn-stil")) return;
  const st = document.createElement("style");
  st.id = "bn-stil";
  st.textContent = `
    .bn { font-family: Inter, system-ui, sans-serif; color: #fff; }
    .bn-sms { display: flex; gap: 10px; align-items: flex-start; padding: 12px; margin-bottom: 12px; border-radius: 16px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.09); }
    .bn-sms.neu { border-color: rgba(255,79,154,.6); box-shadow: 0 0 18px -6px rgba(233,30,99,.8); }
    .bn-sms-ic { flex: none; width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: linear-gradient(135deg,#2ee6c8,#0a84c6); font: 800 13px system-ui, sans-serif; color: #062a24; }
    .bn-sms b { display: block; font: 800 13px Inter, system-ui, sans-serif; }
    .bn-sms b span { font: 600 10px 'JetBrains Mono', ui-monospace, monospace; color: rgba(231,237,246,.45); margin-left: 6px; }
    .bn-blase { margin-top: 5px; padding: 8px 11px; border-radius: 4px 14px 14px 14px; background: rgba(255,255,255,.09); font-size: 12.5px; line-height: 1.4; color: rgba(231,237,246,.9); }
    .bn-weg { position: relative; padding-left: 4px; }
    .bn-weg::before { content: ""; position: absolute; left: 15px; top: 14px; bottom: 14px; width: 2px; border-radius: 2px; background: linear-gradient(180deg,#ff4f9a,#cfa3ff 50%,#2ee6c8); opacity: .55; }
    .bn-punkt { position: relative; display: flex; align-items: center; gap: 12px; padding: 7px 0; }
    .bn-knoten { position: relative; z-index: 1; flex: none; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; background: #0b1020; border: 2px solid rgba(255,255,255,.25); }
    .bn-punkt.an .bn-knoten { border-color: #ff4f9a; box-shadow: 0 0 12px rgba(255,79,154,.8); }
    .bn-punkt.an .bn-knoten::after { content: ""; width: 9px; height: 9px; border-radius: 50%; background: #ff4f9a; }
    .bn-punkt.fest .bn-knoten { width: 30px; height: 30px; margin-left: -3px; border: none; background: linear-gradient(135deg,#ff4f9a,#7c4dff); box-shadow: 0 0 18px rgba(124,77,255,.8); font-size: 14px; }
    .bn-punkt.fest .bn-knoten::after { display: none; }
    .bn-text { flex: 1; min-width: 0; }
    .bn-text b { display: block; font: 800 13.5px Inter, system-ui, sans-serif; }
    .bn-punkt:not(.an):not(.fest) .bn-text b { color: rgba(231,237,246,.45); }
    .bn-text small { display: block; font-size: 11.5px; color: rgba(231,237,246,.55); }
    .bn-punkt.neu .bn-text b::after { content: "NEU"; margin-left: 6px; padding: 1px 6px; border-radius: 999px; font: 800 8.5px system-ui, sans-serif; letter-spacing: .1em; background: #ff4f9a; vertical-align: 2px; }
    .bn-h { flex: none; padding: 4px 9px; border-radius: 999px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.05); color: #fff; font: 700 11.5px 'JetBrains Mono', ui-monospace, monospace; }
    .bn-h.neu { border-color: #ff4f9a; color: #ffd1e4; }
    .bn-wahl { display: flex; flex-wrap: wrap; gap: 5px; margin: 0 0 6px 40px; }
    .bn-wahl button { padding: 6px 10px; border-radius: 999px; border: 1px solid rgba(255,79,154,.45); background: rgba(255,79,154,.08); color: #ffd1e4; font: 700 12px 'JetBrains Mono', ui-monospace, monospace; }
  `;
  document.head.appendChild(st);
}

function mountBenachrichtigungen(host, card) {
  bgStil();
  bnStil();
  const weg = (Array.isArray(card?.weg) ? card.weg : []).slice(0, 12);
  const stunden = (Array.isArray(card?.stunden) ? card.stunden : []).map(Number).filter((x) => x > 0);
  const abs = card?.absender || {};
  const sAn = String(card?.satzAn || ""), sH = String(card?.satzStunden || "");
  const sende = (vorlage, titel, wert) => host.dispatchEvent(new CustomEvent("clara-sagen", { bubbles: true, detail: { text: vorlage.split("{titel}").join(titel).split("{wert}").join(wert) } }));
  host.innerHTML = `<div class="bn">
    <div class="bn-sms${abs.neu ? " neu" : ""}">
      <span class="bn-sms-ic">SMS</span>
      <div style="min-width:0;flex:1">
        <b>${abs.an && abs.name ? escapeHtml(String(abs.name)) : "Standard-Absender"}<span>${abs.an ? "eigener Absender" : ""}</span></b>
        <div class="bn-blase">Beispiel: Erinnerung an Ihren Termin${card?.praxis ? ` bei ${escapeHtml(String(card.praxis))}` : ""}.</div>
      </div>
    </div>
    <div class="bn-weg">${weg.map((w, i) => `<div class="bn-punkt${w?.an ? " an" : ""}${w?.fest ? " fest" : ""}${w?.neu ? " neu" : ""}" data-bn="${i}">
      <span class="bn-knoten">${w?.fest ? "📅" : ""}</span>
      <span class="bn-text"><b>${escapeHtml(String(w?.titel || ""))}</b>${w?.wann ? `<small>${escapeHtml(String(w.wann))}</small>` : ""}</span>
      ${w?.stunden && w?.an ? `<button type="button" class="bn-h${w?.stundenNeu ? " neu" : ""}" data-bn-h>${Number(w.stunden)} h</button>` : ""}
      ${w?.fest ? "" : `<button type="button" class="bg-schalter${w?.an ? " an" : ""}" data-bn-an aria-label="${escapeHtml(String(w?.titel || ""))}"></button>`}
    </div>`).join("")}</div>
  </div>`;
  if (!sAn) return;
  for (const art of ["touchstart", "touchend"]) {
    host.addEventListener(art, (e) => { if (e.target.closest?.("[data-bn], .bn-wahl")) e.stopPropagation(); }, { passive: true });
  }
  host.addEventListener("click", (e) => {
    const wahl = e.target.closest?.("[data-bn-wahl]");
    if (wahl) {
      e.stopPropagation();
      const fuer = wahl.parentElement.dataset.fuer;
      const w = weg[Number(fuer)];
      wahl.parentElement.remove();
      if (w) {
        sende(sH, w.titel, wahl.dataset.bnWahl);
        const knopf = host.querySelector(`[data-bn="${fuer}"] [data-bn-h]`);
        if (knopf) { knopf.textContent = `${wahl.dataset.bnWahl} h`; knopf.classList.add("neu"); }
      }
      return;
    }
    const zeile = e.target.closest?.("[data-bn]");
    if (!zeile) return;
    e.stopPropagation();
    const i = Number(zeile.dataset.bn), w = weg[i];
    if (!w || w.fest) return;
    if (e.target.closest?.("[data-bn-h]")) {
      host.querySelectorAll(".bn-wahl").forEach((x) => x.remove());
      const leiste = document.createElement("div");
      leiste.className = "bn-wahl";
      leiste.dataset.fuer = String(i);
      leiste.innerHTML = stunden.map((h) => `<button type="button" data-bn-wahl="${h}">${h} h</button>`).join("");
      zeile.after(leiste);
      return;
    }
    const schalter = zeile.querySelector("[data-bn-an]");
    if (!schalter) return;
    const neu = !schalter.classList.contains("an");
    schalter.classList.toggle("an", neu);
    zeile.classList.toggle("an", neu);
    zeile.classList.add("neu");
    sende(sAn, w.titel, neu ? "an" : "aus");
  });
}

/**
 * Übersichts-Karte im Website-Hero-Design ("Nächster Patient" /
 * "Das Wichtigste") als DOM-Element. Reine Anzeige — AUSSER: Kandidaten-
 * Zeilen einer Anrufliste (kind=recall_kandidaten, Item traegt pid) bekommen
 * eine Muelltonne, wenn onRemoveKandidat verdrahtet ist.
 * @param {object} card  { kind, caseId, tag, title, time, subtitle, heading, items, footer }
 * @param {object} opts  { when, onRemoveKandidat } — Uhrzeit-Label + Tonnen-Handler
 */
export function renderOverviewCard(card, { when = "", onRemoveKandidat = null } = {}) {
  const el = document.createElement("div");
  el.className = "card";
  el.dataset.kind = String(card?.kind || "");

  const mitTonnen = typeof onRemoveKandidat === "function"
    && String(card?.kind) === "recall_kandidaten" && String(card?.caseId || "");
  const items = Array.isArray(card?.items) ? card.items : [];
  const lis = items.map((it, idx) => {
    const level = ["alert", "warn", "info", "ok"].includes(it?.level) ? it.level : "info";
    const iconKey = CARD_ICONS[it?.icon] ? it.icon : LEVEL_FALLBACK_ICON[level];
    const tonne = (mitTonnen && it?.pid)
      ? `<button type="button" class="card-trash" data-pid="${escapeHtml(it.pid)}" data-idx="${idx}" aria-label="Von der Liste nehmen">${TRASH_ICON}</button>`
      : "";
    const href = safeCardHref(it?.href);
    const label = escapeHtml(it?.text || "");
    const extern = /^https?:/i.test(href);
    // Telefonzeile: die ganze Zeile ist der Anruf-Knopf, rechts steht es ausdruecklich dran
    // (Chef 26.11.2026: der Link war da, aber als unterstrichener Text nicht zu erkennen).
    const tel = href.startsWith("tel:");
    const knopf = tel
      ? '<span class="card-call" style="margin-left:auto;flex:none;padding:5px 11px;border-radius:999px;font-size:11.5px;font-weight:800;background:rgba(46,230,200,.18);color:#2ee6c8;border:1px solid rgba(46,230,200,.45);text-decoration:none;white-space:nowrap">Anrufen</span>'
      : "";
    const inner = href
      ? `<a class="card-link${tel ? " is-tel" : ""}" href="${escapeHtml(href)}"${tel ? ' style="text-decoration:none;min-height:34px;font-size:14px;font-weight:700"' : ""}${extern ? ' target="_blank" rel="noopener noreferrer"' : ""}><i>${CARD_ICONS[iconKey]}</i><span>${label}</span>${knopf}</a>`
      : `<i>${CARD_ICONS[iconKey]}</i><span>${label}</span>`;
    return `<li class="is-${level}">${inner}${tonne}</li>`;
  }).join("");

  el.innerHTML = `
    <div class="card-next">
      ${card?.tag ? `<div class="card-tag">${escapeHtml(card.tag)}</div>` : ""}
      <div class="card-name">
        <b>${escapeHtml(card?.title || "")}</b>
        ${card?.time ? `<span class="card-time">${escapeHtml(card.time)}</span>` : ""}
      </div>
      ${card?.subtitle ? `<div class="card-why">${escapeHtml(card.subtitle)}</div>` : ""}
    </div>
    ${lis ? `
    <div class="card-key">
      <div class="card-key-h">${escapeHtml(card?.heading || "Das Wichtigste")}</div>
      <ul>${lis}</ul>
    </div>` : ""}
    ${String(card?.kind) === "benachrichtigungen" && Array.isArray(card?.weg) ? `
    <div class="card-key"><div data-benachrichtigungen></div></div>` : ""}
    ${String(card?.kind) === "besuchsgruende" && Array.isArray(card?.gruende) ? `
    <div class="card-key"><div data-besuchsgruende></div></div>` : ""}
    ${String(card?.kind) === "team" && Array.isArray(card?.leute) ? `
    <div class="card-key"><div data-team></div></div>` : ""}
    ${String(card?.kind) === "auswahl" && Array.isArray(card?.optionen) ? `
    <div class="card-key"><div data-auswahl></div></div>` : ""}
    ${String(card?.kind) === "formular" && Array.isArray(card?.felder) ? `
    <div class="card-key"><div data-formular></div></div>` : ""}
    ${String(card?.kind) === "einrichtung" && Array.isArray(card?.gruppen) ? `
    <div class="card-key"><div data-einrichtung></div></div>` : ""}
    ${String(card?.kind) === "sprechzeiten" && Array.isArray(card?.woche) ? `
    <div class="card-key">
      <div class="card-key-h">${escapeHtml(card?.heading || "Woche")}</div>
      <div data-sprechzeiten-woche></div>
    </div>` : ""}
    ${(card?.footer || when) ? `
    <div class="card-foot">
      <span class="fnote">${escapeHtml(card?.footer || "")}</span>
      <span class="fwhen">${escapeHtml(when)}</span>
    </div>` : ""}
  `;

  const bnHost = el.querySelector("[data-benachrichtigungen]");
  if (bnHost) mountBenachrichtigungen(bnHost, card);
  const bgHost = el.querySelector("[data-besuchsgruende]");
  if (bgHost) mountBesuchsgruende(bgHost, card);
  const tmHost = el.querySelector("[data-team]");
  if (tmHost) mountTeam(tmHost, card);
  const awHost = el.querySelector("[data-auswahl]");
  if (awHost) mountAuswahl(awHost, card);
  const fmHost = el.querySelector("[data-formular]");
  if (fmHost) mountFormular(fmHost, card);
  const ecHost = el.querySelector("[data-einrichtung]");
  if (ecHost) mountEinrichtung(ecHost, card);
  const wocheHost = el.querySelector("[data-sprechzeiten-woche]");
  if (wocheHost) mountSprechzeitenWoche(wocheHost, card);

  // HKP-Karte: Antippen oeffnet die Regler-Ansicht, Befund-Karte das Zahnschema (call.html hoert auf "clara-hkp").
  if ((String(card?.kind) === "hkp" || String(card?.kind) === "befund") && card?.url) {
    el.addEventListener("click", () => {
      el.dispatchEvent(new CustomEvent("clara-hkp", { bubbles: true, detail: card }));
    });
  }

  // E-Mail-Adresse fehlt: Antippen oeffnet das Eingabefenster (call.html hoert auf "clara-email").
  if (String(card?.kind) === "email_eingabe" && card?.caseId) {
    el.addEventListener("click", () => {
      el.dispatchEvent(new CustomEvent("clara-email", { bubbles: true, detail: card }));
    });
  }

  // Foto/Unterschrift der Einrichtung: Antippen oeffnet das Popup wieder (call.html hoert auf "clara-profil").
  if ((String(card?.kind) === "profil_foto" || String(card?.kind) === "unterschrift") && card?.offen !== false) {
    el.addEventListener("click", () => {
      el.dispatchEvent(new CustomEvent("clara-profil", { bubbles: true, detail: card }));
    });
  }

  // Tonnen-Klick: Zeile sofort ausblenden (optimistisch), Handler entscheidet.
  // Meldet der Server einen Fehler, holt der Handler die Zeile zurueck.
  if (mitTonnen) {
    el.addEventListener("click", (e) => {
      const btn = e.target.closest?.(".card-trash");
      if (!btn) return;
      e.stopPropagation();
      const li = btn.closest("li");
      const idx = Number(btn.dataset.idx);
      const it = items[idx] || {};
      if (li) li.classList.add("is-removing");
      btn.disabled = true;
      Promise.resolve(onRemoveKandidat({
        caseId: String(card.caseId || ""),
        patientId: String(btn.dataset.pid || ""),
        name: String(it.name || it.text || ""),
      })).then((ok) => {
        if (ok !== false) { li?.remove(); return; }
        li?.classList.remove("is-removing");
        btn.disabled = false;
      }).catch(() => {
        li?.classList.remove("is-removing");
        btn.disabled = false;
      });
    });
  }
  return el;
}

export function mountClaraChat(root, { onSend, onModeChange, onConnect, onCard } = {}) {
  const els = {
    modeBar: root.querySelector("[data-clara-mode-bar]"),
    btnAudio: root.querySelector("[data-clara-mode-audio]"),
    btnChat: root.querySelector("[data-clara-mode-chat]"),
    audioPane: root.querySelector("[data-clara-audio-pane]"),
    bottomBar: root.querySelector("[data-clara-bottom-bar]"),
    flipLabels: root.querySelector("[data-clara-flip-labels]"),
    chatPane: root.querySelector("[data-clara-chat-pane]"),
    chatScroll: root.querySelector("[data-clara-chat-scroll]"),
    chatMid: root.querySelector("[data-clara-chat-mid]"),
    connectBtn: root.querySelector("[data-clara-chat-connect]"),
    chatOrbWrap: root.querySelector("[data-clara-chat-orb-wrap]"),
    chatStateLabel: root.querySelector("[data-clara-chat-state]"),
    chatInput: root.querySelector("[data-clara-chat-input]"),
    chatSend: root.querySelector("[data-clara-chat-send]"),
    proofStrip: root.querySelector("[data-clara-proof-strip]"),
  };

  let mode = "audio";
  let partialLine = null;
  let assistantBuffer = "";
  let assistantTurnOpen = false;
  let chatVisual = "idle";

  const CHAT_LABELS = {
    idle: "",
    connecting: "Verbinde …",
    listening: "Bereit",
    thinking: "Clara denkt nach …",
    writing: "Clara schreibt …",
  };

  function setMode(next, opts = {}) {
    mode = next === "chat" ? "chat" : "audio";
    root.classList.toggle("clara-mode-audio", mode === "audio");
    root.classList.toggle("clara-mode-chat", mode === "chat");
    els.btnAudio?.classList.toggle("active", mode === "audio");
    els.btnChat?.classList.toggle("active", mode === "chat");
    els.btnAudio?.setAttribute("aria-pressed", mode === "audio" ? "true" : "false");
    els.btnChat?.setAttribute("aria-pressed", mode === "chat" ? "true" : "false");
    els.audioPane?.classList.toggle("hidden", mode === "chat");
    els.bottomBar?.classList.toggle("hidden", mode === "chat");
    els.flipLabels?.classList.toggle("hidden", mode === "chat");
    els.chatPane?.classList.toggle("hidden", mode !== "chat");
    if (mode === "chat" && opts.focus) els.chatInput?.focus();
    onModeChange?.(mode);
  }

  setMode("audio");

  function setConnectVisible(on) {
    els.connectBtn?.classList.toggle("hidden", !on);
    if (on) els.chatOrbWrap?.classList.add("hidden");
  }

  function setChatVisual(next) {
    const state = CHAT_VISUAL_STATES.includes(next) ? next : "idle";
    chatVisual = state;
    CHAT_VISUAL_STATES.forEach((st) => els.chatMid?.classList.remove("chat-st-" + st));
    els.chatMid?.classList.add("chat-st-" + state);
    if (els.chatStateLabel && !els.chatStateLabel.dataset.holdStatus) {
      els.chatStateLabel.textContent = CHAT_LABELS[state] || "";
    }
    const showOrb = state !== "idle";
    els.chatOrbWrap?.classList.toggle("hidden", !showOrb);
    if (showOrb) els.connectBtn?.classList.add("hidden");
  }

  /** Ruf-Name der Praxis in den Chat-Zuständen (Standard "Clara"). */
  function setAssistantName(n) {
    const name = String(n || "").trim() || "Clara";
    CHAT_LABELS.thinking = `${name} denkt nach …`;
    CHAT_LABELS.writing = `${name} schreibt …`;
    if (els.chatStateLabel && !els.chatStateLabel.dataset.holdStatus) {
      els.chatStateLabel.textContent = CHAT_LABELS[chatVisual] || "";
    }
  }

  /** Status-/Fehlertext im Chat sichtbar (unten unter dem Orb). */
  function setStatusLine(text) {
    if (!els.chatStateLabel) return;
    const msg = String(text ?? "").trim();
    if (msg) {
      els.chatStateLabel.dataset.holdStatus = "1";
      els.chatStateLabel.textContent = msg;
      els.chatStateLabel.classList.add("has-status");
    } else {
      delete els.chatStateLabel.dataset.holdStatus;
      els.chatStateLabel.classList.remove("has-status");
      els.chatStateLabel.textContent = CHAT_LABELS[chatVisual] || "";
    }
  }

  els.btnAudio?.addEventListener("click", () => setMode("audio"));
  els.btnChat?.addEventListener("click", () => setMode("chat", { focus: false }));
  els.connectBtn?.addEventListener("click", () => {
    setConnectVisible(false);
    setChatVisual("connecting");
    onConnect?.();
  });

  function scrollChat() {
    if (!els.chatScroll) return;
    els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
  }

  function addBubble(role, text, { partial = false } = {}) {
    if (!els.chatScroll || !text) return;
    const wrap = document.createElement("div");
    wrap.className = `clara-bubble clara-bubble-${role}${partial ? " partial" : ""}`;
    wrap.textContent = text;
    if (partial && partialLine) {
      partialLine.textContent = text;
      partialLine.classList.toggle("hidden", !text);
      scrollChat();
      return;
    }
    if (partial) {
      partialLine = wrap;
      els.chatScroll.appendChild(wrap);
    } else {
      if (partialLine) {
        partialLine.remove();
        partialLine = null;
      }
      els.chatScroll.appendChild(wrap);
    }
    scrollChat();
  }

  /** Übersichts-Karte in den Chat-Verlauf legen (gleiches Hero-Design). */
  function addCard(card) {
    if (!els.chatScroll || !card) return;
    const el = renderOverviewCard(card, {
      when: new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }),
    });
    el.classList.add("is-new");
    els.chatScroll.appendChild(el);
    scrollChat();
  }

  function renderProofCard(proof) {
    const card = document.createElement("div");
    card.className = "clara-proof-card";
    if (proof.kind === "absence") {
      card.innerHTML = `
      <div class="clara-proof-head">✓ ${escapeHtml(proof.title || "Abwesenheit eingetragen")}</div>
      ${proof.dateLabel ? `<div class="clara-proof-line"><span>Tag</span><strong>${escapeHtml(proof.dateLabel)}</strong></div>` : ""}
      ${proof.windowLabel ? `<div class="clara-proof-line"><span>Zeitraum</span><strong>${escapeHtml(proof.windowLabel)}</strong></div>` : ""}
      ${proof.calendarName ? `<div class="clara-proof-line"><span>Bei</span><strong>${escapeHtml(proof.calendarName)}</strong></div>` : ""}
      ${proof.cancelledCount > 0 ? `<div class="clara-proof-line"><span>Absagen</span><strong>${proof.cancelledCount} Termin(e)</strong></div>` : ""}
    `;
    } else {
      const slot = proof.slotLabel || formatSlotDe(proof.slotIso);
      card.innerHTML = `
      <div class="clara-proof-head">✓ ${escapeHtml(proof.title || "Termin eingetragen")}</div>
      ${proof.patient ? `<div class="clara-proof-line"><span>Patient</span><strong>${escapeHtml(proof.patient)}</strong></div>` : ""}
      ${slot ? `<div class="clara-proof-line"><span>Termin</span><strong>${escapeHtml(slot)}</strong></div>` : ""}
      ${proof.calendarName ? `<div class="clara-proof-line"><span>Bei</span><strong>${escapeHtml(proof.calendarName)}</strong></div>` : ""}
      ${proof.visitMotiveName ? `<div class="clara-proof-line"><span>Grund</span><strong>${escapeHtml(proof.visitMotiveName)}</strong></div>` : ""}
    `;
    }
    if (proof.imageUrl) {
      const img = document.createElement("img");
      img.className = "clara-proof-img";
      img.alt = "Terminbeleg";
      img.src = proof.imageUrl;
      img.loading = "lazy";
      card.appendChild(img);
    }
    return card;
  }

  function showProof(proof) {
    const card = renderProofCard(proof);
    els.chatScroll?.appendChild(card.cloneNode(true));
    scrollChat();
    if (els.proofStrip) {
      els.proofStrip.innerHTML = "";
      els.proofStrip.appendChild(card);
      els.proofStrip.classList.remove("hidden");
    }
  }

  function flushAssistantReply() {
    const text = String(assistantBuffer || "").trim();
    assistantBuffer = "";
    assistantTurnOpen = false;
    if (!text) {
      setChatVisual("listening");
      return;
    }
    addBubble("assistant", text);
    setChatVisual("listening");
  }

  async function sendChat() {
    const text = (els.chatInput?.value || "").trim();
    if (!text) return;
    flushAssistantReply();
    els.chatInput.value = "";
    addBubble("user", text);
    await onSend?.(text);
  }

  els.chatSend?.addEventListener("click", sendChat);
  els.chatInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  });

  return {
    setMode,
    getMode: () => mode,
    getChatVisual: () => chatVisual,
    setConnectVisible,
    setChatVisual,
    setStatusLine,
    setAssistantName,
    addBubble,
    addCard,
    showProof,
    handleEvent(obj) {
      if (!obj?.type) return;
      if (obj.type === "assistant_text" && obj.text) {
        // Worker streams cumulative text token-by-token. Buffer until the
        // turn finishes (v3_chat_turn metric or audio_state idle) so the
        // reply appears as one bubble, not letter by letter.
        assistantBuffer = String(obj.text);
        if (!assistantTurnOpen) {
          assistantTurnOpen = true;
          setChatVisual("thinking");
        }
      } else if (obj.type === "metric" && obj.name === "v3_chat_turn") {
        flushAssistantReply();
      } else if (obj.type === "audio_state" && obj.state === "idle" && assistantTurnOpen) {
        flushAssistantReply();
      } else if (obj.type === "final_transcript" && obj.text) {
        addBubble("user", obj.text);
        setChatVisual("thinking");
      } else if (obj.type === "partial_transcript") {
        addBubble("user", obj.text || "…", { partial: true });
      } else if (obj.type === "card" && obj.card) {
        // Übersichts-Karte (Heads-up, Doku-Memo, Tagesplan …): im Chat
        // inline; die Audio-Rückseite bedient der Host über onCard.
        // NICHT flushen — die Karte kommt MITTEN im Turn (nach dem Tool,
        // vor Claras Antwortsatz); der Antwort-Bubble folgt danach.
        if (mode === "chat") addCard(obj.card);
        try { onCard?.(obj.card); } catch { /* Anzeige ist Komfort */ }
      } else if (obj.type === "action_proof") {
        flushAssistantReply();
        showProof(obj);
        if (obj.text) addBubble("assistant", obj.text);
        setChatVisual("listening");
      } else if (obj.type === "error") {
        flushAssistantReply();
        const msg = String(obj.error || "Fehler").trim();
        if (msg) setStatusLine(msg);
        setChatVisual("listening");
      }
    },
  };
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Anruf, Mail und http(s)-Quellen. javascript: und Zugangsdaten bleiben draußen. */
function safeCardHref(h) {
  const s = String(h || "").trim();
  if (/^tel:[+\d]+$/.test(s)) return s;
  if (/^mailto:[^\s<>"]+$/i.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    if (u.username || u.password) return "";
    return u.href;
  } catch {
    return "";
  }
}
