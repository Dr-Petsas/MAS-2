/**
 * Bestätigung nach der Finger-Unterschrift auf dem Flipscreen (Michael 06.12.2026: "es fehlt noch eine Bestätigung der
 * Bestellung sowohl im Gespräch als auch auf dem Flipscreen ... eine Animation wie auf der Homepage, wenn jemand ins
 * Team kommt, aber im Flipscreen-Design").
 *
 * Vorbild ist die Team-Grafik der Homepage (Clara in der Mitte, die Kolleginnen im Kreis, Farben von dort): die neue
 * Kollegin fliegt auf ihren Platz im Kreis, Clara verbindet sich mit ihr, ein Haken bestätigt es.
 * Was gezeigt wird, kommt von MAS (kolleginnen.js feierAus): { art, probe, neu: [{id,name,rolle}], team: [{id,name}] }
 * oder { art: "credits", probe, credits }. Im Probelauf steht das groß dabei: dann ist nichts freigeschaltet.
 */

// Farben wie auf der Homepage (net-crew). Vera und Diana stehen dort nicht im Kreis; ihre Farben sind hier gewählt.
const FARBE = {
  bianca: "#4ea1ff", lisa: "#2ee6c8", nadine: "#b84dff", lena: "#e89fdd", sophie: "#f5c518",
  julia: "#5bae84", marie: "#ff8f6b", vera: "#ff5c8a", diana: "#38bdf8",
};
const PLATZ = ["bianca", "lisa", "nadine", "lena", "sophie", "julia", "marie", "vera", "diana"];
const RADIUS = 39; // Prozent der Bühne
const BLEIBT_MS = 9000;

