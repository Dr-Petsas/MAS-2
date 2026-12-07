// Praxis-Einrichtung mit Clara: Teil "bestellblatt" (Michael 06.12.2026, 20:14 und 20:20 Uhr: "wir müssen die
// Unterschrift irgendwo sichern, um das belegen zu können" und "ich hätte gerne, dass die Flipscreen für Bestellungen
// wie ein Vertrag aussieht. Weiß. Mit Pickadoc-Logo, Anschrift, Bankverbindung ... und die Bestellung förmlich halten
// mit Hinweis auf Widerruf, AGB und AVV").
//
// Ein Blatt für alle Bestellungen über Clara (Kolleginnen, Video-Credits):
//   blattAus     der Inhalt des Bestellblatts für das Handy (call.html pfBlattFuellen) und für das PDF
//   bestellPdf   dasselbe Blatt als PDF, mit Unterschrift, Zeit und Namen: der Beleg zur Bestellung
// Nichts erfunden: Aussteller, Register und Bankverbindung sind die der Rechnung der Plattform (pickadoc-platform
// functions/src/services/customerBillingService.ts DEFAULT_ISSUER, getIssuerConfig, Fußzeile der Rechnung); gelesen
// wird zur Laufzeit dieselbe Quelle wie dort (deps.ausstellerLesen, settings/billing). Die Rechtstexte werden nur
// verlinkt (pickadoc.ai), nicht nachgebaut.
// Michael 06.12.2026, 20:53 Uhr: Anschrift "Luise Rainerstr." (wie die Rechnung), Widerruf "einfach klassischen Text
// binnen 2 Wochenfrist", "30 Tage Geld zurück. Ja". Und 20:50 Uhr: "bei dem Übertrag der Rechnung nicht die MwSt
// vergessen": das Blatt weist die Umsatzsteuer aus, gerechnet wie die Rechnung (Satz aus settings/billing, sonst 19).
// Widerruf und Garantie lassen sich ohne Code ersetzen oder abschalten: MAS_BESTELL_WIDERRUF, MAS_BESTELL_GARANTIE
// (eigener Text, oder "aus").
// Einstieg und Ueberblick: ../einrichtung.js
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { s } from "./basis.js";
import { euro } from "./bestellen.js";

/** Abschrift von DEFAULT_ISSUER und der Rechnungs-Fußzeile (customerBillingService.ts, Stand 06.12.2026). */
export const AUSSTELLER_VORGABE = {
  name: "Pickadoc GmbH", strasse: "Luise-Rainer-Str. 6–12", plzOrt: "40235 Düsseldorf", email: "info@pickadoc.de", web: "www.pickadoc.ai",
  register: "HRB 99537 Amtsgericht Düsseldorf", vertretung: "Geschäftsführer: Dr. Michael Petsas", ustId: "", ustSatz: 19,
  kontoinhaber: "Pickadoc GmbH", bank: "Deutsche Apotheker- und Ärztebank", iban: "DE11 3006 0601 0028 6186 46",
};

const ibanSchoen = (x) => s(x).replace(/\s+/g, "").toUpperCase().replace(/(.{4})/g, "$1 ").trim();

/** Aussteller aus den Rechnungs-Stammdaten der Plattform (settings/billing), fehlende Felder aus der Vorgabe. */
export function ausstellerAus(d) {
  const x = d || {};
  const v = AUSSTELLER_VORGABE;
  return {
    name: s(x.companyName) || v.name, strasse: s(x.addressLine) || v.strasse, plzOrt: s(x.zipCity) || v.plzOrt,
    email: s(x.email) || v.email, web: v.web, register: v.register, vertretung: v.vertretung, ustId: s(x.taxId) || v.ustId,
    ustSatz: typeof x.vatRate === "number" && x.vatRate >= 0 ? x.vatRate : v.ustSatz,
    kontoinhaber: s(x.accountHolder) || v.kontoinhaber, bank: s(x.bankName) || v.bank, iban: ibanSchoen(x.iban) || v.iban,
  };
}

/** Die Vertragsgrundlagen, wie sie auf pickadoc.ai stehen (geprüft 06.12.2026: alle drei Seiten sind erreichbar). */
export const RECHT_LINKS = [
  { text: "AGB", href: "https://pickadoc.ai/agb.html" },
  { text: "Dienstleistungsvertrag", href: "https://pickadoc.ai/dienstleistungsvertrag.html" },
  { text: "AVV", href: "https://pickadoc.ai/avv.html" },
];
export const rechtSatz = (name) => `Es gelten die Allgemeinen Geschäftsbedingungen, der Dienstleistungsvertrag und die Vereinbarung zur Auftragsverarbeitung (AVV) der ${name}.`;

