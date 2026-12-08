// Handbuch nachschlagen + Fuehrung am richtigen PC (07.12.2026). Start: node backend/tests/handbuch.test.mjs
// Ohne Firestore: der Index kommt aus einer Attrappe, das Anlegen des Fuehrungswunsches auch.
import assert from "node:assert/strict";
process.env.HANDBUCH_HILFE_LIVE = "1";
const H = await import("../src/clara/handbuch.js");

let ok = 0;
async function t(name, fn) { await fn(); ok += 1; console.log("  ok -", name); }

const idx = {
  abschnitte: [
    { id: "lena.aufnahme", artikel: "Lena: Behandlungs-Doku", titel: "Eine Behandlung aufnehmen", bereich: "lena", stand: "code", route: [], fuehrung: [], url: "https://help.pickadoc.de/artikel/lena.html#lena.aufnahme", text: "Tippe REC, um die Aufnahme zu starten. Mit Handy-Mikro wird das Handy zum Mikrofon." },
    { id: "einstellungen.sms", artikel: "Einstellungen", titel: "SMS-Absender ändern", bereich: "einstellungen", stand: "code", route: [], fuehrung: ["sms.senderName.change"], url: "https://help.pickadoc.de/artikel/einstellungen.html#einstellungen.sms", text: "Der Absendername der SMS darf höchstens 11 Zeichen haben." },
    { id: "marie.urlaub", artikel: "Marie: Dienstplan", titel: "Urlaub beantragen", bereich: "marie", stand: "ungeprueft", route: [], fuehrung: [], url: "u", text: "Urlaub beantragst du unter Meine." },
  ],
  fuehrungen: [
    { id: "sms.senderName.change", titel: "SMS-Absender ändern", wo: "Einstellungen › Benachrichtigungen", stichworte: ["sms absender"], schritte: [{ titel: "Öffnen", text: "Einstellungen öffnen" }, { titel: "Ändern", text: "Absender eintragen" }], url: "https://help.pickadoc.de/fuehrung.html?id=sms.senderName.change" },
  ],
};
H.indexSetzen(idx);
const I = await H.indexLaden();

