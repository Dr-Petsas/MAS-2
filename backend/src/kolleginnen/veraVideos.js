// Veras Videos fuer die Sprache (09.12.2026): die ClonR-Videos der Praxis,
// neueste zuerst. Nur lesen. Quelle (Plattform docgendaweb,
// src/services/clonRVideosService.tsx, shared/src/models/clonR/clonRVideo.ts):
//   clients/{c}/clonRVideos { name, language, status: none|error|inprogress|finished, createdAt, isDeleted }
// Geloeschte Videos (isDeleted) zaehlen nicht. Sortiert wird nur nach createdAt
// (Einzelfeld, braucht keinen zusammengesetzten Index); isDeleted wird danach gefiltert.
import { alsDatum, tagText } from "./dianaLage.js";

const STATUS_TEXT = { finished: "fertig", inprogress: "in Arbeit", error: "fehlgeschlagen", none: "noch nicht gestartet" };
const SPRACHE = {
  de: "Deutsch", en: "Englisch", el: "Griechisch", tr: "Türkisch", ar: "Arabisch", ru: "Russisch", pl: "Polnisch",
  es: "Spanisch", fr: "Französisch", it: "Italienisch", zh: "Chinesisch", uk: "Ukrainisch", ro: "Rumänisch", nl: "Niederländisch", pt: "Portugiesisch",
};
export const spracheName = (s) => {
  const roh = String(s || "").trim();
  if (!roh) return "";
  return SPRACHE[roh.slice(0, 2).toLowerCase()] && /^[a-z]{2}([-_][a-z]{2})?$/i.test(roh) ? SPRACHE[roh.slice(0, 2).toLowerCase()] : roh;
};

export async function veraVideos(db, clientId, { limit = 10 } = {}) {
  const snap = await db.collection("clients").doc(clientId).collection("clonRVideos").orderBy("createdAt", "desc").limit(50).get();
  const videos = snap.docs
    .map((doc) => ({ id: doc.id, x: doc.data() || {} }))
    .filter(({ x }) => x.isDeleted !== true)
    .slice(0, limit)
    .map(({ id, x }) => ({
      id, titel: String(x.name || ""), sprache: String(x.language || ""), status: String(x.status || "none"),
      erstellt: alsDatum(x.createdAt)?.toISOString() ?? null,
    }));
  if (!videos.length) return { message: "Vera hat für Ihre Praxis noch keine Videos.", videos };

  const n = videos.length;
  const v = videos[0];
  let msg = n === 1 ? "Vera hat ein Video." : `Die letzten ${n} Videos von Vera.`;
  const sprache = spracheName(v.sprache);
  msg += ` Das neueste${v.titel ? `: „${v.titel}“` : " hat keinen Titel"}${sprache ? `, ${sprache}` : ""}, ${STATUS_TEXT[v.status] || v.status}${v.erstellt ? `, vom ${tagText(new Date(v.erstellt))}` : ""}.`;
  // Die uebrigen (ohne das neueste, das schon genannt ist): was noch laeuft oder fehlschlug.
  const rest = videos.slice(1);
  const inArbeit = rest.filter((x) => x.status === "inprogress").length;
  const fehler = rest.filter((x) => x.status === "error").length;
  if (inArbeit) msg += ` Außerdem ${inArbeit === 1 ? "ist ein weiteres" : `sind ${inArbeit} weitere`} noch in Arbeit.`;
  if (fehler) msg += ` ${fehler === 1 ? "Ein weiteres ist" : `${fehler} weitere sind`} fehlgeschlagen.`;
  return { message: msg, videos };
}
