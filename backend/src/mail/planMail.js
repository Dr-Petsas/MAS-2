// Plan per Mail (Michael 07.12.2026): "Schick Herrn Meier seinen Knirscherschienen-Plan." Clara findet den Patienten
// mit allen Plänen, das Sprachmodell liest den Inhalt jedes Plans (Positionen, Zähne), ordnet fachlich ein, welche
// Versorgung er ergibt, und entscheidet, welcher Plan zur Beschreibung des Arztes passt. Bleibt ein Zweifel, fragt
// Clara nach: ein falscher Plan an einen Patienten wäre ein Datenschutzproblem. Keine festen Textmuster: was der
// Arzt meint, entscheidet das Modell. Gesendet wird erst nach seinem Ja (routes/tools.js, /tools/plan-mailen).
// Notaus MAS_PLAN_MAIL=0.
import { chat } from "./llm.js";
import { log } from "../log.js";

export const planMailAn = () => String(process.env.MAS_PLAN_MAIL || "").trim() !== "0";

const WOCHENTAG = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
export function datumLang(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${WOCHENTAG[d.getDay()]}, ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
}
export const datumKurz = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getDate()}.${d.getMonth() + 1}.`;
};
const euro = (n) => (Number(n) ? `${Number(n).toFixed(2).replace(".", ",")} Euro` : "");

const SYSTEM = [
  "Du arbeitest in einer Zahnarztpraxis. Der Arzt will einem Patienten einen seiner Pläne (Heil- und Kostenplan, "
  + "Kostenvoranschlag) per E-Mail schicken und nennt den Plan so, wie man im Praxisalltag spricht. Unten stehen alle "
  + "Pläne dieses Patienten, nummeriert, mit Planart, Datum, Betrag und Inhalt (Gebührenziffern aus BEMA, GOZ, BEL oder "
  + "BEB mit Leistungstext und Zähnen).",
  "1. Ordne jeden Plan fachlich ein: Welche Versorgung ergeben seine Leistungen zusammen, in welchem Kiefer oder an "
  + "welchen Zähnen? Nenne sie kurz, in wenigen Worten, so wie ein Zahnarzt sie im Gespräch nennt; Clara liest es vor, "
  + "darum Kiefer ausgeschrieben (Oberkiefer, Unterkiefer, nicht OK oder UK) und ohne die Planart zu wiederholen. Nimm "
  + "die Wörter aus den Leistungstexten (etwa Aufbissbehelf, Teleskopkrone, Implantat, Sinuslift) und Zähne als Nummern "
  + "wie im Plan; keine Seite und keine Leistung nennen, die nicht in den Positionen steht. Nichts dazudenken. Lässt es "
  + "sich nicht erkennen, schreib \"unklar\".",
  "2. Entscheide, welche Pläne zur Beschreibung des Arztes passen. Zählen kann alles, was er nennt: Versorgung, Kiefer, "
  + "Zähne, Material, Planart, Datum oder Wochentag; Alltagsnamen zählen (Knirscherschiene ist ein Aufbissbehelf, "
  + "All-on-4 sind vier Implantate mit festsitzender Brücke in einem Kiefer). Nennt er eine Versorgung, passt nur ein Plan, der sie enthält; "
  + "enthält sie keiner, bleibt passend leer. Ohne Beschreibung, oder nur \"der Plan\", passt jeder Plan.",
  "3. sicher ist true nur, wenn genau ein Plan passt und kein Zweifel bleibt. Bei jedem Zweifel false: lieber "
  + "nachfragen, als einem Patienten den falschen Plan zu schicken.",
  "Antworte nur mit JSON: {\"versorgung\": [\"...\" für jeden Plan in der Reihenfolge der Liste], \"passend\": [Nummern], "
  + "\"sicher\": true oder false}",
].join("\n");

/** Kopf eines Plans für Liste und Satz: "Kostenvoranschlag Schiene vom 1.12., 380,00 Euro". */
export function planKopf(p) {
  const wann = datumKurz(p.geaendert);
  return `${p.planart || p.satz}${wann ? ` vom ${wann}` : ""}`;
}

/** Antwort des Modells lesen. null: nicht lesbar. */
export function wahlLesen(text, anzahl) {
  const roh = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```json|```/gi, "");
  const a = roh.indexOf("{");
  const e = roh.lastIndexOf("}");
  if (a < 0 || e <= a) return null;
  let d;
  try { d = JSON.parse(roh.slice(a, e + 1)); } catch { return null; }
  if (!Array.isArray(d?.passend) || typeof d?.sicher !== "boolean") return null;
  const passend = [...new Set(d.passend.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= anzahl))].map((n) => n - 1);
  const versorgung = Array.from({ length: anzahl }, (_, i) => {
    const v = Array.isArray(d.versorgung) ? String(d.versorgung[i] ?? "").trim() : "";
    return v && v.toLowerCase() !== "unklar" ? v.slice(0, 120) : "";
  });
  return { passend, sicher: d.sicher === true && passend.length === 1, versorgung };
}

/**
 * Welcher Plan ist gemeint? plaene: [{ planart, geaendert, betrag, status, inhalt, satz }] (neueste zuerst).
 * Liefert { passend: [Index], sicher, versorgung: [Text je Plan] } oder null (Modell nicht erreichbar oder nicht lesbar).
 */
export async function planWaehlen(beschreibung, plaene, { heute = new Date(), chatFn = chat } = {}) {
  if (!plaene.length) return { passend: [], sicher: false, versorgung: [] };
  const liste = plaene.map((p, i) => {
    const kopf = [`${i + 1}. ${p.planart || p.satz}`, datumLang(p.geaendert) && `vom ${datumLang(p.geaendert)}`,
      euro(p.betrag), p.status && `Status ${p.status}`].filter(Boolean).join(", ");
    return `${kopf}\n${p.inhalt ? p.inhalt : "Inhalt nicht lesbar."}`;
  }).join("\n\n");
  const r = await chatFn([
    { role: "system", content: SYSTEM },
    { role: "user", content: `Heute ist ${datumLang(heute)}.\nDer Arzt sagt, welcher Plan: "${String(beschreibung || "").slice(0, 400) || "(keine Beschreibung)"}"\n\nPläne:\n${liste}` },
  ], { temperature: 0, maxTokens: 400, timeoutMs: 25000 }).catch(() => null);
  const wahl = r?.ok ? wahlLesen(r.text, plaene.length) : null;
  // Ohne Beschreibung kommt jeder Plan in Frage: dann nie "einen solchen Plan finde ich nicht", sondern die Auswahl.
  if (wahl && !String(beschreibung || "").trim() && !wahl.passend.length) wahl.passend = plaene.map((_, i) => i);
  if (!wahl) log.warn?.(`[plan-mail] Planwahl nicht lesbar (${r?.reason || "keine Antwort"})`);
  return wahl;
}

/** Ein Plan zum Vorlesen: "den Kostenvoranschlag Schiene vom 1.12. (Aufbissschiene im Oberkiefer)". */
export function planSprechen(p, versorgung) {
  return `${planKopf(p)}${versorgung ? ` (${versorgung})` : ""}`;
}

const aufzaehlen = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} und ${xs[xs.length - 1]}`);

/** Rückfrage, wenn nicht genau ein Plan sicher passt (Du-Form, Clara duzt). */
export function rueckfrage(patient, plaene, wahl) {
  const zeigen = (idx) => idx.slice(0, 4).map((i) => planSprechen(plaene[i], wahl.versorgung[i]));
  if (!wahl.passend.length) {
    const alle = plaene.map((_, i) => i);
    return `Einen solchen Plan finde ich für ${patient} nicht. Es gibt ${aufzaehlen(zeigen(alle))}${plaene.length > 4 ? " und weitere" : ""}. Welchen meinst du? Geschickt habe ich noch nichts.`;
  }
  if (wahl.passend.length === 1) {
    return `Für ${patient} habe ich ${zeigen(wahl.passend)[0]}. Meinst du den? Geschickt habe ich noch nichts.`;
  }
  return `Für ${patient} kommen ${wahl.passend.length} Pläne in Frage: ${aufzaehlen(zeigen(wahl.passend))}. Welchen soll ich schicken?`;
}
