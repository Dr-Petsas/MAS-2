// Clara kontert Kuerzungen von PKV, Beihilfe und Zahnzusatz aus dem ReplyR-Wissen (Michael 04.12.2026: "Mein Patient
// hat ein Schreiben vorgelegt, wo Position xy gekuerzt wurde. Clara muss das aus der ReplyR-Engine beantworten,
// fragen ob PKV, Beihilfe oder Zusatzversicherung, und anhand bekannter Gesetze und Urteile sagen, was zu antworten waere.")
//
// Kein Sprachmodell hier. Das Modell in Clara ordnet nur ein (Feld einwand = id aus der Liste, kostentraeger, land,
// gebuehr); der Code setzt Gegenargumente und Fundstellen ausschliesslich aus den Datenbankfeldern zusammen.
// Regeln wie ReplyR (checkr/app/src/wissen/laden.ts, zitat.ts): nur zitierbare Belege, passend zu Kostentraeger und Land.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ORDNER = join(dirname(fileURLToPath(import.meta.url)), "wissen");
const DATEIEN = ["einwaende", "recht", "urteile", "beschluesse", "kommentare", "positionen", "beihilfe", "fristen_verfahren", "textbausteine", "gebuehren"];
export const KOSTENTRAEGER = ["PKV", "Beihilfe", "Zusatz"];
export const LAENDER = ["Bund", "Baden-Württemberg", "Bayern", "Berlin", "Brandenburg", "Bremen", "Hamburg", "Hessen", "Mecklenburg-Vorpommern", "Niedersachsen", "NRW", "Rheinland-Pfalz", "Saarland", "Sachsen", "Sachsen-Anhalt", "Schleswig-Holstein", "Thüringen"];
const KT_WORT = { PKV: "Private Krankenversicherung", Beihilfe: "Beihilfe", Zusatz: "Zahnzusatzversicherung" };
const REPLYR_APP = "https://replyr.pickadoc.de/app/";

// Wie ReplyR rendern.ts EMPFEHLUNG_TEXT, als Satz fuer Clara.
const EMPFEHLUNG = {
  widersprechen: "Die Kürzung ist fachlich meist nicht berechtigt, eine Stellungnahme lohnt sich.",
  pruefen: "Erst die Unterlagen prüfen, dann entscheiden.",
  korrigieren: "Hier hat der Kostenträger oft recht, dann besser die Rechnung korrigieren.",
  patient_informieren: "Das betrifft den Tarif oder die Beihilferegel, da hilft vor allem, den Patienten zu informieren.",
};
// Wie ReplyR rendern.ts RDG_HINWEIS, kurz.
export const RDG_KURZ = "Die Praxis erläutert fachlich ihre Rechnung. Widerspruch, Ombudsmann und Klage sind Sache des Patienten. Alles ist ein Entwurf, vom Zahnarzt zu prüfen.";

// ReplyR laden.ts NORM_GELTUNG (nur die Zeilen fuer PKV, Beihilfe, Zusatz).
const NORM_GELTUNG = [
  { anfang: "VVG", kt: ["PKV", "Zusatz"] }, { anfang: "MB/KK", kt: ["PKV", "Zusatz"] },
  { anfang: "BBhV", kt: ["Beihilfe"], land: "Bund" }, { anfang: "BBG", kt: ["Beihilfe"], land: "Bund" },
  { anfang: "BayBhV", kt: ["Beihilfe"], land: "Bayern" }, { anfang: "BayBG", kt: ["Beihilfe"], land: "Bayern" },
  { anfang: "AGVwGO Bayern", kt: ["Beihilfe"], land: "Bayern" },
  { anfang: "BVO NRW", kt: ["Beihilfe"], land: "NRW" }, { anfang: "LBG NRW", kt: ["Beihilfe"], land: "NRW" },
  { anfang: "JustG NRW", kt: ["Beihilfe"], land: "NRW" },
  { anfang: "BVO BW", kt: ["Beihilfe"], land: "Baden-Württemberg" }, { anfang: "AGVwGO BW", kt: ["Beihilfe"], land: "Baden-Württemberg" },
  { anfang: "VwGO", kt: ["Beihilfe"] }, { anfang: "BeamtStG", kt: ["Beihilfe"] },
  { anfang: "SGB V", kt: ["GKV"] }, { anfang: "SGG", kt: ["GKV"] }, { anfang: "BMV-Z", kt: ["GKV"] },
];
const BEIHILFE_ALLE_LAENDER = new Set(["BH-BUND-INNENVERHAELTNIS"]);

const s = (x) => (x == null ? "" : String(x).trim());

