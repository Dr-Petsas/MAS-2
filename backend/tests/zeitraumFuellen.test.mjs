// Kalender fuellen ueber Clara und Lisa (Michael 07.12.2026): reine Regeln. node tests/zeitraumFuellen.test.mjs
import assert from "node:assert/strict";
import {
  aktionUebernehmen, alternativenFuer, liveAnsicht, lueckenAus, lueckenErgaenzen, tageVon, naechsteLuecke, poolFuerRunde, zeitraumBericht, zeitraumPruefen, zeitraumVorschau,
} from "../src/clara/zeitraumFuellen.js";

let n = 0;
const t = (name, fn) => { fn(); n += 1; console.log(`OK   ${name}`); };
const ms = (iso) => Date.parse(iso);

t("Zeitraum: hoechstens 14 Tage, nicht rueckwaerts, Vergangenheit ab heute", () => {
  assert.deepEqual(zeitraumPruefen("2026-12-09", "2026-12-12", "2026-12-07", 14), { von: "2026-12-09", bis: "2026-12-12", tage: 4 });
  assert.match(zeitraumPruefen("2026-12-09", "2026-12-30", "2026-12-07", 14).fehler, /höchstens 14 Tage/);
  assert.match(zeitraumPruefen("2026-12-12", "2026-12-09", "2026-12-07", 14).fehler, /vor dem Anfang/);
  assert.equal(zeitraumPruefen("2026-12-01", "2026-12-08", "2026-12-07", 14).von, "2026-12-07");
  assert.deepEqual(zeitraumPruefen("", "", "2026-12-07", 14), { von: "2026-12-07", bis: "2026-12-07", tage: 1 });
});

const gaps = [
  { date: "2026-12-10", startMin: 600, endMin: 645, minutes: 45, calendarId: "k1", calendarName: "Dr. X" },
  { date: "2026-12-09", startMin: 540, endMin: 570, minutes: 30, calendarId: "k1", calendarName: "Dr. X" },
  { date: "2026-12-09", startMin: 840, endMin: 900, minutes: 60, calendarId: "k2", calendarName: "Dr. Y" },
  { date: "2026-12-20", startMin: 540, endMin: 600, minutes: 60, calendarId: "k1" },
];

t("Luecken: nur im Zeitraum, frueheste zuerst, Berliner Zeit", () => {
  const L = lueckenAus(gaps, { von: "2026-12-09", bis: "2026-12-12" });
  assert.deepEqual(L.map((l) => `${l.date} ${l.startMin}`), ["2026-12-09 540", "2026-12-09 840", "2026-12-10 600"]);
  assert.equal(new Date(L[0].startMs).toISOString(), "2026-12-09T08:00:00.000Z");
  assert.equal(L[0].endMs - L[0].startMs, 30 * 60000);
});

t("Naechste Luecke: frueheste offene; zu kurzfristige werden abgeschlossen", () => {
  const L = lueckenAus(gaps, { von: "2026-12-09", bis: "2026-12-12" });
  assert.equal(naechsteLuecke(L, ms("2026-12-08T10:00:00Z")).startMin, 540);
  assert.equal(naechsteLuecke(L, ms("2026-12-09T07:45:00Z")).startMin, 840);
  assert.equal(L[0].status, "zu_kurzfristig");
});

t("Pool: ohne Angerufene und Laufende; frueher Angerufene hinten; am laengsten nicht da zuerst", () => {
  const k = [
    { patientId: "a", name: "A", overdueDays: 100 }, { patientId: "b", name: "B", overdueDays: 900 },
    { patientId: "c", name: "C", overdueDays: 500 }, { patientId: "d", name: "D", overdueDays: 50 }, { patientId: "e", name: "E", overdueDays: 700 },
  ];
  const pool = poolFuerRunde(k, { angerufen: ["e"], belegt: ["d"], frueher: ["b"] });
  assert.deepEqual(pool.map((p) => p.patientId), ["c", "a", "b"]);
  assert.equal(poolFuerRunde(k, {}, 2).length, 2);
});