const CSS = `
.feier { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 24px 22px calc(24px + env(safe-area-inset-bottom)); box-sizing: border-box; color: #fff; text-align: center;
  font-family: Inter, system-ui, "Segoe UI", Roboto, sans-serif;
  background: radial-gradient(130% 95% at 50% 0%, rgba(19,32,58,.98) 0%, rgba(10,19,34,.98) 55%, rgba(6,11,22,.99) 100%);
  animation: feierAuf .35s ease both; }
.feier.geht { animation: feierZu .3s ease both; }
.feier-buehne { position: relative; width: min(300px, 78vw); aspect-ratio: 1; flex: none; }
.feier-buehne > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
.feier-kante { stroke: rgba(255,255,255,.14); stroke-width: .5; }
.feier-kante.ist-neu { stroke: var(--c); stroke-width: .9; stroke-linecap: round; stroke-dasharray: 60; stroke-dashoffset: 60;
  filter: drop-shadow(0 0 2px var(--c)); animation: feierKante .6s ease-out both; animation-delay: var(--t); }
.feier-puls { stroke: #fff; stroke-width: 1.1; stroke-linecap: round; fill: none; stroke-dasharray: 5 60; stroke-dashoffset: 5; opacity: 0;
  animation: feierPuls 2.4s linear infinite; animation-delay: calc(var(--t) + .6s); }
.feier-clara { position: absolute; left: 50%; top: 50%; width: 30%; aspect-ratio: 1; border-radius: 50%; transform: translate(-50%, -50%);
  display: flex; flex-direction: column; align-items: center; justify-content: center; z-index: 2;
  background: radial-gradient(circle at 35% 28%, rgba(255,255,255,.24), transparent 55%), linear-gradient(150deg, #d862c8, #8a2d7c);
  border: 2px solid rgba(255,255,255,.22); box-shadow: 0 0 46px rgba(216,98,200,.55), 0 0 90px rgba(216,98,200,.22);
  animation: feierAtmen 3.2s ease-in-out infinite; }
.feier-clara b { font: 900 20px/1 Sora, Inter, system-ui, sans-serif; letter-spacing: -.02em; }
.feier-clara span { margin-top: 3px; font: 800 9px/1 system-ui, sans-serif; letter-spacing: .12em; text-transform: uppercase; opacity: .92; }
.feier-ava { position: absolute; left: var(--x); top: var(--y); transform: translate(-50%, -50%); z-index: 3; width: 44px; }
.feier-ava b { position: relative; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 13px; color: #fff;
  font: 900 14px/1 system-ui, sans-serif; background: var(--c); border: 2px solid rgba(255,255,255,.18); box-shadow: 0 8px 22px rgba(0,0,0,.45); }
.feier-ava span { display: block; margin-top: 4px; font: 700 10px/1 system-ui, sans-serif; color: rgba(231,237,246,.7); white-space: nowrap;
  transform: translateX(-50%); margin-left: 50%; width: max-content; }
.feier-ava.ist-neu { z-index: 4; animation: feierFlug 1.25s cubic-bezier(.2,.8,.2,1) both; animation-delay: var(--t0); }
.feier-ava.ist-neu b { width: 52px; height: 52px; margin: -4px 0 0 -4px; border-radius: 15px; font-size: 16px; border-color: rgba(255,255,255,.5);
  animation: feierGlanz 2.2s ease-in-out infinite; animation-delay: var(--t); }
.feier-ava.ist-neu span { color: #fff; font-size: 11px; font-weight: 800; }
.feier-ava.ist-neu b::after { content: ""; position: absolute; inset: -3px; border-radius: 17px; border: 2px solid var(--c); opacity: 0;
  animation: feierRing 1.1s ease-out 2 both; animation-delay: var(--t); }
.feier-haken { position: absolute; right: -9px; top: -9px; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center;
  background: #34d399; color: #06261a; box-shadow: 0 0 0 2px #0a1322, 0 0 14px rgba(52,211,153,.8); transform: scale(0);
  animation: feierHaken .45s cubic-bezier(.3,1.6,.5,1) both; animation-delay: calc(var(--t) + .15s); }
.feier-haken svg { width: 13px; height: 13px; }
.feier-clara .feier-haken { right: 2px; top: 2px; width: 26px; height: 26px; }
.feier.ist-probe .feier-haken { background: #f5c518; color: #2a2100; box-shadow: 0 0 0 2px #0a1322, 0 0 14px rgba(245,197,24,.7); }
.feier-funke { position: absolute; left: var(--x); top: var(--y); z-index: 3; width: 7px; height: 7px; margin: -3.5px 0 0 -3.5px; border-radius: 50%;
  background: var(--c); opacity: 0; animation: feierFunke .9s ease-out both; animation-delay: var(--t); }
.feier-text { margin-top: 26px; max-width: 420px; animation: feierHoch .5s ease both; animation-delay: var(--tt); }
.feier-kicker { display: inline-block; padding: 5px 11px; border-radius: 999px; font: 800 10px/1 system-ui, sans-serif; letter-spacing: .16em; text-transform: uppercase;
  color: #34d399; background: rgba(52,211,153,.12); border: 1px solid rgba(52,211,153,.35); }
.feier.ist-probe .feier-kicker { color: #f5c518; background: rgba(245,197,24,.1); border-color: rgba(245,197,24,.4); }
.feier-text h3 { margin: 12px 0 6px; font: 800 26px/1.15 Sora, Inter, system-ui, sans-serif; letter-spacing: -.02em; }
.feier-text p { margin: 0; font-size: 15px; line-height: 1.45; color: rgba(231,237,246,.82); }
.feier-text small { display: block; margin-top: 10px; font-size: 12.5px; color: rgba(231,237,246,.55); }
.feier-weiter { margin-top: 22px; min-width: 190px; height: 50px; padding: 0 26px; border: none; border-radius: 14px; cursor: pointer; color: #fff;
  font: 800 15px system-ui, sans-serif; background: linear-gradient(135deg,#ff4f9a,#e91e63); box-shadow: 0 10px 24px -8px rgba(233,30,99,.8);
  animation: feierHoch .5s ease both; animation-delay: calc(var(--tt) + .25s); }
@keyframes feierAuf { from { opacity: 0; } to { opacity: 1; } }
@keyframes feierZu { from { opacity: 1; } to { opacity: 0; } }
@keyframes feierAtmen { 0%, 100% { transform: translate(-50%, -50%) scale(1); } 50% { transform: translate(-50%, -50%) scale(1.05); } }
@keyframes feierFlug {
  0% { opacity: 0; transform: translate(calc(-50% + var(--dx)), calc(-50% + var(--dy))) scale(1.9); }
  18% { opacity: 1; }
  72% { transform: translate(-50%, -50%) scale(1.16); }
  86% { transform: translate(-50%, -50%) scale(.95); }
  100% { opacity: 1; transform: translate(-50%, -50%) scale(1); } }
@keyframes feierKante { to { stroke-dashoffset: 0; } }
@keyframes feierPuls { 0% { opacity: .95; stroke-dashoffset: 5; } 70% { opacity: .95; } 100% { opacity: 0; stroke-dashoffset: -60; } }
@keyframes feierRing { 0% { opacity: .9; transform: scale(1); } 100% { opacity: 0; transform: scale(1.9); } }
@keyframes feierGlanz { 0%, 100% { box-shadow: 0 8px 22px rgba(0,0,0,.45), 0 0 0 0 var(--c); } 50% { box-shadow: 0 8px 22px rgba(0,0,0,.45), 0 0 26px 2px var(--c); } }
@keyframes feierHaken { to { transform: scale(1); } }
@keyframes feierFunke { 0% { opacity: 1; transform: translate(0, 0) scale(1); } 100% { opacity: 0; transform: translate(var(--fx), var(--fy)) scale(.3); } }
@keyframes feierHoch { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .feier *, .feier { animation-duration: .01s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; }
}
@media (max-height: 620px) { .feier-buehne { width: min(230px, 60vw); } .feier-text { margin-top: 18px; } .feier-text h3 { font-size: 22px; } }
`;

