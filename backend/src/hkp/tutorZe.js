// Abrechnungs-Tutor fuer Zahnersatz (Kasse und privat) und Schienen (Michael 05.12.2026: "Kann der Abrechnungs-Tutor
// alle Fachrichtungen, die momentan freigeschaltet sind?" - "Ja, der muss alle Fragen beantworten und analysieren
// koennen"). Gerechnet wird mit den Engines der PlanR-Planer (vendor/*-beratung.mjs, gebaut aus dem Zweig clara-opt):
// - Zahnersatz Kasse (HKP): Regler wie im Planer, Stufen der GOZ-Zusatzleistungen (ZUSATZ_STUFEN), Honorarfaktor.
// - Zahnersatz privat: GOZ-Stufen (ZE_GOZ_STUFEN), Laborstufen (ZE_LABOR_STUFEN), Faktor.
// - Schiene privat (Privat-KB): Faktor und Vorlagen des Planers, die dazukommen koennen.
// Welche Leistung eine Stufe bringt und was das Regelwerk nicht ansetzt, sagt die Engine; der amtliche Wortlaut der
// Gebuehr kommt aus dem ReplyR-Wissen (gesetze-im-internet.de). Nichts wird angelegt.
import * as E from "../vendor/hkp-engine-beratung.mjs";
import * as P from "../vendor/privat-ze-engine-beratung.mjs";
import * as KB from "../vendor/privat-kb-engine.mjs";
import { gebuehrAmtlich } from "../clara/replyr/konter.js";

const euro = (n) => `${Number(n || 0).toFixed(2).replace(".", ",")} €`;
const s = (x) => (x == null ? "" : String(x).trim());
const rund = (n) => Math.round(n * 100) / 100;
const FUSS = "Nur erbrachte und dokumentierte Leistungen berechnen. Rechenhilfe, keine Rechtsberatung.";
const REGEL_FAKTOR = "Über 2,3 braucht jede Position eine Begründung, über 3,5 eine schriftliche Vereinbarung vor Beginn.";

/** Musterbefund aus dem Auftrag: Pfeiler erneuerungsbeduerftig, Glieder fehlen (wie die Musterrechnung). */
export function musterBefundZe(versorgung) {
  const a = E.auftragVerstehen(versorgung);
  const befund = {};
  for (const x of [a, ...(a.teile || [])]) {
    for (const z of x.pfeiler || []) befund[z] = "ww";
    for (const z of x.glieder || []) befund[z] = "f";
  }
  return befund;
}

const gozSchluessel = (liste) => new Set(liste.filter((p) => p.ebene === "GOZ").map((p) => String(p.nr)));
const neuNr = (vorher, nachher) => [...gozSchluessel(nachher)].filter((nr) => !gozSchluessel(vorher).has(nr));

/** Stufe fuer Stufe: was kommt dazu, was kostet es mehr (gegen die Stufe davor). */
function stufenGang(stufen, rechne, positionen, betrag) {
  const gang = [];
  let vorher = rechne(0);
  for (let i = 1; i < stufen.length; i++) {
    const jetzt = rechne(i);
    const nrn = neuNr(positionen(vorher), positionen(jetzt));
    const mehr = rund(betrag(jetzt) - betrag(vorher));
    if (nrn.length && mehr > 0) gang.push({ stufe: i, titel: stufen[i].titel, text: stufen[i].leistungen || stufen[i].text || "", nrn, mehr });
    vorher = jetzt;
  }
  return { gang, oben: vorher };
}

function amtlichItems(nrn) {
  return nrn.map((nr) => gebuehrAmtlich(nr)).filter(Boolean).map((a) => ({
    text: `${a.nr}: ${a.leistung}${a.bestimmungen ? ` – ${a.bestimmungen}` : ""}`, level: "info", ...(a.quelle ? { href: a.quelle } : {}),
  }));
}

