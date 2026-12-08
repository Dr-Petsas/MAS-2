// ============================================================================
// NAMENSKATALOG DER PRAXIS — "klein hoeren, gross suchen" (Dr. Petsas 04.08.2026)
//
// Warum es das gibt
// -----------------
// Live-Anruf 04.08.2026: Dr. Petsas nannte "Ouafa El Hajjami" voellig korrekt.
// Die Suche fand NICHTS — weder ueber den ganzen Namen noch ueber "El Hajjami"
// noch ueber "Hajjami". Nur der Vorname allein fuehrte zum Ziel. Clara bot
// daraufhin minutenlang dieselben falschen "El"-Treffer an.
//
// Ursache (an der echten Kartei geprueft): Die Plattform legt zu jedem Patienten
// Suchbegriffe ab — aber nur Anfangsstuecke des GANZEN Vor- und Nachnamens:
//     "el hajjami", "el hajjam", ... , "el"
// Das Wort "hajjami" steht dort NIE. Bei Doppelnamen (El, Van, De, Ben, Bindestrich)
// ist der unterscheidende Teil damit unauffindbar. In einer Zahnarztpraxis sind
// solche Namen der Normalfall, nicht die Ausnahme.
//
// Die Loesung
// -----------
// Zwei getrennte Aufgaben, die bisher vermischt wurden:
//   HOEREN  bleibt klein und scharf — die Namensliste fuer die Spracherkennung
//           umfasst weiter nur das Terminfenster (ein grosser Dump machte die
//           Erkennung nachweislich schlechter, Versuch 22.07.2026).
//   SUCHEN  wird gross — dieser Katalog haelt ALLE Namen der Praxis lokal, je
//           Name samt Klang-Schluessel PRO WORT. Damit findet "Hajjami" die
//           Patientin, obwohl der Plattform-Index das Wort nicht kennt.
//
// Kosten (der Grund fuer die strengen Bremsen)
// --------------------------------------------
// Die Kartei hat hier 13.298 Akten. Ein voller Durchlauf kostet rund 0,008 EUR.
// Einmal taeglich sind das ~0,25 EUR im Monat je Praxis — vertretbar. Damit das
// so bleibt:
//   * der Katalog liegt auf Platte und ueberlebt jeden Neustart,
//   * er wird hoechstens einmal pro TTL (Standard 24 h) neu geladen,
//   * ein laufender Aufbau wird geteilt (nie zwei Durchlaeufe gleichzeitig),
//   * bei Fehlern bleibt der alte Katalog gueltig statt sofort neu zu lesen,
//   * eine Obergrenze deckelt sehr grosse Karteien.
// Erinnerung an den Vorfall 03.08.2026: NICHT der Katalog war teuer, sondern ein
// Abruf, der die Kartei alle paar Sekunden neu durchsuchte. Genau das verhindern
// die Bremsen hier.
//
// Mandantenfaehig
// ---------------
// Alles ist nach Mandant UND Standort geschluesselt — Speicher, Datei, Sperre.
// Es gibt keinen gemeinsamen Zustand, keine geteilte Liste. Tausend Praxen
// koennen nebeneinander laufen, ohne sich zu sehen.
// ============================================================================

import fs from "node:fs/promises";
import path from "node:path";
import admin from "firebase-admin";

import { koelnerPhonetikToken } from "./phonetics.js";
import { loadBooking } from "./booking.js";

// --- Stellschrauben (per Umgebung ueberschreibbar) --------------------------
const TTL_MS = Math.max(
  60 * 60 * 1000,
  Number(process.env.CLARA_PATIENT_CATALOG_TTL_MS || 24 * 60 * 60 * 1000),
);
const MAX_PATIENTS = Math.max(
  500,
  Number(process.env.CLARA_PATIENT_CATALOG_CAP || 60000),
);
const PAGE_SIZE = 2000;
const CACHE_DIR = process.env.CLARA_PATIENT_CATALOG_DIR
  || path.join(process.cwd(), ".cache", "patient-catalog");

// Namensteilchen tragen nichts zur Unterscheidung bei. Sie duerfen einen Treffer
// NIE allein begruenden — sonst liefert "El Hajjami" das halbe Alphabet (genau
// der Fehler aus dem Live-Anruf).
export const PARTICLES = new Set([
  "el", "al", "ale", "ben", "bin", "ibn", "abu", "abd", "van", "von", "der",
  "den", "de", "di", "da", "do", "du", "le", "la", "los", "las", "dos", "das",
  "mac", "mc", "ter", "zu", "zum", "zur", "auf", "am", "im", "st", "y", "e",
]);