const el = (tag, klasse, text) => { const x = document.createElement(tag); if (klasse) x.className = klasse; if (text != null) x.textContent = text; return x; };
const svgEl = (tag, attrs) => { const x = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs || {})) x.setAttribute(k, v); return x; };
const und = (namen) => (namen.length > 1 ? `${namen.slice(0, -1).join(", ")} und ${namen[namen.length - 1]}` : namen[0] || "");
const zahl = (n) => Number(n).toLocaleString("de-DE");
const kuerzel = (name) => String(name || "").slice(0, 2).toUpperCase();

/** Platz im Kreis (Prozent der Bühne): jede Kollegin hat ihren festen Platz, oben beginnend. */
export function platzVon(id) {
  const i = Math.max(0, PLATZ.indexOf(id));
  const w = ((-90 + i * (360 / PLATZ.length)) * Math.PI) / 180;
  return { x: 50 + RADIUS * Math.cos(w), y: 50 + RADIUS * Math.sin(w) };
}

/** Die Texte der Bestätigung. Rein, damit prüfbar: im Probelauf steht nirgends "freigeschaltet" als Tatsache. */
export function feierTexte(f) {
  const probe = f?.probe === true;
  if (f?.art === "credits") {
    return probe
      ? { kicker: "Probelauf", titel: "Unterschrift angekommen", text: "Im Probelauf wird nichts gutgeschrieben und nichts berechnet.", klein: "" }
      : { kicker: "Gutgeschrieben", titel: `${zahl(f.credits)} Video-Credits sind da`, text: "Ab sofort für eure Videos.", klein: "Unterschrift gespeichert · Bestätigung kommt per E-Mail" };
  }
  const neu = Array.isArray(f?.neu) ? f.neu : [];
  const namen = und(neu.map((k) => k.name));
  if (probe) {
    return { kicker: "Probelauf", titel: "Unterschrift angekommen", text: `So kommt ${namen} ins Team. Im Probelauf wird nichts freigeschaltet und nichts berechnet.`, klein: "" };
  }
  return {
    kicker: "Neu im Team", titel: `Willkommen, ${namen}!`,
    text: neu.length === 1 && neu[0].rolle ? `${neu[0].rolle}: ab sofort für eure Praxis da.` : "Ab sofort für eure Praxis da.",
    klein: "Unterschrift gespeichert · Bestätigung kommt per E-Mail",
  };
}

let offen = null;

export function feierSchliessen() {
  if (!offen) return;
  const { wurzel, uhr } = offen;
  offen = null;
  clearTimeout(uhr);
  wurzel.classList.add("geht");
  setTimeout(() => wurzel.remove(), 320);
}

