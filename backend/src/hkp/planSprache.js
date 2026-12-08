// Die KI-Zeile der Planer per Sprache (Chef 18.11.2026): Clara erledigt an einem bestehenden Plan dasselbe wie
// die KI-Zeile im offenen Planer – Fragen zur Abrechnung, ändern, erweitern, kürzen, löschen. Gerechnet wird mit
// dem Dienst der Planer selbst (src/vendor/plan-ki-engine.mjs, gebaut aus PlanR: Start, npm run build:sprache),
// gefragt wird dasselbe Modell (planKiZug). Pläne der Planer liegen in PlanR (/api/intern/plan…), der Kassen-HKP
// im MAS-Register. Was der Satz bedeutet, entscheidet das Modell; hier wird kein Satz zerlegt.
// Notaus: MAS_PLAN_SPRACHE=0.
import { randomUUID } from "node:crypto";
import { log } from "../log.js";
import { euroSprech, liste } from "./sprech.js";
import { blickSaeubern, meldungenZahl, mitAusschluessen } from "./planKi.js";
import { inSchrift, planartModul } from "./werkzeugAntwort.js";

const basis = () => String(process.env.PLANR_URL || "https://planr.pickadoc.de").trim().replace(/\/+$/, "");
const schluessel = () => String(process.env.PLANR_HKP_KEY || "").trim();
export const planSpracheAn = () => String(process.env.MAS_PLAN_SPRACHE || "").trim() !== "0";

const MERK_MS = 15 * 60 * 1000;
const wahr = (v) => v === true || ["true", "1", "ja", "yes"].includes(String(v || "").trim().toLowerCase());
const datumDe = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : `${d.getDate()}.${d.getMonth() + 1}.`; };

let holen = (...a) => fetch(...a);
let engine = null;
let zug = null;
/** Nur für Tests: Netz, Engine und Modell austauschen. */
export function _setzen({ holen: h, engine: e, zug: z } = {}) {
  holen = h || ((...a) => fetch(...a));
  engine = e || null;
  zug = z || null;
  letzter.clear(); verlaeufe.clear(); merker.clear(); offenLoeschen.clear();
}
const S = async () => engine || (engine = await import("../vendor/plan-ki-engine.mjs"));
const fragen = async (b) => (zug || (zug = (await import("./planKiZug.js")).planKiZug))(b);

/** Meldungen eines Plans, wie die KI-Zeile sie sieht (Zeilenprüfung des Planers, Ausschlüsse). null: nicht lesbar. */
function meldungenVon(s, z, plan, g) {
  try {
    return mitAusschluessen(blickSaeubern(s.blick(z.modul, plan, g.einst, g.gesperrt))).hinweise;
  } catch {
    return null;
  }
}
const offenTexte = (hinweise) => (hinweise || []).filter((h) => h.text && (h.stufe === "fehler" || h.stufe === "warnung")).map((h) => String(h.text));
const punkt = (t) => (/[.!?]$/.test(String(t).trim()) ? String(t).trim() : `${String(t).trim()}.`);

/**
 * Was sich im Prüfmodul durch die Änderung getan hat, wie in der KI-Zeile des offenen Plans (PlanR, pruefBericht).
 * Gezählt wird vom Programm am Plan vorher und nachher.
 */
export function pruefBericht(vorher, nachher) {
  if (!vorher.length && !nachher.length) return { text: "", behoben: 0, neu: [] };
  const behoben = vorher.filter((t) => !nachher.includes(t)).length;
  const neu = nachher.filter((t) => !vorher.includes(t));
  if (!nachher.length) {
    return { behoben, neu, text: `Prüfmodul: ${behoben === 1 ? "die Meldung ist" : `alle ${behoben} Meldungen sind`} behoben, es zeigt keine Fehler oder Warnungen mehr.` };
  }
  const liste = neu.length ? neu : nachher;
  const zeigen = liste.slice(0, 3).map(punkt);
  const rest = liste.length - zeigen.length;
  const kopf = behoben ? `Prüfmodul: ${behoben} behoben, ${nachher.length} noch offen` : `Prüfmodul: ${nachher.length} offen`;
  return { behoben, neu, text: `${kopf}. ${neu.length ? "Neu durch die Änderung" : "Offen"}: ${zeigen.join(" ")}${rest > 0 ? ` (und ${rest} weitere)` : ""}` };
}

