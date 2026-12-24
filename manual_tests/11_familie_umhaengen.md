# Familie: Umhängen und Hauptmitglied

Stand 19.11.2026. Getestet mit `dist/index.html` und dem Beispielverein (erfundene Daten).

## MT-11-01: Kinder zur abgetrennten Ehefrau umhängen

1. Ein Mitglied mit Familienmitgliedschaft öffnen, bei der Partner/in „Eigene Mitgliedschaft abtrennen …“ wählen, Datum eintragen, „Ausführen“.
2. Beim Hauptmitglied der alten Familie „Umhängen …“ wählen, ein Kind wählen, die Ehefrau über die Suche als Ziel wählen, gleiches Datum, „Ausführen“.

**Erwartet:** Das Kind erscheint bei der Ehefrau als Teilnehmer (Rolle „Kind“), ihre Mitgliedschaft ist „Familie“; in der alten Familie ist das Kind ab dem Datum beendet. Verlauf zeigt jeden Schritt.
Die Trefferliste der Zielsuche nennt jede laufende Familie nur einmal (mit dem Hauptmitglied), beendete Mitgliedschaften und die eigene
fehlen.

## MT-11-02: Hauptmitglied wechseln / tritt aus

1. Bei einer Familie „Hauptmitglied wechseln …“, Partner/in wählen, Datum, „Ausführen“.
2. Bei einer anderen Familie „Hauptmitglied tritt aus …“, Nachfolger wählen, letzten Tag eintragen.

**Erwartet:** Der neue Hauptmitglied-Eintrag gilt ab dem Datum, der Zahler wechselt mit, ein Hinweis zum SEPA-Mandat erscheint. Beim Austritt endet der bisherige Hauptmitglied am letzten Tag. Fehler (z. B. Hauptmitglied umhängen) erscheinen rot.

## MT-11-03: Ein befristeter eigener Beitrag bleibt befristet

Die Regel ist automatisch getestet (`tests/logic/modell/audit2.test.ts`, MIT-8). Hier nur die Anzeige.

Voraussetzung: Eine Partnerin in einer Familie hat einen eigenen Beitrag, dessen Zuordnung schon mit einem letzten Tag
in der Zukunft beendet ist (z. B. 30.06. des nächsten Jahres).

1. Bei der Partnerin „Eigene Mitgliedschaft abtrennen …“ wählen, als Datum den 01.01. des nächsten Jahres eintragen, „Ausführen“.
   Die neue Mitgliedschaft der Partnerin erscheint.
2. In der neuen Mitgliedschaft beim Beitrag das Feld „gueltig“ mit „Ändern / Verlauf“ öffnen.
   Der Eintrag gilt ab dem 01.01. und endet am 30.06., wie vorher geplant; er ist nicht unbefristet.

## MT-11-04: Hauptmitglied-Wechsel behält ein vorgemerktes Ausscheiden

Die Regel ist automatisch getestet (`tests/logic/modell/familie-runde4.test.ts`, MIT-12). Hier nur die Anzeige.

Voraussetzung: In einer Familie ist ein Angehöriger schon zum 31.12. dieses Jahres entfernt.

1. Bei dieser Familie „Hauptmitglied wechseln …“ wählen, den Angehörigen wählen, ein Datum vor dem 31.12. eintragen, „Ausführen“.
   Ein Hinweis erscheint: „… scheidet am 31.12.… aus der Mitgliedschaft aus (schon vorgemerkt). Danach hat sie kein
   Hauptmitglied; bitte rechtzeitig wechseln.“
2. Beim neuen Hauptmitglied die Teilnahme mit „Ändern / Verlauf“ öffnen.
   Der Eintrag „Hauptmitglied“ endet am 31.12.; er ist nicht unbefristet.

## MT-11-05: Ein vorgemerkter Hauptmitglied-Wechsel wird nicht abgeschnitten

1. Bei einer Familie „Hauptmitglied wechseln …“ wählen, den Angehörigen wählen, den 01.01. des nächsten Jahres eintragen, „Ausführen“.
2. Beim selben Angehörigen „Aus der Familie entfernen …“ wählen, letzten Tag 31.12. dieses Jahres, „Ausführen“.
   **Erwartet:** rote Meldung „… ist ab dem 01.01.… als Hauptmitglied vorgemerkt …“; nichts geändert. Ebenso bei
   „Eigene Mitgliedschaft abtrennen …“ und „Umhängen …“ zum 01.01.
3. „Hauptmitglied wechseln …“ zum 01.01. wählen, das bisherige Hauptmitglied wählen, „Ausführen“, dann Schritt 2 wiederholen.
   **Erwartet:** Der Angehörige wird entfernt, die Familie behält ihr Hauptmitglied.
4. Bei einer anderen Familie „Hauptmitglied wechseln …“ zum 01.01. auf den Angehörigen ausführen, danach zum 01.06.
   desselben Jahres zurück auf das bisherige Hauptmitglied. Dann beim (noch) Hauptmitglied „Hauptmitglied tritt aus …“
   wählen, den Angehörigen wählen, letzten Tag 31.12. dieses Jahres, „Ausführen“.
   **Erwartet:** rote Meldung „… ist ab dem 01.06.… als Hauptmitglied vorgemerkt …“; nichts geändert.
5. Bei einer Familie mit mindestens zwei Angehörigen „Hauptmitglied wechseln …“ zum 01.03. des nächsten Jahres auf den
   ersten ausführen, danach zum 01.01. desselben Jahres den zweiten wählen.
   **Erwartet:** rote Meldung „… ist ab dem 01.03.… als Hauptmitglied vorgemerkt …“; nichts geändert. Nach „Hauptmitglied
   wechseln …“ zum 01.03. auf den zweiten geht der Wechsel zum 01.01.
