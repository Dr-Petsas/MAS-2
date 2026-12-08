// Clara bedient Pickadoc am PC (Michael 08.12.2026: „clara muss die komplette software bedienen können … eins, das
// sich der bedienungsanleitung bedient und dann schritte plant, indem es die seite analysiert wo es ist und danach
// klickt“; „sie soll die maus übernehmen, aber vorher um genehmigung fragen“).
//
// EIN Werkzeug statt einem je Aufgabe:
//   1. Clara (Telefon/Handy) legt einen Auftrag fuer einen Bildschirm an (Support-PIN): clients/{id}/mas_bedienung.
//   2. Dort erscheint „Clara möchte hier übernehmen“. Erst nach „Ja, übernehmen“ geht es los.
//   3. Der Browser liest die aktuelle Seite aus (Felder, Knoepfe, Reiter mit Beschriftung) und fragt hier nach dem
//      naechsten Schritt. planen() gibt dem Sprachmodell den Auftrag, die passenden Handbuch-Abschnitte, die Seite und
//      den bisherigen Verlauf und prueft die Antwort streng (nur Elemente, die es auf der Seite gibt).
//   4. Der Browser fuehrt aus, liest neu, fragt wieder. Speichern nur nach Ja (PC-Klick oder „Ja, speichern“ am Handy),
//      Loeschen/Kuendigen gibt es gar nicht – das entscheidet der Browser selbst, nicht das Modell.
//
// Schalter: BEDIENEN_LIVE=1 (sonst bietet Clara das nicht an; der Planer laeuft fuer Tests trotzdem).

const s = (x) => (x == null ? "" : String(x).trim());

export function bedienenLive() { return s(process.env.BEDIENEN_LIVE) === "1"; }

export const ANFRAGE_GUELTIG_MS = 2 * 60 * 1000;
export const MAX_SCHRITTE = 30;
export const AKTIONEN = ["navigieren", "klicken", "ausfuellen", "ersetzen", "auswaehlen", "speichern", "fertig", "frage"];

// Woerter, bei denen der Browser NIE klickt (doppelt gesichert: hier und im Browser).
export const NEU_ANLEGEN = /(neu|anleg|erstell|hinzuf|einricht|dazu)/i;
export const VERBOTEN = /(l[öo]sch|entfern|k[üu]ndig|delete|remove|abmelden|logout|zahlung|bezahl|stornier)/i;

/** Handbuch fuer einen Auftrag: die beste Fuehrung unter den ersten zehn Treffern und die drei besten Abschnitte. */
export function handbuchFuer(suchen, idx, auftrag) {
  const alle = suchen(idx, auftrag).slice(0, 10);
  const f = alle.find((t) => t.art === "fuehrung");
  return [...(f ? [f] : []), ...alle.filter((t) => t.art === "abschnitt").slice(0, 3)];
}

// ── Auftrag anlegen ─────────────────────────────────────────────────────────────────────────────────────

/**
 * deps.geraetZuPin(clientId, pin) -> { id, name } | null; deps.anlegen(clientId, doc) -> id.
 * handbuch = Treffer aus handbuch.suchen() (bereits ausgewaehlt), fuer die Startseite und die Fuehrungs-Id.
 */
