// Praxis-Einrichtung mit Clara: Teil "module" (Michael 04.12.2026: "Einrichtung modular halten",
// "Richte Modul XY ein ... erst danach zu den gebuchten Modulen. Und die dann automatisch einrichten").
// Einstieg und Ueberblick: ../einrichtung.js
import { hauptStandort, listeSatzDe, s } from "./basis.js";
import { clonrMein } from "./clonr.js";
import { stand } from "./cockpit.js";
import { angebotSatz } from "./bestellen.js";
import { APP_NAME, MODUL_APP, appsLesen, nichtGebuchtSatz } from "./freischaltung.js";

// Module mit ihrem Stand. Eingerichtet wird SignR, Telefon und Self-Check-in heute am PC; ClonR macht Clara selbst.
export const MODULE = {
  dokumente: { titel: "SignR-Dokumente", feld: "dokumente", eins: "Dokument", viele: "Dokumente", ort: "in den Einstellungen unter Dokumente" },
  clonr: { titel: "ClonR", feld: "avatare", eins: "Avatar", viele: "Avatare", ort: "im Menü unter ClonR" },
  telefon: { titel: "Telefon-Agenten", feld: "agenten", eins: "Agent aktiv", viele: "Agenten aktiv", ort: "in den Einstellungen unter Telefon-Agenten" },
  selfcheckin: { titel: "Self-Check-in", feld: "terminals", eins: "Terminal", viele: "Terminals", ort: "in den Einstellungen unter Self-Check-in" },
};

/** Gebuchte Module der Phase 3 (SignR gehoert zu den Grundlagen). */
export const MODUL_APPS = ["clonr", "callr", "selfcheckin"];

// Wie Clara und das Modell ein Modul nennen duerfen.
const ALIAS = { dokumente: "dokumente", signr: "dokumente", clonr: "clonr", telefon: "telefon", callr: "telefon", bianca: "telefon", lisa: "telefon", selfcheckin: "selfcheckin", calendr: "calendr" };

/** Phase 3 im Cockpit: nur gebuchte Module. ClonR je Behandler, wenn der Sprecher Behandler ist. Rein, damit testbar. */
export function modulSchritte({ apps = null, module = null, clonr = null, ich = null }) {
  const an = (app) => apps?.[app] !== false;
  const zahl = (n, m) => (typeof n === "number" ? (n ? `${n} ${n === 1 ? m.eins : m.viele}` : "noch nicht eingerichtet") : "Stand unbekannt");
  const punkte = [];
  if (an("clonr")) {
    if (ich && s(ich.role) === "doctor" && clonr) {
      punkte.push({ punkt: "clonr", app: "clonr", titel: "ClonR", erledigt: !!clonr.avatar && clonr.stimmeFertig && clonr.videos > 0,
        wert: [clonr.avatar ? "Foto ✓" : "Foto fehlt", clonr.stimmeFertig ? "Stimme ✓" : "Stimme fehlt", `${clonr.videos} ${clonr.videos === 1 ? "Video" : "Videos"}`].join(" · "),
        sagen: "Richte meinen ClonR ein." });
    } else if (module) {
      punkte.push({ punkt: "modul_clonr", app: "clonr", titel: "ClonR", erledigt: module.avatare > 0, wert: zahl(module.avatare, MODULE.clonr), sagen: "Richte ClonR ein." });
    }
  }
  if (module && an("callr")) punkte.push({ punkt: "modul_telefon", app: "callr", titel: "Telefon-Agenten", erledigt: module.agenten > 0, wert: zahl(module.agenten, MODULE.telefon), sagen: "Richte das Telefon-Modul ein." });
  if (module && an("selfcheckin")) punkte.push({ punkt: "modul_selfcheckin", app: "selfcheckin", titel: "Self-Check-in", erledigt: module.terminals > 0, wert: zahl(module.terminals, MODULE.selfcheckin), sagen: "Richte Self-Check-in ein." });
  return punkte;
}

/**
 * Erst Grundlagen und Clara-Kern, dann die Module. Ist davor noch etwas offen, merkt sich Clara den Wunsch
 * (mas_einrichtung.modulWunsch) und fuehrt erst durch das Fehlende; danach schlaegt sie das Modul von selbst vor.
 */
export async function erstGrundlagen(cid, body, d, app) {
  const st = await stand(cid, body, d);
  if (st.status !== "ok") return st;
  const vor = st.offen.filter((o) => o.ebene !== "modul");
  if (!vor.length) {
    await d.einrichtungMerken(cid, { modulWunsch: "" }).catch(() => {});
    return null;
  }
  await d.einrichtungMerken(cid, { modulWunsch: app }).catch(() => {});
  const titel = app === "callr" ? "das Telefon-Modul" : APP_NAME[app] || app;
  const fehlt = vor.map((o) => o.text.split(":")[0].replace(/^(Ihre?|Deine?)\s+/, ""));
  return {
    ok: true, status: "erst_grundlagen", modul: app, offen: st.offen, card: st.card,
    sagen: `Gern richten wir ${titel} ein. Vorher machen wir die Grundlagen fertig, damit alles darauf aufbaut. Es fehlt noch: ${listeSatzDe(fehlt)}. Als Erstes: ${fehlt[0]}. Einverstanden?`,
  };
}

/** "Richte Modul XY ein" oder "Wie steht es um XY?": gebucht? Grundlagen fertig? Dann einrichten bzw. Stand und Weg. */
export async function modul(cid, body, d) {
  const key = ALIAS[s(body.modul).toLowerCase().replace(/^modul_/, "").replace(/[^a-z]/g, "")];
  if (!key) return { ok: false, status: "rueckfrage", grund: "modul_unbekannt", module: Object.keys(MODULE), sagen: `Welches Modul meinst du: ${Object.values(MODULE).map((x) => x.titel).join(", ")}?` };
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const app = key === "calendr" ? "calendr" : MODUL_APP[key];
  const apps = await appsLesen(cid, standort.id, d);
  if (!apps[app]) {
    const aerzte = (await d.mitarbeiter(cid).catch(() => [])).filter((u) => s(u.role) === "doctor").length || 1;
    const angebot = angebotSatz(app, aerzte);
    return { ok: true, status: "nicht_gebucht", modul: key, app, bestellbar: !!angebot, sagen: angebot || nichtGebuchtSatz(app) };
  }
  if (key === "calendr") return stand(cid, body, d);
  if (key === "clonr") return (await erstGrundlagen(cid, body, d, "clonr")) || clonrMein(cid, { ...body, aktion: "clonr" }, d);
  const m = MODULE[key];
  const zahlen = d.module ? await d.module(cid, standort.id).catch(() => null) : null;
  const n = zahlen?.[m.feld];
  if (typeof n !== "number") return { ok: true, status: "ok", modul: key, sagen: `${m.titel} kann ich gerade nicht nachsehen. Eingerichtet wird es am PC ${m.ort}.` };
  return {
    ok: true, status: "ok", modul: key, anzahl: n,
    sagen: n ? `${m.titel}: ${n} ${n === 1 ? m.eins : m.viele}. Ändern kannst du das am PC ${m.ort}.`
      : `${m.titel} ist noch nicht eingerichtet. Das geht am PC ${m.ort}; das Pickadoc-Team hilft gern dabei.`,
  };
}
