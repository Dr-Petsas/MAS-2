// Clara fuellt eine Luecke, indem sie Lisa beauftragt (Michael 07.12.2026: "Clara soll Luecken fuellen lernen
// durch delegieren an Lisa").
//
// Ablauf im Gespraech (Werkzeug luecken_fuellen, aktion start, Art "zwei"):
//   1. ohne confirm: dieselbe Luecke und dieselben Vorschlaege wie bei "passende" (mit Pruefung gegen bevorstehende
//      Termine). Wer schon einen Termin vor sich hat, keine Telefonnummer hat oder bei dem der Anlass erst gewaehlt
//      werden muesste, faellt heraus. Die Plattform prueft (liest nur): Lisa bereit, Anruffenster, wer anrufbar ist,
//      Thema des Anrufs. Clara nennt Thema und Kandidaten und fragt.
//   2. mit confirm: genau dieser gemerkte Vorschlag wird gestartet, ueber denselben Weg wie die Maske im Kalender
//      (Cloud Function lueckeFuellenMas -> aktionStarten). Ohne gemerkten Vorschlag startet nichts.
//
// Die Plattform erkennt MAS an einem von Google ausgestellten Ausweis seines Dienstkontos (ID-Token mit der
// Adresse der Function als Zielgruppe); es gibt kein gemeinsames Geheimnis.

import { berlinMs } from "../brain/zurueckstellen.js";

export const LUECKE_MAS_ZIEL = "https://europe-west3-docgenda.cloudfunctions.net/lueckeFuellenMas";
// Keine feste Grenze mehr (Michael 10.12.2026: "Wieso begrenzt du das auf 10 oder 20?", 07.12.: "Anrufen bis
// erledigt"). Lisa arbeitet in Runden (zeitraumFuellen RUNDE_HOECHSTENS) und laedt nach, bis die Luecke voll ist.
export const HOECHSTENS_ANRUFE = Infinity;
const MERKEN_MS = 15 * 60_000;
const s = (v) => (v == null ? "" : String(v).trim());

/** Pure: wen Lisa fuer diese Luecke anruft, am laengsten Faellige zuerst. Felder wie die Maske sie schickt. */
export function kandidatenFuerLisa(gruppen, max = HOECHSTENS_ANRUFE) {
  const zeilen = [];
  for (const g of gruppen || []) {
    for (const p of g.patienten || []) {
      if (!p?.patientId || !p.telefon) continue;
      if (p.naechster_termin) continue;
      // Wie in der Function (anlassBrauchtWahl): liefert der Abgleich Felder und ist der Anlass nicht sicher, muesste
      // erst jemand waehlen. Das kann Clara nicht fuer den Arzt: der Patient bleibt fuer die Maske.
      const geliefert = p.anlass_abgleich !== undefined || p.anlass_sicher !== undefined || p.anlass_kandidaten !== undefined;
      if (geliefert && p.anlass_sicher !== true) continue;
      zeilen.push({ p, grund: s(g.besuchsgrund), grundId: s(g.visitMotiveId) });
    }
  }
  const gesehen = new Set();
  return zeilen
    .filter((z) => z.grundId && !gesehen.has(z.p.patientId) && gesehen.add(z.p.patientId))
    // Kuerzlich Angerufene (gemeinsamer Anrufstand) hinten, sonst wer am laengsten nicht da war zuerst.
    .sort((a, b) => (a.p.kuerzlich_angerufen ? 1 : 0) - (b.p.kuerzlich_angerufen ? 1 : 0)
      || (Number(b.p.overdueDays) || 0) - (Number(a.p.overdueDays) || 0))
    .slice(0, max)
    .map(({ p, grund, grundId }) => ({
      patientId: s(p.patientId), name: s(p.name), grundId, grundName: grund, overdueDays: Number(p.overdueDays) || 0,
      ...(p.kuerzlich_angerufen ? { kuerzlichAngerufen: true } : {}),
      quelle: s(p.quelle), anlass: s(p.faellig), kampagne: s(p.kampagne),
      ...(p.letzter_besuch ? { letzter_besuch: p.letzter_besuch } : {}),
      ...(p.kontrollgrund ? { kontrollgrund: p.kontrollgrund } : {}),
      ...(p.anlass_quelle ? { anlass_quelle: p.anlass_quelle } : {}),
      ...(Number.isInteger(p.kontrollabstand_monate) ? { kontrollabstand_monate: p.kontrollabstand_monate } : {}),
      ...(p.quelle === "recall" && Number.isInteger(p.overdueDays) && p.overdueDays >= 0 ? { faellig_tage: p.overdueDays } : {}),
      ...(p.anlass_abgleich !== undefined ? { anlass_abgleich: p.anlass_abgleich } : {}),
      ...(p.anlass_sicher !== undefined ? { anlass_sicher: p.anlass_sicher } : {}),
    }));
}

