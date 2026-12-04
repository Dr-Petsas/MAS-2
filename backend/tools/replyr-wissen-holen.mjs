// Holt das ReplyR-Wissen (F:\PlanR\checkr\wissen) als Kopie nach src/clara/replyr/wissen, damit Clara Kuerzungen
// kontern kann (Michael 04.12.2026). Nur kopieren, nichts aendern: Quelle der Wahrheit bleibt ReplyR.
// Aufruf: node tools/replyr-wissen-holen.mjs [quellordner]
import { copyFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DATEIEN = ["einwaende", "recht", "urteile", "beschluesse", "kommentare", "positionen", "beihilfe", "fristen_verfahren", "textbausteine", "gebuehren"];
const quelle = process.argv[2] || "F:/PlanR/checkr/wissen";
const ziel = join(dirname(fileURLToPath(import.meta.url)), "../src/clara/replyr/wissen");
mkdirSync(ziel, { recursive: true });
for (const d of DATEIEN) {
  const q = join(quelle, `${d}.jsonl`);
  if (!existsSync(q)) { console.error(`fehlt: ${q}`); process.exitCode = 1; continue; }
  copyFileSync(q, join(ziel, `${d}.jsonl`));
  console.log(`kopiert: ${d}.jsonl`);
}
