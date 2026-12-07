// Begruessung der Clara V8: Vorname statt "Chef", und bei den ersten zwei Gespraechen eine Vorstellung.
//
// Michael 07.12.2026: "Clara soll den Vornamen nehmen" und "sie soll sich bei den ersten 2 Malen vorstellen und
// erklären was sie im Moment alles kann". Anlass: Blessing, Thaler und Rüther haben ihre Clara neu; dort sprechen
// Ärztinnen und das Team, "Chef" passt nicht.
//
//   GET  /clara/begruessung          -> { vorname, vorstellen, text }   (Clara V8 fragt beim Gespraechsbeginn)
//   POST /clara/begruessung/gesagt   -> zaehlt die Vorstellung am gekoppelten Handy
//
// Gezaehlt wird je gekoppeltem Handy (mas_devices.claraVorstellungen). Ohne gekoppeltes Handy laesst sich nicht
// zaehlen: dann gibt es keine Vorstellung, nur die normale Begruessung. Der Vorname kommt aus dem Pickadoc-Nutzer,
// mit dem das Handy verknuepft ist; aus dem Anzeigenamen wird nichts geraten. Was Clara kann, richtet sich nach den
// gebuchten Kolleginnen der Praxis; die Saetze folgen der Kunden-Mail vom 06.12.2026. "Kommt bald" wird nicht genannt.

export const VORSTELLEN_MAX = 2;

const s = (v) => String(v ?? "").trim();

/** Vorname aus dem Nutzerdokument: nur Buchstaben, Bindestrich, Leerzeichen; sonst leer. */
export function vornameAus(nutzer) {
  const roh = s(nutzer?.firstName).replace(/\s+/g, " ");
  if (!roh || roh.length > 30) return "";
  return [...roh].every((z) => z === " " || z === "-" || z.toLowerCase() !== z.toUpperCase()) ? roh : "";
}

// Was Clara mit der jeweiligen Kollegin kann, ein Satz je Kollegin, in der Reihenfolge der Vorstellung.
const KANN = [
  ["bianca", () => "Von Bianca weiß ich, wer angerufen hat und was die Leute wollten."],
  ["lisa", () => "Über Lisa schicke ich für dich SMS und lasse Patienten anrufen."],
  ["nadine", () => "Mit Nadine diktierst du mir E-Mails und Briefe, und ich lese dir vor, was gekommen ist."],
  ["sophie", (zahn) => (zahn ? "Mit Sophie lege ich Heil- und Kostenpläne an und beantworte Abrechnungsfragen." : "")],
  ["lena", () => "Mit Lena diktierst du mir die Behandlung für die Karteikarte."],
  ["marie", () => "Von Marie weiß ich, wer wann Dienst hat."],
  ["julia", () => "Von Julia weiß ich, was im QM ansteht."],
];

/**
 * Der Text der Vorstellung, in Du-Form, zum wörtlichen Sprechen. `team` = { bianca: true, ... } (gebuchte Kolleginnen).
 * Rein, ohne Zugriff.
 */
export function vorstellungText({ rufname = "Clara", vorname = "", team = {}, zahn = true } = {}) {
  const name = s(rufname) || "Clara";
  const gruss = s(vorname) ? `Hallo ${s(vorname)}, ich bin ${name}.` : `Hallo, ich bin ${name}.`;
  const kern = "Ich bin eure Assistentin in der Praxis, du redest einfach mit mir. "
    + "Ich sage dir, was heute ansteht, buche, verschiebe und sage Termine ab, suche dir alles zu einem Patienten heraus "
    + "und halte Notizen, Aufgaben und Rückrufe für das Team fest.";
  const mehr = KANN.filter(([id]) => team?.[id] === true).map(([, satz]) => satz(zahn !== false)).filter(Boolean);
  return [gruss, kern, ...mehr, "Womit fangen wir an?"].join(" ");
}

/**
 * Was soll Clara zur Begruessung wissen? d = { operator, nutzer, geraet, stand, rufname } (in Tests eine Attrappe).
 * Faellt ein Zugriff aus, gibt es keinen Vornamen bzw. keine Vorstellung; die Begruessung selbst scheitert daran nie.
 */
export async function begruessungFuer(clientId, d) {
  const leer = { ok: true, vorname: "", vorstellen: false, text: "" };
  const op = await d.operator(clientId).catch(() => null);
  if (!op) return leer;
  const [nutzer, geraet] = await Promise.all([
    op.userId ? d.nutzer(clientId, op.userId).catch(() => null) : null,
    op.deviceId ? d.geraet(clientId, op.deviceId).catch(() => null) : null,
  ]);
  const vorname = vornameAus(nutzer);
  const bisher = Number(geraet?.claraVorstellungen) || 0;
  if (!geraet || bisher >= VORSTELLEN_MAX) return { ...leer, vorname };
  const [stand, rufname] = await Promise.all([d.stand(clientId).catch(() => null), d.rufname(clientId).catch(() => "Clara")]);
  if (!stand?.team) return { ...leer, vorname };
  return {
    ok: true, vorname, vorstellen: true, nummer: bisher + 1,
    text: vorstellungText({ rufname, vorname, team: stand.team, zahn: stand.praxisart?.zahn !== false }),
  };
}

/** Die Vorstellung wurde gesprochen: am gekoppelten Handy zaehlen. Ohne Handy nichts. */
export async function vorstellungGesagt(clientId, d) {
  const op = await d.operator(clientId).catch(() => null);
  if (!op?.deviceId) return { ok: true, gezaehlt: false };
  await d.geraetZaehlen(clientId, op.deviceId);
  return { ok: true, gezaehlt: true };
}

/** Echte Zugriffe (Firestore). */
export async function begruessungDeps() {
  const [{ getOperator }, { geraetLesen, vorstellungZaehlen }, { getAssistantName }, einrichtung] = await Promise.all([
    import("./sessions.js"), import("./devices.js"), import("../shared/rufname.js"), import("./einrichtung.js"),
  ]);
  const ed = await einrichtung.firestoreDeps();
  return {
    operator: (cid) => getOperator(cid),
    nutzer: (cid, uid) => ed.nutzerLesen(cid, uid),
    geraet: (cid, id) => geraetLesen(cid, id),
    geraetZaehlen: (cid, id) => vorstellungZaehlen(cid, id),
    stand: (cid) => einrichtung.kolleginnenStand(cid, {}, ed),
    rufname: (cid) => getAssistantName(cid),
  };
}