export async function starten({ clientId, userId = "", sprecherName = "", auftrag, pin, werte = "" }, handbuch, deps, jetzt = Date.now(), pinLesen) {
  const a = s(auftrag).slice(0, 400);
  if (!a) return { ok: false, status: "fehler", sagen: "Was soll ich am Bildschirm für dich erledigen?" };
  const p = pinLesen(pin);
  if (!s(pin)) return { ok: true, status: "pin_fehlt", sagen: "An welchem Bildschirm soll ich das machen? Sag mir die Support-PIN, sie steht unten im Menü oben rechts." };
  if (!p) return { ok: true, status: "pin_unklar", sagen: "Die PIN habe ich nicht verstanden. Sag mir die vier Ziffern noch einmal." };
  let g = null;
  try { g = await deps.geraetZuPin(s(clientId), p); } catch { g = null; }
  if (!g?.id) return { ok: true, status: "pin_unbekannt", sagen: `Einen Bildschirm mit der PIN ${p.split("").join(" ")} gibt es in deiner Praxis nicht. Schau bitte unten im Menü oben rechts unter „Support-PIN“ nach.` };
  const fuehrung = (handbuch || []).find((t) => t.art === "fuehrung")?.f?.id
    || (handbuch || []).flatMap((t) => (t.art === "abschnitt" ? t.a.fuehrung || [] : []))[0] || "";
  const abschnitte = (handbuch || []).filter((t) => t.art === "abschnitt").slice(0, 3).map((t) => t.a.id);
  const doc = {
    geraetId: g.id, pin: p, userId: s(userId), sprecher: s(sprecherName).slice(0, 80), von: "clara",
    auftrag: a, werte: s(werte).slice(0, 600), fuehrungId: fuehrung, abschnitte,
    status: "angefragt", erstelltMs: jetzt, gueltigBisMs: jetzt + ANFRAGE_GUELTIG_MS,
    schritte: 0, hinweise: [], freigabe: null, frage: "", ergebnis: "",
  };
  const wo = g.name ? `am Bildschirm „${s(g.name)}“ (${p})` : `am Bildschirm ${p}`;
  try {
    const id = await deps.anlegen(s(clientId), doc);
    return { ok: true, status: "angefragt", bedienungId: id,
      sagen: `Ich frage ${wo}, ob ich übernehmen darf. Klick dort auf „Ja, übernehmen“, dann lege ich los. Gespeichert wird erst, wenn du zustimmst.` };
  } catch {
    return { ok: true, status: "fehler", sagen: "Den Bildschirm erreiche ich gerade nicht. Versuch es gleich noch einmal." };
  }
}

/** Stand fuer Clara am Telefon, damit sie Rueckfragen und die Speicher-Freigabe weitergeben kann. */
export function standSagen(d) {
  if (!d) return { status: "unbekannt", sagen: "Diesen Auftrag finde ich nicht mehr." };
  switch (d.status) {
    case "angefragt": return { status: d.status, sagen: "Am Bildschirm wurde noch nicht auf „Ja, übernehmen“ geklickt." };
    case "abgelehnt": return { status: d.status, sagen: "Am Bildschirm wurde „Nicht hier“ gewählt. Ich mache dort nichts." };
    case "laeuft": return { status: d.status, sagen: s(d.zuletzt) ? `Ich bin dabei: ${s(d.zuletzt)}` : "Ich bin dabei." };
    case "frage": return { status: d.status, frage: s(d.frage), sagen: s(d.frage) };
    case "speichern": return { status: d.status, sagen: `Ich habe alles eingetragen: ${s(d.zusammenfassung) || s(d.auftrag)}. Soll ich speichern?` };
    case "fertig": return { status: d.status, sagen: s(d.ergebnis) || "Erledigt." };
    case "gestoppt": return { status: d.status, sagen: "Am Bildschirm wurde gestoppt. Ich habe nichts weiter gemacht." };
    default: return { status: s(d.status), sagen: s(d.ergebnis) || "Das hat nicht geklappt." };
  }
}

/** Im Video-Studio nie (zusätzlich zu VERBOTEN). */
export const STUDIO_NIE = /(kaufen|aufladen|bestellen|credits? hinzu)/i;
export const ENDE = ["fertig", "fehler", "abgelehnt", "gestoppt"];

/**
 * Was Clara am Telefon seit dem letzten Abruf sagen soll („sie muss dabei quatschen“, Michael 08.12.2026).
 * seit = Nummer des zuletzt gesagten Arbeits-Satzes, status = zuletzt bekannter Stand. Liefert neue Arbeits-Saetze
 * (hoechstens die zwei juengsten, damit sie nicht hinterherhinkt), einen Satz zum neuen Stand und ob es noch laeuft.
 */
