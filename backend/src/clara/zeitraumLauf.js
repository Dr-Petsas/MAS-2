// Ablauf "Kalender vom ... bis ... fuellen" mit Firestore und Plattform (Regeln und reine Teile: zeitraumFuellen.js).
//
//   planen(clientId, {von, bis, calendarId})  Luecken + Pool der ersten Luecke + Pruefung bei der Plattform (liest nur)
//   starten(clientId, plan, wer)              legt den Zeitraum an und startet die erste Runde
//   takt(clientId)                            jede Minute: laufende Aktion auswerten, naechste Runde starten
//   stand(clientId)                           Bericht des juengsten Zeitraums (laufend oder fertig)

import admin from "../firebase.js";
import { masCollection } from "../tenant.js";
import { loadBooking } from "./booking.js";
import { lueckenFinden, passendFuerLuecke } from "./lueckeFuellen.js";
import { auftragFuer, kandidatenFuerLisa, plattform } from "./lueckeDelegieren.js";
import {
  RUNDE_HOECHSTENS, VORLAUF_MS, aktionUebernehmen, maskenZeitraum, alternativenFuer, liveAnsicht, lueckenAus, lueckenErgaenzen, tageVon, naechsteLuecke, poolFuerRunde, zeitraumBericht,
} from "./zeitraumFuellen.js";
import { log } from "../log.js";

const s = (v) => (v == null ? "" : String(v).trim());
const sammlung = (clientId) => masCollection(clientId, "mas_luecken_zeitraum");
const aktionRef = (clientId, locationId, id) => admin.firestore().collection("clients").doc(clientId)
  .collection("locations").doc(locationId).collection("lueckenAktionen").doc(id);

/** Alle Luecken im Zeitraum (die Suche kann hoechstens 7 Tage auf einmal). */
export async function lueckenImZeitraum(clientId, { von, bis, tage, calendarId = null }) {
  const gaps = [];
  for (let ab = 0; ab < tage; ab += 7) {
    const tag = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" })
      .format(new Date(new Date(`${von}T12:00:00Z`).getTime() + ab * 86_400_000));
    const fund = await lueckenFinden(clientId, { date: tag, horizonDays: Math.min(7, tage - ab), calendarId });
    if (!fund.ok) return { ok: false, luecken: [] };
    gaps.push(...fund.gaps);
  }
  return { ok: true, luecken: lueckenAus(gaps, { von, bis }) };
}

/** Wer in den letzten 60 Tagen in einem Zeitraum angerufen wurde (steht diesmal hinten). */
async function frueherAngerufen(clientId) {
  const snap = await sammlung(clientId).where("erstelltMs", ">=", Date.now() - 60 * 86_400_000).get().catch(() => null);
  return [...new Set((snap?.docs || []).flatMap((d) => d.data().angerufen || []))];
}

/** Wer gerade in einer laufenden Aktion der Praxis steckt (die Plattform wuerde den Start sonst ablehnen). */
async function inLaufendenAktionen(clientId, locationId) {
  const snap = await admin.firestore().collection("clients").doc(clientId).collection("locations").doc(locationId)
    .collection("lueckenAktionen").where("status", "==", "laeuft").get().catch(() => null);
  return (snap?.docs || []).flatMap((d) => (d.data().patienten || []).map((p) => p.patientId));
}

/** Pool fuer eine Luecke, frisch gelesen. */
export async function poolFuer(clientId, luecke, { angerufen = [], frueher = [], belegt = [], ganzHinten = [] } = {}) {
  const passend = await passendFuerLuecke(clientId, {
    date: luecke.date, calendarId: luecke.calendarId, startMin: luecke.startMin, minutes: luecke.minutes, ausser: angerufen, aeltesteZuerst: true,
  });
  if (!passend.ok) return [];
  return poolFuerRunde(kandidatenFuerLisa(passend.gruppen, Infinity), { angerufen, frueher, belegt, ganzHinten });
}

