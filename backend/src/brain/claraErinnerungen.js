import { randomUUID } from "node:crypto";
import { masCollection } from "../tenant.js";
import { vonPerson } from "./claraAuftraege.js";

// ============================================================================
// Eigene Erinnerungen (Michael 09.12.2026, Handy-Seite /notiz, Reiter "Für mich"):
// Jemand schreibt sich selbst eine Notiz. Clara erinnert ihn daran, einmal je
// Gespraech, bis er sie am Handy loescht oder Clara sagt, dass sie erledigt ist;
// dann hakt Clara sie selbst ab.
//
// Die Erinnerung gehoert nur dem Schreibenden: eigene Sammlung (nicht die
// Team-Notizen, die Bianca und das ganze Team sehen, und keine Vorgaenge).
// Clara bekommt nur die Erinnerungen der Person, mit der sie gerade spricht;
// ohne bekannten Sprecher bekommt sie keine.
//
// Speicher: clients/{clientId}/mas_erinnerungen/{id}
//   { id, text, von, status: "offen"|"erledigt", seitMs, erledigtMs, erledigtVon }
// Rein additiv: neue Routen unter /brain/erinnerungen, nichts Bestehendes geaendert.
// ============================================================================

const COLLECTION = "mas_erinnerungen";
const HOECHSTENS = 10;
const MAX_TEXT = 500;

function text(v) {
  return String(v ?? "").replace(/\s+/g, " ").trim();
}

function col(clientId) {
  return masCollection(clientId, COLLECTION);
}

/** Eine Erinnerung kompakt fuer Clara und das Handy. Pure. */
export function erinnerungZeile(d) {
  return {
    id: text(d?.id),
    text: text(d?.text),
    von: text(d?.von),
    status: d?.status === "erledigt" ? "erledigt" : "offen",
    seitMs: Number(d?.seitMs) || 0,
    erledigtMs: Number(d?.erledigtMs) || 0,
    erledigtVon: text(d?.erledigtVon),
  };
}

/** Offene Erinnerungen der Person `wer`, aelteste zuerst. Ohne `wer` keine. Pure. */
export function offeneErinnerungen(docs, { wer = "" } = {}) {
  if (!text(wer)) return [];
  return (docs || [])
    .map(erinnerungZeile)
    .filter((e) => e.id && e.text && e.status === "offen" && vonPerson({ createdBy: e.von }, wer))
    .sort((a, b) => a.seitMs - b.seitMs)
    .slice(0, HOECHSTENS);
}

export async function ladeErinnerungen(clientId, { wer = "" } = {}) {
  if (!text(wer)) return [];
  const snap = await col(clientId).where("status", "==", "offen").limit(300).get();
  return offeneErinnerungen(snap.docs.map((d) => d.data()), { wer });
}

export async function legeErinnerungAn(clientId, { text: roh, von } = {}) {
  const satz = text(roh).slice(0, MAX_TEXT);
  const wer = text(von);
  if (!satz) return { ok: false, reason: "text_fehlt" };
  if (!wer) return { ok: false, reason: "von_fehlt" };
  const doc = { id: randomUUID(), text: satz, von: wer, status: "offen", seitMs: Date.now(), erledigtMs: 0, erledigtVon: "" };
  await col(clientId).doc(doc.id).set(doc);
  return { ok: true, erinnerung: erinnerungZeile(doc) };
}

/**
 * Abhaken: am Handy (by = die Person, Knopf "Löschen") oder durch Clara, wenn die Person sagt, dass es erledigt ist.
 * Nur die Person selbst (gleicher Nachname) oder Clara fuer diese Person; `fuer` ist dann der Sprecher.
 */
export async function erledigeErinnerung(clientId, id, { by, fuer = "" } = {}) {
  const kennung = text(id);
  if (!kennung) return { ok: false, reason: "not_found" };
  const ref = col(clientId).doc(kennung);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, reason: "not_found" };
  const d = erinnerungZeile(snap.data());
  const wer = text(fuer) || text(by);
  if (!vonPerson({ createdBy: d.von }, wer)) return { ok: false, reason: "nicht_deine" };
  if (d.status === "erledigt") return { ok: true, id: d.id, status: "erledigt" };
  await ref.update({ status: "erledigt", erledigtMs: Date.now(), erledigtVon: text(by) || wer });
  return { ok: true, id: d.id, status: "erledigt" };
}
