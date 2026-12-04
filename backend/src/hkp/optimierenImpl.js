// Optimierungsberatung Implantologie (Michael 04.12.2026: "Haben Sie an die 9100 nach dem Sinuslift gedacht? … 9140
// oder 9090 ebenfalls ansetzen, unter der Voraussetzung, dass …"). Rechnet mit der PlanR-Implantat-Engine
// (vendor/impl-engine-beratung.mjs: implEntwurf, implVariante, implAnalogKatalog). Ob eine Nebenleistung geht,
// entscheidet das Regelwerk der Engine (z. B. "9090 neben 9100 nicht"); die Voraussetzung kommt im amtlichen Wortlaut
// aus dem ReplyR-Wissen (gesetze-im-internet.de). Nichts wird angelegt.
import * as I from "../vendor/impl-engine-beratung.mjs";
import { gebuehrAmtlich } from "../clara/replyr/konter.js";

const euro = (n) => `${Number(n || 0).toFixed(2).replace(".", ",")} €`;

// Nebenleistungen, an die Clara erinnert: Massnahme in der Engine -> Gebuehr.
export const TIPPS = [
  { id: "augmentation", nr: "9100", titel: "Kammaufbau", v: { regionen: { augmentation: true } } },
  { id: "blockEntnahme", nr: "9140", titel: "Knochenentnahme außerhalb des Aufbaugebietes", v: { regionen: { blockEntnahme: true } } },
  { id: "kollektor", nr: "9090", titel: "Knochengewinnung mit Kollektor oder Schaber", v: { regionen: { kollektor: true } } },
  { id: "fixierung", nr: "9150", titel: "Fixierung des Augmentats (Schrauben, Pins, Titannetz)", v: { regionen: { fixierung: true } } },
  { id: "membran", nr: "4138", titel: "Membran", v: { regionen: { membran: "resorbierbar" } } },
  { id: "deckung", nr: "3100", titel: "Plastische Deckung mit Periostschlitzung", v: { regionen: { weichgewebe: "rolllappen" } } },
];

const gozNrn = (k) => new Set(k.honorarGoz.filter((z) => !z.analog).map((z) => String(z.nr)));
const neueHinweise = (k, basis) => k.hinweise.filter((h) => !basis.hinweise.includes(h));

