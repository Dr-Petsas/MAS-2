// Plan per Mail, der ganze Ablauf ohne Server, ohne Firestore und ohne Modell (Michael 08.12.2026: "problemlos in
// allen Varianten, egal wo ich ansetze"). Die Vorgänge liegen im Speicher, die Planwahl ist je Fall vorgegeben; was
// das Modell wirklich wählt, prüft die Probe mit dem echten Modell. Hier steht, was das Programm danach daraus macht.
import test from "node:test";
import assert from "node:assert/strict";
import { planMailAblauf, _leeren } from "../src/mail/planMailAblauf.js";

const CID = "zzz-planmail-ablauf";
const P = [
  { kennung: "privat-impl|IMPL-9", modul: "privat-impl", nummer: "IMPL-9", patient: "Erika Beispiel", satz: "Kostenvoranschlag Implantologie IMPL-9", planart: "Kostenvoranschlag Implantologie", geaendert: "2026-12-08T15:15:00Z", betrag: 1697, status: "entwurf", inhalt: "Positionen: 9010 Implantat (Zahn 37)" },
  { kennung: "privat-kv|ZE-4", modul: "privat-kv", nummer: "ZE-4", patient: "Erika Beispiel", satz: "Kostenvoranschlag Zahnersatz ZE-4", planart: "Kostenvoranschlag Zahnersatz", geaendert: "2026-12-01T10:00:00Z", betrag: 2400, status: "entwurf", inhalt: "Positionen: 2210 Krone (Zahn 36)" },
  { kennung: "hkp|H-41", modul: "hkp", nummer: "H-41", patient: "Erika Beispiel", satz: "Heil- und Kostenplan", planart: "Heil- und Kostenplan", geaendert: "2026-11-29T19:35:00Z", betrag: 800, status: "wartet_auf_freigabe", inhalt: "Positionen: 20a Krone (Zahn 46)" },
];
const VERSORGUNG = ["Implantat an 37", "Krone an 36", "Krone an 46"];

/** Eine Praxis im Speicher. wahl: was die Planwahl je Aufruf liefert (Indizes), oder eine Funktion. */
function praxis({ plaene = P, wahl = () => ({ passend: [0], sicher: true }), adresseKartei = "erika@example.org", konten = [{ id: "k1", email: "praxis@example.org", label: "Praxis" }], ohnePdf = [], finden = null } = {}) {
  _leeren();
  const faelle = new Map();
  const gesendet = [];
  const gefragt = [];
  let n = 0;
  const d = {
    op: { id: "op1", name: "Michael", email: "michael@example.org" }, konten,
    plaeneFinden: async (name) => (finden ? finden(name) : { plaene: plaene.slice(0, 8), planrOk: true, zuletzt: "" }),
    pdfPruefen: async (modul, nummer) => (ohnePdf.includes(nummer) ? { ok: false, meldung: "Das PDF in PlanR ist älter als der Plan. Bitte den Plan einmal in PlanR öffnen." } : { ok: true }),
    patientFinden: async (name) => ({ patientId: "p1", name }),
    getCase: async (id) => faelle.get(id) || null,
    createCase: async (o) => { const id = `c${++n}`; faelle.set(id, { id, ...o, draft: null, anhaenge: [] }); return { id }; },
    assignCase: async (id, o) => Object.assign(faelle.get(id), { assignee: o.assignee, handoff: { instruction: o.instruction } }),
    setCaseAnhaenge: async (id, liste) => { faelle.get(id).anhaenge = liste; },
    setActiveCase: async () => {},
    setCaseAbsender: async (id, acc) => { faelle.get(id).absenderKontoId = acc.id; },
    saveCaseDraft: async (id, entwurf) => { const c = faelle.get(id); c.draft = { to: c.draft?.to || "", ...entwurf }; if (c.status === "open") c.status = "waiting_approval"; },
    setStatus: async (id, status) => { faelle.get(id).status = status; },
    addUpdate: async () => {},
    absenderFuerVorgang: (c, k) => k.find((x) => x.id === c?.absenderKontoId) || null,
    letzterAbsender: async () => null,
    empfaenger: async () => ({ to: adresseKartei }),
    anhaenge: async (c) => ({ ok: true, attachments: c.anhaenge.map((a) => ({ filename: `${a.nummer || a.hkpId}.pdf`, content: "JVBERi0=" })), namen: c.anhaenge.map((a) => `${a.nummer || a.hkpId}.pdf`) }),
    senden: async (kontoId, mail) => { gesendet.push({ kontoId, ...mail }); return { ok: true }; },
    brief: async () => ({ senderName: "Zahnarztpraxis Beispiel" }),
    karte: (caseId, eintrag, o) => ({ caseId, tag: eintrag.andere ? "E-Mail · andere Adresse" : "E-Mail", ...o }),
    kontenSprechen: (k) => k.map((x) => x.label),
    mitUndo: () => ({}),
    waehlen: async (beschreibung, liste, o) => {
      gefragt.push({ beschreibung, ...o });
      const w = typeof wahl === "function" ? wahl(beschreibung, liste, o) : wahl;
      return w && { mehrere: false, versorgung: VERSORGUNG.slice(0, liste.length), ...w };
    },
  };
  return { d, faelle, gesendet, gefragt, eintragen: (id, to) => { faelle.get(id).draft.to = to; } };
}