async function planr(clientId, pfad, { query = {}, body = null, ms = 8000 } = {}) {
  if (!schluessel()) return { ok: false, status: 0, meldung: "PlanR ist nicht angebunden." };
  try {
    const url = `${basis()}${pfad}?${new URLSearchParams({ clientId, ...query })}`;
    const r = await holen(url, {
      method: body ? "POST" : "GET",
      headers: { "X-PlanR-Key": schluessel(), ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(ms),
    });
    const d = await r.json().catch(() => ({}));
    return { ...d, ok: r.ok && d?.ok !== false, status: r.status };
  } catch {
    return { ok: false, status: 0, meldung: "PlanR ist gerade nicht erreichbar." };
  }
}

// --- Gedächtnis des Gesprächs (je Praxis): zuletzt besprochener Plan, Verlauf je Plan, Stände fürs Rückgängig ---
const letzter = new Map();
const verlaeufe = new Map();
const merker = new Map();
const offenLoeschen = new Map();
const kennung = (z) => `${z.modul}|${z.nummer}`;

function verlaufVon(clientId, z) {
  const v = verlaeufe.get(`${clientId}|${kennung(z)}`);
  return v && Date.now() - v.at < MERK_MS ? v.zuege : [];
}
function verlaufMerken(clientId, z, text, antwort) {
  const zuege = [...verlaufVon(clientId, z), { wer: "ich", text }, { wer: "clara", text: antwort }].slice(-6);
  verlaeufe.set(`${clientId}|${kennung(z)}`, { at: Date.now(), zuege });
}

/** Alle Pläne der Praxis als Ziele: { modul, nummer, patient, betrag, status, geaendert, hkp? } */
async function ziele(clientId, d) {
  const [p, hkps] = await Promise.all([
    planr(clientId, "/api/intern/plaene"),
    d.hkpListe ? d.hkpListe(clientId).catch(() => []) : [],
  ]);
  const aus = (p.ok && Array.isArray(p.plaene) ? p.plaene : []).map((k) => ({
    modul: String(k.modul), nummer: String(k.nummer), patient: String(k.patient || ""), betrag: Number(k.betrag) || 0,
    status: String(k.status || ""), geaendert: String(k.geaendert || ""), inhalt: k.inhalt !== false,
  }));
  for (const h of hkps) {
    if (h.status === "verworfen" || !h.planJson) continue;
    aus.push({
      modul: "hkp", nummer: String(h.id), patient: `${h.patient?.firstName || ""} ${h.patient?.lastName || ""}`.trim(),
      betrag: Number(h.summen?.eigenanteil) || 0, status: h.status, geaendert: String(h.aktualisiert || h.erstellt || ""), inhalt: true, hkp: h,
    });
  }
  aus.push(...await entwurfZiele(clientId, d));
  return { liste: aus.sort((a, b) => b.geaendert.localeCompare(a.geaendert)), planrOk: p.ok, meldung: p.meldung };
}

// Per Sprache angelegte Entwürfe, die PlanR noch nicht abgeholt hat (Live 08.12.2026, Bronckhorst: eine Minute nach
// dem Anlegen "zeig mir die Schieberegler" → "finde ich keinen Plan"). Sie stehen in MAS (planrEntwuerfe) und werden
// dort gelesen und geändert, bis die PlanR-Übersicht sie in den Planer holt. Der private Zahnersatz behält seinen
// eigenen Weg (frischer Entwurf, neu rechnen und ersetzen, routes/hkp.js).
export const ENTWURF_PRAEFIX = "entwurf-";
const istEntwurf = (z) => !!z?.entwurf;
async function entwurfZiele(clientId, d) {
  if (!d.entwuerfeOffen) return [];
  const s = await S();
  const offen = await d.entwuerfeOffen(clientId).catch(() => []);
  return offen.filter((e) => e.modul !== "privat-kv" && s.kennt(e.modul) && e.planJson).map((e) => ({
    modul: String(e.modul), nummer: `${ENTWURF_PRAEFIX}${e.id}`, entwurf: String(e.id),
    patient: String(e.anzeige || [e.patient?.vorname, e.patient?.name].filter(Boolean).join(" ") || e.patient?.label || ""),
    betrag: Number(e.betrag) || 0, status: "entwurf", geaendert: String(e.geaendert || e.erstellt || ""), inhalt: true,
  }));
}

/** Kennung eines frisch angelegten Entwurfs, wie das Werkzeug sie im Feld plan wieder annimmt. */
export const entwurfKennung = (modul, id) => `${modul}|${ENTWURF_PRAEFIX}${id}`;

/** Den eben angelegten Entwurf als zuletzt besprochenen Plan merken: "zeig ihn mir nochmal" braucht dann keinen Namen. */
export function planMerken(clientId, kenn) {
  if (clientId && kenn) letzter.set(clientId, { kennung: String(kenn), at: Date.now() });
}

const alsPatient = (name) => {
  const t = String(name || "").trim().split(/\s+/);
  return { lastName: t.pop() || "", firstName: t.join(" ") };
};

function planSatz(z, namen) {
  if (istEntwurf(z)) return `${namen[z.modul] || z.modul} (Entwurf, noch im Eingang von PlanR)`;
  const wann = datumDe(z.geaendert);
  return `${namen[z.modul] || z.modul}${z.modul === "hkp" ? "" : ` ${z.nummer}`}${wann ? ` vom ${wann}` : ""}`;
}

const uhrzeitDe = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")} Uhr`;
};

/**
 * Die Pläne einer Auswahl, jeder für sich erkennbar (Live 29.11.2026: drei Punkte "Heil- und Kostenplan vom 29.11.").
 * Heißen zwei gleich, kommt dazu, was sie trennt: erst die Versorgung, dann die Uhrzeit der letzten Änderung, dann der Betrag.
 */
