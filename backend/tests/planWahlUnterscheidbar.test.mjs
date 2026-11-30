// Planwahl bei /tools/plan-ki (Live 29.11.2026): drei Kassen-HKPs desselben Tages hiessen alle
// "Heil- und Kostenplan vom 29.11.". Jeder Punkt der Auswahl ist jetzt fuer sich erkennbar; was die Punkte trennt
// (Versorgung, Uhrzeit, Betrag), kommt aus den Plandaten.
import test from "node:test";
import assert from "node:assert/strict";

process.env.PLANR_HKP_KEY = "k";
process.env.PLANR_URL = "http://127.0.0.1:9";

const { planSaetze, planSprache, _setzen } = await import("../src/hkp/planSprache.js");
const NAMEN = { hkp: "Heil- und Kostenplan", "privat-par": "Parodontologie privat" };
// Ortszeit des Testlaufs: Datum und Uhrzeit stimmen in jeder Zeitzone.
const hkp = (id, stunde, minute, versorgungText, eigenanteil) => ({
  modul: "hkp", nummer: id, patient: "Hugo Dreiplan", betrag: eigenanteil, status: "wartet_auf_freigabe",
  geaendert: new Date(2026, 10, 29, stunde, minute).toISOString(), inhalt: true, hkp: { versorgungText },
});

test("verschiedene Plaene bleiben, wie sie sind", () => {
  const s = planSaetze([hkp("a", 19, 9, "Krone 16", 193.18), { modul: "privat-par", nummer: "PAR-2026-0007", geaendert: new Date(2026, 10, 17, 10, 0).toISOString(), betrag: 900 }], NAMEN);
  assert.deepEqual(s, ["Heil- und Kostenplan vom 29.11.", "Parodontologie privat PAR-2026-0007 vom 17.11."]);
});

test("gleichlautende Plaene: die Versorgung trennt sie", () => {
  const s = planSaetze([hkp("a", 19, 9, "Krone 16", 193.18), hkp("b", 20, 12, "Brücke 45–47", 800)], NAMEN);
  assert.deepEqual(s, ["Heil- und Kostenplan vom 29.11., Krone 16", "Heil- und Kostenplan vom 29.11., Brücke 45–47"]);
});

test("gleiche Versorgung: die Uhrzeit trennt sie; nur die gleichlautenden bekommen den Zusatz", () => {
  const s = planSaetze([hkp("a", 19, 9, "Krone 16", 193.18), hkp("b", 20, 12, "Krone 16", 193.18), hkp("c", 20, 20, "Brücke 45–47", 800)], NAMEN);
  assert.deepEqual(s, [
    "Heil- und Kostenplan vom 29.11., Krone 16, 19:09 Uhr",
    "Heil- und Kostenplan vom 29.11., Krone 16, 20:12 Uhr",
    "Heil- und Kostenplan vom 29.11., Brücke 45–47",
  ]);
});

test("gleiche Versorgung und Uhrzeit: der Betrag trennt sie", () => {
  const s = planSaetze([hkp("a", 19, 9, "Krone 16", 193.18), hkp("b", 19, 9, "Krone 16", 250)], NAMEN);
  assert.equal(new Set(s).size, 2);
  assert.match(s[0], /Krone 16, 19:09 Uhr, Eigenanteil einhundertdreiundneunzig Euro achtzehn$/);
  assert.match(s[1], /Eigenanteil zweihundertfünfzig Euro$/);
});

test("ohne Versorgungstext und ohne Betrag bleibt die Uhrzeit", () => {
  const s = planSaetze([hkp("a", 8, 5, "", 0), hkp("b", 9, 0, "", 0)], NAMEN);
  assert.deepEqual(s, ["Heil- und Kostenplan vom 29.11., 8:05 Uhr", "Heil- und Kostenplan vom 29.11., 9:00 Uhr"]);
});

test("/tools/plan-ki: drei HKPs eines Tages kommen als drei verschiedene Punkte, Betraege im Kasten in Ziffern", async () => {
  _setzen({ holen: async () => new Response(JSON.stringify({ ok: true, plaene: [] }), { status: 200, headers: { "Content-Type": "application/json" } }), zug: async () => ({ ok: true, antwort: "", schritte: [] }) });
  const liste = [["a", 18, 9], ["b", 19, 12], ["c", 19, 12]].map(([id, h, m], i) => ({
    id, status: "wartet_auf_freigabe", planJson: "{}", patient: { firstName: "Hugo", lastName: "Dreiplan" },
    summen: { eigenanteil: 193.18 + i }, aktualisiert: new Date(2026, 10, 29, h, m).toISOString(), versorgungText: "Krone 16",
  }));
  const d = { hkpListe: async () => liste, namePasst: (g, p) => (String(g).toLowerCase().includes(String(p.lastName).toLowerCase()) ? 1 : 0) };
  const r = await planSprache("zzz-mas2-planwahl", { name: "Dreiplan", text: "Was kostet das?" }, d);
  assert.equal(r.rueckfrage, "plan_wahl");
  const a = r.auswahl[0];
  assert.equal(a.feld, "plan");
  assert.equal(a.werte.length, 3);
  assert.deepEqual([...a.werte].sort(), ["hkp|a", "hkp|b", "hkp|c"]);
  assert.equal(new Set(a.punkte).size, 3, a.punkte.join(" | "));
  const zu = Object.fromEntries(a.werte.map((w, i) => [w, a.punkte[i]]));
  assert.equal(zu["hkp|a"], "Heil- und Kostenplan vom 29.11., Krone 16, 18:09 Uhr");
  assert.equal(zu["hkp|b"], "Heil- und Kostenplan vom 29.11., Krone 16, 19:12 Uhr, Eigenanteil 194,18 €");
  assert.equal(zu["hkp|c"], "Heil- und Kostenplan vom 29.11., Krone 16, 19:12 Uhr, Eigenanteil 195,18 €");
  assert.match(r.message, /Welchen Plan meinen Sie\?$/);
  assert.match(r.message, /18:09 Uhr/);
  _setzen();
});