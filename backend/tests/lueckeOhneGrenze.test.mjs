// Lueckenfuellen ohne feste Grenze, einzelne Luecke wie der Zeitraum, Absender = Praxisnummer (Michael 10.12.2026).
import test from "node:test";
import assert from "node:assert/strict";
import { kandidatenFuerLisa, vorschauKarte } from "../src/clara/lueckeDelegieren.js";
import { lueckenErgaenzen, zeitraumBericht, liveAnsicht } from "../src/clara/zeitraumFuellen.js";
import { zielPfad } from "../src/routes/lisaV8Proxy.js";
import { absenderFuer } from "../src/lisa/outbound.js";

const gruppe = (n) => [{ besuchsgrund: "PZR", visitMotiveId: "g1", patienten: Array.from({ length: n }, (_, i) => ({ patientId: `p${i}`, name: `P ${i}`, telefon: "0170", overdueDays: i })) }];

test("keine feste Grenze: alle passenden kommen in die Liste, aelteste zuerst", () => {
  const k = kandidatenFuerLisa(gruppe(35));
  assert.equal(k.length, 35);
  assert.equal(k[0].patientId, "p34");
});

test("Flipscreen-Vorschau nennt die Gesamtzahl", () => {
  const k = kandidatenFuerLisa(gruppe(30));
  const karte = vorschauKarte("morgen 10:15", k);
  assert.equal(karte.items.length, 12);
  assert.match(karte.footer, /18 weitere, insgesamt 30/);
});

test("einzelne Luecke: nach einer Buchung kommt nur der Rest derselben Luecke dazu", () => {
  const start = Date.UTC(2026, 11, 11, 9, 15);
  const z = { einzeln: true, calendarId: "k1", fenster: { startMs: start, endMs: start + 60 * 60_000 }, luecken: [{ calendarId: "k1", startMs: start, endMs: start + 3_600_000, status: "zu" }] };
  const n = lueckenErgaenzen(z, [
    { calendarId: "k1", startMs: start + 30 * 60_000, status: "offen" }, // Rest derselben Luecke
    { calendarId: "k1", startMs: start + 4 * 3_600_000, status: "offen" }, // andere Luecke am Tag
    { calendarId: "k2", startMs: start + 30 * 60_000, status: "offen" }, // anderer Kalender
  ]);
  assert.equal(n, 1);
});

test("einzelne Luecke: Bericht und Live-Titel sprechen von der Luecke", () => {
  const start = Date.UTC(2026, 11, 11, 9, 15);
  const z = { id: "z1", einzeln: true, von: "2026-12-11", bis: "2026-12-11", status: "laeuft", angerufen: ["a", "b"], luecken: [{ calendarId: "k1", startMs: start, endMs: start + 1, status: "offen" }] };
  assert.match(zeitraumBericht(z), /^Zur Lücke .*Lisa ruft gerade an\. .*Angerufen hat Lisa 2 Patienten\./);
  assert.match(liveAnsicht(z, null).zeitraum.titel, /^Lücke füllen /);
});

test("Weiterleitung laesst die Vorschau bei Lisa zu (vorher 404)", () => {
  assert.equal(zielPfad("POST", "/anruf/vorschau"), "/anruf/vorschau");
  assert.equal(zielPfad("GET", "/anruf/vorschau"), "/anruf/vorschau"); // GET /anruf/<id> bleibt wie bisher
  assert.equal(zielPfad("POST", "/anruf/xyz/auflegen"), "");
});

test("Absender: die Praxisnummer zuerst, dann LISA_FROM_DID, dann der Agent", () => {
  assert.equal(absenderFuer({ praxisTelefon: "0211 30293029", festeNummer: "+4921186942833" }), "+4921130293029");
  assert.equal(absenderFuer({ festeNummer: "+4921186942833", agentNummer: "+49211999" }), "+4921186942833");
  assert.equal(absenderFuer({}), "");
});
