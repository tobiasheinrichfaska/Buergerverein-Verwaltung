# Verein gründen, Geräte koppeln, Benutzer, Prüfmarke

Stand 28.11.2026. Die Oberfläche des Abgleichs (#20b). Voraussetzung wie `33_server.md`: ein laufender Testserver mit Einrichtungscode, die App unter derselben Herkunft. Nur Erfundenes verwenden. Zwei Geräte heißen **A** (gründet) und **B** (neu).

## MT-35-01: Verein gründen und ein zweites Gerät koppeln
1. An A den erfundenen Beispielverein übernehmen (Seite „Übernahme › Import“, nur mit Importmodul; sonst einen erfundenen Bestand unter „Ich › Sicherung“ einspielen). Danach auf „Geräte“ den Abschnitt „Server“: Einrichtungscode eingeben, „Mit dem Server verbinden“.
2. Erwartet: darunter erscheint der Abschnitt „Verein gründen“ mit Anzahl der Objekte, Verlaufszeilen und Größe (z. B. „… Objekte … und … Verlaufszeilen mit, rund … KB“). Der Knopf „Verein gründen“ ist gesperrt, bis „Ich habe verstanden: der Verein wird nur einmal gegründet.“ angekreuzt ist.
3. Gerätenamen „Gerät A“ eintragen, ankreuzen, „Verein gründen“. Erwartet: die Kopfzeile zeigt nach kurzer Zeit „Stand 1 · abgeglichen …“ (ein sehr großer Bestand braucht mehrere Gründungsvorgänge: dann „Stand 2“ oder höher); die Seite „Geräte“ zeigt jetzt „Abgleich mit dem Verein“ und die Geräteliste des Vereins mit „Gerät A (dieses Gerät)“.
4. Auf A unter „Weiteres Gerät koppeln“ „Einladung erstellen“. Erwartet: ein Einmalcode (`XXXX-XXXX-XXXX-XXXX-XXXX`) und ein Kopplungstext (verschlüsselter JSON-Text, ohne lesbaren Schlüssel). Der Text kann kopiert oder als Datei gespeichert werden.
5. An B (neues Gerät, erste Einrichtung mit **derselben Kennung** wie der Benutzer der Einladung) auf „Geräte“ im Abschnitt „Mit Verein verbinden“ den Kopplungstext und den Einmalcode eingeben, einen Gerätenamen, „Mit Verein verbinden“. Ein falscher Code: Erwartet „Der Code passt nicht zu dieser Einladung.“ und nichts wird gespeichert. Eine andere Kennung: Erwartet die Meldung, für wen die Kopplung gedacht ist.
6. Erwartet an B: „Mit Verein verbunden“, ein Prüfcode (Vierergruppen) und die Antwort für das einladende Gerät (Text kopieren oder speichern); oben der Hinweis „noch nicht in den Verein aufgenommen“.
7. Die Antwort an A unter „Antwort des neuen Geräts“ einfügen, „Antwort prüfen“.
   Erwartet: „Noch nicht aufgenommen. Vergleicht diesen Prüfcode …“ und ein Prüfcode (acht Vierergruppen). B steht noch **nicht** in der Geräteliste.
8. **Beide Personen vergleichen** den Prüfcode an A mit dem an B, Gruppe für Gruppe.
   Erwartet: er ist gleich. (Weicht er ab, Schritt 9 nicht machen, sondern MT-35-07.)
9. An A „Stimmt, Gerät aufnehmen“.
   Erwartet: „„…“ ist aufgenommen.“; B erscheint in der Geräteliste.
10. An B auf „Jetzt abgleichen“ (ggf. mehrmals). Erwartet: der Hinweis „noch nicht aufgenommen“ verschwindet, B zeigt den Bestand und beide Geräte in der Liste.

## MT-35-02: Statuszeile, offline, Fehler
1. Die Kopfzeile eines Geräts im Verein ansehen. Erwartet: „Stand <n> · abgeglichen vor … · <k> ausstehend“ (ausstehend nur, wenn eigene Änderungen noch nicht beim Server sind).
2. Das Netz trennen und ein Mitglied anlegen. Erwartet: „offline“ und „1 ausstehend“; auf „Geräte“ steht freundlich, dass nichts verloren geht und später gesendet wird; kein roter Fehler.
3. Das Netz anschließen. Erwartet: innerhalb einer Minute „abgeglichen gerade eben“.
4. Die Seite in einem anderen Tab verdecken und eine Minute warten. Erwartet: kein Abgleich im Hintergrund (nur bei sichtbarer Seite); beim Zurückkommen läuft sofort einer.

## MT-35-03: Benutzer im Verein
1. Auf A („Benutzer“, mit dem Recht „Benutzer und Rechte verwalten“) „Benutzer im Verein anlegen“: Kennung „berta“, Anzeigename, „Anlegen“. Erwartet: „Benutzer „berta“ ist im Verein angelegt.“; die Tabelle zeigt sie als „aktiv“; das Feld „Start-Passphrase“ darf leer bleiben (mit Start-Passphrase braucht es zusätzlich „Deine eigene Passphrase“) (dann legt Berta sie auf ihrem Gerät fest und hat keine Anmeldung am Vereinsserver; mit Start-Passphrase siehe MT-42-01).
2. Dieselbe Kennung noch einmal. Erwartet: „Benutzer berta gibt es schon.“
3. „Sperren“ bei Berta. Erwartet: „berta“ ist gesperrt; ein Vorgang ihres Geräts wird bei allen abgelehnt („Benutzer berta ist gesperrt“). Den eigenen Benutzer kann man nicht sperren („Du kannst dich nicht selbst sperren.“). Ist nur ein einziger aktiver Benutzer mit dem Recht „Benutzer und Rechte verwalten“ übrig, kann ihm dieses Recht nicht genommen und er nicht gesperrt werden („Mindestens ein Benutzer muss Benutzer und Rechte verwalten dürfen“).
4. „Entsperren“ bei Berta. Erwartet: wieder aktiv.
5. Berta meldet sich an einem Gerät an, das einem anderen Benutzer gehört. Erwartet: die Seite „Dieses Gerät gehört einem anderen Benutzer“, sonst nichts.

## MT-35-04: Meine Änderungen und Prüfmarke
1. Auf der Seite „Vorschläge“ unter „Meine Änderungen“ ansehen: jede Änderung dieses Geräts mit Beschreibung, Zeit und Ausgang („gesendet (Eingang n)“, „übernommen“, „Vorschlag“, „abgelehnt: <Grund>“, „Nummer neu vergeben“). Vorschlag, abgelehnt und Nummer neu sind gelb umrandet und erklären, was zu tun ist (bei „Vorschlag“: als Urheber in der Liste darüber entscheiden).
2. Darunter „Prüfmarke dieses Geräts“: Eingang und Prüfwert (acht Vierergruppen). „Marke bestätigen (an den Server senden)“ anklicken. Erwartet: „Prüfmarke für Eingang <n> wird an den Server gesendet.“
3. An beiden Geräten abgleichen und die Seite „Vorschläge“ ansehen. Erwartet: beide zeigen denselben Eingang und **denselben Prüfwert**; das andere Gerät steht mit „derselbe Prüfwert ✓“ und „Ein anderes Gerät bestätigt diesen Stand“ (verglichen wird mit dem Stand, den dieses Gerät hatte, als die Marke ankam). Zeigt ein Gerät „ANDERER Prüfwert“, ist das eine Gabelung: dem Verwalter melden, nichts selbst reparieren.
4. Auf der Seite „Sicherung“ „Vollstand sichern“. Erwartet: „Vollstand vom <Tag> abgelegt“. Ein neues, drittes Gerät, das jetzt nach MT-35-01 gekoppelt wird, übernimmt den Bestand vom bestätigten Vollstand („Der Bestand wurde von einem bestätigten Vollstand geladen“) – nur wenn ein zweites Gerät den Stand mit einer Marke bestätigt hat; sonst „Der Bestand kommt beim Abgleich (das ganze Protokoll …)“.

## MT-35-05: Entscheidungen über den Abgleich
1. Zwei Geräte ändern offline dasselbe Feld eines Mitglieds, dann abgleichen. Erwartet: auf dem späteren Gerät ein Vorschlag; „Übernehmen“ oder „Verwerfen“ geht über den Abgleich (unter „Meine Änderungen“ erscheint „Vorschlag übernommen“ bzw. „Vorschlag abgelehnt“).
2. Einen Austritt erfassen und zurücknehmen, zwei Personen zusammenführen, einen Mahnlauf buchen und zurücknehmen, einen Einzug „als eingezogen vermerken“. Erwartet: jeweils eine Zeile unter „Meine Änderungen“, nach dem Abgleich auf dem anderen Gerät sichtbar. Dieselbe Handlung gleichzeitig am anderen Gerät wird dort zum Vorschlag (nicht doppelt).

## MT-35-06: Benutzer anlegen, wenn der Teil auf diesem Gerät scheitert

Die Regel ist automatisch getestet (`tests/logic/benutzer/anlegenAblauf.test.ts`). Hier nur die Anzeige. Nur im Verein mit Server.

1. Unter „Benutzer“ einen neuen Benutzer mit Start-Passphrase anlegen, während das Einrichten auf diesem Gerät scheitert (z. B. falsche eigene Passphrase).
   Rot erscheint „Benutzer „…“ ist im Verein angelegt, aber auf diesem Gerät nicht: …“. Die Eingaben bleiben stehen.
2. Den Fehler beheben und noch einmal „Anlegen“ klicken.
   Grün erscheint „Benutzer „…“ ist im Verein angelegt.“ (kein „gibt es schon“).

## MT-35-07: Prüfcode weicht ab – Gerät nicht aufnehmen (R7B-1)

Automatisch getestet ist: eine Antwort mit getauschten Schlüsseln wird abgelehnt, auch wenn ihr Prüfcode nachgerechnet ist, kann sie mit dem Code des echten Geräts nicht aufgenommen werden (`tests/logic/abgleich/koppeln.test.ts`, `tests/io/abgleich/betrieb.test.ts`). Hier nur die Anzeige.

1. MT-35-01 bis Schritt 6 durchführen. An A „Antwort prüfen“ mit der Antwort von B.
   Erwartet: ein Prüfcode und die Knöpfe „Stimmt, Gerät aufnehmen“ und „Stimmt nicht“.
2. „Stimmt nicht“ klicken.
   Erwartet: rot „Nicht aufgenommen: Der Prüfcode weicht ab …“; die Einladung ist weg, B steht nicht in der Geräteliste.
3. In der Antwort von B (Text) ein Zeichen im Feld `signaturSchluessel` ändern (gültige Base64url-Zeichen, Länge gleich), neu „Einladung erstellen“, die geänderte Antwort einfügen, „Antwort prüfen“.
   Erwartet: rot „Der Prüfcode passt nicht zu den Schlüsseln der Antwort: Sie wurde unterwegs verändert. …“ (oder „Die Schlüssel der Antwort sind ungültig.“, wenn der geänderte Schlüssel kein gültiger Punkt ist). Kein Prüfcode, kein Knopf zum Aufnehmen.
