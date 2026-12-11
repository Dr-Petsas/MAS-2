// Mitschrift der 01-Diktate eines Termins als Abhak-Liste (Michael 11.12.2026).
// Liest clients/<c>/locations/<l>/appointments/<a>/befund01Diktat (von
// /treatment/befund01-parse geschrieben) und schreibt eine Markdown-Liste:
// je Satz, was Lena erkannt hat, mit Kästchen „stimmt / falsch, gemeint war …“.
//
//   node scripts/befund01-mitschrift.mjs <clientId> <locationId> <appointmentId> [ausgabe.md]

import { writeFileSync } from "node:fs";
import admin from "../src/firebase.js";
import { loadLegend } from "../src/lena/befund01Diktat.js";

const [clientId, locationId, appointmentId, out = "befund01-mitschrift.md"] = process.argv.slice(2);
if (!clientId || !locationId || !appointmentId) {
  console.error("Aufruf: node scripts/befund01-mitschrift.mjs <clientId> <locationId> <appointmentId> [ausgabe.md]");
  process.exit(1);
}
const legend = loadLegend();
const FL = { okklusal: "o", mesial: "m", distal: "d", vestibulaer: "v", lingual_palatinal: "l" };
const snap = await admin.firestore()
  .collection("clients").doc(clientId).collection("locations").doc(locationId)
  .collection("appointments").doc(appointmentId).collection("befund01Diktat")
  .orderBy("createdAt", "asc").get();

const L = [`# 01-Diktate · Termin ${appointmentId}`, "", `${snap.size} Sätze. Bitte je Satz abhaken oder schreiben, was gemeint war.`, ""];
let i = 0;
snap.forEach((d) => {
  const o = d.data() || {};
  i += 1;
  const erkannt = (o.befunde || []).map((b) => {
    const lab = legend.befunde[b.befund]?.label || b.befund;
    const fl = (b.flaechen || []).map((f) => FL[f] || f).join("");
    return `${(b.zaehne || []).join(", ")} ${lab}${fl ? ` (${fl})` : ""} [${legend.befunde[b.befund]?.tab || "?"}]`.trim();
  });
  L.push(`${i}. „${o.text}“`);
  L.push(`   - Lena: ${erkannt.length ? erkannt.join(" · ") : "kein Befund"}${o.unklar?.length ? ` · fragt: ${o.unklar.join(" ")}` : ""}${o.ok ? "" : ` · FEHLER ${o.reason}`}`);
  L.push("   - [ ] stimmt   [ ] falsch, gemeint war: ");
  L.push("");
});
writeFileSync(out, L.join("\n"), "utf8");
console.log(`${snap.size} Sätze -> ${out}`);
process.exit(0);
