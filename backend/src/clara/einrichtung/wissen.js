// Praxis-Einrichtung mit Clara: Teil "wissen" (Michael 04.12.2026: "Clara muss immer Infos rund um ihre Aktionen
// kennen: wofuer die Unterschrift, wofuer Raeume, wofuer Foto, wie sie durch den Stimmklon leitet").
// Je Aktion: wofuer es gut ist und wie es ablaeuft. Geht als "context" an Clara (V8 reicht es als "kontext" ans
// Modell, gesprochen wird es nicht von selbst). Nur Belegtes: Quelle steht jeweils dabei (docgendaweb bzw. call.html).

export const STIMM_TEXT = "Ich bin damit einverstanden, dass meine Stimme von Pickadoc geklont wird. Ich habe die volle Kontrolle über die Inhalte, die mit meiner Stimme generiert werden. Das Ziel besteht darin, mit ein paar Sekunden Audio eine synthetische Stimme zu erzeugen, die genau wie ich klingt.";

export const WISSEN = {
  // Standort-Daten (praxis.js)
  praxis: "Praxisdaten: Name, Adresse und Kontakt der Praxis. Pickadoc nutzt sie überall, wo die Praxis gegenüber Patienten auftritt, etwa bei der Online-Buchung und in Nachrichten an Patienten.",
  // fachgruppe.js: Paket aus Besuchsgruenden, Dokumenten, ClonR-Skripten
  fachgruppe: "Fachgruppe: spielt einmal je Praxis ein fertiges Paket ein, passend zum Fach: Besuchsgründe, SignR-Dokumente und ClonR-Skripte. Danach muss die Praxis nicht bei null anfangen; alles bleibt änderbar.",
  // mitarbeiter.js: Zugang + bei Behandlern eigener Kalender
  mitarbeiter: "Mitarbeiter: jeder bekommt einen eigenen Zugang zu Pickadoc. Behandler bekommen zusätzlich einen eigenen Kalender, in dem ihre Termine liegen und Patienten buchen können.",
  // appointmentDialog.tsx pickFreeRoomId(doctor.roomIds), freeTimeSlotsCalculator.ts (roomIds des Besuchsgrunds)
  zimmer: "Zimmer: Bei einem Termin des Behandlers sucht Pickadoc automatisch ein freies Zimmer aus seinen Zimmern aus. So werden Zimmer nicht doppelt belegt. Ist keines frei, passt der Termin dort nicht.",
  // sprechzeiten.js: availabilitySlots im eigenen Kalender
  sprechzeiten: "Sprechzeiten: die wöchentlichen Zeiten im eigenen Kalender, in denen Termine angeboten werden, auch für die Online-Buchung. Pausen sind frei.",
  // besuchsgruende.js
  besuchsgruende: "Besuchsgründe: das, was der Patient bei der Buchung auswählt, zum Beispiel Kontrolle oder Schmerzen. 'Online buchbar' entscheidet, ob Patienten ihn selbst im Internet buchen können; die Dauer bestimmt, wie lang der Termin wird.",
  // benachrichtigungen.js: notificationsSettings des Standorts
  benachrichtigungen: "Benachrichtigungen: welche SMS und E-Mails Patienten zu ihren Terminen bekommen, etwa Bestätigung und Erinnerung. Erinnerungen senken vergessene Termine.",
  // calendarPage.tsx (calendar.avatarUrl = user.avatarUrl), kioskDocsPage.tsx, dashboardPage.tsx (Bewertungen)
  foto: "Profilfoto: erscheint an deinem Kalender und damit dort, wo Pickadoc dich zeigt, etwa am Self-Check-in und bei Bewertungen. Am besten ruhiger Hintergrund und gutes Licht.",
  // formEditor signatureFormItem inputUser "doctor", missingDoctorFieldsDialog.tsx, letterInlineEditor.tsx
  unterschrift: "Unterschrift: wird in SignR-Dokumenten und Briefen dort eingesetzt, wo der Arzt unterschreibt. So musst du nicht jedes Dokument einzeln von Hand unterschreiben. Unterschreiben mit dem Finger auf dem Handy.",
  // clonr.js, landingPageCtrl.tsx (videoGroups je Besuchsgrund)
  clonr: "ClonR: Videos, in denen du mit deinem Gesicht und deiner Stimme Patienten einen Besuchsgrund erklären. Patienten sehen sie auf der Terminseite zu ihrem Besuchsgrund. Dafür braucht es ein Foto und deine Stimme, in beliebiger Reihenfolge; dann erzeugt Clara die Videos.",
  clonr_foto: "ClonR-Foto: Ausgangsbild für deinen Video-Avatar, also das Gesicht in den Videos. Am besten frontal, Schultern sichtbar, ruhiger Hintergrund, gutes Licht. Es darf dasselbe Bild wie das Profilfoto sein, muss hier aber noch einmal hochgeladen werden.",
  // call.html pfStimme: Text, Aufnahmeknopf, ab 20 s "zum Beenden antippen", min 8 s, max 60 s, anhoeren, Speichern
  clonr_stimme: `Stimmklon, so geht es: Auf dem Handy erscheint ein kurzer Text. Rundes Feld antippen, den ganzen Text ruhig und deutlich in normalem Tempo vorlesen, am besten in einem stillen Raum, und zum Beenden noch einmal antippen. Etwa 20 bis 30 Sekunden reichen; unter 8 Sekunden ist es zu kurz. Solange hört Clara nicht zu. Danach kann man sich die Aufnahme anhören und speichern oder neu aufnehmen. Mit dieser Probe spricht dein Avatar später die Videos. Der Text lautet: "${STIMM_TEXT}"`,
  clonr_videos: "ClonR-Videos: je Besuchsgrund ein Video mit deinem Avatar und deiner Stimme, auf Wunsch auch in weiteren Sprachen. Videos kosten Credits; Clara nennt vorher die Schätzung und startet erst nach Ja. Feinschliff am PC im ClonR-Studio.",
  team: "Team lesen: zu jeder Person aus den Einstellungen Rolle, Zimmer, Kalender, Sprechzeiten und ob Foto und Unterschrift hinterlegt sind. Ändern geht für die eigenen Sachen per Clara, für andere am PC unter Einstellungen.",
  modul: "Module: Zusatzbausteine wie ClonR, Telefon oder Self-Check-in. Eingerichtet wird nur, was gebucht ist; nicht Gebuchtes kann Clara mit Preis zur Bestellung anbieten.",
  modul_bestellen: "Modul bestellen (heute ClonR, das zu Vera gehört): nur Praxis-Admins; Clara nennt den Preis und legt nach einem klaren Ja die Bestellung zum Unterschreiben aufs Handy. Freigeschaltet ist erst mit der Unterschrift.",
  // kolleginnen.js (06.12.2026): wie der Knopf "Freischalten" in der App (kolleginnenService.ts)
  kolleginnen: "KI-Kolleginnen: Clara (Kalender), Bianca (Telefon), Lisa (Recall), Nadine (Post), Lena (Doku), Sophie (Abrechnung), Julia (QM), Marie (Personal), Vera (Videos), Diana (Marketing). Jede Praxis bucht, wen sie braucht; nicht Gebuchte kann Clara mit Preis zum Freischalten anbieten. Der Preis hängt von der Zahl der Behandler ab und kommt immer aus dem Werkzeug (kollegin_freischalten ohne Ja), nie aus dem Kopf.",
  bestellung_stand: "Bestell-Stand: Clara sagt, welche Rechnung der Praxis offen ist, ob die Zahlung erkannt wurde und wer neu im Team ist. Die Bank-Überwachung von Pickadoc gleicht Zahlungseingänge automatisch ab, solange eine Bestellung auf Zahlung wartet; am schnellsten geht eine Echtzeitüberweisung mit der Rechnungsnummer als Verwendungszweck. Clara nennt nie einen Kontostand. Nur für Admins oder den zahlenden Kunden der Praxis.",
  kollegin_freischalten: "Kollegin freischalten: nur Praxis-Admins. Clara zählt die Behandler, nennt den Preis je Kollegin und die Summe und legt nach einem klaren Ja die Bestellung zum Unterschreiben aufs Handy: Kolleginnen, Preis, Datum, Besteller, Rechnungsempfänger. Freigeschaltet ist erst mit der Finger-Unterschrift, dann sofort. Bezahlt wird über die Monatsrechnung (bis zum 20. anteilig ab heute, danach ist der Rest des Monats frei), beim einzelnen Nachbuchen gibt es keinen Rabatt. Pickadoc und der Besteller bekommen eine Mail. Abbestellen geht auch bei Clara (kollegin_abbestellen).",
  kollegin_abbestellen: "Kollegin abbestellen: nur Praxis-Admins, schriftlich. Clara sagt, zu wann es endet (immer zum Monatsende, der laufende Monat wird noch voll berechnet), und legt nach einem klaren Ja die Abbestellung zum Unterschreiben aufs Handy. Abbestellt ist erst mit der Finger-Unterschrift. Bis zum Monatsende läuft die Kollegin weiter. Pickadoc bekommt eine Mail, die Person eine Bestätigung; zurücknehmen kann Pickadoc bis zum Monatsende. Clara selbst lässt sich nicht abbestellen, sie ist die Grundausstattung. Läuft eine Kollegin noch über den bisherigen Vertrag, beendet Pickadoc sie von Hand.",
  // credits.js (06.12.2026): Regeln wie die Plattform (creditPolicy.ts), Bestellung mit Unterschrift wie bei den Kolleginnen
  credits: "Video-Credits: für Veras Videos (ClonR und Marketing-Videos). Jede Praxis hat einmalig 250 Frei-Credits, 5 Credits kosten 4 Sekunden Video. Nachbestellen kann man Pakete mit 500, 1000 oder 2500 Credits; gekaufte Credits verfallen nicht. Stand, Pakete und Preise kommen immer aus dem Werkzeug (credits), nie aus dem Kopf.",
  credits_bestellen: "Video-Credits bestellen: nur Praxis-Admins. Clara nennt Paket und Preis und legt nach einem klaren Ja die Bestellung zum Unterschreiben aufs Handy. Erst mit der Finger-Unterschrift sind die Credits da, dann sofort. Berechnet wird einmalig mit der nächsten Monatsrechnung. Pickadoc und der Besteller bekommen eine Mail.",
};

/** Alles Wissen am Stueck (fuer den Stand beim Einstieg): Clara kennt dann jede Aktion, bevor sie sie ruft. */
export function wissenAlles() {
  return Object.values(WISSEN).join("\n");
}

/** Haengt das Wissen zur Aktion als context an; bestehender context bleibt vorn. */
export function mitWissen(aktion, antwort) {
  if (!antwort || typeof antwort !== "object") return antwort;
  const w = aktion === "stand" ? wissenAlles() : WISSEN[aktion];
  if (!w) return antwort;
  const vorher = typeof antwort.context === "string" && antwort.context.trim() ? `${antwort.context.trim()}\n` : "";
  return { ...antwort, context: `${vorher}Hintergrund (nur bei Nachfrage oder zur Erklärung nutzen): ${w}` };
}