function rundenAuftrag(z, luecke, patienten, jetzt) {
  const a = auftragFuer({ ...luecke }, patienten, { clientId: z.clientId, locationId: z.locationId });
  // Aus der FillR-Maske: der Zusatz, den die Praxis fuer Lisa geschrieben hat, gilt fuer jede Runde.
  return { ...a, ...(s(z.text) ? { text: s(z.text) } : {}), alternativen: alternativenFuer(z.luecken, luecke, jetzt), zeitraumId: z.id };
}

/** Plant einen Zeitraum, startet nichts. */
export async function planen(clientId, { von, bis, tage, calendarId }) {
  const booking = await loadBooking(clientId).catch(() => null);
  if (!booking?.locationId) return { ok: false, grund: "Dazu fehlt mir die Buchungskonfiguration der Praxis." };
  const { ok, luecken } = await lueckenImZeitraum(clientId, { von, bis, tage, calendarId });
  if (!ok) return { ok: false, grund: "Die Lückensuche ist für diese Praxis nicht eingerichtet." };
  const jetzt = Date.now();
  const erste = naechsteLuecke(luecken, jetzt);
  const offen = luecken.filter((l) => l.status === "offen");
  if (!erste) return { ok: true, luecken: offen, erste: null, pool: [], booking };
  const z = { clientId, locationId: booking.locationId, luecken: offen, id: "plan" };
  const frueher = await frueherAngerufen(clientId);
  const belegt = await inLaufendenAktionen(clientId, booking.locationId);
  const pool = await poolFuer(clientId, erste, { frueher, belegt });
  let pruefung = null;
  if (pool.length) pruefung = await plattform({ ...rundenAuftrag(z, erste, pool.slice(0, RUNDE_HOECHSTENS), jetzt), aktion: "pruefen" });
  return { ok: true, luecken: offen, erste, pool, pruefung, booking };
}

/** Legt den Zeitraum an und startet die erste Runde. */
export async function starten(clientId, plan, wer) {
  const ref = sammlung(clientId).doc();
  const z = {
    id: ref.id, clientId, locationId: plan.locationId, von: plan.von, bis: plan.bis, calendarId: plan.calendarId || "",
    luecken: plan.luecken, angerufen: [], andereTage: [], aktionId: "", status: "laeuft", wer: s(wer),
    // Einzelne Luecke (Clara "fuell die Luecke um 10:15"): dieselbe Runde wie der Zeitraum, also ohne feste Grenze,
    // mit Nachladen, bis die Luecke voll ist (Michael 10.12.2026: "Wieso begrenzt du das auf 10 oder 20?").
    // `ausser`: wen der Arzt ausgenommen hat ("ja, aber nicht X"); wird nie angerufen.
    ...(plan.einzeln ? { einzeln: true, fenster: { startMs: plan.luecken[0]?.startMs || 0, endMs: plan.luecken[0]?.endMs || 0 } } : {}),
    ausser: (plan.ausser || []).map(s).filter(Boolean),
    // Abgewaehlte (Michael 11.12.2026): kommen ganz nach hinten, Lisa ruft sie erst an, wenn alle anderen durch sind.
    hinten: (plan.hinten || []).map(s).filter(Boolean),
    erstelltMs: Date.now(), geaendertMs: Date.now(), berichtetMs: 0, trocken: false, warteGrund: "",
  };
  await ref.set(z);
  await runde(z);
  await ref.set(z, { merge: true });
  return z;
}

/** Die FillR-Maske hat die erste Runde gestartet: ab jetzt laedt das MAS nach wie beim Sprachweg (Takt jede Minute). */
export async function ausMaske(clientId, daten) {
  const ref = sammlung(clientId).doc();
  const z = maskenZeitraum({ ...daten, id: ref.id, clientId });
  if (!z) return null;
  await ref.set(z);
  return z;
}

/** Fuer die Maske: der Zeitraum zu einer Luecke (per id oder Kalender und Beginn), mit den Aktionen aller Runden. */
export async function fuerMaske(clientId, { id = "", calendarId = "", startMs = 0 } = {}) {
  if (s(id)) {
    const d = await sammlung(clientId).doc(s(id)).get();
    return d.exists ? { ...d.data(), id: d.id } : null;
  }
  const snap = await sammlung(clientId).orderBy("erstelltMs", "desc").limit(30).get();
  const d = snap.docs.find((x) => x.data().einzeln && s(x.data().calendarId) === s(calendarId) && Number(x.data().fenster?.startMs) === Number(startMs));
  return d ? { ...d.data(), id: d.id } : null;
}