export function planSaetze(kand, namen) {
  let saetze = kand.map((z) => planSatz(z, namen));
  const mehrfach = (s) => saetze.filter((x) => x === s).length > 1;
  const zusaetze = [
    (z) => String(z.hkp?.versorgungText || "").trim(),
    (z) => uhrzeitDe(z.geaendert),
    (z) => (z.betrag ? `${z.modul === "hkp" ? "Eigenanteil " : ""}${euroSprech(z.betrag)}` : ""),
  ];
  for (const zusatz of zusaetze) {
    if (!saetze.some(mehrfach)) break;
    const gleich = saetze.map(mehrfach);
    saetze = saetze.map((s, i) => {
      const t = gleich[i] ? zusatz(kand[i]) : "";
      return t ? `${s}, ${t}` : s;
    });
  }
  return saetze;
}

/**
 * Alle Pläne eines Patienten für den E-Mail-Anhang (Kassen-HKP im MAS und alle Planer in PlanR), neueste zuerst.
 * Ohne Namen: der Patient des zuletzt besprochenen Plans (letzteKennung, sonst das Gedächtnis dieses Moduls).
 * Liefert { plaene: [{ kennung, modul, nummer, patient, satz, versorgung }], planrOk, zuletzt } oder { frage }.
 * zuletzt: Kennung des eben besprochenen Plans, wenn er unter den Plänen ist ("schick ihn dem Patienten" nach einer
 * Änderung braucht dann keine Rückfrage, Michael 08.12.2026). grund "nur_entwurf": es gibt nur Entwürfe ohne PDF.
 */
export async function plaeneFuerAnhang(clientId, { name = "", letzteKennung = "", letzteAt = 0, mitInhalt = false } = {}, d = {}) {
  const s = await S();
  const namen = s.MODULE_NAMEN;
  const { liste: alle, planrOk, meldung } = await ziele(clientId, d);
  let kand;
  const l = letzter.get(clientId);
  const eigen = l && Date.now() - l.at < MERK_MS ? l : null;
  const k = eigen && (!letzteKennung || eigen.at >= letzteAt) ? eigen.kennung : letzteKennung;
  if (String(name).trim()) {
    kand = alle.filter((z) => d.namePasst(name, alsPatient(z.patient)) > 0);
  } else {
    const ziel = k ? alle.find((z) => kennung(z) === k) : null;
    kand = ziel ? alle.filter((z) => z.patient === ziel.patient) : [];
    if (!ziel) return { frage: "Für welchen Patienten sind die Pläne?" };
  }
  // Entwürfe im Eingang haben noch kein PDF in PlanR; als Anhang zählen nur Pläne, die PlanR führt.
  kand = kand.filter((z) => z.status !== "verworfen" && z.status !== "abgelehnt");
  const entwuerfe = kand.filter(istEntwurf);
  kand = kand.filter((z) => !istEntwurf(z));
  if (!kand.length && entwuerfe.length) {
    // Ehrlich sagen, woran es liegt, statt "finde ich keinen Plan" oder noch einmal nach dem Patienten zu fragen.
    const e = entwuerfe[0];
    return { grund: "nur_entwurf", frage: `${namen[e.modul] || "Der Plan"} für ${e.patient} ist noch ein Entwurf im Eingang von PlanR. Ein PDF gibt es erst, wenn er in PlanR einmal geöffnet wurde.` };
  }
  if (!kand.length) {
    return { frage: `${planrOk ? "" : `${meldung || "PlanR ist gerade nicht erreichbar."} `}Für ${name || "diesen Patienten"} finde ich keinen Plan.` };
  }
  const personen = [...new Set(kand.map((z) => z.patient))];
  if (personen.length > 1) return { frage: `Dazu finde ich Pläne für ${liste(personen.slice(0, 4))}. Wen meinen Sie?`, personen: personen.slice(0, 4) };
  const saetze = planSaetze(kand, namen);
  const plaene = kand.slice(0, 8).map((z, i) => ({
    kennung: kennung(z), modul: z.modul, nummer: z.nummer, patient: z.patient, satz: saetze[i],
    versorgung: String(z.hkp?.versorgungText || ""), status: z.status,
  }));
  if (mitInhalt) {
    // Plan per Mail (Michael 07.12.2026): welcher Plan gemeint ist, entscheidet das Sprachmodell am Inhalt.
    const inhalte = await Promise.all(kand.slice(0, 8).map((z) => planInhaltText(clientId, z, d, s).catch(() => "")));
    plaene.forEach((p, i) => {
      const z = kand[i];
      Object.assign(p, { planart: namen[z.modul] || z.modul, geaendert: z.geaendert, betrag: z.betrag, inhalt: inhalte[i] });
    });
  }
  const entwurfOffen = entwuerfe.some((z) => z.patient === kand[0].patient);
  return { planrOk, plaene, zuletzt: plaene.some((p) => p.kennung === k) ? k : "", ...(entwurfOffen ? { entwurfOffen: true } : {}) };
}

/**
 * Inhalt eines Plans als kurze Aufstellung fürs Sprachmodell: Positionen mit Ziffer, Text, Zähnen und Anzahl, so wie
 * die KI-Zeile des Planers sie sieht (blick). Leer, wenn der Inhalt nicht lesbar ist; dann zählt nur der Kopf.
 */
