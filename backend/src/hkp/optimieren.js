// Optimierungsberatung fuer Clara (Michael 04.12.2026: "Optimierungsberatung ist der Knaller", "auch Exoten nennen,
// um Umsaetze nach oben zu schrauben; sie muss diese Exoten sicher handeln und begruenden koennen, besonders
// Analogpositionen"). Konzept: https://claude.ai/artifact/RwpJYzvHCWCPZiFLBLf9Nw
//
// Rechnet mit der Kons-Engine von PlanR (vendor/kons-engine.mjs, konsVariante/konsZusaetze) dieselbe Leistung in
// Varianten: Faktor 2,3 und 3,5, Stufen 1 bis 3, einzelne Zusatzleistungen aus dem Katalog; dazu fuer Kassenpatienten
// die Mehrkostenvereinbarung (vendor/mkv-engine.mjs). Nichts wird angelegt. Jede Zusatzleistung traegt die Quelle aus
// dem PlanR-Katalog; die Regeln zu Faktor, Vereinbarung und Mehrkosten stehen unten mit Quellen (recherchiert 04.12.).
// Eigener Bau der aktuellen PlanR-Kons-Engine nur fuer die Beratung (konsZusaetze/konsVariante); die Planung in MAS
// rechnet weiter mit vendor/kons-engine.mjs, bis deren Begleitleistungs-Steuerung an den neuen Stand angepasst ist.
import * as K from "../vendor/kons-engine-beratung.mjs";
import * as M from "../vendor/mkv-engine.mjs";
import { optimierenImpl } from "./optimierenImpl.js";
import { tutorSchiene, tutorZe } from "./tutorZe.js";

const euro = (n) => `${Number(n || 0).toFixed(2).replace(".", ",")} €`;
const s = (x) => (x == null ? "" : String(x).trim());

// Regeln mit Quellen (Konzept-Doc, Abschnitt Rechtlicher Rahmen).
export const REGELN = [
  { text: "Bis Faktor 2,3 ist keine Begründung nötig.", quelle: "https://docgaid.de/blog/goz-steigerungsfaktor-begruendung/" },
  { text: "Über 2,3 bis 3,5 braucht jede Position eine individuelle Begründung (Schwierigkeit, Zeitaufwand, Umstände), § 5 Abs. 2 und § 10 Abs. 3 GOZ.", quelle: "https://praxisplan-mh.de/abrechnungstipps/detail/begruendungspflicht-bei-einem-steigerungsfaktor-ueber-35fach.html" },
  { text: "Über 3,5 nur mit schriftlicher Vereinbarung nach § 2 GOZ vor der Behandlung, für konkret benannte Leistungen.", quelle: "https://www.pvs-reiss.de/magazin/goz-honorar-ueber-dem-35-fachen-satz-wann-ist-das-erlaubt/" },
  { text: "Mehrkosten bei Füllungen (Kasse) nach § 28 Abs. 2 SGB V: schriftlich vor der Behandlung; die vergleichbare Kassenfüllung wird abgezogen.", quelle: "https://www.kzvb.de/fileadmin/user_upload/Abrechnung/Formulare/GOZ/Mehrkostenvereinbarung_Fuellungstherapien_Muster.pdf" },
  { text: "Analog nach § 6 Abs. 1 GOZ nur für selbstständige Leistungen, die nicht in der GOZ stehen; Material ist nach § 4 Abs. 3 enthalten.", quelle: "https://www.bzaek.de/goz/urteiledatenbank-goz/urteil/analoge-berechnung-nach-6-abs-1-goz.html" },
  { text: "Berechnet wird nur, was erbracht und dokumentiert ist.", quelle: "" },
];

function nrText(z) {
  switch (z.ebene) {
    case "ANALOG": return `analog nach GOZ ${z.nr}`;
    case "GOAE": return `GOÄ ${z.nr}`;
    case "ZUSCHLAG": return `Zuschlag GOZ ${z.nr}`;
    case "MAT": return "Material";
    default: return `GOZ ${z.nr}`;
  }
}

