// Begruessung der Clara V8: Vorname und Vorstellung (07.12.2026). Start: node backend/tests/begruessung.test.mjs
// Ohne Firestore: alle Zugriffe ueber eine Attrappe.
import assert from "node:assert/strict";
const { vornameAus, vorstellungText, begruessungFuer, vorstellungGesagt, VORSTELLEN_MAX } = await import("../src/clara/begruessung.js");

let ok = 0;
async function t(name, fn) { await fn(); ok += 1; console.log("  ok -", name); }

function attrappe({ op = { name: "Dr. Eva Thaler", userId: "u1", deviceId: "g1" }, vorname = "Eva", zaehler = 0, team = { clara: true, bianca: true, vera: true }, zahn = true } = {}) {
  const welt = { zaehler, gezaehlt: 0 };
  return {
    welt,
    operator: async () => op,
    nutzer: async (cid, uid) => (uid === "u1" ? { firstName: vorname } : null),
    geraet: async (cid, id) => (id === "g1" ? { id, claraVorstellungen: welt.zaehler } : null),
    geraetZaehlen: async () => { welt.zaehler += 1; welt.gezaehlt += 1; },
    stand: async () => ({ team, praxisart: zahn ? { zahn: true } : { zahn: false, name: "Dermatologie" } }),
    rufname: async () => "Clara",
  };
}

await t("Vorname: nur aus dem Nutzerdokument, nur Buchstaben; sonst leer", async () => {
  assert.equal(vornameAus({ firstName: " Eva " }), "Eva");
  assert.equal(vornameAus({ firstName: "Anna-Lena" }), "Anna-Lena");
  assert.equal(vornameAus({ firstName: "Jürgen" }), "Jürgen");
  assert.equal(vornameAus({ firstName: "Eva 2" }), "");
  assert.equal(vornameAus({ firstName: "x".repeat(31) }), "");
  assert.equal(vornameAus({}), "");
  assert.equal(vornameAus(null), "");
});

await t("Vorstellung: Vorname, was Clara immer kann, dazu nur gebuchte Kolleginnen, Du-Form", async () => {
  const text = vorstellungText({ vorname: "Eva", team: { clara: true, bianca: true, lisa: true, vera: true } });
  assert.ok(text.startsWith("Hallo Eva, ich bin Clara."), text);
  assert.ok(text.includes("Termine") && text.includes("Bianca") && text.includes("Lisa"), text);
  for (const fehlt of ["Nadine", "Sophie", "Lena", "Marie", "Julia", "Vera", "Diana", "Chef"]) assert.ok(!text.includes(fehlt), fehlt);
  assert.ok(!/\b(Sie|Ihnen|Ihre?)\b/.test(text), "gesiezt: " + text);
  assert.ok(text.endsWith("Womit fangen wir an?"));
});

await t("Vorstellung: ohne Vornamen keine Anrede; Sophie nur in der Zahnarztpraxis; eigener Rufname", async () => {
  assert.ok(vorstellungText({ team: {} }).startsWith("Hallo, ich bin Clara."));
  assert.ok(vorstellungText({ team: { sophie: true }, zahn: true }).includes("Sophie"));
  assert.ok(!vorstellungText({ team: { sophie: true }, zahn: false }).includes("Sophie"));
  assert.ok(vorstellungText({ rufname: "Eva", vorname: "Tom", team: {} }).startsWith("Hallo Tom, ich bin Eva."));
});

await t(`Die ersten ${VORSTELLEN_MAX} Gespräche am gekoppelten Handy: Vorstellung, danach nur noch der Vorname`, async () => {
  const d = attrappe();
  let b = await begruessungFuer("p", d);
  assert.equal(b.vorstellen, true); assert.equal(b.nummer, 1); assert.equal(b.vorname, "Eva"); assert.ok(b.text.includes("Bianca"));
  await vorstellungGesagt("p", d);
  b = await begruessungFuer("p", d);
  assert.equal(b.vorstellen, true); assert.equal(b.nummer, 2);
  await vorstellungGesagt("p", d);
  b = await begruessungFuer("p", d);
  assert.deepEqual(b, { ok: true, vorname: "Eva", vorstellen: false, text: "" });
  assert.equal(d.welt.gezaehlt, 2);
});

await t("Nicht gesprochen heißt nicht gezählt: ohne 'gesagt' bleibt die Vorstellung fällig", async () => {
  const d = attrappe();
  await begruessungFuer("p", d);
  await begruessungFuer("p", d);
  assert.equal((await begruessungFuer("p", d)).nummer, 1);
});

await t("Ohne gekoppeltes Handy oder ohne bekannten Sprecher: keine Vorstellung, nichts gezählt", async () => {
  const ohneGeraet = attrappe({ op: { name: "Empfang", userId: "u1" } });
  assert.deepEqual(await begruessungFuer("p", ohneGeraet), { ok: true, vorname: "Eva", vorstellen: false, text: "" });
  assert.deepEqual(await vorstellungGesagt("p", ohneGeraet), { ok: true, gezaehlt: false });
  const niemand = attrappe({ op: null });
  assert.deepEqual(await begruessungFuer("p", niemand), { ok: true, vorname: "", vorstellen: false, text: "" });
});

await t("Handy ohne verknüpften Pickadoc-Nutzer: Vorstellung ohne Vornamen, aus dem Anzeigenamen wird nichts geraten", async () => {
  const b = await begruessungFuer("p", attrappe({ op: { name: "Dr. Eva Thaler", deviceId: "g1" } }));
  assert.equal(b.vorname, ""); assert.equal(b.vorstellen, true); assert.ok(b.text.startsWith("Hallo, ich bin Clara."));
});

await t("Fällt ein Zugriff aus, scheitert die Begrüßung nicht", async () => {
  const d = attrappe();
  d.stand = async () => { throw new Error("weg"); };
  assert.deepEqual(await begruessungFuer("p", d), { ok: true, vorname: "Eva", vorstellen: false, text: "" });
  d.operator = async () => { throw new Error("weg"); };
  assert.deepEqual(await begruessungFuer("p", d), { ok: true, vorname: "", vorstellen: false, text: "" });
});

await t("Hautarztpraxis mit Clara und Bianca: der Wortlaut", async () => {
  const text = vorstellungText({ vorname: "Ralf", team: { clara: true, bianca: true, vera: true }, zahn: false });
  console.log("     " + text);
  assert.ok(!text.includes("Zahn") && !text.includes("Heil- und Kostenpl"));
});

console.log(`begruessung: ${ok} ok`);
