// Diana-Lage fuer die Sprache (09.12.2026): liest, was Diana in der Plattform
// abgelegt hat, und sagt es in einem kurzen Satz. Nur lesen, nichts schreiben.
// Quellen (Plattform docgendaweb, functions/src/controllers/dianaBewertungen.ts,
// dianaSocial.ts, src/components/mobil/dianaWizard.tsx):
//   clients/{c}/marketing/radar     { portale: { google: { anzahl, schnitt, stand, automatisch } } }
//   clients/{c}/marketing/negativ   { funde: [{ id, portal, sterne, text, am, neu, gemeldetAm? }] }
//   clients/{c}/marketing/umgebung  { stand, radiusM, eigen: {name, sterne, anzahl}, nachbarn: [{name, sterne, anzahl, distanzM}] }
//   clients/{c}/marketingBeitraege  { titel, art, kanaele[], text, status, erstelltAm, geplantAm }

export const ARTEN = ["radar", "negativ", "beitraege", "umgebung"];

const PORTAL_NAME = { google: "Google", jameda: "jameda", sanego: "Sanego", provenexpert: "ProvenExpert", bing: "Bing", pickadoc: "Pickadoc" };
const KANAL_NAME = {
  google: "Google", bing: "Bing", meta_instagram: "Instagram", meta_facebook: "Facebook", youtube: "YouTube",
  tiktok: "TikTok", linkedin: "LinkedIn", homepage: "Praxis-Homepage", whatsapp: "WhatsApp", jameda: "jameda",
};
const STATUS_TEXT = {
  vorbereiten: "in Vorbereitung", wartet_auf_freigabe: "wartet auf Ihre Freigabe", geplant: "geplant",
  neu: "freigegeben", laeuft: "wird gerade veröffentlicht", veroeffentlicht: "veröffentlicht",
  fehler: "hat nicht geklappt", abgebrochen: "abgebrochen",
};

// Firestore-Timestamp, Date, ISO-Text, Millisekunden oder {_seconds} -> Date | null
export function alsDatum(w) {
  if (w == null || w === "") return null;
  if (w instanceof Date) return isNaN(w.getTime()) ? null : w;
  if (typeof w.toDate === "function") { const d = w.toDate(); return d instanceof Date && !isNaN(d.getTime()) ? d : null; }
  if (typeof w === "object" && typeof (w._seconds ?? w.seconds) === "number") return new Date((w._seconds ?? w.seconds) * 1000);
  const d = new Date(w);
  return isNaN(d.getTime()) ? null : d;
}
const iso = (w) => alsDatum(w)?.toISOString() ?? null;
export const tagText = (d) => d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "numeric", month: "long" });
const zeitText = (d) => `${tagText(d)} um ${d.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" })} Uhr`;
const komma = (n) => Number(n).toLocaleString("de-DE", { maximumFractionDigits: 1 });
const sterneText = (n) => (Number(n) === 1 ? "1 Stern" : `${komma(n)} Sternen`);
const sterneNom = (n) => (Number(n) === 1 ? "1 Stern" : `${komma(n)} Sterne`);
const portalName = (id) => PORTAL_NAME[id] || String(id || "unbekanntes Portal");
export const kanalName = (id) => KANAL_NAME[id] || String(id || "");
const statusText = (s) => STATUS_TEXT[s] || String(s || "ohne Status").replace(/_/g, " ");
function aufzaehlen(teile) {
  if (teile.length <= 1) return teile.join("");
  return `${teile.slice(0, -1).join(", ")} und ${teile[teile.length - 1]}`;
}

const marketingDoc = (db, clientId, name) => db.collection("clients").doc(clientId).collection("marketing").doc(name);

async function docDaten(db, clientId, name) {
  const s = await marketingDoc(db, clientId, name).get();
  return s.exists ? (s.data() || {}) : null;
}

async function radar(db, clientId) {
  const d = await docDaten(db, clientId, "radar");
  // Wie die Plattform-Seite (Michael 09.12.2026): nur echte Zahlen aus dem Portal (automatisch), nichts Eingetipptes.
  const portale = Object.entries(d?.portale || {})
    .filter(([, w]) => w && w.automatisch === true && typeof w.anzahl === "number")
    .map(([id, w]) => ({ portal: id, name: portalName(id), anzahl: w.anzahl, schnitt: typeof w.schnitt === "number" ? w.schnitt : null, stand: iso(w.stand) }));
  if (!portale.length) {
    return { message: "Für den Bewertungs-Radar liegen noch keine Zahlen aus den Portalen vor.", daten: { portale: [] } };
  }
  const saetze = portale.map((p) => `${p.name}: ${p.anzahl} ${p.anzahl === 1 ? "Bewertung" : "Bewertungen"}${p.schnitt != null && p.anzahl ? `, im Schnitt ${sterneNom(p.schnitt)}` : ""}.`);
  return { message: `Bewertungs-Radar. ${saetze.join(" ")}`, daten: { portale } };
}

