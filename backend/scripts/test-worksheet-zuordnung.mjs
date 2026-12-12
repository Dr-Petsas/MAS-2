// Messung: Behandlung -> Besuchsgrund bzw. SignR-Vorlage der Praxis (Michael 12.12.2026).
// Erfundene Praxislisten und Behandlungen, KEINE Patientendaten, keine Datenbank.
// Ruft Qwen auf, dasselbe Modell wie Clara am Telefon: nur mit Michaels Freigabe.
// Vor jeder Anfrage muss das Modell 15 s still sein (wie ReplyR, claraFrei.ts).
//
//   node scripts/test-worksheet-zuordnung.mjs          -> Runde 1
//   node scripts/test-worksheet-zuordnung.mjs --neu    -> Runde 2
//   node scripts/test-worksheet-zuordnung.mjs --neu3   -> Runde 3, --neu4 -> Runde 4, --alle -> alles
import { worksheetZuordnung } from "../src/lena/worksheetZuordnung.js";
import { strongLlm } from "../src/mail/llm.js";

// e = erlaubte Eintraege, "" = nichts Passendes.
const RUNDE1 = [
  { name: "Praxis A, ausgeschrieben", art: "besuchsgrund",
    liste: ["Kontrolluntersuchung", "Neupatient", "Professionelle Zahnreinigung", "Füllungstherapie", "Wurzelkanalbehandlung", "Zahnentfernung", "Weisheitszahn-OP", "Parodontitisbehandlung", "Zahnersatz Präparation", "Zahnersatz Eingliederung", "Implantation", "Schmerzen", "Schienenabformung", "Bleaching", "Kinderprophylaxe"],
    faelle: [
      ["Prophylaxe: Professionelle Zahnreinigung", ["Professionelle Zahnreinigung"]],
      ["Füllungen unten links: Füllung 36 okklusal/mesial, Füllung 37 okklusal", ["Füllungstherapie"]],
      ["Füllungen unten rechts: Füllung erneuern 46 okklusal/distal", ["Füllungstherapie"]],
      ["Wurzel und Füllungen oben rechts: Wurzelbehandlung 16, Füllung 15 distal", ["Wurzelkanalbehandlung"]],
      ["Chirurgie oben rechts: Extraktion 18", ["Zahnentfernung"]],
      ["Chirurgie unten links: Osteotomie / Freilegung 38", ["Weisheitszahn-OP"]],
      ["Krone 26", ["Zahnersatz Präparation"]],
      ["Brücke 24 bis 26", ["Zahnersatz Präparation"]],
      ["Implantat 36", ["Implantation"]],
      ["PAR-Strecke (Antrag, AIT, UPT)", ["Parodontitisbehandlung"]],
      ["Aufbissschiene", ["Schienenabformung"]],
      ["Überweisung Schlafmedizin", [""]],
    ] },
  { name: "Praxis B, Kürzel", art: "besuchsgrund",
    liste: ["01", "PZR", "Kons", "Endo", "Ex", "Ost", "PAR AIT", "PAR UPT", "ZE Präp", "ZE Einsetzen", "Impl", "Schmerzpatient", "KFO Beratung", "Besprechung"],
    faelle: [
      ["Prophylaxe: Professionelle Zahnreinigung", ["PZR"]],
      ["Füllungen oben links: Füllung 25 okklusal", ["Kons"]],
      ["Wurzel und Füllungen unten rechts: Wurzelbehandlung 46", ["Endo"]],
      ["Wurzel und Füllungen unten links: Revision Wurzelfüllung 36", ["Endo"]],
      ["Chirurgie oben links: Extraktion 28", ["Ex"]],
      ["Chirurgie unten rechts: Osteotomie / Freilegung 48", ["Ost"]],
      ["Chirurgie unten links: Extraktion 36, Osteotomie / Freilegung 38", ["Ost"]],
      ["Krone 11", ["ZE Präp"]],
      ["Teilprothese 36 bis 37", ["ZE Präp"]],
      ["Implantat 25", ["Impl"]],
      ["Schleimhaut abklären", ["01", "Besprechung", ""]],
    ] },
  { name: "Praxis C, SignR-Vorlagen", art: "vorlage",
    liste: ["Anamnesebogen", "Datenschutzerklärung", "Aufklärung Extraktion", "Aufklärung operative Weisheitszahnentfernung", "Aufklärung Implantation", "Aufklärung Wurzelbehandlung", "MKV § 28", "Privatvereinbarung PZR", "Einwilligung Fotodokumentation", "Aufklärung Lokalanästhesie"],
    faelle: [
      ["Vereinbarung über eine professionelle Zahnreinigung als Privatleistung", ["Privatvereinbarung PZR"]],
      ["Mehrkostenvereinbarung für eine Füllung", ["MKV § 28"]],
      ["Aufklärung und Einwilligung für die Entfernung eines Zahns", ["Aufklärung Extraktion"]],
      ["Aufklärung und Einwilligung für die operative Entfernung oder Freilegung eines verlagerten Zahns", ["Aufklärung operative Weisheitszahnentfernung"]],
      ["Aufklärung und Einwilligung für eine Wurzelspitzenresektion", [""]],
    ] },
  { name: "Praxis D, wenig angelegt", art: "vorlage",
    liste: ["Anamnese", "DSGVO", "OP-Aufklärung allgemein"],
    faelle: [
      ["Vereinbarung über eine professionelle Zahnreinigung als Privatleistung", [""]],
      ["Aufklärung und Einwilligung für die Entfernung eines Zahns", ["OP-Aufklärung allgemein"]],
      ["Aufklärung und Einwilligung für eine Wurzelspitzenresektion", ["OP-Aufklärung allgemein"]],
    ] },
];
const RUNDE2 = [
  { name: "Praxis E, gemischt", art: "besuchsgrund",
    liste: ["Erstuntersuchung", "Halbjahreskontrolle", "Dentalhygiene 60", "Dentalhygiene 90", "Karies / Füllung", "WKB", "Zahn ziehen", "Chirurgischer Eingriff", "Parotherapie", "Krone/Brücke beschleifen", "Krone/Brücke einsetzen", "Prothese Abdruck", "Knirscherschiene", "Implantatberatung", "Notfall"],
    faelle: [
      ["Prophylaxe: Professionelle Zahnreinigung", ["Dentalhygiene 60", "Dentalhygiene 90"]],
      ["Füllungen oben rechts: Füllung 14 okklusal", ["Karies / Füllung"]],
      ["Wurzel und Füllungen oben links: Wurzelbehandlung 26", ["WKB"]],
      ["Chirurgie unten rechts: Extraktion 47", ["Zahn ziehen"]],
      ["Chirurgie unten rechts: Osteotomie / Freilegung 48", ["Chirurgischer Eingriff"]],
      ["Chirurgie oben rechts: Revision + WSR 16", ["Chirurgischer Eingriff"]],
      ["Brücke 35 bis 37", ["Krone/Brücke beschleifen"]],
      ["Teilprothese 45 bis 47", ["Prothese Abdruck"]],
      ["PAR-Strecke (Antrag, AIT, UPT)", ["Parotherapie"]],
      ["Aufbissschiene", ["Knirscherschiene"]],
      ["Implantat 46", ["Chirurgischer Eingriff", "Implantatberatung"]],
      ["Überweisung Schlafmedizin", [""]],
    ] },
  { name: "Praxis F, SignR-Vorlagen", art: "vorlage",
    liste: ["Gesundheitsfragebogen", "Einwilligung Zahnextraktion", "Einwilligung WSR", "Kostenvereinbarung Kunststofffüllung", "Abtretung Factoring", "PZR Aufklärung & Kosten"],
    faelle: [
      ["Vereinbarung über eine professionelle Zahnreinigung als Privatleistung", ["PZR Aufklärung & Kosten"]],
      ["Mehrkostenvereinbarung für eine Füllung", ["Kostenvereinbarung Kunststofffüllung"]],
      ["Aufklärung und Einwilligung für die Entfernung eines Zahns", ["Einwilligung Zahnextraktion"]],
      ["Aufklärung und Einwilligung für eine Wurzelspitzenresektion", ["Einwilligung WSR"]],
    ] },
];

