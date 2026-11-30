# 39 — Familienaktionen im Verein (zwei Geräte)

Voraussetzung: Beispielverein als Verein gegründet (Seite „Geräte“ → „Verein gründen“), ein zweites Gerät gekoppelt und abgeglichen
(MT-35-01). Beide Geräte angemeldet. Alles mit erfundenen Daten. Im Beispielverein gibt es Familienmitgliedschaften mit
Hauptmitglied und Angehörigen sowie Personen mit eigener Einzelmitgliedschaft.

## MT-39-01: Angehörigen aufnehmen, ein Vorgang

1. Auf Gerät A: „Mitglieder“ → eine Familie öffnen (Hauptmitglied) → „Person aufnehmen …“ → eine Person mit Einzelmitgliedschaft suchen, Rolle „kind“, „Ausführen“.
2. Erwartung: Die Person steht in der Familie. Unter „Vorschläge“ → „Meine Änderungen“ steht „Angehörigen aufgenommen“, nach dem Abgleich „übernommen“.
3. Nach „Abgleichen“ auf Gerät B: dieselbe Person steht auch dort in der Familie.

## MT-39-02: Dieselbe Person gleichzeitig in zwei Familien

1. Beide Geräte nebeneinander, offline schalten (oder keinen Abgleich auslösen).
2. Gerät A: Person P in Familie 1 aufnehmen. Gerät B: dieselbe Person P in Familie 2 aufnehmen.
3. Erst Gerät A abgleichen, dann Gerät B.
4. Erwartung: A: „übernommen“. B: „nur noch ein Vorschlag – bitte prüfen (Die Person wurde inzwischen auf einem anderen Gerät in eine Mitgliedschaft aufgenommen, umgehängt oder abgetrennt)“. Auf beiden Geräten steht P nur in Familie 1 (und in der eigenen Einzelmitgliedschaft).
5. Auf B den Vorschlag in „Vorschläge“ ansehen: Er lässt sich als Ganzes ablehnen. Er lässt sich nicht Feld für Feld übernehmen.

## MT-39-03: Angehörigen entfernen und später in eine andere Familie aufnehmen

1. Gerät A: einen Angehörigen „Aus der Familie entfernen …“ (Tag: heute). Abgleichen.
2. Gerät A: dieselbe Person in eine andere Familie aufnehmen, Abgleichen.
3. Erwartung: Beide Schritte „übernommen“, kein Konflikt (die Person durfte die Familie verlassen und neu beitreten).

## MT-39-04: Entfernen gegen gleichzeitiges Abtrennen

1. Beide Geräte offline. Gerät A: einen Angehörigen aus der Familie entfernen. Gerät B: denselben Angehörigen „Eigene Mitgliedschaft abtrennen …“.
2. A abgleichen, dann B.
3. Erwartung: B: „nur noch ein Vorschlag … (Die Rolle in der Familie hat sich inzwischen geändert)“. Es entsteht keine eigene Mitgliedschaft.

## MT-39-05: Zwei Angehörige gleichzeitig abtrennen, Nummernkollision

1. Beide Geräte offline. Gerät A trennt Angehörigen K1 ab, Gerät B trennt Angehörigen K2 ab (Personen, die in der App angelegt wurden und noch keine Mitgliedsnummer aus dem SPG haben).
2. A abgleichen, dann B.
3. Erwartung: B: „Nummer neu vergeben: <neue Nummer> (deine Nummer <alte> war schon vergeben)“ und übernommen. Beide haben eigene Mitgliedschaften mit verschiedenen Nummern; das gemeinsame Mandat der Angehörigen ist kopiert.

## MT-39-06: Zwei Hauptmitglied-Wechsel gleichzeitig

1. Beide Geräte offline. Familie mit Hauptmitglied H und Angehörigen K1, K2. Gerät A: „Hauptmitglied wechseln …“ zu K1. Gerät B: zu K2. Falls die Abfrage zum Zahlerwechsel erscheint, jeweils einen Vermerk wählen.
2. A abgleichen, dann B.
3. Erwartung: A „übernommen“, B „nur noch ein Vorschlag“. In der Familie gibt es genau ein Hauptmitglied (K1). Die Hinweise zum Zahler/Mandat erscheinen auf A direkt nach „Ausführen“.