function tutorKasse(versorgung, befund) {
  const r = E.hkpEntwurf(versorgung, befund, {});
  if (r.status !== "ok") return r;
  const v = (st) => E.hkpVariante(r.plan, st);
  const basis = v({});
  const { gang, oben } = stufenGang(E.ZUSATZ_STUFEN, (i) => v({ gozZusatzStufe: i }), (x) => x.ergebnis.positionen, (x) => x.ergebnis.summen.eigenanteil);
  const hoch = v({ gozZusatzStufe: E.ZUSATZ_STUFEN.length - 1, honorarFaktor: 3.5 });
  const nicht = [...new Set(oben.ergebnis.zusatzNichtAngesetzt || [])];
  return {
    art: "Kasse", basis: basis.ergebnis.summen.eigenanteil, alle: oben.ergebnis.summen.eigenanteil, hoch: hoch.ergebnis.summen.eigenanteil,
    festzuschuss: basis.ergebnis.summen.festzuschuss, gang, nicht, maxStufe: E.ZUSATZ_STUFEN.length - 1,
  };
}

function tutorPrivat(versorgung, befund) {
  const p = P.privatZeEntwurf(versorgung, befund, {});
  if (p.status !== "ok") return p;
  const v = (rg) => P.zeVariante(p.plan, rg);
  const basis = v({});
  const goz = stufenGang(P.ZE_GOZ_STUFEN, (i) => v({ gozStufe: i }), (x) => x.honorar, (x) => x.gesamt);
  const labor = [];
  let vorher = basis;
  for (let i = 1; i < P.ZE_LABOR_STUFEN.length; i++) {
    const jetzt = v({ laborStufe: i });
    const mehr = rund(jetzt.gesamt - vorher.gesamt);
    if (mehr > 0) labor.push({ stufe: i, titel: P.ZE_LABOR_STUFEN[i].titel, text: P.ZE_LABOR_STUFEN[i].text, mehr });
    vorher = jetzt;
  }
  const maxGoz = P.ZE_GOZ_STUFEN.length - 1;
  const hoch = v({ gozStufe: maxGoz, gozFaktor: 3.5 });
  const nicht = [...new Set(goz.oben.nichtAngesetzt || [])].filter((t) => !/^Regler folgt/.test(t));
  return { art: "privat", basis: basis.gesamt, alle: goz.oben.gesamt, hoch: hoch.gesamt, gang: goz.gang, labor, nicht, maxStufe: maxGoz };
}