/** Pure: der Auftrag an die Plattform fuer diese Luecke. */
export function auftragFuer(luecke, patienten, { clientId, locationId }) {
  const startMs = berlinMs(s(luecke.date), Number(luecke.startMin) || 0);
  return {
    clientId, locationId, calendarId: s(luecke.calendarId), behandler: s(luecke.calendarName), zeitzone: "Europe/Berlin",
    startMs, endMs: startMs + (Number(luecke.minutes) || 0) * 60_000, patienten, weg: "anruf", text: "",
  };
}

const namenListe = (namen) => (namen.length <= 1 ? namen.join("") : `${namen.slice(0, -1).join(", ")} und ${namen[namen.length - 1]}`);

/** Pure: Sprechtext der Vorschau. `pruefung` ist die Antwort der Plattform (aktion pruefen). */
export function vorschauSatz(wo, patienten, pruefung) {
  const lisa = pruefung?.lisa || {};
  if (lisa.sperre) return { start: false, text: `Lisa kann für ${wo} gerade nicht anrufen: ${s(lisa.sperre)} Angelegt ist nichts.` };
  const erreichbar = pruefung?.erreichbar || {};
  const anrufbar = patienten.filter((p) => erreichbar[p.patientId]?.anruf !== false);
  if (!anrufbar.length) return { start: false, text: `Für ${wo} ist niemand dabei, den Lisa anrufen kann. Angelegt ist nichts.` };
  const thema = s(pruefung?.lisaVorschau?.thema);
  const vorn = anrufbar.slice(0, 3).map((p) => p.name);
  const rest = anrufbar.length - vorn.length;
  const fenster = !lisa.imFenster && lisa.fenster ? ` ${s(lisa.fenster)}` : "";
  const probe = lisa.trocken ? " Lisa ist im Probebetrieb: es wird niemand wirklich angerufen." : "";
  const zahl = anrufbar.length === 1 ? "Ein Patient passt" : `${anrufbar.length} Patienten passen`;
  return {
    start: true,
    anrufbar,
    text: `Lisa würde für ${wo} anrufen${thema ? `, Thema: ${thema}` : "."} ${zahl}, wer am längsten nicht da war, zuerst: ${rest > 0 ? `${vorn.join(", ")} und ${rest} weitere` : namenListe(vorn)}. `
      + `Wer schon einen Termin vor sich hat, ist nicht dabei, und niemand wird zweimal angerufen. Sie ruft an, bis einer zusagt.${fenster}${probe} Soll Lisa loslegen?`,
  };
}

// Gemerkter Vorschlag je Praxis: das Ja startet genau ihn.
const gemerkt = new Map();
export function merken(clientId, eintrag, jetzt = Date.now()) { gemerkt.set(clientId, { ...eintrag, ms: jetzt }); }
export function holen(clientId, jetzt = Date.now()) {
  const e = gemerkt.get(clientId);
  // Nach dem Probeanruf laenger: das Einstellen mit Lisa kann mit Korrekturen dauern.
  if (!e || jetzt - e.ms > (e.probe ? 4 * MERKEN_MS : MERKEN_MS)) return null;
  return e;
}
/** Praxen, deren Vorschlag einen Probeanruf hatte und noch auf den Start wartet. */
export function mitProbeanruf() {
  return [...gemerkt.entries()].filter(([k, e]) => !k.includes(":") && e?.probe?.anrufId && !e.startet).map(([k]) => k);
}
export function vergessen(clientId) { gemerkt.delete(clientId); }

// --- Bericht im naechsten Gespraech (Michael 07.12.2026: "Clara soll dann auch bei Gelegenheit, also dem naechsten
// Gespraech, sagen welche Patienten sie einbestellt hat"). Gemeldet wird jede von Clara gestartete Aktion einmal,
// sobald sie zu Ende ist; danach traegt sie `claraBerichtetMs`.

