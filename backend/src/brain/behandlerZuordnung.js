// Fuer wen war der Anruf? (Michael 09.12.2026: "Zuordnung anhand der Telefonnummer". Dr. Patrikis hoerte am Handy
// alle offenen Rueckrufe der ganzen Praxis, auch die von Dr. Petsas.)
//
// Ein offener Punkt aus einem Anruf gehoert zu einem Behandler, wenn
//   1. der Anrufer ihn ausdruecklich nennt ("ob Doktor Petsas ihre Sachen fertig hat"), sonst
//   2. der Patient bei ihm seinen naechsten Termin hat, sonst seinen letzten. Der Patient kommt aus dem Fall selbst
//      oder ueber die Telefonnummer des Anrufers aus der Kartei (findPatientIdsByPhone). Passen mehrere Akten zur
//      Nummer und haben sie verschiedene Behandler, bleibt es offen.
// Alles andere gilt fuer die Praxis allgemein. Fuer den, der gerade mit Clara spricht, heisst das je Zeile:
// "ich" (sein Kalender), "kollege" (ein anderer Behandler) oder "praxis" (niemand bestimmtes).
//
// Nur Lesen. Schlaegt etwas fehl oder dauert es zu lange, kommt die Liste unveraendert zurueck.

import admin from "../firebase.js";
import { findPatientIdsByPhone } from "../clara/patientCatalog.js";

const s = (v) => String(v ?? "").trim();
const TITEL = "(?:dr\\.?|doktor|doc|zahnarzt|zahnaerztin|zahnärztin|frau doktor|herr doktor|herrn doktor)";
const OHNE = new Set(["dr", "med", "dent", "msc", "m.sc", "prof", "univ", "praxis", "zahnarzt", "zahnarztpraxis", "dres"]);
const MAX_TERMINE_JE_ABFRAGE = 30; // Firestore "in" nimmt hoechstens 30 Werte
const CACHE_MS = 10 * 60 * 1000;
const terminCache = new Map(); // `${clientId}|${patientId}` -> { zeit, termine }

