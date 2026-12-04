// Praxis-Einrichtung mit Clara: Teil "cockpit" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { PRAXIS_FELDER, ROLLEN, hatZeiten, hauptStandort, listeSatzDe, personName, s, wochenMinuten } from "./basis.js";
import { benachrichtigungenStand } from "./benachrichtigungen.js";
import { clonrMeinStand } from "./clonr.js";
import { APP_NAME, appsLesen } from "./freischaltung.js";
import { MODUL_APPS, modulSchritte } from "./module.js";
import { FACHGRUPPEN } from "./praxis.js";

/**
 * Reihenfolge (Michael 04.12.2026: "zu Beginn macht Clara Stammdaten, Zugangsdaten, Mitarbeiter, Raeume und SignR.
 * Und was noch zu Clara gehoert wie Besuchsgruende online etc. und erst danach zu den gebuchten Modulen"):
 *   Phase 1 Grundlagen:      Praxisdaten, Team mit Zugaengen, Zimmer, Fachgruppe (Besuchsgruende + Dokumente), SignR
 *   Phase 2 Clara & CalendR: Online-Buchung, Benachrichtigungen; dazu je Behandler Kalender, Sprechzeiten, Zimmer, Foto, Unterschrift
 *   Phase 3 Gebuchte Module: ClonR, Telefon, Self-Check-in - nur was gebucht ist
 * Zwei Ebenen bleiben: die Praxis-Ebene macht EINER fuer alle, die persoenliche jeder Behandler fuer sich. Rein, damit testbar.
 */
export function offenePunkte({ standort, mitarbeiter, kalender, besuchsgruende, ich = null, apps = null, module = null, clonr = null }) {
  const an = (app) => apps?.[app] !== false;
  const praxis = [];
  const fehlt = ["name", "street", "postalCode", "city", "phoneNumber"].filter((f) => !s(standort?.[f]));
  if (fehlt.length) praxis.push({ ebene: "praxis", punkt: "praxis", text: `Praxisdaten: es fehlt ${fehlt.map((f) => PRAXIS_FELDER[f]).join(", ")}` });
  if (!mitarbeiter.length) praxis.push({ ebene: "praxis", punkt: "mitarbeiter", text: "Mitarbeiter: noch niemand angelegt" });
  if (!besuchsgruende) praxis.push({ ebene: "praxis", punkt: "fachgruppe", text: "Fachgruppe: noch nicht gewählt (Besuchsgründe, Dokumente, ClonR-Skripte)" });
  else if (an("signr") && module?.dokumente === 0) praxis.push({ ebene: "praxis", punkt: "modul_dokumente", text: "SignR-Dokumente: noch keine" });

  const persoenlich = [];
  if (ich) {
    const meine = kalender.filter((k) => s(k.userId) === s(ich.id) || (Array.isArray(ich.calendarIds) && ich.calendarIds.includes(k.id)));
    if (!meine.length) persoenlich.push({ ebene: "persoenlich", punkt: "kalender", text: "Dein Kalender: noch keiner" });
    else if (an("calendr") && !meine.some(hatZeiten)) persoenlich.push({ ebene: "persoenlich", punkt: "sprechzeiten", text: "Deine Sprechzeiten: noch keine eingetragen" });
    if (s(ich.role) === "doctor") {
      if (!s(ich.avatarUrl)) persoenlich.push({ ebene: "persoenlich", punkt: "foto", text: "Dein Foto: noch keines" });
      if (!s(ich.signature)) persoenlich.push({ ebene: "persoenlich", punkt: "unterschrift", text: "Deine Unterschrift: noch keine" });
    }
  } else if (!kalender.length) {
    praxis.push({ ebene: "praxis", punkt: "kalender", text: "Kalender: noch keiner angelegt" });
  }
  const modul = modulSchritte({ apps, module, clonr, ich }).filter((p) => !p.erledigt)
    .map((p) => ({ ebene: "modul", punkt: p.punkt, app: p.app, text: `${p.titel}: ${p.wert}` }));
  return [...praxis, ...persoenlich, ...modul];
}

