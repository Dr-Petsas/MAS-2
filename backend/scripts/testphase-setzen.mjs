// Kostenfreie Testphase einer Praxis eintragen (Michael 07.12.2026, Thaler: sechs Monate kostenfrei, 01.12.2026 bis
// 31.05.2027, kostenpflichtig ab 01.06.2027; nur fuer neu gebuchte KI-Kolleginnen, nur diese Praxis).
//
// Schreibt clients/{clientId}/settings/billing.kolleginnenTestphase = { bis, eingetragenAm, quelle }. Sonst nichts:
// keine Kollegin wird aktiviert, an den vorhandenen Buchungen und an der Rechnung aendert sich nichts. Clara liest das
// Feld (clara/einrichtung/kolleginnen.js testphaseVon) und nennt bei einer NEUEN Bestellung 0 Euro bis zum Enddatum;
// nach der Unterschrift bekommt die neue Kollegin Festpreis 0 und festpreisBis.
// ACHTUNG: festpreisBis wertet die Abrechnung der Plattform noch nicht aus. Zum Ende der Testphase muss der Festpreis
// im Superuser von Hand herausgenommen werden, solange das dort nicht eingebaut ist.
//
// Aufruf (im Ordner backend), nur auf Michaels Wort mit --schreiben:
//   node scripts/testphase-setzen.mjs <clientId> <JJJJ-MM-TT>              nur zeigen
//   node scripts/testphase-setzen.mjs <clientId> <JJJJ-MM-TT> --schreiben  eintragen
//   node scripts/testphase-setzen.mjs <clientId> --weg                      wieder entfernen
import "dotenv/config";
import admin from "../src/firebase.js";

const args = process.argv.slice(2);
const schreiben = args.includes("--schreiben");
const weg = args.includes("--weg");
const [clientId, bis] = args.filter((a) => !a.startsWith("--"));
const datumOk = typeof bis === "string" && bis.length === 10 && !Number.isNaN(Date.parse(`${bis}T00:00:00Z`));
if (!clientId || (!weg && !datumOk)) {
  console.error("Aufruf: node scripts/testphase-setzen.mjs <clientId> <JJJJ-MM-TT> [--schreiben]   oder   <clientId> --weg");
  process.exit(2);
}

const ref = admin.firestore().collection("clients").doc(clientId).collection("settings").doc("billing");
const snap = await ref.get();
if (!snap.exists) { console.error(`Kein settings/billing fuer ${clientId}. Nichts geaendert.`); process.exit(1); }
const jetzt = snap.data().kolleginnenTestphase || null;
console.log(`${clientId}: Testphase bisher: ${jetzt ? JSON.stringify(jetzt) : "keine"}`);

if (weg) {
  if (!jetzt) { console.log("Nichts zu entfernen."); process.exit(0); }
  await ref.update({ kolleginnenTestphase: admin.firestore.FieldValue.delete() });
  console.log("Entfernt.");
  process.exit(0);
}
const neu = { bis, eingetragenAm: new Date().toISOString(), quelle: "testphase-setzen" };
if (!schreiben) { console.log(`Wuerde eintragen: ${JSON.stringify(neu)}  (mit --schreiben wirklich)`); process.exit(0); }
await ref.update({ kolleginnenTestphase: neu });
console.log(`Eingetragen: ${JSON.stringify(neu)}`);
process.exit(0);