/** Widerruf (Michael 06.12.2026: "einfach klassischen Text binnen 2 Wochenfrist"). Folgen des Widerrufs regelt der Text nicht. */
export const WIDERRUF_TAGE = 14;
export function widerrufText(a) {
  const an = [a?.name, a?.strasse, a?.plzOrt].map(s).filter(Boolean).join(", ");
  return `Widerruf: Diese Bestellung kann innerhalb von ${WIDERRUF_TAGE} Tagen ohne Angabe von Gründen in Textform widerrufen werden, `
    + `zum Beispiel per E-Mail an ${s(a?.email) || AUSSTELLER_VORGABE.email} oder per Brief an ${an}. `
    + "Die Frist beginnt mit dem Tag der Unterschrift. Zur Wahrung der Frist genügt die rechtzeitige Absendung des Widerrufs.";
}

/** Michael 06.12.2026: "30 Tage Geld zurück. Ja". Steht noch nicht in AGB und Homepage (offener Punkt, dort nachtragen). */
export const GARANTIE_TAGE = 30;
export function garantieText(a) {
  return `${GARANTIE_TAGE} Tage Geld zurück: Innerhalb von ${GARANTIE_TAGE} Tagen nach der Bestellung erstattet die ${s(a?.name) || AUSSTELLER_VORGABE.name} `
    + "auf Wunsch den für diese Bestellung gezahlten Betrag.";
}

/**
 * Was Clara vor dem Abschluss dazu sagt (Michael 06.12.2026, 20:07 Uhr: "Clara muss auch erklären, dass es eine 30 Tage
 * Geld-zurück-Garantie gibt, bevor abgeschlossen wird, und sie bei Problemen weiterhilft"). Ist die Garantie
 * abgeschaltet (MAS_BESTELL_GARANTIE=aus) oder gilt sie für die Bestellung nicht, bleibt die Zusage der Hilfe.
 */
export function zusageSatz(env = process.env, { garantie = true } = {}) {
  const gilt = garantie && s(env.MAS_BESTELL_GARANTIE).toLowerCase() !== "aus";
  return gilt
    ? `Du hast ${GARANTIE_TAGE} Tage Geld-zurück-Garantie, und wenn es Probleme gibt, helfe ich dir weiter.`
    : "Wenn es Probleme gibt, helfe ich dir weiter.";
}

const wahl = (eigen, vorgabe) => (s(eigen).toLowerCase() === "aus" ? "" : s(eigen) || vorgabe);

/**
 * Was beim Anlegen zur Bestellung gemerkt wird, damit Blatt und Beleg später genau so aussehen wie beim Unterschreiben.
 * garantie: false bei Bestellungen, für die das Geld-zurück-Versprechen nicht gilt (Video-Credits: sie werden verbraucht).
 */
export async function bestellRahmen(d, env = process.env, { garantie = true } = {}) {
  const roh = d?.ausstellerLesen ? await d.ausstellerLesen().catch(() => null) : null;
  const aussteller = ausstellerAus(roh);
  return {
    aussteller,
    widerruf: wahl(env.MAS_BESTELL_WIDERRUF, widerrufText(aussteller)),
    garantie: garantie ? wahl(env.MAS_BESTELL_GARANTIE, garantieText(aussteller)) : "",
  };
}

/** Umsatzsteuer wie auf der Rechnung (customerBillingService: vat = round(net * vatRate) / 100, brutto = net + vat). */
export function mitUst(netto, satz) {
  const n = Math.round(Number(netto) * 100) / 100;
  const ust = Math.round(n * Number(satz)) / 100;
  return { netto: n, satz: Number(satz), ust, brutto: Math.round((n + ust) * 100) / 100 };
}