const RUNDE3 = [
  { name: "Praxis G, SignR-Vorlagen", art: "vorlage",
    liste: ["Anamnese Erwachsene", "Anamnese Kinder", "Datenschutz", "Aufklärung Wurzelkanalbehandlung", "Aufklärung Parodontitistherapie", "Aufklärung Zahnersatz", "Bleaching Vereinbarung", "Aufklärung Osteotomie"],
    faelle: [
      ["Vereinbarung über eine professionelle Zahnreinigung als Privatleistung", [""]],
      ["Mehrkostenvereinbarung für eine Füllung", [""]],
      ["Aufklärung und Einwilligung für die Entfernung eines Zahns", [""]],
      ["Aufklärung und Einwilligung für die operative Entfernung oder Freilegung eines verlagerten Zahns", ["Aufklärung Osteotomie"]],
      ["Aufklärung und Einwilligung für eine Wurzelspitzenresektion", [""]],
    ] },
  { name: "Praxis H, SignR-Vorlagen", art: "vorlage",
    liste: ["Patientenaufnahme", "Chirurgie Einverständnis", "Zuzahlung Komposit", "Prophylaxe Selbstzahler", "Recall Einwilligung"],
    faelle: [
      ["Vereinbarung über eine professionelle Zahnreinigung als Privatleistung", ["Prophylaxe Selbstzahler"]],
      ["Mehrkostenvereinbarung für eine Füllung", ["Zuzahlung Komposit"]],
      ["Aufklärung und Einwilligung für die Entfernung eines Zahns", ["Chirurgie Einverständnis"]],
      ["Aufklärung und Einwilligung für eine Wurzelspitzenresektion", ["Chirurgie Einverständnis"]],
    ] },
  { name: "Praxis I, knapp", art: "besuchsgrund",
    liste: ["Kontrolle", "Prophy", "Behandlung kurz", "Behandlung lang", "OP", "Schmerz"],
    faelle: [
      ["Prophylaxe: Professionelle Zahnreinigung", ["Prophy"]],
      ["Füllungen unten links: Füllung 36 okklusal", ["Behandlung kurz", "Behandlung lang"]],
      ["Wurzel und Füllungen oben links: Wurzelbehandlung 26", ["Behandlung lang"]],
      ["Chirurgie unten links: Osteotomie / Freilegung 38", ["OP"]],
      ["Krone 46", ["Behandlung lang"]],
      ["Schleimhaut abklären", ["Kontrolle"]],
    ] },
];