let CACHE = null;
/** Wissen laden (einmal). Unlesbare Zeilen werden uebersprungen. */
export function wissenLaden(ordner = ORDNER) {
  if (CACHE && ordner === ORDNER) return CACHE;
  const nachId = new Map();
  const einwaende = [];
  const positionen = [];
  for (const d of DATEIEN) {
    const f = join(ordner, `${d}.jsonl`);
    if (!existsSync(f)) continue;
    for (const z of readFileSync(f, "utf8").split("\n")) {
      if (!z.trim()) continue;
      let e;
      try { e = JSON.parse(z); } catch { continue; }
      if (!e?.id) continue;
      nachId.set(e.id, e);
      if (e.art === "einwand") einwaende.push(e);
      if (e.art === "position") positionen.push(e);
    }
  }
  const w = { nachId, einwaende, positionen };
  if (ordner === ORDNER) CACHE = w;
  return w;
}

export function zitierbar(e) {
  if (!e) return false;
  if (e.sicherheit !== "belegt" && e.sicherheit !== "nur_sekundaerquelle") return false;
  if (e.art === "urteil" && (e.veraltet === true || e.ergebnis === "offen")) return false;
  if (e.art === "beschluss_beratungsforum" && e.aufgehoben === true) return false;
  return true;
}

export function passt(e, kt, land) {
  if (!kt) return true;
  if (Array.isArray(e.kostentraeger) && e.kostentraeger.length && !e.kostentraeger.includes(kt)) return false;
  if (e.art === "beihilfe_regel") {
    if (kt !== "Beihilfe") return false;
    if (land && e.land !== land && e.land !== "Bund und alle Länder" && !BEIHILFE_ALLE_LAENDER.has(e.id)) return false;
  }
  if (typeof e.norm === "string") {
    const g = NORM_GELTUNG.find((n) => e.norm.startsWith(n.anfang));
    if (g && !g.kt.includes(kt)) return false;
    if (g?.land && land && g.land !== land) return false;
  }
  return true;
}

const datumDe = (d) => { const [j, m, t] = s(d).split("-"); return j && m && t && j.length === 4 ? `${t}.${m}.${j}` : ""; };
const titelKopf = (e) => s(e.titel).split(" – ")[0].trim();
const AUSSEN = new Set(["gesetz_wortlaut", "zusammenfassung", "urteil", "beschluss_beratungsforum", "kommentar", "position", "beihilfe_regel", "frist_verfahren"]);

/** Fundstelle nur aus Datenbankfeldern (wie ReplyR zitat.ts). */
export function zitat(e) {
  switch (e.art) {
    case "urteil": { const d = datumDe(e.datum); return `${e.gericht}, ${e.entscheidungsart || "Entscheidung"}${d ? ` vom ${d}` : ""}, Az. ${e.aktenzeichen}`; }
    case "beschluss_beratungsforum": return `Beratungsforum, Beschluss Nr. ${e.nummer}`;
    // Der Titel nennt die Quelle schon (z. B. "BZÄK: Anforderungen ..."); Urheber nicht doppelt.
    case "kommentar": return titelKopf(e);
    default: return titelKopf(e);
  }
}
const zitatHinweis = (e) => (e.sicherheit === "nur_sekundaerquelle" ? `${zitat(e)} (Sekundärquelle, vorsichtig)` : zitat(e));

/** "2100", "goz 2100", "GOZ2100" -> "GOZ 2100"; "Ä5000"/"GOÄ 5000" -> "GOÄ 5000" (Feldnormalisierung, kein Textverstehen). */
export function gebuehrNorm(x) {
  const t = s(x).toUpperCase().replace(/\s+/g, "");
  if (!t) return "";
  const goae = t.startsWith("GOÄ") || t.startsWith("Ä");
  const nr = t.replace(/^(GOZ|GOÄ|Ä)/, "");
  return nr ? `${goae ? "GOÄ" : "GOZ"} ${nr.toLowerCase()}` : "";
}

/** Liste fuer das Werkzeug in Clara: id und Titel je Einwand mit den Kostentraegern. */
export function einwandListe(w = wissenLaden()) {
  return w.einwaende.map((e) => ({ id: e.id, titel: e.titel, kostentraeger: e.kostentraeger || [] }));
}

function landNorm(x) {
  const t = s(x);
  if (!t) return "";
  const k = t.toLowerCase();
  if (["nrw", "nordrhein-westfalen", "nordrhein westfalen"].includes(k)) return "NRW";
  if (["bw", "baden-wuerttemberg", "baden wuerttemberg", "baden-württemberg"].includes(k)) return "Baden-Württemberg";
  return LAENDER.find((l) => l.toLowerCase() === k) || t;
}

