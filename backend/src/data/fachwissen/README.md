# Fachwissen je Fachrichtung

Wissensdatenbank für Lena (Erkennung und Korrektur im Gespräch), Sophie (Abrechnung) und Clara.
Sie liegt bewusst neben `../landingpages-catalog/`: gleiche Schlüssel (`specialtyKey`), damit die
Einrichtung einer Praxis das passende Wissen zusammen mit Besuchsgründen, Dokumenten und
ClonR-Skripten an die Fachrichtung koppelt.

Eine Datei je Fachrichtung: `<specialtyKey>.json` (z. B. `zahnmedizin.json`, `gynaekologie.json`).

## Aufbau

```jsonc
{
  "specialtyKey": "zahnmedizin",
  "specialtyNameDe": "Zahnmedizin",
  "version": 1,
  "stand": "2026-12-09",
  "quellen": { "<id>": { "titel": "…", "url": "https://…" } },
  "bereiche": { "<key>": "Anzeigename" },
  "eintraege": [
    {
      "b": "Kompositfüllung",          // Fachbegriff (so soll es im Transkript stehen)
      "k": "behandlung",               // Kategorie, siehe unten
      "r": ["kons"],                   // Bereich(e) innerhalb der Fachrichtung
      "u": ["Kunststofffüllung", "KUF", "Plombe"], // so sagen es Patienten, Praxis, Umgangssprache
      "a": ["F1"],                     // Kürzel im Befund oder in der Kartei (optional)
      "q": ["doccheck_zm"]             // Quellen-IDs aus "quellen"
    }
  ]
}
```

Kategorien (`k`): `behandlung`, `diagnostik`, `befund`, `erkrankung`, `symptom`, `anatomie`,
`physiologie`, `medikament`, `material`, `instrument`, `abkuerzung`.

## Regeln

- Nichts erfinden. Jeder Eintrag nennt eine Quelle. Abrechnungspositionen und Gebühren stehen
  **nicht** hier, sondern in PlanR.
- `u` enthält nur Bezeichnungen, die tatsächlich in Praxis oder Patientensprache vorkommen,
  keine erfundenen Verhörer. Verhörer lernt Lena aus echten Fällen.
- Das Sprachmodell nutzt die Datei als Kontext. Es gibt keine Regex-Muster darauf.
- Medikamente: Wirkstoff als `b`, Handelsnamen und Patientenausdrücke in `u`. Keine Dosierungen.