const namen = (liste) => listeSatzDe(liste.map((o) => o.text.split(":")[0].replace(/^(Ihre?|Deine?)\s+/, "")));

export function standSagen({ standort, mitarbeiter, offen, praxisVon, ich, neu = [], wunsch = "" }) {
  const teile = [];
  const praxisOffen = offen.filter((o) => o.ebene === "praxis");
  const meinOffen = offen.filter((o) => o.ebene === "persoenlich");
  const modulOffen = offen.filter((o) => o.ebene === "modul");
  const vonAnderem = praxisVon?.name && (!ich || s(praxisVon.userId) !== s(ich.id));
  const neuNamen = neu.map((a) => APP_NAME[a] || a);
  if (neuNamen.length) teile.push(`Neu freigeschaltet: ${listeSatzDe(neuNamen)}.`);
  if (!praxisOffen.length && vonAnderem) {
    teile.push(`Die Praxis hat ${praxisVon.name} schon eingerichtet.`);
  } else {
    teile.push(standort?.name ? `Die Praxis heißt ${standort.name}.` : "Die Praxis hat noch keinen Namen.");
    teile.push(mitarbeiter.length === 1 ? "Es gibt einen Mitarbeiter." : `Es gibt ${mitarbeiter.length} Mitarbeiter.`);
  }
  if (!offen.length) {
    teile.push(ich ? "Für dich ist alles eingerichtet." : "Die Grundeinrichtung ist vollständig.");
    // Michael 04.12.2026: "Kann ja sein, dass ich meine Einstellungen aendern moechte."
    teile.push("Ändern kannst du jederzeit alles: sag einfach, was, oder tipp den Punkt an.");
    return teile.join(" ");
  }
  if (praxisOffen.length) teile.push(`Wir beginnen mit den Grundlagen. Für die Praxis fehlt noch: ${namen(praxisOffen)}.`);
  if (meinOffen.length) teile.push(`${praxisOffen.length ? "Und für dich" : "Für dich fehlt nur noch"}: ${namen(meinOffen)}.`);
  if (modulOffen.length) {
    const titel = modulOffen.map((o) => o.text.split(":")[0]);
    const zuerst = modulOffen.find((o) => o.app === wunsch) || modulOffen.find((o) => neu.includes(o.app)) || modulOffen[0];
    if (praxisOffen.length || meinOffen.length) teile.push(`Danach richten wir deine gebuchten Module ein: ${listeSatzDe(titel)}.`);
    else teile.push(`Die Grundlagen stehen. Jetzt kommen deine gebuchten Module: ${listeSatzDe(titel)}. Wollen wir mit ${zuerst.text.split(":")[0]} loslegen?`);
  }
  return teile.join(" ");
}

/**
 * Einrichtungs-Cockpit fuer den Flipscreen (Michael 04.12.2026: "die Einstellungen Punkt fuer Punkt, 10 mal cooler
 * per Sprache und Flipscreen"). Gruppen in der Reihenfolge der Phasen; jeder Punkt hat `sagen`: den Satz,
 * den das Handy beim Antippen an Clara schickt. Nur gebuchte Module erscheinen. Rein, damit testbar.
 */
