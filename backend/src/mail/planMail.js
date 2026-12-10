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

const KOPF_MAIL = "Du arbeitest in einer Zahnarztpraxis. Der Arzt will einem Patienten einen seiner Pläne (Heil- und Kostenplan, "
  + "Kostenvoranschlag) per E-Mail schicken und nennt den Plan so, wie man im Praxisalltag spricht. Unten stehen alle "
  + "Pläne dieses Patienten, nummeriert, mit Planart, Datum, Betrag und Inhalt (Gebührenziffern aus BEMA, GOZ, BEL oder "
  + "BEB mit Leistungstext und Zähnen).";
// Arbeit an einem Plan (Clara plan_ki, Michael 08.12.2026: "such mir den Privatplan Zahnersatz von Herrn XY"): im Satz
// steht auch, was er will; hier zählt nur, welcher Plan gemeint ist.
const KOPF_PLAN = "Du arbeitest in einer Zahnarztpraxis. Der Arzt spricht über einen Plan eines Patienten (Heil- und Kostenplan, "
  + "Kostenvoranschlag): er will ihn sehen, etwas dazu wissen oder ihn ändern, und nennt den Plan so, wie man im "
  + "Praxisalltag spricht. In seinem Satz steht auch, was er will; hier zählt nur, WELCHER Plan gemeint ist. Unten stehen alle "
  + "Pläne dieses Patienten, nummeriert, mit Planart, Datum, Betrag und Inhalt (Gebührenziffern aus BEMA, GOZ, BEL oder "
  + "BEB mit Leistungstext und Zähnen).";