export async function planInhaltText(clientId, z, d, s) {
  if (z.inhalt === false) return "";
  const g = await laden(clientId, z, d);
  if (g.fehler || !g.plan) return "";
  let b;
  try { b = s.blick(z.modul, g.plan, g.einst, g.gesperrt); } catch { return ""; }
  const zeilen = [];
  const versorgung = String(z.hkp?.versorgungText || "").trim();
  if (versorgung) zeilen.push(`Versorgung laut Plan: ${versorgung}`);
  const gesehen = new Map();
  for (const p of (Array.isArray(b?.positionen) ? b.positionen : [])) {
    if (!p?.nr) continue;
    const text = String(p.text || "").slice(0, 70);
    const k = `${p.nr}|${text}`;
    const e = gesehen.get(k) || { nr: String(p.nr), text, zaehne: [], anzahl: 0 };
    if (p.zahn && !e.zaehne.includes(String(p.zahn))) e.zaehne.push(String(p.zahn));
    e.anzahl += Number(p.anzahl) || 1;
    gesehen.set(k, e);
  }
  const liste = [...gesehen.values()].slice(0, 45)
    .map((e) => `${e.nr}${e.text ? ` ${e.text}` : ""}${e.zaehne.length ? ` (Zahn ${e.zaehne.slice(0, 12).join(", ")})` : ""}${e.anzahl > 1 ? ` x${e.anzahl}` : ""}`);
  if (liste.length) zeilen.push(`Positionen: ${liste.join("; ")}${gesehen.size > 45 ? `; und ${gesehen.size - 45} weitere` : ""}`);
  return zeilen.join("\n");
}

/** PDF eines Plans aus PlanR (dasselbe Blatt wie beim Versenden aus dem Planer). nurPruefen: ohne Datei, nur ob es eins gibt. */
export async function planPdfHolen(clientId, modul, nummer, { nurPruefen = false } = {}) {
  const r = await planr(clientId, "/api/intern/plan/pdf", { query: { modul, nummer, ...(nurPruefen ? { nur: "stand" } : {}) }, ms: 20000 });
  if (r.status === 404 && !r.meldung) return { ok: false, meldung: "PlanR kann noch keine PDFs an Clara geben." };
  if (!r.ok) return { ok: false, meldung: r.meldung || "PlanR ist gerade nicht erreichbar." };
  if (r.aktuell === false) return { ok: false, meldung: "Das PDF in PlanR ist älter als der Plan. Bitte den Plan einmal in PlanR öffnen." };
  return { ok: true, dateiname: String(r.dateiname || `${modul}-${nummer}.pdf`), base64: nurPruefen ? "" : String(r.base64 || "") };
}

/** Welcher Plan ist gemeint? Name, Planart und Nummer grenzen ein; sonst der zuletzt besprochene. */
async function waehlen(clientId, b, d, namen) {
  const { liste: alle, planrOk, meldung } = await ziele(clientId, d);
  const name = String(b.name || "").trim();
  // Im Aufruf gilt das kurze Wort von /tools/plan-rechnen wie der Name des Planers ("kasse" wie "hkp").
  const art = planartModul(b.planart);
  const nummer = String(b.nummer || "").trim();
  // Die Kennung aus einer früheren Antwort (Feld plan) trifft den Plan ohne Umweg über den Namen.
  const direkt = String(b.plan || "").trim();
  const genau = direkt ? alle.find((z) => kennung(z) === direkt) : null;
  if (genau) return { ziel: genau };
  let kand = alle;
  if (name) {
    kand = kand.filter((z) => d.namePasst(name, alsPatient(z.patient)) > 0);
    if (!kand.length) {
      return { antwort: { ok: true, rueckfrage: "patient", message: `${planrOk ? "" : `${meldung || "PlanR ist gerade nicht erreichbar."} `}Für ${name} finde ich keinen Plan. Sagen Sie mir bitte den Namen noch einmal, oder soll ich einen Plan anlegen?` } };
    }
  }
  // Passt die genannte Planart auf keinen Plan des Patienten, stehen seine Pläne zur Wahl (statt "finde ich nicht").
  let artFehlt = "";
  if (art && namen[art]) {
    const nach = kand.filter((z) => z.modul === art);
    if (nach.length) kand = nach;
    else if (name && kand.length) artFehlt = namen[art];
  }
  if (nummer) {
    const ziff = nummer.replace(/\D/g, "");
    const nach = kand.filter((z) => z.nummer === nummer || (ziff && z.nummer.replace(/\D/g, "").endsWith(ziff)));
    if (nach.length) kand = nach;
  }
  if (!name && !nummer) {
    const l = letzter.get(clientId);
    const gemerkt = l && Date.now() - l.at < MERK_MS ? kand.find((z) => kennung(z) === l.kennung) : null;
    if (gemerkt) return { ziel: gemerkt };
    return { antwort: { ok: true, rueckfrage: "patient", message: "Um welchen Plan geht es – für welchen Patienten?" } };
  }
  if (!kand.length) return { antwort: { ok: true, message: `Einen solchen Plan finde ich${name ? ` für ${name}` : ""} nicht.` } };
  if (kand.length > 1 || artFehlt) {
    const personen = [...new Set(kand.map((z) => z.patient))];
    if (personen.length > 1) {
      return { antwort: {
        ok: true, rueckfrage: "patient",
        auswahl: [{ frage: "Wen meinen Sie?", punkte: personen.slice(0, 4), mehrere: false, feld: "name", werte: personen.slice(0, 4) }],
        message: `Dazu finde ich Pläne für ${liste(personen.slice(0, 4))}. Wen meinen Sie?`,
      } };
    }
    const zeigen = planSaetze(kand.slice(0, 4), namen);
    return { antwort: {
      ok: true, rueckfrage: "plan_wahl", plaene: kand.slice(0, 4).map(kennung),
      auswahl: [{ frage: "Welchen Plan meinen Sie?", punkte: zeigen.map(inSchrift), mehrere: false, feld: "plan", werte: kand.slice(0, 4).map(kennung) }],
      message: artFehlt
        ? `${artFehlt}: einen solchen Plan finde ich für ${kand[0].patient} nicht. Es gibt ${liste(zeigen)}. ${kand.length > 1 ? "Welchen Plan meinen Sie?" : "Meinen Sie den?"}`
        : `Für ${kand[0].patient} gibt es ${liste(zeigen)}. Welchen Plan meinen Sie?`,
    } };
  }
  return { ziel: kand[0] };
}

