// Fachwissen je Fachrichtung für Lena (Michael 11.12.2026).
// ---------------------------------------------------------------------------
// Kopie der Wissensdatenbank aus pickadoc-platform
// (docgendaweb/functions/src/data/fachwissen/<specialtyKey>.json, 25 Fächer).
// Bei Änderungen dort die Dateien hierher kopieren.
//
// Lena nutzt sie als Kontext für das Sprachmodell (Korrektur und Zuordnung
// im Gespräch). Es gibt keine Textmuster darauf: das Modell liest die Liste.

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(__dirname, "..", "data", "fachwissen");
const cache = new Map();

const ZAHN_KEYS = new Set(["zahnmedizin", "kieferorthopaedie", "oralchirurgie-mkg"]);

/** Schlüssel normalisieren ("Dermatologie" -> "dermatologie"). */
export function fachKey(raw) {
  return String(raw || "").trim().toLowerCase();
}

/** Wie Web-App und iPad: leer oder zahnnah = zahnmedizinisch. */
export function istZahnFach(raw) {
  const k = fachKey(raw);
  return !k || ZAHN_KEYS.has(k) || /zahn|dental|kfo|kiefer|mkg|oralchir|parodont/.test(k);
}

export function loadFachwissen(raw) {
  const k = fachKey(raw);
  if (!k || !/^[a-z0-9-]+$/.test(k)) return null;
  if (cache.has(k)) return cache.get(k);
  const fp = path.join(DIR, `${k}.json`);
  let kb = null;
  try { if (existsSync(fp)) kb = JSON.parse(readFileSync(fp, "utf8")); } catch { kb = null; }
  cache.set(k, kb);
  return kb;
}

// Reihenfolge: was im Behandlungsgespräch am häufigsten fällt, zuerst.
const KAT_ORDER = ["symptom", "befund", "erkrankung", "diagnostik", "behandlung", "abkuerzung", "medikament", "anatomie", "physiologie", "material", "instrument"];

/**
 * Kompakter Kontext für das Sprachmodell: „Fachbegriff (Kürzel) ← so sagen es
 * Patienten/Praxis“. Gekürzt auf maxChars, damit die Live-Korrektur schnell bleibt.
 */
export function fachKontext(raw, maxChars = 6000) {
  const kb = loadFachwissen(raw);
  if (!kb || !Array.isArray(kb.eintraege)) return "";
  const sorted = [...kb.eintraege].sort((a, b) => {
    const ia = KAT_ORDER.indexOf(a.k); const ib = KAT_ORDER.indexOf(b.k);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const L = [`Fachsprache ${kb.specialtyNameDe || kb.specialtyKey} (Fachbegriff ← Umgangssprache/Kürzel):`];
  let len = L[0].length;
  for (const e of sorted) {
    const b = String(e.b || "").trim();
    if (!b) continue;
    const a = Array.isArray(e.a) && e.a.length ? ` (${e.a.slice(0, 3).join(", ")})` : "";
    const u = Array.isArray(e.u) && e.u.length ? ` ← ${e.u.slice(0, 4).join("; ")}` : "";
    const line = `- ${b}${a}${u}`;
    if (len + line.length + 1 > maxChars) break;
    L.push(line);
    len += line.length + 1;
  }
  return L.join("\n");
}