// bezug: ob der Satz überhaupt sagt, WELCHER Plan gemeint ist. Probe 08.12.2026: auf "Was sind die wichtigsten Punkte?"
// (Name vom Modell mitgeschickt) antwortete die Wahl einmal "sicher Plan 1", einmal "passt keiner". Jetzt ordnet das
// Modell nur noch den Satz ein; was ohne Beschreibung gilt (der eben besprochene Plan), entscheidet das Programm.
const REGELN_PLAN = [
  "2. bezug: Was sagt der Satz darüber, WELCHER Plan gemeint ist?\n"
  + "\"beschrieben\": er nennt ein Merkmal des gemeinten Plans: Versorgung, Kiefer, Zähne, Material, Planart (Implantatplan, "
  + "Privatplan, Zahnersatzplan, Schienenplan, Kostenvoranschlag, Heil- und Kostenplan), Datum, Wochentag, den Betrag, den "
  + "der Plan schon hat (\"der für 700 Euro\"), "
  + "oder \"der andere\", \"der erste\", \"der zweite\", \"der letzte\".\n"
  + "\"keiner\": er nennt kein Merkmal. Er sagt nur \"der Plan\", \"ihn\", \"den\", \"diesen\", oder sein Satz ist nur eine Frage "
  + "oder ein Auftrag zum Plan (\"Was sind die wichtigsten Punkte?\", \"Fass ihn zusammen\", \"Was kostet das?\", \"Mach ihn "
  + "hundert Euro teurer\", \"Such mir den Plan von Herrn Meier\"). Was er am Plan ändern, streichen oder hinzufügen will, ist "
  + "kein Merkmal des Plans (\"Füg noch eine Krone an 16 hinzu\", \"Nimm die Zahnreinigung raus\"). Auch ein Betrag oder "
  + "Faktor, auf den er den Plan STELLEN will, ist kein Merkmal (\"Stell ihn auf 1.800 Euro\", \"Setz die Gesamtsumme auf "
  + "2000\", \"Mach Faktor 3,5\"): bezug \"keiner\".\n"
  + "\"alle\": er fragt nach mehreren oder allen Plänen des Patienten (\"Welche Pläne hat er?\", \"Was liegt für ihn vor?\").",
  "3. merkmal: bei bezug \"beschrieben\" jedes Merkmal einzeln, mit seinen Worten (\"der andere Plan, der mit der Krone\" "
  + "sind zwei Merkmale: \"ein anderer als der zuletzt besprochene\" und \"Krone\"). Bei \"keiner\" und \"alle\" leer.",
  "4. passend nur bei bezug \"beschrieben\": die Pläne, auf die JEDES Merkmal zutrifft; prüfe jedes Merkmal an den Positionen "
  + "jedes Plans. Alltagsnamen zählen (Knirscherschiene ist ein Aufbissbehelf, All-on-4 sind vier Implantate mit festsitzender "
  + "Brücke in einem Kiefer). Nennt er eine Versorgung, passt nur ein Plan, in dessen Positionen sie steht; steht sie in "
  + "keinem, bleibt passend leer. Nennt er eine Planart beim Namen (Zahnersatzplan, Implantatplan, Schienenplan, Kassenplan, "
  + "Privatplan), zählt zuerst die Planart in der Kopfzeile: gibt es Pläne dieser Planart, passen nur sie (ein Implantatplan "
  + "ist kein Zahnersatzplan, auch wenn eine Krone darin steht). Bei \"keiner\" und \"alle\" bleibt passend leer.",
  "5. sicher ist true nur bei bezug \"beschrieben\" und wenn kein Zweifel bleibt, welcher eine Plan gemeint ist. Bei jedem "
  + "Zweifel false: lieber nachfragen, als am falschen Plan zu arbeiten.",
  "6. Steht unten \"Zuletzt besprochen\", meint \"der andere\" einen anderen Plan als diesen. Steht unten, welche Pläne Clara "
  + "eben genannt hat, beziehen sich \"der erste\", \"der zweite\", \"der letzte\" auf diese Reihenfolge.",
  "Antworte nur mit JSON: {\"versorgung\": [\"...\" für jeden Plan in der Reihenfolge der Liste], \"bezug\": \"beschrieben\" "
  + "oder \"keiner\" oder \"alle\", \"merkmal\": [\"...\"], \"passend\": [Nummern], \"sicher\": true oder false}",
];
const SYSTEM_TEILE = [
  KOPF_MAIL,
  "1. Ordne jeden Plan fachlich ein: Welche Versorgung ergeben seine Leistungen zusammen, in welchem Kiefer oder an "
  + "welchen Zähnen? Nenne sie kurz, in wenigen Worten, so wie ein Zahnarzt sie im Gespräch nennt; Clara liest es vor, "
  + "darum Kiefer ausgeschrieben (Oberkiefer, Unterkiefer, nicht OK oder UK) und ohne die Planart zu wiederholen. Nimm "
  + "die Wörter aus den Leistungstexten (etwa Aufbissbehelf, Teleskopkrone, Implantat, Sinuslift) und Zähne als Nummern "
  + "wie im Plan; keine Seite und keine Leistung nennen, die nicht in den Positionen steht. Nichts dazudenken. Lässt es "
  + "sich nicht erkennen, schreib \"unklar\".",
  "2. Entscheide, welche Pläne zur Beschreibung des Arztes passen. Zählen kann alles, was er nennt: Versorgung, Kiefer, "
  + "Zähne, Material, Planart, Datum oder Wochentag; Alltagsnamen zählen (Knirscherschiene ist ein Aufbissbehelf, "
  + "All-on-4 sind vier Implantate mit festsitzender Brücke in einem Kiefer). Nennt er eine Versorgung, passt nur ein Plan, der sie enthält; "
  + "enthält sie keiner, bleibt passend leer. Ohne Beschreibung, oder nur \"der Plan\", passt jeder Plan (Ausnahme: Punkt 5). "
  + "Schreib zuerst jedes Merkmal einzeln in merkmal, mit seinen Worten; ein Plan passt nur, wenn JEDES Merkmal auf ihn "
  + "zutrifft. Nennt er eine Planart beim Namen (Zahnersatzplan, Implantatplan, Schienenplan, Kassenplan, Privatplan), zählt "
  + "zuerst die Planart in der Kopfzeile: gibt es Pläne dieser Planart, passen nur sie (ein Implantatplan ist kein "
  + "Zahnersatzplan, auch wenn eine Krone darin steht). Jede Schiene (Knirscherschiene, Schnarchschiene, Protrusionsschiene, "
  + "UKPS) ist ein Schienenplan.",
  "3. mehrere ist true nur, wenn der Arzt ausdrücklich mehr als einen Plan in dieser einen E-Mail will (\"alle Pläne\", "
  + "\"beide\", \"alle drei\", \"die Kostenvoranschläge\", \"den Implantatplan und den Zahnersatzplan\", \"alle zusammen\"). "
  + "Dann stehen in passend genau die gemeinten Pläne. Zählt er mehrere Pläne auf (\"Implantat 37, Krone 37 und die "
  + "Schiene\"), beschreibt jedes Merkmal EINEN der Pläne: passend sind die Pläne, die er so aufzählt, nicht nur Pläne, auf "
  + "die alle Merkmale zugleich zutreffen. Sonst ist mehrere false.",
  "4. sicher ist true nur, wenn kein Zweifel bleibt, welche Pläne gemeint sind: bei mehrere=false genau ein Plan, bei "
  + "mehrere=true genau die genannten. Bei jedem Zweifel false: lieber nachfragen, als einem Patienten den falschen Plan "
  + "zu schicken.",
  "5. Steht unten \"Zuletzt besprochen\" und der Arzt beschreibt keinen Plan oder sagt nur \"der Plan\", \"ihn\", \"den\" oder "
  + "\"diesen\", ist dieser Plan gemeint: passend ist nur er, sicher ist true. Steht unten, welche Pläne Clara eben genannt "
  + "hat, beziehen sich \"der erste\", \"der zweite\", \"die ersten beiden\", \"der letzte\" auf diese Reihenfolge. Antwortet er auf "
  + "Claras Rückfrage mit \"alle\", \"beide\" oder \"alle zusammen\", sind die eben genannten Pläne gemeint, mehrere ist true, "
  + "dazu jeder weitere Plan, den er davor selbst genannt hat; sicher ist dann true.",
  "Antworte nur mit JSON: {\"versorgung\": [\"...\" für jeden Plan in der Reihenfolge der Liste], \"merkmal\": [\"...\"], "
  + "\"passend\": [Nummern], \"mehrere\": true oder false, \"sicher\": true oder false}",
];
const SYSTEM = SYSTEM_TEILE.join("\n");
const SYSTEM_PLAN = [KOPF_PLAN, SYSTEM_TEILE[1], ...REGELN_PLAN].join("\n");