/** Zeigt die Bestätigung. Gibt das Element zurück (oder null, wenn es nichts zu feiern gibt). */
export function feierZeigen(f, { bleibtMs = BLEIBT_MS } = {}) {
  const credits = f?.art === "credits";
  const neu = !credits && Array.isArray(f?.neu) ? f.neu.filter((k) => k && k.id && k.name) : [];
  if (!credits && !neu.length) return null;
  feierSchliessen();
  if (!document.getElementById("feierCss")) {
    const st = el("style"); st.id = "feierCss"; st.textContent = CSS; document.head.appendChild(st);
  }
  const wurzel = el("div", `feier${f.probe === true ? " ist-probe" : ""}`);
  wurzel.setAttribute("role", "dialog");
  wurzel.setAttribute("aria-live", "polite");
  const buehne = el("div", "feier-buehne");
  const svg = svgEl("svg", { viewBox: "0 0 100 100", "aria-hidden": "true" });
  buehne.appendChild(svg);
  const clara = el("div", "feier-clara");
  clara.append(el("b", "", "CL"), el("span", "", "Clara"));
  buehne.appendChild(clara);
  const hakenNeu = () => {
    const haken = el("i", "feier-haken");
    const hs = svgEl("svg", { viewBox: "0 0 24 24" });
    hs.appendChild(svgEl("polyline", { points: "20 6 9 17 4 12", fill: "none", stroke: "currentColor", "stroke-width": "3.4", "stroke-linecap": "round", "stroke-linejoin": "round" }));
    haken.appendChild(hs);
    return haken;
  };
  if (credits) { const h = hakenNeu(); h.style.setProperty("--t", "0.3s"); clara.appendChild(h); }

  const START = 0.45, ABSTAND = 0.4, FLUG = 1.0; // Sekunden: erster Abflug, Abstand zwischen mehreren, bis zur Landung
  let letzteLandung = credits ? 0.3 : START + FLUG;
  if (!credits) {
    const team = Array.isArray(f.team) ? f.team.filter((k) => k && k.id && k.name && !neu.some((n) => n.id === k.id)) : [];
    for (const k of team) {
      const p = platzVon(k.id);
      svg.appendChild(svgEl("line", { class: "feier-kante", x1: 50, y1: 50, x2: p.x, y2: p.y }));
      const a = el("div", "feier-ava");
      a.style.cssText = `--x:${p.x}%;--y:${p.y}%;--c:${FARBE[k.id] || "#64748b"}`;
      a.append(el("b", "", kuerzel(k.name)), el("span", "", k.name));
      buehne.appendChild(a);
    }
    neu.forEach((k, i) => {
      const p = platzVon(k.id);
      const farbe = FARBE[k.id] || "#2ee6c8";
      const t0 = START + i * ABSTAND;
      const t = t0 + FLUG;
      letzteLandung = t;
      const kante = svgEl("line", { class: "feier-kante ist-neu", x1: 50, y1: 50, x2: p.x, y2: p.y });
      kante.style.cssText = `--c:${farbe};--t:${t}s`;
      const puls = svgEl("line", { class: "feier-puls", x1: 50, y1: 50, x2: p.x, y2: p.y });
      puls.style.cssText = `--t:${t}s`;
      svg.append(kante, puls);
      const a = el("div", "feier-ava ist-neu");
      // Abflug: unten in der Mitte, außerhalb der Bühne (in Prozent der Bühnenbreite, als Pixel über die Breite gerechnet).
      const breite = buehne.getBoundingClientRect().width || 300;
      a.style.cssText = `--x:${p.x}%;--y:${p.y}%;--c:${farbe};--t0:${t0}s;--t:${t}s;--dx:${((50 - p.x) / 100) * breite}px;--dy:${((132 - p.y) / 100) * breite}px`;
      const b = el("b", "", kuerzel(k.name));
      b.appendChild(hakenNeu());
      a.append(b, el("span", "", k.name));
      buehne.appendChild(a);
      // Funken bei der Landung, in den Farben des Teams.
      const farben = [farbe, "#2ee6c8", "#f5c518", "#d862c8", "#fff"];
      for (let n = 0; n < 12; n++) {
        const w = (n / 12) * Math.PI * 2;
        const weit = 34 + (n % 3) * 14;
        const fu = el("i", "feier-funke");
        fu.style.cssText = `--x:${p.x}%;--y:${p.y}%;--c:${farben[n % farben.length]};--t:${t}s;--fx:${Math.cos(w) * weit}px;--fy:${Math.sin(w) * weit}px`;
        buehne.appendChild(fu);
      }
    });
  }
  wurzel.appendChild(buehne);

  const tx = feierTexte({ ...f, neu });
  const text = el("div", "feier-text");
  text.style.setProperty("--tt", `${letzteLandung + 0.25}s`);
  text.append(el("span", "feier-kicker", tx.kicker), el("h3", "", tx.titel), el("p", "", tx.text));
  if (tx.klein) text.appendChild(el("small", "", tx.klein));
  const weiter = el("button", "feier-weiter", "Weiter");
  weiter.type = "button";
  weiter.style.setProperty("--tt", `${letzteLandung + 0.25}s`);
  weiter.addEventListener("click", feierSchliessen);
  wurzel.append(text, weiter);
  document.body.appendChild(wurzel);
  // Die Abflug-Strecke braucht die echte Breite der Bühne: nach dem Einhängen noch einmal setzen.
  const breite = buehne.getBoundingClientRect().width;
  if (breite) for (const a of buehne.querySelectorAll(".feier-ava.ist-neu")) {
    const x = parseFloat(a.style.getPropertyValue("--x")), y = parseFloat(a.style.getPropertyValue("--y"));
    a.style.setProperty("--dx", `${((50 - x) / 100) * breite}px`);
    a.style.setProperty("--dy", `${((132 - y) / 100) * breite}px`);
  }
  try { setTimeout(() => navigator.vibrate?.(35), (credits ? 0.3 : START + FLUG) * 1000); } catch {}
  const uhr = bleibtMs > 0 ? setTimeout(feierSchliessen, bleibtMs + letzteLandung * 1000) : 0;
  offen = { wurzel, uhr };
  return wurzel;
}
