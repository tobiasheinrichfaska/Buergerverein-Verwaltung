# Ergebnis: Mahnwesen (Mahnläufe)

des Projekts 20.11.2026: „auch Mahnläufe“. Keine Buchführung — Mahnwesen heißt hier: Fälligkeiten erkennen,
Mahnstufen führen, Schreiben und Listen erzeugen. Es wird nichts auf dem Beitragskonto gebucht; eine Mahngebühr
steht nur im Schreiben (Standard 0 €).

## Registrierung der Seite

Schon eingetragen (Aufgabe erlaubte die Änderung): `src/ui/App.tsx` → `laeufe: () => <MahnReiter />`;
`src/logic/navigation/baum.ts` → `geplant: true` bei `laeufe` entfernt. Dadurch ist der Bereich „SEPA“ nicht mehr
„geplant“; die Tests `navigation.test.ts` und `hilfesuche.test.ts` sind angepasst. Das Lastschrift-Paket nutzt später
`mandate` / `einzug`. Neue Objektart `mahnung` in `src/logic/modell/typen.ts`, `OBJEKTARTEN` in
`src/logic/speicher/vereinsstand.ts` und der ART-Tabelle in `src/logic/abgleich/vorschlaege.ts`.

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/mahnwesen/` | Dunning (no bookkeeping): `konfiguration.ts` (levels, minimum, templates as data in object `auswertung:mahnwesen`, strict placeholders, defaults 14/28/42 days, deadline 14, fee 0), `kandidaten.ts` (`offenePosten`: payments oldest first; `mahnkandidaten`: level by age, notes for left members / direct-debit / deadline running / no date; `kandidatenAlsCsv`), `lauf.ts` (`mahnlaufBuchen` all-or-nothing, object `mahnung`; `mahnlaufRueckgaengig` ends `gebucht`, nothing deleted; `mahnlaeufe`), `schreiben.ts` (`mahnschreiben`, `mahnschreibenFuer`, `alsText`) |
| `src/ui/seiten/Mahnlauf.tsx`, `Mahnvorlagen.tsx`, `MahnReiter.tsx`, `src/io/textLaden.ts` | Page „Läufe“ with tabs „Mahnlauf“ and „Vorlagen“; text download |
| `manual_tests/16_mahnlauf.md` | MT-16-01–16-05 |

## Offene Punkte

- Mindestbetrag: „Saldo größer als“ (genau 5,00 € wird nicht gemahnt), wie in der Aufgabe.
- Fälligkeit = Buchungsdatum der Sollbuchung (SPG kennt keine eigene Zahlungsfrist). Posten ohne Datum erzeugen nur einen Hinweis.
- Die nächste Stufe wird erst nach Ablauf der Frist der vorigen angeboten (Hinweis „Frist läuft“); sie springt auf die erreichte Stufe, wenn Stufen übersprungen wurden.
- Eine Mahnung gilt nur für die offene Forderung, die seit ihrer ältesten Fälligkeit besteht; wird alles bezahlt und entsteht später neue Schuld, beginnt es wieder bei Stufe 1.
- Ausgetretene und Lastschrift-Zahler werden nur mit Hinweis gelistet (Lastschrift: Einzug abwarten); der Platzhalter `{{lastschriftHinweis}}` gilt für Mitglieder mit Mandat, falls ein Schreiben trotzdem erzeugt wird.
- Schreiben nennen die zum Zeitpunkt des Erzeugens offenen Posten (nicht den Stand des Lauftags); sind sie inzwischen bezahlt, wird das Schreiben verweigert.
- Gutschriften (negative Sollbuchungen) werden wie Zahlungen behandelt; Spenden zählen nicht.
- Sperren im Lesemodus: Kästchen, „Mahnlauf buchen“, „Rückgängig“ und die Vorlagenfelder sind gesperrt; Listen und Downloads nicht.
- Vorlagen: Stufenzahl in der Oberfläche fest (Zahl der vorhandenen Stufen); die Logik kann 1–5 Stufen.