// Wie Clara einen Plan genannt hat (je Praxis, Plan und Stand): im ganzen Gespräch heißt derselbe Plan gleich, auch wenn
// das Modell ihn beim nächsten Aufruf mit anderen Worten beschreibt (Probe 08.12.: erst "Vollkrone", dann "Keramikkrone").
const _wort = new Map();
const _WORT_MS = 60 * 60 * 1000;
export function benennung(clientId, p, neu) {
  const k = [clientId, p.kennung, p.geaendert || ""].join("|");
  const alt = _wort.get(k);
  if (alt && Date.now() - alt.at < _WORT_MS) return alt.text;
  const text = String(neu || "").trim();
  if (text) {
    if (_wort.size > 500) _wort.clear();
    _wort.set(k, { at: Date.now(), text });
  }
  return text;
}
/** Nur für Tests. */
export const _benennungLeeren = () => _wort.clear();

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
  const bezug = ["beschrieben", "keiner", "alle"].includes(d.bezug) ? d.bezug : "";
  const merkmal = bezug && Array.isArray(d.merkmal) ? d.merkmal.map((m) => String(m ?? "").trim()).filter(Boolean).slice(0, 6) : [];
  return { passend, mehrere, sicher: d.sicher === true && (passend.length === 1 || mehrere), versorgung, ...(bezug ? { bezug } : {}), ...(merkmal.length ? { merkmal } : {}) };
}

