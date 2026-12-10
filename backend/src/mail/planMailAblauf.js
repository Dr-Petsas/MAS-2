// PLAN PER MAIL (Michael 07.12.2026): "Schick Herrn Meier seinen Knirscherschienen-Plan." Zwei Schritte wie jede
// Nachricht: der erste Aufruf sucht Patient und Plan (das Sprachmodell liest den Inhalt, mail/planMail.js), legt den
// Entwurf mit dem PDF an und sagt, was an wen ginge; gesendet wird erst mit senden=true nach dem Ja des Arztes.
// Fehlt die Adresse oder soll der Plan an eine andere Adresse, traegt der Nutzer sie auf dem Handy ein.
// Seit 08.12.2026: mehrere Pläne in einer Mail, fester Mailtext, und der eben besprochene Plan gilt ohne Rückfrage.
//
// Der Ablauf steht hier ohne Express und ohne Firestore: alle Zugänge kommen über d herein (routes/tools.js setzt die
// echten ein, Tests und Proben eigene). So lässt sich jeder Weg durch das Gespräch ohne Server nachstellen.
import { planMailAn, planWaehlen, planSprechen, planNennen, kurzName, _gesprochenLeeren, rueckfrage, rueckfrageGenannt, planMailText, vorschauSatz, benennung, _benennungLeeren, MAX_PLAENE_JE_MAIL } from "./planMail.js";
import { log } from "../log.js";

// Betrag zum Sprechen: 2.197,44 Euro
const geld = (n) => `${new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0)} Euro`;
// Gemerkt je Vorgang (nur im Speicher; nach einem Neustart wird nichts aus einer alten Vorschau gesendet).
const _offen = new Map();
const _MS = 15 * 60 * 1000;
const gross = (s) => (s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : s);
// Welche Pläne Clara in ihrer letzten Rückfrage genannt hat (je Praxis und Patient): "die ersten beiden" bezieht sich darauf.
const _genannt = new Map();
// Offene Rückfrage "Für welchen Patienten ist der Plan?" (je Praxis): was der Arzt davor über den Plan gesagt hat
// ("Schick den Implantatplan raus."). Nennt er danach nur den Namen, gilt es weiter; genau für den nächsten Aufruf.
const _patientOffen = new Map();
const _FRAGE_MS = 5 * 60 * 1000;
const _EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const _du = (o) => ({ anrede: "du", ...o });
const aufzaehlen = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} und ${xs[xs.length - 1]}`);
const aufzaehlenOder = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} oder ${xs[xs.length - 1]}`);

/** Nur für Tests: das Gedächtnis leeren. */
export function _leeren() {
  _offen.clear();
  _genannt.clear();
  _patientOffen.clear();
  _benennungLeeren();
  _gesprochenLeeren();
}

async function adresse(c, eintrag, { op, acc }, d) {
  const eingetragen = String(c?.draft?.to || "").trim();
  if (_EMAIL_RE.test(eingetragen)) return eingetragen;
  if (eintrag.andere) return ""; // nur die auf dem Handy eingetragene Adresse, nie die aus der Kartei
  if (eintrag.anMich) {
    const eigen = String(op?.email || "").trim();
    if (_EMAIL_RE.test(eigen)) return eigen;
    const praxis = String(acc?.email || "").trim();
    return _EMAIL_RE.test(praxis) ? praxis : "";
  }
  return (await d.empfaenger(c, { op, acc })).to || "";
}

/**
 * Ein Aufruf von /tools/plan-mailen. b = Körper der Anfrage ({ name, plan, anMich, andereAdresse } oder
 * { senden, caseId, adresseBestaetigt }). d = Zugänge: op, konten, plaeneFinden, pdfPruefen, patientFinden, getCase,
 * createCase, assignCase, setCaseAnhaenge, setActiveCase, setCaseAbsender, saveCaseDraft, setStatus, addUpdate,
 * absenderFuerVorgang, letzterAbsender, empfaenger, anhaenge, senden, brief, karte, kontenSprechen, mitUndo, waehlen.
 */