/** versorgung: gesprochener Auftrag ("Implantat 16 mit externem Sinuslift und Bio-Oss"). */
export function optimierenImpl({ versorgung } = {}) {
  const e = I.implEntwurf(String(versorgung || ""));
  if (e.status !== "ok") return { ok: false, status: "rueckfrage", sagen: e.frage || "Das konnte ich nicht rechnen. Sag es bitte mit Zahn und Maßnahme." };
  const basis = e.rechnung;
  const drin = gozNrn(basis);
  const v = (x) => I.implVariante(e.plan, x);
  const begleit = v({ regler: { begleitStufe: 4 } });
  const hoch = v({ regler: { gozFaktor: 3.5, begleitStufe: 4 } });

  // Tipps: was noch nicht drin ist, rechnen; was das Regelwerk streicht, ehrlich als "geht hier nicht".
  const tipps = [], gehtNicht = [];
  for (const t of TIPPS) {
    if (drin.has(t.nr)) continue;
    const k = v(t.v);
    const gestrichen = neueHinweise(k, basis).find((h) => h.includes(`GOZ ${t.nr}`) && /nicht berechnungsfähig|entfällt|entfernt/.test(h));
    if (gestrichen || !gozNrn(k).has(t.nr)) { gehtNicht.push({ ...t, grund: gestrichen || "" }); continue; }
    const mehr = Math.round((k.gesamt - basis.gesamt) * 100) / 100;
    if (mehr > 0) tipps.push({ ...t, mehr, amtlich: gebuehrAmtlich(t.nr), hinweise: neueHinweise(k, basis) });
  }
  // Exoten (Analog nach § 6 Abs. 1 GOZ) aus dem Katalog des Implantat-Planers, die zu diesem Fall passen.
  const katalog = new Map(I.implAnalogKatalog().map((a) => [a.id, a]));
  const alt = new Set(basis.honorarGoz.map((z) => z.id));
  const exoten = v({ regler: { analogStufe: 5 } }).honorarGoz.filter((z) => z.analog && !alt.has(z.id)).map((z) => {
    const a = katalog.get(String(z.id).split(":")[2]) || {};
    return { titel: z.text, nr: z.nr, betrag: z.betrag, risiko: a.risiko || z.risiko || "", pkv: a.pkv || "", quelle: a.vergleich?.map((q) => q.quelle).join(", ") || "" };
  });
  // Schon im Plan und erwaehnenswert: Regelwerk-Hinweise wie "9100 neben 9120 nur zu einem Drittel".
  const ohneRegion = (h) => h.replace(/^[A-Z]{2}-[RL]: /, "");
  const regelSaetze = [...new Set(basis.hinweise)].filter((h) => /GOZ \d{4}/.test(h) && !/entfernt|entfällt/.test(h)).map(ohneRegion).slice(0, 2);
  const gestrichenSchon = [...new Set(basis.hinweise)].filter((h) => /GOZ \d{4}/.test(h) && /entfernt|entfällt/.test(h)).map(ohneRegion);

  const titel = [e.zusammenfassung.spaet.length || e.zusammenfassung.sofort.length ? `Implantat ${[...e.zusammenfassung.spaet, ...e.zusammenfassung.sofort].join(", ")}` : "Implantologie", ...e.zusammenfassung.massnahmen].join(", ");
  const teile = [
    `${titel}: bei Faktor 2,3 ${euro(basis.gesamt)} mit Material, mit allen Begleitleistungen ${euro(begleit.gesamt)}, bei 3,5 ${euro(hoch.gesamt)}.`,
    regelSaetze.length ? `Drin ist schon: ${regelSaetze.join(" ")}` : "",
    tipps.length ? `Hast du daran gedacht? ${tipps.slice(0, 3).map((t) => `GOZ ${t.nr}, ${t.titel}, plus ${euro(t.mehr)}`).join("; ")}. Jeweils nur, wenn du es wirklich machst; die Voraussetzung im Wortlaut steht auf der Karte.` : "",
    gehtNicht.filter((t) => t.grund).length || gestrichenSchon.length ? `Nicht daneben: ${[...gestrichenSchon, ...gehtNicht.filter((t) => t.grund).map((t) => ohneRegion(t.grund))].join(" ")}` : "",
    exoten.length ? `Analog als Exoten möglich: ${exoten.slice(0, 3).map((x) => `${x.titel}, Erstattungsrisiko ${x.risiko}`).join("; ")}.` : "",
    "Soll ich daraus einen Plan für einen Patienten machen?",
  ].filter(Boolean);

  const items = [
    { text: `Faktor 2,3: ${euro(basis.gesamt)}`, level: "info" },
    { text: `Faktor 2,3, alle Begleitleistungen: ${euro(begleit.gesamt)}`, level: "ok" },
    { text: `Faktor 3,5, alle Begleitleistungen: ${euro(hoch.gesamt)} (Begründung je Position)`, level: "ok" },
    ...tipps.map((t) => ({ text: `Tipp GOZ ${t.nr}, plus ${euro(t.mehr)}: ${t.amtlich ? `${t.amtlich.leistung}${t.amtlich.bestimmungen ? ` – ${t.amtlich.bestimmungen}` : ""}` : t.titel}`, level: "warn", ...(t.amtlich?.quelle ? { href: t.amtlich.quelle } : {}) })),
    ...gehtNicht.filter((t) => t.grund).map((t) => ({ text: `Nicht daneben: ${t.grund}`, level: "alert" })),
    ...exoten.map((x) => ({ text: `Exot analog: ${x.titel} (${euro(x.betrag)}), Risiko ${x.risiko}. PKV: ${x.pkv} Beleg: ${x.quelle}`, level: "warn" })),
  ];
  const context = [
    `Abrechnungs-Tutor Implantologie für: ${versorgung}. Nichts gespeichert.`,
    ...items.map((i) => i.text),
    ...basis.hinweise.map((h) => `Engine: ${h}`),
    "Voraussetzungen nur aus diesem Wortlaut nennen; nichts dazuerfinden. Berechnet wird nur, was erbracht und dokumentiert ist.",
  ].join("\n");
  return {
    ok: true, status: "ok", sagen: teile.join(" "), context, merken: `Abrechnungs-Tutor gerechnet: ${versorgung}`,
    // Fuer "mach daraus einen Plan fuer Patient X": was gewaehlt werden kann (planWahl.js rechnet damit).
    optionen: {
      planart: "impl",
      varianten: { grund: {}, alle: { begleitStufe: 4 }, hoch: { faktor: 3.5, begleitStufe: 4 } },
      extras: [...tipps.map((t) => ({ id: t.id, nr: `GOZ ${t.nr}`, titel: t.titel, art: "tipp" })),
        ...(exoten.length ? [{ id: "analog", nr: "analog", titel: "Analogpositionen", art: "analog" }] : [])],
    },
    card: { kind: "abrechnung_optimierung", tag: "Abrechnungs-Tutor", title: titel, subtitle: "Musterrechnung, nichts gespeichert", heading: "Varianten, Tipps und Exoten", items, footer: "Nur erbrachte und dokumentierte Leistungen berechnen. Rechenhilfe, keine Rechtsberatung." },
  };
}