/** versorgung: "Krone 36 vollverblendet", "Brücke 45 auf 47"; art: kasse | privat | beide. */
export function tutorZe({ versorgung, art = "beide", befund = null } = {}) {
  const text = s(versorgung);
  if (!text) return { ok: false, status: "rueckfrage", sagen: "Um welchen Zahnersatz geht es, an welchen Zähnen?" };
  const bef = befund && Object.keys(befund).length ? befund : musterBefundZe(text);
  const teile = [], items = [], ctx = [`Abrechnungs-Tutor Zahnersatz für: ${text}. Musterbefund: ${JSON.stringify(bef)}. Nichts gespeichert.`];
  const varianten = [], gozGenannt = [], extras = [];
  for (const welche of art === "beide" ? ["kasse", "privat"] : [art === "privat" ? "privat" : "kasse"]) {
    const t = welche === "kasse" ? tutorKasse(text, bef) : tutorPrivat(text, bef);
    if (t.status === "rueckfrage") return { ok: false, status: "rueckfrage", sagen: t.frage || "Sag mir bitte die Versorgung mit Zähnen und Material." };
    const wort = welche === "kasse" ? "Eigenanteil" : "Gesamt";
    teile.push(`${welche === "kasse" ? "Über die Kasse" : "Privat"}: ${wort} ${euro(t.basis)} ohne Zusatzleistungen, ${euro(t.alle)} mit allen passenden, ${euro(t.hoch)} bei Faktor 3,5.`);
    if (t.gang.length) teile.push(`Hast du daran gedacht? ${t.gang.slice(0, 3).map((g) => `${g.titel}, GOZ ${g.nrn.join(", ")}, plus ${euro(g.mehr)}`).join("; ")}${t.gang.length > 3 ? ` und ${t.gang.length - 3} weitere` : ""}. Jeweils nur, wenn du es wirklich machst.`);
    if (t.labor?.length) teile.push(`Im Labor geht noch: ${t.labor.map((l) => `${l.titel} plus ${euro(l.mehr)}`).join("; ")}.`);
    if (t.nicht.length) teile.push(`Nicht angesetzt: ${t.nicht.slice(0, 2).map((n) => n.replace(/[.s]*$/, ".")).join(" ")}`);
    items.push({ text: `${welche === "kasse" ? "Kasse" : "Privat"}: ${wort} ${euro(t.basis)} / alle Zusatzleistungen ${euro(t.alle)} / Faktor 3,5 ${euro(t.hoch)}`, level: "ok" });
    for (const g of t.gang) items.push({ text: `${welche === "kasse" ? "Kasse" : "Privat"}, Stufe ${g.titel}: GOZ ${g.nrn.join(", ")}, plus ${euro(g.mehr)}. ${g.text}`, level: "warn" });
    for (const l of t.labor || []) items.push({ text: `Labor ${l.titel}, plus ${euro(l.mehr)}: ${l.text}`, level: "warn" });
    for (const n of t.nicht) items.push({ text: `Nicht angesetzt: ${n}`, level: "alert" });
    gozGenannt.push(...t.gang.flatMap((g) => g.nrn));
    ctx.push(`${welche}: Basis ${euro(t.basis)}, alle Zusatzleistungen ${euro(t.alle)}, Faktor 3,5 ${euro(t.hoch)}${t.festzuschuss != null ? `, Festzuschuss ${euro(t.festzuschuss)}` : ""}.`,
      ...t.gang.map((g) => `${welche} Stufe ${g.stufe} ${g.titel}: GOZ ${g.nrn.join(", ")}, plus ${euro(g.mehr)} (${g.text})`),
      ...(t.labor || []).map((l) => `${welche} Laborstufe ${l.titel}: plus ${euro(l.mehr)} (${l.text})`),
      ...t.nicht.map((n) => `${welche} nicht angesetzt: ${n}`));
    varianten.push({ welche, maxStufe: t.maxStufe });
    // Waehlbar fuer "Mach daraus einen Plan": jede Stufe (kumulativ, die hoechste gewaehlte gilt) und die Laborstufen.
    extras.push(...t.gang.map((g) => ({ id: `${welche}-stufe-${g.stufe}`, nr: `GOZ ${g.nrn.join(", ")}`, titel: g.titel, art: "stufe", planart: welche })),
      ...(t.labor || []).map((l) => ({ id: `labor-${l.stufe}`, nr: "", titel: `Labor ${l.titel}`, art: "labor", planart: welche })));
  }
  items.push(...amtlichItems([...new Set(gozGenannt)]));
  teile.push(REGEL_FAKTOR, "Die Voraussetzungen im Wortlaut stehen auf der Karte.");
  ctx.push(REGEL_FAKTOR, "Voraussetzungen nur aus diesem Wortlaut und den Stufentexten nennen; nichts dazuerfinden.");
  return {
    ok: true, status: "ok", sagen: teile.join(" "), context: ctx.join("\n"), merken: `Abrechnungs-Tutor gerechnet: ${text}`,
    card: { kind: "abrechnung_optimierung", tag: "Abrechnungs-Tutor", title: text, subtitle: "Musterrechnung mit Musterbefund, nichts gespeichert", heading: "Varianten, Zusatzleistungen und Regeln", items, footer: FUSS },
    optionen: { planart: art === "privat" || art === "kasse" ? art : "", varianten: zeVarianten(varianten), extras },
  };
}

/** grund/alle/hoch fuer beide Planer zugleich; MAS nimmt je Planart den passenden Regler (Kasse: Zusatzstufe, privat: GOZ-Stufe). */
function zeVarianten(v) {
  const max = (w) => v.find((x) => x.welche === w)?.maxStufe;
  const stufen = (welche) => ({ ...(max("kasse") != null ? { zusatzStufe: welche === "grund" ? 0 : max("kasse") } : {}),
    ...(max("privat") != null ? { gozStufe: welche === "grund" ? 0 : max("privat") } : {}) });
  return { grund: stufen("grund"), alle: stufen("alle"), hoch: { ...stufen("alle"), faktor: 3.5 } };
}

