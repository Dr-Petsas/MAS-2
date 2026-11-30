// Tatsachen neben dem gesprochenen Satz (29.11.2026): Die Planwerkzeuge antworten mit einem Satz zum Vorlesen
// (message, Betraege als Zahlwoerter). Die Schrift-Spalte braucht dasselbe als Tatsachen: Betraege als Zahl,
// den Satz mit Ziffern, die Auswahlpunkte als Liste, jede Frage mit Kennung. Hier wird nichts gerechnet und
// kein Satz des Nutzers gelesen: umgewandelt werden nur Saetze, die das MAS selbst gebaut hat.
import { zahlWort } from "./sprech.js";

// Erst beim ersten Gebrauch gefüllt: sprech.js und diese Datei laden sich über mitdenken.js gegenseitig.
let bis99 = null;
function kleineZahl(w) {
  if (!bis99) {
    bis99 = new Map();
    for (let n = 0; n < 100; n++) bis99.set(zahlWort(n), n);
  }
  return bis99.get(w);
}

function unterTausend(w) {
  const klein = kleineZahl(w);
  if (klein !== undefined) return klein;
  const i = w.indexOf("hundert");
  if (i < 0) return null;
  const h = w.slice(0, i) === "ein" ? 1 : kleineZahl(w.slice(0, i));
  if (!(h >= 1 && h <= 9)) return null;
  const rest = w.slice(i + 7);
  if (!rest) return h * 100;
  const r = kleineZahl(rest);
  return r >= 1 ? h * 100 + r : null;
}

/** Umkehrung von zahlWort (0 … 999 999); null, wenn das Wort kein solches Zahlwort ist. */
export function wortZahl(wort) {
  const w = String(wort || "");
  const i = w.indexOf("tausend");
  if (i < 0) return unterTausend(w);
  const vorn = w.slice(0, i);
  const t = vorn === "ein" ? 1 : unterTausend(vorn) ?? (vorn.endsWith("ein") ? unterTausend(`${vorn}s`) : null);
  if (!(t >= 1 && t <= 999)) return null;
  const rest = w.slice(i + 7);
  if (!rest) return t * 1000;
  const r = unterTausend(rest);
  return r >= 1 ? t * 1000 + r : null;
}