test("ein Plan an den Patienten: Vorschau, fester Text, Ja, gesendet vom Praxiskonto", async () => {
  const x = praxis();
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  assert.equal(v.vorschau, true);
  assert.equal(v.message, "Ich würde Erika Beispiel den Implantatplan (Implantat an 37) schicken, an erika@example.org. Nadine hat das Anschreiben fertig: Dank für das Vertrauen, der Plan im Anhang, bei Fragen gern melden. Soll noch etwas rein, oder soll Nadine sie so schicken?");
  assert.equal(x.gesendet.length, 0, "die Vorschau schickt nichts");
  const c = x.faelle.get(v.caseId);
  assert.equal(c.draft.subject, "Ihr Kostenvoranschlag Implantologie");
  assert.match(c.draft.body, /vielen Dank für Ihr Vertrauen in unsere Praxis\./);
  assert.match(c.draft.body, /Mit freundlichen Grüßen\nZahnarztpraxis Beispiel$/);
  assert.equal(c.assignee, "Nadine");
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, true, s.message);
  assert.equal(s.message, "Erledigt. Nadine hat den Implantatplan an erika@example.org geschickt.");
  assert.deepEqual(x.gesendet.map((m) => [m.kontoId, m.to[0], m.subject, m.attachments.length]), [["k1", "erika@example.org", "Ihr Kostenvoranschlag Implantologie", 1]]);
  assert.equal(c.status, "resolved");
  const nochmal = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(nochmal.sent, false);
  assert.equal(x.gesendet.length, 1, "ein zweites Ja schickt nicht noch einmal");
});

test("mehrere Pläne in einer Mail: eine Vorschau, eine Mail, alle PDFs", async () => {
  const x = praxis({ wahl: { passend: [0, 1, 2], mehrere: true, sicher: true } });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle Pläne" }, x.d);
  assert.equal(v.message, "Ich würde Erika Beispiel 3 Pläne in einer Mail schicken, an erika@example.org: den Implantatplan (Implantat an 37), den Zahnersatzplan (Krone an 36) und den HKP (Krone an 46). Nadine hat das Anschreiben fertig: Dank für das Vertrauen, die Pläne im Anhang, bei Fragen gern melden. Soll noch etwas rein, oder soll Nadine sie so schicken?");
  assert.deepEqual(v.plaene, ["privat-impl|IMPL-9", "privat-kv|ZE-4", "hkp|H-41"]);
  const c = x.faelle.get(v.caseId);
  assert.equal(c.draft.subject, "Ihre Behandlungspläne");
  assert.match(c.draft.body, /- Kostenvoranschlag Implantologie vom 8\.12\.2026\n- Kostenvoranschlag Zahnersatz vom 1\.12\.2026\n- Heil- und Kostenplan vom 29\.11\.2026/);
  assert.equal(c.title, "3 Pläne per E-Mail an Erika Beispiel");
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, true, s.message);
  assert.equal(s.message, "Erledigt. Nadine hat die 3 Pläne in einer Mail an erika@example.org geschickt.");
  assert.equal(x.gesendet.length, 1);
  assert.equal(x.gesendet[0].attachments.length, 3);
});

