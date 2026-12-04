// Zimmerbelegung fuer Clara (Michael 04.12.2026: "welcher Patient in welchem Zimmer geplant ist, wer als
// Naechstes in Zimmer X geplant ist, oder im OP"). Nur lesen. Das Zimmer steht am Termin (roomId/roomName,
// wie appointment.ts der Plattform); nicht jeder Termin hat eins, das sagt Clara dazu.
// Welches Zimmer gemeint ist, nennt das Sprachmodell (Feld zimmer); hier wird nur gegen die Zimmernamen abgeglichen.

const s = (x) => (x == null ? "" : String(x).trim());
const norm = (x) => s(x).toLowerCase().replace(/[-_.,]/g, " ").replace(/\s+/g, " ").trim();
const uhr = (ms) => {
  const t = new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  const [h, m] = t.split(":");
  return m === "00" ? `${Number(h)} Uhr` : `${Number(h)}:${m} Uhr`;
};

/** Zimmer zum genannten Namen: genau gleich, sonst alle Woerter enthalten ("OP" trifft "OP 1" und "OP 2"). */
export function zimmerFinden(namen, gesucht) {
  const g = norm(gesucht);
  if (!g) return [];
  const genau = namen.filter((n) => norm(n) === g);
  if (genau.length) return genau;
  const w = g.split(" ");
  return namen.filter((n) => { const h = norm(n).split(" "); return w.every((x) => h.includes(x)); });
}

function zeile(a, { mitZimmer = false } = {}) {
  const teile = [uhr(a.startMs), a.patientName || "ohne Namen"];
  if (a.visitMotive) teile.push(a.visitMotive);
  if (a.calendarName) teile.push(`bei ${a.calendarName}`);
  if (mitZimmer) teile.push(a.roomName ? `in ${a.roomName}` : "ohne Zimmer");
  return teile.join(", ");
}

/**
 * Antwort fuer einen Tag (rein, testbar).
 * appts: normalisierte Termine (daySchedule), zimmer: optional gesuchter Zimmername,
 * jetztMs: fuer "laeuft gerade" und "als Naechstes" (nur wenn heute).
 */