const datumDe = (iso) => (s(iso).length >= 10 ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");

/**
 * Inhalt des Bestellblatts. posten: [{ titel, preis, klein }], summe: { titel, preis, klein } oder null,
 * netto: der Nettobetrag der Bestellung als Zahl, takt: "im Monat" oder "einmalig" (daraus die Zeilen zur Umsatzsteuer),
 * bedingungen: Sätze zur Abrechnung, erfolg: was mit der Unterschrift geschieht (ein Satz).
 */
export function blattAus(b, { posten, summe = null, netto = 0, takt = "", bedingungen = [], erfolg = "" }) {
  const a = { ...AUSSTELLER_VORGABE, ...(b.aussteller || {}) };
  const u = Number(netto) > 0 ? mitUst(netto, a.ustSatz) : null;
  return {
    art: "vertrag", titel: "Bestellung", aussteller: a, datum: datumDe(b.tag), von: s(b.von), praxis: s(b.praxis), rechnungAn: b.rechnungAn || {},
    posten, summe, bedingungen: bedingungen.filter(Boolean),
    steuer: u ? [
      { titel: `zuzüglich ${String(u.satz).replace(".", ",")} % Umsatzsteuer`, preis: euro(u.ust), klein: takt },
      { titel: "Gesamtbetrag", preis: euro(u.brutto), klein: `brutto${takt ? (takt === "einmalig" ? ", einmalig" : ` ${takt}`) : ""}`, stark: true },
    ] : [],
    garantie: s(b.garantie),
    recht: { satz: rechtSatz(a.name), links: RECHT_LINKS }, widerruf: s(b.widerruf),
    erfolg: s(erfolg), hinweis: "Mit der Unterschrift wird verbindlich bestellt.",
  };
}

const LOGO = fileURLToPath(new URL("../../../public/m/pickadoc-logo-text.png", import.meta.url));
const TZ = "Europe/Berlin";
const zeitDe = (ms) => `${new Date(ms).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: TZ })} um ${new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: TZ })} Uhr`;

/**
 * Der Beleg: das Bestellblatt als PDF (A4) mit der Finger-Unterschrift, Zeit, Name, Praxis, Inhalt und Preis.
 * Farben und Aufbau lehnen sich an die Rechnung an (Logo links oben, rosa Linie, dreispaltige Fußzeile).
 * Rückgabe: { pdf: Buffer, sha256 }.
 */
export async function bestellPdf(blatt, { id = "", cid = "", bild = "", amMs = 0, von = "", probe = false } = {}) {
  const { default: PDFDocument } = await import("pdfkit");
  const logo = await readFile(LOGO).catch(() => null);
  const doc = new PDFDocument({ size: "A4", bufferPages: true, margins: { top: 50, left: 55, right: 55, bottom: 90 }, info: { Title: `${s(blatt.titel) || "Bestellung"} ${id}`, Author: blatt.aussteller.name } });
  const teile = [];
  doc.on("data", (x) => teile.push(x));
  const fertig = new Promise((ok) => doc.on("end", ok));
  const INK = "#16202e", SOFT = "#6b7785", PINK = "#d862c8", LINIE = "#d8dee6";
  const breit = doc.page.width - 110;
  const a = blatt.aussteller;

  if (logo) doc.image(logo, 55, 46, { width: 120 });
  else doc.font("Helvetica-Bold").fontSize(18).fillColor(INK).text("Pickadoc", 55, 50);
  doc.font("Helvetica").fontSize(8.5).fillColor(SOFT).text([a.name, a.strasse, a.plzOrt, a.email].filter(Boolean).join("\n"), 55, 50, { width: breit, align: "right" });
  doc.rect(55, 100, 240, 3).fill(PINK);

  doc.font("Helvetica-Bold").fontSize(20).fillColor(INK).text(`${s(blatt.titel) || "Bestellung"}${probe ? " (PROBE)" : ""}`, 55, 124);
  doc.font("Helvetica").fontSize(10).fillColor(SOFT).text([id ? `Bestell-Nr. ${id}` : "", blatt.datum ? `vom ${blatt.datum}` : ""].filter(Boolean).join(" · "));
  doc.moveDown(1.2);

  const an = [blatt.rechnungAn?.name, blatt.rechnungAn?.street, blatt.rechnungAn?.zipCity].map(s).filter(Boolean);
  const y0 = doc.y;
  doc.font("Helvetica-Bold").fontSize(9).fillColor(SOFT).text("AUFTRAGGEBER", 55, y0);
  doc.font("Helvetica").fontSize(11).fillColor(INK).text([blatt.praxis, blatt.von ? `${s(blatt.vonWort) || "bestellt von"} ${blatt.von}` : "", cid ? `Praxis-ID ${cid}` : ""].filter(Boolean).join("\n") || "–", 55, y0 + 14, { width: breit / 2 - 10 });
  const yLinks = doc.y;
  doc.font("Helvetica-Bold").fontSize(9).fillColor(SOFT).text("RECHNUNG AN", 55 + breit / 2, y0);
  doc.font("Helvetica").fontSize(11).fillColor(INK).text(an.join("\n") || "–", 55 + breit / 2, y0 + 14, { width: breit / 2 });
  doc.y = Math.max(yLinks, doc.y) + 18;

  const zeile = (links, rechts, klein, fett) => {
    const y = doc.y;
    doc.font(fett ? "Helvetica-Bold" : "Helvetica").fontSize(11).fillColor(INK).text(links, 55, y, { width: breit - 150 });
    const yNach = doc.y;
    doc.font("Helvetica-Bold").fontSize(11).text(rechts || "", 55 + breit - 150, y, { width: 150, align: "right" });
    if (klein) doc.font("Helvetica").fontSize(8.5).fillColor(SOFT).text(klein, 55 + breit - 150, doc.y, { width: 150, align: "right" });
    doc.y = Math.max(yNach, doc.y) + 4;
    doc.moveTo(55, doc.y).lineTo(55 + breit, doc.y).lineWidth(0.6).strokeColor(LINIE).stroke();
    doc.y += 5;
  };
  doc.font("Helvetica-Bold").fontSize(9).fillColor(SOFT).text("LEISTUNG", 55, doc.y);
  doc.y += 4;
  doc.moveTo(55, doc.y).lineTo(55 + breit, doc.y).lineWidth(0.6).strokeColor(LINIE).stroke();
  doc.y += 7;
  for (const p of blatt.posten || []) zeile(s(p.titel), s(p.preis), s(p.klein), false);
  if (blatt.summe) zeile(s(blatt.summe.titel), s(blatt.summe.preis), s(blatt.summe.klein), true);
  for (const z of blatt.steuer || []) zeile(s(z.titel), s(z.preis), s(z.klein), z.stark === true);

  doc.moveDown(0.4);
  doc.font("Helvetica").fontSize(9.5).fillColor(INK);
  for (const satz of [...(blatt.bedingungen || []), blatt.recht?.satz, (blatt.recht?.links || []).map((l) => `${l.text}: ${l.href}`).join("   "), blatt.garantie, blatt.widerruf, [blatt.hinweis, blatt.erfolg].filter(Boolean).join(" ")].filter(Boolean)) {
    doc.text(satz, 55, doc.y, { width: breit });
    doc.moveDown(0.45);
  }

  // Unterschrift, Zeit und Name bleiben zusammen: reicht der Platz über der Fußzeile nicht, kommt alles auf die nächste Seite.
  const U_HOCH = 70, U_BLOCK = 12 + U_HOCH + 10 + 40;
  if (doc.y + 10 + U_BLOCK > doc.page.height - doc.page.margins.bottom) doc.addPage();
  else doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(9).fillColor(SOFT).text("UNTERSCHRIFT", 55, doc.y);
  const yU = doc.y + 4;
  const png = s(bild).startsWith("data:image/png;base64,") ? Buffer.from(s(bild).slice("data:image/png;base64,".length), "base64") : null;
  if (png) { try { doc.image(png, 55, yU, { fit: [260, U_HOCH] }); } catch { /* unlesbares Bild: der Beleg nennt trotzdem Zeit und Namen */ } }
  doc.moveTo(55, yU + U_HOCH + 4).lineTo(55 + 260, yU + U_HOCH + 4).lineWidth(0.8).strokeColor(INK).stroke();
  doc.font("Helvetica").fontSize(9.5).fillColor(INK).text(
    [`${von || blatt.von || "unbekannt"}${blatt.praxis ? `, ${blatt.praxis}` : ""}`, amMs ? `Mit dem Finger auf dem Handy unterschrieben am ${zeitDe(amMs)}` : "", `Bestellt im Gespräch mit Clara, bestätigt mit dieser Unterschrift.${id ? ` Bestell-Nr. ${id}.` : ""}`].filter(Boolean).join("\n"),
    55, yU + U_HOCH + 10, { width: breit },
  );

  // Fußzeile wie die Rechnung, auf jeder Seite: Firma, Bankverbindung, Kontakt.
  const seiten = doc.bufferedPageRange();
  const spalte = breit / 3;
  for (let i = seiten.start; i < seiten.start + seiten.count; i++) {
    doc.switchToPage(i);
    const yF = doc.page.height - 84;
    doc.page.margins.bottom = 0; // sonst beginnt pdfkit für die Fußzeile eine neue Seite
    doc.moveTo(55, yF).lineTo(55 + breit, yF).lineWidth(0.6).strokeColor(LINIE).stroke();
    doc.font("Helvetica").fontSize(7.5).fillColor(SOFT);
    const fuss = (text, k, align) => doc.text(text, 55 + k * spalte, yF + 7, { width: spalte, align, lineBreak: true, height: 60 });
    fuss([a.name, [a.strasse, a.plzOrt].filter(Boolean).join(" · "), a.register, a.vertretung].filter(Boolean).join("\n"), 0, "left");
    fuss(["Bankverbindung", a.kontoinhaber ? `Kontoinhaber: ${a.kontoinhaber}` : "", a.bank, a.iban ? `IBAN: ${a.iban}` : ""].filter(Boolean).join("\n"), 1, "center");
    fuss([a.email ? `E-Mail: ${a.email}` : "", a.web, a.ustId ? `USt-IdNr.: ${a.ustId}` : "", seiten.count > 1 ? `Seite ${i - seiten.start + 1} von ${seiten.count}` : ""].filter(Boolean).join("\n"), 2, "right");
  }

  doc.end();
  await fertig;
  const pdf = Buffer.concat(teile);
  return { pdf, sha256: createHash("sha256").update(pdf).digest("hex") };
}