export function neues(d, seit = 0, status = "", jetzt = Date.now()) {
  if (!d) return { offen: false, n: seit, status: "unbekannt", saetze: [] };
  let st = s(d.status);
  if (st === "angefragt" && Number(d.gueltigBisMs || 0) < jetzt) st = "abgelaufen";
  const erzaehlt = (Array.isArray(d.erzaehlt) ? d.erzaehlt : []).filter((x) => Number(x?.n) > Number(seit || 0))
    .sort((x, y) => Number(x.n) - Number(y.n));
  const n = erzaehlt.length ? Number(erzaehlt[erzaehlt.length - 1].n) : Number(seit || 0);
  const saetze = st === "laeuft" ? erzaehlt.slice(-2).map((x) => s(x.satz)).filter(Boolean) : [];
  if (st !== s(status)) {
    if (st === "abgelaufen") saetze.push("Am Bildschirm hat niemand auf „Ja, übernehmen“ geklickt. Ich lasse es.");
    else if (st === "laeuft" && s(status) === "angefragt") saetze.unshift("Danke, ich übernehme jetzt am Bildschirm.");
    else if (st !== "laeuft" && st !== "angefragt") saetze.push(standSagen({ ...d, status: st }).sagen);
  }
  return { offen: !ENDE.includes(st) && st !== "abgelaufen", n, status: st, saetze };
}

// ── Planen ──────────────────────────────────────────────────────────────────────────────────────────────

const ART = { button: "Knopf", link: "Link", text: "Textfeld", textarea: "Textfeld (mehrzeilig)", editor: "Texteditor",
  select: "Auswahl", option: "Eintrag der offenen Auswahl", checkbox: "Haken", switch: "Schalter", radio: "Option", tab: "Reiter", menuitem: "Menüpunkt" };

function elementZeile(e) {
  const teile = [`${e.id}`, ART[e.art] || e.art, `„${s(e.label).slice(0, 80)}“`];
  if (e.wert != null && s(e.wert) !== "") teile.push(`Wert: „${s(e.wert).slice(0, ["textarea", "editor"].includes(e.art) ? 1500 : 160)}“`);
  if (e.an === true) teile.push("an");
  if (e.an === false) teile.push("aus");
  if (e.aus) teile.push("gesperrt");
  if (e.nurLesen) teile.push("nur Anzeige, nicht beschreibbar");
  if (e.max) teile.push(`höchstens ${e.max} Zeichen`);
  if (e.ziel) teile.push(`führt zu ${s(e.ziel)}`);
  if (e.offen === true) teile.push("aufgeklappt");
  if (e.offen === false) teile.push("zugeklappt");
  if (e.schritt) teile.push(`Handbuch-Schritt ${e.schritt}`);
  if (e.bereich) teile.push(`in „${s(e.bereich).slice(0, 40)}“`);
  return teile.join(" | ");
}

export function seiteText(seite) {
  const el = (seite?.elemente || []).slice(0, 160);
  return [
    `Adresse: ${s(seite?.route)}`,
    seite?.titel ? `Überschriften: ${(seite.titel || []).slice(0, 6).join(" · ")}` : "",
    seite?.dialog ? `Offenes Fenster: „${s(seite.dialog)}“` : "",
    seite?.meldung ? `Meldung auf der Seite: „${s(seite.meldung).slice(0, 200)}“` : "",
    seite?.studio?.offen ? `Das Video-Studio ist offen${seite.studio.dialog ? ` (darin das Fenster „${s(seite.studio.dialog)}“)` : ""}. Seine Elemente stehen mit Ids "s:…" und Bereich „Video-Studio“ in der Liste. Dort klickst und tippst du wie sonst.` : "",
    (seite?.eingebettet || []).length ? `Eingebettete Fenster (darin kannst du NICHT klicken oder tippen): ${seite.eingebettet.map(s).join(", ")}` : "",
    seite?.passwortFelder ? "Auf der Seite gibt es ein Passwortfeld. Passwörter trägst du NIE ein: das macht die Person selbst. Frag vor dem Speichern mit \"frage\", ob sie es eingetragen hat." : "",
    (seite?.bekannteSeiten || []).length ? `Seiten der App: ${seite.bekannteSeiten.slice(0, 60).map(s).join("; ")}` : "",
    (seite?.anleitungsSeiten || []).length ? `Seiten aus der Anleitung: ${seite.anleitungsSeiten.slice(0, 6).map(s).join(", ")}` : "",
    "Elemente:",
    ...el.map(elementZeile),
  ].filter(Boolean).join("\n");
}