export function zimmerPlan(appts, { zimmer = "", patient = "", meiner = false, jetztMs = Date.now(), heute = true, tagWort = "heute" } = {}) {
  const echte = (appts || []).filter((a) => !a.isAbsence && a.patientId).sort((a, b) => a.startMs - b.startMs);
  const mit = echte.filter((a) => s(a.roomName));
  const ohne = echte.length - mit.length;
  const ohneSatz = ohne ? ` Bei ${ohne === 1 ? "einem Termin" : `${ohne} Terminen`} ${tagWort} ist kein Zimmer eingetragen.` : "";
  const namen = [...new Set(mit.map((a) => a.roomName))].sort((a, b) => a.localeCompare(b, "de"));

  // "Wo muss ich hin?": naechster eigener Termin (appts sind schon auf den Kalender des Sprechers begrenzt).
  // Ein Termin, der gerade laeuft, zaehlt mit, solange er noch nicht halb vorbei ist.
  if (meiner) {
    if (!heute) {
      const erster = echte[0];
      return { ok: true, sagen: erster ? `Dein erster Patient ${tagWort} ist ${erster.patientName} um ${uhr(erster.startMs)}${erster.roomName ? ` in ${erster.roomName}` : ", ein Zimmer ist dafür nicht eingetragen"}.` : `Du hast ${tagWort} keine Termine.` };
    }
    const n = echte.find((a) => a.startMs > jetztMs || (a.startMs <= jetztMs && (a.startMs + (a.endMs || a.startMs)) / 2 > jetztMs));
    if (!n) return { ok: true, sagen: "Heute steht bei dir kein Patient mehr an." };
    const laeuft = n.startMs <= jetztMs;
    const danach = echte.find((a) => a.startMs > n.startMs);
    return {
      ok: true,
      sagen: `${laeuft ? "Gerade läuft" : "Dein nächster Patient ist"} ${n.patientName}${n.visitMotive ? `, ${n.visitMotive},` : ""} ${laeuft ? "seit" : "um"} ${uhr(n.startMs)}${n.roomName ? ` in ${n.roomName}` : ". Ein Zimmer ist dafür nicht eingetragen"}.`
        + (danach ? ` Danach ${danach.patientName} um ${uhr(danach.startMs)}${danach.roomName ? ` in ${danach.roomName}` : ""}.` : ""),
      // Fuer das angehaengte Briefing: der Termin und ein kurzer Ortssatz, der den Namen nicht doppelt nennt.
      naechster: n,
      ortSatz: n.roomName ? `Du musst in ${n.roomName}.` : "Für deinen nächsten Termin ist kein Zimmer eingetragen.",
    };
  }
  if (s(patient)) {
    const w = norm(patient).split(" ").filter((x) => x && !["herr", "frau", "dr"].includes(x));
    const seine = echte.filter((a) => { const h = norm(a.patientName).split(" "); return w.length && w.every((x) => h.includes(x)); });
    if (!seine.length) return { ok: true, sagen: `${s(patient)} hat ${tagWort} keinen Termin.` };
    return { ok: true, sagen: seine.map((a) => `${a.patientName} ist ${tagWort} um ${uhr(a.startMs)} ${a.roomName ? `in ${a.roomName}` : "ohne eingetragenes Zimmer"} geplant${a.calendarName ? `, bei ${a.calendarName}` : ""}.`).join(" ") };
  }
  if (s(zimmer)) {
    const treffer = zimmerFinden(namen, zimmer);
    if (!treffer.length) {
      return { ok: true, sagen: `Für ${s(zimmer)} ist ${tagWort} kein Termin mit Zimmer eingetragen.${namen.length ? ` Belegt sind ${tagWort}: ${namen.join(", ")}.` : ""}${ohneSatz}` };
    }
    const teile = [];
    for (const z of treffer) {
      const liste = mit.filter((a) => a.roomName === z);
      const laeuft = heute ? liste.find((a) => a.startMs <= jetztMs && (a.endMs || a.startMs) > jetztMs) : null;
      const naechster = heute ? liste.find((a) => a.startMs > jetztMs) : null;
      const rest = heute ? liste.filter((a) => a.startMs > jetztMs) : liste;
      let satz = `${z}:`;
      if (laeuft) satz += ` gerade ${zeile(laeuft)}.`;
      if (heute) satz += naechster ? ` Als Nächstes ${zeile(naechster)}.` : " Danach ist nichts mehr geplant.";
      if (rest.length > 1 || !heute) satz += ` ${heute ? "Insgesamt noch" : "Geplant"}: ${rest.map((a) => zeile(a)).join("; ")}.`;
      teile.push(satz);
    }
    return { ok: true, sagen: `${teile.join(" ")}${ohneSatz}`, zimmer: treffer };
  }

  if (!echte.length) return { ok: true, sagen: `${tagWort.charAt(0).toUpperCase()}${tagWort.slice(1)} sind keine Termine geplant.` };
  if (!mit.length) return { ok: true, sagen: `Bei den Terminen ${tagWort} ist kein Zimmer eingetragen.` };
  // Ueberblick je Zimmer: heute das, was gerade laeuft, und das Naechste; sonst der erste Termin.
  const teile = namen.map((z) => {
    const liste = mit.filter((a) => a.roomName === z);
    if (!heute) return `${z}: ${liste.length === 1 ? "ein Termin" : `${liste.length} Termine`}, ab ${uhr(liste[0].startMs)}`;
    const laeuft = liste.find((a) => a.startMs <= jetztMs && (a.endMs || a.startMs) > jetztMs);
    const naechster = liste.find((a) => a.startMs > jetztMs);
    const t = [laeuft ? `gerade ${laeuft.patientName}` : "", naechster ? `als Nächstes ${naechster.patientName} um ${uhr(naechster.startMs)}` : ""].filter(Boolean);
    return `${z}: ${t.length ? t.join(", ") : "nichts mehr geplant"}`;
  });
  return { ok: true, sagen: `${teile.join(". ")}.${ohneSatz}`, context: echte.map((a) => zeile(a, { mitZimmer: true })).join("\n") };
}
