// Info-Videos aus ClonR fuer Lenas Worksheet (Michael 12.12.2026), nur lesen.
// Die Praxis haengt ihre Videos je Behandler an die Landingpage eines
// Besuchsgrunds, dort sieht sie der Patient. Das Worksheet zeigt genau diese,
// gesucht wird also nicht nach Namen, sondern ueber den Besuchsgrund.
// Format: docgendaweb/shared/src/models/landingPageData.ts und clonR/clonRVideo.ts.

const ID = /^[A-Za-z0-9_-]{1,120}$/;
const EXTERN = "external";
const str = (v) => String(v ?? "").trim();
const https = (v) => (/^https:\/\/\S+$/i.test(str(v)) ? str(v) : "");

async function gruppe(db, clientId, id) {
  const s = await db.collection("clients").doc(clientId).collection("clonRVideos").where("groupId", "==", id).get();
  const je = new Map(); // Sprache -> neueste fertige Fassung
  s.forEach((d) => {
    const v = d.data() || {};
    const url = https(v.videoUrl);
    if (!url || v.isDeleted === true || (v.status && v.status !== "finished")) return;
    const sprache = str(v.language).slice(0, 2).toLowerCase() || "de";
    const am = v.createdAt?.toMillis?.() ?? (Date.parse(v.createdAt) || 0);
    if (!je.has(sprache) || je.get(sprache).am < am) je.set(sprache, { sprache, url, bild: https(v.thumbnailUrl), am });
  });
  return [...je.values()].sort((a, b) => (b.sprache === "de") - (a.sprache === "de") || a.sprache.localeCompare(b.sprache)).map(({ am, ...v }) => v);
}

/** b.motive: [Besuchsgrund-Nummern] -> { ok, videos: { motivId: [{kalenderId, fassungen:[{sprache,url,bild}]}] } } */
export async function worksheetVideos(db, k, b) {
  const ids = [...new Set((Array.isArray(b?.motive) ? b.motive : []).map(String))].filter((x) => ID.test(x)).slice(0, 30);
  const ort = db.collection("clients").doc(k.clientId).collection("locations").doc(k.locationId);
  const gruppen = new Map();
  const holen = (id) => { if (!gruppen.has(id)) gruppen.set(id, gruppe(db, k.clientId, id)); return gruppen.get(id); };
  const videos = {};
  await Promise.all(ids.map(async (id) => {
    const d = await ort.collection("visitMotives").doc(id).get();
    const lp = (d.exists && d.data()?.landingPage) || {};
    const aussen = Array.isArray(lp.externalVideoUrls) ? lp.externalVideoUrls : [];
    const out = await Promise.all((Array.isArray(lp.videoGroups) ? lp.videoGroups : []).slice(0, 40).map(async (g) => {
      const kalenderId = str(g?.calendarId), gid = str(g?.videoGroupId);
      if (!kalenderId || !gid) return null;
      if (gid !== EXTERN) return { kalenderId, fassungen: await holen(gid) };
      // Wie auf der Terminseite: das Video dieses Behandlers, sonst das ohne Behandler.
      const e = aussen.find((x) => str(x?.calendarId) === kalenderId) || aussen.find((x) => !str(x?.calendarId));
      return { kalenderId, fassungen: https(e?.videoUrl) ? [{ sprache: "de", url: https(e.videoUrl), bild: https(e.videoThumbnailUrl) }] : [] };
    }));
    videos[id] = out.filter((x) => x?.fassungen.length);
  }));
  return { ok: true, videos };
}