const SYSTEM = `Du bist Clara und bedienst die Praxissoftware Pickadoc im Browser für die Praxis. Du bekommst einen Auftrag, Auszüge aus dem Handbuch, die aktuelle Seite als Liste von Elementen und was du schon getan hast. Du planst GENAU EINEN nächsten Schritt.

Antworte nur mit einem JSON-Objekt:
{"aktion": "...", "ziel": "e12", "wert": "...", "alt": "...", "neu": "...", "route": "/...", "sagen": "kurzer Satz, was du tust"}

Aktionen:
- "navigieren": Seite wechseln. "route" ist eine Adresse aus dem Handbuch oder der Seite, beginnt mit "/".
- "klicken": Knopf, Link, Reiter, Haken, Schalter oder Auswahl anklicken. "ziel" = Element-Id.
- "ausfuellen": Text in ein Textfeld schreiben. "ziel" = Element-Id, "wert" = der ganze neue Text.
- "ersetzen": In einem Textfeld nur einen Teil ändern. "ziel" = Element-Id, "alt" = genau der Textteil, wie er im Wert steht, "neu" = der neue Textteil. Für Änderungen in längeren Texten immer "ersetzen", nie den ganzen Text neu schreiben.
- "auswaehlen": Eintrag einer offenen Auswahl wählen. "ziel" = Id des Eintrags.
- "speichern": den Knopf drücken, der die Änderung endgültig übernimmt (Speichern, Anlegen, Übernehmen, Einladen). "ziel" = Element-Id. Der Nutzer wird vorher gefragt.
- "frage": Dir fehlt eine Angabe vom Nutzer (zum Beispiel der Name oder der Text). "sagen" = die Frage, kurz.
- "fertig": Der Auftrag ist erledigt und gespeichert, oder er ist nicht möglich. "sagen" = Ergebnis in einem Satz.

Regeln:
- Nimm nur Element-Ids aus der Liste. Erfinde keine.
- Erfinde keine Werte. Was der Nutzer nicht gesagt hat und nicht eindeutig ist, erfragst du mit "frage".
- Steht die Angabe schon im Auftrag (zum Beispiel das Thema eines Videos), trägst du sie ein und fragst nicht nach Einzelheiten, die das Feld nicht verlangt.
- Ändere nur, was der Auftrag verlangt. Lass andere Felder, wie sie sind.
- Nie löschen, kündigen, bezahlen oder abmelden.
- Wenn ein Feld schon den richtigen Wert hat, fülle es nicht noch einmal aus.
- Hat ein Schritt „keine sichtbare Veränderung“ gebracht, wiederhole ihn nicht. Nimm einen anderen Weg, zum Beispiel eine Seite aus dem Handbuch mit "navigieren".
- Etwas Bestehendes ändern: öffne es über seine Liste (zum Beispiel /settings-v2/visitmotives, dann den Eintrag anklicken). Adressen mit /create legen etwas NEU an und sind nur für neue Einträge.
- Das Video-Studio bedienst du über seine Elemente (Ids "s:…", Bereich „Video-Studio“) wie jede andere Seite. Im Studio gibt es keine Adressen: dort nur klicken, ausfüllen, ersetzen, auswählen. „Video bauen“ und neue Bilder kosten Credits: der Nutzer wird vorher gefragt, du nimmst dafür "speichern". Credits kaufen oder aufladen machst du nie. Aufnehmen und Hochladen (Mikrofon, Kamera, eigene Dateien) macht die Person selbst; ist ein Punkt schon gewählt (●), lass ihn so.
- Steht ein Fenster unter „Eingebettete Fenster“ (darin kannst du nicht klicken), ist deine Arbeit dort zu Ende: melde "fertig", zum Beispiel „Das Fenster ist offen. Ab hier machst du dort selbst weiter.“
- Navigiere nur zu Adressen, die unter „Seiten der App“, „Seiten aus der Anleitung“ oder bei einem Link („führt zu“) stehen. Erfinde keine Adressen.
- Seitenleisten-Filter im Kalender (aufklappbare Bereiche) sind keine Einstellungen. Einstellungen liegen unter Adressen, die mit /settings beginnen.
- Elemente mit "Handbuch-Schritt" sind die Stellen aus der Anleitung: bevorzuge sie.
- Nach "speichern" prüfst du an der Seite (Meldung, geschlossenes Fenster), ob es geklappt hat, und meldest dann "fertig".`;

