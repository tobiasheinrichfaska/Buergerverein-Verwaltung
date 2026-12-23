# Manuelle Tests: Einzugsverlauf und Kontoauszug (camt.053)

Voraussetzung: App mit dem Beispielverein (oder einem übernommenen Bestand), angemeldet. Für MT-27-01 und MT-27-02 braucht die Seite „Einzug“ gültige Vereinsdaten (Gläubiger-ID, gültige IBAN), siehe MT-22-03.

## MT-27-01: Einzug als eingezogen vermerken

1. Bereich „SEPA“, Seite „Einzug“ öffnen. Am Seitenende stehen „Einzugsverlauf“ („Noch kein Einzug als eingezogen vermerkt.“) und der Knopf „Als eingezogen vermerken“.
2. Die Datei erzeugen („XML-Datei laden“). Die Datei wird nur geladen, der Verlauf bleibt leer.
3. „Als eingezogen vermerken“ klicken. Die Rückfrage nennt Ausführungsdatum, Zahl der Posten und Summe. „Abbrechen“: nichts passiert.
4. Erneut klicken und bestätigen: die Meldung „Der Einzug ist als eingezogen vermerkt.“ erscheint, im Einzugsverlauf steht eine Zeile mit Datum, Posten, Summe und Dateiname.
5. Nach dem Vermerken steht unter „Einziehbar“ nichts mehr von diesen Beträgen; „Als eingezogen vermerken“ ist nicht bedienbar (siehe MT-27-06).
6. In einem Fenster, das nur liest (zweiter Reiter), ist der Knopf nicht bedienbar.

## MT-27-02: Folge- statt Erstlastschrift, letzte Nutzung

1. Vor dem Vermerken in der Tabelle „Einziehbar“ merken, welche Mitgliedschaften „FRST“ tragen und welche Mandate in der Seite „Mandate“ „erst“ als Sequenz zeigen.
2. Einzug vermerken (MT-27-01). Für eine dieser Mitgliedschaften eine neue Forderung erzeugen (Beitragslauf für einen weiteren Zeitraum) und die Seite „Einzug“ neu öffnen: sie trägt nun „RCUR“, eingezogen wird nur die neue Forderung; der Hinweis „Erstlastschrift für ein Mandat, das älter als 3 Monate ist“ verschwindet für sie.
3. Seite „Mandate“: die eingezogenen Mandate zeigen Sequenz „folge“, die letzte Nutzung ist das Ausführungsdatum des vermerkten Einzugs (Zahlungen zählen seit Entscheidung 11 nicht mehr als Nutzung).
4. App neu laden: der Verlauf ist noch da (er liegt im Bestand und in der Sicherungsdatei).

## MT-27-03: Kontoauszug als camt.053 einlesen

1. Seite „Rückstände“, Abschnitt „Kontoauszug einlesen“. Der Hinweistext nennt „CSV … oder camt.053 (XML)“; die Dateiauswahl bietet auch `.xml` an.
2. Eine camt.053-Datei (`.xml`, z. B. ein erfundener Auszug mit einer Gutschrift) wählen: je Buchung erscheint eine Zeile mit Betrag, Datum, Name, Verwendungszweck und Zuordnungsvorschlag. Nichts wird automatisch gebucht.
3. Eine CSV-Datei wählen: wie bisher.
4. Eine kaputte `.xml` (z. B. nur `<a><b></a>`) wählen: „Der Kontoauszug wurde nicht übernommen“ mit „Zeile N: …“, keine Buchungszeilen.

## MT-27-04: Rücklastschriften erkennen

1. Einen camt.053-Auszug mit einer Rücklastschrift (Eintrag mit `RtrInf`, z. B. Grund `AC04`) einlesen, deren
   End-to-End-Referenz keinem vermerkten Einzug gehört.
