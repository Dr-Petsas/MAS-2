// Praxis-Einrichtung mit Clara: Teil "besuchsgruende" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { hauptStandort, istJa, kurz, s, zimmerSchluessel } from "./basis.js";

// ── Besuchsgruende (Praxis-Ebene, 04.12.2026) ────────────────────────────────
// Online buchbar an/aus und Dauer. Clara liefert Name und Wunsch; hier wird nur genau verglichen.
// Wird ein Grund online geschaltet, kommt er in die Sprechzeiten, die Clara angelegt hat (Slot-ID "clara-...");
// von Hand gepflegte Sprechzeiten bleiben unberuehrt.

/** Aenderungswuensche pruefen. Rein, damit testbar. Liefert { aenderungen: [{ id, name, online?, dauer? }], unbekannt, fehler }. */
export function besuchsgrundAenderungen(eingabe, liste) {
  const aenderungen = [], unbekannt = [], fehler = [];
  for (const e of Array.isArray(eingabe) ? eingabe.slice(0, 60) : []) {
    const name = kurz(e?.name, 80);
    if (!name) continue;
    const v = liste.find((x) => zimmerSchluessel(x.name) === zimmerSchluessel(name));
    if (!v) { unbekannt.push(name); continue; }
    const a = { id: v.id, name: v.name };
    if (e.online != null && e.online !== "") a.online = istJa(e.online);
    if (e.dauer != null && e.dauer !== "") {
      const d = Number(e.dauer);
      if (!Number.isInteger(d) || d < 5 || d > 480 || d % 5) { fehler.push(`${v.name}: Dauer in 5-Minuten-Schritten zwischen 5 und 480`); continue; }
      a.dauer = d;
    }
    if (a.online === undefined && a.dauer === undefined) continue;
    const bisher = aenderungen.find((x) => x.id === v.id);
    if (bisher) Object.assign(bisher, a); else aenderungen.push(a);
  }
  return { aenderungen, unbekannt, fehler };
}

export function besuchsgruendeKarte(liste, aenderungen = [], { vorschau = false } = {}) {
  const je = new Map(aenderungen.map((a) => [a.id, a]));
  const gruende = [...liste].sort((a, b) => a.cardinality - b.cardinality || a.name.localeCompare(b.name, "de")).slice(0, 80).map((v) => {
    const a = je.get(v.id) || {};
    const online = a.online ?? v.allowOnlineBooking;
    const dauer = a.dauer ?? v.duration;
    return { name: v.name, online, dauer, ...(a.online !== undefined && a.online !== v.allowOnlineBooking ? { onlineNeu: true } : {}), ...(a.dauer !== undefined && a.dauer !== v.duration ? { dauerNeu: true, dauerVorher: v.duration } : {}) };
  });
  const an = gruende.filter((g) => g.online).length;
  return {
    kind: "besuchsgruende", tag: vorschau ? "Einrichtung · Vorschau" : "Einrichtung", title: "Besuchsgründe",
    heading: `${an} von ${gruende.length} online buchbar`, gruende,
    satzOnline: "Besuchsgrund {name}: online buchbar {wert}.", satzDauer: "Besuchsgrund {name} dauert {wert} Minuten.",
    footer: vorschau ? "Clara mit Ja bestätigen · Schalter und Minuten antippen" : "Nur grob prüfen · Recalls, Folgetermine und Texte am Praxis-PC",
  };
}