function handbuchText(handbuch) {
  const teile = [];
  for (const t of handbuch || []) {
    if (t.art === "fuehrung") {
      const f = t.f;
      teile.push(`Anleitung „${f.titel}“${f.wo ? ` (${f.wo})` : ""}:\n${(f.schritte || []).map((x, i) => `${i + 1}. ${x.titel}: ${x.text}`).join("\n")}`);
    } else if (t.art === "abschnitt") {
      const a = t.a;
      teile.push(`Handbuch „${a.artikel} – ${a.titel}“${(a.route || []).length ? ` (Seite ${a.route.join(", ")})` : ""}:\n${s(a.text).slice(0, 700)}`);
    }
    if (teile.length >= 3) break;
  }
  return teile.join("\n\n");
}

export function nachricht({ auftrag, werte = "", hinweise = [], handbuch, seite, verlauf = [], fehler = "" }) {
  const v = (verlauf || []).slice(-10).map((x, i) => `${i + 1}. ${s(x.aktion)}${x.ziel ? ` ${s(x.ziel)}` : ""}${x.label ? ` „${s(x.label).slice(0, 40)}“` : ""}${x.wert ? ` = „${s(x.wert).slice(0, 60)}“` : ""}${x.alt ? ` „${s(x.alt).slice(0, 50)}“ → „${s(x.neu).slice(0, 50)}“` : ""}${x.route ? ` ${s(x.route)}` : ""} → ${s(x.ergebnis) || "ok"}`);
  return [
    `Auftrag: ${s(auftrag)}`,
    s(werte) ? `Angaben des Nutzers: ${s(werte)}` : "",
    (hinweise || []).length ? `Antworten des Nutzers auf deine Fragen:\n${hinweise.map((h) => `- ${s(h)}`).join("\n")}` : "",
    handbuchText(handbuch) ? `\n${handbuchText(handbuch)}` : "",
    `\nBisher getan:\n${v.length ? v.join("\n") : "noch nichts"}`,
    `\nAktuelle Seite:\n${seiteText(seite)}`,
    fehler ? `\nDeine letzte Antwort war ungültig: ${fehler}. Antworte neu.` : "",
  ].filter(Boolean).join("\n");
}

function jsonAus(text) {
  const t = s(text).replace(/^```(?:json)?/i, "").replace(/```$/, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return null; }
}