test("zwei passen, er will aber nicht ausdrücklich mehrere: Rückfrage; die Antwort 'die ersten beiden' kennt Claras Liste", async () => {
  let schritt = 0;
  const x = praxis({ wahl: () => (++schritt === 1 ? { passend: [0, 1, 2], sicher: false } : { passend: [0, 1], mehrere: true, sicher: true }) });
  const f = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "seine Pläne" }, x.d);
  assert.equal(f.rueckfrage, "plan_wahl");
  assert.match(f.message, /habe ich 3 Pläne: .* Welchen soll ich schicken, oder alle zusammen in einer Mail\?$/);
  assert.equal(x.faelle.size, 0, "die Rückfrage legt keinen Vorgang an");
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "die ersten beiden" }, x.d);
  assert.deepEqual(x.gefragt[1].genannt, [0, 1, 2]);
  assert.match(v.message, /2 Pläne in einer Mail schicken/);
});

test("'Meinst du den?' – Ja: meldet Clara die Zustimmung als Tatsache, gilt der eine genannte Plan", async () => {
  const x = praxis({ wahl: () => ({ passend: [1], sicher: false }) });
  const f = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "Krone" }, x.d);
  assert.equal(f.rueckfrage, "plan_wahl");
  assert.match(f.message, /Meinst du den\? Geschickt habe ich noch nichts\.$/);
  // ohne die Tatsache bleibt es bei der Rückfrage, solange das Modell unsicher ist
  assert.equal((await planMailAblauf(CID, { name: "Erika Beispiel", plan: "Krone" }, x.d)).rueckfrage, "plan_wahl");
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "Krone", gemeint: true }, x.d);
  assert.equal(v.vorschau, true);
  assert.equal(v.plan, "privat-kv|ZE-4");
  assert.equal(x.gesendet.length, 0, "die Zustimmung zur Planwahl sendet nichts");
  // hat Clara mehrere Pläne genannt, ist ein Ja keine Wahl
  const y = praxis({ wahl: () => ({ passend: [0, 1], sicher: false }) });
  await planMailAblauf(CID, { name: "Erika Beispiel", plan: "seine Pläne" }, y.d);
  assert.equal((await planMailAblauf(CID, { name: "Erika Beispiel", plan: "seine Pläne", gemeint: true }, y.d)).rueckfrage, "plan_wahl");
  // ohne offene Rückfrage zählt gemeint nicht
  const z = praxis({ wahl: () => ({ passend: [1, 2], sicher: false }) });
  assert.equal((await planMailAblauf(CID, { name: "Erika Beispiel", plan: "Krone", gemeint: true }, z.d)).rueckfrage, "plan_wahl");
});

test("Faden: 'schick ihn dem Patienten' nach einer Änderung meint den eben besprochenen Plan", async () => {
  const x = praxis({ finden: async () => ({ plaene: P, planrOk: true, zuletzt: "privat-kv|ZE-4" }), wahl: (b, l, o) => ({ passend: [o.zuletzt], sicher: true }) });
  const v = await planMailAblauf(CID, { name: "", plan: "" }, x.d);
  assert.equal(x.gefragt[0].zuletzt, 1);
  assert.equal(v.plan, "privat-kv|ZE-4");
  assert.match(v.message, /den Zahnersatzplan \(Krone an 36\)/);
});

test("nach der Vorschau 'an eine andere Adresse': alte Vorschau ersetzt, Adresse am Handy, neutraler Text, dann gesendet", async () => {
  const x = praxis();
  const v1 = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  const v2 = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan", andereAdresse: true }, x.d);
  assert.equal(x.faelle.get(v1.caseId).status, "closed", "die alte Vorschau bleibt nicht bei Nadine liegen");
  assert.equal(v2.needRecipient, true);
  assert.equal(v2.card.tag, "E-Mail · andere Adresse");
  assert.match(v2.message, /an eine andere Adresse\. Trag sie bitte auf dem Handy ein, dann sag „senden“\.$/);
  const alt = await planMailAblauf(CID, { senden: true, caseId: v1.caseId }, x.d);
  assert.equal(alt.sent, false, "ein Ja zur alten Vorschau schickt nichts mehr");
  const leer = await planMailAblauf(CID, { senden: true, caseId: v2.caseId }, x.d);
  assert.equal(leer.sent, false);
  assert.equal(leer.needRecipient, true, "ohne eingetragene Adresse nie an die aus der Kartei");
  x.eintragen(v2.caseId, "tochter@example.org");
  const s = await planMailAblauf(CID, { senden: true, caseId: v2.caseId }, x.d);
  assert.equal(s.sent, true, s.message);
  assert.equal(x.gesendet[0].to[0], "tochter@example.org");
  assert.match(x.gesendet[0].text, /^Guten Tag,\n\nanbei übersenden wir Ihnen den Kostenvoranschlag Implantologie vom 8\.12\.2026 für Erika Beispiel\./);
});