export async function planMailAblauf(clientId, b = {}, d = {}) {
  if (!planMailAn()) return _du({ ok: false, message: "Pläne per Mail sind gerade abgeschaltet. Geschickt habe ich nichts." });
  const { op, konten = [] } = d;
  const by = op?.name || "Clara";
  const waehlen = d.waehlen || planWaehlen;
  for (const [k, e] of _offen) if (Date.now() - e.at > _MS) _offen.delete(k);

  // Postfach per Sprache (Gespraech 09.12.2026, 22:47): der Arzt nennt es ("ueber das Postfach Dr. Petsas"), statt auf dem
  // Handy zu tippen. Es gilt dem offenen Vorgang; ohne caseId oder ohne Wahl bleibt alles wie bisher (rein zusaetzlich).
  const gesagtesPostfach = async () => {
    if (!String(b.postfach || "").trim() || konten.length < 2 || !d.absenderAusAuftrag) return null;
    const acc = await d.absenderAusAuftrag(`Die Mail soll über das Postfach ${String(b.postfach).slice(0, 120)} gehen.`, konten).catch(() => null);
    if (acc && d.absenderMerken) await d.absenderMerken(op?.id, acc).catch(() => {});
    return acc;
  };
  if (b.senden !== true && b.postfach && b.caseId) {
    const caseId = String(b.caseId).trim();
    const eintrag = _offen.get(`${clientId}|${caseId}`);
    if (!eintrag) return _du({ ok: false, message: "Ich habe gerade keinen Plan zum Senden vorbereitet. Sag mir bitte noch einmal, welchen Plan ich wem schicken soll." });
    const acc = await gesagtesPostfach();
    if (!acc) return _du({ ok: false, vorschau: true, caseId, needSender: true, message: `Das Postfach habe ich nicht erkannt. Zur Wahl stehen ${aufzaehlenOder(d.kontenSprechen(konten))}.` });
    await d.setCaseAbsender(caseId, acc, { by }).catch(() => {});
    eintrag.at = Date.now();
    const sie = eintrag.anzahl > 1 ? "sie" : "ihn";
    return _du({ ok: true, vorschau: true, caseId, message: `Gut, über ${d.kontenSprechen([acc])[0]}. Soll ich ${sie} jetzt ${eintrag.to ? `an ${eintrag.to} ` : ""}schicken?` });
  }

  // --- Schritt 2: senden, nur die eben vorgelesene Vorschau ---
  if (b.senden === true) {
    const caseId = String(b.caseId || "").trim();
    const eintrag = caseId ? _offen.get(`${clientId}|${caseId}`) : null;
    if (!eintrag) return _du({ ok: false, sent: false, message: "Ich habe gerade keinen Plan zum Senden vorbereitet. Sag mir bitte noch einmal, welchen Plan ich wem schicken soll." });
    let c = await d.getCase(caseId);
    if (!c) return _du({ ok: false, sent: false, message: "Den Entwurf finde ich nicht mehr. Geschickt habe ich nichts." });
    const gewaehlt = await gesagtesPostfach();
    if (gewaehlt) {
      await d.setCaseAbsender(caseId, gewaehlt, { by }).catch(() => {});
      c = { ...c, absenderKontoId: gewaehlt.id };
    }
    if (c.status === "resolved" || c.status === "closed") return _du({ ok: false, sent: false, message: "Diesen Plan habe ich schon geschickt." });
    if (!c.draft?.subject && !c.draft?.body && eintrag.text) {
      await d.saveCaseDraft(caseId, { channel: "email", ...eintrag.text }, { by: "Nadine" }).catch(() => {});
      c = await d.getCase(caseId) || c;
    }
    if (!String(c.draft?.subject || "").trim() && !String(c.draft?.body || "").trim()) {
      return _du({ ok: false, sent: false, message: "Der Text der Mail fehlt noch. Sag gleich noch einmal „senden“." });
    }
    const acc = d.absenderFuerVorgang(c, konten) || (konten.length === 1 ? konten[0] : null);
    const to = await adresse(c, eintrag, { op, acc }, d);
    if (!to || !acc) {
      const fragen = [];
      if (!to) fragen.push(eintrag.andere ? "Trag bitte die Adresse auf dem Handy ein." : `Für ${eintrag.empfaenger} habe ich keine E-Mail-Adresse. Trag sie bitte auf dem Handy ein.`);
      if (!acc) fragen.push(`Über welches Postfach soll sie gehen: ${aufzaehlenOder(d.kontenSprechen(konten))}? Bitte auf dem Handy antippen.`);
      return _du({
        ok: false, sent: false, ...(to ? {} : { needRecipient: true }), ...(acc ? {} : { needSender: true }),
        card: d.karte(caseId, eintrag, { brauchtAdresse: !to, konten, kontoId: acc?.id }),
        message: `${fragen.join(" ")} Dann schicke ich ${eintrag.anzahl > 1 ? "sie" : "ihn"}.`,
      });
    }
    // Hat sich die Adresse seit der Vorschau geaendert (eingetragen), sagt Clara sie vor dem Senden noch einmal.
    if (eintrag.to && to !== eintrag.to && b.adresseBestaetigt !== true) {
      eintrag.to = to;
      return _du({ ok: false, sent: false, needsConfirm: true, caseId, message: `${eintrag.anzahl > 1 ? "Sie gehen" : "Er geht"} dann an ${to}. Soll ich ${eintrag.anzahl > 1 ? "sie" : "ihn"} so schicken?` });
    }
    // Entwürfe (Michael 10.12.2026): Die Vorschau hat gesagt, dass sie nur Entwürfe sind, und gefragt. Sein Ja zum
    // Senden ist das Ja zur Freigabe: erst jetzt gibt PlanR sie frei, dann schickt Nadine.
    for (const e of eintrag.entwuerfe || []) {
      if (e.frei) continue;
      const g = d.freigeben ? await d.freigeben(e.modul, e.nummer, { stand: e.stand }) : { ok: false, meldung: "" };
      if (!g.ok) return _du({ ok: false, sent: false, message: `${gross(e.gesagt)} konnte ich nicht freigeben. ${g.meldung || ""} Geschickt habe ich nichts.`.replace(/\s+/g, " ") });
      e.frei = true;
      await d.addUpdate(caseId, { by, kind: "note", text: `${e.satz}: in PlanR freigegeben, Ja von ${by}.` }).catch(() => {});
      log.info?.(`[plan-mail] ${clientId} Vorgang ${caseId}: ${e.modul} ${e.nummer} freigegeben`);
    }
    // Variante A (Michael 09.12.2026): Die Vorschau hat gesagt, dass ein Plan mit den heutigen Preisen eine andere Summe
    // hat, und gefragt. Sein Ja zum Senden ist das Ja dazu: erst jetzt setzt PlanR den Plan auf die heutigen Preise und
    // baut das PDF neu; dann hängt es mit an.
    for (const pr of eintrag.preise || []) {
      if (pr.gesetzt) continue;
      const g = d.preiseHeute ? await d.preiseHeute(pr.modul, pr.nummer, { betrag: pr.pdf, stand: pr.stand }) : { ok: false, meldung: "" };
      if (!g.ok) return _du({ ok: false, sent: false, message: `${pr.gesagt.charAt(0).toUpperCase()}${pr.gesagt.slice(1)} konnte ich nicht auf die heutigen Preise setzen. ${g.meldung || ""} Geschickt habe ich nichts.`.replace(/\s+/g, " ") });
      pr.gesetzt = true;
      await d.addUpdate(caseId, { by, kind: "note", text: `${pr.satz}: auf die heutigen Preise gesetzt (${geld(pr.plan)} -> ${geld(pr.pdf)}), Ja von ${by}.` }).catch(() => {});
      log.info?.(`[plan-mail] ${clientId} Vorgang ${caseId}: ${pr.modul} ${pr.nummer} auf heutige Preise ${pr.plan} -> ${pr.pdf}`);
    }
    const anh = await d.anhaenge(c);
    // Wurde der Plan seit der Vorschau geändert ("mach ihn vorher fünfzig Euro teurer"), ist das PDF in PlanR älter als
    // der Plan. Clara sagt dann, woran es liegt (grund: der Satz von planPdfHolen), statt nur "konnte ich nicht anhängen".
    if (!anh.ok) return _du({ ok: false, sent: false, message: anh.message.replace("Es wurde nichts gesendet.", `${anh.grund ? `${anh.grund} ` : ""}Geschickt habe ich nichts.`) });
    if (anh.attachments.length < (eintrag.anzahl || 1)) return _du({ ok: false, sent: false, message: `Am Entwurf ${eintrag.anzahl > 1 ? "hängen nicht alle Pläne" : "hängt kein Plan"}. Geschickt habe ich nichts.` });
    const sent = await d.senden(acc.id, { to: [to], subject: String(c.draft?.subject || "Ihr Behandlungsplan"), text: String(c.draft?.body || ""), attachments: anh.attachments });
    if (!sent.ok) {
      return _du({ ok: true, sent: false, reason: sent.reason || "send_failed", message: `Das Senden hat nicht geklappt (${sent.reason || "unbekannt"}). Geschickt ist nichts, der Entwurf liegt bei Nadine.` });
    }
    _offen.delete(`${clientId}|${caseId}`);
    await d.addUpdate(caseId, { by, kind: "note", text: `Plan per Sprache freigegeben und gesendet von ${by} an ${to}, Anhang: ${anh.namen.join(", ")}${sent.dryRun ? " [Testmodus]" : ""}.` }).catch(() => {});
    await d.setStatus(caseId, "resolved", { by, note: "Plan per E-Mail geschickt (Clara)" }).catch(() => {});
    log.info?.(`[plan-mail] ${clientId} Vorgang ${caseId} gesendet (${anh.namen.length} PDF${sent.dryRun ? ", Testmodus" : ""})`);
    return _du({
      ok: true, sent: true, to, dryRun: !!sent.dryRun, anhaenge: anh.namen,
      message: eintrag.anzahl > 1
        ? `Erledigt. Nadine hat die ${eintrag.anzahl} Pläne in einer Mail an ${to} geschickt${sent.dryRun ? " (Testmodus, nichts ist rausgegangen)" : ""}.`
        : `Erledigt. Nadine hat ${eintrag.kurz?.[0] ? `den ${eintrag.kurz[0]}` : eintrag.gesagt?.[0] || eintrag.planSatz} an ${to} geschickt${sent.dryRun ? " (Testmodus, nichts ist rausgegangen)" : ""}.`,
      ...d.mitUndo("endgueltig", { label: eintrag.anzahl > 1 ? "die E-Mail mit den Plänen" : "die E-Mail mit dem Plan" }),
    });
  }

  // --- Schritt 1: Patient, Plan, Adresse; Entwurf anlegen, nichts senden ---
  const name = String(b.name || b.patient || "").trim();
  const eigen = String(b.plan || b.beschreibung || "").trim();
  const po = _patientOffen.get(clientId);
  _patientOffen.delete(clientId);
  const davor = name && po && Date.now() - po.at < _FRAGE_MS ? po : null;
  // Die Antwort auf "für welchen Patienten?" nennt oft nur den Namen: was er davor über den Plan gesagt hat, gilt weiter.
  // Nennt die Antwort selbst etwas zum Plan ("An Herrn Meier, alle drei."), gelten beide Sätze zusammen; welcher zählt,
  // entscheidet die Planwahl am Wortlaut.
  const grund = eigen && davor?.beschreibung && eigen !== davor.beschreibung
    ? `${davor.beschreibung} (Auf die Rückfrage, für welchen Patienten, sagte er: „${eigen}“)`
    : eigen || davor?.beschreibung || "";
  // Seine Antwort auf Claras Rückfrage, welcher Plan (Gespräch 09.12.2026, 17:45: "Alle zusammen in einer Mail, bitte."
  // kam nie an, Clara fragte viermal dasselbe). Sie gilt zusammen mit dem, was er davor gesagt hat; welche Pläne
  // gemeint sind, entscheidet die Planwahl an den eben genannten Plänen.
  const antwort = String(b.antwort || "").trim();
  const beschreibung = antwort && antwort !== grund
    ? `${grund ? `${grund} ` : ""}(Auf Claras Rückfrage, welchen Plan sie schicken soll, sagte er: „${antwort.slice(0, 300)}“)`
    : grund;
  // An wen es geht, hat er im Satz davor gesagt ("Schick mir mal den Schienenplan." – "Für welchen Patienten?" – "Den von
  // Herrn Meier."); das gilt weiter, auch wenn die Antwort den Plan noch einmal nennt. Die Vorschau nennt die Adresse.
  const anMich = b.anMich === true || (davor?.anMich === true && b.andereAdresse !== true);
  const andere = (b.andereAdresse === true || davor?.andere === true) && !anMich;
  const r = await d.plaeneFinden(name);
  if (r.frage) {
    if (r.grund === "nur_entwurf") return _du({ ok: false, message: `${r.frage} Geschickt habe ich nichts.` });
    if (beschreibung || anMich || andere) _patientOffen.set(clientId, { beschreibung, anMich, andere, at: Date.now() });
    const message = r.personen?.length
      ? `Ich finde Pläne für ${aufzaehlenOder(r.personen)}. Welchen Patienten meinst du? Geschickt habe ich nichts.`
      : !name ? "Für welchen Patienten ist der Plan?" : `${r.frage} Geschickt habe ich nichts.`;
    return _du({ ok: false, rueckfrage: "patient", message });
  }
  const plaene = r.plaene;
  const patient = plaene[0].patient;
  // Der Faden: der eben besprochene Plan und die Pläne, die Clara in ihrer letzten Rückfrage genannt hat.
  const zuletzt = r.zuletzt ? plaene.findIndex((x) => x.kennung === r.zuletzt) : -1;
  const merkGenannt = `${clientId}|${patient}`;
  const g = _genannt.get(merkGenannt);
  const genannt = g && Date.now() - g.at < _MS ? g.kennungen.map((k) => plaene.findIndex((x) => x.kennung === k)).filter((n) => n >= 0) : [];
  let wahl = await waehlen(beschreibung, plaene, { zuletzt, genannt });
  if (!wahl) return _du({ ok: false, message: "Die Pläne konnte ich gerade nicht auswerten. Geschickt habe ich nichts. Versuch es bitte gleich noch einmal." });
  // Siebter Probelauf 08.12.2026: auf "Meinst du den?" sagte der Arzt "Ja.", das Modell schickte dieselbe Beschreibung
  // noch einmal, und Clara fragte wieder. Hat Clara in ihrer letzten Rückfrage genau einen Plan genannt und meldet sie
  // als Tatsache, dass der Arzt zugestimmt hat (gemeint), ist er gemeint. Gesendet wird weiter erst nach der Vorschau.
  if (b.gemeint === true && genannt.length === 1) wahl = { ...wahl, passend: [genannt[0]], mehrere: false, sicher: true };
  wahl.versorgung = plaene.map((p, i) => benennung(clientId, p, wahl.versorgung?.[i]));
  // Nur ein Plan und keine Beschreibung: das ist er. Sonst muss das Modell sicher sein, sonst fragt Clara.
  const eindeutig = wahl.sicher || (plaene.length === 1 && !beschreibung && wahl.passend.length === 1);
  if (!eindeutig) {
    log.info?.(`[plan-mail] ${clientId} Rueckfrage: ${plaene.length} Plaene, passend ${wahl.passend.length}`);
    _genannt.set(merkGenannt, { at: Date.now(), kennungen: rueckfrageGenannt(plaene, wahl).map((n) => plaene[n].kennung) });
    return _du({ ok: false, rueckfrage: "plan_wahl", message: `${r.entwurfOffen ? "Der Entwurf im Eingang von PlanR hat noch kein PDF. " : ""}${rueckfrage(patient, plaene, wahl, clientId)}` });
  }
  // Mehrere Pläne in einer Mail (Michael 08.12.2026), wenn er es ausdrücklich so will; sonst genau einer.
  const gewaehlt = wahl.mehrere ? wahl.passend : [wahl.passend[0]];
  if (gewaehlt.length > MAX_PLAENE_JE_MAIL) {
    return _du({ ok: false, rueckfrage: "plan_wahl", message: `Das sind ${gewaehlt.length} Pläne für ${patient}. In eine Mail passen höchstens ${MAX_PLAENE_JE_MAIL}. Welche sollen mit? Geschickt habe ich nichts.` });
  }
  _genannt.delete(merkGenannt);
  // Der Faden in die andere Richtung: nach der Vorschau für genau einen Plan ist er der eben besprochene
  // ("mach ihn vorher noch hundert Euro teurer" braucht dann weder Patient noch Plan).
  if (gewaehlt.length === 1) d.planMerken?.(plaene[gewaehlt[0]].kennung);
  // satz: der volle Name (Vorgang, Anhang, Nadine); gesagt: wie Clara ihn spricht (nach der ersten Nennung kurz).
  const gesagt = planNennen(clientId, gewaehlt.map((n) => ({ p: plaene[n], versorgung: wahl.versorgung[n] })), plaene);
  const alleTeile = gewaehlt.map((n, i) => ({ p: plaene[n], satz: planSprechen(plaene[n], wahl.versorgung[n]), gesagt: gesagt[i] }));
  const ohneDatei = [];
  // Variante A: Pläne, deren PDF mit den heutigen Preisen eine andere Summe ergibt. Sie bleiben in der Mail; Clara nennt
  // beide Beträge, und erst das Ja zum Senden setzt sie auf die heutigen Preise.
  const preise = [];
  const entwuerfe = [];  // Michael 10.12.2026: nur Entwürfe -> Clara sagt es und gibt sie erst auf sein Ja frei
  for (const t of alleTeile) {
    if (t.p.modul === "hkp") continue;
    const da = await d.pdfPruefen(t.p.modul, t.p.nummer);
    if (!da.ok && da.summe && d.preiseHeute) preise.push({ modul: t.p.modul, nummer: t.p.nummer, ...da.summe, gesagt: t.gesagt, satz: t.satz });
    else if (!da.ok) ohneDatei.push({ ...t, meldung: da.meldung });
    if (String(t.p.status || "") === "entwurf" && d.freigeben && !ohneDatei.some((f) => f.p === t.p)) {
      entwuerfe.push({ modul: t.p.modul, nummer: t.p.nummer, stand: String(da.summe?.stand || da.stand || ""), gesagt: t.gesagt, satz: t.satz });
    }
  }
  if (ohneDatei.length && ohneDatei.length === alleTeile.length) {
    const satz = vorschauSatz(alleTeile.map((t) => t.gesagt));
    const gruende = ohneDatei.length > 1 ? ohneDatei.map((t) => `${gross(t.gesagt)}: ${t.meldung}`).join(" ") : ohneDatei[0].meldung;
    return _du({ ok: false, message: `Gefunden habe ich ${satz} für ${patient}. ${ohneDatei.length > 1 ? "Als PDF kann ich sie noch nicht anhängen." : "Als PDF kann ich ihn noch nicht anhängen:"} ${gruende} Geschickt habe ich nichts.` });
  }
  // Gespräch 09.12.2026, 17:46: drei Pläne in einer Mail, einer hatte kein passendes PDF. Clara schickte keinen und sagte
  // jedes Mal nur, woran es beim einen liegt. Jetzt nennt sie den einen mit Grund und bietet die anderen schon an.
  const teile = alleTeile.filter((t) => !ohneDatei.some((f) => f.p === t.p));
  const planSatz = vorschauSatz(teile.map((t) => t.satz));
  const sprechSatz = vorschauSatz(teile.map((t) => t.gesagt));
  const ohnePdf = ohneDatei.length
    ? `${gross(aufzaehlen(ohneDatei.map((t) => t.gesagt)))} kann ich noch nicht als PDF anhängen: ${ohneDatei.map((t) => t.meldung).join(" ")} `
    : "";

  // Eigener Vorgang je Plan-Mail: Anhang, Adresse und Entwurf gehoeren nur zu diesem Auftrag.
  let subject = { name: patient, matchStatus: "unmatched", matchMethod: null };
  const s = await d.patientFinden(patient).catch(() => null);
  if (s?.patientId) subject = { patientId: s.patientId, name: s.name || patient, matchStatus: "matched", matchMethod: s.matchMethod || "name" };
  const empfaenger = anMich ? (op?.name || "dich") : subject.name;
  // Eine neue Vorschau für denselben Patienten ersetzt die alte, nicht gesendete ("doch an eine andere Adresse",
  // "nimm noch den Implantatplan dazu"): sonst bleiben bei Nadine Entwürfe liegen, die niemand mehr will.
  for (const [k, e] of _offen) {
    if (!k.startsWith(`${clientId}|`) || e.patient !== subject.name) continue;
    _offen.delete(k);
    await d.setStatus(k.slice(clientId.length + 1), "closed", { by, note: "Durch eine neue Plan-Mail ersetzt, nicht gesendet (Clara)" }).catch(() => {});
  }
  const c0 = await d.createCase({
    subject, topic: "other", title: `${teile.length > 1 ? `${teile.length} Pläne` : "Plan"} per E-Mail an ${anMich ? by : subject.name}`, createdBy: by, status: "open",
    updates: [{ by, kind: "note", text: `Plan per Mail: ${planSatz}${beschreibung ? ` (gesagt: „${beschreibung}“)` : ""}` }],
  });
  const caseId = c0.id;
  await d.assignCase(caseId, { assignee: "Nadine", instruction: `Plan-Mail mit festem Text: ${planSatz}.`, by });
  await d.setCaseAnhaenge(caseId, teile.map((t) => (t.p.modul === "hkp"
    ? { art: "hkp", hkpId: t.p.nummer, titel: t.satz }
    : { art: "planr", modul: t.p.modul, nummer: t.p.nummer, titel: t.satz })), { by }).catch(() => {});
  await d.setActiveCase({ id: caseId, subject: { name: subject.name } }).catch(() => {});

  let vorgang = await d.getCase(caseId).catch(() => null);
  const acc = d.absenderFuerVorgang(vorgang, konten) || (konten.length > 1 ? await d.letzterAbsender(op?.id, konten) : konten[0] || null);
  if (acc) await d.setCaseAbsender(caseId, acc, { by }).catch(() => {});
  // Fester Text statt Modell (Michael 08.12.2026): Dank, "anbei übersenden wir Ihnen ...", die Pläne mit Datum. Die
  // Signatur des Postfachs hängt der Versand an; ohne Signatur steht der Name der Praxis unter dem Gruß.
  const brief = await d.brief().catch(() => ({}));
  const mitSignatur = !!String(acc?.emailSignature || acc?.emailSignatureHtml || brief?.emailSignature || brief?.emailSignatureHtml || "").trim();
  const text = planMailText({
    patient: subject.name, plaene: teile.map((t) => t.p), an: anMich ? "mich" : andere ? "andere" : "patient", sprecher: by === "Clara" ? "" : by,
    gruss: mitSignatur ? "" : [brief?.signatureName, brief?.senderName].map((x) => String(x || "").trim()).filter(Boolean).join("\n"),
    zusatz: typeof b.zusatz === "string" ? b.zusatz : "",
  });
  await d.saveCaseDraft(caseId, { channel: "email", ...text }, { by: "Nadine" }).catch(() => {});
  vorgang = await d.getCase(caseId).catch(() => vorgang);
  const eintrag = { at: Date.now(), anMich, andere, empfaenger, patient: subject.name, planSatz, anzahl: teile.length, kennung: teile[0].p.kennung, kennungen: teile.map((t) => t.p.kennung), saetze: teile.map((t) => t.satz), gesagt: teile.map((t) => t.gesagt), kurz: teile.map((t) => kurzName(t.p)), sprechSatz, text, to: "", preise, entwuerfe };
  const to = await adresse(vorgang, eintrag, { op, acc }, d);
  eintrag.to = to;
  _offen.set(`${clientId}|${caseId}`, eintrag);
  log.info?.(`[plan-mail] ${clientId} Vorgang ${caseId}: ${eintrag.kennungen.join(" + ")}${to ? "" : ", Adresse fehlt"}${andere ? ", andere Adresse" : ""}`);

  const an = anMich ? "dir" : subject.name;
  const fehlt = !to || (!acc && konten.length > 1);
  const karte = fehlt || konten.length > 1 ? d.karte(caseId, eintrag, { brauchtAdresse: !to, konten, kontoId: acc?.id }) : null;
  // Mehrere Pläne: erst sagen, dass es eine Mail ist und an wen, dann die Pläne (so liest es sich beim Zuhören leichter).
  const viele = teile.length > 1;
  const liste = aufzaehlen(eintrag.gesagt);
  // Das Anschreiben (Michael 10.12.2026: "ob die Anschreiben sitzen, Nadine vorlesen bzw. fragen, ob noch was rein
  // soll"): Clara sagt in einem Satz, was drinsteht, und fragt, ob noch etwas hinein soll. Seine Worte kommen als
  // eigener Absatz hinein (zusatz), dann sagt sie, was jetzt zusätzlich drinsteht.
  const extra = typeof b.zusatz === "string" ? b.zusatz.trim().slice(0, 1000) : "";
  const anschreiben = anMich ? "" : extra
    ? ` Im Anschreiben steht jetzt zusätzlich: „${extra}“.`
    : ` Nadine hat das Anschreiben fertig: Dank für das Vertrauen, ${viele ? "die Pläne" : "der Plan"} im Anhang, bei Fragen gern melden.`;
  const sollIch = anMich ? "Soll ich?" : extra ? "Soll Nadine sie so schicken?" : "Soll noch etwas rein, oder soll Nadine sie so schicken?";
  let message;
  if (!to && andere) {
    message = viele
      ? `Ich schicke ${teile.length} Pläne von ${subject.name} in einer Mail an eine andere Adresse: ${liste}. Trag die Adresse bitte auf dem Handy ein, dann sag „senden“.`
      : `Ich schicke ${sprechSatz} von ${subject.name} an eine andere Adresse. Trag sie bitte auf dem Handy ein, dann sag „senden“.`;
  } else if (!to) {
    message = `Für ${anMich ? "dich" : an} habe ich keine E-Mail-Adresse. Trag sie bitte auf dem Handy ein, dann schicke ich ${sprechSatz}.`;
  } else {
    message = viele
      ? `Ich würde ${an} ${teile.length} Pläne${anMich ? ` von ${subject.name}` : ""} in einer Mail schicken, an ${to}: ${liste}.${anschreiben} ${sollIch}`
      : `Ich würde ${an} ${sprechSatz}${anMich ? ` von ${subject.name}` : ""} schicken, an ${to}.${anschreiben} ${sollIch}`;
  }
  if (preise.length) {
    const preisSatz = preise.map((pr) => `${/^den /.test(pr.gesagt) ? pr.gesagt.replace(/^den /, "Beim ") : `Bei ${pr.gesagt}`} stimmt die Summe nicht mehr: Im Plan stehen ${geld(pr.plan)}, mit den heutigen Preisen sind es ${geld(pr.pdf)}.`).join(" ");
    message = `${preisSatz} Wenn du ja sagst, setze ich ${preise.length > 1 ? "sie" : "ihn"} auf die heutigen Preise und schicke ${teile.length > 1 ? "alle" : "ihn"}. ${message}`;
  }
  if (entwuerfe.length) {
    const n = entwuerfe.length;
    const alle = n === teile.length;
    message = `Achtung: ${alle && n > 1 ? "Alle sind" : `${gross(aufzaehlen(entwuerfe.map((e) => e.gesagt.replace(/^den /, "der "))))} ${n > 1 ? "sind" : "ist"}`} nur ${n > 1 ? "Entwürfe" : "ein Entwurf"}. Wenn du ja sagst, gebe ich ${n > 1 ? "sie" : "ihn"} frei, und Nadine schickt ${teile.length > 1 ? "alles" : "ihn"} raus. ${message}`;
  }
  if (ohnePdf) message = `${ohnePdf}${teile.length > 1 ? "Die anderen" : "Den anderen"} kann ich schon schicken. ${message}`;
  if (!acc && konten.length > 1) message += ` Über welches Postfach soll die Mail gehen: ${aufzaehlenOder(d.kontenSprechen(konten))}? Bitte auf dem Handy antippen.`;
  return _du({
    ok: true, caseId, vorschau: true, plan: eintrag.kennung, plaene: eintrag.kennungen, ...(to ? { to } : { needRecipient: true }),
    ...(karte ? { card: karte } : {}), message,
  });
}