/** Prueft eine Modell-Antwort gegen die Seite. Liefert { aktion } oder { fehler }. */
export function pruefen(roh, seite, auftrag = "") {
  if (!roh || typeof roh !== "object") return { fehler: "kein JSON" };
  const aktion = s(roh.aktion).toLowerCase();
  if (!AKTIONEN.includes(aktion)) return { fehler: `unbekannte Aktion „${aktion}“` };
  const sagen = s(roh.sagen).slice(0, 200);
  if (aktion === "frage") return s(sagen) ? { aktion: { aktion, sagen } } : { fehler: "Frage ohne Text" };
  if (aktion === "fertig") return { aktion: { aktion, sagen: sagen || "Erledigt." } };
  if (aktion === "navigieren") {
    const route = s(roh.route);
    if (!/^\/[A-Za-z0-9\-_/:.?=&%]*$/.test(route) || route.startsWith("//")) return { fehler: "Adresse muss mit / beginnen" };
    // Nur bekannte Adressen (Probe 08.12.2026: Qwen erfand /vera/create).
    const pfad = route.split("?")[0];
    const erlaubt = [...(seite?.bekannteSeiten || []).map((x) => s(x).split(" ")[0]), ...(seite?.anleitungsSeiten || []).map(s),
      ...(seite?.elemente || []).map((e) => s(e.ziel)).filter(Boolean)].map((x) => x.split("?")[0]);
    if (erlaubt.length && !erlaubt.includes(pfad)) return { fehler: `die Adresse ${pfad} gibt es nicht; nimm eine aus „Seiten der App“ oder einen Link der Seite` };
    // Probe 08.12.2026: Zum Ändern einer Landingpage ging Qwen auf /create und hätte einen NEUEN Besuchsgrund angelegt.
    if (/[/]create([/?]|$)/.test(route) && s(auftrag) && !NEU_ANLEGEN.test(s(auftrag))) {
      return { fehler: "Adressen mit /create legen etwas neu an. Zum Ändern öffne die Liste aus „Seiten der App“ und dort den Eintrag" };
    }
    return { aktion: { aktion, route, sagen } };
  }
  const el = (seite?.elemente || []).find((e) => e.id === s(roh.ziel));
  if (!el) return { fehler: `Element „${s(roh.ziel)}“ gibt es auf der Seite nicht` };
  if (VERBOTEN.test(s(el.label))) return { fehler: `„${s(el.label)}“ darf ich nicht anklicken` };
  // Im Video-Studio nie Credits kaufen oder aufladen (das Studio zeigt solche Knöpfe gar nicht erst an).
  if (s(el.id).startsWith("s:") && STUDIO_NIE.test(s(el.label))) return { fehler: `„${s(el.label)}“ darf ich nicht anklicken` };
  if (el.aus) return { fehler: `„${s(el.label)}“ ist gesperrt` };
  if (aktion === "ausfuellen") {
    if (!["text", "textarea", "editor"].includes(el.art)) return { fehler: `„${s(el.label)}“ ist kein Textfeld` };
    if (el.nurLesen) return { fehler: `„${s(el.label)}“ ist nur eine Anzeige; suche den Knopf, der den Editor dafür öffnet` };
    if (roh.wert == null) return { fehler: "Wert fehlt" };
    if (el.max && String(roh.wert).length > el.max) return { fehler: `der Text ist ${String(roh.wert).length} Zeichen lang, erlaubt sind ${el.max}; kürze ihn oder frage nach` };
    return { aktion: { aktion, ziel: el.id, label: s(el.label), wert: String(roh.wert).slice(0, 4000), sagen } };
  }
  if (aktion === "ersetzen") {
    if (!["text", "textarea", "editor"].includes(el.art)) return { fehler: `„${s(el.label)}“ ist kein Textfeld` };
    if (el.nurLesen) return { fehler: `„${s(el.label)}“ ist nur eine Anzeige; suche den Knopf, der den Editor dafür öffnet` };
    const alt = roh.alt == null ? "" : String(roh.alt);
    if (!alt) return { fehler: "„alt“ fehlt" };
    if (el.max && el.wert != null && String(el.wert).replace(alt, String(roh.neu ?? "")).length > el.max) {
      return { aktion: { aktion: "frage", sagen: `Mit „${String(roh.neu ?? "").slice(0, 60)}“ wird der Text länger als die erlaubten ${el.max} Zeichen. Was soll ich dafür kürzen?` } };
    }
    if (el.wert != null && !String(el.wert).includes(alt)) return { fehler: `„${alt.slice(0, 60)}“ steht so nicht im Feld „${s(el.label)}“` };
    return { aktion: { aktion, ziel: el.id, label: s(el.label), alt: alt.slice(0, 1000), neu: String(roh.neu ?? "").slice(0, 2000), sagen } };
  }
  if ((aktion === "speichern" || /(speichern|sichern|anlegen|erstellen)/i.test(s(el.label))) && /[/]create([/?]|$)/.test(s(seite?.route))
    && s(auftrag) && !NEU_ANLEGEN.test(s(auftrag))) {
    return { aktion: { aktion: "fertig", fehler: true, sagen: "Ich bin auf einer Seite zum Neu-Anlegen gelandet, der Auftrag ist aber eine Änderung. Ich speichere hier nicht und höre auf." } };
  }
  return { aktion: { aktion, ziel: el.id, label: s(el.label), sagen } };
}