/** Stopp aus der Maske: dieser eine Zeitraum ist zu, ein laufender Anruf seiner Runde wird aufgelegt. */
export async function stoppenEiner(clientId, id) {
  for (let i = 0; i < 60 && laeuft.has(clientId); i += 1) await new Promise((r) => setTimeout(r, 500));
  laeuft.add(clientId);
  try {
    const ref = sammlung(clientId).doc(s(id));
    const d = await ref.get();
    if (!d.exists) return null;
    const z = { ...d.data(), id: d.id };
    if (z.status === "laeuft") await ref.set({ status: "gestoppt", gestopptMs: Date.now(), geaendertMs: Date.now() }, { merge: true });
    if (z.aktionId) {
      await plattform({ aktion: "stoppen", clientId, locationId: z.locationId, aktionId: z.aktionId })
        .catch((e) => log.warn("zeitraum.stopp_fehler", { clientId, aktionId: z.aktionId, error: s(e?.message).slice(0, 200) }));
    }
    return { ...z, status: z.status === "laeuft" ? "gestoppt" : z.status };
  } finally {
    laeuft.delete(clientId);
  }
}

/** Naechste Runde: frueheste offene Luecke, frischer Pool, eine Aktion. Aendert `z`. */
async function runde(z) {
  const jetzt = Date.now();
  for (;;) {
    const l = naechsteLuecke(z.luecken, jetzt);
    if (!l) { z.status = "fertig"; z.aktionId = ""; return; }
    const pool = await poolFuer(z.clientId, l, {
      angerufen: [...(z.angerufen || []), ...(z.ausser || [])], frueher: await frueherAngerufen(z.clientId), ganzHinten: z.hinten || [], belegt: await inLaufendenAktionen(z.clientId, z.locationId),
    });
    if (!pool.length) { l.status = "pool_leer"; continue; }
    try {
      const r = await plattform({ ...rundenAuftrag(z, l, pool.slice(0, RUNDE_HOECHSTENS), jetzt), aktion: "starten", wer: z.wer });
      z.aktionId = s(r?.aktion?.id);
      if (z.aktionId) z.aktionen = [...(z.aktionen || []), z.aktionId];
      z.trocken = z.trocken || !!r?.aktion?.trocken;
      z.warteGrund = "";
      return;
    } catch (e) {
      const satz = s(e?.message);
      if (!e?.abgelehnt) { z.warteGrund = "plattform_nicht_erreichbar"; return; }
      if (/inzwischen belegt|läuft schon eine Aktion/.test(satz)) { l.status = "zu"; l.wer = ""; continue; }
      if (/zu bald/.test(satz)) { l.status = "zu_kurzfristig"; continue; }
      // Ausserhalb der Anrufzeiten, Lisa ausgeschaltet usw.: warten und beim naechsten Takt noch einmal.
      z.warteGrund = satz.slice(0, 200);
      return;
    }
  }
}

const laeuft = new Set();

/** Jede Minute je Praxis: laufende Zeitraeume weiterfuehren. Billig, wenn keiner laeuft (eine Abfrage). */
export async function takt(clientId) {
  if (laeuft.has(clientId)) return;
  laeuft.add(clientId);
  try {
    const snap = await sammlung(clientId).where("status", "==", "laeuft").get();
    for (const d of snap.docs) {
      const z = { ...d.data(), id: d.id };
      const vorher = JSON.stringify(z);
      if (z.aktionId) {
        const a = await aktionRef(clientId, z.locationId, z.aktionId).get();
        const fertig = !a.exists || aktionUebernehmen(z, a.data(), Date.now());
        if (fertig) {
          z.aktionId = "";
          // Nach einer Buchung den Zeitraum neu einlesen: der Rest einer grossen Luecke wird zur neuen Luecke.
          const gebucht = a.exists && (a.data().patienten || []).some((p) => p.status === "termin" || p.status === "termin_anders");
          if (gebucht) {
            const frisch = await lueckenImZeitraum(clientId, { von: z.von, bis: z.bis, tage: tageVon(z.von, z.bis), calendarId: z.calendarId || null })
              .catch(() => ({ ok: false }));
            if (frisch.ok) {
              const n = lueckenErgaenzen(z, frisch.luecken.filter((l) => l.startMs - VORLAUF_MS > Date.now()));
              if (n) log.info("zeitraum.luecken_neu", { clientId, id: z.id, neu: n });
            }
          }
        }
      }
      if (!z.aktionId && z.status === "laeuft") await runde(z);
      if (JSON.stringify(z) !== vorher) {
        z.geaendertMs = Date.now();
        await d.ref.set(z, { merge: true });
        if (z.status !== "laeuft") log.info("zeitraum.ende", { clientId, id: z.id, status: z.status, angerufen: z.angerufen.length });
      }
    }
  } catch (e) {
    log.warn("zeitraum.takt_fehler", { clientId, error: String(e?.message || e).slice(0, 200) });
  } finally {
    laeuft.delete(clientId);
  }
}

