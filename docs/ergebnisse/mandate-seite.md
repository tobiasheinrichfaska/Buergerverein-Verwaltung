# Seite „Mandate“ (SEPA)

Nur lesend, kein Schreibschutz nötig. Logik rein in `src/logic/ansichten/mandate.ts`, Oberfläche `src/ui/seiten/Mandate.tsx`.

- `mandateListe(b, tag, {ibanMaskiert, bisherEingezogen})`: je Mandat Nummer, Zahler, Referenz, Datum, IBAN, Sequenz (erst/folge nach SPG-Kennzeichen), letzte Nutzung (jüngste Zahlungsbuchung der Mitgliedschaft, bekannter Einzug, sonst Mandatsdatum – wie `einzug.ts`) und Status.
- Status, Reihenfolge der Prüfung: ruht (Mandat ohne Mitgliedschaftsbezug = Angehörige/r) · ohne Mitgliedschaft (Bezug zeigt ins Leere) · ohne IBAN · verfallen (letzte Nutzung vor 36 Monaten, `monatePlus`) · aktiv.
- `mandateZaehler`, `mandateFiltern` (Suche ohne Groß-/Kleinschreibung und Umlaute, Statusfilter), `mandateWarnungen` (Zahlart s ohne Mandat; Mandat bei Zahlart ≠ s; nur am Tag aktive Mitgliedschaften).
- Tests: `tests/logic/ansichten/mandate.test.ts` (Beispielsicherung A), Handtest `manual_tests/23_mandate.md`.
- Offen: der Einzugsverlauf ist im Bestand nicht gespeichert, die Seite übergibt `bisherEingezogen` deshalb nicht; die „letzte Nutzung“ stützt sich auf Zahlungsbuchungen.

## Registrierung der Seite

- `src/logic/navigation/baum.ts`: Seite `mandate` im Bereich SEPA von „geplant“ auf gebaut stellen.
- `src/ui/App.tsx` (bzw. die Seitenzuordnung): `import { Mandate } from './seiten/Mandate';` und `mandate: <Mandate onOeffnen={…} />` mit demselben `onOeffnen` wie bei `Familien`.
- CLAUDE.md: Zeile in der Verzeichnistabelle für `src/logic/ansichten/mandate.ts`, `src/ui/seiten/Mandate.tsx`, `manual_tests/23_mandate.md` (MT-23-01–23-03).
