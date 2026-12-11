// 01-Diktat über das Sprachmodell (Michael 11.12.2026).
// ---------------------------------------------------------------------------
// Die aufgefächerte 01 (public/m/lena-01) hat 10 Reiter mit festen Befund-IDs
// (perio-legend.js). Bisher hat perio-voice.js gesprochene Sätze mit festen
// Textmustern (LenaVoiceChart.parseUtterance) auf wenige KZBV-Kürzel gelegt.
// Jetzt versteht Qwen den Satz und ordnet JEDEN Befund dem richtigen Reiter
// und der richtigen Befund-ID zu, inkl. Kürzel wie „F4“, „MOD-B an 35“, „X“.
//
// Einzige Quelle der Befundliste bleibt perio-legend.js (wird hier per vm
// gelesen), damit Oberfläche und Sprachmodell nie auseinanderlaufen.
// Unser Code prüft die Antwort nur formal (bekannte ID, gültiger Zahn,
// gültige Fläche) und verwirft alles andere. Es gibt kein Textmuster-Raten.

import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { chat, strongLlm } from "../mail/llm.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LEGEND_FILE = path.join(__dirname, "..", "..", "public", "m", "lena-01", "perio-legend.js");

const FDI_OK = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28,
  31, 32, 33, 34, 35, 36, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48,
  51, 52, 53, 54, 55, 61, 62, 63, 64, 65, 71, 72, 73, 74, 75, 81, 82, 83, 84, 85,
]);
// Flächen-Schlüssel wie in perio-chart.js (SURFACE_KEYS).
export const FLAECHEN = ["okklusal", "mesial", "distal", "vestibulaer", "lingual_palatinal"];
const FLAECHEN_SET = new Set(FLAECHEN);

let legendCache = null;

/** { tabs:[{id,label,title}], befunde:{id:{tab,label,arch?}} } aus perio-legend.js */
export function loadLegend(file = LEGEND_FILE) {
  if (legendCache && file === LEGEND_FILE) return legendCache;
  const ctx = { window: {}, globalThis: {} };
  ctx.globalThis = ctx.window;
  vm.runInNewContext(readFileSync(file, "utf8"), ctx, { filename: "perio-legend.js" });
  const PL = ctx.window.PerioLegend;
  if (!PL || !Array.isArray(PL.TABS) || !PL.LEGENDS) throw new Error("perio-legend.js: PerioLegend fehlt");
  const befunde = {};
  for (const t of PL.TABS) {
    for (const it of PL.LEGENDS[t.id] || []) {
      befunde[it.id] = { tab: t.id, label: it.label, ...(it.arch ? { arch: it.arch } : {}) };
    }
  }
  const out = { tabs: PL.TABS.map((t) => ({ id: t.id, label: t.label, title: t.title })), befunde };
  if (file === LEGEND_FILE) legendCache = out;
  return out;
}

function befundListe(legend) {
  const L = [];
  for (const t of legend.tabs) {
    const ids = Object.entries(legend.befunde).filter(([, b]) => b.tab === t.id);
    if (!ids.length) continue;
    L.push(`Reiter ${t.label} (${t.title}):`);
    for (const [id, b] of ids) L.push(`  ${id} = ${b.label}${b.arch ? ` (ganzer ${b.arch === "ok" ? "Oberkiefer" : "Unterkiefer"}, ohne Zahn)` : ""}`);
  }
  return L.join("\n");
}

