// Messung: 01-Diktat -> richtige Befund-ID und richtiger Reiter (Michael 11.12.2026).
// Nachgestellte Diktate, KEINE Patientendaten. Ruft Qwen über strongLlm() auf.
// Nur mit Michaels Freigabe und nur, wenn Clara kein offenes Gespräch hat.
//
//   node scripts/test-befund01-diktat.mjs            -> alle Fälle
//   node scripts/test-befund01-diktat.mjs --nur 5    -> nur die ersten 5
//
// Gewertet je erwartetem Befund: Treffer = gleiche Befund-ID UND gleiche Zähne
// (bei Flächenbefunden zusätzlich gleiche Flächen). Extra-Befunde, die nicht
// erwartet waren, zählen als Fehlgriff.

import { parseBefund01Diktat, loadLegend } from "../src/lena/befund01Diktat.js";

const F = (zaehne, befund, flaechen = []) => ({ zaehne, befund, flaechen });

const FAELLE = [
  { t: "36 Karies mesial okklusal.", e: [F([36], "karies", ["mesial", "okklusal"])] },
  { t: "drei sechs MOD Füllung.", e: [F([36], "fuellung", ["mesial", "okklusal", "distal"])] },
  { t: "An 35 eine MOD-B.", e: [F([35], "fuellung", ["mesial", "okklusal", "distal", "vestibulaer"])] },
  { t: "46 ne F4, die ist insuffizient.", e: [F([46], "insuffizient")] },
  { t: "18 fehlt, 28 fehlt.", e: [F([18], "zahn_fehlt"), F([28], "zahn_fehlt")] },
  { t: "Zahn 47 ist ein X.", e: [F([47], "zahn_zerstoert")] },
  { t: "11 und 21 Kronen, intakt.", e: [F([11], "krone"), F([21], "krone")] },
  { t: "16 kw.", e: [F([16], "krone"), F([16], "ze_insuffizient")] },
  { t: "Brücke von 24 auf 26, 25 ist das Brückenglied.", e: [F([24], "krone"), F([26], "krone"), F([25], "brueckenglied")] },
  { t: "36 Implantat.", e: [F([36], "implantat")] },
  { t: "37 wurzelgefüllt, apikale Aufhellung.", e: [F([37], "wurzelfuellung"), F([37], "cap")] },
  { t: "Die Wurzelfüllung an 26 ist insuffizient.", e: [F([26], "i_wurzelfuellung")] },
  { t: "Keilförmige Defekte an 14 und 24.", e: [F([14], "keildefekt"), F([24], "keildefekt")] },
  { t: "Zahnstein Unterkieferfront, 31 32 41 42.", e: [F([31], "zahnstein"), F([32], "zahnstein"), F([41], "zahnstein"), F([42], "zahnstein")] },
  { t: "31 Lockerungsgrad eins.", e: [F([31], "lockerung")] },
  { t: "Furkationsbefall an 46.", e: [F([46], "furkation")] },
  { t: "48 retiniert und verlagert.", e: [F([48], "retiniert"), F([48], "verlagert")] },
  { t: "38 ist nur noch ein Wurzelrest.", e: [F([38], "wurzelrest")] },
  { t: "Im Oberkiefer fehlen alle Zähne.", e: [F([], "alle_fehlend_ok")] },
  { t: "Aphthe an der Wange links.", e: [F([], "aphthen")] },
  { t: "Kiefergelenk knackt beim Öffnen.", e: [F([], "kg_knacken")] },
  { t: "Abrasionen an 13 und 23.", e: [F([13], "abrasion"), F([23], "abrasion")] },
  { t: "17 Goldinlay okklusal.", e: [F([17], "goldinlay", ["okklusal"])] },
  { t: "Fissurenversiegelung an 36 und 46.", e: [F([36], "versiegelung"), F([46], "versiegelung")] },
  { t: "Engstand in der Unterkieferfront.", e: [F([], "engstand")] },
  { t: "äh 26 nein 27 Karies distal.", e: [F([27], "karies", ["distal"])] },
  { t: "So, weiter zum Unterkiefer.", e: [] },
  { t: "Fistel regio 45.", e: [F([45], "fistel")] },
  { t: "BOP an 16 und 26.", e: [F([16], "bop"), F([26], "bop")] },
  { t: "Teleskopkronen auf 33 und 43.", e: [F([33], "teleskop"), F([43], "teleskop")] },
];

