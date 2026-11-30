# Ergebnis: Seite „Einzug“ (SEPA-Lastschrift)

Gebaut: `src/ui/seiten/Einzug.tsx` (Seite, `useBestand()`), `src/logic/ansichten/einzugAnsicht.ts` (reine Aufbereitung:
maskierte IBAN, Zeilen mit Summe, Ausschlussgründe auf Deutsch gruppiert, Befunde mit Erklärung, fehlende Vereinsdaten,
Dateiname, Vorlauf-Eingabe), `tests/logic/ansichten/einzugAnsicht.test.ts`, `manual_tests/22_einzug.md` (MT-22-01–22-04).

## Entscheidungen und Annahmen

- Der Stichtag ist zugleich Einreichungstag und Tag der Saldenbildung. Das Ausführungsdatum ist der Vorschlag der Logik
  (`fruehesterAusfuehrungstag`), von Hand überschreibbar.
- Dateiname `einzug-<Ausführungsdatum>.xml` (nicht das Erstelldatum).
- Der Download ändert den Bestand nicht: kein `<Schreibschutz>`; er funktioniert auch im Nur-Lesen-Reiter. Recht:
  `darf(benutzerName(), 'lastschrift-erzeugen')`.
- Die Datei gibt es nur ohne Fehler-Befunde; fehlende Vereinsdaten (Name, Gläubiger-ID, IBAN) stehen zusätzlich als eigener
  Hinweis mit Verweis auf „Vereinsdaten“ oben.
- Die Seite wurde nicht im Browser ausprobiert (keine React-Testbibliothek); getestet ist die Logik-Hilfsdatei.
- Die Befund-Erklärungen kennen nur die häufigsten Codes; unbekannte bekommen einen allgemeinen Satz.

## Registrierung der Seite

In `src/ui/App.tsx` (bei den anderen Seiten) importieren und für die Seite `einzug` eintragen:

```tsx
import { Einzug } from './seiten/Einzug';
// in der Zuordnung Seiten-ID -> Komponente (wie bei den übrigen Seiten):
einzug: <Einzug />,
```

In `src/logic/navigation/baum.ts` die Seite von „geplant“ auf gebaut setzen (Zeile 51):

```ts
einzug: { name: 'Einzug' },   // vorher: { name: 'Einzug', geplant: true },
```

(Der Knoten `sepa/einzug` steht bereits im Bereich `bereich('sepa', 'SEPA', ['mandate', 'einzug', 'laeufe'])`.)

## Zeilen für die CLAUDE.md-Tabelle

| `src/ui/seiten/Einzug.tsx`, `src/logic/ansichten/einzugAnsicht.ts` | Page „Einzug“ (SEPA direct debit): day, lead time, execution day (proposal from the logic), table of collectable memberships (masked IBAN, sum), excluded items grouped by reason in German, findings with explanation, pain.008 download only without errors (`einzug-<date>.xml`, version .08/.02) |
| `manual_tests/22_einzug.md` | MT-22-01–22-04 |
| `docs/ergebnisse/einzug-seite.md` | Ergebnis der Seite, Registrierung |