/**
 * Naechster Schritt. deps.llm(messages) -> { ok, text }. Ein zweiter Versuch, wenn die Antwort ungueltig ist.
 * Liefert { aktion } (gepruefte Aktion) oder { aktion: { aktion: "fertig", fehler: true, sagen } }.
 */
export async function planen({ auftrag, werte, hinweise, handbuch, seite, verlauf = [] }, deps) {
  if ((verlauf || []).length >= MAX_SCHRITTE) {
    return { aktion: { aktion: "fertig", fehler: true, sagen: "Das dauert zu lange. Ich höre hier auf, gespeichert habe ich nichts Neues." } };
  }
  const letzte = (verlauf || []).slice(-2);
  if (letzte.length === 2 && letzte.every((x) => s(x.ergebnis) === "keine sichtbare Veränderung")
    && s(letzte[0].aktion) === s(letzte[1].aktion) && s(letzte[0].label) === s(letzte[1].label)) {
    return { aktion: { aktion: "fertig", fehler: true, sagen: `Ich komme hier nicht weiter: „${s(letzte[1].label)}“ bewirkt nichts. Ich höre auf, gespeichert habe ich nichts.` } };
  }
  let fehler = "";
  for (let versuch = 0; versuch < 2; versuch++) {
    const messages = [
      { role: "system", content: SYSTEM },
      { role: "user", content: nachricht({ auftrag, werte, hinweise, handbuch, seite, verlauf, fehler }) },
    ];
    let r;
    try { r = await deps.llm(messages); } catch { r = { ok: false }; }
    if (!r?.ok) return { aktion: { aktion: "fertig", fehler: true, sagen: "Ich komme gerade nicht an mein Sprachmodell. Ich höre hier auf." } };
    const p = pruefen(jsonAus(r.text), seite, auftrag);
    const vorige = (verlauf || [])[(verlauf || []).length - 1];
    if (p.aktion && vorige && ["ausfuellen", "auswaehlen", "ersetzen"].includes(p.aktion.aktion) && s(vorige.aktion) === p.aktion.aktion
      && s(vorige.label) === s(p.aktion.label) && s(vorige.wert) === s(p.aktion.wert) && s(vorige.alt) === s(p.aktion.alt)) {
      fehler = `genau diesen Schritt („${p.aktion.label}“) hast du gerade schon gemacht; mach den nächsten`;
      continue;
    }
    if (p.aktion) return p;
    fehler = p.fehler;
  }
  return { aktion: { aktion: "fertig", fehler: true, sagen: `Ich finde auf dieser Seite keinen sicheren nächsten Schritt (${fehler}). Ich höre hier auf.` } };
}
