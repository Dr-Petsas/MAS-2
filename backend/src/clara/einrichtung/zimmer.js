// Praxis-Einrichtung mit Clara: Teil "zimmer" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { auswahlKarte, hauptStandort, istJa, kurz, s, zimmerSchluessel } from "./basis.js";

/** Namen -> { treffer: [zimmer], neu: [namen] }, ohne Doppelte. Rein, damit testbar. */
export function zimmerZuordnen(namen, vorhanden) {
  const treffer = [], neu = [], gesehen = new Set();
  for (const roh of Array.isArray(namen) ? namen : []) {
    const k = zimmerSchluessel(roh);
    if (!k || gesehen.has(k)) continue;
    gesehen.add(k);
    const z = vorhanden.find((x) => zimmerSchluessel(x.name) === k);
    if (z) treffer.push(z); else neu.push(kurz(roh, 60));
  }
  return { treffer, neu };
}

export function zimmerKarte(alle, meine, { neu = [], vorschau = false } = {}) {
  const ids = new Set(meine.map((z) => z.id));
  return auswahlKarte({
    tag: vorschau ? "Einrichtung · Vorschau" : "Einrichtung", title: "Behandlungszimmer",
    heading: alle.length || neu.length ? "In welchen Zimmern arbeiten Sie?" : "Noch keine Zimmer angelegt. Sagen Sie Clara die Namen.",
    mehrfach: true, satz: "Ich arbeite in diesen Zimmern: {liste}.",
    optionen: [...alle.map((z) => ({ text: z.name, gewaehlt: ids.has(z.id) })), ...neu.map((n) => ({ text: n, gewaehlt: true, neu: true, unter: "wird neu angelegt" }))],
    footer: vorschau ? "Prüfen und Clara mit Ja bestätigen · oder antippen und Fertig" : "",
  });
}

export async function zimmer(cid, body, d, { mitUndo }) {
  const uid = s(body.userId);
  if (!uid) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich weiß nicht, wer gerade spricht. Zimmer ordne ich nur dem eigenen Zugang zu; bitte das Gerät mit Ihrem Zugang koppeln." };
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const [mitarbeiter, alle] = await Promise.all([d.mitarbeiter(cid), d.zimmer(cid, standort.id)]);
  const ich = mitarbeiter.find((u) => u.id === uid);
  if (!ich) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich finde Ihren Zugang in dieser Praxis nicht." };
  alle.sort((a, b) => a.cardinality - b.cardinality || a.name.localeCompare(b.name, "de"));
  const bisher = alle.filter((z) => Array.isArray(ich.roomIds) && ich.roomIds.includes(z.id));
  const namenListe = alle.map((z) => z.name).join(", ");

  const gewuenscht = Array.isArray(body.zimmer) ? body.zimmer : [];
  if (!gewuenscht.length) {
    return {
      ok: true, status: "auswahl", zimmer: alle.map((z) => z.name), meine: bisher.map((z) => z.name),
      card: zimmerKarte(alle, bisher),
      sagen: alle.length
        ? `Die Praxis hat diese Zimmer: ${namenListe}.${bisher.length ? ` Ihnen zugeordnet: ${bisher.map((z) => z.name).join(", ")}.` : ""} In welchen arbeiten Sie?`
        : "Die Praxis hat noch keine Behandlungszimmer. Wie heißen Ihre Zimmer?",
    };
  }
  const { treffer, neu } = zimmerZuordnen(gewuenscht, alle);
  if (neu.length && ich.isAdmin !== true) {
    return {
      ok: false, status: "rueckfrage", unbekannt: neu, zimmer: alle.map((z) => z.name),
      sagen: `${neu.join(" und ")} gibt es in der Praxis nicht.${alle.length ? ` Vorhanden sind: ${namenListe}.` : ""} Neue Zimmer legt ein Praxis-Admin an.`,
    };
  }
  const neuText = neu.length ? ` Neu angelegt ${neu.length > 1 ? "werden" : "wird"} ${neu.join(" und ")}.` : "";
  const alleNamen = [...treffer.map((z) => z.name), ...neu];
  if (!istJa(body.bestaetigt)) {
    return {
      ok: true, status: "vorschau", bestaetigungNoetig: true, zimmer: alleNamen,
      card: zimmerKarte(alle, treffer, { neu, vorschau: true }),
      sagen: `Ich ordne Ihnen diese Zimmer zu: ${alleNamen.join(", ")}.${neuText}${bisher.length ? " Die bisherige Zuordnung ersetze ich." : ""} Soll ich?`,
    };
  }
  let n = alle.reduce((m, z) => Math.max(m, z.cardinality), 0);
  const angelegt = [];
  for (const name of neu) angelegt.push({ id: await d.zimmerAnlegen(cid, standort.id, { name, cardinality: ++n }), name });
  const sicherung = await d.sicherungAnlegen(cid, {
    art: "zimmer", userId: uid, locationId: standort.id,
    roomIds: Array.isArray(ich.roomIds) ? ich.roomIds : [], angelegt: angelegt.map((z) => z.id),
  });
  const roomIds = [...treffer.map((z) => z.id), ...angelegt.map((z) => z.id)];
  await d.nutzerAendern(cid, uid, { roomIds });
  return {
    ok: true, status: "ok", zimmer: alleNamen,
    card: zimmerKarte([...alle, ...angelegt], [...treffer, ...angelegt]),
    sagen: `Erledigt. Ihre Zimmer: ${alleNamen.join(", ")}.`,
    ...mitUndo("einrichtung", { id: `zimmer:${sicherung}`, label: "die Zimmer" }),
  };
}