/** Plan samt Einstellungen und Stand holen. */
async function laden(clientId, z, d) {
  if (z.modul === "hkp") {
    const h = (await d.hkpLesen(clientId, z.nummer)) || z.hkp;
    const plan = h ? d.planAus(h) : null;
    if (!plan) return { fehler: "Den Plan dieses HKP kann ich nicht lesen. Bitte in PlanR öffnen." };
    const praxis = await d.praxisLaden(clientId).catch(() => ({ preislisten: [], eigen: [] }));
    return { plan, einst: d.praxisListen(praxis), stand: h.version, gesperrt: h.status !== "wartet_auf_freigabe", hkp: h };
  }
  if (istEntwurf(z)) {
    // Gerechnet wie beim Anlegen (Vorgaben des Planers); die Praxis-Einstellungen setzt PlanR beim Abholen ein.
    const e = d.entwurfLesen ? await d.entwurfLesen(clientId, z.entwurf).catch(() => null) : null;
    if (!e) return { fehler: "Den Entwurf finde ich nicht mehr. Bitte in PlanR nachsehen." };
    if (e.status !== "offen") {
      return { fehler: e.status === "abgeholt"
        ? `PlanR hat den Entwurf gerade übernommen${e.nummer ? ` als ${e.nummer}` : ""}. Bitte den Planer einmal öffnen, dann kann ich daran weiterarbeiten.`
        : "Der Entwurf ist verworfen." };
    }
    let plan;
    try { plan = JSON.parse(e.planJson); } catch { return { fehler: "Den Entwurf kann ich nicht lesen. Bitte in PlanR öffnen." }; }
    return { plan, einst: undefined, stand: String(e.geaendert || e.erstellt || ""), gesperrt: false };
  }
  const r = await planr(clientId, "/api/intern/plan", { query: { modul: z.modul, nummer: z.nummer } });
  if (!r.ok || !r.plan) return { fehler: r.meldung || "Den Plan kann ich gerade nicht aus PlanR lesen." };
  return { plan: r.plan, einst: r.einst || undefined, stand: r.stand, gesperrt: r.karte?.status === "freigegeben", karte: Number(r.karte?.betrag) };
}

/**
 * Rechnet Clara denselben Betrag, der in PlanR am Plan steht? Die Preise und Faktoren der Praxis liegen im Browser
 * des Planers und kommen von dort zu PlanR. Fehlen sie oder sind sie seit dem letzten Speichern geändert, weicht
 * die Summe ab – dann sagt Clara das dazu, statt still eine andere Zahl zu nennen oder zu speichern.
 */
function abgleich(s, z, g) {
  if (z.modul === "hkp" || !Number.isFinite(g.karte)) return { gleich: true };
  let gerechnet;
  try { gerechnet = Number(s.bewerten(z.modul, g.plan, g.einst).betrag); } catch { return { gleich: true }; }
  if (!Number.isFinite(gerechnet) || Math.abs(gerechnet - g.karte) < 0.015) return { gleich: true };
  return { gleich: false, ohnePreise: !g.einst, karte: g.karte, gerechnet };
}