export function buildSystemPrompt(legend = loadLegend()) {
  return [
    "Du bist Lena, Schreibkraft am Zahnarztstuhl. Der Zahnarzt diktiert den 01-Befund",
    "(eingehende Untersuchung). Du bekommst EINEN diktierten Satz (Spracherkennung, kann",
    "Hörfehler enthalten) und den bisherigen Kontext. Zerlege ihn in Einzelbefunde und",
    "ordne JEDEN Befund genau einer Befund-ID aus der Liste zu.",
    "",
    "Befund-IDs je Reiter:",
    befundListe(legend),
    "",
    "Zahnangaben: FDI-Schema, zweistellig (11–48, Milchzähne 51–85). Gesprochene Ziffern",
    "zusammensetzen: 'drei sechs' = 36. 'regio' gehört zur Zahnnummer.",
    "Zahlwörter sind die Zahl selbst: 'zwölf' = 12, 'fünfzehn' = 15, 'siebenundzwanzig' = 27.",
    "Bereiche ('33 bis 43', 'von 14 bis 17'): nur die Zähne im Bogen dazwischen. Über die",
    "Mitte geht es vom einen Quadranten zum anderen: 33 bis 43 = 33,32,31,41,42,43.",
    "Korrigiert sich der Arzt ('nein', 'Quatsch', 'ich meine', 'Korrektur'), gilt nur die",
    "korrigierte Aussage; die verworfene trägst du nicht ein.",
    "Flächen nur aus: okklusal, mesial, distal, vestibulaer, lingual_palatinal.",
    "Kürzel der Flächen: O/occlusal/inzisal = okklusal, M = mesial, D = distal,",
    "B/V/bukkal/labial/vestibulär = vestibulaer, L/P/lingual/palatinal = lingual_palatinal.",
    "'MOD' = mesial+okklusal+distal; 'MOD-B' zusätzlich vestibulaer.",
    "KZBV-Befundkürzel (wie im 01 der Praxissoftware): f = fehlender Zahn (zahn_fehlt);",
    "x = nicht erhaltungswürdiger Zahn und ww = weitgehend zerstörter Zahn (beide zahn_zerstoert);",
    "k = Krone (krone); kw = erneuerungsbedürftige Krone (krone UND ze_insuffizient);",
    "b = Brückenglied (brueckenglied); t = Teleskopkrone (teleskop); e = ersetzter Zahn",
    "(prothesenzahn); i = Implantat (implantat); pkw = Teilkrone erneuerungsbedürftig",
    "(teilkrone UND ze_insuffizient); ')(' = Lückenschluss (lueckenschluss).",
    "Weitere Praxissprache: 'F1'–'F4' = Füllung mit 1–4 Flächen (fuellung; Flächen nur,",
    "wenn sie genannt wurden); 'C'/'ca'/'kariös' = Karies; 'WF' = Wurzelfüllung.",
    "Ein 'B' INNERHALB einer Flächenangabe (MOD-B, OB) ist die bukkale Fläche, kein Brückenglied.",
    "Erneuerungsbedürftige Füllung = insuffizient; erneuerungsbedürftige Krone = krone + ze_insuffizient.",
    "Brücke: die Pfeilerzähne tragen Kronen (krone), der Zwischenraum ist brueckenglied.",
    "lueckenschluss nur, wenn eine Lücke ausdrücklich durch Zahnwanderung geschlossen ist.",
    "Gesagte Flächenzahl (F3, F4) ohne genannte Flächen: flaechen leer lassen, nicht raten.",
    "Bezieht sich ein Befund ohne Zahnnummer erkennbar auf den zuletzt genannten Zahn im",
    "Kontext, nimm diesen Zahn. Ganzkiefer-Befunde (arch) ohne Zahn.",
    "Wird eine Zahnnummer genannt, gehört sie IMMER in zaehne, nie in region.",
    "Befunde OHNE Zahnangabe (z. B. Gingivitis generalisiert, Blutung, Kiefergelenk knackt,",
    "Aphthe an der Wange, Engstand in der Front) NICHT weglassen und KEINE Zähne raten:",
    "zaehne leer lassen und den gesagten Ort kurz in \"region\" schreiben",
    "(z. B. \"Oberkiefer generalisiert\", \"Wange links\", \"UK-Front\").",
    "",
    "Regeln:",
    "- ERFINDE NICHTS. Nur was gesagt wurde. Kein Befund ohne Bezug im Satz.",
    "- Passt etwas zu keiner ID, schreibe es in 'unklar'",
    "  als kurze Rückfrage an den Arzt (Deutsch, ein Satz).",
    "- Steuerwörter und Smalltalk sind keine Befunde. Sagt der Arzt sinngemäß, dass es",
    "  hier nichts (mehr) gibt oder es weitergehen soll (z. B. 'keine', 'nichts',",
    "  'weiter', 'fertig'), setze \"steuer\": \"weiter\", sonst \"steuer\": \"\".",
    "",
    "Antworte NUR mit JSON, ohne Erklärung:",
    '{"befunde":[{"zaehne":[36],"befund":"karies","flaechen":["mesial","okklusal"],"region":""}],"unklar":[],"steuer":""}',
  ].join("\n");
}

