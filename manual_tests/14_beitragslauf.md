# Beitragslauf (Sollstellung)

Stand 28.11.2026. Getestet wird `dist/index.html` mit dem Beispielverein (erfundene Daten), Seite
„Beiträge“ im Bereich „Beiträge“ (Mitte).

## MT-14-01: Vorschau

1. Seite „Beiträge“ öffnen, Zeitraum „Ganzes Jahr“, Jahr wie vorgeschlagen.

**Erwartet:** Vorgeschlagen ist das nächste Jahr. Ein Feld „Stichtag“ gibt es nicht mehr; darunter steht, dass jede
Rate an ihrem Fälligkeitstag beurteilt wird (Entscheidung 13, GLD-6).

**Erwartet:** Tabelle je Mitgliedschaft (Nummer, Name, Positionen mit Fälligkeit, Text und Betrag) mit
Summe. Jede Rate gehört zu einer Mitgliedschaft, die an ihrem Fälligkeitstag aktiv ist, zum Satz dieses Tages. Zahlweise
ohne bekannte Kennung erscheint unter „Nicht zuordenbar“ und wird nicht gebucht.

## MT-14-02: Zeitraum wechseln

1. Zeitraum „1. Quartal“, dann „März“ wählen.

**Erwartet:** jährliche Beiträge nur im Januar, halbjährliche im Januar und Juli, vierteljährliche zu
Quartalsbeginn, monatliche jeden Monat; Cent-Beträge ergeben über das Jahr genau den Jahresbetrag.

## MT-14-06: Satzänderung und Eintritt im Jahr

Voraussetzung: Beispielverein; eine Beitragsart mit vierteljährlicher Zuordnung bekommt unter „Beitragsarten“ einen neuen
Satz ab 01.07. des nächsten Jahres (doppelter Betrag).

1. Seite „Beiträge“, Zeitraum „Ganzes Jahr“, nächstes Jahr.

**Erwartet:** Bei diesem Mitglied sind die Raten zum 01.01. und 01.04. zum alten Satz, die zum 01.07. und 01.10. zum neuen
Satz berechnet.

2. Ein Mitglied mit jährlicher Zahlweise und Eintritt im März des nächsten Jahres ansehen (falls keins da ist: unter
   „Mitglieder“ ein neues mit diesem Eintritt anlegen und einen jährlichen Beitrag zuordnen).

**Erwartet:** Es bekommt keine Rate; unter „Nicht zuordenbar“ steht „… 9 Monate ohne Rate (April, …), nicht anteilig
berechnet – bitte von Hand prüfen“ (Entscheidung 12: nur melden).

## MT-14-03: Buchen

1. „Buchen“ antippen, die Rückfrage mit „Abbrechen“ schließen (nichts passiert), erneut „Buchen“ und
   „Ja, buchen“.
2. Im Detail eines Mitglieds den Kontostand ansehen.

**Erwartet:** Meldung mit der Zahl der Sollbuchungen; die Vorschau zeigt alle Positionen als „schon
gebucht“, „Buchen“ ist gesperrt; ein Lauf steht in der Liste; der Kontostand des Mitglieds ist um den
Betrag gestiegen.

## MT-14-04: Rückgängig

1. Beim Lauf „Rückgängig“ und „Ja, rückgängig“.

**Erwartet:** Lauf als „rückgängig gemacht“ markiert, Kontostand wieder wie vorher; in der Buchungsliste
stehen Soll- und Gegenbuchung (Art `stornoSoll`), nichts ist gelöscht. Danach lässt sich derselbe
Zeitraum wieder buchen.

Nach einem Umzug (automatisch getestet in `tests/logic/beitraege/uebernommen.test.ts`): Ein Kind mit eigenem
halbjährlichem Beitrag, „Ganzes Jahr“ gebucht, dann im März in eine andere Familie umhängen und die Vorschau für
dasselbe Jahr ansehen. **Erwartet:** Für das Kind ist nichts neu zu buchen und unter „Nicht zuordenbar“ steht
nichts zu ihm.

## MT-14-05: Lesemodus

1. Die App in einem zweiten Tab öffnen (Lesemodus).

**Erwartet:** Felder und Knöpfe der Seite sind gesperrt.
