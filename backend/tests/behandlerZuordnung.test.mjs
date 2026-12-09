// Fuer wen war der Anruf? (Michael 09.12.2026: "Zuordnung anhand der Telefonnummer".) Ohne Netz.
//
// Aufruf: node backend/tests/behandlerZuordnung.test.mjs

import { namensteile, genannterKalender, kalenderAusTerminen, zuordnen, fuerWen, behandlerErgaenzen } from "../src/brain/behandlerZuordnung.js";

let ok = 0;
let fail = 0;
function check(name, cond, info = "") {
  if (cond) { ok++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FEHL ${name} ${info}`); }
}

const KAL = [
  { id: "kP", name: "Dr. Michael Petsas" },
  { id: "kT", name: "Dr. Theodosios Patrikis, M.Sc." },
  { id: "kH", name: "Prophylaxe" },
];
const JETZT = Date.parse("2026-12-09T13:00:00Z");
const TAG = 86_400_000;

check("Namensteile ohne Titel", JSON.stringify(namensteile("Dr. Theodosios Patrikis, M.Sc.")) === JSON.stringify(["theodosios", "patrikis"]));
check("genannt: 'Doktor Petsas'", genannterKalender("Sie fragt, ob Doktor Petsas die Unterlagen hat", KAL)?.id === "kP");
check("genannt: 'Dr. Patrikis'", genannterKalender("Rückruf von Dr. Patrikis gewünscht", KAL)?.id === "kT");
check("genannt: 'Frau Doktor ...' nicht verwechselt", genannterKalender("bei Doktor Theodosios Patrikis", KAL)?.id === "kT");
check("ohne Titel zählt der Name nicht (Patient heißt so)", genannterKalender("Herr Petsas ruft wegen Rechnung an", KAL) === null);
check("zwei Ärzte genannt: offen", genannterKalender("Dr. Petsas oder Dr. Patrikis", KAL) === null);

const t = [
  { startMs: JETZT - 30 * TAG, calendarId: "kT" },
  { startMs: JETZT + 5 * TAG, calendarId: "kP" },
  { startMs: JETZT + 40 * TAG, calendarId: "kT" },
];
check("nächster künftiger Termin zählt", kalenderAusTerminen(t, JETZT) === "kP");
check("ohne künftigen: der letzte", kalenderAusTerminen([{ startMs: JETZT - 2 * TAG, calendarId: "kT" }, { startMs: JETZT - 90 * TAG, calendarId: "kP" }], JETZT) === "kT");
check("keine Termine: leer", kalenderAusTerminen([], JETZT) === "");

const termineVon = new Map([["p1", [{ startMs: JETZT + TAG, calendarId: "kT" }]], ["p2", [{ startMs: JETZT - TAG, calendarId: "kP" }]], ["p3", []]]);
check("Patient am Fall -> sein Behandler", JSON.stringify(zuordnen({ kurz: "Rückruf erbeten" }, { kalender: KAL, patientenIds: ["p1"], termineVon, nowMs: JETZT })) === JSON.stringify({ calendarId: "kT", weg: "patient" }));
check("über die Nummer gefunden -> weg 'nummer'", zuordnen({ kurz: "" }, { kalender: KAL, patientenIds: ["p2"], termineVon, ueberNummer: true, nowMs: JETZT }).weg === "nummer");
check("genannt schlägt Patient", zuordnen({ kurz: "möchte Dr. Petsas sprechen" }, { kalender: KAL, patientenIds: ["p1"], termineVon, nowMs: JETZT }).calendarId === "kP");
check("zwei Akten, zwei Behandler: Praxis", zuordnen({ kurz: "" }, { kalender: KAL, patientenIds: ["p1", "p2"], termineVon, nowMs: JETZT }).calendarId === "");
check("zwei Akten, ein Behandler bekannt, einer ohne Termine: eindeutig", zuordnen({ kurz: "" }, { kalender: KAL, patientenIds: ["p1", "p3"], termineVon, nowMs: JETZT }).calendarId === "kT");
check("Patient ohne Termine: Praxis", zuordnen({ kurz: "" }, { kalender: KAL, patientenIds: ["p3"], termineVon, nowMs: JETZT }).calendarId === "");
check("unbekannter Kalender: Praxis", zuordnen({ kurz: "" }, { kalender: KAL, patientenIds: ["x"], termineVon: new Map([["x", [{ startMs: JETZT + TAG, calendarId: "alt" }]]]), nowMs: JETZT }).calendarId === "");

check("fuerWen ich", fuerWen("kT", "kT") === "ich");
check("fuerWen kollege", fuerWen("kP", "kT") === "kollege");
check("fuerWen praxis", fuerWen("", "kT") === "praxis");
check("Sprecher unbekannt: praxis", fuerWen("kP", "") === "praxis");

// Ganze Liste mit gespielter Kartei und Terminen
const zeilen = [
  { id: "a", bereich: "patient", kurz: "Bitte um Rückruf", patientId: "", telefon: "+49 176 111" },
  { id: "b", bereich: "patient", kurz: "Frage an Dr. Patrikis", patientId: "", telefon: null },
  { id: "c", bereich: "patient", kurz: "Termin verschieben", patientId: "p2", telefon: null },
  { id: "d", bereich: "patient", kurz: "Unbekannte Nummer", patientId: "", telefon: "0999 999" },
  { id: "e", bereich: "rechnung", kurz: "Laborrechnung", patientId: "", telefon: null },
];
const gefragt = [];
const r = await behandlerErgaenzen("cid", [zeilen], {
  booking: { locationId: "L", calendars: KAL },
  eigenerKalender: "kT",
  nummerSuche: async (_c, tel) => (tel.includes("176") ? ["p1"] : []),
  laden: async (_c, _l, ids) => { gefragt.push(...ids); return new Map(ids.map((id) => [id, termineVon.get(id) || []])); },
  nowMs: JETZT,
});
const je = Object.fromEntries(r[0].map((z) => [z.id, z]));
check("Nummer -> Kartei -> Patrikis: 'ich'", je.a.fuerWen === "ich" && je.a.zuordnung === "nummer" && je.a.behandler === "Dr. Theodosios Patrikis, M.Sc.", JSON.stringify(je.a));
check("genannt: 'ich'", je.b.fuerWen === "ich" && je.b.zuordnung === "genannt");
check("Patient von Petsas: 'kollege'", je.c.fuerWen === "kollege" && je.c.behandler === "Dr. Michael Petsas");
check("unbekannte Nummer: 'praxis'", je.d.fuerWen === "praxis" && je.d.behandler === null);
check("keine Patientenzeile: unverändert", je.e.fuerWen === undefined && je.e === zeilen[4]);
check("Eingabe nicht verändert", zeilen[0].fuerWen === undefined);
check("Termine nur einmal je Patient geladen", JSON.stringify(gefragt.sort()) === JSON.stringify(["p1", "p2"]));
check("ohne Kalender: null (Liste bleibt wie bisher)", (await behandlerErgaenzen("cid", [zeilen], { booking: { locationId: "L", calendars: [] } })) === null);
check("Fehler beim Laden: null", (await behandlerErgaenzen("cid", [zeilen], { booking: { locationId: "L", calendars: KAL }, laden: async () => { throw new Error("weg"); }, nummerSuche: async () => ["p1"] })) === null);

console.log(`\n${ok} ok, ${fail} FEHL`);
process.exit(fail ? 1 : 0);
