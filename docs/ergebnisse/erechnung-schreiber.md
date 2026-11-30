# Ergebnis Paket L: E-Rechnungsschreiber (`erechnung-schreiber`)

Branch `claude/pkt-l`, Stand 19.11.2026. Erzeugt ZUGFeRD-/Factur-X-Rechnungen im Profil **EN 16931
(„COMFORT“)** als XML (UN/CEFACT CII D16B) und als PDF mit angehängter `factur-x.xml`.

## Was geprüft wurde und was nicht (ehrlich)

| Prüfung | Ergebnis | Wie |
| --- | --- | --- |
| XML gegen das XSD „Factur-X 1.09.2 EN16931“ und gegen CII D16B (Schemas des Prüfer-Repos) | bestanden, alle 7 Beispielvarianten | Test `tests/logic/erechnung/cii.test.ts` mit `xmllint`; **übersprungen**, wenn `xmllint` fehlt (lokal); im GitHub-Check (`CI` gesetzt) schlägt ein fehlendes `xmllint` fehl. Seit 22.11.2026 (`c1b2e01`) liegen Schemas und XSD-Prüfung nicht mehr hier, sondern in der Bibliothek `e-rechnung-schreiber` |
| Der **echte Prüfer** (Code `src/` des Prüfer-Repos: `analyzeFile`, `verdictOf`, `rulesOf`, `checkPflichtangaben`) auf den erzeugten XML und PDF | alle 14 Dateien (7 XML + 7 PDF): Ton „ok“, „E-Rechnung erkannt (EN 16931)“, Schema geprüft ohne Befund, keine auffälligen Rechenregeln (BR-CO-10 … 17), keine fehlenden Pflichtangaben, keine Hinweise | einmalig von Hand: Kopie des Prüfer-Repos im Arbeitsordner mit `npm ci` (libxml2-wasm, pdfjs), eigener Vitest-Lauf; die Dateien schreibt der Test mit `ERECHNUNG_AUSGABE=<Ordner>` |
| Rechenregeln BR-CO-10 … 17, BR-S/Z/E/AE-08 und -05, BR-E-10 auf dem erzeugten XML | bestanden für alle Varianten | eigener kleiner XML-Leser im Test (läuft immer, auch im GitHub-Check) |
| Schematron der Norm (alle BR-/BR-DE-Regeln, KoSIT-Validator) | **nicht ausgeführt** (kein Schematron-Prozessor im Netz-losen Aufbau, Paketänderungen verboten) | Von Hand darauf geachtet: BR-CO-25 (Zahlungsziel immer gesetzt), BR-CO-26 (Verkäufer über BT-29/30/31 erkennbar), BR-E-10/BR-AE (Grund Pflicht), BR-S-02/BR-E-02 (USt-IdNr. oder Steuernummer) |
| **PDF/A-3** | **nicht konform und nicht geprüft** | siehe unten |
| Steuerliche Richtigkeit | nicht geprüft, nicht Aufgabe | Hinweis „Technische Erzeugung, keine steuerliche Beratung“ in der Oberfläche |

### PDF: kein PDF/A-3

