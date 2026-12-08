// Gemeinsamer Anrufstand fuer FillR-Maske, Claras Kalenderfuellen und CampaignR (Michael 08.12.2026: "das muss mit
// der FillR-Maske und dem CampaignR synchron sein").
//
// Quelle ist die Anrufliste der Praxis (clients/<id>/locations/<ort>/phoneCalls): jeder Lisa-Anruf, gleich aus welchem
// Weg, steht dort mit patientId. Trockenlaeufe loescht die Plattform wieder, sie zaehlen also nicht.
//   kuerzlich  wer in den letzten 60 Tagen von der Praxis angerufen wurde -> kommt in jeder Liste ans Ende
//   jetzt      wer gerade in einem laufenden Lisa-Auftrag steckt (Luecke oder Kampagne) -> wird nicht angeboten
import admin from "../firebase.js";

const s = (v) => (v == null ? "" : String(v).trim());
export const KUERZLICH_TAGE = 60;

/** Pure: stabile Reihenfolge, kuerzlich Angerufene hinten, Laufende raus. Markiert `kuerzlichAngerufen`. */
export function nachAnrufstand(kandidaten, { kuerzlich = new Set(), jetzt = new Set() } = {}) {
  const vorn = [];
  const hinten = [];
  for (const c of kandidaten || []) {
    const id = s(c.patientId);
    if (jetzt.has(id)) continue;
    if (kuerzlich.has(id)) hinten.push({ ...c, kuerzlichAngerufen: true });
    else vorn.push(c);
  }
  return [...vorn, ...hinten];
}

/** Liest den Stand. Wirft nie: ohne lesbaren Stand bleiben beide Mengen leer (Liste wie bisher). */
export async function anrufStand(clientId, locationId, { tage = KUERZLICH_TAGE, jetztMs = Date.now() } = {}) {
  const kuerzlich = new Set();
  const jetzt = new Set();
  if (!s(clientId) || !s(locationId)) return { kuerzlich, jetzt };
  const ort = admin.firestore().collection("clients").doc(s(clientId)).collection("locations").doc(s(locationId));
  await Promise.all([
    ort.collection("phoneCalls").where("createdAt", ">=", new Date(jetztMs - tage * 86_400_000))
      .select("patientId", "direction").get()
      .then((snap) => snap.docs.forEach((d) => {
        const x = d.data();
        if (x.direction === "outbound" && s(x.patientId)) kuerzlich.add(s(x.patientId));
      })).catch(() => undefined),
    ort.collection("lueckenAktionen").where("status", "==", "laeuft").get()
      .then((snap) => snap.docs.forEach((d) => (d.data().patienten || []).forEach((p) => {
        if (p.status === "wartet" || p.status === "wird_angerufen") jetzt.add(s(p.patientId));
      }))).catch(() => undefined),
    admin.firestore().collection("lisaV8Offen").where("clientId", "==", s(clientId)).get()
      .then((snap) => snap.docs.forEach((d) => {
        const x = d.data();
        if (x.art === "anruf" && s(x.patientId)) jetzt.add(s(x.patientId));
      })).catch(() => undefined),
  ]);
  return { kuerzlich, jetzt };
}
