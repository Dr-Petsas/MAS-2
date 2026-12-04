// Wer bekommt Clara per QR-Code? (04.12.2026). Start: node backend/tests/kopplungRegeln.test.mjs
import assert from "node:assert/strict";
const { darfKoppeln, pruefeKopplung, claraGeraeteVon } = await import("../src/clara/kopplungRegeln.js");

let ok = 0;
function t(name, fn) { fn(); ok += 1; console.log("  ok -", name); }

const arzt = { role: "doctor" };
const g = (id, userId, apps = ["clara"]) => ({ id, userId, apps, platform: "iOS", deviceType: "phone", createdAtMs: 1 });

t("nur Admin, Superuser oder Dienstschluessel duerfen Codes erzeugen", () => {
  assert.equal(darfKoppeln({ kind: "user", isAdmin: false }), false);
  assert.equal(darfKoppeln({ kind: "user", isAdmin: true }), true);
  assert.equal(darfKoppeln({ kind: "user", superUser: true }), true);
  assert.equal(darfKoppeln({ kind: "service" }), true);
  assert.equal(darfKoppeln({ kind: "anon", isAdmin: true }), false);
  assert.equal(darfKoppeln({ kind: "public", isAdmin: true }), false);
  assert.equal(darfKoppeln(undefined), false);
  // Behandler ohne Admin: nur fuer sich selbst
  assert.equal(darfKoppeln({ kind: "user", isAdmin: false, userId: "u1" }, "u1"), true);
  assert.equal(darfKoppeln({ kind: "user", isAdmin: false, userId: "u1" }, "u2"), false);
  assert.equal(darfKoppeln({ kind: "user", isAdmin: false, userId: "" }, ""), false);
});

t("Clara nur fuer Behandler", () => {
  assert.equal(pruefeKopplung({ apps: ["clara"], userId: "u1", nutzer: { role: "assistant" }, geraete: [] }).grund, "nur_behandler");
  assert.equal(pruefeKopplung({ apps: ["clara"], userId: "", nutzer: null, geraete: [] }).grund, "nur_behandler");
  assert.equal(pruefeKopplung({ apps: ["clara"], userId: "u1", nutzer: { role: "doctor", isEnabled: false }, geraete: [] }).grund, "nur_behandler");
  assert.equal(pruefeKopplung({ apps: ["clara"], userId: "u1", nutzer: arzt, geraete: [] }).ok, true);
});

t("Geraet ohne Clara (z. B. nur Lena) ist nicht betroffen", () => {
  assert.equal(pruefeKopplung({ apps: ["lena"], userId: "", nutzer: null, geraete: [] }).ok, true);
});

t("zwei Clara-Geraete je Account, beim dritten Auswahl", () => {
  const geraete = [g("a", "u1"), g("b", "u1"), g("c", "u2"), g("d", "u1", ["lena"])];
  assert.equal(claraGeraeteVon(geraete, "u1").length, 2);
  const r = pruefeKopplung({ apps: ["clara"], userId: "u1", nutzer: arzt, geraete });
  assert.equal(r.grund, "zwei_geraete");
  assert.deepEqual(r.geraete.map((x) => x.id), ["a", "b"]);
  assert.deepEqual(pruefeKopplung({ apps: ["clara"], userId: "u1", nutzer: arzt, geraete, ersetze: "b" }), { ok: true, ersetze: "b" });
  assert.equal(pruefeKopplung({ apps: ["clara"], userId: "u1", nutzer: arzt, geraete, ersetze: "c" }).grund, "zwei_geraete");
  assert.equal(pruefeKopplung({ apps: ["clara"], userId: "u2", nutzer: arzt, geraete }).ok, true);
});

console.log(`kopplungRegeln: ${ok} Tests gruen`);