Das PDF ist ein gewöhnliches PDF 1.7 mit Standardschrift Helvetica (nicht eingebettet), der XML als
`/EmbeddedFile` `factur-x.xml` (`/AFRelationship /Alternative`, `/AF` im Katalog, Eintrag im
`EmbeddedFiles`-Namensbaum) und XMP mit der Factur-X-Erweiterung (`fx:DocumentType` INVOICE,
`fx:DocumentFileName` `factur-x.xml`, `fx:ConformanceLevel` EN 16931). Es fehlen für PDF/A-3: eingebettete
Schriften (Standardschriften sind dafür nicht zulässig), ein Ausgabeprofil (ICC), die PDF/A-Kennung im XMP.
Ein PDF/A-Prüfer (veraPDF) stand nicht zur Verfügung (Installation wurde in dieser Sitzung nicht
freigegeben), daher wird **nichts** über PDF/A behauptet: das XMP enthält kein `pdfaid`, `RechnungPdf.pdfA3`
ist immer `false`, die Oberfläche sagt es. Der Prüfer liest die Rechnungsdaten aus dem Anhang und
bestätigt sie (siehe oben); er prüft PDF/A selbst nicht.
Weg zu PDF/A-3 (offen): Schrift als Teilmenge einbetten (z. B. eine frei lizenzierte TrueType-Schrift im
Repo, Subset-Schreiber nötig) oder Type-3-Schrift aus Strichzeichnungen, sRGB-ICC-Profil als
`OutputIntent`, `pdfaid:part=3`/`conformance=B` plus Erweiterungsschema im XMP, dann mit veraPDF prüfen.

## Dateien

- `src/logic/erechnung/`: `typen.ts` (Datenmodell, Einheitenliste), `betrag.ts` (Cent/BigInt, Rundung
  kaufmännisch, Dezimal lesen), `berechnen.ts` (Summen), `validierung.ts` (Pflichtangaben, schmale lokale
  IBAN-Prüfung), `cii.ts` (`ciiXmlErzeugen`), `pdf.ts` (`rechnungPdfErzeugen`), `vorbelegung.ts` (Verein,
  Käufer aus Person), `formular.ts` (Formular-Text zu `Rechnung`), `index.ts`.
- `src/ui/seiten/Rechnung.tsx`: Seite (Export `Rechnung`).
- Tests: `tests/logic/erechnung/` (`betrag`, `berechnen`, `validierung`, `cii`, `pdf`, `vorbelegung`,
  `formular`; Hilfen `beispiel.ts`, `xmlLesen.ts`, `schema.ts`).
- `manual_tests/12_erechnung.md`.

## Entscheidungen und Annahmen

- Beträge in Cent, Menge in Tausendstel, Steuersatz in Hundertstel Prozent; gerechnet mit `BigInt`.
  Einzelpreise mit mehr als zwei Nachkommastellen werden nicht unterstützt.
- Rundung: Positionssumme = Menge × Preis auf ganze Cent (kaufmännisch); Umsatzsteuer **einmal je
  Steuerzeile** (Kategorie und Satz) aus der Summe der Bemessungsgrundlagen, nicht je Position.
- Kategorien: S, Z, E, AE (mit Befreiungsgrund Pflicht bei E und AE; ein Grund je Kategorie). O, K, G, L, M
  nicht unterstützt. Gutschriften/Korrekturen (Typ 381/384), Rabatte/Zuschläge auf Dokumentebene,
  Anzahlungen nicht unterstützt.
- Zahlung: Überweisung (Code 58, IBAN, BIC optional, Verwendungszweck = Rechnungsnummer) oder
  SEPA-Lastschrift (Code 59, Gläubiger-ID BT-90, Mandatsreferenz BT-89, Käufer-IBAN BT-91). Fälligkeit
  immer gesetzt (BR-CO-25), Zahlungsbedingungstext wird erzeugt, wenn leer.
- Leistungszeitpunkt: ein Tag (BT-72) oder ein Zeitraum (BG-14), Pflicht (§ 14 Abs. 4 Nr. 6 UStG; der
  Prüfer verlangt die strukturierte Angabe).
- Verkäufer nur mit Steuernummer und ohne Registernummer: die Steuernummer wird zusätzlich als BT-29
  geschrieben, damit BR-CO-26 erfüllt ist.
- MINIMUM und BASIC WL werden **bewusst nicht** geschrieben: der Prüfer stuft sie nicht als E-Rechnung
  ein (BMF 15.10.2024), sie wären für den Verein nutzlos.
- Das PDF zeigt nur Zeichen der WinAnsi-Zeichentabelle; andere werden als „?“ gedruckt, die Seite meldet
  sie (`ersetzteZeichen`); das XML enthält sie richtig.