/** @type {Map<string, {at:number, locationId:string, entries:Array, index:Map<string,number[]>, count:number, truncated:boolean}>} */
const memory = new Map();
/** @type {Map<string, Promise<any>>} laufende Aufbauten (verhindert Doppellesen) */
const inflight = new Map();

// ---------------------------------------------------------------------------
// REINE FUNKTIONEN (kein I/O — direkt testbar)
// ---------------------------------------------------------------------------

/** Namen in vergleichbare Woerter zerlegen ("El-Hajjami" -> ["el","hajjami"]). */
export function nameTokens(name) {
  return String(name || "")
    .replace(/ß/g, "ss")
    .replace(/ä/gi, "ae").replace(/ö/gi, "oe").replace(/ü/gi, "ue")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

/** Ist das Wort unterscheidungskraeftig (kein Namensteilchen)? */
export function isMeaningful(token) {
  return token.length >= 3 && !PARTICLES.has(token);
}

/**
 * Klang-Schluessel eines Katalog-Eintrags: ein Code JE WORT von Vor- und
 * Nachname. Genau das ist der Unterschied zum Plattform-Index — dort existiert
 * nur der ganze Nachname am Stueck.
 */
export function entryCodes(firstName, lastName) {
  const out = [];
  const seen = new Set();
  for (const t of nameTokens(`${lastName || ""} ${firstName || ""}`)) {
    const c = koelnerPhonetikToken(t);
    if (!c || seen.has(c)) continue;
    seen.add(c);
    out.push(c);
  }
  return out;
}

const schreibForm = (s) => s.replace(/tz/g, "ts").replace(/z/g, "s").replace(/ck/g, "k")
  .replace(/ph/g, "f").replace(/th/g, "t").replace(/y/g, "i");

/**
 * Gleicher Anfangsbuchstabe und hoechstens 1 (ab 7 Buchstaben: 2)
 * Buchstaben Abstand — "petzers" ~ "petzas", nicht "psarris".
 */
export function schreibNah(a, b) {
  if (!a || !b || a === b || a[0] !== b[0]) return false;
  // Live 06.10.2026: "Petzers" fuer "Petsas" – z/tz/s hoert Parakeet nicht auseinander.
  if (process.env.MAS_CATALOG_SCHREIBFORM !== "0") {
    a = schreibForm(a);
    b = schreibForm(b);
    if (a === b) return true;
  }
  if (a.length < 5 || b.length < 5) return false;
  const max = Math.min(a.length, b.length) >= 6 && Math.max(a.length, b.length) >= 7 ? 2 : 1;
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

/** Nachschlagewerk Klang-Code -> Positionen im Katalog. */
export function buildIndex(entries) {
  const index = new Map();
  for (let i = 0; i < entries.length; i++) {
    for (const c of entries[i].c || []) {
      let bucket = index.get(c);
      if (!bucket) { bucket = []; index.set(c, bucket); }
      bucket.push(i);
    }
  }
  return index;
}

/**
 * Den gesprochenen Namen im Katalog suchen.
 *
 * Bewertung, absichtlich einfach und nachvollziehbar:
 *   +5  Wort stimmt buchstabengetreu ueberein
 *   +3  Wort klingt gleich (Koelner Phonetik) — faengt Verhoerer ab
 *   +2  zusaetzlich, wenn der Treffer im NACHNAMEN sitzt
 *   +0  Namensteilchen ("El", "van") — zaehlen nie fuer sich
 * Ein Eintrag kommt nur in die Auswahl, wenn mindestens EIN
 * unterscheidungskraeftiges Wort passt.
 *
 * @param {string} spoken            gehoerter Name
 * @param {Array} entries            Katalog-Eintraege {i,f,l,c}
 * @param {Map<string,number[]>} index
 * @param {{limit?:number}} [opts]
 */
export function catalogMatch(spoken, entries, index, opts = {}) {
  const limit = Math.max(1, opts.limit || 8);
  const spokenTokens = nameTokens(spoken);
  if (!spokenTokens.length) return [];
  const meaningful = spokenTokens.filter(isMeaningful);
  if (!meaningful.length) return []; // nur Teilchen gesprochen -> keine Suche

  // Kandidaten ueber die Klang-Codes der bedeutungstragenden Woerter einsammeln.
  const spokenCodes = new Map(); // code -> Wort
  for (const t of meaningful) {
    const c = koelnerPhonetikToken(t);
    if (c) spokenCodes.set(c, t);
  }
  // STT trennt zusammengesetzte Nachnamen ("Muhamedjanowa" -> "Muhammad
  // Janova"). Der zusammengeschriebene Klang muss denselben Eintrag finden,
  // sonst gewinnen Klang-Zufaelle auf dem abgespaltenen Stueck ("Janova"
  // ~ "Amofa" / "Hanifi") — Vorfall 14.08.2026.
  let joined = "";
  if (meaningful.length >= 2) {
    joined = meaningful.join("");
    if (joined.length >= 8) {
      const jc = koelnerPhonetikToken(joined);
      if (jc) spokenCodes.set(jc, joined);
    } else {
      joined = "";
    }
  }
  const candIdx = new Set();
  for (const c of spokenCodes.keys()) {
    for (const i of index.get(c) || []) candIdx.add(i);
  }
  // Schreib-Naehe im Nachnamen (Live 05.10.2026): "Petzers" klingt nach
  // Koelner Phonetik wie "Psarris", nicht wie "Petzas" (das r zaehlt).
  const editNah = process.env.MAS_CATALOG_EDIT === "0" ? [] : meaningful.filter((t) => t.length >= 5);
  if (editNah.length) {
    for (let i = 0; i < entries.length; i++) {
      for (const nt of nameTokens(entries[i]?.l)) {
        if (editNah.some((st) => schreibNah(st, nt))) { candIdx.add(i); break; }
      }
    }
  }
  if (!candIdx.size) return [];

  const scored = [];
  for (const i of candIdx) {
    const e = entries[i];
    if (!e) continue;
    const lastTokens = new Set(nameTokens(e.l));
    const allTokens = nameTokens(`${e.l || ""} ${e.f || ""}`);
    let score = 0;
    let strong = false;
    const usedSpoken = new Set();

    for (const nt of allTokens) {
      const inLast = lastTokens.has(nt);
      const ntCode = koelnerPhonetikToken(nt);
      let hit = 0;
      let matchedSpoken = "";
      for (const st of meaningful) {
        if (usedSpoken.has(st)) continue;
        if (st === nt) { hit = 5; matchedSpoken = st; break; }
        if (ntCode && ntCode === koelnerPhonetikToken(st) && hit < 3) {
          hit = 3; matchedSpoken = st;
        }
        if (inLast && !hit && editNah.includes(st) && schreibNah(st, nt)) {
          hit = 3; matchedSpoken = st;
        }
      }
      if (!hit) continue;
      usedSpoken.add(matchedSpoken);
      score += hit + (inLast ? 2 : 0);
      if (isMeaningful(nt)) strong = true;
    }

    if (joined) {
      const jCode = koelnerPhonetikToken(joined);
      for (const nt of lastTokens) {
        if (nt.length < 8) continue;
        let extra = 0;
        if (nt === joined) extra = 7;
        else if (jCode && jCode === koelnerPhonetikToken(nt)) extra = 7;
        if (!extra) continue;
        score += extra;
        for (const st of meaningful) usedSpoken.add(st);
        strong = true;
        break;
      }
    }

    if (!strong) continue; // nur ueber ein Teilchen getroffen -> verwerfen
    // Vollstaendigkeit belohnen: wurden ALLE gesprochenen Woerter untergebracht?
    if (usedSpoken.size >= meaningful.length) score += 4;
    scored.push({ ...e, score });
  }

  scored.sort((a, b) => (b.score - a.score)
    || String(a.l || "").localeCompare(String(b.l || ""), "de"));

  // RAUSCHFILTER: Gibt es einen klaren Treffer, fliegen die schwachen raus.
  // Sonst bietet Clara neben "Haila El Otmani" noch "Anissa Aalioui" an — genau
  // die falschen Vorschlaege, in denen sie sich im Live-Anruf verfangen hat.
  // Gleich starke Treffer (echte Namensvettern) bleiben ALLE stehen.
  const best = scored.length ? scored[0].score : 0;
  const floor = Math.max(5, best / 2);
  return scored.filter((x) => x.score >= floor).slice(0, limit);
}

/**
 * Ist der Hinweis ein NEUER Name statt eine Auswahl aus den Kandidaten
 * ("der erste", "Naomi")? Dann muss neu gesucht werden — sonst bleibt
 * Clara in der falschen Trefferliste haengen (Chef 14.08.2026:
 * Muhamedjanowa nach Amofa/Karadavut).
 */
const NAME_MARKER_RE = /\b(?:[Hh]errn?|[Ff]rau|[Pp]atient(?:in)?|für|fuer|heißt|heisst|namens|meine|meinte|sondern)\s+((?:[A-ZÄÖÜ][A-Za-zÄÖÜäöüß-]+\s*){1,3})/;

/**
 * Name aus einem Hinweis. Kurze Hinweise (bis 4 Woerter) bleiben, wie sie
 * sind; ein ganzer Satz liefert nur einen ausdruecklich genannten Namen
 * ("Nein, ich meinte Frau Muhamedjanowa von gestern"), sonst "".
 * Live 06.10.2026 17:22: "Ja, ich möchte einen heilen Kostenplan erstellen
 * für den Patienten" wurde per Klang zu "Ellen Amoyan". Notaus
 * MAS_HINWEIS_NAME=0.
 */
export function nameAusHinweis(hint) {
  const raw = String(hint || "").trim();
  if (process.env.MAS_HINWEIS_NAME === "0" || raw.split(/\s+/).filter(Boolean).length <= 4) return raw;
  const m = raw.match(NAME_MARKER_RE);
  return m ? m[1].replace(/^(?:Herrn?|Frau|Patient(?:in)?)\s+/, "").trim() : "";
}

export function spokenLooksLikeNewPerson(hint, candidates = []) {
  const raw = nameAusHinweis(hint);
  if (!raw) return false;
  const tokens = nameTokens(raw).filter(isMeaningful);
  if (!tokens.length) return false;
  const blob = tokens.join("");
  if (blob.length < 6) return false;
  const low = raw.toLowerCase();
  if (/^\s*(?:der|die|das)?\s*(?:erste[rn]?|zweite[rn]?|dritte[rn]?|letzte[rn]?)\s*$/i.test(low)) {
    return false;
  }
  // "Den ersten Eintrag bitte" ist eine Auswahl, kein neuer Name
  // (14.08.2026: Haila El-Otmani -> Philipp-Moritz Bitter).
  if (/\b(erste[rn]?|zweite[rn]?|dritte[rn]?|vierte[rn]?|letzte[rn]?)\b/.test(low)
      && /\b(eintrag\w*|vorschlag\w*|treffer\w*)\b/.test(low)) {
    return false;
  }
  for (const p of candidates || []) {
    const have = new Set(nameTokens(`${p.firstName || p.f || ""} ${p.lastName || p.l || ""}`));
    for (const t of tokens) {
      if (have.has(t)) return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// KATALOG LADEN / HALTEN (I/O)
// ---------------------------------------------------------------------------

function cacheFile(cid, lid) {
  const safe = `${cid}__${lid}`.replace(/[^A-Za-z0-9_-]/g, "_");
  return path.join(CACHE_DIR, `${safe}.json`);
}

async function readFromDisk(cid, lid) {
  try {
    const raw = await fs.readFile(cacheFile(cid, lid), "utf8");
    const row = JSON.parse(raw);
    if (!row || !Array.isArray(row.entries)) return null;
    return row;
  } catch {
    return null;
  }
}

let lastDiskError = "";

async function writeToDisk(cid, lid, row) {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    const file = cacheFile(cid, lid);
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(row), "utf8");
    await fs.rename(tmp, file); // atomar: nie ein halb geschriebener Katalog
    lastDiskError = "";
  } catch (e) {
    // Platte optional — der Katalog lebt dann nur im Speicher. Den Grund aber
    // merken, sonst sucht man den fehlenden Katalog spaeter im Dunkeln.
    lastDiskError = e?.message || String(e);
  }
}

// ----------------------------------------------------------------------------
// TELEFONNUMMER -> PATIENT (Michael 08.12.2026: "Kann Clara mir den Patienten
// nennen, wenn ich ihr die Telefonnummer sage?"). Der Katalog traegt je Akte die
// Nummern (Handy, Festnetz) in nationaler Ziffernform, Feld `p`. Die Kartei
// speichert Nummern in wechselnder Schreibweise ("0176 123", "+49176...");
// gefaltet wird hier, gesucht im Speicher -- keine Such-Reads pro Frage.
// Kataloge von vor dieser Aenderung haben kein `p`: dann fragt
// findPatientIdsByPhone die Kartei gezielt nach den gaengigen Schreibweisen,
// bis der Katalog beim naechsten Aufbau (TTL) die Nummern kennt.
// ----------------------------------------------------------------------------

/** Rufnummer auf nationale Ziffern falten: "+49 176 1234" == "0176/1234" -> "01761234". */
export function telefonZiffern(raw) {
  const roh = String(raw || "").trim();
  let d = roh.replace(/\D/g, "");
  if (roh.startsWith("+")) d = `00${d}`;
  if (d.startsWith("00")) {
    d = d.slice(2);
    d = d.startsWith("49") ? `0${d.slice(2)}` : `+${d}`; // Ausland bleibt erkennbar
  } else if (d.startsWith("49") && d.length >= 11) {
    d = `0${d.slice(2)}`;
  }
  return d.replace(/\D/g, "").length >= 6 ? d : "";
}

function katalogEintrag(doc) {
  const d = doc.data() || {};
  const l = String(d.lastName || "").trim();
  const f = String(d.firstName || "").trim();
  if (!l && !f) return null;
  const e = { i: doc.id, f, l, c: entryCodes(f, l) };
  const p = [...new Set([d.mobilePhoneNumber, d.phoneNumber].map(telefonZiffern).filter(Boolean))];
  if (p.length) e.p = p;
  return e;
}

/** Akten mit dieser Nummer im Katalog (Eintraege mit Feld `p`). */
export function katalogNachNummer(entries, phone) {
  const ziel = telefonZiffern(phone);
  if (!ziel || !Array.isArray(entries)) return [];
  const genau = entries.filter((e) => (e.p || []).includes(ziel)).map((e) => e.i);
  if (genau.length) return genau;
  // Gleiche letzte acht Ziffern (wie phonesMatch): faengt Vorwahl-Schreibweisen ab.
  const ende = ziel.replace(/\D/g, "").slice(-8);
  if (ende.length < 8) return [];
  return entries.filter((e) => (e.p || []).some((x) => x.replace(/\D/g, "").slice(-8) === ende)).map((e) => e.i);
}

function nummerSchreibweisen(phone) {
  const n = telefonZiffern(phone);
  if (!n || !n.startsWith("0")) return n ? [n] : [];
  const ohne = n.slice(1);
  return [n, `+49${ohne}`, `0049${ohne}`, `49${ohne}`];
}

/**
 * Patienten-Kennungen zu einer Telefonnummer (hoechstens `limit`).
 * Best-effort: faellt etwas aus, kommt eine leere Liste.
 */
export async function findPatientIdsByPhone(clientId, phone, { limit = 5 } = {}) {
  const cid = String(clientId || "").trim();
  if (!cid || !telefonZiffern(phone)) return [];
  try {
    const cat = await mitNeuen(cid, await ensureCatalog(cid));
    // Nur ein Katalog, der beim Vollaufbau die Nummern mitgelesen hat, darf "keiner" sagen.
    if (cat?.telefon) return katalogNachNummer(cat.entries, phone).slice(0, limit);
    const lid = cat?.locationId || String((await loadBooking(cid).catch(() => null))?.locationId || "").trim();
    if (!lid) return [];
    const col = admin.firestore()
      .collection("clients").doc(cid)
      .collection("locations").doc(lid)
      .collection("patients");
    const varianten = nummerSchreibweisen(phone);
    const snaps = await Promise.all(["mobilePhoneNumber", "phoneNumber"].map((feld) =>
      col.where(feld, "in", varianten).select("firstName").limit(limit).get().catch(() => null)));
    const ids = [];
    for (const snap of snaps) for (const doc of snap?.docs || []) if (!ids.includes(doc.id)) ids.push(doc.id);
    return ids.slice(0, limit);
  } catch {
    return [];
  }
}

/** Kartei seitenweise lesen. Liest Vor- und Nachname und die Nummern (Telefon -> Patient). */
async function fetchAllNames(cid, lid) {
  const col = admin.firestore()
    .collection("clients").doc(cid)
    .collection("locations").doc(lid)
    .collection("patients");

  const entries = [];
  let cursor = null;
  let truncated = false;
  for (;;) {
    let q = col.orderBy(admin.firestore.FieldPath.documentId()).limit(PAGE_SIZE);
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.select("firstName", "lastName", "mobilePhoneNumber", "phoneNumber").get();
    if (snap.empty) break;
    for (const doc of snap.docs) {
      const e = katalogEintrag(doc);
      if (e) entries.push(e);
    }
    cursor = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE_SIZE) break;
    if (entries.length >= MAX_PATIENTS) { truncated = true; break; }
  }
  return { entries, truncated, telefon: true };
}

function activate(cid, lid, row) {
  const held = {
    at: row.at,
    locationId: lid,
    entries: row.entries,
    index: buildIndex(row.entries),
    count: row.entries.length,
    truncated: !!row.truncated,
    telefon: !!row.telefon,
  };
  memory.set(`${cid}/${lid}`, held);
  return held;
}

/**
 * Katalog bereitstellen: Speicher -> Platte -> Kartei. Nie zwei Aufbauten
 * gleichzeitig, nie oefter als die TTL erlaubt.
 * @param {string} clientId
 * @param {{force?:boolean}} [opts]
 */
export async function ensureCatalog(clientId, opts = {}) {
  const cid = String(clientId || "").trim();
  if (!cid) return null;
  const booking = await loadBooking(cid).catch(() => null);
  const lid = String(booking?.locationId || "").trim();
  if (!lid) return null;
  const key = `${cid}/${lid}`;

  const held = memory.get(key);
  const fresh = held && Date.now() - held.at < TTL_MS;
  if (!opts.force && fresh) return held;

  // Womit kann JETZT gearbeitet werden? Erst der Speicher, dann die Platte.
  let sofort = held || null;
  if (!opts.force && !sofort) {
    const disk = await readFromDisk(cid, lid);
    if (disk) {
      sofort = activate(cid, lid, disk);
      if (Date.now() - disk.at < TTL_MS) return sofort;
      // ABGELAUFEN, aber vorhanden: bis 16.08.2026 wurde der Stand hier
      // verworfen und der Anrufer wartete auf den Voll-Neuaufbau der ~13.300
      // Akten -- gemessen 6,2 bis 8,3 Sekunden. Faellt eine Namensfrage in die
      // ersten Sekunden nach einem Backend-Neustart, haengt Clara genau so
      // lange. Die Regel unten (veralteten Stand sofort nutzen, im Hintergrund
      // erneuern) galt bisher NUR fuer den Speicher, nicht fuer die Platte.
      // Bewusster Preis: fuer wenige Sekunden sucht Clara in einem bis zu
      // mehrere Tage alten Namensstand. Ganz frisch angelegte Patienten fehlen
      // darin kurz -- die Plattform-Suche (masSearchPatients) bleibt der
      // Notnagel genau fuer diesen Fall. Haengen ist das groessere Uebel.
    }
  }

  const running = inflight.get(key);
  if (running) return sofort && !opts.force ? sofort : running;

  const job = (async () => {
    try {
      const { entries, truncated, telefon } = await fetchAllNames(cid, lid);
      const row = { at: Date.now(), entries, truncated, telefon, locationId: lid };
      await writeToDisk(cid, lid, row);
      return activate(cid, lid, row);
    } catch (e) {
      // Fehlschlag darf NICHT zu Dauerlesen fuehren: alten Stand weiter nutzen,
      // notfalls den (abgelaufenen) Katalog von der Platte.
      if (sofort) return sofort;
      const disk = await readFromDisk(cid, lid);
      return disk ? activate(cid, lid, disk) : null;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  // Latenz-Regel (Dr. Petsas: Clara darf nie haengen): Ist ein — wenn auch
  // veralteter — Katalog da, wird SOFORT damit gearbeitet und im Hintergrund
  // erneuert. Nur wenn es NICHTS gibt, wird gewartet.
  if (sofort && !opts.force) {
    job.catch(() => {});
    return sofort;
  }
  return job;
}

// Der Vollaufbau laeuft nur einmal pro TTL. Ohne Nachtrag fehlt ein neu
// angelegter Patient so lange — und die Klangsuche greift zur aehnlich
// klingenden Dublette (HKP auf "Petzas" statt "Petsas").
const NEU_ABSTAND_MS = Math.max(30_000, Number(process.env.CLARA_PATIENT_CATALOG_NEU_MS || 120_000));
const NEU_WARTEN_MS = 1500;
const NEU_VORLAUF_MS = 10 * 60 * 1000;

/** Eintraege einfuegen bzw. umbenennen; true, wenn sich etwas geaendert hat. */
export function eintraegeNachtragen(entries, neue) {
  const pos = new Map(entries.map((e, i) => [e.i, i]));
  let geaendert = false;
  for (const n of neue) {
    const i = pos.get(n.i);
    if (i === undefined) {
      pos.set(n.i, entries.length);
      entries.push(n);
      geaendert = true;
    } else if (entries[i].f !== n.f || entries[i].l !== n.l || String(entries[i].p || "") !== String(n.p || "")) {
      entries[i] = n;
      geaendert = true;
    }
  }
  return geaendert;
}

async function neueLesen(cid, held) {
  const seit = new Date(held.at - NEU_VORLAUF_MS);
  const snap = await admin.firestore()
    .collection("clients").doc(cid)
    .collection("locations").doc(held.locationId)
    .collection("patients")
    .where("createdAt", ">", admin.firestore.Timestamp.fromDate(seit))
    .select("firstName", "lastName", "mobilePhoneNumber", "phoneNumber")
    .get();
  const neue = [];
  for (const doc of snap.docs) {
    const e = katalogEintrag(doc);
    if (e) neue.push(e);
  }
  if (eintraegeNachtragen(held.entries, neue)) {
    held.index = buildIndex(held.entries);
    held.count = held.entries.length;
  }
  held.neu = neue.length;
  return held;
}

/** Seit dem Vollaufbau angelegte Patienten nachtragen (gedrosselt, mit Zeitlimit). */
async function mitNeuen(cid, held) {
  if (!held?.locationId || process.env.CLARA_PATIENT_CATALOG_NEU === "0") return held;
  if (Date.now() - (held.neuGeprueft || 0) < NEU_ABSTAND_MS) return held;
  held.neuGeprueft = Date.now();
  const lauf = neueLesen(cid, held).catch(() => held);
  await Promise.race([lauf, new Promise((r) => setTimeout(r, NEU_WARTEN_MS))]);
  return held;
}

/**
 * Gesprochenen Namen gegen ALLE Namen der Praxis halten.
 * Liefert Kandidaten mit Patienten-Kennung — die Stammdaten holt der Aufrufer.
 * Best-effort: faellt etwas aus, kommt eine leere Liste (kein Regress).
 * @param {string} clientId
 * @param {string} spoken
 * @param {{limit?:number}} [opts]
 */
export async function findInCatalog(clientId, spoken, opts = {}) {
  try {
    const cat = await mitNeuen(String(clientId || "").trim(), await ensureCatalog(clientId));
    if (!cat || !cat.entries.length) return [];
    return catalogMatch(spoken, cat.entries, cat.index, opts);
  } catch {
    return [];
  }
}

/** Getippte Autovervollstaendigung: Anfang des Vor- oder Nachnamens, nicht Klang. */
export async function findPrefixInCatalog(clientId, typed, opts = {}) {
  try {
    const cat = await mitNeuen(String(clientId || "").trim(), await ensureCatalog(clientId));
    if (!cat || !cat.entries.length) return [];
    const needle = String(typed || "").toLowerCase().trim();
    if (needle.length < 2) return [];
    const limit = Math.max(1, opts.limit || 12);
    const out = [];
    for (const e of cat.entries) {
      const f = String(e.f || "").toLowerCase();
      const l = String(e.l || "").toLowerCase();
      if (f.startsWith(needle) || l.startsWith(needle) || `${f} ${l}`.startsWith(needle) || `${l} ${f}`.startsWith(needle)) {
        out.push(e);
        if (out.length >= limit) break;
      }
    }
    return out;
  } catch {
    return [];
  }
}

// Geloeschte Akten bleiben bis zum naechsten Vollaufbau im Katalog und verdeckten
// den echten Patienten (Dublette "Petzas" vor "Petsas", 06.10.2026).
function geloeschteEntfernen(key, ids) {
  const held = memory.get(key);
  if (!held || process.env.CLARA_PATIENT_CATALOG_GELOESCHT === "0") return;
  const raus = new Set(ids);
  const vorher = held.entries.length;
  held.entries = held.entries.filter((e) => !raus.has(e.i));
  if (held.entries.length === vorher) return;
  held.index = buildIndex(held.entries);
  held.count = held.entries.length;
}

/**
 * Gemerkte Kandidaten ohne inzwischen geloeschte Akten. Die Merkliste einer
 * Rueckfrage ueberlebte das Loeschen der Dublette, Clara fragte weiter "welchen
 * der beiden" (Mustermann, 10.10.2026). Best-effort: faellt die Pruefung aus,
 * bleibt die Liste, wie sie ist. Notaus CLARA_KANDIDATEN_PRUEFEN=0.
 * @param {string} clientId
 * @param {Array<{id?:string}>} kandidaten
 */
export async function nurVorhandene(clientId, kandidaten) {
  const list = Array.isArray(kandidaten) ? kandidaten : [];
  const ids = [...new Set(list.map((p) => String(p?.id || "").trim()).filter(Boolean))].slice(0, 20);
  const cid = String(clientId || "").trim();
  if (!cid || !ids.length || process.env.CLARA_KANDIDATEN_PRUEFEN === "0") return list;
  if (list.some((p) => p?.quelle === "pvs")) return list; // PVS-Patienten (PlanR-Praxis) gibt es in der Pickadoc-Kartei nicht
  try {
    const booking = await loadBooking(cid);
    const lid = String(booking?.locationId || "").trim();
    if (!lid) return list;
    const col = admin.firestore()
      .collection("clients").doc(cid)
      .collection("locations").doc(lid)
      .collection("patients");
    const docs = await admin.firestore().getAll(...ids.map((id) => col.doc(id)));
    const weg = new Set(docs.filter((d) => !d.exists).map((d) => d.id));
    if (!weg.size) return list;
    geloeschteEntfernen(`${cid}/${lid}`, [...weg]);
    return list.filter((p) => !weg.has(String(p?.id || "").trim()));
  } catch {
    return list;
  }
}

/**
 * Stammdaten zu Katalog-Treffern nachladen (gezielte Einzelabrufe, keine Suche).
 * Gleiche Felder wie die Plattform-Suche, damit nachgelagerte Logik
 * (Doppelgaenger-Klaerung, Buchung) unveraendert weiterarbeitet.
 * @param {string} clientId
 * @param {string[]} ids
 */
export async function fetchPatientsByIds(clientId, ids) {
  const cid = String(clientId || "").trim();
  const list = (Array.isArray(ids) ? ids : []).map((x) => String(x || "").trim()).filter(Boolean);
  if (!cid || !list.length) return [];
  const booking = await loadBooking(cid).catch(() => null);
  const lid = String(booking?.locationId || "").trim();
  if (!lid) return [];

  const col = admin.firestore()
    .collection("clients").doc(cid)
    .collection("locations").doc(lid)
    .collection("patients");
  const refs = list.slice(0, 20).map((id) => col.doc(id));
  const docs = await admin.firestore().getAll(...refs);

  const weg = docs.filter((d) => !d.exists).map((d) => d.id);
  if (weg.length) geloeschteEntfernen(`${cid}/${lid}`, weg);
  const out = [];
  for (const doc of docs) {
    if (!doc.exists) continue;
    const d = doc.data() || {};
    const mobile = String(d.mobilePhoneNumber || "").replace(/\s+/g, "");
    const landline = String(d.phoneNumber || "").replace(/\s+/g, "");
    const phone = mobile || landline;
    const birth = d.birthDate ? new Date(d.birthDate?.toDate?.() || d.birthDate) : null;
    const created = d.createdAt ? new Date(d.createdAt?.toDate?.() || d.createdAt) : null;
    out.push({
      id: doc.id,
      firstName: String(d.firstName || ""),
      lastName: String(d.lastName || ""),
      gender: String(d.gender || ""),
      birthDate: birth && !isNaN(birth.getTime()) ? birth.toISOString().slice(0, 10) : null,
      mobilePhoneNumber: mobile,
      phoneNumber: landline,
      phone,
      email: String(d.email || ""),
      hasPhone: phone.length > 0,
      createdAt: created && !isNaN(created.getTime()) ? created.toISOString() : null,
      // Herkunft der Akte: bei Uebernahme aus dem Praxisprogramm dessen Name und die Patientennummer dort.
      importSource: String(d.importSource || ""),
      importId: String(d.importId || ""),
    });
  }
  return out;
}

/** Zustand fuer Diagnose/Statusseite. */
export function catalogStatus() {
  const rows = [];
  for (const [key, v] of memory.entries()) {
    rows.push({
      key,
      count: v.count,
      truncated: v.truncated,
      ageMinutes: Math.round((Date.now() - v.at) / 60000),
      codes: v.index.size,
      neuSeitAufbau: v.neu ?? null,
    });
  }
  return { ttlMs: TTL_MS, cap: MAX_PATIENTS, dir: CACHE_DIR, diskError: lastDiskError, tenants: rows };
}
