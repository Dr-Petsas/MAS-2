// Lenas Worksheet (Michael 12.12.2026): welcher Besuchsgrund und welche
// SignR-Vorlage DIESER Praxis gehoert zu einer Behandlung? Die Namen legt jede
// Praxis selbst fest, deshalb ordnet Qwen zu, nie eine Wortliste.
//   clients/{clientId}/lenaZuordnungen/{locationId}
// Jede Art Behandlung wird einmal gefragt und dann gemerkt. Waehlt die Praxis
// selbst etwas anderes, gilt das ab dann (von: "praxis"). Aendert sie ihre
// Liste, wird Lenas Zuordnung neu gefragt.
import { createHash } from "node:crypto";
import { chat, strongLlm } from "../mail/llm.js";

const SCHLUESSEL = /^[A-Za-z0-9_-]{1,80}$/;
const ARTEN = {
  besuchsgrund: { sammlung: "visitMotives", was: "Besuchsgrund im Terminkalender" },
  vorlage: { sammlung: "pdocuments", was: "Dokumentvorlage zum Unterschreiben" },
};
const text = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

const standort = (db, k) => db.collection("clients").doc(k.clientId).collection("locations").doc(k.locationId);
const merkblatt = (db, k) => db.collection("clients").doc(k.clientId).collection("lenaZuordnungen").doc(k.locationId);