- PDF und XML sind bei gleicher Eingabe byte-gleich (keine Uhr, keine Zufallszahl; Erstellungsdatum =
  Rechnungsdatum).
- Die Seite füllt den Verkäufer aus dem `verein`-Objekt (Name, Anschrift, IBAN, BIC, Gläubiger-ID, E-Mail)
  und den Käufer aus einer Person (Name, Hauptanschrift, E-Mail, IBAN, Mandatsreferenz). Es fehlen im
  Bestand: USt-IdNr., Steuernummer und Registernummer des Vereins; sie werden von Hand eingegeben.
  Die erfundenen IBANs der Beispielsicherung bestehen die Prüfsumme nicht immer; die Seite meldet dann den
  Fehler statt eine Rechnung zu schreiben.

## Registrierung der Seite

In `src/logic/navigation/baum.ts` die Seite anlegen und in einen Bereich hängen (Vorschlag: Bereich
„Beiträge“ oder „Verein“), z. B.:

```ts
// SEITEN
rechnung: { name: 'Rechnung' },
// BAUM, z. B. Bereich „Verein“ (dritte Seite ersetzen oder einen Bereich erweitern):
bereich('verein', 'Verein', ['benutzer', 'vereinsdaten', 'rechnung']),
```

In `src/ui/App.tsx`:

```tsx
import { Rechnung } from './seiten/Rechnung';
// SEITEN:
rechnung: () => <Rechnung />,
```

(`SeitenId` ergibt sich aus `SEITEN`; falls die Typen ein Union von Hand führen, dort `'rechnung'` ergänzen.)

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/erechnung/`, `src/ui/seiten/Rechnung.tsx` | E-Rechnungsschreiber (German UI): ZUGFeRD/Factur-X-Profil EN 16931 als CII-D16B-XML und als PDF mit angehängter `factur-x.xml` (kein PDF/A-3, ehrlich ausgewiesen); Datenmodell in Cent/BigInt, Summen und Rundung, Validierung der Pflichtangaben § 14 UStG, Formular mit Vorbelegung aus Verein und Person. Tests gegen die XSD des Prüfer-Repos (xmllint, sonst übersprungen) und eigene Rechenregel-Prüfung |
| `manual_tests/12_erechnung.md` | Manuelle Tests der Seite „Rechnung“ |

## Offene Punkte

1. **PDF/A-3** (siehe oben) und Schematron-Prüfung der Norm (KoSIT-Validator) – beides nur mit
   zusätzlichen Werkzeugen möglich.
2. Die lokale IBAN-Prüfung `ibanGueltig` in `validierung.ts` kann durch die gemeinsamen Prüfungen aus
   `src/logic/pruefung/` (Paket „pruefungen“, Worktree wt-c) ersetzt werden; gleiches gilt für BIC,
   Gläubiger-ID und Mandatsreferenz. Die Signatur `(text) => boolean` bleibt; nur dort tauschen.
3. USt-IdNr./Steuernummer/Registernummer des Vereins gehören in die Vereinsdaten (Seite „Vereinsdaten“).
4. Rechnungsnummern vergibt die Seite nicht; ein fortlaufender Nummernkreis (§ 14 Abs. 4 Nr. 4 UStG) fehlt.
5. Die Seite speichert nichts (kein Eintrag im Bestand, keine Ablage der Rechnung); ein erzeugtes Dokument
   gehört später als Objekt `dokument` zur Person (Änderung über `aendern`).
6. Der Test mit `xmllint` läuft nur lokal; im GitHub-Check wird er übersprungen. Wenn die XSD-Prüfung auch
   dort laufen soll, müssten die vier Dateien des Ordners `factur-x-1.09.2-en16931` (Apache-2.0) ins
   Repo kopiert werden – das wurde nicht getan (Lizenzhinweis, Größe).