/**
 * Welcher Plan ist gemeint? plaene: [{ planart, geaendert, betrag, status, inhalt, satz }] (neueste zuerst).
 * zuletzt: Index des eben besprochenen Plans (-1: keiner), genannt: Indizes der Pläne, die Clara in ihrer letzten
 * Rückfrage genannt hat, in dieser Reihenfolge.
 * zweck "plan": es geht um die Arbeit an einem Plan (plan_ki), nicht ums Verschicken; dann ist mehrere immer false.
 * Liefert { passend: [Index], mehrere, sicher, versorgung: [Text je Plan] } oder null (Modell nicht erreichbar oder nicht lesbar).
 */
export async function planWaehlen(beschreibung, plaene, { heute = new Date(), chatFn = chat, zuletzt = -1, genannt = [], zweck = "mail" } = {}) {
  const amPlan = zweck === "plan";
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
    { role: "system", content: amPlan ? SYSTEM_PLAN : SYSTEM },
    { role: "user", content: `Heute ist ${datumLang(heute)}.\n${amPlan ? "Der Arzt sagt" : "Der Arzt sagt, welcher Plan"}: "${String(beschreibung || "").slice(0, 400) || "(keine Beschreibung)"}"${dazu ? `\n${dazu}` : ""}\n\nPläne:\n${liste}` },
  ], { temperature: 0, maxTokens: 400, timeoutMs: 25000 }).catch(() => null);
  let wahl = r?.ok ? wahlLesen(r.text, plaene.length) : null;
  if (wahl && amPlan) wahl = amPlanEntscheiden(wahl, plaene.length, faden && !genannt.length ? zuletzt : -1);
  // Der Faden (Michael 08.12.2026): ohne ein Wort zum Plan ist der eben besprochene gemeint. Das entscheidet das
  // Programm, nicht das Modell; vom Modell kommt dann nur noch, wie die Versorgung heißt. Gesendet wird ohnehin erst
  // nach der vorgelesenen Vorschau und dem Ja.
  if (ohne && faden) {
    wahl = { passend: [zuletzt], mehrere: false, sicher: true, versorgung: wahl?.versorgung || plaene.map(() => "") };
  }
  // Ohne Beschreibung kommt jeder Plan in Frage: dann nie "einen solchen Plan finde ich nicht", sondern die Auswahl.
  if (wahl && ohne && !wahl.passend.length) wahl.passend = plaene.map((_, i) => i);
  // Gespräch 10.12.2026, 07:14 (Bronckhorst, drei Pläne): "Implantatplan, Zahnersatzplan und Schienenplan" und "Du sollst
  // alle drei schicken" – das Modell wählte nur zwei, weil eben ein Plan besprochen war, und Clara fragte wieder. Nennt
  // der Arzt die Planarten beim Namen oder "alle (drei)", entscheidet das Programm; gesendet wird weiter erst nach der
  // vorgelesenen Vorschau und dem Ja.
  if (!amPlan) {
    const fest = festeWahl(beschreibung, plaene, genannt);
    if (fest) wahl = { ...(wahl || { versorgung: plaene.map(() => "") }), ...fest };
  }
  if (!wahl) log.warn?.(`[plan-mail] Planwahl nicht lesbar (${r?.reason || "keine Antwort"})`);
  return wahl;
}

const ARTEN_IM_SATZ = [
  ["Implantatplan", /implantat/i], ["Zahnersatzplan", /zahnersatz|krone|brücke|bruecke|prothese/i], ["Schienenplan", /schiene|\bukps\b|aufbiss|knirsch/i],
  ["PAR-Plan", /parodont|\bpar\b/i], ["KFO-Plan", /kieferorth|\bkfo\b/i],
];
const ZAHL = { zwei: 2, beide: 2, beiden: 2, drei: 3, vier: 4, fünf: 5 };

