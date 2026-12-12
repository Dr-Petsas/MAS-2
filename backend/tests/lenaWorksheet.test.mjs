// Lenas Worksheet (11.12.2026): Speicher am Patienten, Bedarfsregeln, Weg.
// Ohne Netz und ohne Firestore: die Datenbank ist nachgebaut.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { worksheetBereinigen, worksheetLaden, worksheetSpeichern, worksheetTermine, worksheetDokumente } from "../src/lena/worksheetStore.js";
import { worksheetPlaene } from "../src/lena/worksheetPlaene.js";
import { worksheetVideos } from "../src/lena/worksheetVideos.js";
import { worksheetZuordnung, worksheetZuordnungMerken } from "../src/lena/worksheetZuordnung.js";

function falscheDb(docs) {
  const ref = (pfad) => ({
    pfad,
    set: async (d) => { // merge wie Firestore: Felder tief zusammenfuehren
      const tief = (a, b) => { for (const [x, v] of Object.entries(b)) a[x] = v && typeof v === "object" && !Array.isArray(v) ? tief(a[x] || {}, v) : v; return a; };
      docs[pfad] = tief(docs[pfad] || {}, structuredClone(d));
    },
    collection: (n) => ({
      doc: (id) => ref(`${pfad}/${n}/${id}`),
      get: async () => Object.entries(docs)
        .filter(([p]) => p.startsWith(`${pfad}/${n}/`) && !p.slice(`${pfad}/${n}/`.length).includes("/"))
        .map(([p, d]) => ({ id: p.split("/").pop(), data: () => d })),
      where: (feld, _op, wert) => ({
        get: async () => Object.entries(docs)
          .filter(([p, d]) => p.startsWith(`${pfad}/${n}/`) && feld.split(".").reduce((o, t) => o?.[t], d) === wert)
          .map(([p, d]) => ({ id: p.split("/").pop(), data: () => d })),
      }),
    }),
    get: async () => ({ exists: pfad in docs, data: () => docs[pfad] }),
  });
  return {
    collection: (n) => ({ doc: (id) => ref(`${n}/${id}`) }),
    runTransaction: (f) => f({ get: (r) => r.get(), set: (r, d) => { docs[r.pfad] = structuredClone(d); } }),
  };
}
const k = (appointmentId) => ({ clientId: "c1", locationId: "l1", appointmentId });
const termin = (id, d) => ({ [`clients/c1/locations/l1/appointments/${id}`]: d });
const posten = { pzr: { title: "PZR", sec: 1, fach: "Pro" } };

test("Plan haengt am Patienten: zweiter Termin sieht denselben Plan, anderer Patient nicht", async () => {
  const db = falscheDb({ ...termin("a1", { patientId: "p1" }), ...termin("a2", { patient: { id: "p1" } }), ...termin("a3", { patientId: "p2" }) });
  const r = await worksheetSpeichern(db, k("a1"), { rev: 0, stand: { posten } });
  assert.equal(r.rev, 1);
  assert.equal((await worksheetLaden(db, k("a2"))).stand.posten.pzr.title, "PZR");
  assert.equal((await worksheetLaden(db, k("a3"))).stand, null);
});
test("ohne Patientennummer: eigenes Blatt je Termin", async () => {
  const db = falscheDb({ ...termin("a1", {}), ...termin("a2", {}) });
  await worksheetSpeichern(db, k("a1"), { rev: 0, stand: { posten } });
  assert.equal((await worksheetLaden(db, k("a2"))).stand, null);
});
test("veraltete Fassung ueberschreibt nichts; abgewaehlter Posten ist weg", async () => {
  const db = falscheDb(termin("a1", { patientId: "p1" }));
  await worksheetSpeichern(db, k("a1"), { rev: 0, stand: { posten } });
  const alt = await worksheetSpeichern(db, k("a1"), { rev: 0, stand: { posten: {} } });
  assert.equal(alt.error, "veraltet");
  assert.ok(alt.stand.posten.pzr);
  await worksheetSpeichern(db, k("a1"), { rev: 1, stand: { posten: {} } });
  assert.deepEqual((await worksheetLaden(db, k("a1"))).stand.posten, {});
});
test("unbekannter Termin und unsaubere Eingaben", async () => {
  assert.equal((await worksheetLaden(falscheDb({}), k("x"))).error, "appointment_not_found");
  const s = worksheetBereinigen({ posten: { "a/b": { title: "x", sec: 1 }, ok: { title: "T", sec: 9 } }, termine: { t: "morgen / übermorgen" }, fertig: { 1: "2026-12-11", 7: "2026-12-11" }, fremd: 1 });
  assert.deepEqual(s.posten, {});
  assert.deepEqual(s.termine, {});
  assert.deepEqual(worksheetBereinigen({ termine: { "1-kons-3": "AbC123xyz", "1-chir-1": "2026-12-18" } }).termine, { "1-kons-3": "AbC123xyz" });
  assert.deepEqual(s.fertig, { 1: "2026-12-11" });
  assert.ok(!("fremd" in s));
});