test("an mich: geht an den Sprecher, nicht an den Patienten", async () => {
  const x = praxis({ wahl: { passend: [0, 1], mehrere: true, sicher: true } });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "beide Kostenvoranschläge", anMich: true }, x.d);
  assert.match(v.message, /^Ich würde dir 2 Pläne von Erika Beispiel in einer Mail schicken, an michael@example\.org: .*\. Soll ich\?$/);
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(x.gesendet[0].to[0], "michael@example.org");
  assert.match(x.gesendet[0].text, /^Hallo Michael,/);
  assert.equal(s.sent, true);
});

test("ohne Adresse in der Kartei: Karte am Handy; die eingetragene Adresse wird vor dem Senden nicht noch einmal erfragt", async () => {
  const x = praxis({ adresseKartei: "" });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  assert.equal(v.needRecipient, true);
  assert.match(v.message, /^Für Erika Beispiel habe ich keine E-Mail-Adresse\. Trag sie bitte auf dem Handy ein/);
  x.eintragen(v.caseId, "erika.neu@example.org");
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, true, s.message);
  assert.equal(x.gesendet[0].to[0], "erika.neu@example.org");
});

test("Adresse nach der Vorschau am Handy geändert: Clara nennt sie und wartet auf ein neues Ja", async () => {
  const x = praxis();
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  x.eintragen(v.caseId, "anders@example.org");
  const f = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(f.needsConfirm, true);
  assert.equal(f.message, "Er geht dann an anders@example.org. Soll ich ihn so schicken?");
  assert.equal(x.gesendet.length, 0);
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId, adresseBestaetigt: true }, x.d);
  assert.equal(s.sent, true);
});

test("nach der Vorschau geändert, dann Ja: das PDF ist älter als der Plan; Clara sagt, woran es liegt, und schickt nichts", async () => {
  const x = praxis();
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  assert.equal(v.vorschau, true);
  // wie mail/kvaAnhang.js vorgangAnhaenge, wenn planPdfHolen "aktuell: false" meldet
  x.d.anhaenge = async () => ({ ok: false, message: "Den Kostenvoranschlag Implantologie vom 8.12. (Implantat an 37) konnte ich nicht als PDF anhängen. Es wurde nichts gesendet.", grund: "Das PDF in PlanR ist älter als der Plan. Bitte den Plan einmal in PlanR öffnen." });
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, false);
  assert.equal(s.message, "Den Kostenvoranschlag Implantologie vom 8.12. (Implantat an 37) konnte ich nicht als PDF anhängen. Das PDF in PlanR ist älter als der Plan. Bitte den Plan einmal in PlanR öffnen. Geschickt habe ich nichts.");
  assert.equal(x.gesendet.length, 0);
  // ohne grund (ein technischer Fehler) bleibt es beim kurzen Satz
  x.d.anhaenge = async () => ({ ok: false, message: "Einen Plan konnte ich nicht als PDF anhängen. Es wurde nichts gesendet." });
  const s2 = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s2.message, "Einen Plan konnte ich nicht als PDF anhängen. Geschickt habe ich nichts.");
  assert.equal(x.gesendet.length, 0);
});

test("ein Plan von mehreren hat kein aktuelles PDF: Clara nennt ihn mit Grund und bietet die anderen an (09.12.2026)", async () => {
  const x = praxis({ wahl: { passend: [0, 1, 2], mehrere: true, sicher: true }, ohnePdf: ["ZE-4"] });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle drei Kostenvoranschläge" }, x.d);
  assert.equal(v.vorschau, true);
  assert.deepEqual(v.plaene, ["privat-impl|IMPL-9", "hkp|H-41"]);
  assert.match(v.message, /^Den Zahnersatzplan \(Krone an 36\) kann ich noch nicht als PDF anhängen: Das PDF in PlanR ist älter als der Plan\. Bitte den Plan einmal in PlanR öffnen\. Die anderen kann ich schon schicken\. Ich würde Erika Beispiel 2 Pläne in einer Mail schicken/);
  assert.equal(x.gesendet.length, 0, "die Vorschau schickt nichts");
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, true);
  assert.equal(x.gesendet[0].attachments.length, 2);
});

