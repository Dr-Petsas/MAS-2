// Kostenvoranschlag als PDF fuer den Patienten (Michael 04.12.2026: Clara nimmt den Auftrag am Telefon an,
// Nadine verschickt die E-Mail mit dem PDF im Anhang). Gebaut auf dem Briefpapier der Praxis (mail/letter.js):
// Positionen und Summen aus der Rechnung der HKP-Engine, so wie der PVS-Export sie rechnet. Ohne Firestore.
import { buildLetterPdf } from "../mail/letter.js";

const datumDe = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" });
};

const euro = (x) => `${(Number(x) || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const zahl = (x) => Number(x) || 0;

/** Dateiname: Kostenvoranschlag-Nachname-JJJJ-MM-TT.pdf, nur sichere Zeichen. */
export function kvaDateiname(h) {
  const name = String(h?.patient?.label || "").trim().split(/\s+/).pop() || "Patient";
  const sicher = name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9-]/g, "") || "Patient";
  const tag = String(h?.erstellt || new Date().toISOString()).slice(0, 10);
  return `Kostenvoranschlag-${sicher}-${tag}.pdf`;
}

/** Titel des Plans fuer Betreff, Ansage und Ueberschrift: "Krone im Oberkiefer" */
export function kvaTitel(h) {
  const text = String(h?.versorgungText || "").trim() || "Zahnersatz";
  return `${text}${h?.kiefer ? ` im ${h.kiefer === "OK" ? "Oberkiefer" : "Unterkiefer"}` : ""}`;
}

/** Tabelle aus der Engine-Rechnung: eine Zeile je Position, darunter die Summen fuer den Patienten. */
export function kvaTabelle(ergebnis) {
  const pos = Array.isArray(ergebnis?.positionen) ? ergebnis.positionen : [];
  const s = ergebnis?.summen || {};
  const zeilen = pos.filter((p) => zahl(p.betrag) !== 0 || zahl(p.anzahl) > 0).map((p) => [
    `${p.ebene || ""} ${p.nr || ""}`.trim(),
    String(p.zahn || ""),
    // Interne Anmerkung der Engine ("Standardpreis, nicht aus dem Katalog der Praxis") gehoert nicht zum Patienten
    String(p.bezeichnung || "").replace(/\s*\([^)]*Katalog der Praxis[^)]*\)/g, ""),
    String(zahl(p.anzahl) || 1),
    euro(p.betrag),
  ]);
  const honorar = zahl(s.bemaHonorar) + zahl(s.gozHonorar);
  const zuschuss = zahl(s.kassenanteil ?? s.festzuschuss);
  const summen = [
    { text: "Zahnärztliches Honorar", wert: euro(honorar) },
    { text: "Material- und Laborkosten", wert: euro(s.materialUndLabor) },
    { text: "Gesamtkosten", wert: euro(s.gesamt), fett: true },
    ...(zuschuss ? [{ text: "Voraussichtlicher Festzuschuss der Krankenkasse", wert: `– ${euro(zuschuss)}` }] : []),
    { text: "Voraussichtlicher Eigenanteil", wert: euro(s.eigenanteil), fett: true },
  ];
  return {
    spalten: [
      { titel: "Leistung", anteil: 1.3 },
      { titel: "Zahn", anteil: 0.7 },
      { titel: "Bezeichnung", anteil: 4.2 },
      { titel: "Anzahl", anteil: 0.8, rechts: true },
      { titel: "Betrag", anteil: 1.4, rechts: true },
    ],
    zeilen,
    summen,
  };
}

/**
 * PDF-Buffer des Kostenvoranschlags. h = HKP aus dem Register (patient, versorgungText, kiefer, erstellt),
 * ergebnis = E.rechnen(plan, praxisListen), druck = renderArgs(clientId) (Briefpapier der Praxis).
 */
export async function kvaPdfBauen(h, ergebnis, druck = {}) {
  const p = h?.patient || {};
  const name = String(p.label || "").trim();
  const geb = /^\d{4}-\d{2}-\d{2}$/.test(String(p.birthDate || "")) ? ` (geb. ${datumDe(p.birthDate)})` : "";
  const settings = { ...(druck.settings || {}), signatureName: "", signatureRole: "" };
  return buildLetterPdf({
    settings,
    letterhead: druck.letterhead || null,
    to: name,
    subject: `Kostenvoranschlag: ${kvaTitel(h)}`,
    body: `Patient: ${name || "–"}${geb}\nPlan vom ${datumDe(h?.erstellt)}\n\nDie voraussichtlichen Kosten Ihrer Behandlung:`,
    tabelle: kvaTabelle(ergebnis),
    nachsatz: "Alle Beträge sind voraussichtlich. Den Festzuschuss legt Ihre Krankenkasse mit der Genehmigung des Heil- und Kostenplans fest.",
  });
}