const euroSchrift = (cent) => `${(cent / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const W = "[a-zäöüß]+";
const VOR = "(?<![A-Za-zÄÖÜäöüß])";
const EURO = new RegExp(`${VOR}(${W}) Euro(?: (${W}))?`, "g");
const PROZENT = new RegExp(`${VOR}(${W}) Prozent`, "g");
const KOMMA = new RegExp(`${VOR}(${W}) Komma (${W})(?![a-zäöüß])`, "g");

/** Der gesprochene Satz für die Schrift: Eurobeträge, Prozente und Faktoren als Ziffern („2.144,01 €“). */
export function inSchrift(message) {
  return String(message ?? "")
    .replace(EURO, (ganz, euroWort, centWort) => {
      const euro = euroWort === "ein" ? 1 : wortZahl(euroWort);
      if (euro == null) return ganz;
      const cent = centWort ? wortZahl(centWort) : null;
      if (cent >= 1 && cent <= 99) return euroSchrift(euro * 100 + cent);
      return `${euroSchrift(euro * 100)}${centWort ? ` ${centWort}` : ""}`;
    })
    .replace(PROZENT, (ganz, wort) => {
      const n = wortZahl(wort);
      return n != null && n <= 100 ? `${n} %` : ganz;
    })
    .replace(KOMMA, (ganz, vor, nach) => {
      const a = wortZahl(vor), b = wortZahl(nach);
      return a != null && a <= 99 && b != null && b <= 9 ? `${a},${b}` : ganz;
    });
}

const BETRAG_FELDER = ["gesamt", "gesamtVorher", "festzuschuss", "eigenanteil", "eigenanteilVorher", "eigenanteilVon", "eigenanteilBis",
  "zuschussProzent", "honorar", "labor", "material", "materialLabor", "summe", "mehrkosten", "kassenanteil", "privat7"];

/** Nur bekannte Felder, als Zahl mit zwei Nachkommastellen; ohne Betrag kein Feld. */
export function betraege(roh) {
  const aus = {};
  for (const k of BETRAG_FELDER) {
    const v = roh?.[k];
    if (v === undefined || v === null || v === "" || !Number.isFinite(Number(v))) continue;
    aus[k] = Math.round(Number(v) * 100) / 100;
  }
  if (Array.isArray(roh?.teile)) {
    const teile = roh.teile.map((t) => ({ ...(t?.planart ? { planart: String(t.planart) } : {}), ...betraege({ ...t, teile: undefined }) }))
      .filter((t) => Object.keys(t).length > (t.planart ? 1 : 0));
    if (teile.length) aus.teile = teile;
  }
  return aus;
}

const punkt = (frage, punkte, feld = "", werte = null) => ({ frage, punkte, mehrere: false, ...(feld ? { feld } : {}), ...(werte ? { werte } : {}) });

/**
 * Ein Wort je Planart in allen Antworten: der Name des Planers, wie er auch in der Plankennung steht ("hkp|…").
 * Die kurzen Wörter, mit denen /tools/plan-rechnen bisher gerufen wird, gelten im Aufruf weiter.
 */
export const PLANART_MODUL = { kasse: "hkp", privat: "privat-kv", impl: "privat-impl", kons: "privat-kons", mkv: "kons-mkv", schiene: "privat-kb" };
const PLANART_WORT = Object.fromEntries(Object.entries(PLANART_MODUL).map(([wort, modul]) => [modul, wort]));
const kleinText = (v) => String(v ?? "").trim().toLowerCase();
/** Planart im Aufruf -> Name des Planers ("kasse" -> "hkp"); ein Planername bleibt, wie er ist. */
export const planartModul = (v) => PLANART_MODUL[kleinText(v)] || kleinText(v);
/** Planart im Aufruf -> kurzes Wort, mit dem gerechnet wird ("hkp" -> "kasse"); ein kurzes Wort bleibt, wie es ist. */
export const planartWort = (v) => PLANART_WORT[kleinText(v)] || kleinText(v);

/** Die Frage nach der Planart: Text der Punkte und der Wert, den das Werkzeug dafür nimmt. */
export const PLANART_AUSWAHL = punkt(
  "Welche Planart?",
  ["Kassen-HKP", "privater Zahnersatz", "Implantologie", "private Kons", "Füllungs-MKV", "Schiene privat"],
  "planart", ["kasse", "privat", "impl", "kons", "mkv", "schiene"].map(planartModul),
);

/** Kasse oder privat: als Planart die Namen der Planer, in einem anderen Feld (etwa prothese) die Wörter kasse und privat. */
export const kassePrivatAuswahl = (feld = "planart") => punkt("Über die Kasse oder privat?", ["Kasse", "privat"], feld, feld === "planart" ? ["hkp", "privat-kv"] : ["kasse", "privat"]);

/**
 * Fragen zur Ausführung: der Satz, wie er gesprochen wird, seine Punkte, das Feld des Werkzeugs für die Antwort und
 * je Punkt der Wert. Die Werte sind die der Engine (ausfuehrungIn); jeder Punkt ist das Wort, das die Engine als
 * diesen Wert liest (tests/werkzeugAntwort.test.mjs hält beides zusammen).
 */
export const AUSFUEHRUNG_FRAGEN = {
  werkstoff: { feld: "werkstoff", frage: "Welches Material – Nichtedelmetall, Zirkon, Presskeramik oder Gold?", punkte: ["Nichtedelmetall", "Zirkon", "Presskeramik", "Gold"], werte: ["nem", "zirkon", "presskeramik", "hochgold"] },
  werkstoffTeleskop: { feld: "werkstoff", frage: "Teleskope in Nichtedelmetall oder Gold?", punkte: ["Nichtedelmetall", "Gold"], werte: ["nem", "hochgold"] },
  verblendung: { feld: "verblendung", frage: "Teilverblendung, vestibuläre Verblendung oder Vollverblendung?", punkte: ["Teilverblendung", "vestibuläre Verblendung", "Vollverblendung"], werte: ["teil", "vestibulaer", "voll"] },
  abformung: { feld: "abformung", frage: "Intraoralscan oder konventioneller Abdruck?", punkte: ["Intraoralscan", "konventioneller Abdruck"], werte: ["scan", "abdruck"] },
  labor: { feld: "labor", frage: "Eigenlabor oder Fremdlabor?", punkte: ["Eigenlabor", "Fremdlabor"], werte: ["praxis", "gewerbe"] },
};
export const AUSFUEHRUNG_FELDER = ["werkstoff", "verblendung", "abformung", "labor"];

/**
 * Antworten auf die Ausführungsfragen aus den Feldern des Werkzeugs: je Feld das Wort, das die Engine im Auftrag liest.
 * Angenommen wird der Wert aus `werte` oder der Text des Punkts; alles andere bleibt ohne Wirkung.
 */
export function ausfuehrungWorte(b) {
  const aus = {};
  for (const k of AUSFUEHRUNG_FELDER) {
    const v = String(b?.[k] ?? "").trim().toLowerCase();
    if (!v) continue;
    const f = AUSFUEHRUNG_FRAGEN[k];
    const i = f.werte.includes(v) ? f.werte.indexOf(v) : f.punkte.findIndex((p) => p.toLowerCase() === v);
    if (i >= 0) aus[k] = f.punkte[i];
  }
  return aus;
}

/** Welche Fragen zur Ausführung gestellt werden, in der Reihenfolge des Satzes. Das Implantatsystem ist eine offene Frage. */
export function ausfuehrungFragen(fehlt, { nurTeleskope = false } = {}) {
  const f = Array.isArray(fehlt) ? fehlt : [];
  return [
    ...(f.includes("werkstoff") ? [nurTeleskope ? "werkstoffTeleskop" : "werkstoff", "verblendung"] : []),
    ...(f.includes("abformung") ? ["abformung"] : []),
    ...(f.includes("labor") ? ["labor"] : []),
  ];
}

export const ausfuehrungAuswahl = (fehlt, o) => ausfuehrungFragen(fehlt, o).map((k) => {
  const f = AUSFUEHRUNG_FRAGEN[k];
  return punkt(f.frage, f.punkte, f.feld, f.werte);
});

export const AKTION_AUSWAHL = punkt(
  "Was soll ich an der Position ändern?",
  ["entfernen", "hinzufügen", "Anzahl ändern", "Faktor ändern"], "aktion", ["entfernen", "hinzufuegen", "anzahl", "faktor"],
);

/**
 * Antwort eines Planwerkzeugs um die Tatsachen ergänzen. message bleibt, wie es ist.
 * - text: derselbe Satz mit Ziffern.
 * - rueckfrage: jede Frage trägt eine Kennung (auch `fehlt` und die Wahl unter mehreren HKPs).
 * - auswahl: Liste der Fragen mit festen Möglichkeiten; bei einer offenen Frage leer.
 * - betraege: nur Zahlen.
 * - merken / anweisung: getrennt, wenn der Aufrufer es verlangt (merkenGetrennt); sonst merken wie bisher.
 */
export function werkzeugAntwort(x, { merkenGetrennt = false } = {}) {
  if (!x || typeof x !== "object" || Array.isArray(x) || x.error) return x;
  const { befundstand, anweisung, ...y } = x;
  if (!y.rueckfrage && typeof y.fehlt === "string" && y.fehlt) y.rueckfrage = y.fehlt;
  if (!y.rueckfrage && Array.isArray(y.hkpAuswahl) && y.hkpAuswahl.length) y.rueckfrage = "hkp_wahl";
  if (y.rueckfrage && !Array.isArray(y.auswahl)) {
    y.auswahl = y.rueckfrage === "planart" ? [PLANART_AUSWAHL]
      : y.rueckfrage === "ausfuehrung" && Array.isArray(y.fehlt) ? ausfuehrungAuswahl(y.fehlt, { nurTeleskope: y.nurTeleskope === true })
        : [];
  }
  if (y.betraege) {
    const b = betraege(y.betraege);
    if (Object.keys(b).length) y.betraege = b; else delete y.betraege;
  }
  if (typeof y.message === "string" && y.message) y.text = inSchrift(y.message);
  const stand = String(befundstand || ""), rest = String(anweisung || "");
  if (merkenGetrennt) {
    if (stand) y.merken = stand; else delete y.merken;
    if (rest) y.anweisung = rest;
  } else if (stand || rest) {
    y.merken = [stand, rest].filter(Boolean).join("\n");
  }
  return y;
}