function falten(t) {
  return s(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss");
}

/** Die Namensteile eines Kalenders, an denen man den Behandler im Text erkennt ("Dr. Theodosios Patrikis, M.Sc." -> patrikis, theodosios). */
export function namensteile(kalenderName) {
  return falten(kalenderName).replace(/[.,;:()]/g, " ").split(/\s+/)
    .filter((w) => w.length > 2 && !OHNE.has(w));
}

/**
 * Nennt der Text genau einen Behandler mit Titel ("Doktor Petsas", "Dr. Patrikis")? Liefert dessen Kalender oder null.
 * Ohne Titel zaehlt ein Name nicht: Patienten koennen so heissen wie ein Behandler.
 */
export function genannterKalender(text, kalender) {
  const t = falten(text);
  if (!t) return null;
  const treffer = (kalender || []).filter((k) => namensteile(k.name).some((teil) =>
    new RegExp(`${TITEL}\\s+(?:[a-z]+\\s+)?${teil.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(t)));
  return treffer.length === 1 ? treffer[0] : null;
}

/** Kalender aus den Terminen eines Patienten: der naechste kuenftige, sonst der letzte. */
export function kalenderAusTerminen(termine, nowMs = Date.now()) {
  const gueltig = (termine || []).filter((x) => x && s(x.calendarId) && Number.isFinite(x.startMs));
  const kuenftig = gueltig.filter((x) => x.startMs >= nowMs).sort((a, b) => a.startMs - b.startMs);
  if (kuenftig.length) return s(kuenftig[0].calendarId);
  const vergangen = gueltig.filter((x) => x.startMs < nowMs).sort((a, b) => b.startMs - a.startMs);
  return vergangen.length ? s(vergangen[0].calendarId) : "";
}

/**
 * Pure: Zuordnung einer Zeile.
 *   zeile          Zeile der Tagesliste (kurz, name, patientId, telefon, bereich)
 *   kalender       booking.calendars [{ id, name }]
 *   patientenIds   Akten zur Zeile (aus dem Fall oder ueber die Nummer)
 *   termineVon     patientId -> [{ startMs, calendarId }]
 * Liefert { calendarId, weg } mit weg "genannt" | "patient" | "nummer" | "", leer = Praxis allgemein.
 */
export function zuordnen(zeile, { kalender = [], patientenIds = [], termineVon = new Map(), ueberNummer = false, nowMs = Date.now() } = {}) {
  const genannt = genannterKalender(zeile?.kurz, kalender);
  if (genannt) return { calendarId: s(genannt.id), weg: "genannt" };
  const ids = [...new Set((patientenIds || []).map(s).filter(Boolean))];
  const kals = [...new Set(ids.map((id) => kalenderAusTerminen(termineVon.get(id), nowMs)).filter(Boolean))];
  if (kals.length === 1 && kalender.some((k) => s(k.id) === kals[0])) {
    return { calendarId: kals[0], weg: ueberNummer ? "nummer" : "patient" };
  }
  return { calendarId: "", weg: "" };
}

/** Pure: "ich" | "kollege" | "praxis" fuer den Kalender des Sprechenden. */
export function fuerWen(calendarId, eigenerKalender) {
  if (!s(calendarId)) return "praxis";
  if (!s(eigenerKalender)) return "praxis";
  return s(calendarId) === s(eigenerKalender) ? "ich" : "kollege";
}

async function termineLaden(clientId, locationId, patientIds) {
  const jetzt = Date.now();
  const raus = new Map();
  const fehlen = [];
  for (const id of patientIds) {
    const c = terminCache.get(`${clientId}|${id}`);
    if (c && jetzt - c.zeit < CACHE_MS) raus.set(id, c.termine);
    else fehlen.push(id);
  }
  const col = admin.firestore().collection("clients").doc(clientId).collection("locations").doc(locationId).collection("appointments");
  for (let i = 0; i < fehlen.length; i += MAX_TERMINE_JE_ABFRAGE) {
    const teil = fehlen.slice(i, i + MAX_TERMINE_JE_ABFRAGE);
    const snap = await col.where("patient.id", "in", teil).select("start", "patient.id", "calendar.id", "resourceId", "isDeleted").get();
    const je = new Map(teil.map((id) => [id, []]));
    for (const d of snap.docs) {
      const o = d.data() || {};
      if (o.isDeleted === true) continue;
      const pid = s(o.patient?.id);
      const start = o.start?.toMillis ? o.start.toMillis() : (o.start?._seconds ? o.start._seconds * 1000 : Date.parse(o.start));
      if (je.has(pid)) je.get(pid).push({ startMs: start, calendarId: s(o.calendar?.id || o.resourceId) });
    }
    for (const [id, termine] of je) { terminCache.set(`${clientId}|${id}`, { zeit: jetzt, termine }); raus.set(id, termine); }
  }
  return raus;
}

/**
 * Ergaenzt jede Zeile um `behandler` (Kalendername oder null), `zuordnung` (weg) und `fuerWen`.
 *   listen          Arrays von Zeilen (werden kopiert, nicht veraendert)
 *   booking         { locationId, calendars }
 *   eigenerKalender Kalender-ID des Sprechenden ("" = unbekannt: alles "praxis" ausser genannt/zugeordnet -> "praxis")
 * Wirft nicht; im Fehlerfall `null`.
 */
export async function behandlerErgaenzen(clientId, listen, { booking, eigenerKalender = "", nummerSuche = findPatientIdsByPhone, laden = termineLaden, nowMs = Date.now() } = {}) {
  try {
    const kalender = Array.isArray(booking?.calendars) ? booking.calendars : [];
    const locationId = s(booking?.locationId);
    if (!kalender.length || !locationId) return null;
    const alle = listen.flat().filter((z) => z && z.bereich === "patient");
    const idsJe = new Map();
    await Promise.all(alle.map(async (z) => {
      if (genannterKalender(z.kurz, kalender)) return;
      if (s(z.patientId)) { idsJe.set(z.id, { ids: [s(z.patientId)], ueberNummer: false }); return; }
      if (!s(z.telefon)) return;
      const ids = await nummerSuche(clientId, z.telefon, { limit: 3 }).catch(() => []);
      if (ids.length) idsJe.set(z.id, { ids, ueberNummer: true });
    }));
    const patienten = [...new Set([...idsJe.values()].flatMap((x) => x.ids))];
    const termineVon = patienten.length ? await laden(clientId, locationId, patienten) : new Map();
    const namen = new Map(kalender.map((k) => [s(k.id), s(k.name)]));
    return listen.map((liste) => (liste || []).map((z) => {
      if (!z || z.bereich !== "patient") return z;
      const quelle = idsJe.get(z.id) || { ids: [], ueberNummer: false };
      const r = zuordnen(z, { kalender, patientenIds: quelle.ids, termineVon, ueberNummer: quelle.ueberNummer, nowMs });
      return { ...z, behandler: namen.get(r.calendarId) || null, zuordnung: r.weg || null, fuerWen: fuerWen(r.calendarId, eigenerKalender) };
    }));
  } catch {
    return null;
  }
}
