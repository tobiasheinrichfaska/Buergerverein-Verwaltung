# Ergebnis Paket „pruefungen“

Reine Prüflogik für die Felder des Datenmodells, übernommen aus dem Projekt Fragebogen
(dem Fragebogen-Repo, gleiche Lizenz), neu geschrieben und neu getestet.

## Was gebaut wurde

- `src/logic/pruefung/ergebnis.ts` – einheitliches Ergebnis `{ ok, normalisiert?, meldung?, art: 'fehler' | 'hinweis' }`.
  `ok: true` mit `meldung` ist ein Hinweis zu einem brauchbaren Wert; `ok: false` mit `art: 'hinweis'` ist „auffällig“ (z. B. über 110 Jahre alt).
- `src/logic/pruefung/pruefungen.ts` – Einzelprüfungen: `ibanPruefen`, `ibanTeile`, `bicPruefen`, `bicPasstZuIban`, `bicAusIban`,
  `plzPruefen`, `emailPruefen`, `telefonPruefen`, `datumPruefen`, `geburtsdatumPruefen`, `mandatsreferenzPruefen`,
  `glaeubigerIdPruefen`, `steuerIdPruefen`, `svNummerPruefen`, `zahlPruefen`, `pflichtPruefen`.
- `src/logic/pruefung/laender.ts` – Tabellen (IBAN-Längen, IBAN-Gebiete, ISO-Ländercodes, Auslands-PLZ-Formate).
- `src/logic/pruefung/feld.ts` – `feldPruefen(objektart, feld, wert, kontext?)` (Zuordnung Prüfung ↔ Feld) und
  `bestandPruefen(bestand, tag)` → Liste von `Fund { objektId, objektart, feld, meldung, art }` für die spätere Seite „Prüfprotokoll“.
- `src/ui/pruefung.ts` – `pruefHinweis(objektart, feld, wert, kontext?)` → Text oder `undefined`.
- Tests: `tests/logic/pruefung/pruefungen.test.ts`, `tests/logic/pruefung/feld.test.ts` (dort der Befund der Beispielsicherung).

## Zuordnung Feld → Prüfung

| Objekt.Feld | Prüfung |
|---|---|
| `bankverbindung.iban`, `verein.iban` | `ibanPruefen` |
| `bankverbindung.bic`, `verein.bic` | `bicPruefen` (in `bestandPruefen` zusätzlich `bicPasstZuIban`) |
| `anschrift.plz`, `verein.plz` | `plzPruefen` (Kontext `land`) |
| `kontakt.wert` | je `bezug.art`: `email` → `emailPruefen`; `telefon`/`telefonDienst`/`mobil`/`fax` → `telefonPruefen`; `homepage` ungeprüft |
| `verein.email` | `emailPruefen` |
| `person.geburtsdatum` | `geburtsdatumPruefen` |
| `mitgliedschaft.eintritt` | Tag, Zukunft nur Hinweis |
| `mitgliedschaft.austritt`, `kuendigungAm`, `beitragszuordnung.seit`, `ehrung.datum`, `kontobuchung.datum` | Tag ab 1900 (Zukunft erlaubt) |
| `mandat.datum` | Tag, nicht in der Zukunft |
| `mandat.referenz` | `mandatsreferenzPruefen` |
| `verein.glaeubigerId` | `glaeubigerIdPruefen` |
| `kontobuchung.betragCent`, `beitragsart.betragJahr` | `zahlPruefen` (ganze Zahl bzw. ≥ 0, Hinweis ab 1000) |

Zusätzlich in `bestandPruefen`: Pflichtfelder (IBAN, Mandatsreferenz, Mandatsdatum, Mitgliedsnummer; Eintritt nur als Hinweis; Nachname natürlicher Personen),
Mandatsreferenz eindeutig, Austritt nicht vor Eintritt. Geprüft wird der Wert, der am Stichtag gilt.

## Einbindung in MitgliedDetail (später, nicht Teil dieses Pakets)

Im Eingabefeld des Editors („Ändern“ / „Neuer Wert ab …“) neben dem Eingabefeld:

```ts
import { pruefHinweis } from '../pruefung';
// objekt = Objekt, das bearbeitet wird; feld = Feldname; eingabe = aktueller Text im Eingabefeld
const hinweis = pruefHinweis(objekt.art, feld, eingabe, {
  kontaktart: objekt.bezug.art,                       // nur für kontakt.wert nötig
  land: String(wertAm(objekt.felder.land, heute()) ?? ''), // nur für anschrift.plz nötig
});
// {hinweis && <p className="hinweis">{hinweis}</p>}
```

Der Hinweis sperrt das Speichern nicht (Vereinsdaten sind oft ungenau). Wer die bereinigte Schreibweise speichern will
(IBAN ohne Leerzeichen, ISO-Tag), nimmt `feldPruefen(...)?.normalisiert`. Datumsfelder liefern `TT.MM.JJJJ` wie `JJJJ-MM-TT` als `normalisiert: 'JJJJ-MM-TT'`.

## Registrierung der Seite

Keine Seite in diesem Paket. Für die spätere Seite „Prüfprotokoll“: `bestandPruefen(bestand, heute())` aufrufen und die Funde
nach `art` und `objektart` gruppieren; `objektId` führt zum Mitglied über `bezug.personId` bzw. `bezug.mitgliedschaftId`.

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/pruefung/` | Checks of single values (`ibanPruefen`, `bicPruefen`, `plzPruefen`, `emailPruefen`, `telefonPruefen`, `datumPruefen`, `geburtsdatumPruefen`, `mandatsreferenzPruefen`, `glaeubigerIdPruefen`, `steuerIdPruefen`, `svNummerPruefen`) after the Fragebogen repo; `feldPruefen` maps them to the fields of the data model, `bestandPruefen` checks the whole stock (findings for a „Prüfprotokoll“ page) |
| `src/ui/pruefung.ts` | `pruefHinweis(objektart, feld, wert, kontext?)`: note text beside an input, or nothing |

## Befund auf der Beispielsicherung (beispiel-a-standard, Stichtag 2026-11-19)

16 Funde: 1 Fehler, 15 Hinweise.

- 1 Fehler: Vereins-IBAN `verein.iban` hat eine falsche Prüfziffer (erfundene Nummer).
- 13 Hinweise: E-Mail-Adressen mit Umlauten vor dem @ (z. B. `kontakt:5:0000001011`).
- 2 Hinweise: Mitgliedschaften `0000000501`, `0000000502` ohne Eintrittstag.
- Keine Funde bei den 97 Bankverbindungen (IBAN, BIC), 160 Anschriften, 97 Mandaten, Telefonnummern und Geburtsdaten.
- `beispiel-c-grenzfaelle` zeigt zusätzlich ein Geburtsdatum über 110 Jahre (nicht als Test festgeschrieben).

## Offene Punkte

- Kein Bankverzeichnis: BIC aus IBAN/BLZ ist nicht ermittelbar (nur Hinweis); eine Bundesbank-BLZ-Liste und die Prüfziffernverfahren der Kontonummern gibt es weder hier noch im Fragebogen.
- Steuer-ID und Versicherungsnummer sind geprüft und getestet, aber keinem Feld zugeordnet (das Datenmodell hat keine solchen Felder).
- Ob der Eintritt fehlen darf, ist eine fachliche Frage (hier nur Hinweis).
- Einbindung in `MitgliedDetail.tsx` und die Prüfprotokoll-Seite folgen in der Integration.
