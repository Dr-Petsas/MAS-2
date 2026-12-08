// Gemeinsamer Anrufstand (Michael 08.12.2026). node tests/anrufStand.test.mjs
import assert from "node:assert/strict";
import { nachAnrufstand } from "../src/clara/anrufStand.js";
import { kandidatenFuerLisa } from "../src/clara/lueckeDelegieren.js";

const k = [{ patientId: "a" }, { patientId: "b" }, { patientId: "c" }, { patientId: "d" }];
const r = nachAnrufstand(k, { kuerzlich: new Set(["a"]), jetzt: new Set(["c"]) });
assert.deepEqual(r.map((x) => x.patientId), ["b", "d", "a"]);
assert.equal(r[2].kuerzlichAngerufen, true);
assert.deepEqual(nachAnrufstand(k).map((x) => x.patientId), ["a", "b", "c", "d"]);

const g = [{ besuchsgrund: "PZR", visitMotiveId: "v", patienten: [
  { patientId: "x", name: "X", telefon: true, overdueDays: 900, kuerzlich_angerufen: true },
  { patientId: "y", name: "Y", telefon: true, overdueDays: 100 },
] }];
const l = kandidatenFuerLisa(g);
assert.deepEqual(l.map((p) => p.patientId), ["y", "x"]);
assert.equal(l[1].kuerzlichAngerufen, true);
console.log("anrufStand: 2 Tests gruen");