test("Kalendertermine: nur dieser Patient, ohne abgesagte, geloeschte und alte", async () => {
  const jetzt = Date.parse("2026-12-12T08:00:00Z");
  const t = (start, mehr = {}) => ({ patient: { id: "p1" }, start: { toDate: () => new Date(start) }, visitMotive: { name: "Füllung" }, calendar: { name: "Dr. A" }, ...mehr });
  const db = falscheDb({
    ...termin("heute1", t("2026-12-12T09:00:00Z")),
    ...termin("spaet1", t("2027-01-08T09:00:00Z")),
    ...termin("behan1", t("2026-11-01T09:00:00Z", { patientStatus: 2 })),
    ...termin("verpa1", t("2026-11-02T09:00:00Z", { patientStatus: 4 })),
    ...termin("abges1", t("2026-12-20T09:00:00Z", { patientStatus: 5 })),
    ...termin("geloe1", t("2026-12-20T09:00:00Z", { isDeleted: true })),
    ...termin("altes1", t("2024-01-01T09:00:00Z")),
    ...termin("fremd1", t("2026-12-20T09:00:00Z", { patient: { id: "p2" } })),
  });
  const r = await worksheetTermine(db, k("heute1"), jetzt);
  assert.deepEqual(r.termine.map((x) => [x.id, x.zustand, x.dieser]),
    [["behan1", "behandelt", false], ["verpa1", "verpasst", false], ["heute1", "geplant", true], ["spaet1", "geplant", false]]);
  assert.equal(r.termine[3].arzt, "Dr. A");
});

test("SignR: nur gueltig Unterschriebenes zaehlt, nur dieser Patient", async () => {
  const jetzt = Date.parse("2026-12-12T08:00:00Z");
  const zeit = (t) => ({ toDate: () => new Date(t) });
  const pdoc = (pid, id, d) => ({ [`clients/c1/locations/l1/patients/${pid}/pdocuments/${id}`]: d });
  const db = falscheDb({
    ...termin("a1", { patient: { id: "p1" } }),
    "clients/c1/locations/l1/pdocuments/v1": { name: "Aufklärung Extraktion" },
    ...pdoc("p1", "d1", { templateId: "v1", status: "signed", pdfCreatedAt: zeit("2026-12-10T09:00:00Z"), expiresAt: zeit("2027-06-10T09:00:00Z") }),
    ...pdoc("p1", "d2", { templateId: "v1", status: "signed", pdfCreatedAt: zeit("2025-01-10T09:00:00Z"), expiresAt: zeit("2025-07-10T09:00:00Z") }),
    ...pdoc("p1", "d3", { templateId: "v1", status: "sent" }),
    ...pdoc("p1", "d4", { templateId: "v1" }),
    ...pdoc("p2", "d5", { templateId: "v1", status: "signed", pdfCreatedAt: zeit("2026-12-10T09:00:00Z") }),
  });
  const r = await worksheetDokumente(db, k("a1"), jetzt);
  assert.deepEqual(r.vorlagen, [{ id: "v1", name: "Aufklärung Extraktion" }]);
  assert.deepEqual(Object.fromEntries(r.dokumente.map((d) => [d.id, d.zustand])),
    { d1: "unterschrieben", d2: "abgelaufen", d3: "bereitgestellt", d4: "auswahl" });
});