async function negativ(db, clientId) {
  const d = await docDaten(db, clientId, "negativ");
  const funde = (Array.isArray(d?.funde) ? d.funde : [])
    .map((f) => ({ id: f.id || null, portal: f.portal || "", sterne: Number(f.sterne) || null, text: String(f.text || ""), am: iso(f.am), neu: f.neu === true, gemeldet: !!f.gemeldetAm }))
    .sort((a, b) => String(b.am || "").localeCompare(String(a.am || "")));
  if (!funde.length) {
    return { message: "Diana hat keine schlechten Bewertungen gefunden.", daten: { anzahl: 0, neu: 0, funde: [] } };
  }
  const neu = funde.filter((f) => f.neu).length;
  const erste = funde[0];
  const anzahl = funde.length === 1 ? "eine schlechte Bewertung" : `${funde.length} schlechte Bewertungen`;
  let msg = `Diana hat ${anzahl} gefunden${neu ? `, davon ${neu === 1 ? "eine" : neu} neu` : ""}.`;
  const wann = erste.am ? ` vom ${tagText(new Date(erste.am))}` : "";
  msg += ` Die neueste: ${erste.sterne ? (erste.sterne === 1 ? "ein Stern" : `${komma(erste.sterne)} Sterne`) : "ohne Sterne"} auf ${portalName(erste.portal)}${wann}.`;
  if (erste.text) {
    const kurz = erste.text.length > 140 ? `${erste.text.slice(0, 140).replace(/\s+\S*$/, "")} …` : erste.text;
    msg += ` Darin steht: ${kurz}`;
  }
  return { message: msg.trim(), daten: { anzahl: funde.length, neu, funde: funde.slice(0, 20) } };
}

async function umgebung(db, clientId) {
  const d = await docDaten(db, clientId, "umgebung");
  const nachbarn = (Array.isArray(d?.nachbarn) ? d.nachbarn : []).map((n) => ({
    name: String(n.name || "Praxis"), sterne: typeof n.sterne === "number" ? n.sterne : null, anzahl: Number(n.anzahl || 0), distanzM: Number(n.distanzM || 0),
  }));
  const eigen = d?.eigen ? { name: String(d.eigen.name || ""), sterne: typeof d.eigen.sterne === "number" ? d.eigen.sterne : null, anzahl: Number(d.eigen.anzahl || 0) } : null;
  const radiusM = Number(d?.radiusM || 0) || null;
  const daten = { stand: iso(d?.stand), radiusM, eigen, nachbarn };
  if (!d || (!nachbarn.length && !eigen)) {
    return { message: "Für die Umgebung hat Diana noch keine Daten.", daten };
  }
  const umkreis = radiusM ? ` im Umkreis von ${komma(radiusM / 1000)} Kilometern` : "";
  let msg = nachbarn.length
    ? `Diana kennt${umkreis} ${nachbarn.length === 1 ? "eine weitere Praxis" : `${nachbarn.length} weitere Praxen`}.`
    : `Diana hat${umkreis} keine weiteren Praxen gefunden.`;
  if (eigen && eigen.sterne != null) msg += ` Ihre Praxis hat ${sterneNom(eigen.sterne)} bei ${eigen.anzahl} ${eigen.anzahl === 1 ? "Bewertung" : "Bewertungen"}.`;
  const bewertet = nachbarn.filter((n) => n.sterne != null);
  if (bewertet.length) {
    const beste = [...bewertet].sort((a, b) => b.sterne - a.sterne || b.anzahl - a.anzahl)[0];
    msg += ` Am besten bewertet ist ${beste.name} mit ${sterneText(beste.sterne)}.`;
    if (eigen && eigen.sterne != null) {
      const besser = bewertet.filter((n) => n.sterne > eigen.sterne).length;
      msg += besser ? ` ${besser === 1 ? "Eine Praxis liegt" : `${besser} Praxen liegen`} vor Ihnen.` : " Keine liegt vor Ihnen.";
    }
  }
  return { message: msg, daten };
}

async function beitraege(db, clientId) {
  const snap = await db.collection("clients").doc(clientId).collection("marketingBeitraege").orderBy("erstelltAm", "desc").limit(10).get();
  const liste = snap.docs.map((doc) => {
    const x = doc.data() || {};
    return {
      id: doc.id, titel: String(x.titel || ""), art: x.art ?? null, status: String(x.status || ""),
      kanaele: Array.isArray(x.kanaele) ? x.kanaele.map(String) : [], geplantAm: iso(x.geplantAm), erstelltAm: iso(x.erstelltAm),
    };
  });
  if (!liste.length) return { message: "Diana hat noch keine Beiträge.", daten: { beitraege: [] } };
  const warten = liste.filter((b) => b.status === "wartet_auf_freigabe").length;
  const teile = liste.slice(0, 3).map((b) => {
    const name = b.titel ? `„${b.titel}“` : "ein Beitrag ohne Titel";
    const kanaele = b.kanaele.length ? ` für ${aufzaehlen(b.kanaele.map(kanalName))}` : "";
    const geplant = b.status === "geplant" && b.geplantAm ? ` für den ${zeitText(new Date(b.geplantAm))}` : "";
    return `${name}${kanaele}, ${statusText(b.status)}${geplant}`;
  });
  let msg = liste.length === 1 ? `Der letzte Beitrag: ${teile[0]}.` : `Die letzten Beiträge: ${teile.join("; ")}.`;
  if (warten) msg += ` ${warten === 1 ? "Ein Beitrag wartet" : `${warten} Beiträge warten`} auf Ihre Freigabe.`;
  return { message: msg, daten: { beitraege: liste } };
}

const LESER = { radar, negativ, umgebung, beitraege };

export async function dianaLage(db, clientId, art) {
  const leser = LESER[art];
  if (!leser) throw new Error(`unbekannte art: ${art}`);
  return leser(db, clientId);
}