t("Alternativen: nur offene, spaetere oder fruehere Luecken desselben Kalenders, nicht die eigene", () => {
  const L = lueckenAus(gaps, { von: "2026-12-09", bis: "2026-12-12" });
  const alt = alternativenFuer(L, L[0], ms("2026-12-08T10:00:00Z"));
  assert.deepEqual(alt, [{ startMs: L[2].startMs, endMs: L[2].endMs }]);
  L[2].status = "zu";
  assert.deepEqual(alternativenFuer(L, L[0], ms("2026-12-08T10:00:00Z")), []);
});

t("Aktion uebernehmen: Angerufene gemerkt; Zusage schliesst die Luecke; anderer Tag in offener Luecke schliesst diese", () => {
  const L = lueckenAus(gaps, { von: "2026-12-09", bis: "2026-12-12" });
  const z = { luecken: L, angerufen: ["x"], andereTage: [] };
  const laufend = {
    status: "laeuft", startMs: L[0].startMs, calendarId: "k1", patienten: [
      { patientId: "a", name: "Anna", status: "nicht_erreicht" },
      { patientId: "b", name: "Bernd", grundName: "Kontrolle", status: "termin_anders", hinweis: "Termin an anderem Tag gebucht: 10.12.2026 um 10:00 Uhr." },
      { patientId: "c", name: "Carla", status: "termin_anders", hinweis: "Termin an anderem Tag gebucht: 15.01.2027 um 08:00 Uhr." },
      { patientId: "d", name: "Dora", status: "wartet" },
    ],
  };
  assert.equal(aktionUebernehmen(z, laufend, ms("2026-12-08T10:00:00Z")), false);
  assert.deepEqual(z.angerufen.sort(), ["a", "b", "c", "x"]);
  assert.equal(L[2].status, "zu");
  assert.equal(L[2].wer, "Bernd");
  assert.equal(z.andereTage.length, 1);
  assert.equal(z.andereTage[0].name, "Carla");
  const fertig = { ...laufend, status: "gefuellt", patienten: [...laufend.patienten.slice(0, 3), { patientId: "d", name: "Dora", grundName: "PZR", status: "termin" }] };
  assert.equal(aktionUebernehmen(z, fertig, ms("2026-12-08T10:00:00Z")), true);
  assert.equal(L[0].status, "zu");
  assert.equal(L[0].wer, "Dora");
  assert.equal(z.andereTage.length, 1, "Carla nicht doppelt");
});

t("Aktion uebernehmen: niemand gefunden und zu kurzfristig -> Luecke bleibt mit Grund offen; gestoppt stoppt den Zeitraum", () => {
  const L = lueckenAus(gaps, { von: "2026-12-09", bis: "2026-12-12" });
  const z = { luecken: L, angerufen: [], status: "laeuft" };
  aktionUebernehmen(z, { status: "niemand", startMs: L[0].startMs, calendarId: "k1", patienten: [] }, ms("2026-12-09T07:50:00Z"));
  assert.equal(L[0].status, "zu_kurzfristig");
  aktionUebernehmen(z, { status: "gestoppt", startMs: L[1].startMs, calendarId: "k2", patienten: [] }, ms("2026-12-08T07:50:00Z"));
  assert.equal(z.status, "gestoppt");
});

t("Bericht: zu, wer kommt, anderer Tag, offen mit Grund, Zahl der Anrufe", () => {
  const L = lueckenAus(gaps, { von: "2026-12-09", bis: "2026-12-12" });
  L[0].status = "zu"; L[0].wer = "Dora";
  L[1].status = "pool_leer";
  L[2].status = "zu_kurzfristig";
  const b = zeitraumBericht({ von: "2026-12-09", bis: "2026-12-12", luecken: L, angerufen: ["a", "b"], andereTage: [{ name: "Carla", ms: ms("2027-01-15T07:00:00Z") }], status: "fertig" });
  assert.match(b, /^Zum Zeitraum 9\.12\. bis 12\.12\.: 1 von 3 Lücken sind zu\./);
  assert.match(b, /Es kommt Dora am Mittwoch, 9\.12\. um 09:00 Uhr\./);
  assert.match(b, /Einen anderen Termin gebucht hat Carla/);
  assert.match(b, /niemand mehr im Pool/);
  assert.match(b, /zu kurzfristig/);
  assert.match(b, /Angerufen hat Lisa 2 Patienten\./);
});