/** Geänderten Plan zurückschreiben; liefert den neuen Stand. */
async function schreiben(clientId, z, plan, basisStand, d, { betrag, pvs, was }) {
  if (z.modul === "hkp") {
    const ergebnis = d.E.rechnen(plan, (await laden(clientId, z, d)).einst);
    const neu = await d.hkpAktualisieren(clientId, z.nummer, {
      version: basisStand,
      felder: { planJson: JSON.stringify(d.E.planMitRegelInTp(plan)), summen: d.summenAus(ergebnis), zusammenfassung: d.E.zusammenfassen(plan, ergebnis), offeneAenderung: null },
      wer: "Clara", was,
    });
    return { ok: true, stand: neu?.version ?? Number(basisStand) + 1, summen: d.summenAus(ergebnis) };
  }
  if (istEntwurf(z)) {
    const r = await d.entwurfAendern(clientId, z.entwurf, { planJson: JSON.stringify(plan), betrag, basis: basisStand });
    if (r.ok) return { ok: true, stand: r.stand };
    return { ok: false, meldung: r.grund === "abgeholt"
      ? `PlanR hat den Entwurf gerade übernommen${r.nummer ? ` als ${r.nummer}` : ""}, geändert habe ich nichts. Bitte den Planer einmal öffnen, dann mache ich es dort.`
      : r.grund === "veraltet" ? "Der Entwurf wurde gerade geändert. Bitte sagen Sie es noch einmal." : "Den Entwurf konnte ich nicht ändern. Er ist unverändert." };
  }
  const r = await planr(clientId, "/api/intern/plan", { body: { modul: z.modul, nummer: z.nummer, plan, betrag, ...(pvs ? { pvs } : {}), basis: basisStand }, ms: 15000 });
  if (!r.ok) return { ok: false, meldung: r.veraltet ? "Der Plan wurde gerade in PlanR geändert. Bitte sagen Sie es noch einmal." : r.meldung || "Speichern in PlanR hat nicht geklappt. Der Plan ist unverändert." };
  return { ok: true, stand: r.stand };
}

/**
 * Wunschpreis an einem Plan, der noch nirgends liegt (Vorschau vor dem Anlegen): der Regler zielbetrag des Planers,
 * ohne Modell. { geaendert, plan, betrag, text }; geht der Betrag nicht, geaendert=false und text sagt, was möglich ist.
 */
export async function zielbetragStellen(modul, plan, wert, einst) {
  const ziel = betragVon(wert);
  if (!(Number.isFinite(ziel) && ziel > 0)) return { geaendert: false, plan, text: "Welchen Gesamtbetrag soll der Plan haben?" };
  const s = await S();
  if (!s.kennt(modul)) return { geaendert: false, plan, text: "" };
  const l = await s.lauf({ modul, plan, einst, text: `Gesamtsumme auf ${ziel} Euro stellen`, verlauf: [],
    fragen: async () => ({ ok: true, antwort: " ", schritte: [{ op: "schalter", name: "zielbetrag", wert: ziel }] }) });
  return { geaendert: !!l.geaendert, plan: l.geaendert ? l.plan : plan, betrag: l.betrag, text: String(l.text || "").trim() };
}

/** Betrag aus Zahl oder Text ("2000", "2.000", "1.850,50 €", "ungefähr 2000 Euro"); NaN, wenn keiner drinsteht. */
export function betragVon(v) {
  if (typeof v === "number") return v;
  const t = String(v ?? "").replace(/[^\d,.]/g, "");
  if (!/\d/.test(t)) return NaN;
  return Number(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(",", "."));
}

const summeSatz = (z, betrag, summen) => (z.modul === "hkp" && summen
  ? `Eigenanteil jetzt ${euroSprech(summen.eigenanteil)}, Gesamtkosten ${euroSprech(summen.gesamt)}.`
  : `Der Plan liegt jetzt bei ${euroSprech(betrag)}.`);

/**
 * Ein Werkzeug-Aufruf. b = { name, planart, nummer, text, loeschen, bestaetigt }.
 * d = Zugänge des Registers (hkpListe, hkpLesen, hkpAktualisieren, praxisLaden, praxisListen, planAus, summenAus, E, namePasst, mitUndo).
 */