test("Zuordnung: einmal fragen, merken, Wahl der Praxis gewinnt, Erfundenes faellt weg", async () => {
  const docs = {
    "clients/c1/locations/l1/visitMotives/m1": { name: "Kons" },
    "clients/c1/locations/l1/visitMotives/m2": { name: "OP", documentIds: ["v1"] },
  };
  const db = falscheDb(docs);
  let fragen = 0, antwort = '{"zeilen":[{"zeile":1,"naechster_eintrag":"Kons","passt":"ja"},{"zeile":2,"naechster_eintrag":"OP","passt":"ja"},{"zeile":3,"naechster_eintrag":"Schlafanalyse","passt":"ja"}]}';
  const frage = async () => { fragen += 1; return { ok: true, text: antwort }; };
  const w = { art: "besuchsgrund", wuensche: [{ key: "fu", text: "Füllung 36" }, { key: "ext", text: "Extraktion 18" }, { key: "slm", text: "Schlaf" }] };
  const r = await worksheetZuordnung(db, k("a1"), w, { frage });
  assert.deepEqual([r.zuordnung.fu.id, r.zuordnung.ext.id, r.zuordnung.ext.dokumente, r.zuordnung.slm], ["m1", "m2", ["v1"], undefined]);
  const nurZwei = { ...w, wuensche: w.wuensche.slice(0, 2) };
  await worksheetZuordnung(db, k("a1"), nurZwei, { frage });
  assert.equal(fragen, 1);
  await worksheetZuordnungMerken(db, k("a1"), { art: "besuchsgrund", key: "fu", id: "m2" });
  assert.equal((await worksheetZuordnungMerken(db, k("a1"), { art: "besuchsgrund", key: "fu", id: "fremd" })).ok, false);
  // Neue Liste: Lenas Zuordnung wird neu gefragt, die der Praxis bleibt.
  docs["clients/c1/locations/l1/visitMotives/m3"] = { name: "Extraktion" };
  antwort = '{"zeilen":[{"zeile":1,"naechster_eintrag":"Extraktion","passt":"ja"}]}';
  const n = await worksheetZuordnung(db, k("a1"), nurZwei, { frage });
  assert.deepEqual([fragen, n.zuordnung.fu.id, n.zuordnung.ext.id], [2, "m2", "m3"]);
  // Ausfall des Sprachmodells: nichts behaupten, nichts merken.
  const leer = await worksheetZuordnung(db, k("a1"), { art: "besuchsgrund", wuensche: [{ key: "kr", text: "Krone" }] }, { frage: async () => ({ ok: false }) });
  assert.deepEqual(leer, { ok: true, zuordnung: {} });
});