/** Eindeutige Wahl ohne Modell: Planarten beim Namen (je Art genau ein Plan) oder "alle (drei)". Sonst null. */
export function festeWahl(beschreibung, plaene, genannt = []) {
  const satz = String(beschreibung || "").toLowerCase();
  if (!satz || plaene.length < 2) return null;
  const arten = ARTEN_IM_SATZ.filter(([, m]) => m.test(satz)).map(([n]) => n);
  if (arten.length >= 2 && /,|und|sowie/.test(satz)) {  // eine Aufzählung, nicht "Implantat mit Krone"
    const je = arten.map((n) => plaene.map((p, i) => (kurzName(p) === n ? i : -1)).filter((i) => i >= 0));
    if (je.every((x) => x.length === 1)) return { passend: je.map((x) => x[0]), mehrere: true, sicher: true };
  }
  const alle = /\b(alle|beide|beiden|sämtliche|saemtliche)\b/.test(satz);
  if (!alle) return null;
  const zahl = (satz.match(/\b(?:alle|die)\s+(zwei|drei|vier|fünf)\b/) || [])[1] || (/\bbeide/.test(satz) ? "beide" : "");
  const n = zahl ? ZAHL[zahl] : 0;
  if (genannt.length > 1 && (!n || n === genannt.length)) return { passend: [...genannt], mehrere: true, sicher: true };
  if (!n || n === plaene.length) return { passend: plaene.map((_, i) => i), mehrere: true, sicher: true };
  return null;
}

/**
 * Arbeit an einem Plan: aus der Einordnung des Modells (bezug, passend) wird die Entscheidung. zuletzt: Index des eben
 * besprochenen Plans, -1 ohne Faden oder solange Claras Frage "Welchen Plan meinen Sie?" offen ist.
 *  - bezug "alle": er fragt nach den Plänen; alle stehen zur Wahl, Clara nennt sie.
 *  - bezug "keiner": der eben besprochene Plan, sonst stehen alle zur Wahl.
 *  - beschrieben, aber nicht eindeutig: passt der eben besprochene Plan dazu, ist er gemeint.
 */
// Ein Merkmal, das nur ein Betrag oder Faktor ist ("1.800 Euro", "Gesamtsumme 2000", "Faktor 3,5"). Eine nackte Zahl
// unter 100 kann ein Zahn sein und zählt nicht.
const NUR_BETRAG = /^(?:(?:auf|von|ca\.?|etwa|rund|ungefähr|gesamtsumme|gesamtbetrag|gesamt|summe|betrag|zielbetrag|preis|eigenanteil|faktor|euro|eur|€|[\d.,]+)\s*)+$/i;
export function istBetragsMerkmal(m) {
  const text = String(m || "").trim();
  if (!/\d/.test(text) || !NUR_BETRAG.test(text)) return false;
  return /euro|eur|€|summe|betrag|preis|faktor|eigenanteil/i.test(text) || Number(text.replace(/[^\d,]/g, "").replace(",", ".")) >= 100;
}

export function amPlanEntscheiden(wahl, anzahl, zuletzt = -1) {
  const alle = Array.from({ length: anzahl }, (_, i) => i);
  const aus = { ...wahl, mehrere: false, sicher: wahl.sicher && !wahl.mehrere };
  // Vierter Probelauf 08.12.2026: auf "Stell ihn auf 1.800 Euro." nach dem Heraussuchen ordnete das Modell den Betrag in
  // drei von vier Läufen als Merkmal ein; kein Plan hat diesen Betrag, und Clara sagte "Einen solchen Plan finde ich
  // nicht". Passt kein Plan und nennen die Merkmale nur Beträge oder einen Faktor, beschreibt der Satz keinen Plan.
  if (aus.bezug === "beschrieben" && !aus.passend.length && aus.merkmal?.length && aus.merkmal.every(istBetragsMerkmal)) aus.bezug = "keiner";
  if (aus.bezug === "alle") return { ...aus, passend: alle, sicher: false };
  if (aus.bezug === "keiner") return zuletzt >= 0 ? { ...aus, passend: [zuletzt], sicher: true } : { ...aus, passend: alle, sicher: false };
  if (zuletzt >= 0 && !aus.sicher && aus.passend.includes(zuletzt)) return { ...aus, passend: [zuletzt], sicher: true };
  return aus;
}

/** Ein Plan zum Vorlesen: "den Kostenvoranschlag Schiene vom 1.12. (Aufbissschiene im Oberkiefer)". */
export function planSprechen(p, versorgung) {
  return `${planKopf(p)}${versorgung ? ` (${versorgung})` : ""}`;
}

