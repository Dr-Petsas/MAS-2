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
  + "enthält sie keiner, bleibt passend leer. Ohne Beschreibung, oder nur \"der Plan\", passt jeder Plan (Ausnahme: Punkt 5).",
  "3. mehrere ist true nur, wenn der Arzt ausdrücklich mehr als einen Plan in dieser einen E-Mail will (\"alle Pläne\", "
  + "\"beide\", \"alle drei\", \"die Kostenvoranschläge\", \"den Implantatplan und den Zahnersatzplan\", \"alle zusammen\"). "
  + "Dann stehen in passend genau die gemeinten Pläne. Sonst ist mehrere false.",
  "4. sicher ist true nur, wenn kein Zweifel bleibt, welche Pläne gemeint sind: bei mehrere=false genau ein Plan, bei "
  + "mehrere=true genau die genannten. Bei jedem Zweifel false: lieber nachfragen, als einem Patienten den falschen Plan "
  + "zu schicken.",
  "5. Steht unten \"Zuletzt besprochen\" und der Arzt beschreibt keinen Plan oder sagt nur \"der Plan\", \"ihn\", \"den\" oder "
  + "\"diesen\", ist dieser Plan gemeint: passend ist nur er, sicher ist true. Steht unten, welche Pläne Clara eben genannt "
  + "hat, beziehen sich \"der erste\", \"der zweite\", \"die ersten beiden\", \"der letzte\" auf diese Reihenfolge.",
  "Antworte nur mit JSON: {\"versorgung\": [\"...\" für jeden Plan in der Reihenfolge der Liste], \"passend\": [Nummern], "
  + "\"mehrere\": true oder false, \"sicher\": true oder false}",
].join("\n");

/** In eine Mail passen so viele Pläne, wie der Vorgang Anhänge trägt (brain/caseStore.js, setCaseAnhaenge). */
export const MAX_PLAENE_JE_MAIL = 5;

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
  // Mehrere Pläne in einer Mail (Michael 08.12.2026) nur, wenn das Modell sagt, dass der Arzt das ausdrücklich will.
  const mehrere = d.mehrere === true && passend.length > 1;
  return { passend, mehrere, sicher: d.sicher === true && (passend.length === 1 || mehrere), versorgung };
}

/**
 * Welcher Plan ist gemeint? plaene: [{ planart, geaendert, betrag, status, inhalt, satz }] (neueste zuerst).
 * zuletzt: Index des eben besprochenen Plans (-1: keiner), genannt: Indizes der Pläne, die Clara in ihrer letzten
 * Rückfrage genannt hat, in dieser Reihenfolge.
 * Liefert { passend: [Index], mehrere, sicher, versorgung: [Text je Plan] } oder null (Modell nicht erreichbar oder nicht lesbar).
 */
export async function planWaehlen(beschreibung, plaene, { heute = new Date(), chatFn = chat, zuletzt = -1, genannt = [] } = {}) {
  if (!plaene.length) return { passend: [], mehrere: false, sicher: false, versorgung: [] };
  const ohne = !String(beschreibung || "").trim();
  const faden = Number.isInteger(zuletzt) && zuletzt >= 0 && zuletzt < plaene.length;
  const dazu = [
    faden ? `Zuletzt besprochen: Plan ${zuletzt + 1}.` : "",
    genannt.length ? `Clara hat eben diese Pläne genannt, in dieser Reihenfolge: ${genannt.map((i) => `Plan ${i + 1}`).join(", ")}.` : "",
  ].filter(Boolean).join("\n");
  const liste = plaene.map((p, i) => {
    const kopf = [`${i + 1}. ${p.planart || p.satz}`, datumLang(p.geaendert) && `vom ${datumLang(p.geaendert)}`,
      euro(p.betrag), p.status && `Status ${p.status}`].filter(Boolean).join(", ");
    return `${kopf}\n${p.inhalt ? p.inhalt : "Inhalt nicht lesbar."}`;
  }).join("\n\n");
  const r = await chatFn([
    { role: "system", content: SYSTEM },
    { role: "user", content: `Heute ist ${datumLang(heute)}.\nDer Arzt sagt, welcher Plan: "${String(beschreibung || "").slice(0, 400) || "(keine Beschreibung)"}"${dazu ? `\n${dazu}` : ""}\n\nPläne:\n${liste}` },
  ], { temperature: 0, maxTokens: 400, timeoutMs: 25000 }).catch(() => null);
  let wahl = r?.ok ? wahlLesen(r.text, plaene.length) : null;
  // Der Faden (Michael 08.12.2026): ohne ein Wort zum Plan ist der eben besprochene gemeint. Das entscheidet das
  // Programm, nicht das Modell; vom Modell kommt dann nur noch, wie die Versorgung heißt. Gesendet wird ohnehin erst
  // nach der vorgelesenen Vorschau und dem Ja.
  if (ohne && faden) {
    wahl = { passend: [zuletzt], mehrere: false, sicher: true, versorgung: wahl?.versorgung || plaene.map(() => "") };
  }
  // Ohne Beschreibung kommt jeder Plan in Frage: dann nie "einen solchen Plan finde ich nicht", sondern die Auswahl.
  if (wahl && ohne && !wahl.passend.length) wahl.passend = plaene.map((_, i) => i);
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
  if (wahl.passend.length > 4) {
    return `Für ${patient} kommen ${wahl.passend.length} Pläne in Frage, zum Beispiel ${aufzaehlen(zeigen(wahl.passend))}. Welchen soll ich schicken?`;
  }
  return `Für ${patient} kommen ${wahl.passend.length} Pläne in Frage: ${aufzaehlen(zeigen(wahl.passend))}. Welchen soll ich schicken, oder alle zusammen in einer Mail?`;
}

