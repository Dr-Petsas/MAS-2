// Praxis-Einrichtung mit Clara: Teil "cockpit" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { PRAXIS_FELDER, ROLLEN, hatZeiten, hauptStandort, personName, s, wochenMinuten } from "./basis.js";
import { benachrichtigungenStand } from "./benachrichtigungen.js";
import { clonrMeinStand } from "./clonr.js";
import { appsLesen } from "./freischaltung.js";
import { modulPunkte } from "./module.js";
import { FACHGRUPPEN } from "./praxis.js";

/**
 * Zwei Ebenen (Michael 04.12.2026): die Praxis-Ebene macht EINER fuer alle, die persoenliche Ebene jeder
 * Behandler fuer sich. Rein, damit testbar.
 *   praxis:      Praxisdaten, Fachgruppe (Besuchsgruende, Dokumente, ClonR-Skripte), Mitarbeiter
 *   persoenlich: eigener Kalender, eigene Sprechzeiten, bei Behandlern Foto und Unterschrift (nur mit bekanntem Sprecher)
 */
export function offenePunkte({ standort, mitarbeiter, kalender, besuchsgruende, ich = null, apps = null }) {
  const calendr = apps?.calendr !== false;
  const praxis = [];
  const fehlt = ["name", "street", "postalCode", "city", "phoneNumber"].filter((f) => !s(standort?.[f]));
  if (fehlt.length) praxis.push({ ebene: "praxis", punkt: "praxis", text: `Praxisdaten: es fehlt ${fehlt.map((f) => PRAXIS_FELDER[f]).join(", ")}` });
  if (calendr && !besuchsgruende) praxis.push({ ebene: "praxis", punkt: "fachgruppe", text: "Fachgruppe: noch nicht gewählt (Besuchsgründe, Dokumente, ClonR-Skripte)" });
  if (!mitarbeiter.length) praxis.push({ ebene: "praxis", punkt: "mitarbeiter", text: "Mitarbeiter: noch niemand angelegt" });

  const persoenlich = [];
  if (ich) {
    const meine = kalender.filter((k) => s(k.userId) === s(ich.id) || (Array.isArray(ich.calendarIds) && ich.calendarIds.includes(k.id)));
    if (!meine.length) persoenlich.push({ ebene: "persoenlich", punkt: "kalender", text: "Ihr Kalender: noch keiner" });
    else if (calendr && !meine.some(hatZeiten)) persoenlich.push({ ebene: "persoenlich", punkt: "sprechzeiten", text: "Ihre Sprechzeiten: noch keine eingetragen" });
    if (s(ich.role) === "doctor") {
      if (!s(ich.avatarUrl)) persoenlich.push({ ebene: "persoenlich", punkt: "foto", text: "Ihr Foto: noch keines" });
      if (!s(ich.signature)) persoenlich.push({ ebene: "persoenlich", punkt: "unterschrift", text: "Ihre Unterschrift: noch keine" });
    }
  } else if (!kalender.length) {
    praxis.push({ ebene: "praxis", punkt: "kalender", text: "Kalender: noch keiner angelegt" });
  }
  return [...praxis, ...persoenlich];
}

export function standSagen({ standort, mitarbeiter, offen, praxisVon, ich }) {
  const teile = [];
  const praxisOffen = offen.filter((o) => o.ebene === "praxis");
  const meinOffen = offen.filter((o) => o.ebene === "persoenlich");
  const vonAnderem = praxisVon?.name && (!ich || s(praxisVon.userId) !== s(ich.id));
  if (!praxisOffen.length && vonAnderem) {
    teile.push(`Die Praxis hat ${praxisVon.name} schon eingerichtet.`);
  } else {
    teile.push(standort?.name ? `Die Praxis heißt ${standort.name}.` : "Die Praxis hat noch keinen Namen.");
    teile.push(mitarbeiter.length === 1 ? "Es gibt einen Mitarbeiter." : `Es gibt ${mitarbeiter.length} Mitarbeiter.`);
  }
  if (!offen.length) teile.push(ich ? "Für Sie ist alles eingerichtet." : "Die Grundeinrichtung ist vollständig.");
  else {
    if (praxisOffen.length) teile.push(`Für die Praxis fehlt noch: ${praxisOffen.map((o) => o.text.split(":")[0]).join(", ")}.`);
    if (meinOffen.length) teile.push(`${praxisOffen.length ? "Und für Sie" : "Für Sie fehlt nur noch"}: ${meinOffen.map((o) => o.text.split(":")[0].replace(/^Ihre?\s+/, "")).join(", ")}.`);
  }
  return teile.join(" ");
}

