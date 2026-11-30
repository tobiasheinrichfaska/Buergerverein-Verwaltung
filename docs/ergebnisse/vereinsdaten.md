# Ergebnis: Paket „vereinsdaten“ (Vereinsdaten, Einstellungen, Meine Daten, Hilfe)

## Registrierung der Seite

- `src/ui/App.tsx`: in `SEITEN` eintragen
  `vereinsdaten: () => <Vereinsdaten />` (`src/ui/seiten/Vereinsdaten.tsx`),
  `einstellungen: () => <Einstellungen />` (`Einstellungen.tsx`),
  `'meine-daten': () => <MeineDaten />` (`MeineDaten.tsx`),
  `hilfe: () => <Hilfe />` (`Hilfe.tsx`).
- `src/logic/navigation/baum.ts`: bei `vereinsdaten`, `einstellungen`, `'meine-daten'`, `hilfe` das Feld
  `geplant: true` entfernen.

## Zeilen für die CLAUDE.md-Tabelle

| `src/ui/FeldEditor.tsx` | Reusable editor for one field with validity: value today, entries with validity/source, „Neuer Wert“ from a day (`neuerWertAb`), correct one entry (`eintragErsetzen`), optional note function; returns the new entry list, the caller stores it with `aendern`. `MitgliedDetail.tsx` has its own copy and is unchanged |
| `src/logic/ansichten/vereinsdaten.ts`, `src/logic/pruefung/verein.ts` | Club object `verein`: `VEREINSFELDER` (nine fields from SPG, `ustId`, `steuernummer`, `registernummer` by hand), `vereinSicherstellen`, `vereinsfelderZeigen`; `vereinFeldHinweis` (Gläubiger-ID, USt-IdNr., Steuernummer with the rules of the e-invoice writer, register number, plus `feldPruefen`) |
| `src/logic/modell/einstellungen.ts` | Settings as data: object `einstellungen` (kind `auswertung`), one field per value with validity; `einstellung(b, name, tag)` with default, `einstellungSetzen`, `einstellungenAnsicht`; only `geburtstageVorschauTage` is read (page Geburtstage) and changeable, document limits and day behaviour are marked placeholders |
| `src/logic/hilfe/hilfe.ts`, `src/daten/hilfe/` | Manual as data (`HILFE`, German, numbers from the code's constants) and search ignoring case/umlauts/ß |
| `src/logic/geraete/eigenesGeraet.ts` | `geraetenamePruefen`, `geraetUmbenennen` (own row of the device list) |
| `src/ui/seiten/{Vereinsdaten,Einstellungen,MeineDaten,Hilfe}.tsx` | The four pages of the areas Verein / Ich |
| `manual_tests/21_verein_und_ich.md` | MT-21-01–21-05 |

## Offene Punkte

- Objekt `einstellungen` hat die Objektart `auswertung` (keine eigene Art, damit `typen.ts` und
  `OBJEKTARTEN` in `vereinsstand.ts` unverändert bleiben). Bei Bedarf später eigene Art `einstellung`.
- Nur `geburtstageVorschauTage` wirkt. `stichtagVerhalten`, `dokumentMaxMB` (10), `dokumentWarnungMB` (500)
  stehen als Platzhalter ohne Schalter da, bis Dokumente gespeichert werden und Listen einen Stichtag kennen.
  Passphrase-Mindestlänge und Leerlaufzeit werden nur angezeigt (Konstanten aus `regeln.ts`).
- `src/ui/seiten/Geburtstage.tsx` minimal geändert (Standardende des Zeitraums aus der Einstellung).
- `vorbelegung.ts` der Rechnung sollte `ustId`, `steuernummer`, `registernummer` aus `verein` lesen.
- „Meine Daten“: der Gerätename wird in der Geräteliste (`geraet:liste`) gespeichert; fehlt die eigene Zeile,
  legt die Seite sie an wie die Seite „Geräte“. Ein „Letzter Kontakt“ gibt es erst mit dem Vereinsserver.
- Hilfe: Die Gerätesperre ist als „vorgesehen, noch nicht eingebunden“ beschrieben (`Sperre.tsx` ist in
  `main.tsx` nicht eingehängt); den Text anpassen, sobald sie es ist. Berechtigungen: aktionen
  `einstellung-aendern` und `feld-aendern` laufen über `darf` (heute immer ja).
- Hilfetext je Abschnitt von Hand gegen den Code geprüft; Tests prüfen Zahlen (Passphrase, Leerlauf, Sperre) und
  Seitennamen, nicht jede Aussage.