const aufzaehlen = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} und ${xs[xs.length - 1]}`);

// Kurze Namen (Michael 09.12.2026: "7 oder 8 mal die kompletten Titel mit Erstellungsdatum vorgelesen. Da nutzt man
// kürzere Bezüge, die relativ sind. Der Implantat-Plan ..."). Aus der Planart, die PlanR vergibt, nicht aus dem Satz des Arztes.
const KURZ = [
  [/implant/i, "Implantatplan"], [/zahnersatz/i, "Zahnersatzplan"], [/schiene|aufbiss/i, "Schienenplan"],
  [/parodont|\bpar\b/i, "PAR-Plan"], [/heil- und kostenplan|\bhkp\b/i, "HKP"], [/kieferorth|\bkfo\b/i, "KFO-Plan"],
  [/\bkons\b/i, "Kons-Plan"],
];
export function kurzName(p) {
  const art = String(p?.planart || p?.satz || "");
  return KURZ.find(([m]) => m.test(art))?.[1] || "";
}
// Welche Pläne Clara schon mit vollem Namen genannt hat (je Praxis, Plan und Stand). Danach heißen sie kurz; ein
// geänderter Plan wird wieder ganz genannt.
const _gesprochen = new Map();
const _GESPROCHEN_MS = 20 * 60 * 1000;
/** Nur für Tests. */
export const _gesprochenLeeren = () => _gesprochen.clear();

/**
 * Wie Clara Pläne nennt: beim ersten Mal ganz ("Kostenvoranschlag Implantologie vom 8.12. (Implantat an 37)"), danach
 * kurz ("den Implantatplan"), solange der kurze Name unter den Plänen des Patienten (alle) nur einmal vorkommt.
 * liste: [{ p, versorgung }]. Die Namen stehen im Akkusativ ("Für ihn gibt es ...", "Ich würde ihm ... schicken").
 */
export function planNennen(clientId, liste, alle = liste.map((x) => x.p)) {
  const jetzt = Date.now();
  const kurzAlle = alle.map(kurzName);
  const namen = liste.map(({ p, versorgung }) => {
    const k = kurzName(p);
    const t = _gesprochen.get(`${clientId}|${p.kennung}|${p.geaendert || ""}`);
    const eindeutig = k && kurzAlle.filter((x) => x === k).length <= 1;
    if (!eindeutig) return planSprechen(p, versorgung);
    // Michael 09.12.2026, 23:08: "Wenn wir über Pläne reden, brauchen wir nicht alle Details immer wieder." Auch beim
    // ersten Mal kein Titel mit Datum, nur die Art und was drin ist ("den Implantatplan (Implantat an 37)"); danach nur
    // noch "den Implantatplan". Das Datum bleibt, wo zwei Pläne derselben Art sonst verwechselt würden.
    return t && jetzt - t < _GESPROCHEN_MS ? `den ${k}` : `den ${k}${versorgung ? ` (${versorgung})` : ""}`;
  });
  if (_gesprochen.size > 500) _gesprochen.clear();
  for (const { p } of liste) if (p?.kennung) _gesprochen.set(`${clientId}|${p.kennung}|${p.geaendert || ""}`, jetzt);
  return namen;
}

/** Rückfrage, wenn nicht genau ein Plan sicher passt (Du-Form, Clara duzt). clientId: dann kurze Namen für schon Genanntes. */
export function rueckfrage(patient, plaene, wahl, clientId = "") {
  const zeigen = (idx) => (clientId
    ? planNennen(clientId, idx.slice(0, 4).map((i) => ({ p: plaene[i], versorgung: wahl.versorgung[i] })), plaene)
    : idx.slice(0, 4).map((i) => planSprechen(plaene[i], wahl.versorgung[i])));
  if (!wahl.passend.length) {
    const alle = plaene.map((_, i) => i);
    return `Einen solchen Plan finde ich für ${patient} nicht. Es gibt ${aufzaehlen(zeigen(alle))}${plaene.length > 4 ? " und weitere" : ""}. Welchen meinst du? Geschickt habe ich noch nichts.`;
  }
  if (wahl.passend.length === 1) {
    return `Für ${patient} habe ich ${zeigen(wahl.passend)[0]}. Meinst du den? Geschickt habe ich noch nichts.`;
  }
  if (wahl.passend.length > 4) {
    return `Für ${patient} habe ich ${wahl.passend.length} Pläne, zum Beispiel ${aufzaehlen(zeigen(wahl.passend))}. Welchen soll ich schicken?`;
  }
  return `Für ${patient} habe ich ${wahl.passend.length} Pläne: ${aufzaehlen(zeigen(wahl.passend))}. Welchen soll ich schicken, oder alle zusammen in einer Mail?`;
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
export function planMailText({ patient = "", plaene = [], an = "patient", sprecher = "", gruss = "", zusatz = "" } = {}) {
  // Pruefgespraech (Michael 09.12.2026, 23:30): Nadine fragt, was noch ins Anschreiben soll, und uebernimmt seine Worte
  // woertlich als eigenen Absatz. Ohne Zusatz bleibt der Text wie bisher.
  const extra = String(zusatz || "").trim().slice(0, 1000);
  const mitExtra = (teile) => (extra ? [...teile.slice(0, -4), "", extra, ...teile.slice(-4)] : teile);
  const viele = plaene.length > 1;
  const liste = plaene.map((p) => `- ${planZeile(p)}`).join("\n");
  const ende = ["Mit freundlichen Grüßen", String(gruss || "").trim()].filter(Boolean).join("\n");
  if (an === "mich") {
    return {
      subject: viele ? `${sammelwort(plaene)} von ${patient}` : `${planName(plaene[0])} von ${patient}`,
      body: [`Hallo${sprecher ? ` ${sprecher}` : ""},`, "",
        viele ? `im Anhang liegen die ${sammelwort(plaene)} von ${patient}:\n\n${liste}` : `im Anhang liegt ${weiblich(plaene[0]) ? "die" : "der"} ${planZeile(plaene[0])} von ${patient}.`,
        ...(extra ? ["", extra] : []),
      ].join("\n"),
    };
  }
  const fragen = "Bitte sehen Sie sich die Unterlagen in Ruhe an. Wenn Sie Fragen haben oder etwas mit uns besprechen möchten, "
    + "rufen Sie uns gern an oder antworten Sie einfach auf diese E-Mail.";
  if (an === "andere") {
    return {
      subject: `${viele ? sammelwort(plaene) : planName(plaene[0])} für ${patient}`,
      body: mitExtra(["Guten Tag,", "",
        viele ? `anbei übersenden wir Ihnen die ${sammelwort(plaene)} für ${patient}:\n\n${liste}`
          : `anbei übersenden wir Ihnen ${weiblich(plaene[0]) ? "die" : "den"} ${planZeile(plaene[0])} für ${patient}.`,
        "", fragen, "", ende]).join("\n"),
    };
  }
  return {
    subject: viele ? `Ihre ${sammelwort(plaene)}` : `${weiblich(plaene[0]) ? "Ihre" : "Ihr"} ${planName(plaene[0])}`,
    body: mitExtra([`Guten Tag${patient ? ` ${patient}` : ""},`, "",
      "vielen Dank für Ihr Vertrauen in unsere Praxis.", "",
      viele ? `Anbei übersenden wir Ihnen Ihre ${sammelwort(plaene)}:\n\n${liste}`
        : `Anbei übersenden wir Ihnen ${weiblich(plaene[0]) ? "Ihre" : "Ihren"} ${planZeile(plaene[0])}.`,
      "", fragen, "", ende]).join("\n"),
  };
}

/** Was Clara vor dem Senden vorliest: ein Plan wie bisher, mehrere als Aufzählung in einer Mail. */
export function vorschauSatz(saetze) {
  return saetze.length > 1 ? `${saetze.length} Pläne in einer Mail: ${aufzaehlen(saetze)}` : saetze[0] || "";
}
