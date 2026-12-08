// Anhaenge an Nadines E-Mail-Vorgaengen (Michael 04.12.2026): "Schick Herrn X den Kostenvoranschlag als PDF".
// Ob ein Plan beiliegen soll, entscheidet das Sprachmodell aus dem Auftrag (keine festen Textmuster).
// Am Vorgang steht nur der Verweis (case.anhaenge = [{ art: "hkp", hkpId, titel, filename }]); das PDF entsteht
// beim Senden frisch aus dem HKP-Register, so sind Firestore-Dokumente klein und die Zahlen aktuell.
// Notaus MAS_KVA_ANHANG=0.
import { chat } from "./llm.js";
import { log } from "../log.js";

export const kvaAnhangAn = () => process.env.MAS_KVA_ANHANG !== "0";

const SYSTEM = "Ein Zahnarzt gibt seiner Assistentin einen Auftrag für eine E-Mail an einen Patienten. "
  + "Entscheide, ob der E-Mail der Heil- und Kostenplan bzw. Kostenvoranschlag des Patienten als Datei beiliegen soll. "
  + "Ja nur, wenn der Auftrag verlangt, den Plan, Kostenplan, HKP oder Kostenvoranschlag zu schicken oder mitzuschicken. "
  + "Nein, wenn der Plan nur erwähnt wird, z. B. als Frage, Erinnerung oder Terminanlass. "
  + "Antworte nur mit JSON: {\"anhang\": true} oder {\"anhang\": false}.";

/** Antwort des Modells lesen: true, false oder null (nicht lesbar). */
export function anhangAusAntwort(text) {
  const roh = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```json|```/gi, "");
  const a = roh.indexOf("{");
  const e = roh.lastIndexOf("}");
  if (a < 0 || e <= a) return null;
  try {
    const d = JSON.parse(roh.slice(a, e + 1));
    return typeof d?.anhang === "boolean" ? d.anhang : null;
  } catch {
    return null;
  }
}

/** Verlangt der Auftrag den Kostenvoranschlag als Anhang? Bei Modellfehler: kein Anhang (es wird nichts erfunden). */
export async function kvaAnhangGewuenscht(auftrag, { chatFn = chat } = {}) {
  if (!kvaAnhangAn() || !String(auftrag || "").trim()) return false;
  const r = await chatFn([
    { role: "system", content: SYSTEM },
    { role: "user", content: `Auftrag: "${String(auftrag).slice(0, 1500)}"` },
  ], { temperature: 0, maxTokens: 30, timeoutMs: 15000 }).catch(() => null);
  const ja = r?.ok ? anhangAusAntwort(r.text) : null;
  if (ja === null) log.warn?.(`[kva] Anhang-Entscheidung nicht lesbar (${r?.reason || "keine Antwort"})`);
  return ja === true;
}

const WAHL_SYSTEM = "Ein Zahnarzt gibt seiner Assistentin einen Auftrag für eine E-Mail an einen Patienten. Darunter stehen "
  + "die Pläne dieses Patienten, nummeriert, neueste zuerst. Wähle die Pläne, die laut Auftrag als Datei mitgehen sollen. "
  + "\"Alle Pläne\" heißt alle. Ein allgemeines Wort wie \"den Kostenvoranschlag\" oder \"den Plan\" ohne Art meint den neuesten Plan. "
  + "Passt kein Plan zum Auftrag, gib eine leere Liste. Antworte nur mit JSON: {\"plaene\": [1, 3]}.";

/** Antwort der Planwahl lesen: Liste gueltiger Nummern (1-basiert) oder null. */
export function wahlAusAntwort(text, anzahl) {
  const roh = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```json|```/gi, "");
  const a = roh.indexOf("{");
  const e = roh.lastIndexOf("}");
  if (a < 0 || e <= a) return null;
  try {
    const d = JSON.parse(roh.slice(a, e + 1));
    if (!Array.isArray(d?.plaene)) return null;
    return [...new Set(d.plaene.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= anzahl))];
  } catch {
    return null;
  }
}

/**
 * Welche Pläne verlangt der Auftrag? plaene = [{ satz, versorgung }] (neueste zuerst). Ein einziger Plan wird ohne
 * Modell genommen. Liefert die Indizes (0-basiert); null, wenn das Modell nicht antwortet (dann fragt Clara nach).
 */
export async function plaeneWaehlen(auftrag, plaene, { chatFn = chat } = {}) {
  if (plaene.length <= 1) return plaene.length ? [0] : [];
  const liste = plaene.map((p, i) => `${i + 1}. ${p.satz}${p.versorgung && !p.satz.includes(p.versorgung) ? `, ${p.versorgung}` : ""}`).join("\n");
  const r = await chatFn([
    { role: "system", content: WAHL_SYSTEM },
    { role: "user", content: `Auftrag: "${String(auftrag).slice(0, 1500)}"\n\nPläne:\n${liste}` },
  ], { temperature: 0, maxTokens: 60, timeoutMs: 15000 }).catch(() => null);
  const wahl = r?.ok ? wahlAusAntwort(r.text, plaene.length) : null;
  if (wahl === null) log.warn?.(`[kva] Planwahl nicht lesbar (${r?.reason || "keine Antwort"})`);
  return wahl === null ? null : wahl.map((n) => n - 1);
}

/**
 * Anhaenge eines Vorgangs fuer sendMail erzeugen: [{ filename, content(base64) }].
 * { ok: false, message } wenn ein Anhang am Vorgang steht, aber nicht erzeugt werden kann: dann wird NICHT gesendet.
 */
export async function vorgangAnhaenge(clientId, c) {
  const liste = Array.isArray(c?.anhaenge) ? c.anhaenge : [];
  if (!liste.length) return { ok: true, attachments: [], namen: [] };
  const { kvaPdfErzeugen } = await import("../routes/hkp.js");
  const { planPdfHolen } = await import("../hkp/planSprache.js");
  const attachments = [];
  for (const a of liste) {
    let pdf = null;
    if (a?.art === "hkp" && a.hkpId) {
      const r = await kvaPdfErzeugen(clientId, a.hkpId).catch((e) => ({ ok: false, grund: String(e?.message || e) }));
      pdf = r.ok ? { filename: r.filename, content: r.base64 } : { fehler: r.grund };
    } else if (a?.art === "planr" && a.modul && a.nummer) {
      // technisch: ein Fehler beim Holen, nur fürs Protokoll. meldung: der Satz von planPdfHolen, den Clara sagen kann
      // ("Das PDF in PlanR ist älter als der Plan. Bitte den Plan einmal in PlanR öffnen.").
      const r = await planPdfHolen(clientId, a.modul, a.nummer).catch((e) => ({ ok: false, technisch: String(e?.message || e) }));
      pdf = r.ok && r.base64 ? { filename: r.dateiname, content: r.base64 } : { fehler: r.meldung || r.technisch || "kein PDF", grund: r.meldung || "" };
    } else continue;
    if (pdf.fehler) {
      log.warn?.(`[kva] PDF fuer ${a.art} ${a.hkpId || `${a.modul}|${a.nummer}`} nicht erzeugt: ${pdf.fehler}`);
      return { ok: false, message: `${a.titel ? `Den ${a.titel}` : "Einen Plan"} konnte ich nicht als PDF anhängen. Es wurde nichts gesendet.`, ...(pdf.grund ? { grund: pdf.grund } : {}) };
    }
    attachments.push({ filename: pdf.filename, content: pdf.content });
  }
  return { ok: true, attachments, namen: attachments.map((x) => x.filename) };
}