export function einrichtungsKarte({ standort, mitarbeiter, kalender, besuchsgruende, buchbar = 0, zimmer = [], fachgruppe = "", ich = null, module = null, clonr = null, apps = null }) {
  const an = (app) => apps?.[app] !== false;
  const fehlt = ["name", "street", "postalCode", "city", "phoneNumber"].filter((f) => !s(standort?.[f]));
  const zahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  const mitZugang = mitarbeiter.filter((u) => s(u.email)).length;
  const grundlagen = [
    { punkt: "praxis", titel: "Praxisdaten", erledigt: !fehlt.length,
      wert: fehlt.length ? `fehlt: ${fehlt.map((f) => PRAXIS_FELDER[f]).join(", ")}` : s(standort?.name),
      sagen: "Ich möchte die Praxisdaten einrichten." },
    { punkt: "mitarbeiter", titel: "Team & Zugänge", erledigt: mitarbeiter.length > 1,
      wert: `${zahl(mitarbeiter.length, "Person", "Personen")}${mitarbeiter.length ? `, ${mitZugang} mit Zugang` : ""}`, sagen: "Ich möchte Mitarbeiter anlegen." },
    { punkt: "zimmer_praxis", titel: "Zimmer", erledigt: zimmer.length > 0,
      wert: zimmer.length ? zahl(zimmer.length, "Zimmer", "Zimmer") : "noch keine", sagen: "Welche Zimmer hat die Praxis?" },
    { punkt: "fachgruppe", titel: "Fachgruppe", erledigt: besuchsgruende > 0,
      wert: FACHGRUPPEN[s(fachgruppe)] || (besuchsgruende > 0 ? "Besuchsgründe vorhanden" : "noch nicht gewählt"),
      sagen: "Ich möchte die Fachgruppe einspielen." },
  ];
  if (an("signr") && typeof module?.dokumente === "number") {
    grundlagen.push({ punkt: "modul_dokumente", titel: "SignR-Dokumente", erledigt: module.dokumente > 0,
      wert: module.dokumente ? zahl(module.dokumente, "Dokument", "Dokumente") : "noch keine", sagen: "Richte SignR ein." });
  }
  const gruppen = [{ titel: "Grundlagen", phase: 1, punkte: grundlagen }];
  if (an("calendr")) {
    const ns = benachrichtigungenStand(standort?.notificationsSettings);
    const smsAn = [ns.confirmationSmsEnabled && "Bestätigung", ns.firstReminderEnabled && `Erinnerung ${ns.firstReminderHoursBefore} h`, ns.recallSmsEnabled && "Recall"].filter(Boolean);
    gruppen.push({ titel: "Clara & CalendR", phase: 2, punkte: [
      { punkt: "buchung", titel: "Online-Buchung", erledigt: buchbar > 0,
        wert: buchbar ? `${zahl(buchbar, "Besuchsgrund", "Besuchsgründe")} online` : "nichts online buchbar",
        sagen: "Welche Besuchsgründe sind online buchbar?" },
      { punkt: "benachrichtigungen", titel: "SMS an Patienten", erledigt: !!(standort?.notificationsSettings && typeof standort.notificationsSettings === "object"),
        wert: smsAn.length ? smsAn.join(", ") : "alles aus", sagen: "Welche SMS bekommen unsere Patienten?" },
    ] });
  }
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
      punkte.push({ punkt: "unterschrift", titel: "Unterschrift", erledigt: !!s(ich.signature), wert: s(ich.signature) ? "hinterlegt" : "noch keine", sagen: "Ich möchte meine Unterschrift hinterlegen." });
    }
    gruppen.push({ titel: "Für dich", phase: 2, punkte });
  }
  const modul = modulSchritte({ apps, module, clonr, ich });
  if (modul.length) gruppen.push({ titel: "Gebuchte Module", phase: 3, punkte: modul.map(({ app, ...p }) => p) });
  const alle = gruppen.flatMap((g) => g.punkte);
  const erledigt = alle.filter((p) => p.erledigt).length;
  const naechster = alle.find((p) => !p.erledigt);
  return {
    kind: "einrichtung", tag: "Einrichtung", title: s(standort?.name) || "Eure Praxis",
    gruppen, erledigt, gesamt: alle.length, naechster: naechster ? naechster.punkt : "",
    footer: "Punkt antippen oder Clara sagen, womit es weitergeht",
  };
}