const TZ = "Europe/Berlin";
const tagZeit = (ms) => {
  const d = new Date(ms);
  const tag = new Intl.DateTimeFormat("de-DE", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d);
  const zeit = new Intl.DateTimeFormat("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(d);
  return `${tag} um ${zeit} Uhr`;
};

/** Pure: welche Aktionen gemeldet werden. `wer` leer = alle von Clara gestarteten. */
export function zuBerichten(aktionen, wer = "") {
  const name = s(wer).toLowerCase();
  return (aktionen || []).filter((a) => {
    const von = s(a?.erstelltVon);
    if (!von.startsWith("clara")) return false;
    if (a.status === "laeuft" || a.claraBerichtetMs) return false;
    const fuer = von.includes(":") ? von.slice(von.indexOf(":") + 1).trim().toLowerCase() : "";
    return !name || !fuer || fuer === name;
  });
}

const namenNorm = (x) => s(x).toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z ]+/g, " ").split(/\s+/).filter((w) => w.length > 2);
/** Gleich klingend genug ("Sigiani" zu "Sigianni", "Johannes" zu "Ioannis"): gleicher Anfang und kaum Abstand. */
function aehnlich(a, b) {
  if (a === b) return true;
  if (a.slice(0, 3) !== b.slice(0, 3) && a.slice(-3) !== b.slice(-3)) return false;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return false;
  let vor = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const jetzt = [i];
    for (let j = 1; j <= n; j++) jetzt[j] = Math.min(vor[j] + 1, jetzt[j - 1] + 1, vor[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    vor = jetzt;
  }
  return vor[n] <= Math.max(1, Math.floor(Math.max(m, n) / 4));
}

/**
 * Pure: Patienten ohne die, die der Arzt ausgenommen hat ("Ja, aber nicht Johannes Sigiani", Michael 10.12.2026).
 * Ein Name trifft, wenn sein Nachname (letztes Wort) zu einem Wort des Patientennamens passt. raus = die Ausgenommenen.
 */
export function ohneAusgenommene(patienten, ohne) {
  const liste = (Array.isArray(ohne) ? ohne : [ohne]).map(namenNorm).filter((w) => w.length);
  if (!liste.length) return { patienten, raus: [] };
  const raus = [];
  const bleiben = patienten.filter((p) => {
    const woerter = namenNorm(p.name);
    const treffer = liste.some((n) => woerter.some((w) => aehnlich(w, n[n.length - 1])));
    if (treffer) raus.push(p);
    return !treffer;
  });
  return { patienten: bleiben, raus };
}

/**
 * Karte fuer die Flipscreen: wen Lisa der Reihe nach anrufen wuerde (Michael 10.12.2026: "Patienten auf der Flipscreen").
 * Die ganze Liste steht live und antippbar im Kalender-Feld (kalender-live.js); die Karte nennt nur den Anfang.
 */
export function vorschauKarte(wo, patienten, hinten = []) {
  const h = new Set(hinten.map(s));
  return {
    kind: "luecke_vorschau", tag: "Lisa · Vorschlag", title: `Lücke ${s(wo)}`, heading: "Lisa ruft der Reihe nach an",
    items: patienten.slice(0, 12).map((p, i) => ({ icon: "person", level: h.has(s(p.patientId)) ? "muted" : "info",
      text: `${i + 1}. ${s(p.name)}${p.grundName ? ` · ${s(p.grundName)}` : ""}${h.has(s(p.patientId)) ? " · hinten angestellt" : ""}` })),
    footer: `${patienten.length > 12 ? `… und ${patienten.length - 12} weitere, insgesamt ${patienten.length}. ` : ""}Antippen stellt jemanden nach hinten. Oder sagen Sie Clara: „ohne …“`,
  };
}

// --- Auswahl wie in der FillR-Maske (Michael 11.12.2026: "abwaehlen statt anwaehlen, die abgewaehlten kommen ganz nach
// hinten"). Alle Passenden sind gewaehlt, aelteste zuerst. Abgewaehlt heisst: Lisa ruft erst an, wenn alle anderen
// durch sind. Nur wer ausdruecklich gar nicht angerufen werden soll, ist ausgenommen. Gleiche Regeln fuer Sprache,
// Flipscreen und Maske.

/** Pure: die Anrufreihe. Erst die Gewaehlten in ihrer Reihenfolge, dann die nach hinten Gestellten; Ausgenommene fehlen. */
export function anrufReihe(alle, { hinten = [], ausser = [] } = {}) {
  const h = new Set(hinten.map(s));
  const a = new Set(ausser.map(s));
  const rest = (alle || []).filter((p) => !a.has(s(p.patientId)));
  return [...rest.filter((p) => !h.has(s(p.patientId))), ...rest.filter((p) => h.has(s(p.patientId)))];
}

/**
 * Pure: einen Vorschlag aendern. nachHinten/garNicht: Namen, wie der Arzt sie Clara sagt; umschalten: eine patientId
 * vom Flipscreen (nach hinten, oder wieder nach vorn). Gibt den neuen Vorschlag und wer sich dabei geaendert hat.
 */
export function vorschlagAendern(v, { nachHinten = [], garNicht = [], umschalten = "" } = {}) {
  const alle = v?.alle || v?.auftrag?.patienten || [];
  let ausser = [...new Set((v?.ausser || []).map(s))];
  let hinten = (v?.hinten || []).map(s).filter((id) => !ausser.includes(id));
  const neuRaus = ohneAusgenommene(alle.filter((p) => !ausser.includes(s(p.patientId))), garNicht).raus;
  ausser = [...ausser, ...neuRaus.map((p) => s(p.patientId))];
  hinten = hinten.filter((id) => !ausser.includes(id));
  const neuHinten = ohneAusgenommene(alle.filter((p) => !ausser.includes(s(p.patientId)) && !hinten.includes(s(p.patientId))), nachHinten).raus;
  hinten = [...hinten, ...neuHinten.map((p) => s(p.patientId))];
  let nachVorn = null;
  const id = s(umschalten);
  if (id && alle.some((p) => s(p.patientId) === id) && !ausser.includes(id)) {
    if (hinten.includes(id)) { hinten = hinten.filter((x) => x !== id); nachVorn = alle.find((p) => s(p.patientId) === id); }
    else { hinten = [...hinten, id]; neuHinten.push(alle.find((p) => s(p.patientId) === id)); }
  }
  const patienten = anrufReihe(alle, { hinten, ausser });
  return {
    vorschlag: { ...v, alle, hinten, ausser, auftrag: { ...(v?.auftrag || {}), patienten } },
    neuHinten, neuRaus, nachVorn,
  };
}

/** Pure: eine Seite der Liste fuer den Flipscreen (Endlosliste: der Bildschirm laedt beim Scrollen nach). */
export function vorschlagSeite(v, { ab = 0, anzahl = 40 } = {}) {
  const reihe = v?.auftrag?.patienten || [];
  const h = new Set((v?.hinten || []).map(s));
  const von = Math.max(0, Number(ab) || 0);
  return {
    wo: s(v?.wo), gesamt: reihe.length, ab: von, hintenZahl: h.size, ausgenommen: (v?.ausser || []).length,
    patienten: reihe.slice(von, von + Math.max(1, Math.min(200, Number(anzahl) || 40))).map((p, i) => ({
      patientId: s(p.patientId), name: s(p.name), grund: s(p.grundName), nr: von + i + 1, hinten: h.has(s(p.patientId)),
    })),
  };
}

/** Pure: ein Satz je Aktion, ohne Wertung, nur was die Aktion sagt. */
export function berichtSatz(a) {
  const wann = tagZeit(Number(a.startMs) || 0);
  const leute = Array.isArray(a.patienten) ? a.patienten : [];
  const drin = leute.filter((p) => p.status === "termin").map((p) => s(p.name));
  const anders = leute.filter((p) => p.status === "termin_anders").map((p) => {
    const m = /(\d{2})\.(\d{2})\.\d{4} um (\d{1,2}:\d{2})/.exec(s(p.hinweis));
    return m ? `${s(p.name)} am ${Number(m[1])}.${Number(m[2])}. um ${m[3]} Uhr` : s(p.name);
  });
  const teile = [];
  if (drin.length) teile.push(`Lücke geschlossen: ${namenListe(drin)} ${drin.length === 1 ? "kommt" : "kommen"}`);
  else if (a.status === "gefuellt") teile.push("die Lücke ist inzwischen belegt");
  else teile.push("die Lücke ist offen geblieben");
  if (anders.length) teile.push(`an einem anderen Tag gebucht ${anders.length === 1 ? "hat" : "haben"} ${namenListe(anders)}`);
  if (a.trocken) teile.push("das war ein Probelauf ohne echte Anrufe");
  return `Zur Lücke am ${wann}: ${teile.join("; ")}.`;
}

/** Aufruf der Plattform mit dem Ausweis des Dienstkontos. */
export async function plattform(auftrag, { zeitlimitMs = 60_000 } = {}) {
  const { GoogleAuth } = await import("google-auth-library");
  const client = await new GoogleAuth().getIdTokenClient(LUECKE_MAS_ZIEL);
  const kopf = await client.getRequestHeaders(LUECKE_MAS_ZIEL);
  const auth = typeof kopf?.get === "function" ? kopf.get("Authorization") : kopf?.Authorization || kopf?.authorization;
  const r = await fetch(LUECKE_MAS_ZIEL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: auth },
    body: JSON.stringify(auftrag),
    signal: AbortSignal.timeout(zeitlimitMs),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const fehler = new Error(s(j?.grund) || `HTTP ${r.status}`);
    fehler.abgelehnt = r.status === 400;
    throw fehler;
  }
  return j;
}

/** Pure: die Nummer, die der Arzt Clara fuer den Probeanruf genannt hat (Ziffern, fuehrendes +). Leer, wenn keine taugt. */
export function probeNummerAus(wert) {
  const roh = s(wert).replace(/^00/, "+");
  const ziffern = roh.replace(/[^\d]/g, "");
  if (ziffern.length < 6 || ziffern.length > 16) return "";
  return `${roh.startsWith("+") ? "+" : ""}${ziffern}`;
}