await t("findet den passenden Abschnitt", async () => {
  const r = H.nachschlagen(I, "Wie nehme ich eine Behandlung bei Lena auf?");
  assert.equal(r.status, "ok");
  assert.match(r.context, /REC/);
  assert.equal(r.card.items[0].href, idx.abschnitte[0].url);
});
await t("bietet die Führung an, wenn eine dazugehört", async () => {
  const r = H.nachschlagen(I, "Wie ändere ich den SMS Absender?");
  assert.equal(r.fuehrung.id, "sms.senderName.change");
  assert.match(r.context, /aktion zeigen/);
});
await t("sagt ehrlich, wenn nichts passt", async () => {
  const r = H.nachschlagen(I, "Wie backe ich einen Kuchen?");
  assert.equal(r.status, "nichts");
  assert.match(r.context, /nichts/);
});
await t("ungeprüfte Abschnitte sind als ungeprüft markiert", async () => {
  const r = H.nachschlagen(I, "Urlaub beantragen");
  assert.match(r.context, /ungeprueft/);
});
await t("ohne bekannten Sprecher wird kein PC angesteuert", async () => {
  let angelegt = 0;
  const r = await H.zeigen(I, { clientId: "c1", userId: "", fuehrungId: "sms.senderName.change" }, { anlegen: async () => { angelegt += 1; return "x"; } });
  assert.equal(angelegt, 0);
  assert.equal(r.status, "nur_handy");
  assert.equal(r.card.items.length, 3);
});
await t("mit Sprecher geht der Wunsch nur an diesen Nutzer und läuft ab", async () => {
  let doc = null;
  const r = await H.zeigen(I, { clientId: "c1", userId: "u7", fuehrungId: "sms.senderName.change" }, { anlegen: async (cid, d) => { doc = { cid, ...d }; return "w1"; } }, 1000);
  assert.equal(r.status, "ok");
  assert.equal(doc.userId, "u7");
  assert.equal(doc.status, "offen");
  assert.equal(doc.gueltigBisMs, 1000 + H.FUEHRUNG_GUELTIG_MS);
});
await t("unbekannte Führung wird abgelehnt", async () => {
  const r = await H.zeigen(I, { clientId: "c1", userId: "u7", fuehrungId: "gibtsnicht" }, { anlegen: async () => "x" });
  assert.equal(r.status, "fehler");
});
await t("echter Index: typische Fragen treffen", async () => {
  const { readFile } = await import("node:fs/promises");
  let echt;
  try { echt = JSON.parse(await readFile("F:/pickadoc-live-base-main/help/handbuch-index.json", "utf8")); } catch { console.log("    (echter Index fehlt, übersprungen)"); return; }
  H.indexSetzen(echt);
  const E = await H.indexLaden();
  const faelle = [
    ["Wie ändere ich den Absender der SMS?", /sms|absender/i],
    ["Wie trage ich Urlaub bei Marie ein?", /urlaub|abwesen/i],
    ["Was kostet Sophie?", /preis|kost|sophie/i],
    ["Wie kopple ich ein iPad?", /koppl|ipad|ger/i],
    ["Warum ist PlanR HKP anlegen grau?", /hkp|planr/i],
  ];
  for (const [f, muster] of faelle) {
    const r = H.nachschlagen(E, f);
    console.log(`    ${f} -> ${r.card?.title || r.status}`);
    assert.equal(r.status, "ok", f);
    assert.match(`${r.card.title} ${r.context.slice(0, 600)}`, muster, f);
  }
});
await t("ohne veröffentlichte Hilfe: kein PC, keine Links, Schritte aufs Handy", async () => {
  H.indexSetzen(idx);
  const I2 = await H.indexLaden();
  const r = H.nachschlagen(I2, "Wie ändere ich den SMS Absender?", { live: false });
  assert.doesNotMatch(r.context, /aktion zeigen/);
  assert.match(r.context, /NICHT/);
  assert.ok(r.card.items.every((x) => !x.href));
  let angelegt = 0;
  const z = await H.zeigen(I2, { clientId: "c1", userId: "u7", fuehrungId: "sms.senderName.change" }, { anlegen: async () => { angelegt += 1; return "x"; } }, Date.now(), false);
  assert.equal(angelegt, 0);
  assert.equal(z.status, "nur_handy");
});
await t("PIN je Fenster: genau dieser Bildschirm, Verhörer fallen auf, ohne Schalter wie bisher", async () => {
  H.indexSetzen(idx);
  const I3 = await H.indexLaden();
  assert.equal(H.pinLesen("47 11"), "4711");
  assert.equal(H.pinLesen("vier sieben eins eins"), "4711");
  assert.equal(H.pinLesen("471"), "");
  assert.equal(H.pinLesen("0711"), "");
  const docs = [];
  const deps = {
    anlegen: async (cid, d) => { docs.push(d); return "w1"; },
    geraetZuPin: async (cid, pin) => (cid === "c1" && pin === "4711" ? { id: "g9", name: "Empfang" } : null),
  };
  const z = await H.zeigen(I3, { clientId: "c1", userId: "u7", sprecherName: "Michael", fuehrungId: "sms.senderName.change", pin: "47 11" }, deps, 1000, true, true);
  assert.equal(z.status, "ok");
  assert.equal(docs[0].geraetId, "g9");
  assert.match(z.sagen, /Empfang.*4711/);
  const fremd = await H.zeigen(I3, { clientId: "c2", userId: "u7", fuehrungId: "sms.senderName.change", pin: "4711" }, deps, 1000, true, true);
  assert.equal(fremd.status, "pin_unbekannt");
  const unklar = await H.zeigen(I3, { clientId: "c1", userId: "u7", fuehrungId: "sms.senderName.change", pin: "47" }, deps, 1000, true, true);
  assert.equal(unklar.status, "pin_unklar");
  assert.equal(docs.length, 1);
  const aus = await H.zeigen(I3, { clientId: "c1", userId: "u7", fuehrungId: "sms.senderName.change", pin: "4711" }, deps, 1000, true, false);
  assert.equal(aus.status, "ok");
  assert.equal(docs[1].geraetId, undefined);
});
console.log(`handbuch: ${ok} ok`);