const RUNDE4 = [
  { name: "Praxis J, SignR-Vorlagen", art: "vorlage",
    liste: ["Erhebungsbogen", "Schweigepflichtentbindung", "Aufklärung Füllungstherapie", "Aufklärung Zahnextraktion und Weisheitszähne", "Aufklärung Implantat", "Vereinbarung Zahnaufhellung", "Einverständnis Minderjährige"],
    faelle: [
      ["Vereinbarung über eine professionelle Zahnreinigung als Privatleistung", [""]],
      ["Mehrkostenvereinbarung für eine Füllung", [""]],
      ["Aufklärung und Einwilligung für die Entfernung eines Zahns", ["Aufklärung Zahnextraktion und Weisheitszähne"]],
      ["Aufklärung und Einwilligung für die operative Entfernung oder Freilegung eines verlagerten Zahns", ["Aufklärung Zahnextraktion und Weisheitszähne"]],
      ["Aufklärung und Einwilligung für eine Wurzelspitzenresektion", [""]],
    ] },
  { name: "Praxis K, SignR-Vorlagen", art: "vorlage",
    liste: ["Anamnese", "PZR-Vertrag", "Mehrkosten Füllung", "Exzision", "Extraktion", "Osteotomie", "Resektion Wurzelspitze", "HKP Info"],
    faelle: [
      ["Vereinbarung über eine professionelle Zahnreinigung als Privatleistung", ["PZR-Vertrag"]],
      ["Mehrkostenvereinbarung für eine Füllung", ["Mehrkosten Füllung"]],
      ["Aufklärung und Einwilligung für die Entfernung eines Zahns", ["Extraktion"]],
      ["Aufklärung und Einwilligung für die operative Entfernung oder Freilegung eines verlagerten Zahns", ["Osteotomie"]],
      ["Aufklärung und Einwilligung für eine Wurzelspitzenresektion", ["Resektion Wurzelspitze"]],
    ] },
  { name: "Praxis L, gemischt", art: "besuchsgrund",
    liste: ["Vorsorge", "Zahnreinigung", "Füllung klein", "Füllung groß", "Wurzelbehandlung 1. Sitzung", "Wurzelbehandlung 2. Sitzung", "Extraktion einfach", "Chirurgie", "Abdruck Krone", "Krone einsetzen", "Taschenmessung", "AIT", "Schiene Scan"],
    faelle: [
      ["Prophylaxe: Professionelle Zahnreinigung", ["Zahnreinigung"]],
      ["Füllungen oben rechts: Füllung 16 okklusal/mesial/distal", ["Füllung klein", "Füllung groß"]],
      ["Wurzel und Füllungen unten links: Wurzelbehandlung 35", ["Wurzelbehandlung 1. Sitzung"]],
      ["Chirurgie oben links: Extraktion 24", ["Extraktion einfach"]],
      ["Chirurgie oben links: Osteotomie / Freilegung 28", ["Chirurgie"]],
      ["Zahnfleisch messen", ["Taschenmessung"]],
      ["Krone 36", ["Abdruck Krone"]],
      ["Aufbissschiene", ["Schiene Scan"]],
    ] },
];

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
async function last() {
  const t = await (await fetch(strongLlm().base.replace(/\/v1$/, "") + "/metrics", { signal: AbortSignal.timeout(5000) })).text();
  const summe = (n) => t.split("\n").filter((z) => z.startsWith(n + "{")).reduce((a, z) => a + Number(z.slice(z.lastIndexOf(" ") + 1)), 0);
  if (!t.includes("vllm:request_success_total{")) throw new Error("Kennzahlen unvollständig");
  return { offen: summe("vllm:num_requests_running") + summe("vllm:num_requests_waiting"), fertig: summe("vllm:request_success_total") };
}
async function still() {
  for (let i = 0; i < 40; i++) {
    const a = await last();
    await warte(15000);
    const b = await last();
    if (!a.offen && !b.offen && a.fertig === b.fertig) return;
    console.log("  Modell wird benutzt, warte …");
  }
  throw new Error("Clara oder Nadine ist beschäftigt, abgebrochen");
}

