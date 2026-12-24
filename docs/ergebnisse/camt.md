# Ergebnis: Leser für camt.053-Kontoauszüge

Datei: `src/logic/beitraege/camt.ts`, Tests: `tests/logic/beitraege/camt.test.ts`.

## Was es tut

`camtLesen(xmlText)` liest einen Kontoauszug im Format camt.053 (ISO 20022, Versionen .001.02 und .001.08)
und gibt `{ zeilen, fehler }` zurück. Eine Zeile (`CamtZeile`) erweitert `Auszugszeile` aus
`zahlungen.ts` um `endToEndId`, `mandatsreferenz`, `ruecklastschrift`, `rueckgrund`;
`zahlungenZuordnen` nimmt das Ergebnis unverändert (`Kontoauszug`-kompatibel, ein Test prüft das).

## Annahmen

- Eigener, strenger XML-Leser (kein `DOMParser`; reine Logik). Abgelehnt: DOCTYPE, jede Entität außer den fünf
  vordefinierten und numerischen Zeichenverweisen, mehrere Wurzelelemente, Tiefe über 64. Namensräume werden
  ignoriert (nur der lokale Name zählt). Größe höchstens 20 Mio. Zeichen (Text-Länge, nicht Bytes).
- Wurzel muss `Document` mit `BkToCstmrStmt` sein; ein Auszug ohne `Ntry` ist ein Fehler.
- Betrag: nur Ziffern, optional Punkt mit höchstens zwei Nachkommastellen, nur EUR. Datum aus `BookgDt/Dt`
  (oder `DtTm`), muss ein echter Tag sein.
- Vorzeichen aus `CdtDbtInd` (CRDT +, DBIT −). Nach ISO 20022 nennt `CdtDbtInd` auch bei einer Stornobuchung
  (`RvslInd` = true) die Richtung der Buchung selbst: DBIT bleibt ein Ausgang (z. B. Rücklastschrift), CRDT
  ein Eingang (eine Zahlung des Vereins kam zurück).
- Gegenseite: `Dbtr`/`DbtrAcct`, wenn die (bei `RvslInd`: ursprüngliche) Buchung ein Eingang war, sonst
  `Cdtr`/`CdtrAcct` (in .08 auch unter `Pty/Nm`).
- Mehrere `TxDtls` in einem `Ntry` ergeben je eine Zeile mit dem Einzelbetrag (`AmtDtls/TxAmt/Amt`); mit nur
  einem `TxDtls` zählt der Betrag des `Ntry`. Alle `Ustrd` einer Zeile werden mit Leerzeichen verbunden.
- Platzhalter (`NOTPROVIDED`, `NONREF` …) zählen als leer, bei der Bankreferenz wie bei der End-to-End-Referenz
  (`beitraege/referenz.ts`, auch für die CSV-Spalte und `EREF+`).
- Rücklastschrift: sobald `RtrInf` vorhanden ist, ist `ruecklastschrift` true; `rueckgrund` = `Rsn/Cd` oder `Rsn/Prtry`.
  Als Rücklastschrift des Vereins gilt nur ein Ausgang (`ruecklastschriftText`); ein Eingang mit `RtrInf` oder mit
  `RvslInd` = true (`storno`) ist eine Rückgabe (`rueckgabeText`).
  Der Leser bucht und zuordnet nichts; die Zuordnung behandelt Rückläufer noch nicht gesondert (offen).
- Fehler haben die Zeile des `Ntry` (bzw. der XML-Stelle); fehlerhafte Einträge werden übersprungen, die übrigen gelesen.
  Der Auszug ist nur brauchbar, wenn `fehler` leer ist (wie beim CSV).
- Nicht ausgewertet: Buchungsstatus (`Sts`), `BkTxCd`, Salden.

## Registrierung in der Oberfläche (späterer Lauf)

In `src/ui/seiten/Rueckstaende.tsx` (um Zeile 285): Dateiname auf `.xml` prüfen (oder Text beginnt nach BOM/Leerraum
mit `<`) und dann `setAuszug(camtLesen(await datei.text()))`, sonst `kontoauszugLesen`. `accept` der Dateiauswahl
um `.xml` erweitern; Hinweistext „CSV oder camt.053 (XML)“. Rückläufer (`ruecklastschrift`) in der Vorschau kennzeichnen.