export async function planSprache(clientId, b = {}, d = {}) {
  const s = await S();
  const namen = s.MODULE_NAMEN;
  const w = await waehlen(clientId, b, d, namen);
  if (w.antwort) return w.antwort;
  const z = w.ziel;
  letzter.set(clientId, { kennung: kennung(z), at: Date.now() });
  const titel = `${planSatz(z, namen)} für ${z.patient}`;
  const undo = (art, id, label) => (d.mitUndo ? d.mitUndo(art, { id, label }) : {});
  // Tatsachen an jeder Antwort zu diesem Plan: Kennung (so nimmt das Werkzeug sie im Feld plan wieder an), Planart, Nummer.
  const kopf = { plan: kennung(z), planart: z.modul, nummer: z.nummer };

  if (wahr(b.loeschen)) {
    const offen = offenLoeschen.get(clientId);
    const genannt = String(b.aenderung_id || "").trim();
    const passt = offen && offen.kennung === kennung(z) && Date.now() - offen.at <= 5 * 60 * 1000 && (!genannt || genannt === offen.id);
    if (!wahr(b.bestaetigt) || !passt) {
      if (z.status === "freigegeben" || (z.modul === "hkp" && z.status !== "wartet_auf_freigabe")) {
        return { ok: true, ...kopf, message: `Der ${titel} ist schon freigegeben. Löschen kann ich ihn per Sprache nicht – das geht nur in PlanR.` };
      }
      const id = randomUUID().slice(0, 8);
      offenLoeschen.set(clientId, { kennung: kennung(z), id, at: Date.now() });
      return { ok: true, needsConfirm: true, aenderungId: id, rueckfrage: "loeschen", ...kopf, message: `Soll ich den ${titel} über ${euroSprech(z.betrag)} wirklich löschen?` };
    }
    offenLoeschen.delete(clientId);
    if (istEntwurf(z)) {
      const r = d.entwurfVerwerfen ? await d.entwurfVerwerfen(clientId, z.entwurf).catch(() => ({ ok: false })) : { ok: false };
      if (!r.ok) {
        return { ok: false, ...kopf, message: r.grund === "abgeholt"
          ? `PlanR hat den Entwurf schon übernommen${r.nummer ? ` als ${r.nummer}` : ""}. Bitte dort löschen.` : "Den Entwurf konnte ich nicht verwerfen." };
      }
      log.info?.(`[plan-sprache] ${kennung(z)} verworfen`);
      return { ok: true, geloescht: true, ...kopf, message: `Erledigt: Der ${titel} ist verworfen.` };
    }
    if (z.modul === "hkp") {
      const h = await d.hkpLesen(clientId, z.nummer);
      if (!h || h.status !== "wartet_auf_freigabe") return { ok: false, ...kopf, message: "Diesen HKP kann ich nicht mehr löschen. Bitte in PlanR prüfen." };
      await d.hkpAktualisieren(clientId, h.id, { version: h.version, felder: { status: "verworfen" }, wer: "Clara", was: "per Sprache gelöscht" });
    } else {
      const r = await planr(clientId, "/api/intern/plan/loeschen", { body: { modul: z.modul, nummer: z.nummer } });
      if (!r.ok) return { ok: false, ...kopf, message: r.meldung || "Löschen hat in PlanR nicht geklappt. Der Plan ist noch da." };
    }
    log.info?.(`[plan-sprache] ${kennung(z)} gelöscht`);
    return { ok: true, geloescht: true, ...kopf, ...undo("plan_weg", kennung(z), `den ${titel}`), message: `Erledigt: Der ${titel} ist gelöscht.` };
  }

  // Wunschpreis als Zahl (hkp_plan_ablegen eigenanteil, Live 08.12.2026 "mach das auf ungefähr 2000 Euro"): der Regler
  // zielbetrag des Planers wird ohne Modell gestellt; geht der Betrag nicht, sagt der Planer selbst, was möglich ist.
  const ziel = betragVon(b.zielbetrag);
  const zielGilt = Number.isFinite(ziel) && ziel > 0;
  const text = String(b.text || "").trim() || (zielGilt ? `Gesamtsumme auf ${ziel} Euro stellen` : "");
  if (!text) return { ok: true, rueckfrage: "auftrag", ...kopf, message: `Was soll ich am ${titel} tun oder nachsehen?` };
  if (!z.inhalt) return { ok: true, ...kopf, message: `Den Inhalt vom ${titel} kennt PlanR noch nicht. Bitte den Plan einmal im Planer öffnen, dann kann ich daran arbeiten.` };
  const g = await laden(clientId, z, d);
  if (g.fehler) return { ok: true, ...kopf, message: g.fehler };
  // Der Aufrufer legt mit korrektur=true fest, dass der Auftrag das Prüfen und Korrigieren ist; das Modell allein entscheidet es nicht.
  const korrektur = wahr(b.korrektur);
  const zuege = [];
  const fragenMit = async (body) => {
    const antwort = zielGilt
      ? { ok: true, antwort: " ", schritte: [{ op: "schalter", name: "zielbetrag", wert: ziel }] }
      : await fragen(korrektur ? { ...body, korrektur: true } : body);
    zuege.push(antwort);
    return antwort;
  };
  const vorher = meldungenVon(s, z, g.plan, g);
  let l;
  try {
    l = await s.lauf({ modul: z.modul, plan: g.plan, einst: g.einst, gesperrt: g.gesperrt, text, verlauf: verlaufVon(clientId, z), fragen: fragenMit });
  } catch (err) {
    log.warn?.(`[plan-sprache] ${kennung(z)} nicht lesbar: ${String(err?.message || err).slice(0, 200)}`);
    return { ok: true, ...kopf, message: `Den ${titel} kann ich gerade nicht auswerten. Bitte in PlanR öffnen. Geändert habe ich nichts.` };
  }
  const gesagt = String(l.text || "").trim() || "Dazu habe ich gerade keine Antwort.";
  verlaufMerken(clientId, z, text, gesagt);
  const pruefung = korrektur || zuege.some((x) => x?.pruefung === true);
  // Rückfrage: das Programm fragt nach der Entscheidung der Praxis (doppelt, Ausschluss), oder das Modell fragt nach einer Angabe.
  const rueckfrage = l.frage ? "entscheidung" : !l.geaendert && zuege.at(-1)?.art === "rueckfrage" ? "angabe" : "";
  const stand = (hinweise) => (hinweise ? { offen: meldungenZahl({ hinweise }) } : {});
  const tatsachen = { ...kopf, ...(pruefung ? { pruefung: true } : {}), ...(rueckfrage ? { rueckfrage, auswahl: [] } : {}) };
  const a = abgleich(s, z, g);
  if (!a.gleich) log.info?.(`[plan-sprache] ${kennung(z)} Summe weicht ab: PlanR ${a.karte}, gerechnet ${a.gerechnet}${a.ohnePreise ? " (ohne Praxispreise)" : ""}`);
  if (!l.geaendert) {
    const hinweis = a.gleich ? "" : a.ohnePreise
      ? ` Achtung: In PlanR steht der Plan mit ${euroSprech(a.karte)}. Die Preise der Praxis für diesen Planer liegen mir noch nicht vor, meine Beträge können deshalb abweichen.`
      : ` Achtung: In PlanR steht der Plan noch mit ${euroSprech(a.karte)}; mit den heutigen Preisen der Praxis sind es ${euroSprech(a.gerechnet)}.`;
    return { ok: true, ...tatsachen, ...stand(vorher), message: `${gesagt}${hinweis}` };
  }
  if (!a.gleich && a.ohnePreise) {
    return { ok: true, ...tatsachen, ...stand(vorher), message: `Ändern kann ich den ${titel} per Sprache noch nicht: Die Preise der Praxis für diesen Planer liegen mir nicht vor, die Summe würde danach nicht stimmen. Bitte den Planer einmal in PlanR öffnen, dann geht es. Geändert habe ich nichts.` };
  }

  const e = await schreiben(clientId, z, l.plan, g.stand, d, { betrag: l.betrag, pvs: l.pvs, was: `per Sprache: ${l.getan.join("; ").slice(0, 300)}` });
  if (!e.ok) return { ok: false, ...kopf, message: e.meldung };
  const id = randomUUID().slice(0, 12);
  merker.set(id, { clientId, ziel: { modul: z.modul, nummer: z.nummer, ...(istEntwurf(z) ? { entwurf: z.entwurf } : {}) }, plan: g.plan, stand: e.stand, at: Date.now() });
  for (const [k, m] of merker) if (Date.now() - m.at > 2 * MERK_MS) merker.delete(k);
  log.info?.(`[plan-sprache] ${kennung(z)} geändert: ${l.getan.length} Schritte`);
  // Was die Änderung im Prüfmodul bewirkt hat, zählt das Programm am Plan vorher und nachher – auch, was neu dazugekommen ist.
  const nachher = meldungenVon(s, z, l.plan, g);
  const bericht = vorher && nachher ? pruefBericht(offenTexte(vorher), offenTexte(nachher)) : { text: "", behoben: 0, neu: [] };
  const frage = String(l.frage || "").trim();
  const ohneFrage = frage && gesagt.endsWith(frage) ? gesagt.slice(0, -frage.length).trim() : gesagt;
  const betraege = z.modul === "hkp" && e.summen ? { eigenanteil: e.summen.eigenanteil, gesamt: e.summen.gesamt, festzuschuss: e.summen.festzuschuss } : { gesamt: l.betrag };
  return {
    ok: true, geaendert: true, ...tatsachen, ...stand(nachher), behoben: bericht.behoben, neu: bericht.neu.slice(0, 12), betraege,
    ...undo("plan_ki", id, `die Änderung am ${titel}`),
    // Die Frage des Programms steht am Ende, hinter Bericht und Summe.
    message: `Erledigt. ${ohneFrage}${bericht.text ? ` ${punkt(bericht.text)}` : ""} ${summeSatz(z, l.betrag, e.summen)}${a.gleich ? "" : ` Vorher stand er in PlanR mit ${euroSprech(a.karte)}; gerechnet ist jetzt mit den heutigen Preisen der Praxis.`}${frage ? ` ${frage}` : ""}`,
  };
}