test("Variante A: PDF mit heutigen Preisen hat eine andere Summe: Clara nennt beide, das Ja setzt die Preise, dann geht alles (09.12.2026)", async () => {
  const x = praxis({ wahl: { passend: [0, 1, 2], mehrere: true, sicher: true } });
  const gesetzt = [];
  let fertig = false;
  x.d.pdfPruefen = async (modul, nummer) => (nummer === "IMPL-9" && !fertig
    ? { ok: false, meldung: "Im PDF steht eine andere Summe als im Plan.", summe: { pdf: 2175.61, plan: 2197.44, stand: "s1" } }
    : { ok: true });
  x.d.preiseHeute = async (modul, nummer, o) => { gesetzt.push({ modul, nummer, ...o }); fertig = true; return { ok: true }; };
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle drei" }, x.d);
  assert.equal(v.vorschau, true);
  assert.deepEqual(v.plaene, ["privat-impl|IMPL-9", "privat-kv|ZE-4", "hkp|H-41"], "der Plan bleibt in der Mail");
  assert.match(v.message, /^Beim Implantatplan \(Implantat an 37\) stimmt die Summe nicht mehr: Im Plan stehen 2\.197,44 Euro, mit den heutigen Preisen sind es 2\.175,61 Euro\. Wenn du ja sagst, setze ich ihn auf die heutigen Preise und schicke alle\. Ich würde Erika Beispiel 3 Pläne/);
  assert.equal(gesetzt.length, 0, "die Vorschau ändert keinen Plan");
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, true);
  assert.deepEqual(gesetzt, [{ modul: "privat-impl", nummer: "IMPL-9", betrag: 2175.61, stand: "s1" }]);
  assert.equal(x.gesendet[0].attachments.length, 3);
});

test("Variante A: lehnt PlanR die heutigen Preise ab, geht nichts raus", async () => {
  const x = praxis();
  x.d.pdfPruefen = async () => ({ ok: false, meldung: "x", summe: { pdf: 10, plan: 12, stand: "s1" } });
  x.d.preiseHeute = async () => ({ ok: false, meldung: "Der Plan wurde inzwischen an anderer Stelle geändert." });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  assert.equal(v.vorschau, true);
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, false);
  assert.match(s.message, /konnte ich nicht auf die heutigen Preise setzen\. Der Plan wurde inzwischen an anderer Stelle geändert\. Geschickt habe ich nichts\.$/);
  assert.equal(x.gesendet.length, 0);
});

test("hat keiner der gewählten Pläne ein PDF: ehrlich sagen, nichts anlegen, nichts schicken", async () => {
  const x = praxis({ wahl: { passend: [0, 1], mehrere: true, sicher: true }, ohnePdf: ["ZE-4", "IMPL-9"] });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "beide Kostenvoranschläge" }, x.d);
  assert.notEqual(v.vorschau, true);
  assert.match(v.message, /Als PDF kann ich sie noch nicht anhängen\. .*Den Zahnersatzplan \(Krone an 36\): Das PDF .* Geschickt habe ich nichts\.$/);
  assert.equal(x.faelle.size, 0);
});

test("Antwort auf Claras Rückfrage, welcher Plan: sie geht mit der Beschreibung an die Planwahl (09.12.2026)", async () => {
  const x = praxis({ wahl: (b) => (/alle zusammen/i.test(b) ? { passend: [0, 1], mehrere: true, sicher: true } : { passend: [0, 1], sicher: false }) });
  const r = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle Kostenvoranschläge" }, x.d);
  assert.equal(r.rueckfrage, "plan_wahl");
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle Kostenvoranschläge", antwort: "Alle zusammen in einer Mail, bitte." }, x.d);
  assert.equal(x.gefragt.at(-1).beschreibung, "alle Kostenvoranschläge (Auf Claras Rückfrage, welchen Plan sie schicken soll, sagte er: „Alle zusammen in einer Mail, bitte.“)");
  assert.deepEqual(x.gefragt.at(-1).genannt, [0, 1]);
  assert.equal(v.vorschau, true);
  assert.equal(v.plaene.length, 2);
});

