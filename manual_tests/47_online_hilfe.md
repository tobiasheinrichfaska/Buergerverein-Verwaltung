# Online-Hilfe

Automatisch geprüft (nicht hier wiederholen): jede Seite, jeder Reiter mit eigenem Recht und jede Unterseite hat
ein Hilfethema; jeder Knopf- und Feldname in Anführungszeichen steht so in der App; Inhaltsverzeichnis, Suche und
„Siehe auch“ (`tests/logic/hilfe/`). Hier geht es um das, was nur ein Mensch am Bildschirm sieht.

Getestet wird mit dem Beispielverein.

## MT-47-01: Hilfe zu dieser Seite

1. Seite „Beiträge“ öffnen.
   → Oben rechts steht der Knopf „? Hilfe zu dieser Seite“.
2. Den Knopf wählen.
   → Rechts legt sich ein Fenster „Hilfe“ über die Seite, mit dem Thema „Beitragslauf buchen“. Darunter steht
   „Zu finden: Beiträge › Beiträge“.
3. Unter „Siehe auch“ „Rückstände ansehen“ wählen.
   → Das Thema wechselt. Oben erscheint „← Zurück“.
4. „← Zurück“ wählen.
   → Wieder „Beitragslauf buchen“.
5. „Inhalt“ wählen.
   → Das Inhaltsverzeichnis nach Aufgabenbereichen.
6. „Schließen“ wählen.
   → Das Fenster ist weg, die Seite „Beiträge“ steht wie vorher da.

## MT-47-02: Reiter und Unterseiten öffnen ihr eigenes Thema

1. Seite „Mitglieder“ öffnen, Reiter „Familien“ wählen, „? Hilfe zu dieser Seite“.
   → Thema „Familienübersicht“ (nicht „Mitgliederliste“). Schließen.
2. Reiter „Liste“ wählen, ein Mitglied öffnen, „? Hilfe zu dieser Seite“.
   → Thema „Ein Mitglied ansehen und ändern“. Schließen.
3. „← Zurück“ zur Liste, „? Hilfe zu dieser Seite“.
   → Thema „Mitgliederliste“. Schließen.
4. Seite „Läufe“, Reiter „Vorlagen“, „? Hilfe zu dieser Seite“.
   → Thema „Mahnstufen und Vorlagen“. Schließen.
5. Seite „Einzug“ öffnen, nach unten zum Abschnitt „Ohne Zahlart“ gehen, dort „? Hilfe zu diesem Abschnitt“.
   → Thema „Zahlart nachtragen“.

## MT-47-03: Eingaben bleiben stehen

1. Seite „Neu“ (Bereich „Mitglieder“) öffnen. Bei „Vorname“ `Erika` und bei „Nachname (Pflicht)“ `Beispiel`
   eintippen, nicht anlegen.
2. „? Hilfe zu dieser Seite“ wählen.
   → Thema „Neues Mitglied anlegen“.
3. Mit der Maus neben das Fenster auf die abgedunkelte Seite klicken.
   → Das Fenster schließt sich. In „Vorname“ steht weiter `Erika`, in „Nachname (Pflicht)“ `Beispiel`.

## MT-47-04: Mit der Tastatur

1. Seite „Rückstände“ öffnen. Mit der Tabulatortaste bis „? Hilfe zu dieser Seite“ gehen, Eingabetaste.
   → Das Fenster öffnet sich; vorgelesen bzw. hervorgehoben ist die Überschrift des Themas.
2. Mehrmals die Tabulatortaste drücken.
   → Der Fokus wandert nur durch das Fenster (Suchfeld, Knöpfe, Verweise) und springt am Ende wieder an den
   Anfang, nie auf die Seite dahinter.
3. Escape drücken.
   → Das Fenster schließt sich, der Fokus steht wieder auf „? Hilfe zu dieser Seite“.
4. Zu den Rädern zurück, mit der Tabulatortaste den Mittelknopf „Hilfe“ des unteren Rades anwählen, Eingabetaste.
   → Das Fenster öffnet sich mit dem Inhaltsverzeichnis.

## MT-47-05: Auf dem Telefon

1. Die App auf einem Telefon (oder im Browser in Telefonbreite) öffnen, Seite „Einzug“, „? Hilfe zu dieser Seite“.
   → Das Fenster füllt die ganze Breite, nichts ragt seitlich heraus; der Text lässt sich nach unten wischen.
2. „Schließen“ antippen.
   → Die Seite „Einzug“ steht unverändert da.

## MT-47-06: Vor der Anmeldung

1. Auf der Seite „Benutzer“ „Abmelden“ wählen und bestätigen.
   → Die Anmeldemaske; oben rechts „? Hilfe zu dieser Seite“.
2. Den Knopf wählen.
   → Thema „Anmelden und abmelden“. Die Suche und „Inhalt“ funktionieren auch hier.

## MT-47-07: Ohne Rechte und im Lesemodus

1. Als Benutzer mit der Vorlage „Lesezugriff“ anmelden (siehe `30_rechte.md`), Seite „Mitglieder“ öffnen.
   → Oben „Schreibgeschützt wegen Rechten“, daneben trotzdem „? Hilfe zu dieser Seite“.
2. Den Knopf wählen.
   → Das Thema öffnet sich wie bei allen anderen; Suche und Verweise gehen.
3. Im Bereich „Ich“ die Seite „Hilfe“ öffnen.
   → Die ganze Hilfe mit Inhaltsverzeichnis und Lizenzen, auch ohne irgendein Recht.