test("Plaene aus PlanR: nur dieser Patient, Geburtsdatum entscheidet bei gleichem Namen", async () => {
  const db = falscheDb({ ...termin("a1", { patient: { id: "p1", firstName: "Anna", lastName: "Müller" } }),
    "clients/c1/locations/l1/patients/p1": { firstName: "Anna", lastName: "Müller", birthDate: Date.parse("1980-05-03T00:00:00Z") } });
  const hkp = (id, name, geburt, mehr = {}) => ({ id, status: "genehmigt", planJson: "{}", versorgungText: "Brücke", erstellt: "2026-12-12T09:00:00Z", summen: { eigenanteil: 10 },
    patient: { firstName: "Anna", lastName: name, birthDate: geburt }, verlauf: [{ at: "2026-12-13T09:00:00Z", was: "Status: genehmigt" }], ...mehr });
  const geburt = { "I-1": "03.05.1980", "I-2": "1955-01-01", "I-3": "" };
  const quellen = {
    hkpListe: async () => [hkp("h1", "Mueller", "1980-05-03"), hkp("h2", "Müller", "1999-01-01"), hkp("h3", "Meier", "1980-05-03"), hkp("h4", "Müller", "1980-05-03", { status: "verworfen" })],
    entwuerfe: async () => [{ modul: "privat-kb", patient: { vorname: "Anna", name: "Müller", geburtsdatum: "1980-05-03" }, erstellt: "2026-12-10T09:00:00Z" }],
    planr: async (_c, pfad, o) => (pfad.endsWith("plaene")
      ? { ok: true, plaene: [...Object.keys(geburt).map((nummer) => ({ modul: "privat-impl", nummer, patient: "Müller, Anna", status: "entwurf", geaendert: "2026-12-11T09:00:00Z" })), { modul: "privat-impl", nummer: "I-9", patient: "Anna-Lena Müller" }] }
      : { ok: true, plan: { patient: { geburtsdatum: geburt[o.query.nummer] } } }),
  };
  const r = await worksheetPlaene(db, k("a1"), quellen);
  assert.deepEqual(r.plaene.map((p) => [p.modul, p.nummer, p.pruefen]),
    [["hkp", "h1", false], ["privat-impl", "I-1", false], ["privat-impl", "I-3", true], ["privat-kb", "", false]]);
  assert.equal(r.plaene[0].genehmigtAm, "2026-12-13T09:00:00Z");
  // PlanR weg: HKPs aus MAS bleiben sichtbar, der Ausfall wird gemeldet.
  const aus = await worksheetPlaene(db, k("a1"), { ...quellen, planr: async () => ({ ok: false, status: 0, meldung: "PlanR ist gerade nicht erreichbar." }) });
  assert.deepEqual([aus.planr, aus.plaene.length], ["fehler", 2]);
  assert.equal((await worksheetPlaene(db, k("a1"), { ...quellen, planr: async () => ({ ok: false, status: 404 }) })).planr, "fehlt");
});

test("Videos: nur was am Besuchsgrund haengt, je Behandler, fertig und nicht geloescht", async () => {
  const v = (groupId, language, mehr = {}) => ({ groupId, language, status: "finished", isDeleted: false, videoUrl: `https://x/${groupId}-${language}.mp4`, thumbnailUrl: "", createdAt: "2026-12-01T00:00:00Z", ...mehr });
  const m = "clients/c1/locations/l1/visitMotives", c = "clients/c1/clonRVideos";
  const db = falscheDb({
    [`${m}/m1`]: { name: "Füllung", landingPage: { videoGroups: [{ calendarId: "k1", videoGroupId: "g1" }, { calendarId: "k2", videoGroupId: "external" }, { calendarId: "k3", videoGroupId: "weg" }, { calendarId: "", videoGroupId: "g1" }],
      externalVideoUrls: [{ calendarId: "", videoUrl: "https://x/extern.mp4" }] } },
    [`${m}/m2`]: { name: "PZR" },
    [`${c}/1`]: v("g1", "tr"), [`${c}/2`]: v("g1", "de", { videoUrl: "https://x/alt.mp4" }), [`${c}/3`]: v("g1", "de", { createdAt: "2026-12-05T00:00:00Z" }),
    [`${c}/4`]: v("g1", "en", { isDeleted: true }), [`${c}/5`]: v("g1", "pl", { status: "inprogress" }), [`${c}/6`]: v("g1", "ru", { videoUrl: "javascript:alert(1)" }), [`${c}/7`]: v("g2", "de"),
  });
  const r = await worksheetVideos(db, k("a1"), { motive: ["m1", "m2", "gibtsnicht", "../x"] });
  assert.deepEqual(r.videos, { m1: [
    { kalenderId: "k1", fassungen: [{ sprache: "de", url: "https://x/g1-de.mp4", bild: "" }, { sprache: "tr", url: "https://x/g1-tr.mp4", bild: "" }] },
    { kalenderId: "k2", fassungen: [{ sprache: "de", url: "https://x/extern.mp4", bild: "" }] },
  ], m2: [], gibtsnicht: [] });
});