test("nur der frische Entwurf im Eingang: Clara sagt, woran es liegt, und fragt nicht nach dem Patienten", async () => {
  const x = praxis({ finden: async () => ({ grund: "nur_entwurf", frage: "Kostenvoranschlag Implantologie für Erika Beispiel ist noch ein Entwurf im Eingang von PlanR. Ein PDF gibt es erst, wenn er in PlanR einmal geöffnet wurde." }) });
  const v = await planMailAblauf(CID, {}, x.d);
  assert.equal(v.rueckfrage, undefined);
  assert.match(v.message, /noch ein Entwurf im Eingang von PlanR.* Geschickt habe ich nichts\.$/);
});

test("kein Patient und kein Plan im Gespräch: Clara fragt nach dem Patienten", async () => {
  const x = praxis({ finden: async () => ({ frage: "Für welchen Patienten sind die Pläne?" }) });
  const v = await planMailAblauf(CID, {}, x.d);
  assert.equal(v.rueckfrage, "patient");
  assert.equal(v.message, "Für welchen Patienten ist der Plan?");
});

test("ohne Patient gefragt: was er davor über den Plan gesagt hat, gilt für den Aufruf mit dem Namen weiter", async () => {
  const x = praxis({ finden: async (name) => (name ? { plaene: P.slice(0, 8), planrOk: true, zuletzt: "" } : { frage: "Für welchen Patienten sind die Pläne?" }) });
  const f = await planMailAblauf(CID, { plan: "den Implantatplan", anMich: true }, x.d);
  assert.equal(f.rueckfrage, "patient");
  const v = await planMailAblauf(CID, { name: "Erika Beispiel" }, x.d);
  assert.equal(v.vorschau, true);
  assert.equal(x.gefragt.at(-1).beschreibung, "den Implantatplan");
  assert.match(v.message, /michael@example\.org/, "an mich gilt weiter");
  // gilt genau einmal; sagt er im neuen Aufruf selbst etwas zum Plan, gehen beide Sätze an die Planwahl
  await planMailAblauf(CID, { plan: "den Zahnersatzplan" }, x.d);
  await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle Pläne" }, x.d);
  assert.equal(x.gefragt.at(-1).beschreibung, "den Zahnersatzplan (Auf die Rückfrage, für welchen Patienten, sagte er: „alle Pläne“)");
  await planMailAblauf(CID, { name: "Erika Beispiel" }, x.d);
  assert.equal(x.gefragt.at(-1).beschreibung, "");
  // "mir" aus dem Satz davor gilt auch, wenn die Antwort den Plan noch einmal nennt
  await planMailAblauf(CID, { plan: "den Implantatplan", anMich: true }, x.d);
  const m = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  assert.match(m.message, /michael@example\.org/);
});

test("Ja ohne Vorschau schickt nichts; das Modell stumm: nichts geraten", async () => {
  const x = praxis({ wahl: null });
  const s = await planMailAblauf(CID, { senden: true, caseId: "gibtsnicht" }, x.d);
  assert.equal(s.sent, false);
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  assert.match(v.message, /konnte ich gerade nicht auswerten\. Geschickt habe ich nichts\./);
  assert.equal(x.faelle.size, 0);
});

test("mehr Pläne, als in eine Mail passen: Rückfrage statt stillem Weglassen", async () => {
  const viele = Array.from({ length: 6 }, (_, i) => ({ ...P[2], kennung: `hkp|H-${i}`, nummer: `H-${i}` }));
  const x = praxis({ plaene: viele, wahl: { passend: [0, 1, 2, 3, 4, 5], mehrere: true, sicher: true, versorgung: viele.map(() => "") } });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle Pläne" }, x.d);
  assert.equal(v.rueckfrage, "plan_wahl");
  assert.match(v.message, /In eine Mail passen höchstens 5\./);
});