export async function besuchsgruende(cid, body, d, { mitUndo }) {
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const liste = await d.besuchsgruendeListe(cid, standort.id);
  if (!liste.length) return { ok: false, status: "fehler", grund: "keine_besuchsgruende", sagen: "Die Praxis hat noch keine Besuchsgründe. Zuerst die Fachgruppe einspielen." };
  const { aenderungen, unbekannt, fehler } = besuchsgrundAenderungen(body.aenderungen, liste);
  if (!aenderungen.length && !unbekannt.length && !fehler.length) {
    const an = liste.filter((v) => v.allowOnlineBooking);
    return {
      ok: true, status: "auswahl", besuchsgruende: liste.map((v) => ({ name: v.name, online: v.allowOnlineBooking, dauer: v.duration })),
      card: besuchsgruendeKarte(liste),
      // Michael 04.12.2026: Besuchsgruende kommen fertig aus dem Fachgruppen-Paket; hier nur grob drueberschauen.
      // Das eigentliche Einrichten (Recalls, Folgetermine, Texte) ist am Praxis-PC bequemer.
      sagen: `Die Praxis hat ${liste.length} Besuchsgründe, ${an.length} davon online buchbar. Schauen Sie nur grob, ob die Zeiten passen. Alles Weitere, auch Recalls und Folgetermine, richten Sie am besten am Praxis-PC ein, das ist bequemer.`,
    };
  }
  if (unbekannt.length || fehler.length) {
    return {
      ok: false, status: "rueckfrage", unbekannt, fehler, besuchsgruende: liste.map((v) => v.name), card: besuchsgruendeKarte(liste, aenderungen, { vorschau: true }),
      sagen: [unbekannt.length ? `${unbekannt.join(" und ")} finde ich nicht unter den Besuchsgründen.` : "", fehler.join(". ")].filter(Boolean).join(" ") + " Welchen meinen Sie?",
    };
  }
  const text = aenderungen.map((a) => [a.name, a.online === undefined ? "" : a.online ? "online buchbar" : "nicht mehr online", a.dauer ? `${a.dauer} Minuten` : ""].filter(Boolean).join(" ")).join(", ");
  if (!istJa(body.bestaetigt)) {
    return { ok: true, status: "vorschau", bestaetigungNoetig: true, aenderungen, card: besuchsgruendeKarte(liste, aenderungen, { vorschau: true }), sagen: `Ich ändere: ${text}. Soll ich?` };
  }
  const vorher = Object.fromEntries(aenderungen.map((a) => { const v = liste.find((x) => x.id === a.id); return [a.id, { allowOnlineBooking: v.allowOnlineBooking, duration: v.duration }]; }));
  // Neu online: in Claras Sprechzeiten aufnehmen, damit Patienten ihn dort auch buchen koennen.
  const neuOnline = aenderungen.filter((a) => a.online === true && !vorher[a.id].allowOnlineBooking).map((a) => a.id);
  const kalenderVorher = [];
  if (neuOnline.length) {
    for (const k of await d.kalender(cid, standort.id)) {
      const slots = Array.isArray(k.availabilitySlots) ? k.availabilitySlots : [];
      if (!slots.some((x) => s(x?.id).startsWith("clara-"))) continue;
      kalenderVorher.push({ id: k.id, availabilitySlots: slots });
      const neu = slots.map((x) => {
        if (!s(x?.id).startsWith("clara-")) return x;
        const da = new Set((x.allowedVisitMotives || []).map((m) => m.visitMotiveId));
        return { ...x, allowedVisitMotives: [...(x.allowedVisitMotives || []), ...neuOnline.filter((id) => !da.has(id)).map((id) => ({ visitMotiveId: id, patientTypes: ["all"] }))] };
      });
      await d.kalenderAendern(cid, standort.id, k.id, { availabilitySlots: neu });
    }
  }
  const sicherung = await d.sicherungAnlegen(cid, { art: "besuchsgruende", locationId: standort.id, vorher, kalender: kalenderVorher });
  for (const a of aenderungen) {
    const patch = {};
    if (a.online !== undefined) patch.allowOnlineBooking = a.online;
    if (a.dauer !== undefined) patch.duration = a.dauer;
    await d.besuchsgrundAendern(cid, standort.id, a.id, patch);
  }
  const neuListe = liste.map((v) => { const a = aenderungen.find((x) => x.id === v.id); return a ? { ...v, allowOnlineBooking: a.online ?? v.allowOnlineBooking, duration: a.dauer ?? v.duration } : v; });
  return {
    ok: true, status: "ok", aenderungen, card: besuchsgruendeKarte(neuListe),
    sagen: `Erledigt: ${text}.`,
    ...mitUndo("einrichtung", { id: `besuchsgruende:${sicherung}`, label: "die Besuchsgründe" }),
  };
}