/**
 * Einrichtungs-Cockpit fuer den Flipscreen (Michael 04.12.2026: "die Einstellungen Punkt fuer Punkt, 10 mal cooler
 * per Sprache und Flipscreen"). Gruppen in der Reihenfolge des Pickadoc-Menues; jeder Punkt hat `sagen`: den Satz,
 * den das Handy beim Antippen an Clara schickt. Rein, damit testbar.
 */
export function einrichtungsKarte({ standort, mitarbeiter, kalender, besuchsgruende, buchbar = 0, zimmer = [], fachgruppe = "", ich = null, module = null, clonr = null, apps = null }) {
  const an = (app) => apps?.[app] !== false;
  const fehlt = ["name", "street", "postalCode", "city", "phoneNumber"].filter((f) => !s(standort?.[f]));
  const zahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  const gruppen = [
    { titel: "Meine Praxis", punkte: [
      { punkt: "praxis", titel: "Praxisdaten", erledigt: !fehlt.length,
        wert: fehlt.length ? `fehlt: ${fehlt.map((f) => PRAXIS_FELDER[f]).join(", ")}` : s(standort?.name),
        sagen: "Ich möchte die Praxisdaten einrichten." },
      { punkt: "mitarbeiter", titel: "Team", erledigt: mitarbeiter.length > 1,
        wert: zahl(mitarbeiter.length, "Person", "Personen"), sagen: "Ich möchte Mitarbeiter anlegen." },
      { punkt: "zimmer_praxis", titel: "Zimmer", erledigt: zimmer.length > 0,
        wert: zimmer.length ? zahl(zimmer.length, "Zimmer", "Zimmer") : "noch keine", sagen: "Welche Zimmer hat die Praxis?" },
    ] },
    { titel: "CalendR", app: "calendr", punkte: [
      { punkt: "fachgruppe", titel: "Fachgruppe", erledigt: besuchsgruende > 0,
        wert: FACHGRUPPEN[s(fachgruppe)] || (besuchsgruende > 0 ? "Besuchsgründe vorhanden" : "noch nicht gewählt"),
        sagen: "Ich möchte die Fachgruppe einspielen." },
      { punkt: "buchung", titel: "Online-Buchung", erledigt: buchbar > 0,
        wert: buchbar ? `${zahl(buchbar, "Besuchsgrund", "Besuchsgründe")} online` : "nichts online buchbar",
        sagen: "Welche Besuchsgründe sind online buchbar?" },
    ] },
    { titel: "Benachrichtigungen", app: "calendr", punkte: [
      (() => {
        const ns = benachrichtigungenStand(standort?.notificationsSettings);
        const an = [ns.confirmationSmsEnabled && "Bestätigung", ns.firstReminderEnabled && `Erinnerung ${ns.firstReminderHoursBefore} h`, ns.recallSmsEnabled && "Recall"].filter(Boolean);
        return { punkt: "benachrichtigungen", titel: "SMS an Patienten", erledigt: !!(standort?.notificationsSettings && typeof standort.notificationsSettings === "object"),
          wert: an.length ? an.join(", ") : "alles aus", sagen: "Welche SMS bekommen unsere Patienten?" };
      })(),
    ] },
  ];
  if (ich) {
    const meine = kalender.filter((k) => s(k.userId) === s(ich.id) || (Array.isArray(ich.calendarIds) && ich.calendarIds.includes(k.id)));
    const min = meine.reduce((m, k) => m + wochenMinuten(k.availabilitySlots), 0);
    const meineZimmer = zimmer.filter((z) => Array.isArray(ich.roomIds) && ich.roomIds.includes(z.id));
    const punkte = [
      { punkt: "kalender", titel: "Kalender", erledigt: meine.length > 0, wert: meine.length ? s(meine[0].name) || "vorhanden" : "noch keiner",
        sagen: "Ich brauche einen eigenen Kalender." },
      an("calendr") && { punkt: "sprechzeiten", titel: "Sprechzeiten", erledigt: min > 0,
        wert: min ? `${Math.round(min / 6) / 10} h pro Woche`.replace(".", ",") : "noch keine", sagen: "Ich möchte meine Sprechzeiten einstellen." },
      { punkt: "zimmer", titel: "Meine Zimmer", erledigt: meineZimmer.length > 0,
        wert: meineZimmer.length ? meineZimmer.map((z) => z.name).join(", ") : "keine zugeordnet", sagen: "Ich möchte meine Zimmer festlegen." },
    ].filter(Boolean);
    if (s(ich.role) === "doctor") {
      punkte.push({ punkt: "foto", titel: "Foto", erledigt: !!s(ich.avatarUrl), wert: s(ich.avatarUrl) ? "hinterlegt" : "noch keines", sagen: "Nimm mein Foto auf." });
      if (clonr && an("clonr")) punkte.push({ punkt: "clonr", titel: "ClonR", erledigt: !!clonr.avatar && clonr.stimmeFertig && clonr.videos > 0,
        wert: [clonr.avatar ? "Foto ✓" : "Foto fehlt", clonr.stimmeFertig ? "Stimme ✓" : "Stimme fehlt", `${clonr.videos} ${clonr.videos === 1 ? "Video" : "Videos"}`].join(" · "),
        sagen: "Ich möchte meinen ClonR einrichten." });
      punkte.push({ punkt: "unterschrift", titel: "Unterschrift", erledigt: !!s(ich.signature), wert: s(ich.signature) ? "hinterlegt" : "noch keine", sagen: "Ich möchte meine Unterschrift hinterlegen." });
    }
    gruppen.push({ titel: "Für Sie", punkte });
  }
  const zusatz = modulPunkte(module, apps);
  if (zusatz.length) gruppen.push({ titel: "Zusatzmodule", optional: true, punkte: zusatz });
  for (let i = gruppen.length - 1; i >= 0; i--) if (gruppen[i].app && !an(gruppen[i].app)) gruppen.splice(i, 1);
  for (const g of gruppen) delete g.app;
  const alle = gruppen.filter((g) => !g.optional).flatMap((g) => g.punkte);
  const erledigt = alle.filter((p) => p.erledigt).length;
  const naechster = alle.find((p) => !p.erledigt);
  return {
    kind: "einrichtung", tag: "Einrichtung", title: s(standort?.name) || "Ihre Praxis",
    gruppen, erledigt, gesamt: alle.length, naechster: naechster ? naechster.punkt : "",
    footer: "Punkt antippen oder Clara sagen, womit es weitergeht",
  };
}