test("mehrere Postfächer ohne Wahl: Clara fragt, über welches, und sendet erst danach", async () => {
  const konten = [{ id: "k1", email: "praxis@example.org", label: "Praxis" }, { id: "k2", email: "privat@example.org", label: "Privat" }];
  const x = praxis({ konten });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  assert.match(v.message, /Über welches Postfach soll die Mail gehen: Praxis oder Privat\? Bitte auf dem Handy antippen\.$/);
  const f = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(f.needSender, true);
  assert.equal(x.gesendet.length, 0);
  x.faelle.get(v.caseId).absenderKontoId = "k2";
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, true);
  assert.equal(x.gesendet[0].kontoId, "k2");
});

test("derselbe Plan heißt im ganzen Gespräch gleich, auch wenn die Planwahl ihn beim zweiten Mal anders beschreibt", async () => {
  let schritt = 0;
  const x = praxis({ wahl: () => (++schritt === 1
    ? { passend: [1], sicher: true, versorgung: ["Implantat an 37", "Vollkrone an 36", "Krone an 46"] }
    : { passend: [1], sicher: true, versorgung: ["Implantat an 37", "Keramikkrone an 36", "Krone an 46"] }) });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Zahnersatzplan" }, x.d);
  assert.match(v.message, /den Zahnersatzplan \(Vollkrone an 36\)/);
  const a = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Zahnersatzplan", andereAdresse: true }, x.d);
  // Michael 09.12.2026: nach der ersten Nennung kurz ("den Zahnersatzplan"), nicht wieder der ganze Titel.
  assert.match(a.message, /Ich schicke den Zahnersatzplan von Erika Beispiel/, a.message);
  assert.doesNotMatch(a.message, /Keramikkrone|vom 1\.12\./);
  // Ein geänderter Plan (neuer Stand) wird neu beschrieben.
  const geaendert = P.map((p, i) => (i === 1 ? { ...p, geaendert: "2026-12-08T16:00:00Z" } : p));
  x.d.plaeneFinden = async () => ({ plaene: geaendert, planrOk: true, zuletzt: "" });
  const n = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Zahnersatzplan" }, x.d);
  assert.match(n.message, /\(Keramikkrone an 36\)/, n.message);
});

test("Postfach per Sprache an die offene Vorschau: drei Pläne bleiben, kein neuer Vorgang, das Ja schickt über das genannte (09.12.2026, 22:47)", async () => {
  const konten = [{ id: "k1", email: "praxis@example.org", label: "Praxis Haupt" }, { id: "k2", email: "chef@example.org", label: "Dr.Petsas" }];
  const x = praxis({ wahl: { passend: [0, 1, 2], mehrere: true, sicher: true }, konten });
  const gemerkt = [];
  x.d.absenderAusAuftrag = async (auftrag, k) => (/petsas/i.test(auftrag) ? k[1] : /praxis/i.test(auftrag) ? k[0] : null);
  x.d.absenderMerken = async (opId, konto) => { gemerkt.push(konto.id); };
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle drei" }, x.d);
  assert.match(v.message, /Über welches Postfach soll die Mail gehen: Praxis Haupt oder Dr\.Petsas\?/);
  const f = await planMailAblauf(CID, { caseId: v.caseId, postfach: "Doktor Petsas med-dent Klinik" }, x.d);
  assert.equal(f.ok, true, f.message);
  assert.equal(f.message, "Gut, über Dr.Petsas. Soll ich sie jetzt an erika@example.org schicken?");
  assert.equal(x.faelle.size, 1, "kein neuer Vorgang");
  assert.equal(x.gesendet.length, 0, "das Postfach allein schickt nichts");
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, true, s.message);
  assert.deepEqual(x.gesendet.map((m) => [m.kontoId, m.attachments.length]), [["k2", 3]]);
  assert.deepEqual(gemerkt, ["k2"]);
});

test("Postfach im Ja selbst ('ja, über die Praxis'): geht über das genannte", async () => {
  const konten = [{ id: "k1", email: "praxis@example.org", label: "Praxis Haupt" }, { id: "k2", email: "chef@example.org", label: "Dr.Petsas" }];
  const x = praxis({ konten });
  x.d.absenderAusAuftrag = async (auftrag, k) => (/praxis/i.test(auftrag) ? k[0] : null);
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId, postfach: "die Praxis" }, x.d);
  assert.equal(s.sent, true, s.message);
  assert.equal(x.gesendet[0].kontoId, "k1");
});