/** Bericht des juengsten Zeitraums (fuer "wie weit ist Lisa?"). */
export async function stand(clientId) {
  const snap = await sammlung(clientId).orderBy("erstelltMs", "desc").limit(1).get();
  if (snap.empty) return null;
  const z = { ...snap.docs[0].data(), id: snap.docs[0].id };
  return { z, text: zeitraumBericht(z) };
}

/** Fertige, noch nicht gemeldete Zeitraeume (Bericht im naechsten Gespraech). */
export async function zuMelden(clientId, wer = "") {
  const snap = await sammlung(clientId).where("erstelltMs", ">=", Date.now() - 14 * 86_400_000).get();
  const name = s(wer).toLowerCase();
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }))
    .filter((z) => z.status !== "laeuft" && !z.berichtetMs && (!name || !z.wer || s(z.wer).toLowerCase() === name));
}

export async function gemeldet(clientId, ids) {
  for (const id of ids) await sammlung(clientId).doc(s(id)).set({ berichtetMs: Date.now() }, { merge: true }).catch(() => undefined);
}

/** Live-Ansicht des juengsten Zeitraums fuer den Flipscreen: laufend, oder fertig seit hoechstens 2 Stunden. */
export async function live(clientId) {
  const [snap, probe] = await Promise.all([
    sammlung(clientId).orderBy("erstelltMs", "desc").limit(1).get(),
    probeLive(clientId).catch(() => null),
  ]);
  let z = snap.empty ? null : { ...snap.docs[0].data(), id: snap.docs[0].id };
  if (z && z.status !== "laeuft" && Date.now() - (Number(z.geaendertMs) || 0) > 2 * 3_600_000) z = null;
  let aktion = null;
  if (z?.aktionId && z.locationId) {
    const a = await aktionRef(clientId, z.locationId, z.aktionId).get().catch(() => null);
    if (a?.exists) aktion = a.data();
  }
  const ansicht = liveAnsicht(z, aktion);
  // Das laufende Gespraech im Wortlaut (Michael 10.12.2026: "dass man die Transkripte in real-time mitlesen kann").
  const jetzt = (aktion?.patienten || []).find((p) => p.status === "wird_angerufen" && p.anrufId);
  if (ansicht.zeitraum?.aktuell && jetzt) {
    const st = await anrufLive(clientId, z.locationId, s(jetzt.anrufId), s(z.aktionId)).catch(() => null);
    if (st) ansicht.zeitraum.aktuell.gespraech = { name: s(jetzt.name), zustand: s(st.zustand), dauer: Number(st.dauer_s) || 0, zuege: (st.zuege || []).slice(-12) };
  }
  // Der Probeanruf an den Arzt: Wortlaut, erarbeitete Absprachen, Freigabe. Nur solange kein neuerer Lauf begonnen hat.
  if (probe && (!z || (Number(z.erstelltMs) || 0) < probe.ms)) ansicht.probe = probe;
  return ansicht;
}

// --- Probeanruf und Live-Wortlaut ------------------------------------------------------------------------------
const probeDoc = (clientId) => masCollection(clientId, "mas_luecken_probe").doc("aktuell");
const PROBE_ZEIGEN_MS = 45 * 60_000;
const LIVE_CACHE_MS = 2000;
const liveCache = new Map();