/** Welche Pläne die Rückfrage nennt, in der Reihenfolge, in der Clara sie vorliest (für "der erste", "die ersten beiden"). */
export function rueckfrageGenannt(plaene, wahl) {
  return (wahl.passend.length ? wahl.passend : plaene.map((_, i) => i)).slice(0, 4);
}

// --- Fester Text der Plan-Mail (Michael 08.12.2026: "ordentlich durchformuliert, dass wir uns bedanken und nun die
// Kostenvoranschläge übersenden"). Kein Modell: derselbe Auftrag ergibt immer denselben Text, und es steht nichts
// darin, was nicht am Plan steht (Planart und Datum). Die Signatur des Postfachs hängt der Versand an.
const datumVoll = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
};
const planName = (p) => String(p.planart || p.satz || "Behandlungsplan").trim();
const planZeile = (p) => `${planName(p)}${datumVoll(p.geaendert) ? ` vom ${datumVoll(p.geaendert)}` : ""}`;
const weiblich = (p) => /vereinbarung$/i.test(planName(p));
const sammelwort = (plaene) => (plaene.every((p) => /^Kostenvoranschlag/i.test(planName(p))) ? "Kostenvoranschläge" : "Behandlungspläne");

/**
 * Betreff und Text der Mail. an: "patient" (Anrede mit Namen, Dank), "andere" (fremde Adresse: neutrale Anrede, der
 * Patient wird genannt) oder "mich" (der Arzt selbst). gruss: Zeilen unter "Mit freundlichen Grüßen" (Name der Praxis),
 * leer, wenn das Postfach eine eigene Signatur anhängt.
 */
export function planMailText({ patient = "", plaene = [], an = "patient", sprecher = "", gruss = "" } = {}) {
  const viele = plaene.length > 1;
  const liste = plaene.map((p) => `- ${planZeile(p)}`).join("\n");
  const ende = ["Mit freundlichen Grüßen", String(gruss || "").trim()].filter(Boolean).join("\n");
  if (an === "mich") {
    return {
      subject: viele ? `${sammelwort(plaene)} von ${patient}` : `${planName(plaene[0])} von ${patient}`,
      body: [`Hallo${sprecher ? ` ${sprecher}` : ""},`, "",
        viele ? `im Anhang liegen die ${sammelwort(plaene)} von ${patient}:\n\n${liste}` : `im Anhang liegt ${weiblich(plaene[0]) ? "die" : "der"} ${planZeile(plaene[0])} von ${patient}.`,
      ].join("\n"),
    };
  }
  const fragen = "Bitte sehen Sie sich die Unterlagen in Ruhe an. Wenn Sie Fragen haben oder etwas mit uns besprechen möchten, "
    + "rufen Sie uns gern an oder antworten Sie einfach auf diese E-Mail.";
  if (an === "andere") {
    return {
      subject: `${viele ? sammelwort(plaene) : planName(plaene[0])} für ${patient}`,
      body: ["Guten Tag,", "",
        viele ? `anbei übersenden wir Ihnen die ${sammelwort(plaene)} für ${patient}:\n\n${liste}`
          : `anbei übersenden wir Ihnen ${weiblich(plaene[0]) ? "die" : "den"} ${planZeile(plaene[0])} für ${patient}.`,
        "", fragen, "", ende].join("\n"),
    };
  }
  return {
    subject: viele ? `Ihre ${sammelwort(plaene)}` : `${weiblich(plaene[0]) ? "Ihre" : "Ihr"} ${planName(plaene[0])}`,
    body: [`Guten Tag${patient ? ` ${patient}` : ""},`, "",
      "vielen Dank für Ihr Vertrauen in unsere Praxis.", "",
      viele ? `Anbei übersenden wir Ihnen Ihre ${sammelwort(plaene)}:\n\n${liste}`
        : `Anbei übersenden wir Ihnen ${weiblich(plaene[0]) ? "Ihre" : "Ihren"} ${planZeile(plaene[0])}.`,
      "", fragen, "", ende].join("\n"),
  };
}

/** Was Clara vor dem Senden vorliest: ein Plan wie bisher, mehrere als Aufzählung in einer Mail. */
export function vorschauSatz(saetze) {
  return saetze.length > 1 ? `${saetze.length} Pläne in einer Mail: ${aufzaehlen(saetze)}` : saetze[0] || "";
}