// Schienen: Vorlagen des Privat-KB-Planers, die zur Schiene dazukommen koennen (Funktionsdiagnostik, Kontrollen,
// bei der Schnarchschiene Nachadaption). Nur Vorschlaege "je nach Befund"; gerechnet wird jede mit der Engine.
const DAZU = { michigan: ["fal", "fdi", "kontrolle"], knirscher: ["fal", "kontrolle"], tiefzieh: ["kontrolle"], digital: ["fal", "fdi", "kontrolle"],
  ukps: ["ukps-titration", "kontrolle"], "ukps-resmed": ["ukps-titration", "kontrolle"], "ukps-resmed-mo": ["ukps-titration", "kontrolle"] };

/** schienen: Kennungen wie bei der Planung ("michigan", "ukps-resmed"), mehrere mit Komma. */
export function tutorSchiene({ schienen = "", abformung = "" } = {}) {
  const ids = s(schienen).split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  const titel = new Map(KB.KB_VORLAGEN.map((v) => [v.id, v.titel]));
  if (!ids.length || ids.some((id) => !titel.has(id))) return { ok: false, status: "rueckfrage", sagen: "Welche Schiene meinst du?" };
  const rechne = (vorlagen, faktor) => KB.kbEntwurf({ vorlagen, abformung }, faktor ? { einstellungen: { faktor, faFaktor: faktor } } : {});
  const basis = rechne(ids);
  if (basis.status !== "ok") return { ok: false, status: "rueckfrage", sagen: basis.frage || "Welche Schiene meinst du?" };
  const hoch = rechne(ids, 3.5);
  const dazu = [...new Set(ids.flatMap((id) => DAZU[id] || []))].filter((id) => !ids.includes(id))
    .map((id) => ({ id, titel: titel.get(id), mehr: rund(rechne([...ids, id]).zusammenfassung.summe - basis.zusammenfassung.summe) }))
    .filter((x) => x.mehr > 0);
  const name = ids.map((id) => titel.get(id)).join(", ");
  const sagen = [
    `${name}: ${euro(basis.zusammenfassung.summe)} bei Faktor 2,3, davon Labor ${euro(basis.zusammenfassung.labor)}; bei 3,5 ${euro(hoch.zusammenfassung.summe)}.`,
    dazu.length ? `Je nach Befund kann dazu: ${dazu.map((x) => `${x.titel}, plus ${euro(x.mehr)}`).join("; ")}. Nur, wenn du es wirklich machst.` : "",
    REGEL_FAKTOR,
  ].filter(Boolean).join(" ");
  return {
    ok: true, status: "ok", sagen, merken: `Abrechnungs-Tutor gerechnet: ${name}`,
    context: [`Abrechnungs-Tutor Schiene: ${name}. Nichts gespeichert.`, sagen, ...(basis.hinweise || []).map((h) => `Engine: ${h}`)].join("\n"),
    card: { kind: "abrechnung_optimierung", tag: "Abrechnungs-Tutor", title: name, subtitle: "Musterrechnung, nichts gespeichert", heading: "Varianten und was dazukommen kann",
      items: [{ text: `Faktor 2,3: ${euro(basis.zusammenfassung.summe)} (Labor ${euro(basis.zusammenfassung.labor)})`, level: "info" },
        { text: `Faktor 3,5: ${euro(hoch.zusammenfassung.summe)} (Begründung je Position)`, level: "ok" },
        ...dazu.map((x) => ({ text: `Dazu je nach Befund: ${x.titel}, plus ${euro(x.mehr)}`, level: "warn" }))], footer: FUSS },
    optionen: { planart: "schiene", varianten: { grund: { faktor: 2.3 }, alle: { faktor: 2.3, extras: dazu.map((x) => `vorlage-${x.id}`) }, hoch: { faktor: 3.5 } },
      extras: dazu.map((x) => ({ id: `vorlage-${x.id}`, nr: "", titel: x.titel, art: "vorlage", planart: "schiene" })) },
  };
}