const zusatzIds = (r) => new Set([...r.zaehne.flatMap((z) => z.zeilen), ...r.begleit].map((l) => l.zusatz).filter(Boolean));

/**
 * versorgung: gesprochener Auftrag ("Kompositfüllung 36 mod"); art: privat | kasse | beide.
 * Rueckgabe: { ok, status, sagen, context, card, merken } oder eine Rueckfrage der Engine.
 */
export function optimieren({ versorgung, art = "beide", bereich = "zahnerhaltung", schienen = "" } = {}) {
  // Zahnersatz und Schienen (Michael 05.12.2026: "der muss alle Fragen beantworten und analysieren koennen"): tutorZe.js.
  if (bereich === "schiene") return tutorSchiene({ schienen: schienen || versorgung });
  if (bereich === "zahnersatz") return tutorZe({ versorgung, art: art === "kasse" || art === "privat" ? art : "beide" });
  const text = s(versorgung);
  if (!text) return { ok: false, status: "rueckfrage", sagen: "Um welche Behandlung geht es, an welchem Zahn?" };
  // Implantologie (Implantat, Sinuslift, Knochenaufbau): eigene Engine mit Regelwerk und Nebenleistungs-Tipps.
  if (bereich === "implantat") return optimierenImpl({ versorgung: text });
  const basis = K.konsEntwurf(text, {}, { einstellungen: { faktor: 2.3, stufe: 1 } });
  if (basis.status !== "ok") return { ok: false, status: "rueckfrage", sagen: basis.frage || "Das konnte ich nicht rechnen. Sag es bitte noch einmal mit Zahn und Behandlung." };
  const plan = basis.plan;
  const titel = basis.zusammenfassung.zaehne.map((z) => `${z.titel}, an ${z.zahn}`).join(", ");
  const v = (faktor, stufe, zusatz = []) => K.konsVariante(plan, { faktor, stufe, zusatz });
  const st1 = v(2.3, 1), st2 = v(2.3, 2), st3 = v(2.3, 3), hoch = v(3.5, 3);

  // Begleitleistungen, die die hoeheren Stufen dazunehmen (mit Quelle aus dem Katalog).
  const therapien = [...new Set(Object.values(plan.zaehne).map((z) => z.therapie))];
  const katalog = new Map(therapien.flatMap((t) => K.konsZusaetze(t)).map((z) => [z.id, z]));
  const ab1 = zusatzIds(st1);
  const dazu = [...zusatzIds(st3)].filter((id) => !ab1.has(id)).map((id) => katalog.get(id)).filter(Boolean);

  // Exoten: Zusatzleistungen, die der Planer nie von selbst nimmt; nur wenn sie zur Leistung passen (Betrag steigt).
  const exoten = [...katalog.values()].filter((z) => !z.auto).map((z) => ({ z, mehr: Math.round((v(2.3, 2, [z.id]).summe - st2.summe) * 100) / 100 }))
    .filter((x) => x.mehr > 0); // Katalogreihenfolge, nicht nach Betrag: jeder Exot gilt nur bei seiner Indikation

  let kasse = null;
  if (art !== "privat") {
    const m = M.mkvEntwurf(text, {}, {});
    if (m.status === "ok") kasse = m.zusammenfassung;
  }

  const teile = [];
  if (art !== "kasse") {
    teile.push(`${titel}, privat: bei Faktor 2,3 ${euro(st1.summe)} mit den Grundleistungen, ${euro(st2.summe)} mit den üblichen Begleitleistungen, ${euro(st3.summe)} mit allen Begleitleistungen, die dazu passen können. Bei 3,5 sind es ${euro(hoch.summe)}.`);
    teile.push("Über 2,3 brauchst du je Position eine Begründung, über 3,5 eine schriftliche Vereinbarung vor Beginn.");
  }
  if (kasse) teile.push(`Kassenpatient mit Mehrkostenvereinbarung: ${euro(kasse.mehrkosten)} Mehrkosten für den Patienten, schriftlich vor der Behandlung.`);
  if (exoten.length) {
    teile.push(`Je nach Befund geht noch, nur wenn du es wirklich machst: ${exoten.slice(0, 4).map((x) => `${x.z.titel}, ${nrText(x.z)}, plus ${euro(x.mehr)}`).join("; ")}${exoten.length > 4 ? ` und ${exoten.length - 4} weitere` : ""}. Jede davon nur bei ihrer Indikation.`);
  }
  teile.push("Die Begründungen und Quellen stehen auf der Karte. Soll ich daraus einen Plan für einen Patienten machen?");

  const context = [
    `Abrechnungs-Tutor für: ${text} (${titel}). Nichts gespeichert.`,
    `Privat: Stufe 1 ${euro(st1.summe)}, Stufe 2 ${euro(st2.summe)}, Stufe 3 ${euro(st3.summe)} (je Faktor 2,3), Faktor 3,5 Stufe 3 ${euro(hoch.summe)}.`,
    kasse ? `Kasse mit Mehrkosten: Mehrkosten ${euro(kasse.mehrkosten)}, Kassenanteil ${euro(kasse.kassenanteil)}, privat gesamt ${euro(kasse.privat)}.` : "",
    dazu.length ? `Ab Stufe 2/3 kommen dazu: ${dazu.map((z) => `${z.titel} (${nrText(z)}): ${z.quelle}`).join(" | ")}` : "",
    exoten.length ? `Exoten (nur von Hand, nur wenn erbracht): ${exoten.map((x) => `${x.z.titel} (${nrText(x.z)}, plus ${euro(x.mehr)}): ${x.z.quelle}`).join(" | ")}` : "",
    `Regeln: ${REGELN.map((r) => r.text).join(" ")}`,
    "Begründungen nur aus diesen Quellen nennen; nichts dazuerfinden.",
  ].filter(Boolean).join("\n");

  const items = [];
  if (art !== "kasse") {
    items.push({ text: `Faktor 2,3, Grundleistungen: ${euro(st1.summe)}`, level: "info" });
    items.push({ text: `Faktor 2,3, übliche Begleitleistungen: ${euro(st2.summe)}`, level: "info" });
    items.push({ text: `Faktor 2,3, alle Begleitleistungen: ${euro(st3.summe)}`, level: "ok" });
    items.push({ text: `Faktor 3,5, alle Begleitleistungen: ${euro(hoch.summe)} (Begründung je Position)`, level: "ok" });
  }
  if (kasse) items.push({ text: `Kasse mit Mehrkosten: ${euro(kasse.mehrkosten)} für den Patienten (Kasse ${euro(kasse.kassenanteil)})`, level: "ok" });
  for (const z of dazu) items.push({ text: `${z.titel}, ${nrText(z)}: ${z.quelle}`, level: "info" });
  for (const x of exoten) items.push({ text: `Exot: ${x.z.titel}, ${nrText(x.z)}, plus ${euro(x.mehr)}. ${x.z.quelle}`, level: "warn" });
  for (const r of REGELN) items.push({ text: r.text, level: "warn", ...(r.quelle ? { href: r.quelle } : {}) });

  return {
    ok: true, status: "ok", sagen: teile.join(" "), context,
    card: { kind: "abrechnung_optimierung", tag: "Abrechnungs-Tutor", title: titel, subtitle: "Musterrechnung, nichts gespeichert", heading: "Varianten, Exoten und Regeln", items, footer: "Nur erbrachte und dokumentierte Leistungen berechnen. Rechenhilfe, keine Rechtsberatung." },
    merken: `Abrechnungs-Tutor gerechnet: ${text}`,
    // Fuer "mach daraus einen Plan fuer Patient X": was gewaehlt werden kann (planWahl.js rechnet damit).
    optionen: {
      planart: art === "kasse" ? "mkv" : "kons",
      varianten: { grund: { faktor: 2.3, stufe: 1 }, ueblich: { faktor: 2.3, stufe: 2 }, alle: { faktor: 2.3, stufe: 3 }, hoch: { faktor: 3.5, stufe: 3 } },
      extras: exoten.map((x) => ({ id: x.z.id, nr: nrText(x.z), titel: x.z.titel, art: "exot" })),
    },
  };
}
