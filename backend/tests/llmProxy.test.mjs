// LLM-Zugang fuer die Cloud Functions (routes/llmProxy.js) gegen ein nachgestelltes Modell.
// Kein Aufruf an das echte Qwen, keine Firestore-Daten.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { createLlmRouter, createAmpel } from "../src/routes/llmProxy.js";

const GEHEIM = "test-schluessel-1234567890";
const INHALT = "GEHEIMER-BEFUND-XYZ";

// Nachgestelltes vLLM/TEI: merkt sich die letzte Anfrage, kann langsam antworten und streamen.
let letzte = null;
let verzoegerung = 0;
let gleichzeitig = 0;
let maxGleichzeitig = 0;
const modell = http.createServer((req, res) => {
  const teile = [];
  req.on("data", (s) => teile.push(s));
  req.on("end", async () => {
    letzte = { pfad: req.url, koerper: JSON.parse(Buffer.concat(teile).toString("utf8")), kopf: req.headers };
    gleichzeitig += 1;
    maxGleichzeitig = Math.max(maxGleichzeitig, gleichzeitig);
    await new Promise((r) => setTimeout(r, verzoegerung));
    gleichzeitig -= 1;
    if (req.url.endsWith("/embeddings")) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ object: "list", data: [{ object: "embedding", index: 0, embedding: [0.1, 0.2] }], usage: { prompt_tokens: 5, total_tokens: 5 } }));
      return;
    }
    if (letzte.koerper.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: {"choices":[{"delta":{"content":"${INHALT}"}}]}\n\n`);
      await new Promise((r) => setTimeout(r, 30));
      res.write(`data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3,"total_tokens":10}}\n\n`);
      res.end("data: [DONE]\n\n");
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ id: "x", choices: [{ message: { role: "assistant", content: INHALT } }], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } }));
  });
});
await new Promise((r) => modell.listen(0, "127.0.0.1", r));
const basis = `http://127.0.0.1:${modell.address().port}/v1`;

const protokoll = [];
const log = { info: (msg, f) => protokoll.push(JSON.stringify({ msg, ...f })), warn() {}, error() {}, debug() {} };

const app = express();
app.use("/llm/v1", createLlmRouter({
  token: GEHEIM, chatBasis: basis, embedBasis: basis, log,
  grenzen: { warteMs: 300, schlangeMax: 2 },
}));
app.use(express.json());
const srv = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const url = (p) => `http://127.0.0.1:${srv.address().port}/llm/v1${p}`;