2. Über den Zeilen steht „Der Auszug enthält 1 Rücklastschrift(en) …“. Die Zeile trägt rot „Rücklastschrift – Grund: AC04: Die Lastschrift kam zurück. Bitte nicht als Zahlung buchen.“ Darunter: „Keine sichere Zuordnung: … Es wird nichts gebucht.“
3. Bei einer solchen Rücklastschrift als Ausgang (Minusbetrag) gibt es keinen Buchen-Knopf. Mit bekannter Referenz siehe MT-27-12.
   Ein Eintrag mit `RtrInf` als Eingang (`CRDT`, auch mit `RvslInd` = `true`: eine Zahlung des Vereins kam zurück) steht
   mit Plusbetrag und „Rückgabe – Grund: …“ da, zählt nicht bei den Rücklastschriften, und „Als Zahlung buchen“ ist
   gesperrt, bis „Trotzdem als Zahlung buchen“ angehakt ist. Ebenso ein Eingang mit `RvslInd` = `true` ohne `RtrInf`;
   die Zeile sagt dann nur „Rückgabe“.
4. Nach dem Einlesen sind die Salden unter „Rückstände“ unverändert.

## MT-27-05: Sammelbuchung, jede Zeile für sich

1. Eine camt.053-Datei mit einer Sammelbuchung (ein Eintrag mit zwei Einzelbuchungen von bekannten Mitgliedern) einlesen.
2. Nur in der ersten Zeile bei „andere Mitgliedsnr.“ eine fremde Nummer eintippen.
3. In der zweiten Zeile „Als Zahlung buchen“ drücken.

**Erwartet:** Das Feld der zweiten Zeile bleibt leer (auch wenn beide dieselbe „Zeile N“ tragen). Gebucht wird auf
den Vorschlag der zweiten Zeile; nur sie zeigt „Gebucht.“, die erste lässt sich weiter buchen.

## MT-27-06: Vermerktes wird nicht noch einmal eingezogen

Voraussetzung: ein vermerkter Einzug (MT-27-01), noch keine Zahlung dazu gebucht.

1. Seite „Einzug“ öffnen.

**Erwartet:** Die vermerkten Mitgliedschaften stehen nicht unter „Einziehbar“. Der Abschnitt „Wegen vermerkter Einzüge zurückgehalten“ nennt je Mitgliedschaft Nummer, Betrag und Einzugsdatum; unter „Nicht eingezogen“ steht die Gruppe „Schon als eingezogen vermerkt, Zahlung noch nicht gebucht“. Ihr Erklärtext rät, bei der Bank zu prüfen, ob der Einzug gelaufen ist, und sonst „Wieder freigeben“ zu nutzen. Er rät **nicht**, eine Zahlung zu buchen.

2. Unter „Rückstände“ für eines dieser Mitglieder die Zahlung mit Datum ab dem Ausführungsdatum in voller Höhe buchen, zurück zu „Einzug“ (Stichtag mindestens auf das Zahlungsdatum stellen).

**Erwartet:** Das Mitglied fehlt im Abschnitt „zurückgehalten“; im Einzugsverlauf (Zeile aufklappen) steht „Zahlung gebucht“.

3. Die Zahlung unter „Rückstände“ stornieren (wie bei einer Rücklastschrift), zurück zu „Einzug“.

**Erwartet:** Das Mitglied ist wieder zurückgehalten, mit dem Zusatz „(eine Zahlung wurde storniert)“. Es wird nicht von selbst erneut eingezogen.

## MT-27-07: Wieder freigeben

1. Im Abschnitt „Wegen vermerkter Einzüge zurückgehalten“ bei einem Mitglied „Wieder freigeben“ drücken, in der Rückfrage „Abbrechen“.

**Erwartet:** Nichts ändert sich. Die Rückfrage warnt vor doppeltem Einzug.

2. Erneut drücken und bestätigen.

**Erwartet:** Meldung „Wieder freigegeben.“; das Mitglied steht wieder unter „Einziehbar“. Auf dem Beitragskonto ist nichts gebucht. Im Einzugsverlauf steht beim Posten „wieder freigegeben am … von …“.

3. Im Einzugsverlauf die Zeile aufklappen, „Alle offenen Posten wieder freigeben“ drücken und bestätigen (Fall „Datei nie eingereicht“).

**Erwartet:** Alle noch offenen Posten stehen wieder unter „Einziehbar“; derselbe Einzug lässt sich erneut vermerken.

4. Mit einem Benutzer ohne Schreibrecht für „Einzug“ oder in einem nur lesenden zweiten Reiter öffnen.

**Erwartet:** Die Freigabe-Knöpfe sind nicht bedienbar.

