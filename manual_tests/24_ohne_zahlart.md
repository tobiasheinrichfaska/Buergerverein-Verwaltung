# 24 – Ohne Zahlart

Voraussetzung: Beispielverein (Werkseinstellung) oder ein übernommener Bestand, angemeldet. Der
Beispielverein hat aktive Mitgliedschaften ohne Zahlart (Entscheidung des Vereins 20.11.2026, Nr. 6 und 7).

## MT-24-01: – Liste und Suche

1. Seite „Ohne Zahlart“ öffnen.
2. Erwartet: je aktiver Mitgliedschaft ohne Zahlart eine Zeile mit Nummer, Name des Hauptmitglieds und dem
   Hinweis „hat ein Mandat“ oder „ohne Mandat“; oben der Zähler „Ohne Zahlart: n“.
3. Im Feld „Suche“ eine Nummer, dann einen Namen in anderer Groß-/Kleinschreibung eintippen (Umlaut als ae/oe/ue
   geht auch): nur die Treffer bleiben, der Zähler zeigt „gezeigt: …“. Ein Unsinnswort: „Keine Treffer.“
4. „Mitglied öffnen“ öffnet das Mitglied oben auf der Seite „Einzug“; „← Zurück“ führt zur Seite zurück. Den Knopf
   gibt es nur, wenn der angemeldete Benutzer „Mitglieder“ lesen darf (MT-30-12).

## MT-24-02: – Zahlart eintragen

1. In einer Zeile „Zahlart wählen …“ öffnen: Auswahl „SEPA-Lastschrift (s)“, „Barzahler (b)“, „Rechnung (r)“,
   „Lastschrifteinzug (alt, vor SEPA) (l)“. „Eintragen“ ist ohne Wahl nicht anklickbar.
2. „SEPA-Lastschrift“ wählen, „Eintragen“.
3. Erwartet: Meldung „Zahlart für Nummer … eingetragen.“, die Zeile verschwindet, der Zähler sinkt um 1.
4. Das Mitglied öffnen: Feld „Zahlart“ der Mitgliedschaft zeigt den neuen Wert ab heute, der frühere (leere)
   Eintrag steht im Verlauf („Ändern / Verlauf“).

## MT-24-03: – Sperre im Einzug

1. Seite „Einzug“ öffnen, solange noch Zeilen unter „Ohne Zahlart“ stehen.
2. Erwartet: unter „Befunde der Prüfung“ je Mitgliedschaft ein **Fehler** „Zahlart fehlt – bitte nachtragen …“;
   unter „Nicht eingezogen“ die Gruppe „Fehler: Zahlart fehlt – Datei gesperrt“ (aufgeklappt); der Knopf
   „XML-Datei laden“ ist gesperrt („Solange Fehler offen sind, gibt es keine Datei.“).
3. Bei allen Zeilen auf „Ohne Zahlart“ die Zahlart eintragen, zurück zu „Einzug“: der Fehler ist weg; sind keine
   anderen Fehler offen (Vereinsdaten, IBAN …), lässt sich die Datei laden.
4. Ein Mitglied mit Zahlart „Barzahler“ oder „Rechnung“ bleibt nur ein Hinweis („Zahlart ist nicht ‚Lastschrift‘“,
   falls ein Mandat vorliegt) und sperrt nichts. Ausgetretene Mitgliedschaften ohne Zahlart sperren nichts.

## MT-24-04: – Schreibschutz

1. In einem Fenster, das nur lesen darf (zweiter Tab der App), die Seite öffnen.
2. Erwartet: Auswahl und „Eintragen“ sind gesperrt; Liste und Suche funktionieren.