t("Vorschau: ohne Luecke / ohne Pool kein Start; sonst Thema, erste Namen, Frage", () => {
  const L = lueckenAus(gaps, { von: "2026-12-09", bis: "2026-12-12" });
  assert.equal(zeitraumVorschau({ von: "2026-12-09", bis: "2026-12-12", luecken: [], erste: null, pool: [] }).start, false);
  assert.equal(zeitraumVorschau({ von: "2026-12-09", bis: "2026-12-12", luecken: L, erste: L[0], pool: [] }).start, false);
  const v = zeitraumVorschau({ von: "2026-12-09", bis: "2026-12-12", luecken: L, erste: L[0], pool: [{ name: "A" }, { name: "B" }, { name: "C" }, { name: "D" }], thema: "Kurzfristig frei gewordener Termin." });
  assert.equal(v.start, true);
  assert.match(v.text, /3 Lücken/);
  assert.match(v.text, /Zuerst ruft sie A, B und C an/);
  assert.match(v.text, /Soll Lisa loslegen\?$/);
});

t("Live-Ansicht: Telefonliste der laufenden Runde, Luecken mit Stand, ohne Zeitraum leer", () => {
  assert.equal(liveAnsicht(null).zeitraum, null);
  const L = lueckenAus(gaps, { von: "2026-12-09", bis: "2026-12-12" });
  L[1].status = "zu"; L[1].wer = "Dora";
  const z = { id: "z1", von: "2026-12-09", bis: "2026-12-12", status: "laeuft", luecken: L, angerufen: ["a"], andereTage: [] };
  const a = { status: "laeuft", startMs: L[0].startMs, calendarId: "k1", trocken: true, patienten: [
    { name: "Anna", grundName: "PZR", status: "wird_angerufen" }, { name: "Bernd", status: "wartet" }] };
  const v = liveAnsicht(z, a).zeitraum;
  assert.equal(v.zuZahl, 1);
  assert.equal(v.luecken[0].jetzt, true);
  assert.equal(v.luecken[1].wort, "gefüllt: Dora");
  assert.deepEqual(v.aktuell.patienten.map((p) => p.wort), ["wird gerade angerufen", "wartet"]);
  assert.equal(v.aktuell.trocken, true);
  assert.equal(v.bericht, "");
  assert.match(liveAnsicht({ ...z, status: "fertig" }, null).zeitraum.bericht, /^Zum Zeitraum/);
});

t("Leerer Tag: nach einer Buchung kommt der Rest als neue Luecke dazu, Bekanntes nie doppelt", () => {
  const tag = [{ date: "2026-12-11", startMin: 540, endMin: 1020, minutes: 480, calendarId: "k1" }];
  const z = { luecken: lueckenAus(tag, { von: "2026-12-11", bis: "2026-12-11" }) };
  z.luecken[0].status = "zu"; z.luecken[0].wer = "Dora";
  const rest = lueckenAus([{ date: "2026-12-11", startMin: 570, endMin: 1020, minutes: 450, calendarId: "k1" }], { von: "2026-12-11", bis: "2026-12-11" });
  assert.equal(lueckenErgaenzen(z, rest), 1);
  assert.equal(z.luecken.length, 2);
  assert.equal(naechsteLuecke(z.luecken, ms("2026-12-10T10:00:00Z")).startMin, 570);
  assert.equal(lueckenErgaenzen(z, rest), 0, "nicht doppelt");
  z.luecken[1].status = "pool_leer";
  assert.equal(lueckenErgaenzen(z, rest), 0, "ohne Pool nicht wieder von vorn");
  assert.equal(tageVon("2026-12-08", "2026-12-11"), 4);
  assert.equal(tageVon("2026-12-11", "2026-12-11"), 1);
});

console.log(`\n${n} Tests gruen`);