function extractJson(text) {
  const t = String(text || "").replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

/** Formale Prüfung der Modell-Antwort: nur bekannte IDs, gültige Zähne/Flächen. */
export function sanitize(raw, legend = loadLegend()) {
  const befunde = [];
  const verworfen = [];
  for (const b of Array.isArray(raw?.befunde) ? raw.befunde : []) {
    const id = String(b?.befund || "").trim();
    const meta = legend.befunde[id];
    if (!meta) { verworfen.push({ grund: "unbekannte_id", eintrag: b }); continue; }
    const zaehne = (Array.isArray(b?.zaehne) ? b.zaehne : [b?.zaehne])
      .map((z) => Number(z)).filter((z) => FDI_OK.has(z));
    // Ohne Zahn (Michael 11.12.: Gingivitis/Blutung/Kiefergelenk duerfen nicht
    // verloren gehen) -> Befund im Reiter ohne Zahn, mit gesagtem Ort.
    const region = String(b?.region || "").trim().slice(0, 60);
    const flaechen = [...new Set((Array.isArray(b?.flaechen) ? b.flaechen : [])
      .map((f) => String(f || "").trim().toLowerCase()).filter((f) => FLAECHEN_SET.has(f)))];
    befunde.push({ zaehne: meta.arch ? [] : [...new Set(zaehne)], befund: id, reiter: meta.tab, flaechen, ...(region && !zaehne.length ? { region } : {}) });
  }
  const unklar = (Array.isArray(raw?.unklar) ? raw.unklar : [])
    .map((u) => String(u || "").trim()).filter(Boolean).slice(0, 3);
  const steuer = String(raw?.steuer || "").trim().toLowerCase() === "weiter" ? "weiter" : "";
  return { befunde, unklar, steuer, verworfen };
}

/**
 * Einen diktierten Satz in 01-Befunde zerlegen.
 * @returns {Promise<{ok:boolean, befunde:Array, unklar:string[], verworfen?:Array, reason?:string, model?:string}>}
 */
export async function parseBefund01Diktat(text, contextLines = [], { timeoutMs = 20000 } = {}) {
  const raw = String(text || "").trim();
  if (!raw) return { ok: false, befunde: [], unklar: [], reason: "leer" };
  const legend = loadLegend();
  const ctx = (contextLines || []).map((x) => String(x || "").trim()).filter(Boolean).slice(-4).join("\n");
  const s = strongLlm();
  let res;
  try {
    res = await chat([
      { role: "system", content: buildSystemPrompt(legend) },
      { role: "user", content: (ctx ? `Bisheriger Kontext:\n${ctx}\n\n` : "") + `Diktierter Satz:\n${raw}` },
    ], { temperature: 0, maxTokens: 600, timeoutMs, baseUrl: s.base, model: s.model });
  } catch {
    return { ok: false, befunde: [], unklar: [], reason: "llm_throw" };
  }
  if (!res || !res.ok) return { ok: false, befunde: [], unklar: [], reason: res?.reason || "llm" };
  const json = extractJson(res.text);
  if (!json) return { ok: false, befunde: [], unklar: [], reason: "kein_json" };
  return { ok: true, ...sanitize(json, legend), model: res.model };
}

/**
 * Welche Reiter sind noch leer? Grundlage für Lenas Rückfragen
 * („Kons noch offen: gibt es Füllungen oder Karies?“). Rein über den Zustand,
 * kein Sprachverständnis nötig.
 * @param {Record<string, string[]>} befundeJeId  befundId -> Zähne (Lena01.findingsById)
 */
export function offeneReiter(befundeJeId = {}, legend = loadLegend()) {
  const belegt = new Set();
  for (const [id, list] of Object.entries(befundeJeId || {})) {
    if (Array.isArray(list) && list.length && legend.befunde[id]) belegt.add(legend.befunde[id].tab);
  }
  return legend.tabs.filter((t) => !belegt.has(t.id)).map((t) => ({ id: t.id, label: t.label, title: t.title }));
}