/** Nachgebaute Datenbank: nur die Praxisliste, gemerkt wird nichts. */
function liste(namen) {
  const blatt = { get: async () => ({ exists: false }), set: async () => {}, collection: () => ({
    doc: () => blatt, get: async () => ({ forEach: (f) => namen.forEach((name, i) => f({ id: `e${String(i + 10)}`, data: () => ({ name }) })) }) }) };
  return { collection: () => ({ doc: () => blatt }) };
}

let gut = 0, alle = 0;
const alleRunden = process.argv.includes("--alle") ? [...RUNDE1, ...RUNDE2, ...RUNDE3, ...RUNDE4] : null;
for (const p of alleRunden || (process.argv.includes("--neu4") ? RUNDE4 : process.argv.includes("--neu3") ? RUNDE3 : process.argv.includes("--neu") ? RUNDE2 : RUNDE1)) {
  await still();
  const t0 = Date.now();
  const r = await worksheetZuordnung(liste(p.liste), { clientId: "test", locationId: "test" },
    { art: p.art, wuensche: p.faelle.map(([text], i) => ({ key: `f${i}`, text })) });
  console.log(`\n${p.name} (${Date.now() - t0} ms)`);
  p.faelle.forEach(([text, e], i) => {
    const z = r.zuordnung[`f${i}`], ist = z ? z.name || "" : null;
    const ok = ist !== null && e.includes(ist);
    alle += 1; if (ok) gut += 1;
    console.log(`${ok ? "OK" : "XX"}  ${text}  ->  ${ist === null ? "keine Antwort" : ist || "(nichts)"}${ok ? "" : `   erwartet: ${e.map((x) => x || "(nichts)").join(" / ")}`}`);
  });
}
console.log(`\nRichtig: ${gut} von ${alle}`);