5. Im Verein mit zwei Geräten: auf Gerät A freigeben, beide abgleichen.

**Erwartet:** Gerät B zeigt dieselbe Freigabe mit Benutzer und Datum.

## MT-27-08: Alter Vermerk

Voraussetzung: ein vermerkter Einzug, noch keine Zahlung dazu gebucht, dessen Ausführungsdatum mehr als 8 Wochen
(56 Tage) zurückliegt. Dafür z. B. die Uhr des Testrechners nach dem Vermerken um 9 Wochen vorstellen und die App
neu laden.

1. Seite „Einzug“ öffnen.

**Erwartet:** Im Abschnitt „Wegen vermerkter Einzüge zurückgehalten“ steht beim Einzug „– alt, bitte prüfen“. Der
Betrag ist weiter zurückgehalten, er wird nicht von selbst wieder eingezogen.

2. Im Einzugsverlauf die Zeile aufklappen.

**Erwartet:** Die Zeile endet mit „– alt, bitte prüfen“, ebenso jeder noch offene Posten. Posten mit „Zahlung gebucht“
oder „wieder freigegeben“ tragen den Zusatz nicht.

3. Die Uhr so stellen, dass genau 56 Tage seit dem Ausführungsdatum vergangen sind, App neu laden.

**Erwartet:** Der Zusatz „alt, bitte prüfen“ fehlt noch (er erscheint erst ab dem 57. Tag).

4. Die Uhr zurückstellen.

## MT-27-09: Zwei Geräte vermerken offline dasselbe Mitglied

Voraussetzung: Verein mit zwei Geräten A und B am Server, beide abgeglichen. Beide sind danach ohne Netz (z. B. WLAN
aus).

1. Auf Gerät A die Seite „Einzug“ öffnen, die Datei laden und „Als eingezogen vermerken“ bestätigen.

**Erwartet:** Im Einzugsverlauf von A steht der Einzug.

2. Auf Gerät B ein anderes Ausführungsdatum wählen (z. B. einen Bankarbeitstag später), die Datei laden und „Als
   eingezogen vermerken“ bestätigen.

**Erwartet:** Auf B steht der Einzug ebenfalls im Verlauf (B weiß nichts von A).

3. Gerät A wieder ins Netz nehmen und abgleichen.

**Erwartet:** Der Einzug von A ist übernommen.

4. Gerät B wieder ins Netz nehmen und abgleichen.

**Erwartet:** Der Einzug von B wird **nicht** übernommen, sondern steht als Vorschlag da. Der Grund nennt, dass für
die Mitgliedschaft inzwischen auf einem anderen Gerät ein Einzug vermerkt wurde. Nicht offensichtlich: Die Datei von
B kann trotzdem schon bei der Bank sein; der Vorschlag macht den doppelten Einzug nur sichtbar, er hält kein Geld
auf. Bei der Bank prüfen.

## MT-27-10: Freigeben-Knopf bei einem Stichtag in der Vergangenheit

Die Regel ist automatisch getestet (`tests/logic/lastschrift/vermerkt-offen.test.ts`, NA-7). Hier nur die Anzeige.

Voraussetzung: Ein vermerkter Einzug, bei dem für ein Mitglied die Zahlung nach dem Ausführungsdatum gebucht ist.

1. Auf der Seite „Einzug“ den Stichtag auf einen Tag zwischen Ausführungsdatum und Zahlungsdatum stellen.
   Unter „Wegen vermerkter Einzüge zurückgehalten“ steht das Mitglied mit „(nach dem Stichtag bezahlt oder freigegeben)“ und ohne Knopf „Wieder freigeben“.
2. Im „Einzugsverlauf“ den Einzug aufklappen.
   Der Posten steht für den Stichtag als „noch offen“, der Knopf „Alle offenen Posten wieder freigeben“ zählt ihn nicht mit.

## MT-27-11: Zahlung über die End-to-End-Referenz

Die Regeln (R3-1 bis R3-3, Entscheidung „Einzug“ vom 28.11.2026) sind automatisch getestet
(`tests/logic/lastschrift/endezuende.test.ts`). Hier nur, ob die Seiten die Referenz durchreichen.