// Zweite Runde (nach der Prompt-Nachbesserung neu geschrieben, vorher nie
// gegen Qwen gelaufen) — prüft, ob die Nachbesserung nur auswendig gelernt ist.
const NEU = [
  { t: "vier sieben okklusal Karies, vier sechs fehlt.", e: [F([47], "karies", ["okklusal"]), F([46], "zahn_fehlt")] },
  { t: "Fünfzehn hat eine OD Füllung.", e: [F([15], "fuellung", ["okklusal", "distal"])] },
  { t: "Zwölf Veneer.", e: [F([12], "veneer")] },
  { t: "34 und 44 sind x.", e: [F([34], "zahn_zerstoert"), F([44], "zahn_zerstoert")] },
  { t: "An 22 eine Schmelzfraktur.", e: [F([22], "schmelzfraktur")] },
  { t: "Plaque an allen Unterkiefer-Frontzähnen, also 33 bis 43.", e: [33, 32, 31, 41, 42, 43].map((z) => F([z], "plaque")) },
  { t: "Implantat regio 46 locker.", e: [F([46], "implantat"), F([46], "imp_lockerung")] },
  { t: "Bei 16 Furkation, Lockerung zwei.", e: [F([16], "furkation"), F([16], "lockerung")] },
  { t: "Wurzelstift in 25.", e: [F([25], "wurzelstift")] },
  { t: "Die Krone auf 36 ist erneuerungsbedürftig.", e: [F([36], "krone"), F([36], "ze_insuffizient")] },
  { t: "Leukoplakie am Zungenrand.", e: [F([], "leukoplakie")] },
  { t: "Gingivitis generalisiert im Oberkiefer.", e: [F([], "gingivitis")] },
  { t: "17 Keramikinlay MO.", e: [F([17], "keramikinlay", ["mesial", "okklusal"])] },
  { t: "21 ist ein Milchzahn, nein Quatsch, 61 ist noch da.", e: [F([61], "milchzahn")] },
  { t: "Perkussion positiv an 37.", e: [F([37], "perk_plus")] },
  { t: "Zahn 45 sensibel.", e: [F([45], "sensibilitaet")] },
  { t: "Im Unterkiefer sind alle Zähne ersetzt.", e: [F([], "alle_ersetzt_uk")] },
  { t: "Und bei 26 noch mesial Karies.", e: [F([26], "karies", ["mesial"])] },
  { t: "Das war's mit Kons, keine weiteren.", e: [] },
  { t: "Abszess vestibulär regio 36.", e: [F([36], "abszess")] },
];

const sameSet = (a = [], b = []) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function zerlegen(list) {
  // je Zahn ein Eintrag, damit „zaehne:[31,32]“ und Einzeleinträge gleich zählen
  const out = [];
  for (const b of list) {
    const zs = b.zaehne && b.zaehne.length ? b.zaehne : [null];
    for (const z of zs) out.push({ z, id: b.befund, fl: b.flaechen || [] });
  }
  return out;
}

// Worksheet (11.12.2026): neue Befunde in KB und SLM (STOP-BANG), ohne Zahn.
const WS = [
  { t: "Schliffmarken an 13 und 23.", e: [F([13], "schliffmarken"), F([23], "schliffmarken")] },
  { t: "Deutliche Zungenimpressionen.", e: [F([], "zungenimpression")] },
  { t: "Wangenimpressionen beidseits, sie knirscht nachts.", e: [F([], "wangenimpression"), F([], "bruxismus")] },
  { t: "Patient schnarcht laut und ist tagsüber oft müde.", e: [F([], "sb_schnarchen"), F([], "sb_muede")] },
  { t: "Die Frau hat beobachtet, dass er nachts Atemaussetzer hat. Bluthochdruck bekannt.", e: [F([], "sb_atemaussetzer"), F([], "sb_blutdruck")] },
  { t: "Halsumfang 43 Zentimeter.", e: [F([], "sb_hals40")] },
  { t: "36 Karies okklusal, außerdem presst sie tagsüber.", e: [F([36], "karies", ["okklusal"]), F([], "bruxismus")] },
];
const args = process.argv.slice(2);
const SET = args.includes("--ws") ? WS : args.includes("--neu") ? NEU : FAELLE;
const nur = args.includes("--nur") ? Number(args[args.indexOf("--nur") + 1]) : SET.length;
const legend = loadLegend();
let erwartet = 0; let treffer = 0; let fehlgriffe = 0; let reiterOk = 0;
const zeilen = [];
for (const f of SET.slice(0, nur)) {
  const t0 = Date.now();
  const r = await parseBefund01Diktat(f.t, []);
  const ms = Date.now() - t0;
  const soll = zerlegen(f.e);
  const ist = zerlegen(r.befunde || []);
  const offen = [...ist];
  let hit = 0;
  for (const s of soll) {
    erwartet++;
    const i = offen.findIndex((x) => x.z === (s.z ?? null) && x.id === s.id
      && (!s.fl.length || sameSet(s.fl, x.fl)));
    if (i >= 0) { hit++; treffer++; offen.splice(i, 1); }
    const j = (r.befunde || []).findIndex((b) => legend.befunde[b.befund]?.tab === legend.befunde[s.id]?.tab
      && (b.zaehne || []).includes(s.z));
    if (j >= 0 || (s.z === null && (r.befunde || []).some((b) => legend.befunde[b.befund]?.tab === legend.befunde[s.id]?.tab))) reiterOk++;
  }
  fehlgriffe += offen.length;
  const ok = r.ok && hit === soll.length && offen.length === 0;
  zeilen.push(`${ok ? "OK " : "XX "} ${ms}ms  ${f.t}\n     soll: ${JSON.stringify(f.e)}\n     ist:  ${JSON.stringify(r.befunde || [])}${r.unklar?.length ? `\n     frage: ${r.unklar.join(" | ")}` : ""}${r.ok ? "" : `\n     FEHLER: ${r.reason}`}`);
}
console.log(zeilen.join("\n"));
console.log(`\nBefunde richtig (ID + Zahn + ggf. Flächen): ${treffer}/${erwartet} = ${erwartet ? Math.round(100 * treffer / erwartet) : 0} %`);
console.log(`Richtiger Reiter: ${reiterOk}/${erwartet} = ${erwartet ? Math.round(100 * reiterOk / erwartet) : 0} %`);
console.log(`Zusätzliche, nicht gesagte Befunde: ${fehlgriffe}`);