function rufe(pfad, body, kopf = {}) {
  return fetch(url(pfad), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Service-Token": GEHEIM, ...kopf },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test.after(() => { srv.close(); modell.close(); });

test("ohne oder mit falschem Schluessel: 401, nichts geht ans Modell", async () => {
  letzte = null;
  const ohne = await fetch(url("/chat/completions"), { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(ohne.status, 401);
  const falsch = await rufe("/chat/completions", { messages: [{ role: "user", content: "x" }] }, { "X-Service-Token": "falsch" });
  assert.equal(falsch.status, 401);
  const bearer = await fetch(url("/chat/completions"), { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${GEHEIM}` }, body: "{}" });
  assert.equal(bearer.status, 401, "Bearer zaehlt nicht");
  assert.equal(letzte, null);
});

test("ohne eingetragenen Schluessel ist die Route zu", async () => {
  const a = express();
  a.use("/llm/v1", createLlmRouter({ token: "", chatBasis: basis, embedBasis: basis, log }));
  const s = await new Promise((r) => { const x = a.listen(0, "127.0.0.1", () => r(x)); });
  const r = await fetch(`http://127.0.0.1:${s.address().port}/llm/v1/chat/completions`, { method: "POST", headers: { "X-Service-Token": "" }, body: "{}" });
  assert.equal(r.status, 503);
  s.close();
});

test("model wird ersetzt, max_tokens begrenzt bzw. gesetzt, Antwort unveraendert", async () => {
  let r = await rufe("/chat/completions", { model: "gpt-4o", messages: [{ role: "user", content: INHALT }], max_tokens: 99999 });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.choices[0].message.content, INHALT);
  assert.equal(letzte.pfad, "/v1/chat/completions");
  assert.equal(letzte.koerper.model, "qwen3.6:35b-a3b");
  assert.equal(letzte.koerper.max_tokens, 4096);
  assert.equal(letzte.kopf["x-service-token"], undefined, "Schluessel geht nicht weiter");
  r = await rufe("/chat/completions", { messages: [{ role: "user", content: "x" }] });
  assert.equal(r.status, 200);
  assert.equal(letzte.koerper.max_tokens, 2048);
});

test("ueber 256 KB: 413", async () => {
  const gross = JSON.stringify({ messages: [{ role: "user", content: "a".repeat(300 * 1024) }] });
  const r = await rufe("/chat/completions", gross);
  assert.equal(r.status, 413);
});

test("Streaming kommt als text/event-stream durch", async () => {
  const r = await rufe("/chat/completions", { stream: true, messages: [{ role: "user", content: "x" }] });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/event-stream/);
  const text = await r.text();
  assert.match(text, new RegExp(INHALT));
  assert.match(text, /\[DONE\]/);
});

test("Embeddings: model wird entfernt, Antwort unveraendert", async () => {
  const r = await rufe("/embeddings", { model: "text-embedding-3-small", input: ["Wie lege ich einen Termin an?"] });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.deepEqual(d.data[0].embedding, [0.1, 0.2]);
  assert.equal(letzte.pfad, "/v1/embeddings");
  assert.equal(letzte.koerper.model, undefined);
});

test("hoechstens 3 gleichzeitig, Schlange voll oder Wartezeit um: 429 mit Retry-After 5", async () => {
  verzoegerung = 600;
  maxGleichzeitig = 0;
  const anfragen = Array.from({ length: 7 }, () => rufe("/chat/completions", { messages: [{ role: "user", content: "x" }] }));
  const antworten = await Promise.all(anfragen);
  verzoegerung = 0;
  const codes = antworten.map((r) => r.status).sort();
  assert.equal(maxGleichzeitig, 3);
  assert.equal(codes.filter((c) => c === 200).length, 3);
  assert.equal(codes.filter((c) => c === 429).length, 4);
  const abgelehnt = antworten.find((r) => r.status === 429);
  assert.equal(abgelehnt.headers.get("retry-after"), "5");
});

test("Ampel: Wartende kommen der Reihe nach dran", async () => {
  const a = createAmpel({ plaetze: 1, schlangeMax: 5, warteMs: 1000 });
  const f1 = await a.holen();
  const p2 = a.holen();
  assert.deepEqual(a.stand(), { belegt: 1, wartend: 1 });
  f1();
  const f2 = await p2;
  assert.ok(f2);
  f2();
  f2();
  assert.deepEqual(a.stand(), { belegt: 0, wartend: 0 });
});

test("Log: Feature, Praxis, Status, Token-Zahlen, aber kein Inhalt", async () => {
  protokoll.length = 0;
  await rufe("/chat/completions", { messages: [{ role: "user", content: INHALT }] }, { "X-Pickadoc-Feature": "treatment-dictation", "X-Pickadoc-Client": "praxis2" });
  await (await rufe("/chat/completions", { stream: true, messages: [{ role: "user", content: INHALT }] })).text();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(protokoll.length, 2);
  const e = JSON.parse(protokoll[0]);
  assert.equal(e.feature, "treatment-dictation");
  assert.equal(e.client, "praxis2");
  assert.equal(e.status, 200);
  assert.equal(e.tokensAus, 3);
  assert.equal(JSON.parse(protokoll[1]).tokensGesamt, 10, "Token-Zahlen auch beim Streaming");
  for (const z of protokoll) assert.ok(!z.includes(INHALT), "kein Inhalt im Log");
});