export async function stand(cid, body, d) {
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort. Den legt Pickadoc beim Vertragsabschluss an; bitte melde dich beim Support." };
  const [mitarbeiter, kalender, besuchsgruende, liste, buchbar, zimmer, module, clonrDaten, apps] = await Promise.all([
    d.mitarbeiter(cid), d.kalender(cid, standort.id), d.besuchsgruende(cid, standort.id), d.einrichtungLesen(cid),
    d.buchbareBesuchsgruende ? d.buchbareBesuchsgruende(cid, standort.id).catch(() => []) : [],
    d.zimmer ? d.zimmer(cid, standort.id).catch(() => []) : [],
    d.module ? d.module(cid, standort.id).catch(() => null) : null,
    d.clonrStand ? d.clonrStand(cid, standort.id).catch(() => null) : null,
    appsLesen(cid, standort.id, d),
  ]);
  const ich = s(body.userId) ? mitarbeiter.find((u) => u.id === s(body.userId)) || null : null;
  const clonr = ich && clonrDaten ? clonrMeinStand({ ich, kalender, stand: clonrDaten }) : null;
  const offen = offenePunkte({ standort, mitarbeiter, kalender, besuchsgruende, ich, apps, module, clonr });
  const nichtGebucht = Object.entries(apps).filter(([, x]) => !x).map(([k]) => k);
  const nb = await nachgebucht(cid, apps, liste, d, modulSchritte({ apps, module, clonr, ich }));
  return {
    ok: true,
    status: "ok",
    gebucht: Object.entries(apps).filter(([, x]) => x).map(([k]) => k),
    nichtGebucht,
    neuGebucht: nb.neu,
    praxis: Object.fromEntries(Object.keys(PRAXIS_FELDER).map((f) => [f, s(standort[f])])),
    praxisVon: liste?.praxisVon?.name ? { name: s(liste.praxisVon.name) } : null,
    fachgruppe: s(liste?.fachgruppe) ? { key: s(liste.fachgruppe), name: FACHGRUPPEN[s(liste.fachgruppe)] || s(liste.fachgruppe) } : null,
    fachgruppen: besuchsgruende ? null : Object.entries(FACHGRUPPEN).map(([key, name]) => ({ key, name })),
    mitarbeiter: mitarbeiter.map((u) => ({
      name: personName({ titel: u.title, vorname: u.firstName, nachname: u.lastName }) || s(u.email),
      rolle: ROLLEN[u.role] || s(u.role),
      kalender: Array.isArray(u.calendarIds) && u.calendarIds.length > 0,
      zugang: !!s(u.email),
    })),
    kalender: kalender.map((k) => ({ name: s(k.name), sprechzeiten: hatZeiten(k) })),
    offen,
    card: einrichtungsKarte({ standort, mitarbeiter, kalender, besuchsgruende, buchbar: buchbar.length, zimmer, fachgruppe: liste?.fachgruppe, ich, module, apps, clonr }),
    sagen: standSagen({ standort, mitarbeiter, offen, praxisVon: liste?.praxisVon, ich, neu: nb.neu, wunsch: s(liste?.modulWunsch) }),
  };
}

/**
 * Nachgebuchte Module erkennen (Michael 04.12.2026: "Nachbuchende muessen erkannt werden ab Freistellung des Moduls,
 * so dass Clara gerne die Einrichtung vorschlaegt und durchzieht"). Gemerkt in mas_einrichtung: `moduleBekannt`
 * (was beim letzten Mal gebucht war) und `moduleNeu` (nachgebucht, noch nicht eingerichtet). Beim allerersten
 * Mal ist nichts "neu": dann gehoert alles Gebuchte ohnehin zur Ersteinrichtung.
 */
export async function nachgebucht(cid, apps, liste, d, schritte = []) {
  const fertig = new Set(schritte.filter((p) => p.erledigt).map((p) => p.app));
  const gebucht = MODUL_APPS.filter((a) => apps[a]);
  const bekannt = Array.isArray(liste?.moduleBekannt) ? liste.moduleBekannt : null;
  const vorher = Array.isArray(liste?.moduleNeu) ? liste.moduleNeu : [];
  const neu = [...new Set([...vorher, ...(bekannt ? gebucht.filter((a) => !bekannt.includes(a)) : [])])].filter((a) => apps[a] && !fertig.has(a));
  const gleich = (x, y) => Array.isArray(x) && x.length === y.length && x.every((v) => y.includes(v));
  if (!gleich(bekannt, gebucht) || !gleich(vorher, neu)) {
    await d.einrichtungMerken(cid, { moduleBekannt: gebucht, moduleNeu: neu }).catch(() => {});
  }
  return { neu };
}
