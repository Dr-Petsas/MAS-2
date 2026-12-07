// Clara fuer eine weitere Praxis einrichten (Michael 07.12.2026: Blessing, Thaler, Ruether).
//
// Legt clients/{clientId}/mas_config/booking aus den Stammdaten der Plattform an: Hauptstandort, alle nicht
// geloeschten Kalender und Besuchsgruende des Standorts, dazu claraProfileId. Ohne dieses Dokument antwortet
// /clara/session mit "clara_nicht_eingerichtet" (clara/profilBindung.js).
//
// ACHTUNG, vor dem Schreiben: eine Praxis mit mas_config/booking + locationId zaehlt als aktiver Mandant
// (tenants.js). Dann laufen fuer sie die Hintergrundjobs aus server.js (Recall-Suche, Morgenlauf,
// Abwesenheits-Nachbuchung ...). Soll das nicht sein, muss MAS_MANDANTEN in der .env die Liste festhalten,
// BEVOR hier geschrieben wird. Das Skript prueft das und bricht sonst ab (ausser mit --jobs-gewollt).
//
// Aufruf (im Ordner backend):
//   node scripts/clara-praxis-einrichten.mjs <clientId>=<profilname> [...]              nur zeigen
//   node scripts/clara-praxis-einrichten.mjs <clientId>=<profilname> [...] --schreiben  anlegen
//   node scripts/clara-praxis-einrichten.mjs <clientId> --weg                            wieder entfernen
// Ein vorhandenes Dokument wird nie ueberschrieben.
import "dotenv/config";
import admin from "../src/firebase.js";

const args = process.argv.slice(2);
const schreiben = args.includes("--schreiben");
const weg = args.includes("--weg");
const jobsGewollt = args.includes("--jobs-gewollt");
const praxen = args.filter((a) => !a.startsWith("--")).map((a) => {
  const [id, profil] = a.split("=");
  return { id: String(id || "").trim(), profil: String(profil || "").trim() };
});
if (!praxen.length) { console.error("Aufruf: node scripts/clara-praxis-einrichten.mjs <clientId>=<profilname> [--schreiben]"); process.exit(2); }

const db = admin.firestore();
const s = (v) => String(v ?? "").trim();
const festeListe = s(process.env.MAS_MANDANTEN).split(",").map((x) => x.trim()).filter(Boolean);

let fehler = 0;
for (const { id, profil } of praxen) {
  console.log(`\n=== ${id}`);
  const ref = db.collection("clients").doc(id);
  const ziel = ref.collection("mas_config").doc("booking");
  const vorhanden = await ziel.get();
  if (weg) {
    if (!vorhanden.exists) { console.log("kein mas_config/booking vorhanden, nichts zu tun"); continue; }
    if (s(vorhanden.get("angelegtVon")) !== "clara-praxis-einrichten") { console.log("ABBRUCH: dieses Dokument stammt nicht von diesem Skript"); fehler++; continue; }
    await ziel.delete();
    console.log("mas_config/booking entfernt");
    continue;
  }
  const praxis = await ref.get();
  if (!praxis.exists) { console.log("ABBRUCH: Praxis nicht gefunden"); fehler++; continue; }
  if (praxis.get("isDeleted") === true || praxis.get("isEnabled") === false) { console.log("ABBRUCH: Praxis ist geloescht oder abgeschaltet"); fehler++; continue; }
  if (vorhanden.exists) { console.log("ABBRUCH: mas_config/booking gibt es schon, es wird nicht ueberschrieben"); fehler++; continue; }
  if (!/^clara_[a-z0-9_]{2,40}$/.test(profil) || profil === "clara_meddent" || profil === "clara_planr") {
    console.log(`ABBRUCH: Profilname "${profil}" passt nicht (clara_<name>, nicht das Standard- oder PlanR-Profil)`); fehler++; continue;
  }
  const orte = (await ref.collection("locations").get()).docs.filter((o) => o.get("isDeleted") !== true && o.get("isEnabled") !== false);
  if (orte.length !== 1) { console.log(`ABBRUCH: ${orte.length} Standorte, erwartet genau einer`); fehler++; continue; }
  const ort = orte[0];
  const calendars = (await ort.ref.collection("calendars").get()).docs
    .filter((k) => k.get("isDeleted") !== true && s(k.get("name")))
    .map((k) => ({ id: k.id, name: s(k.get("name")) }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const visitMotives = (await ort.ref.collection("visitMotives").get()).docs
    .filter((v) => v.get("isDeleted") !== true && s(v.get("name")))
    .map((v) => ({ id: v.id, name: s(v.get("name")), duration: Number(v.get("duration")) || null }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  if (!calendars.length) { console.log("ABBRUCH: kein Kalender am Standort"); fehler++; continue; }
  const booking = {
    clientId: id,
    clientName: s(praxis.get("name")),
    locationId: ort.id,
    locationName: s(ort.get("name")),
    source: "mas-2-clara",
    cfBaseUrl: null,
    // Kein defaultCalendarId: welcher Kalender der uebliche ist, weiss nur die Praxis. Ohne Angabe fragt Clara nach.
    calendars,
    visitMotives,
    claraProfileId: profil,
    // Dieses Profil gibt es nur in der Clara V8; ohne V8 keine Sitzung statt einer beim bisherigen Worker.
    claraNurV8: true,
    angelegtVon: "clara-praxis-einrichten",
  };
  console.log(`Praxis: ${booking.clientName} | Standort: ${booking.locationName} (${booking.locationId}) | Profil: ${profil}`);
  console.log(`Kalender (${calendars.length}): ${calendars.map((k) => k.name).join(", ")}`);
  console.log(`Besuchsgruende (${visitMotives.length}): ${visitMotives.map((v) => v.name).slice(0, 12).join(", ")}${visitMotives.length > 12 ? ", ..." : ""}`);
  const jobsAus = festeListe.length > 0 && !festeListe.includes(id);
  console.log(jobsAus ? "Hintergrundjobs: bleiben fuer diese Praxis aus (MAS_MANDANTEN haelt die Liste fest)"
    : "Hintergrundjobs: wuerden fuer diese Praxis ANLAUFEN (MAS_MANDANTEN nennt sie oder ist leer)");
  if (!schreiben) { console.log("nur gezeigt, nichts geschrieben (--schreiben legt an)"); continue; }
  if (!jobsAus && !jobsGewollt) { console.log("ABBRUCH: erst MAS_MANDANTEN festlegen und MAS neu starten, oder --jobs-gewollt"); fehler++; continue; }
  await ziel.create({ ...booking, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  console.log("mas_config/booking angelegt");
}
process.exit(fehler ? 1 : 0);