/** Auswahl der Praxis, feste Reihenfolge: [{id, name, dokumente}] */
async function auswahl(db, k, art) {
  const snap = await standort(db, k).collection(ARTEN[art].sammlung).get();
  const out = [];
  snap.forEach((d) => {
    const v = d.data() || {};
    const name = text(v.name, 120);
    if (!name || v.isDeleted === true) return;
    out.push({ id: d.id, name, dokumente: Array.isArray(v.documentIds) ? v.documentIds.filter(Boolean).map(String) : [] });
  });
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

// Ein falsches Dokument zur Unterschrift ist schlimmer als keines, deshalb ist
// die Regel fuer Vorlagen strenger als die fuer Besuchsgruende.
const REGELN = {
  besuchsgrund: `- Uebliche Kuerzel: 01 = eingehende Untersuchung, keine Behandlung. Kons = konservierende Behandlung, also Fuellungen. Endo, WKB = Wurzelbehandlung. Ex = Extraktion. Ost = Osteotomie, die operative Entfernung eines Zahns, meist eines Weisheitszahns. ZE = Zahnersatz, auch Teilprothesen. PZR = Zahnreinigung.
- Gesucht ist der erste Termin der Behandlung: bei Zahnersatz Praeparation oder Abformung, nie das Einsetzen.
- Nur abklaeren oder ansehen ist eine Untersuchung oder Besprechung, keine Fuellung.`,
  vorlage: `- Uebliche Kuerzel: PZR = Zahnreinigung. MKV = Mehrkostenvereinbarung, § 28 SGB V regelt sie fuer Fuellungen. Osteotomie = operative Entfernung eines Zahns. WSR = Wurzelspitzenresektion, ein chirurgischer Eingriff und keine Wurzelbehandlung. DSGVO = Datenschutz.
- Die Vorlage muss genau diesen Eingriff oder diese Vereinbarung betreffen oder allgemein fuer Operationen gelten, wenn es um einen chirurgischen Eingriff geht (auch das Entfernen eines Zahns). Eine Vorlage fuer eine andere Behandlung, Anamnese oder Datenschutz passt nie: dann passt "nein".`,
};

export function zuordnungPrompt(art, liste, wuensche) {
  return [
    { role: "system", content: `Du ordnest in einer Zahnarztpraxis jeder Zeile genau einen Eintrag der Praxisliste zu: den passenden ${ARTEN[art].was}.
Regeln:
- Entscheide nach der fachlichen Bedeutung, nicht nach gleichen Woertern. Abkuerzungen der Praxis sind ueblich.
${REGELN[art]}
- Stehen mehrere Behandlungen in einer Zeile, zaehlt die aufwendigste.
- Gibt es einen speziellen und einen allgemeinen Eintrag, nimm den speziellen. Ein allgemeiner Eintrag ist erlaubt, wenn er die Behandlung einschliesst.
Gehe je Zeile so vor: Nimm den Eintrag der Praxisliste, der am naechsten liegt ("naechster_eintrag", woertlich abgeschrieben). Pruefe ihn dann streng: "passt" ist nur "ja", wenn er nach den Regeln wirklich fuer diese Zeile gilt, sonst "nein". In vielen Praxen fehlt ein passender Eintrag, "nein" ist dann richtig.
Antworte nur mit JSON, eine Angabe fuer jede Zeile:
{"zeilen":[{"zeile":1,"naechster_eintrag":"...","passt":"ja"}]}` },
    { role: "user", content: `Praxisliste:\n${liste.map((o) => `- ${o.name}`).join("\n")}\n\nZeilen:\n${wuensche.map((w, i) => `${i + 1}. ${w.text}`).join("\n")}` },
  ];
}

function lesen(antwort, liste, wuensche) {
  const t = String(antwort || "");
  let j;
  try { j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch { return null; }
  if (!Array.isArray(j?.zeilen)) return null;
  const out = {};
  for (const z of j.zeilen) {
    const w = wuensche[Number(z?.zeile) - 1];
    if (!w) continue;
    const o = liste.find((x) => x.name === text(z.naechster_eintrag, 120));
    // "nein" = ausdruecklich nichts Passendes. Was nicht in der Liste steht, gilt nicht.
    if (z.passt === "nein") out[w.key] = "";
    else if (z.passt === "ja" && o) out[w.key] = o.id;
  }
  return out;
}

export async function worksheetZuordnung(db, k, { art, wuensche }, { frage = chat } = {}) {
  if (!Object.hasOwn(ARTEN, art)) return { ok: false, error: "bad_art" };
  const will = (Array.isArray(wuensche) ? wuensche : []).slice(0, 20)
    .map((w) => ({ key: String(w?.key || ""), text: text(w?.text, 240) }))
    .filter((w) => SCHLUESSEL.test(w.key) && w.text);
  const [liste, snap] = await Promise.all([auswahl(db, k, art), merkblatt(db, k).get()]);
  const stand = createHash("sha1").update(liste.map((o) => `${o.id}:${o.name}`).join("\n")).digest("hex").slice(0, 12);
  const gemerkt = (snap.exists && snap.data()?.[art]) || {};
  const zuordnung = {};
  const offen = [];
  for (const w of will) {
    const g = gemerkt[w.key];
    const o = g && liste.find((x) => x.id === g.id);
    if (g?.von === "praxis" && o) zuordnung[w.key] = { id: o.id, von: "praxis" };
    else if (g?.von === "lena" && g.liste === stand && (o || !g.id)) zuordnung[w.key] = { id: g.id, von: "lena" };
    else offen.push(w);
  }
  if (offen.length && liste.length && String(process.env.LENA_01_LLM || "1") !== "0") {
    const s = strongLlm();
    const r = await Promise.resolve(frage(zuordnungPrompt(art, liste, offen),
      { temperature: 0, maxTokens: 1200, timeoutMs: 20000, baseUrl: s.base, model: s.model })).catch(() => null);
    const neu = r?.ok ? lesen(r.text, liste, offen) : null;
    if (neu && Object.keys(neu).length) {
      const merken = {};
      for (const [key, id] of Object.entries(neu)) {
        zuordnung[key] = { id, von: "lena" };
        merken[key] = { id, von: "lena", liste: stand };
      }
      await merkblatt(db, k).set({ [art]: merken }, { merge: true });
    }
  }
  // Pflichtdokumente hat die Praxis am Besuchsgrund hinterlegt.
  for (const z of Object.values(zuordnung)) {
    const o = liste.find((x) => x.id === z.id);
    if (o) { z.name = o.name; if (art === "besuchsgrund") z.dokumente = o.dokumente; }
  }
  return { ok: true, zuordnung };
}

/** Die Praxis hat selbst gewaehlt: gilt ab jetzt fuer diese Art Behandlung. */
export async function worksheetZuordnungMerken(db, k, { art, key, id }) {
  if (!Object.hasOwn(ARTEN, art) || !SCHLUESSEL.test(String(key || ""))) return { ok: false, error: "bad_art" };
  const o = (await auswahl(db, k, art)).find((x) => x.id === id);
  if (!o) return { ok: false, error: "unbekannter_eintrag" };
  await merkblatt(db, k).set({ [art]: { [key]: { id: o.id, von: "praxis" } } }, { merge: true });
  return { ok: true, zuordnung: { [key]: { id: o.id, von: "praxis", name: o.name, ...(art === "besuchsgrund" ? { dokumente: o.dokumente } : {}) } } };
}