Voraussetzung: ein vermerkter Einzug (MT-27-01) und ein erfundener camt.053-Auszug, dessen Gutschrift für ein Mitglied
des Einzugs in `<EndToEndId>` die Referenz aus der geladenen XML-Datei trägt (`BV-<Nummer>-<Ausführung>`, beim zweiten
Einzug desselben Mitglieds mit `-1` dahinter).

1. Seite „Rückstände“, Auszug einlesen.
   Die Zeile schlägt das Mitglied als „sicher“ vor, Treffer „Lastschrift-Referenz“.
2. „Als Zahlung buchen“, dann Seite „Einzug“.
   Das Mitglied ist nicht mehr zurückgehalten; im Einzugsverlauf steht beim Posten „Zahlung gebucht“. Kam zwischen
   Einzug und Gutschrift eine Gebühr dazu, wird sie im nächsten Einzug eingezogen (früher nie, R3-1).
3. Gegenprobe mit einer CSV ohne Spalte „Kundenreferenz (End-to-End)“ und ohne `EREF+` im Verwendungszweck.
   Nicht offensichtlich: Eine solche Zahlung deckt den Vermerk nur, soweit sie nicht für neuere Forderungen sein kann;
   im Zweifel bleibt ein Betrag zurückgehalten (nie doppelt eingezogen). Nach Prüfung bei der Bank „Wieder freigeben“.

## MT-27-12: Rücklastschrift buchen

Voraussetzung: MT-27-11 Schritt 2 (Zahlung mit Referenz gebucht) und ein erfundener camt.053-Auszug mit einer Belastung
(`DBIT`) derselben Referenz, `RtrInf` mit Grund `AC04` und `<Chrgs><Amt Ccy="EUR">3.00</Amt></Chrgs>`.

1. Seite „Rückstände“, Auszug einlesen.
   Die Zeile nennt „Sicher zugeordnet über die End-to-End-Referenz …“ und was gebucht wird (Zahlung storniert,
   Einzug nicht mehr zurückgehalten, Bankgebühr, Mandat markiert). Im Feld „Bankgebühr (€)“ steht „3,00“.
2. Das Feld leeren und „Rücklastschrift buchen“ drücken.
   Rote Meldung „Bitte die Bankgebühr eintragen (0, wenn keine berechnet wurde).“; nichts ist gebucht.
3. „3,00“ eintragen und „Rücklastschrift buchen“.
   Meldung „Zeile …: Rücklastschrift gebucht.“ Im Mitgliedsdetail stehen ein Storno („Rücklastschrift …“) und eine
   Gebühr von 3,00 €; der Saldo ist um Beitrag und Gebühr gestiegen.
4. Seite „Einzug“.
   Das Mitglied steht unter „Rücklastschrift: Mandat markiert“ und wird nicht eingezogen; im Einzugsverlauf steht
   „Rücklastschrift am …“.
5. Seite „Läufe“ › „Mahnlauf“ mit einem Stichtag, an dem der Betrag fällig genug ist.
   Das Mitglied wird gemahnt (Kästchen), nicht mit „bitte den Einzug abwarten“ übergangen.
6. Den Auszug noch einmal einlesen.
   Die Zeile sagt „Diese Rücklastschrift ist schon gebucht.“ und bietet keinen Knopf.
   Auch die Gutschrift aus MT-27-11 noch einmal einlesen: „Achtung: Zu dieser Lastschrift ist schon eine
   Rücklastschrift gebucht: das Geld ging zurück.“; „Als Zahlung buchen“ ist gesperrt, bis „Trotzdem noch einmal
   buchen“ angehakt ist. Dasselbe, wenn die Rücklastschrift vor der Gutschrift gebucht wurde.
7. Eine Überweisung und eine Belastung, deren `<EndToEndId>` nur `NOTPROVIDED` lautet: die Überweisung buchen,
   dann den Auszug noch einmal lesen. Die Belastung bietet keine Rücklastschrift an.
8. Ein Auszug ohne `Chrgs` (Gebühr nicht genannt).
   Das Feld ist leer, darunter „Der Auszug nennt keine Gebühr: bitte den Betrag von der Bank eintragen.“ Es wird nie
   ein Betrag vorbelegt, den die Bank nicht genannt hat.
