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

/**
 * Anhaenge eines Vorgangs fuer sendMail erzeugen: [{ filename, content(base64) }].
 * { ok: false, message } wenn ein Anhang am Vorgang steht, aber nicht erzeugt werden kann: dann wird NICHT gesendet.
 */
export async function vorgangAnhaenge(clientId, c) {
  const liste = Array.isArray(c?.anhaenge) ? c.anhaenge : [];
  if (!liste.length) return { ok: true, attachments: [], namen: [] };
  const { kvaPdfErzeugen } = await import("../routes/hkp.js");
  const attachments = [];
  for (const a of liste) {
    if (a?.art !== "hkp" || !a.hkpId) continue;
    const pdf = await kvaPdfErzeugen(clientId, a.hkpId).catch((e) => ({ ok: false, grund: String(e?.message || e) }));
    if (!pdf.ok) {
      log.warn?.(`[kva] PDF fuer HKP ${a.hkpId} nicht erzeugt: ${pdf.grund}`);
      return { ok: false, message: `Den Kostenvoranschlag${a.titel ? ` (${a.titel})` : ""} konnte ich nicht als PDF erzeugen. Es wurde nichts gesendet.` };
    }
    attachments.push({ filename: pdf.filename, content: pdf.base64 });
  }
  return { ok: true, attachments, namen: attachments.map((x) => x.filename) };
}