export async function stand(cid, body, d) {
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort. Den legt Pickadoc beim Vertragsabschluss an; bitte melden Sie sich beim Support." };
  const [mitarbeiter, kalender, besuchsgruende, liste, buchbar, zimmer, module, clonrDaten, apps] = await Promise.all([
    d.mitarbeiter(cid), d.kalender(cid, standort.id), d.besuchsgruende(cid, standort.id), d.einrichtungLesen(cid),
    d.buchbareBesuchsgruende ? d.buchbareBesuchsgruende(cid, standort.id).catch(() => []) : [],
    d.zimmer ? d.zimmer(cid, standort.id).catch(() => []) : [],
    d.module ? d.module(cid, standort.id).catch(() => null) : null,
    d.clonrStand ? d.clonrStand(cid, standort.id).catch(() => null) : null,
    appsLesen(cid, standort.id, d),
  ]);
  const ich = s(body.userId) ? mitarbeiter.find((u) => u.id === s(body.userId)) || null : null;
  const offen = offenePunkte({ standort, mitarbeiter, kalender, besuchsgruende, ich, apps });
  const nichtGebucht = Object.entries(apps).filter(([, x]) => !x).map(([k]) => k);
  return {
    ok: true,
    status: "ok",
    nichtGebucht,
    praxis: Object.fromEntries(Object.keys(PRAXIS_FELDER).map((f) => [f, s(standort[f])])),
    praxisVon: liste?.praxisVon?.name ? { name: s(liste.praxisVon.name) } : null,
    fachgruppe: s(liste?.fachgruppe) ? { key: s(liste.fachgruppe), name: FACHGRUPPEN[s(liste.fachgruppe)] || s(liste.fachgruppe) } : null,
    fachgruppen: besuchsgruende ? null : Object.entries(FACHGRUPPEN).map(([key, name]) => ({ key, name })),
    mitarbeiter: mitarbeiter.map((u) => ({
      name: personName({ titel: u.title, vorname: u.firstName, nachname: u.lastName }) || s(u.email),
      rolle: ROLLEN[u.role] || s(u.role),
      kalender: Array.isArray(u.calendarIds) && u.calendarIds.length > 0,
    })),
    kalender: kalender.map((k) => ({ name: s(k.name), sprechzeiten: hatZeiten(k) })),
    offen,
    card: einrichtungsKarte({ standort, mitarbeiter, kalender, besuchsgruende, buchbar: buchbar.length, zimmer, fachgruppe: liste?.fachgruppe, ich, module, apps,
      clonr: ich && clonrDaten ? clonrMeinStand({ ich, kalender, stand: clonrDaten }) : null }),
    sagen: standSagen({ standort, mitarbeiter, offen, praxisVon: liste?.praxisVon, ich }),
  };
}