/** Rückgängig einer Änderung: den Plan von vorher zurückschreiben – nur wenn seitdem niemand sonst geändert hat. */
export async function planAenderungZurueck(clientId, id, d) {
  const m = merker.get(String(id));
  if (!m || m.clientId !== clientId) return { ok: false, grund: "fehlt" };
  const s = await S();
  const { betrag, pvs } = s.bewerten(m.ziel.modul, m.plan, (await laden(clientId, m.ziel, d)).einst);
  const e = await schreiben(clientId, m.ziel, m.plan, m.stand, d, { betrag, pvs, was: "per Sprache zurückgenommen (\"doch nicht\")" }).catch(() => ({ ok: false }));
  if (!e.ok) return { ok: false, grund: "veraltet" };
  merker.delete(String(id));
  verlaeufe.delete(`${clientId}|${kennung(m.ziel)}`);
  return { ok: true };
}

/** Rückgängig eines Löschens. */
export async function planWiederholen(clientId, id, d) {
  const [modul, ...rest] = String(id).split("|");
  const nummer = rest.join("|");
  if (modul === "hkp") {
    const h = await d.hkpLesen(clientId, nummer);
    if (!h || h.status !== "verworfen") return { ok: false };
    await d.hkpAktualisieren(clientId, h.id, { version: h.version, felder: { status: "wartet_auf_freigabe" }, wer: "Clara", was: "Löschen per Sprache zurückgenommen" });
    return { ok: true };
  }
  const r = await planr(clientId, "/api/intern/plan/zurueck", { body: { modul, nummer } });
  return { ok: r.ok };
}
