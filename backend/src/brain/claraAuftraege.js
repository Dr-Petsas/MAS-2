import { addUpdate, getCase, listCases, setStatus } from "./caseStore.js";
import { CASE_STATUS, UPDATE_KINDS, isActiveStatus, tsToMs } from "./cases.js";

// ============================================================================
// Auftraege an Clara (Michael 05.12.2026, Handy-Seite /notiz, Reiter "Auftrag"):
// "Clara fuehrt aus und meldet beim naechsten Gespraech den Status des Auftrags
// oder ob noch was unklar ist, das sie jetzt mit dem User klaeren kann."
//
// Ein Auftrag ist ein Vorgang im Brain, zugewiesen an "Clara" (POST /brain/cases
// + /assign). Clara V8 holt beim Gespraech die offenen Auftraege der Person, die
// mit ihr spricht, bespricht sie und erledigt sie mit ihren Werkzeugen. Was sie
// meldet (Stand, Rueckfrage, erledigt), steht als Eintrag im Vorgang; die
// Handy-Liste "Meine Auftraege" zeigt den letzten Eintrag.
// Rein additiv: bestehende /brain/cases-Formate bleiben unveraendert.
// ============================================================================

export const CLARA = "Clara";
const HOECHSTENS = 10;

function text(v) {
  return String(v ?? "").replace(/\s+/g, " ").trim();
}

function woerter(name) {
  return text(name).toLowerCase().replace(/[.,\-/()]/g, " ").split(" ")
    .filter((w) => w && !["dr", "doktor", "prof", "herr", "frau"].includes(w));
}

/** Gehoert der Auftrag der Person `wer`? Gleicher Nachname genuegt ("Dr. Petsas" == "Michael Petsas"). */
export function vonPerson(c, wer) {
  const a = woerter(wer);
  const b = woerter(c?.createdBy);
  if (!a.length || !b.length) return false;
  return a[a.length - 1] === b[b.length - 1];
}

export function istClaraAuftrag(c) {
  return text(c?.assignee).toLowerCase() === CLARA.toLowerCase();
}

const istDelegiert = (u) => /^Delegiert an /i.test(text(u?.text));

// Eingangsbestaetigung am Handy. Sie ist keine Arbeit: Clara darf sie nie als "schon erledigt" lesen.
export const EINGANG_TEXT = "Habe ich. Ich spreche dich im nächsten Gespräch darauf an.";

/** Ein Auftrag kompakt fuer Clara und die Handy-Liste. Pure. */
export function auftragZeile(c) {
  const updates = Array.isArray(c?.updates) ? c.updates : [];
  const von = text(c?.createdBy) || "Team";
  const notizen = updates.filter((u) => u?.kind === UPDATE_KINDS.NOTE && text(u.text) && !istDelegiert(u));
  const auftrag = text(c?.handoff?.instruction) || text(notizen.find((u) => text(u.by) === von)?.text) || text(c?.title);
  const vonClara = notizen.filter((u) => text(u.by) === CLARA && text(u.text) !== EINGANG_TEXT);
  const letzteClara = vonClara[vonClara.length - 1] || null;
  const letzteClaraTs = Number(letzteClara?.ts) || 0;
  // Was die Person nach Claras letzter Meldung geschrieben hat (Antwort auf eine Rueckfrage, Ergaenzung).
  const auftragTs = Number(notizen.find((u) => text(u.by) === von)?.ts) || 0;
  const antworten = notizen
    .filter((u) => text(u.by) !== CLARA && Number(u.ts) > Math.max(letzteClaraTs, auftragTs) && text(u.text) !== auftrag)
    .map((u) => ({ von: text(u.by), text: text(u.text), ts: Number(u.ts) || 0 }));
  return {
    id: c.id,
    titel: text(c.title) || auftrag.slice(0, 70),
    auftrag,
    von,
    status: c.status,
    seitMs: tsToMs(c.createdAt) || Number(updates[0]?.ts) || 0,
    letzteMeldung: letzteClara ? { text: text(letzteClara.text), ts: letzteClaraTs } : null,
    antworten,
  };
}

/**
 * Offene Auftraege an Clara, aelteste zuerst. Mit `wer` nur die dieser Person;
 * ohne `wer` alle (Clara weiss dann nicht, mit wem sie spricht, und nennt den Auftraggeber).
 */
export function offeneAuftraege(cases, { wer = "" } = {}) {
  return (cases || [])
    .filter((c) => istClaraAuftrag(c) && isActiveStatus(c.status) && (!text(wer) || vonPerson(c, wer)))
    .map(auftragZeile)
    .sort((a, b) => a.seitMs - b.seitMs)
    .slice(0, HOECHSTENS);
}

export async function ladeAuftraege(clientId, { wer = "" } = {}) {
  const cases = await listCases(clientId, { activeOnly: true, assignee: CLARA, limit: 300 });
  return offeneAuftraege(cases, { wer });
}

const ARTEN = {
  // Clara arbeitet daran; der Text sagt, wie weit.
  stand: CASE_STATUS.IN_PROGRESS,
  // Etwas ist unklar: die Frage steht im Vorgang, die Person antwortet am Handy oder im naechsten Gespraech.
  rueckfrage: CASE_STATUS.WAITING,
  erledigt: CASE_STATUS.RESOLVED,
};

/** Claras Meldung zu einem Auftrag: Eintrag im Vorgang plus passender Status. */
export async function meldeAuftrag(clientId, caseId, { art, text: meldung, by = CLARA } = {}) {
  const ziel = ARTEN[art];
  if (!ziel) return { ok: false, reason: "art_unbekannt" };
  const satz = text(meldung);
  if (!satz) return { ok: false, reason: "text_fehlt" };
  const c = await getCase(clientId, caseId);
  if (!c) return { ok: false, reason: "not_found" };
  if (!istClaraAuftrag(c)) return { ok: false, reason: "kein_clara_auftrag" };
  const prefix = art === "rueckfrage" ? "Rückfrage: " : art === "erledigt" ? "Erledigt: " : "";
  const out = await addUpdate(clientId, c.id, { by, kind: UPDATE_KINDS.NOTE, text: `${prefix}${satz}` });
  if (!out.ok) return out;
  if (c.status !== ziel) {
    const st = await setStatus(clientId, c.id, ziel, { by });
    if (!st.ok) return st;
  }
  return { ok: true, id: c.id, status: ziel };
}

/** Eingangsbestaetigung, sobald ein Auftrag an Clara geht (sonst stuende am Handy "Noch keine Meldung"). */
export async function auftragAngenommen(clientId, caseId) {
  return addUpdate(clientId, caseId, {
    by: CLARA,
    kind: UPDATE_KINDS.NOTE,
    text: EINGANG_TEXT,
  });
}