/** Merkt den Probeanruf, den Clara gestartet hat: der Flipscreen zeigt ihn live, auch nach Neustart. */
export async function probeMerken(clientId, { anrufId, locationId, calendarId, beispiel }) {
  await probeDoc(clientId).set({ anrufId: s(anrufId), locationId: s(locationId), calendarId: s(calendarId), beispiel: s(beispiel), ms: Date.now() });
}

/** Stand eines Anrufs bei der Plattform (Wortlaut, Ergebnis; im Probeanruf Absprachen und Freigabe), kurz gepuffert. */
export async function anrufLive(clientId, locationId, anrufId, aktionId = "") {
  const k = `${clientId}|${anrufId}`;
  const alt = liveCache.get(k);
  if (alt && Date.now() - alt.ms < LIVE_CACHE_MS) return alt.st;
  const st = await plattform({ aktion: "anrufstand", clientId, locationId, anrufId, ...(aktionId ? { aktionId } : {}) }, { zeitlimitMs: 8000 });
  liveCache.set(k, { ms: Date.now(), st });
  if (liveCache.size > 200) liveCache.delete(liveCache.keys().next().value);
  return st;
}

/** Der juengste Probeanruf fuer den Flipscreen (null: keiner in den letzten 45 Minuten). */
export async function probeLive(clientId) {
  const d = await probeDoc(clientId).get();
  const p = d.exists ? d.data() : null;
  if (!p?.anrufId || Date.now() - (Number(p.ms) || 0) > PROBE_ZEIGEN_MS) return null;
  const st = await anrufLive(clientId, p.locationId, p.anrufId).catch(() => null);
  return {
    anrufId: s(p.anrufId), beispiel: s(p.beispiel), ms: Number(p.ms) || 0,
    zustand: s(st?.zustand), dauer: Number(st?.dauer_s) || 0, zuege: (st?.zuege || []).slice(-14),
    absprachen: Array.isArray(st?.absprachen) ? st.absprachen : [], freigegeben: st?.freigegeben === true,
    neubeginn: Number(st?.neubeginn) || 0, gespeichert: st?.gespeichert === true,
  };
}

/**
 * "Clara, stopp das Lueckenfuellen" (Michael 07.12.2026): laufende Zeitraeume beenden und jede laufende Lisa-Aktion,
 * die Clara angelegt hat, bei der Plattform stoppen (ein laufender Anruf wird aufgelegt). Wartet auf den Takt, damit
 * er nicht gleichzeitig eine neue Runde startet.
 */
export async function stoppenAlle(clientId, locationId) {
  for (let i = 0; i < 60 && laeuft.has(clientId); i += 1) await new Promise((r) => setTimeout(r, 500));
  laeuft.add(clientId);
  const aus = { zeitraeume: 0, aktionen: 0, fehler: 0 };
  try {
    const snap = await sammlung(clientId).where("status", "==", "laeuft").get();
    for (const d of snap.docs) {
      await d.ref.set({ status: "gestoppt", gestopptMs: Date.now(), geaendertMs: Date.now() }, { merge: true });
      aus.zeitraeume += 1;
    }
    const orte = [...new Set([s(locationId), ...snap.docs.map((d) => s(d.data().locationId))].filter(Boolean))];
    for (const ort of orte) {
      const laufend = await admin.firestore().collection("clients").doc(clientId).collection("locations").doc(ort)
        .collection("lueckenAktionen").where("status", "==", "laeuft").get();
      for (const a of laufend.docs) {
        if (!s(a.data().erstelltVon).startsWith("clara")) continue; // Aktionen aus der Maske bleiben
        try {
          await plattform({ aktion: "stoppen", clientId, locationId: ort, aktionId: a.id });
          aus.aktionen += 1;
        } catch (e) {
          aus.fehler += 1;
          log.warn("zeitraum.stopp_fehler", { clientId, aktionId: a.id, error: s(e?.message).slice(0, 200) });
        }
      }
    }
  } finally {
    laeuft.delete(clientId);
  }
  return aus;
}