/**
 * Auskunft zu einer Kuerzung (rein, testbar).
 * eingabe: { kostentraeger, land, einwand, gebuehr }
 * Rueckgabe: { ok, status: "ok"|"rueckfrage", grund?, sagen, context?, card? }
 */
export function konter(eingabe = {}, w = wissenLaden()) {
  const kt = KOSTENTRAEGER.find((k) => k.toLowerCase() === s(eingabe.kostentraeger).toLowerCase()) || "";
  const land = kt === "Beihilfe" ? landNorm(eingabe.land) : "";
  const nr = gebuehrNorm(eingabe.gebuehr);
  const pos = nr ? w.positionen.find((p) => s(p.nummer).toUpperCase() === nr.toUpperCase()) : null;

  if (!kt) {
    return { ok: false, status: "rueckfrage", grund: "kostentraeger", sagen: "War das eine private Krankenversicherung, die Beihilfe oder eine Zahnzusatzversicherung?" };
  }
  if (kt === "Beihilfe" && !land) {
    return { ok: false, status: "rueckfrage", grund: "land", sagen: "Ist das die Beihilfe vom Bund oder von einem Land? Wenn Land, welches?" };
  }
  const e = w.nachId.get(s(eingabe.einwand));
  if (!e || e.art !== "einwand") {
    const posSatz = pos && Array.isArray(pos.typische_einwaende) && pos.typische_einwaende.length
      ? ` Bei ${nr} wird typischerweise das beanstandet: ${pos.typische_einwaende.slice(0, 2).join(" ")}`
      : "";
    return {
      ok: false, status: "rueckfrage", grund: "einwand",
      sagen: `Was schreibt die Versicherung als Grund für die Kürzung${nr ? ` bei ${nr}` : ""}?${posSatz}`,
      ...(pos ? { context: positionKontext(pos) } : {}),
    };
  }

  const passtNicht = Array.isArray(e.kostentraeger) && e.kostentraeger.length && !e.kostentraeger.includes(kt);
  // Gegenargumente: nur Belege, die zitierbar sind und zu Kostentraeger und Land passen; ohne gueltigen Beleg faellt das Argument weg.
  const argumente = [];
  for (const g of Array.isArray(e.gegenargumente) ? e.gegenargumente : []) {
    const belege = (g.belege || []).map((id) => w.nachId.get(id)).filter((b) => zitierbar(b) && passt(b, kt, land) && AUSSEN.has(b.art));
    if (belege.length) argumente.push({ text: s(g.argument), belege });
  }
  // Beschluesse des Beratungsforums zur genannten Nummer, die gegen die Praxis sprechen: ehrlich mit nennen.
  const gegen = nr ? (e.beschluss_ids || []).map((id) => w.nachId.get(id))
    .filter((b) => zitierbar(b) && b.wirkung === "contra_praxis" && (b.gebuehren_nr || []).some((g) => s(g).toUpperCase() === nr.toUpperCase())) : [];
  const fristen = Object.values(Object.fromEntries([...w.nachId.values()]
    .filter((f) => f.art === "frist_verfahren" && zitierbar(f) && passt(f, kt, land) && ["F-BH-WIDERSPRUCH", "F-PKV-202", "F-PKV-OMBUDSMANN"].includes(f.id))
    .map((f) => [f.id, f])));
  const istFaktor = (e.tags || []).includes("faktor") || (e.tags || []).includes("schwellenwert");
  const faktorGruende = istFaktor && pos && Array.isArray(pos.anerkannte_faktor_gruende) ? pos.anerkannte_faktor_gruende.slice(0, 3) : [];

  const kurzArg = (a) => `${a.text} Beleg: ${a.belege.slice(0, 2).map(zitatHinweis).join("; ")}.`;
  // Wann die Kuerzung berechtigt ist: kurz gesprochen, lang nur auf der Karte (Ehrlichkeit vor Laenge).
  const wann = s(e.wann_berechtigt);
  const teile = [
    `${KT_WORT[kt]}${land ? ` ${land}` : ""}${nr ? `, ${nr}` : ""}: Das ist der Einwand „${e.titel}“.`,
    passtNicht ? `Der kommt eigentlich bei ${e.kostentraeger.join(" und ")} vor, nicht bei ${KT_WORT[kt]}.` : "",
    EMPFEHLUNG[e.empfehlung] || "",
    argumente.length ? `Kontern kannst du so: ${argumente.slice(0, 2).map((a, i) => `${i ? "Zweitens" : "Erstens"}: ${kurzArg(a)}`).join(" ")}` : "Belegte Gegenargumente habe ich dazu keine.",
    faktorGruende.length ? `Anerkannte Faktorgründe bei ${nr} sind zum Beispiel: ${faktorGruende.join(", ")}.` : "",
    gegen.length ? `Achtung, dagegen spricht: ${gegen.map((b) => `${zitat(b)}: ${s(b.kurz)}`).join(" ")}` : "",
    wann && wann.length <= 260 ? `Berechtigt ist die Kürzung, ${wann.charAt(0).toLowerCase()}${wann.slice(1)}` : "",
    wann && wann.length > 260 ? "Wann die Kürzung doch berechtigt ist, steht auf der Karte." : "",
    Array.isArray(e.benoetigte_unterlagen) && e.benoetigte_unterlagen.length ? `Leg dafür bereit: ${e.benoetigte_unterlagen.join(", ")}.` : "",
    "Alle Belege stehen auf der Karte.",
  ].filter(Boolean);

  const context = [
    `ReplyR-Einwand ${e.id}: ${e.titel}. ${s(e.kurz)}`,
    e.typische_formulierung_versicherer ? `Typische Formulierung: ${e.typische_formulierung_versicherer}` : "",
    `Wann berechtigt: ${s(e.wann_berechtigt)}`,
    "Alle Gegenargumente mit Belegen (nur diese Fundstellen nennen, keine anderen):",
    ...argumente.map((a, i) => `${i + 1}. ${a.text} Belege: ${a.belege.map(zitatHinweis).join("; ")}`),
    ...gegen.map((b) => `Gegen die Praxis: ${zitat(b)}: ${s(b.kurz)}`),
    ...fristen.map((f) => `Frist/Verfahren: ${f.titel}: ${s(f.frist || f.kurz)}`),
    pos ? positionKontext(pos) : "",
    `Rolle: ${RDG_KURZ}`,
    `Fertigen Brief mit Stellungnahme erstellt ReplyR aus dem Schreiben: ${REPLYR_APP}`,
  ].filter(Boolean).join("\n");

  const items = [];
  for (const a of argumente) {
    items.push({ text: a.text, level: "ok" });
    for (const b of a.belege.slice(0, 5)) items.push({ text: zitatHinweis(b), level: "info", ...(b.quelle_url ? { href: b.quelle_url } : {}) });
    if (a.belege.length > 5) items.push({ text: `und ${a.belege.length - 5} weitere Belege (in ReplyR)`, level: "info" });
  }
  if (wann) items.push({ text: `Berechtigt, ${wann.charAt(0).toLowerCase()}${wann.slice(1)}`, level: "warn" });
  for (const b of gegen) items.push({ text: `Gegen die Praxis: ${zitat(b)}`, level: "warn", ...(b.quelle_url ? { href: b.quelle_url } : {}) });
  for (const f of fristen) items.push({ text: `${f.titel}: ${s(f.frist || f.kurz)}`, level: "info" });
  items.push({ text: "Brief mit ReplyR erstellen", level: "info", href: REPLYR_APP });

  return {
    ok: true, status: "ok", einwand: e.id,
    sagen: teile.join(" "),
    context,
    card: {
      kind: "replyr", tag: "ReplyR · Kürzung kontern", title: e.titel,
      subtitle: [KT_WORT[kt], land, nr].filter(Boolean).join(" · "),
      heading: "Gegenargumente mit Belegen", items,
      footer: RDG_KURZ,
    },
  };
}

