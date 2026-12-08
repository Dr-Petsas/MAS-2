// Telefonnummer -> Patient (Michael 08.12.2026: "Kann Clara mir den Patienten
// nennen, wenn ich ihr die Telefonnummer sage?"). Prueft das Falten der
// Schreibweisen, die Suche im Katalog und Claras Antwortsatz. Ohne Netz.
//
// Aufruf: node backend/tests/telefonPatient.test.mjs

import { telefonZiffern, katalogNachNummer } from "../src/clara/patientCatalog.js";
import { karteiAntwort } from "../src/clara/callerLookup.js";

let ok = 0;
let fail = 0;
function check(name, cond, info = "") {
  if (cond) { ok++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FEHL ${name} ${info}`); }
}

// Schreibweisen
const gleich = ["0176 61520421", "+49 176 61520421", "0049-176-615 204 21", "+4917661520421", "4917661520421", "0176/61520421"];
for (const s of gleich) check(`falten ${s}`, telefonZiffern(s) === "017661520421", telefonZiffern(s));
check("Ausland bleibt", telefonZiffern("+43 660 1234567") === "+436601234567", telefonZiffern("+43 660 1234567"));
check("zu kurz", telefonZiffern("123") === "");
check("leer", telefonZiffern("") === "" && telefonZiffern(null) === "");

// Katalog
const entries = [
  { i: "a", f: "Anna", l: "Ackermann", p: ["017661520421"] },
  { i: "b", f: "Bernd", l: "Bauer", p: ["0221123456", "015112345678"] },
  { i: "c", f: "Clara", l: "Bauer", p: ["0221123456"] },
  { i: "d", f: "Dora", l: "Dorn" },
];
check("Handy genau", JSON.stringify(katalogNachNummer(entries, "+49 176 615 204 21")) === '["a"]');
check("Festnetz Familie", JSON.stringify(katalogNachNummer(entries, "0221 123456")) === '["b","c"]');
check("zweite Nummer", JSON.stringify(katalogNachNummer(entries, "0151 12345678")) === '["b"]');
check("unbekannt", katalogNachNummer(entries, "0170 9999999").length === 0);
check("Vorwahl anders, Ende gleich", JSON.stringify(katalogNachNummer(entries, "+49 176 61520421")) === '["a"]');

// Antwortsatz
const eine = karteiAntwort("+4917661520421", [{ id: "a", firstName: "Anna", lastName: "Ackermann", birthDate: "1971-05-03" }]);
check("ein Patient", eine.message.startsWith("Die Nummer gehört zu Anna Ackermann, Jahrgang 1971.") && eine.found, eine.message);
const zwei = karteiAntwort("+49221123456", [{ firstName: "Bernd", lastName: "Bauer" }, { firstName: "Clara", lastName: "Bauer" }]);
check("zwei Patienten", zwei.message.includes("bei 2 Patienten") && zwei.message.includes("Clara Bauer"), zwei.message);
const buch = karteiAntwort("+49301234567", [], [], { name: "Dentallabor Nord", category: "Labor" });
check("Adressbuch", buch.message.includes("Dentallabor Nord") && buch.found, buch.message);
const keiner = karteiAntwort("+49301234567", [], [], null);
check("niemand", !keiner.found && keiner.message.includes("weder in der Patientenkartei"), keiner.message);
const anruf = karteiAntwort("+4917661520421", [{ firstName: "Anna", lastName: "Ackermann" }],
  [{ kind: "event", ts: Date.parse("2026-12-08T10:00:00Z"), channel: "bianca_call", summary: "Rueckruf erbeten" }]);
check("Patient plus Anruf", anruf.message.includes("Anna Ackermann") && anruf.message.includes("hat hier angerufen"), anruf.message);

console.log(`\n${ok}/${ok + fail}`);
process.exit(fail ? 1 : 0);