// ── Bedarf ────────────────────────────────────────────────────────────────
const ctx = {};
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ["lena-01-bedarf", "lena-01-plan", "lena-01-weg"]) {
  vm.runInContext(readFileSync(new URL(`../public/m/lena-01/${f}.js`, import.meta.url), "utf8"), ctx);
}
const z = (o = {}) => ({ missing: false, mark: {}, surfaces: {}, rootMarkers: [], pocket: { m: 1, d: 1 }, ...o });
const bedarf = (t) => JSON.parse(JSON.stringify(ctx.Lena01Bedarf.propose(t)));
const finde = (l, id) => l.find((x) => x.id === id);

test("Gingivitis und Blutung: Zahnreinigung, keine PAR; PAR erst ab 4 mm", () => {
  const g = bedarf({ 11: z({ mark: { gingivitis: true, bop: true } }) });
  assert.ok(finde(g, "pzr") && !finde(g, "par-strecke"));
  assert.ok(!finde(bedarf({ 16: z({ pocket: { m: 3, d: 3 } }) }), "par-strecke"));
  assert.ok(finde(bedarf({ 16: z({ pocket: { m: 4, d: 1 } }) }), "par-strecke"));
});
test("Luecke: zahnbegrenzt Bruecke, Freiend Teilprothese, keine Pfeilerformel", () => {
  const fehlt = z({ missing: true });
  const b = finde(bedarf({ 25: fehlt }), "br-25");
  assert.match(b.hint, /zwischen 24 und 26/);
  const frei = bedarf({ 36: fehlt, 37: fehlt, 38: fehlt });
  assert.ok(finde(frei, "tp-36-37") && !frei.some((x) => x.id.startsWith("br-")));
  assert.deepEqual(bedarf({ 18: fehlt }), []);
});
test("MKV nie automatisch; Implantat braucht HKP und privaten Plan; PAR ohne API/SBI", () => {
  const f = bedarf({ 36: z({ surfaces: { mesial: ["karies"], okklusal: ["karies"] } }) });
  assert.deepEqual(finde(f, "fu-36").antraege, []);
  const ids = (l) => JSON.parse(JSON.stringify(ctx.Lena01Plan.antraegeFor(l))).map((a) => a.id);
  assert.deepEqual(ids(f), []);
  assert.deepEqual(ids([{ id: "imp-25", fach: "IMP", title: "x" }]), ["hkp", "kva"]);
  assert.deepEqual(ids([{ id: "par-strecke", fach: "Par", title: "x" }]), ["par"]);
});
test("zerstoerter Weisheitszahn: nur Extraktion", () => {
  assert.deepEqual(bedarf({ 18: z({ mark: { zahn_zerstoert: true } }) }).map((x) => x.id), ["ext-18"]);
});
test("Weg: Prophylaxe vor Fuellungen vor Chirurgie, je Quadrant ein Termin", () => {
  const p = (id, fach) => ({ id, fach, sec: 1, title: id });
  const t = JSON.parse(JSON.stringify(ctx.Lena01Weg.termine([p("ext-18", "Chir"), p("fu-36", "Kons"), p("fu-37", "Kons"), p("fu-46", "Kons"), p("pzr", "Pro")])));
  assert.deepEqual(t.map((x) => x.key), ["1-prophylaxe", "1-kons-3", "1-kons-4", "1-chir-1"]);
  assert.equal(t[1].posten.length, 2);
});
