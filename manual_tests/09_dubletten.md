# Dubletten finden und zusammenführen

Stand 19.11.2026. Getestet wird `dist/index.html` mit dem Beispielverein (erfundene Daten). Die Seite
„Dubletten“ ist erst nach der Registrierung durch die Integration erreichbar.

## MT-09-01: Funde ansehen

1. Seite „Dubletten“ öffnen.

**Erwartet:** im Beispielverein genau ein Fund: „Beispiel & Söhne KG“ zweimal (50 Punkte, „gleicher Name“).
Je Fund stehen beide Personen nebeneinander (Nummer, Name, Geburtsdatum, Ort) mit den drei Knöpfen.

## MT-09-02: Kein Duplikat

1. Beim Fund „Kein Duplikat“ antippen.

**Erwartet:** Meldung „Als ‚kein Duplikat‘ gemerkt“, der Fund verschwindet und kommt auch nach dem
Wechsel der Seite nicht wieder. In der Person steht das Feld „keineDublette“ mit der anderen Kennung.

## MT-09-03: Zusammenführen

1. Beim Fund „Zusammenführen: behalte links“ antippen; die Rückfrage nennt die behaltene Person.
2. Erst „Abbrechen“ (nichts passiert), dann erneut und „Ja, zusammenführen“.
3. Seite „Mitglieder“ öffnen und die beiden Nummern suchen.

**Erwartet:** Meldung mit der Zahl der angelegten Einträge, abweichenden Werten und Hinweisen (z. B.
SEPA-Mandate werden nicht kopiert). Der Fund ist weg; in der Mitgliederliste erscheint nur noch die
behaltene Person (die entfallende steht nicht mehr doppelt dort). Im Detail der entfallenden Person
(Suche mit „auch ausgetretene“ nicht nötig, Nummer direkt) bleibt alles erhalten; nichts wurde gelöscht.

## MT-09-04: Eigener Beitrag einer Angehörigen geht mit

Die Regel ist automatisch getestet (`tests/logic/modell/audit2.test.ts`, MIT-9). Hier nur die Meldung.

Voraussetzung: Ein Fund, bei dem die entfallende Person Angehörige in einer Familie ist und dort einen eigenen Beitrag hat.

1. Beim Fund „Zusammenführen“ mit der anderen Person als behaltener antippen und „Ja, zusammenführen“.
   Die Meldung enthält „Die eigenen Beiträge von <entfallende Person> in Mitgliedschaft <Nummer> gelten ab dem Tag der Zusammenführung für <behaltene Person>.“
2. Die Familie öffnen und beim Beitrag der Angehörigen den Verlauf ansehen.
   Der Beitrag der entfallenden Person endet am Vortag, ein gleicher Beitrag der behaltenen Person beginnt heute.