function positionKontext(p) {
  const t = [`Position ${p.nummer}: ${s(p.leistung_kurz || p.titel)}.`];
  if (Array.isArray(p.typische_einwaende) && p.typische_einwaende.length) t.push(`Typische Einwände: ${p.typische_einwaende.join(" ")}`);
  if (Array.isArray(p.anerkannte_faktor_gruende) && p.anerkannte_faktor_gruende.length) t.push(`Anerkannte Faktorgründe: ${p.anerkannte_faktor_gruende.join(", ")}.`);
  return t.join(" ");
}

/** Amtlicher Text einer Gebuehr aus dem ReplyR-Wissen (gesetze-im-internet.de), z. B. "GOZ 9140". */
export function gebuehrAmtlich(nr, w = wissenLaden()) {
  const n = gebuehrNorm(nr);
  for (const e of w.nachId.values()) {
    if (e.art !== "gebuehr" || !zitierbar(e) || !(e.gebuehren_nr || []).includes(n)) continue;
    const text = s(e.text);
    const i = text.indexOf("Abrechnungsbestimmungen:");
    return {
      nr: n, titel: s(e.titel).split(" – ").slice(1).join(" – ") || s(e.titel),
      leistung: (i >= 0 ? text.slice(0, i) : text).split("\n")[0].trim(),
      bestimmungen: i >= 0 ? text.slice(i + "Abrechnungsbestimmungen:".length).trim() : "",
      quelle: e.quelle_url || "",
    };
  }
  return null;
}