test("Postfach nicht erkannt: nichts geändert, die Wahl wird genannt", async () => {
  const konten = [{ id: "k1", email: "praxis@example.org", label: "Praxis Haupt" }, { id: "k2", email: "chef@example.org", label: "Dr.Petsas" }];
  const x = praxis({ konten });
  x.d.absenderAusAuftrag = async () => null;
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  const f = await planMailAblauf(CID, { caseId: v.caseId, postfach: "irgendwas" }, x.d);
  assert.equal(f.needSender, true);
  assert.match(f.message, /Zur Wahl stehen Praxis Haupt oder Dr\.Petsas/);
  assert.equal(x.gesendet.length, 0);
});

test("Gespräch 09.12.2026 22:46: Pläne ohne Datum, beim zweiten Mal nur noch der kurze Name (Michael 23:08: 'das nervt')", async () => {
  const { _gesprochenLeeren } = await import("../src/mail/planMail.js");
  _gesprochenLeeren();
  const x = praxis({ wahl: { passend: [0, 1, 2], mehrere: true, sicher: true } });
  const v1 = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle drei" }, x.d);
  assert.doesNotMatch(v1.message, /vom \d+\.\d+\.|Kostenvoranschlag/, "kein Titel, kein Datum");
  const v2 = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle drei" }, x.d);
  assert.match(v2.message, /: den Implantatplan, den Zahnersatzplan und den HKP\. /);
});

test("Entwürfe (Michael 10.12.2026): Clara sagt es in der Vorschau, das Ja gibt sie frei, dann schickt Nadine", async () => {
  const x = praxis({ wahl: { passend: [0, 1, 2], mehrere: true, sicher: true } });
  const frei = [];
  x.d.pdfPruefen = async () => ({ ok: true, stand: "s7" });
  x.d.freigeben = async (modul, nummer, o) => { frei.push({ modul, nummer, ...o }); return { ok: true }; };
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "alle drei" }, x.d);
  assert.equal(v.vorschau, true);
  assert.match(v.message, /^Achtung: Der Implantatplan \(Implantat an 37\) und der Zahnersatzplan \(Krone an 36\) sind nur Entwürfe\. Wenn du ja sagst, gebe ich sie frei, und Nadine schickt alles raus\. Ich würde /);
  assert.equal(frei.length, 0, "die Vorschau gibt nichts frei");
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, true, s.message);
  assert.deepEqual(frei, [{ modul: "privat-impl", nummer: "IMPL-9", stand: "s7" }, { modul: "privat-kv", nummer: "ZE-4", stand: "s7" }]);
  assert.equal(s.message, "Erledigt. Nadine hat die 3 Pläne in einer Mail an erika@example.org geschickt.");
});

test("Entwürfe: lehnt PlanR die Freigabe ab, geht nichts raus", async () => {
  const x = praxis();
  x.d.pdfPruefen = async () => ({ ok: true, stand: "s7" });
  x.d.freigeben = async () => ({ ok: false, meldung: "Der Plan wurde inzwischen an anderer Stelle geändert." });
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan" }, x.d);
  assert.match(v.message, /^Achtung: Der Implantatplan \(Implantat an 37\) ist nur ein Entwurf\. Wenn du ja sagst, gebe ich ihn frei, und Nadine schickt ihn raus\./);
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, false);
  assert.match(s.message, /konnte ich nicht freigeben\. Der Plan wurde inzwischen an anderer Stelle geändert\. Geschickt habe ich nichts\.$/);
  assert.equal(x.gesendet.length, 0);
});

test("Anschreiben (Michael 10.12.2026): seine Worte kommen als eigener Absatz hinein, Clara sagt, was jetzt drinsteht", async () => {
  const x = praxis();
  const satz = "Den Termin für die Beratung machen wir am Telefon aus.";
  const v = await planMailAblauf(CID, { name: "Erika Beispiel", plan: "den Implantatplan", zusatz: satz }, x.d);
  assert.ok(v.message.endsWith(`Im Anschreiben steht jetzt zusätzlich: „${satz}“. Soll Nadine sie so schicken?`), v.message);
  const c = x.faelle.get(v.caseId);
  assert.ok(c.draft.body.includes(`\n\n${satz}\n`), c.draft.body);
  const s = await planMailAblauf(CID, { senden: true, caseId: v.caseId }, x.d);
  assert.equal(s.sent, true, s.message);
  assert.ok(JSON.stringify(x.gesendet[0]).includes("Beratung machen wir am Telefon"));
});
