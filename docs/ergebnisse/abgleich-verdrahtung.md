# Verdrahtung der App mit dem Abgleich — Teil 1: die Maschine (#20a), Teil 2: die Oberfläche (#20b, 21.11.2026)

Stand: **beide Teile gebaut und getestet.** Teil 1: Code `src/io/abgleich/`, `src/logic/abgleich/{paket,koppeln,gruendung}.ts` (§ 1–7). Teil 2 (Oberfläche, Einschalten, Gründen und Koppeln, Benutzer, „Meine Änderungen“, Prüfmarke, umgestellte Seiten, Verlauf der Übernahme): **§ 8–13** unten. Ohne eingetragenen Server arbeitet die App unverändert direkt am Bestand; die Maschine ist erst an, wenn dieses Gerät zum Verein gehört (`abgleichAktivSetzen`). **Kapitel 16: Arbeiter** (schwere Rechenschritte im Web-Worker, Messwerte vorher/nachher, Schlüsselfrage, Rückfall, Grenzen). **Kapitel 19: Schlüsselwechsel nach einer Sperre** (Epochen des Vereinsschlüssels, Umschläge je Gerät).

## 1. Überblick

| Datei | Aufgabe |
|---|---|
| `src/io/abgleich/maschine.ts` | Klasse `Maschine`: `gruenden`, `stellen`, `hochladen`, `holen`, `abgleichen`, `geraetAufnehmen`, `sicht`, `anzeige`, `status`, `beobachten` |
| `src/io/abgleich/aktion.ts` | die EINE Stelle: Schalter (`abgleichAktivSetzen`, `abgleichMaschine`, `abgleichBeobachten`), `aktionAusfuehren` (Fachhelfer mit Eindeutigkeitsschlüsseln), `aenderungAusfuehren` (alles andere als Unterschied), `laufNeuUebernehmen`, `anzeigeStand` |
| `src/io/abgleich/koppeln.ts` | Kopplung eines weiteren Geräts: `kopplungErstellen` (einladendes Gerät), `kopplungAnnehmen` (neues Gerät) |
| `src/io/abgleich/vereinsschluessel.ts` | Vereinsschlüssel und Vereinskennung auf dem Gerät (Platz `abgleich:verein`, mit dem Datenschlüssel des Benutzers verschlüsselt, beim Sperren gelöscht) |
| `src/io/abgleich/quelle.ts` | `StandQuelle`: wo die Maschine den Bestandssatz liest und schreibt (Standard: der Gerätespeicher) |
| `src/logic/abgleich/paket.ts` | Paket, Blockdokumente, Vereinsschlüssel, deterministisches Verschlüsseln, Paketsignatur |
| `src/logic/abgleich/koppeln.ts` | Format `bv-koppeln-verschluesselt:1` und `bv-koppeln-antwort:1`, Einmalcode |
| `src/logic/abgleich/gruendung.ts` | Gründungsvorgang aus einem vorhandenen Bestand (Schnappschuss) |
| `src/logic/abgleich/epochen.ts` | Epochen des Vereinsschlüssels: Kopf und Umschläge je Gerät (Objektart `schluessel`), Regeln beim Anwenden, `wechselNoetig` (Kapitel 19) |
| `src/logic/abgleich/anwenden.ts` | neu: `eingangUeberspringen` (nicht lesbares Paket verbraucht die Eingangsnummer, deterministisch) |

## 2. Ablauf

**Handlung → Vorgang.** `Maschine.stellen(bau, beschreibung)` liest den Bestandssatz, berechnet die Sicht (bestätigter Stand + eigene ausstehende Vorgänge), gibt dem Bauer (einem Helfer aus `fachvorgang.ts`) Kontext (Gerät, nächste Gerätenummer, `basis`/`basisKette` = zuletzt angewendeter Eingang und seine Kette, Benutzer, Gerätezeit) und die Sicht, unterschreibt, merkt den Vorgang als ausstehend vor (`ausstehendHinzufuegen`), schreibt den Satz und trägt den Eintrag „gesendet“ in „Meine Änderungen“ ein. Die Nummer wird **hier** vergeben, nie beim Hochladen — so entstehen keine Lücken. Wirft der Bauer, wird nichts gespeichert. Aufrufe laufen nacheinander (eine Reihe), damit zwei Handlungen nie dieselbe Nummer ziehen.

**Hochladen** (`hochladen()`, ein Lauf zugleich). Die ausstehenden Vorgänge gehen **in der Reihenfolge ihrer Nummern**. Je Vorgang: erst jeder Block als Dokument (`HEAD`, nur wenn der Server ihn noch nicht hat, dann `PUT /dokumente/<kennung>`), **dann** das Paket (`POST /pakete`) mit dem unterschriebenen Kopf. Die Antwort (Eingangsnummer) kommt als „gesendet (Eingang n)“ in „Meine Änderungen“; Vorgänge mit bekannter Eingangsnummer werden nicht noch einmal gesendet. Der erste Fehler beendet den Lauf; was gesendet ist, bleibt gesendet. Ein Abbruch vor dem Kopf lässt keinen Kopf auf dem Server zurück (niemand wartet auf einen fehlenden Block); ein Abbruch nach dem Kopf (Antwort verloren) ist harmlos: Paket und Blöcke sind byte-gleich (deterministisches Verschlüsseln), der Server antwortet „gleicher Block, gleiche Nummer“.

**Holen** (`holen()`). Seitenweise (höchstens 500 Pakete je Abruf) ab der letzten Eingangsnummer des Stands: Paket entschlüsseln (Vereinsschlüssel), Kopf lesen, Blöcke aus dem lokalen Zwischenspeicher oder vom Server holen (SHA-256 gegen die Kennung geprüft, Inhalt gegen den Prüfwert im signierten Kopf), zusammensetzen. Dann, **in der Reihenfolge des Servers**, je Eingang: Paketsignatur gegen den Schlüssel des absendenden Geräts (soweit bekannt), Signatur des Vorgangs und alle Teilprüfwerte (`vorgangEchtheit`), dann `eingaengeAnwenden`. Die Ergebnisse gehen in „Meine Änderungen“ (`ausgangErgebnisse`), danach wird der Bestandssatz geschrieben (bestätigter Stand + Anwendungsstand, bestätigte eigene Vorgänge fallen aus der Ausstehend-Liste). Geschrieben wird nach jeder Seite: der gespeicherte Stand ist immer ein lückenloser Anfang des Protokolls, nie halb angewendet. Netz-, 403- und Prüffehler brechen ab; was davor gespeichert wurde, bleibt gültig.

**Fehlender Block.** Gibt der Server einen Block (noch) nicht heraus (404), wird dieser Eingang **nicht** angewendet und seine Nummer nicht verbraucht; alles danach wartet (`HolenErgebnis.blockWartet`). Das ist ein Anhalten an der Stelle der Serverreihenfolge, kein Zurückstellen (§ 12 des Entwurfs: sonst hinge das Ergebnis vom Zeitpunkt des Blocks ab). Die schon geholten Blöcke bleiben im Zwischenspeicher (`abgleich:block:<kennung>`, nur Chiffrat); der nächste Abruf holt nur noch die fehlenden. Netzfehler beim Block sind kein „fehlt“, sondern ein Fehler des Laufs. Ein Block, dessen Bytes nicht zur Kennung passen, wird nie gespeichert (Fehler).

**Nicht lesbares Paket.** Ein Paket, das nicht zu entschlüsseln ist, kein Umschlag ist, dessen Vorgang nicht gelesen werden kann, dessen Block nicht zum Kopf passt oder dessen Paketsignatur nicht zum absendenden Gerät passt, verbraucht seine Eingangsnummer mit einem Hinweis (`eingangUeberspringen`: Kette läuft weiter, Meldung im Stand). Jedes Gerät, das dasselbe Paket sieht, tut dasselbe: der Prüfwert bleibt gleich. Ein angemeldetes Gerät ohne Vereinsschlüssel könnte sonst Müll einliefern und die Nummern „besetzen“; sie bleiben harmlos. **Schutz gegen falschen Schlüssel:** schlägt das Entschlüsseln schon beim ersten Eingang (Stand 0) fehl, bricht `holen()` mit „Der Vereinsschlüssel dieses Geräts passt nicht …“ ab, statt alle Pakete zu überspringen.

**Abgleichen** (`abgleichen()`): Lebenszeichen mit der bestehenden Sperrlogik (`sperrePruefen`; Sperre durch den Server → Daten gelöscht, Ergebnis `{art: 'gesperrt'}`), dann `hochladen`, dann `holen`. Ein 403 mitten im Lauf wird wie eine Sperre behandelt, auch wenn die Zeitsperre ausgeschaltet ist (`sperreAktiv: false`). Der Tag, an dem Rechte beim Anwenden gelten, ist der **UTC-Tag der Serverzeit** des Pakets (auf allen Geräten gleich).

## 3. Blockübertragung: Dokumente, nicht Pakete (Entscheidung)

Zwei Wege standen offen (`zusammenfuehrung.md` § 12): Blöcke als eigene Pakete oder als Dokumente.

**Gewählt: Dokumente** (`PUT /dokumente/<SHA-256 des Chiffrats>`). Gründe:

1. **Eingangsnummern bleiben Vorgänge.** Jedes Paket ist genau ein Vorgang; `eingaengeAnwenden`, die Kette, die Prüfmarken des Vollstands und die Gabelungsprüfung rechnen mit „Eingang n = Vorgang n“. Blöcke als Pakete verbrauchten Nummern, die keine Vorgänge sind, und jede Annahme müsste sie überspringen (und die Marken, die Kette, der Vollstand müssten das mittragen).
2. **Der Server prüft die Kennung selbst** (422, wenn der SHA-256 der Bytes nicht die Kennung ist), `PUT` ist idempotent, `HEAD` sagt ohne Übertragung, ob er da ist — das ist genau die Wiederaufnahme nach einem Abbruch. Dokumente bis 10 MB, ein Block gepackt und verschlüsselt höchstens rund 37 KB (gemessen).
3. **Keine Server-Änderung.**

Die **Zuordnung Block → Vorgang** steht nur im verschlüsselten Umschlag des Pakets (`{f, kopf, bloecke: [Kennungen]}`); der Server sieht nur Chiffrat und Größen. Die Kennung ist der SHA-256 des Chiffrats, nicht des Klartexts: der Kopf nennt den Prüfwert des Klartextblocks, dessen Bindung an den Vorgang wird beim Einsetzen geprüft (`vorgangBlockEinsetzen`: Vorgang, Stelle, Blockprüfwert, jeder Teilprüfwert). Ein vertauschter oder veränderter Block fällt dort auf.

**Deterministisches Verschlüsseln.** Der IV ist ein HMAC (aus dem Vereinsschlüssel abgeleitet) über Ort und Inhalt; gleicher Inhalt → gleiche Bytes. Gleiche Bytes bedeuten: ein wiederholter Upload erzeugt nie ein zweites Paket (der Server vergibt für gleiche Bytes dieselbe Nummer). Es verrät nur Gleichheit; jeder Teil trägt ein zufälliges Salz.

Ein Beitragslauf über 500 Mitgliedschaften (2 500 Teile) sind 7 Blockdokumente und ein Kopf von rund 1 KB; die Gründung mit 500 Mitgliedern 28 Blöcke (Messwerte unten).

## 4. Gründung und Kopplung

**Gründung** (`Maschine.gruenden`): einmalig, am ersten Gerät. Erzeugt Vereinskennung und Vereinsschlüssel (32 Zufallsbyte, **bleibt auf den Geräten**, der Server sieht ihn nie), baut mit `gruendungsTeile` den Gründungsvorgang (Art `genesis`: Vereinskennung, erster Benutzer mit allen Rechten, erstes Gerät mit seinen Schlüsseln, alle Eindeutigkeitsschlüssel der Mitgliedsnummern und Mandatsreferenzen). Der **vorhandene Bestand** (SPG-Übernahme) kommt als **Schnappschuss** mit: je Objekt seine Anlage, je Feld die ganze Liste (`vorher` leer). Ein Wiederholen des Protokolls (`aufzeichnen`) geht nicht: das Protokoll einer Übernahme (SPG-Verlauf) ist keine Kette zueinander passender Änderungen (die Prüfung ergab „Feld inzwischen geändert“). Was die Gründung selbst anlegt (`verein`, Rechte des ersten Benutzers), wird nicht doppelt angelegt; die Felder des vorhandenen Objekts `verein` (SPG-Vereinsdaten) bleiben. Passt der Bestand nicht in 12 000 Teile, folgen weitere Vorgänge der Art `aendern` (atomar, die nächsten Nummern, in Reihenfolge); der erste trägt die Gründung. Der bestätigte Stand des Geräts beginnt leer, die Sicht zeigt den Bestand sofort; erst nach `abgleichen()` ist er bestätigt. Beschreibung in „Meine Änderungen“: „Gründung des Vereins (Teil 2 von 3)“. Den Signaturschlüssel bringt der Gründungsvorgang selbst mit; er gilt deshalb nur auf einem leeren Bestand. Ist der Verein schon gegründet (Vereinskennung, Benutzer oder Geräte vorhanden), lehnt jedes Gerät einen weiteren `genesis`-Vorgang ab, **bevor** er eine Nummer des Geräts belegt: eine gefälschte Gründung unter fremder Gerätekennung markiert dieses Gerät nicht als Fälscher und verbraucht keine seiner Nummern (Befund ABG-2, 27.11.2026).

**Kopplung** (`bv-koppeln:1`), drei Schritte:

1. *Einladendes Gerät* (`kopplungErstellen`): holt vom Server eine Einladung (7 Tage, einmal), schnürt `{verein, adresse, einladung, vereinsschluessel, erzeugtAm}` und verschlüsselt es mit einem **Einmalcode** (20 Zeichen, 100 Bit, `XXXX-XXXX-XXXX-XXXX-XXXX`, Crockford-Alphabet, PBKDF2-SHA-256 mit 200 000 Runden → AES-GCM). Text und Code werden **getrennt** übergeben (Datei/QR/Nachricht, Code mündlich). Der Server sieht den Vereinsschlüssel nie.
2. *Neues Gerät* (`kopplungAnnehmen`): öffnet den Text mit dem Code (falscher Code → klare Meldung, nichts gespeichert), trägt die Serveradresse ein, speichert den Vereinsschlüssel, meldet sich mit der Einladung am Server an und antwortet mit `bv-koppeln-antwort:1` (Gerätekennung am Server, Name, öffentliche Schlüssel, Prüfcode; kein Geheimnis).
3. *Einladendes Gerät* (`Maschine.geraetAufnehmen(antwort, benutzer)`): trägt das Gerät als Vorgang in den Bestand ein (`geraetAnlegen`, braucht „Benutzer und Rechte verwalten“). Erst dann nehmen die anderen Geräte Vorgänge des neuen an. Beide Personen vergleichen den Prüfcode.

Die Gerätekennung im Bestand ist die **Kennung am Server** (32 Hex). Das neue Gerät beginnt mit leerem Satz und holt das Protokoll ab Eingang 1 (Vollstand-Beschleunigung: Teil 2/Z6).

## 5. Die EINE Stelle für die Oberfläche

`aktion.ts` und `BestandAnbieter` (`src/ui/bestand.tsx`):

- Schalter: `abgleichAktivSetzen(maschine)`. Ohne Maschine ändert sich nichts.
- `BestandAnbieter` beobachtet den Schalter. **Mit** Maschine zeigen die Seiten `maschine.anzeige()` (bestätigt + ausstehend), und `bestandAendern(neu)` — das alle Seiten aufrufen — wird zu `aenderungAusfuehren(maschine, 'allgemein', …)`: **jede** Änderung läuft als signierter Vorgang, ohne dass jede Seite umgebaut sein muss. „Übernehmen“, „Ersetzen“ und „Verwerfen“ des ganzen Bestands sind mit Maschine gesperrt (der Bestand gehört dem Verein).
- Die allgemeine Änderung beschreibt den Unterschied (`aufzeichnen`), **ohne Eindeutigkeitsschlüssel und Voraussetzungen**: zwei Geräte, die dasselbe gleichzeitig tun, bekommen höchstens einen Vorschlag (gleiche Feldliste) — oder doppelte Buchungen. Deshalb gibt es für die Handlungen, bei denen das zählt, die Fachhelfer: `aktionAusfuehren(maschine, art, parameter)` mit den Arten `mitglied-anlegen`, `austritt-erfassen`, `austritt-zuruecknehmen`, `umhaengen`, `mandat-anlegen`, `beitragslauf`, `zahlung-erfassen`, `zahlung-stornieren`, `lauf-rueckgaengig`, `einzug-vermerken`, `personen-zusammenfuehren`, `vorschlag-bestaetigen`, `vorschlag-verwerfen`, dazu `laufNeuUebernehmen`.
- **Umgestellte Aufrufer** (mit Maschine über den Fachhelfer, ohne Maschine unverändert direkt): `MitgliedNeu.tsx` (`mitglied-anlegen`), `Beitraege.tsx` (`beitragslauf`, `lauf-rueckgaengig`), `Rueckstaende.tsx` (`zahlung-stornieren`).
- **(Stand Teil 1; nach Teil 2 siehe § 13)** **Noch direkt (mit Maschine über die allgemeine Änderung)**: alle übrigen Seiten, insbesondere Zahlung erfassen und Kontoauszug einlesen (`zahlung-erfassen`), Austritt (`AustrittErfassen`), Familie/umhängen, Mandate, Einzug „Als eingezogen vermerken“, Dubletten zusammenführen, Vorschläge entscheiden, Mahnlauf, Dokumente, Einstellungen, Rechte usw. Sie sind durch die allgemeine Änderung nicht verloren, haben aber nicht den Schutz der Schlüssel; die Umstellung gehört in Teil 2.

## 6. Messwerte (erfundene Daten, Node, SQLite-Server)

500 Mitglieder (2 500 Teile je Lauf):

- Gründung mit 500 Mitgliedern + Beitragslauf (echter PHP-Server, SQLite, gemessen am 2026-11-29): 3 Pakete (größtes 2,6 KB), 35 Blockdokumente (größtes 37 KB, zusammen 0,92 MB); die Gründung allein: 1 Paket, 28 Blöcke, 0,74 MB.
- Gründung und Abgleich: rund 9,6–9,7 s; Lauf hochladen (7 Blöcke, echter PHP-Server): 1,1–1,3 s; Holen mit einer Wartepause durch einen fehlenden Block: 6,5–8,3 s (zwei Abrufe).

## 7. Offene Punkte (Stand Teil 1; Erledigtes ist markiert, siehe § 13 für den Stand nach Teil 2)

1. ~~**SPG-Verlauf geht bei der Gründung nicht mit.**~~ **Erledigt in Teil 2** (Teilart `verlauf`, § 12).
2. ~~**Teil 2:** Einschalten, Seiten …~~ **Erledigt** (§ 8–11).
3. ~~**Beschleunigung für neue Geräte** (Vollstand beim Beitreten)~~ **Erledigt** (`Maschine.beitreten`, § 10); gilt nur, wenn ein zweites Gerät den Vollstand mit einer Prüfmarke bestätigt hat, sonst spielt das neue Gerät das Protokoll ab.
4. **Zwischenspeicher der Blöcke** liegt unverschlüsselt (nur Chiffrat) unter `abgleich:block:<kennung>`; beim Sperren wird er nicht aufgezählt (das `Kasten`-Interface kennt keine Schlüsselliste), er enthält aber nur Chiffrat des Vereinsschlüssels, der mit gelöscht wird. Nach dem Anwenden wird er je Vorgang gelöscht.
5. ~~**Vereinsschlüssel-Wechsel/Entzug**~~ **Gebaut** (Kapitel 19).
6. **Aktiver Modus der Oberfläche** (`bestand.tsx`) ist nur übersetzt und gelintet und manuell zu prüfen (MT-34-04): es gibt keine automatischen React-Tests; die Maschine selbst ist mit 30 Tests (Stand-in und echter PHP-Server) geprüft.
7. **Zwei Tabs:** der zweite Tab ist schreibgeschützt (Kasten-Sperre) und zeigt mit Maschine `anzeige()` bei jeder Meldung des Schreibers.
8. **Gerätezeit der Gründung** und `geraetezeit` der Vorgänge sind nur Anzeige; der Tag für die Rechte ist der UTC-Tag der Serverzeit (Verein in MEZ: um Mitternacht herum um bis zu zwei Stunden verschoben, auf allen Geräten gleich).
9. **Paketsignatur:** wird nur geprüft, wenn der Schlüssel des absendenden Geräts im Bestand steht (vor der Gründung nicht); der Vorgang selbst ist immer signiert und geprüft.


## 8. Teil 2: das Einschalten (`io/abgleich/betrieb.ts`, `ui/abgleichKontext.tsx`)

`Betrieb` (eine Instanz je Anmeldung, im `AbgleichAnbieter` zwischen Anmeldung und App, `main.tsx`) schaut beim Start nach, was das Gerät ist (`neuPruefen()`):

| Phase | Bedingung | Folge |
|---|---|---|
| `kein-server` | am Server nicht angemeldet | alles wie bisher; Seite „Geräte“ erklärt, wie man beitritt oder verbindet |
| `kein-verein` | angemeldet, aber weder gegründet noch gekoppelt | Maschine gebaut, **nicht** eingeschaltet; „Geräte“ bietet „Verein gründen“ und „Mit Verein verbinden“ |
| `aktiv` | Vereinsschlüssel und Anmeldung da | `abgleichAktivSetzen(maschine)`, Runden laufen, Seiten zeigen Sicht (bestätigt + ausstehend) |
| `gesperrt` | der Verein hat das Gerät gesperrt | Daten gelöscht (bestehende Sperrlogik), Seite neu laden → die bestehende Sperrseite „Dieses Gerät ist gesperrt“ |

Die Seiten starten erst, wenn die Phase feststeht (sonst könnte eine allererste Eingabe am Bestand vorbei gehen). Meldet sich jemand an einem Gerät an, das im Bestand einem anderen Benutzer gehört, zeigt die App nur den Hinweis „Dieses Gerät gehört einem anderen Benutzer“ (Gerät und Benutzer müssen zusammenpassen, `vorgangZulaessig`).

**Runden:** sofort beim Start, jede Minute bei sichtbarer Seite (versteckt: keine), beim Zurückkommen in den Vordergrund, bei `online`, und 3 Sekunden nach jeder eigenen Handlung (`Maschine.lokalBeobachten`: nur Handlungen dieses Geräts, nicht das Einarbeiten fremder Pakete — sonst gäbe es nach jedem Abruf eine Folgerunde). Eine Runde zugleich; was während einer Runde passiert, bekommt eine Folgerunde. Netzfehler (`ServerFehler.art === 'netz'`) heißen „offline“ und sind keine Störung; andere Fehler werden mit `abgleichFehlerText` in Worten gesagt. Ein 403 oder `{art:'gesperrt'}` beendet alles und lädt die Seite neu.

**Statuszeile** (`logic/abgleich/betrieb.ts`, getestet): Kopfzeile „Stand 12 · abgeglichen vor 2 Min. · 3 ausstehend“ (mit „⚠“ bei Warnung); der lange Satz mit Begründung steht auf „Geräte“. „Beachten“ zählt die eigenen Änderungen, die zum Vorschlag wurden, abgelehnt oder mit neuer Nummer endeten.

## 9. Teil 2: Gründen, Koppeln, Geräte (`io/abgleich/verwaltung.ts`, `ui/seiten/VereinAbschnitt.tsx`)

* **Verein gründen** (nur in `kein-verein`): zeigt die Übersicht (`gruendungsUebersicht`: Objekte nach Art, Verlaufszeilen, offene Vorschläge — die gehen **nicht** mit —, grobe Größe), verlangt das Häkchen „nur einmal“ und gründet. Ohne gespeicherten Bestand (nur Beispielverein): nur „Mit leerem Verein beginnen“.
* **Weiteres Gerät koppeln**: „Für den Benutzer“ (nur aktive Benutzer des Bestands), optional „Ersetzt das gesperrte Gerät“. Der Kopplungstext trägt jetzt zusätzlich (verschlüsselt, optional, rückwärtskompatibel) `benutzer`, `ersetzt` und `geraete` (die Signaturschlüssel der Geräte, die das einladende Gerät kennt, höchstens 200). Das neue Gerät prüft, dass es unter der Kennung des eingeladenen Benutzers angemeldet ist, und kann damit Vollstände und Marken prüfen, bevor es einen eigenen Bestand hat.
* **Aufnehmen**: die Antwort wird gelesen (`antwortLesen`), die Vereinskennung verglichen, dann `Maschine.geraetAufnehmen(…, ersetzt?)` — ein atomarer Vorgang (`geraetAnlegen` oder bei Ersatz `geraetNeuFreischalten`). Die Prüfcodes vergleichen beide Personen.
* **Geräteliste** aus dem Bestand (`vereinsGeraete`): Name, Benutzer, Status, „letzte Änderung“ (neueste Zeile des Protokolls von diesem Gerät; der echte letzte Kontakt steht nur am Server und beim eigenen Gerät).
* **Sperren** (`geraetSperrenAktion`): ein Vorgang im Bestand **und** `POST /geraete/sperren` am Server (der Server schickt dem Gerät beim nächsten Aufruf 403 → es löscht seine Daten). Scheitert der Serverteil (kein Verwalter-Gerät), bleibt die Sperre im Bestand gültig, die Meldung sagt es. **Entsperren** gibt es nicht (Entwurf § 10): ein neues Gerät mit neuer Kennung ersetzt das gesperrte.
* Eine Seite „Server → trennen“ gibt es für ein Gerät im Verein nicht mehr (nur Sperren oder Zurücksetzen).

## 10. Teil 2: Prüfmarke, Vollstand, neue Geräte

* `Maschine.markeSetzen()` legt die Marke des Geräts (`vollstand-marke:<N>:<Prüfwert>`) als Vorgang ohne Teile an (belegt die nächste Gerätenummer, endet „gleich“). Gesehene gültige Marken werden beim Einarbeiten mit gespeichert (`abgleich:marken`, höchstens 200, nur öffentliche Werte, beim Sperren gelöscht). **Vergleich:** ein Prüfwert enthält den Eingang und die Kette, der Stand nach einer Marke (ihr eigener Vorgang ist drin) hat also nie denselben Wert wie davor. Deshalb nimmt das Gerät beim Einarbeiten einer Marke, deren Eingang es gerade selbst hat, den eigenen Prüfwert **vor** der Marke mit (`eigen`) und vergleicht damit; Marken, die ankommen, wenn das Gerät schon weiter ist, bleiben „anderer Eingang“. Anzeige unter „Vorschläge → Meine Änderungen“ (`markenAnsicht`): Eingang, Prüfwert in Vierergruppen zum Vorlesen, andere Geräte mit „derselbe Prüfwert“ / „ANDERER Prüfwert“ / „anderer Eingang“, Warnung bei Widerspruch (Gabelung).
* `Maschine.vollstandSichern()` (Knopf auf „Sicherung“): bisher versiegelte der Knopf mit dem Datenschlüssel des Benutzers — ein anderes Gerät hätte das nie öffnen können. Jetzt mit dem **Vereinsschlüssel** (`aes`) und der Vereinskennung; ohne Verein gilt der alte Weg weiter.
* `Maschine.beitreten(bekannt)` (nach `kopplungAnnehmen`): sucht am Ende des Protokolls (die letzten 1500 Pakete) die Marken, prüft sie mit den Schlüsseln aus dem Kopplungstext und holt den neuesten Vollstand, den ein **anderes** Gerät (nicht Ersteller, nicht dieses) bestätigt (`vollstandHolenUndLaden`); sonst `{art: 'protokoll', grund}` und die Runden spielen das Protokoll ab. Ein Gerät, das schon einen Stand hat, wird nicht angefasst.

## 11. Teil 2: die Seite „Benutzer“

Mit Maschine arbeitet sie mit den Benutzer-Objekten des Bestands: Tabelle (Name, Geräte, Recht „verwalten“, Stand), „Benutzer im Verein anlegen“ (`benutzerAnlegenAktion`, Eindeutigkeitsschlüssel `benutzer:<kennung>`), Sperren/Entsperren. **Entscheidung:** eine Start-Passphrase gibt es im Verein nicht; Passphrasen sind je Gerät (nie im Bestand): der neue Benutzer richtet sein eigenes Gerät mit **derselben Kennung** ein und wird dort gekoppelt. Ohne Maschine bleibt die Seite wie bisher (lokale Anmeldungen; die 13 Browser-Szenarien bleiben grün).

**Letzter Verwalter:** die Regel „mindestens ein aktiver Benutzer darf Benutzer und Rechte verwalten“ gilt jetzt an drei Stellen: `rechteSetzen` (zählt nur noch **nicht gesperrte** Verwalter — ein gesperrter Verwalter zählte vorher mit), `benutzerSperren` (`letzterVerwalter`) und beim Anwenden von Vorgängen (`vertrauenFehlt`: Status `gesperrt` und Rechte ohne „verwalten“ für den letzten Verwalter werden abgelehnt), also für jedes Gerät gleich, auch bei Vorgängen, die an den Helfern vorbei geschrieben wurden.

## 12. Teil 2: der Verlauf der Übernahme (Teilart `verlauf`)

Neue Teilart im Vorgangsformat: `{typ: 'verlauf', objektId, zeilen: [...]}` — höchstens 25 Protokollzeilen eines Objekts (Feld, vorher, nachher, Zeit, Urheber, Quelle, Status `angewendet|uebernommen|verworfen`, ohne Empfangsdaten), **nur anhängend, ohne Wirkung auf Felder**. Streng gelesen (unbekannte Schlüssel, Quellen, Status, Größen werden abgelehnt), geprüft wie jeder Teil (gesalzener Prüfwert), in den vorhandenen Blöcken (≤ 200 KB). Beim Anwenden: das Objekt muss existieren; Zeilen mit schon vorhandener Kennung werden übersprungen (Wiederholung ist „gleich“); die Zeilen bekommen Eingang, Vorgang und Ergebnis nachgetragen wie alle. **Recht:** nur mit „Benutzer und Rechte verwalten“ (der Gründer), damit niemand fremde Geschichte einschmuggelt. `gruendungsTeile` erzeugt sie je Objekt aus dem Protokoll des Bestands (offene Vorschläge nicht); `Maschine.gruenden` hängt sie hinter die Bestandsteile. Die Reihenfolge der Zeilen im Protokoll ist danach je Objekt chronologisch, über Objekte hinweg nach Objekten gruppiert (Ansichten filtern je Objekt). Alte Programmstände lesen Vorgänge mit dieser Teilart als unlesbar (Paket wird mit Hinweis übersprungen): vor der ersten Gründung müssen alle Geräte diesen Stand haben (es gibt vor der Gründung keine anderen Geräte).

## 13. Teil 2: welche Seiten wie umgestellt sind

Mit Maschine über den **Fachhelfer** (Eindeutigkeitsschlüssel, Voraussetzungen, Atomarität), ohne Maschine unverändert direkt:

| Seite | Aktion | Grund |
|---|---|---|
| Neues Mitglied | `mitglied-anlegen` | Mitgliedsnummer ist Schlüssel (Teil 1) |
| Beiträge | `beitragslauf`, `lauf-rueckgaengig` | Schlüssel je Sollbuchung bzw. Storno (Teil 1) |
| Rückstände | `zahlung-stornieren` (Teil 1), **neu** `zahlung-erfassen` (Zahlung von Hand und Kontoauszugszeile) | eigener Vorgang je Zahlung, sichtbar unter „Meine Änderungen“; Zeilen aus Kontoauszügen mit Eindeutigkeitsschlüssel `zahlung:kontoauszug:…` (Kapitel 18), Zahlung von Hand ohne |
| Austritt erfassen | `austritt-erfassen`, `austritt-zuruecknehmen` | atomar (alle Teilnahmen der Familie enden mit) |
| Mitglied-Detail, Familie | `umhaengen` | atomar |
| Mitglied-Detail, Familie | **neu** `familie-aufnehmen`, `familie-entfernen`, `familie-abtrennen`, `familie-hauptmitglied` (auch „Hauptmitglied tritt aus“) | atomar, Schlüssel und Voraussetzungen, siehe Kapitel 17 |
| Einzug | `einzug-vermerken` | Schlüssel: der Lauf (Tag und Mandate) — nicht zweimal vermerkbar |
| Dubletten | `personen-zusammenfuehren` | atomar mit Voraussetzungen (das Gegen-Zusammenführen wird Vorschlag) |
| Vorschläge | `vorschlag-bestaetigen` (jetzt mit `grund`, z. B. „Prüfwarnung bewusst übernommen“), `vorschlag-verwerfen` | Entscheidungen sind eigene Vorgänge; der Urheber entscheidet ohne das Recht „Vorschläge“ |
| Läufe (Mahnlauf) | **neu** `mahnlauf-buchen` (Schlüssel `mahnung:<Mitgliedschaft>:<Stufe>`), `mahnlauf-rueckgaengig` (Schlüssel `mahnlauf-zurueck:<Lauf>`) | zwei Geräte mahnen dieselbe Mitgliedschaft in derselben Stufe nicht zweimal |

Bleiben bei der **allgemeinen Änderung** (`aenderungAusfuehren`, Unterschied als Vorgang ohne Schlüssel): Mitglied-Detail (Felder ändern, Anschrift/Kontakt, Beitrag zuordnen), Vereinsdaten, Einstellungen, Rechte, Dokumente, Auswertungen/Konfigurator, Geburtstage, Datenschutz, Mahnvorlagen, ohne Zahlart, Beitragsarten. Begründung: Feldänderungen tragen ihre Voraussetzung selbst (das Feld „vorher“ als ganze Liste: ändert ein anderes Gerät dasselbe Feld, wird es ein Vorschlag); es gibt bei ihnen keine geräteübergreifende Eindeutigkeit, die ein Schlüssel schützen könnte. (Angehörige aufnehmen/entfernen/abtrennen und Hauptmitgliedwechsel sind inzwischen eigene Helfer: Kapitel 17.)
**`mandat-anlegen`** hat in der Oberfläche keinen Aufrufer (es gibt keine Seite, die Mandate anlegt: die Seite „Mandate“ ist eine Ansicht).

## 14. Messwerte und Beobachtungen (Teil 2)

* Gründung mit dem Beispielverein A (120 Mitglieder, rund 8 700 Protokollzeilen) im Browser: siehe unten bei „Offen“.
* Der Browser-Test 14 läuft gegen den echten PHP-Server (`php -S`, temporäre SQLite-Datenbank), der die gebaute Seite und `/api` unter einer Herkunft ausliefert (`tests/e2e/php.cjs`).

## 15. Offen nach Teil 2

1. ~~**Schwärzen (Z6)**~~ **Gebaut (21.11.2026)**, auch für Teile der Art `verlauf`: `zusammenfuehrung.md` § 13.
2. ~~**Schlüsselwechsel nach einer Sperre**~~ **Gebaut (21.11.2026)**: Kapitel 19.
3. ~~**„Neu berechnen und übernehmen“** eines Beitragslaufs, der zum Vorschlag wurde~~ **Erledigt (21.11.2026):** `vorschlaegeAblegen` schreibt den Kopfgrund des Vorgangs (`Beitragslauf <Jahr> <Zeitraum> Stichtag <Tag>`) in eckigen Klammern hinter den Konfliktgrund (`<Konflikt> [Beitragslauf …]`); `vorschlagsListe` trennt beides (`konfliktGrund` ohne Lauftext, neu `laufGrund`); die Zeile „Vorgang …“ auf der Seite „Vorschläge“ bietet bei aktivem Verein „Neu berechnen und übernehmen“ (`laufNeuUebernehmen`). Ohne Verein gibt es keine Läufe als Vorschlag.
4. ~~**Zahlungen**: kein Eindeutigkeitsschlüssel für eine Kontoauszugszeile~~ **Erledigt** (Kapitel 18).
5. ~~**Familie** (aufnehmen/entfernen/abtrennen/Hauptmitglied)~~ **Erledigt** (Kapitel 17); **Mandate/Zahlart** laufen weiter über die allgemeine Änderung (§ 13).
6. ~~**Geräteliste ohne echten „letzten Kontakt“**~~ **Erledigt (21.11.2026):** `ServerClient.geraeteKontakte()` (`GET /geraete`) und `Betrieb.serverKontakte()`; die Tabelle „Geräte des Vereins“ zeigt die Spalte „Letzter Kontakt“ (eigenes Gerät: lokale Marke; andere: Serverzeit, nur auf Verwalter-Geräten, sonst „–“).
7. ~~**Neues Gerät, Marken suchen**: nur die letzten 1500 Pakete~~ **Erledigt (21.11.2026):** `Maschine.beitreten` sucht in Fenstern von 1500 Paketen (Option `markenFenster`) und rückt um ein Fenster zurück, solange keine Marke gefunden ist, bis zum Anfang des Protokolls; erst dann wird abgespielt.
8. **Start-Passphrase** gibt es im Verein nicht (§ 11); die Benutzerseite ohne Maschine bleibt lokal.
9. **Zwei Fenster/Tabs** (Teil 1, Punkt 7): ein Tab, der nur liest, gleicht **nicht** ab (`schreibsperreAktiv()`); er zeigt, was der schreibende Tab speichert (Nachricht über den Kanal → `anzeige()`). Übernimmt ein wartender Tab das Schreiben, läuft vorher genau eine Runde (`abgleichVorSchreiben` → `Betrieb.vorSchreiben()`, die Schreibsperre wird dafür aufgehoben, weil der Tab die Sperre schon hält); offline ist kein Grund, nur lesend zu bleiben, jeder andere Fehler schon (er wird angezeigt).
10. ~~**Dauer bei großem Bestand:** Gründen und das erste Abgleichen blockieren die Seite.~~ **Erledigt für die schweren Rechenschritte** (Kapitel 16, Web-Worker); was im Hauptthread bleibt, steht dort unter „Grenzen“.

## 16. Arbeiter: schwere Rechenschritte im Web-Worker (21.11.2026)

### 16.1 Messung vorher

Gemessen mit `tests/messung/arbeiter-messung.test.ts` (`BV_MESSEN=1`, Node, alles im Hauptthread, erfundene Daten) und einem CPU-Profil der Seite (Chromium). Beispielverein A (120 Mitglieder, rund 8 700 Protokollzeilen); der 500-Mitglieder-Verein des Tests `grosser-lauf` liegt in derselben Größenordnung (2 500 Teile je Lauf).

| Schritt (Node, Hauptthread) | Zeit |
|---|---|
| Gründen (Teile bauen, Prüfwerte, Blöcke, Signatur) | 1,1–1,3 s |
| Vorgänge anwenden (`eingaengeAnwenden`, Echtheit) | 2,6–3,1 s |
| Pakete öffnen, Blöcke einsetzen | 0,6–0,9 s |
| Pakete packen und verschlüsseln | 0,15–0,2 s |
| Bestand lesen (Teile der gespeicherten ausstehenden Vorgänge erneut prüfen) | ≈ 0,3–0,7 s je Lesen, mehrfach je Runde |
| Vollstand packen, verschlüsseln | 0,5–0,6 s |
| Ansicht berechnen (bestätigter Stand + ausstehende Vorgänge, `sichtBerechnen`) | ≈ 1–2,5 s mit der Gründung ausstehend |
| SPG lesen und abbilden | ≈ 0,4 s je 14 MB lesen, Abbildung ≈ 1,5 s |
| Beitragslauf über 500 Mitgliedschaften bauen | 1,5–2,0 s |

Das CPU-Profil des Browsers ohne Worker (Gründen bis „abgeglichen“, ≈ 15 s): `mitFeld` (Kopieren der Objektliste bei jeder Feldänderung), SHA-256 in reinem JavaScript (`sha256Bytes`), `pruefwert`, `kanonisch` und das erneute Prüfen beim Lesen des Bestands tragen fast alles. Die längste **Blockade des Hauptthreads** (größte Lücke zwischen zwei Takten eines 10-ms-Timers): **3,1–4,3 s**.

### 16.2 Entscheidung: kleinste Schnittstelle

* Die schweren, **reinen** Schritte stehen als benannte Aufgaben in `src/logic/abgleich/rechnen.ts` (reine Logik, läuft im Worker wie im Hauptthread): `gruendung`, `paket` (Paket packen/verschlüsseln), `vorbereiten` (Pakete öffnen, Blöcke einsetzen), `anwenden` (Prüfen und Anwenden), `vollstand`, `sicht` (Ansicht), `standLesen` (gespeicherten Bestand aus seinen Blöcken bauen), `spgEinlesen`. Eingabe und Ausgabe sind einfache, strukturiert klonbare Daten (`Bestand`/`AnwendStand` mit `Map`, `Uint8Array`, Texte).
* Die Aufgabe erreicht die Außenwelt nur über einen kleinen `Host`: `signieren(bytes)`, `block(kennung)`, `fortschritt(teil, von, text)` und den Packer. Im Worker gehen `signieren` und `block` als Rückruf an den Hauptthread (Nachrichten `rueckruf` / `antwort`), direkt sind es die echten Funktionen. Ein Fehler eines Rückrufs (z. B. `ServerFehler` beim Holen eines Blocks) kommt beim Aufrufer als **dasselbe Objekt** an.
* `src/io/arbeiter/`: `protokoll.ts` (Nachrichten, bekannte Fehlerklassen, `ArbeitAbgebrochen`, `ArbeiterNichtVerfuegbar`), `arbeiter.ts` (die Seite des Workers: `arbeiterStarten(kanal)`, ohne Zustand zwischen Aufgaben), `einstieg.ts` (Einstieg des Worker-Bündels), `erzeuger.ts` (`?worker&inline`), `rechner.ts` (`RechnerDirekt`, `RechnerArbeiter`, `RechnerAuto`, `standardRechner`), `fortschritt.ts` (kleiner Speicher für die Statuszeile).
* Der Hauptthread behält Speicher, Schlüssel und Netz. **Die Maschine** (`maschine.ts`) ruft an wenigen Stellen `this.rechner.ausfuehren(…)` statt der Funktion: `gruenden`, `hochladenInnen`, `vorbereiten`, `einarbeiten`, `vollstandSichern` (über die neue Option `erzeugen` von `vollstandAblegen`), `sicht`/`anzeige`/`stellen` (Ansicht) und das Lesen des Bestands (`kastenQuelle(kasten, leser)`); `einlesen.ts` für die SPG-Sicherung.
* **Reihenfolge bleibt:** `gruenden` und `einarbeiten` laufen unverändert in `nacheinander` (die Reihe der Maschine) und warten auf den Arbeiter; erst danach wird der Bestandssatz geschrieben. Zwischen Lesen und Schreiben kann also keine andere Änderung dazwischenkommen — wie vorher.
* Abbruch: ein `AbortSignal` (oder `beenden()`) lässt die Aufgabe mit `ArbeitAbgebrochen` scheitern; ist es die einzige Aufgabe, wird der Worker beendet (`terminate`), sonst bekommt er die Nachricht `abbruch` und hört an der nächsten Fortschrittsmeldung auf. Der Worker ruht nach 20 s ohne Aufgabe und beendet sich dann selbst.
* **Sperre, Abmelden, Löschen:** `sitzungLoeschen()` (wird bei Abmelden, Sperre und `datenBeiSperreLoeschen` gerufen) beendet den Worker und alle laufenden Aufgaben (`sitzungBeiLoeschen`). Es bleiben keine Reste.

### 16.3 Die Schlüsselfrage

* Der **Geräteschlüssel** und der **Signaturschlüssel** (nicht exportierbare Web-Crypto-Schlüssel) bleiben im Hauptthread. Der Worker bekommt sie nie, auch nicht als geklontes `CryptoKey`: er bittet für jede Signatur den Hauptthread (`host.signieren`, ein Rückruf je Vorgangskopf/Paket/Vollstand — wenige, kleine Nachrichten).
* Der **Datenschlüssel des Benutzers** (verschlüsselt den Speicher) bleibt ebenfalls im Hauptthread: Lesen und Schreiben der verschlüsselten Blöcke geschieht dort; der Worker bekommt nur den **Klartext** eines Blocks zum Bauen des Bestands (`standLesen`) — denselben, den er danach als Ergebnis zurückgibt.
* Der **Vereinsschlüssel** (32 Byte, ohnehin nur im Datenschlüssel-verschlüsselten Platz `abgleich:verein`) geht nur dort in den Worker, wo er zum Verschlüsseln/Entschlüsseln nötig ist (`paket`, `vorbereiten`, `vollstand`), und nur **im Speicher**, als Teil der Nachricht der einen Aufgabe. Der Worker leitet daraus nicht exportierbare Web-Crypto-Schlüssel ab, **behält sie nicht** (kein Zustand zwischen Aufgaben, kein globaler Zwischenspeicher) und speichert nichts. Mit Sperre, Abmelden und Löschen wird der Worker beendet; ein beendeter Worker gibt seinen Speicher frei. Begründung: das Gründen/Anwenden braucht den Vereinsschlüssel nicht (er verschlüsselt nur Pakete und Blöcke), die drei Aufgaben, die ihn brauchen, sind kurz.
* Ein Worker unter derselben Herkunft gibt dem Angreifer, der Skripte auf der Seite ausführen kann, nichts dazu: der Worker ist Teil des gehashten Seitenskripts (kein fremder Code; die Richtlinie erlaubt nur `blob:`).

### 16.4 Bündeln und Richtlinie

* `?worker&inline` legt den Worker-Code als Text in das Hauptskript; zur Laufzeit wird daraus ein `blob:`-Worker. Das Ergebnis bleibt **eine** HTML-Datei (Live- und Testbereich-Build, 1,9 MB; der Worker verdoppelt den Rechencode im Bündel, das Hauptskript wächst um etwa 0,15 MB).
* `src/build/csp.ts`: neue Option `arbeiter`; `worker-src` wird `'self' blob:` (live: Service Worker + Arbeiter) bzw. `blob:` (Testbereich). `connect-src 'self'` bleibt, **keine** Netzquelle kommt hinzu; `default-src 'none'`, `script-src` mit Hashes unverändert. Die Freigabe-Prüfung (`freigabePruefen.ts`) liest nur `connect-src` und `worker-src 'self'` und bricht nicht.
* Wo kein Worker verfügbar ist (kein `Worker`, Richtlinie blockiert, Worker fällt beim Start aus, Nachricht nicht klonbar): `RechnerAuto` rechnet **dieselbe Funktion direkt** und bleibt für den Rest der Sitzung dabei. Gleiche Ergebnisse sind getestet.

### 16.5 Fortschritt

`fortschritt.ts` hält den Stand (Aufgabe, Teil, von, Text); `Betrieb` übernimmt ihn (höchstens zehnmal je Sekunde) in `BetriebStatus.arbeit`; `statusZeile` zeigt „Stand 1 · Pakete öffnen: Teil 3 von 5 · …“ in der Kopfzeile, auf „Geräte“ steht dazu ein Satz, und der Abschnitt „Verein gründen“ zeigt „Gründen: Teil x von y – <Schritt>“ (`arbeitText` in `logic/abgleich/betrieb.ts`). Der Teil zählt je Aufgabe Schritte (bei `anwenden` und `vorbereiten` je Paket).

### 16.6 Messung nachher (Browser, Test 15, echter PHP-Server, Beispielverein A)

| | ohne Worker (vorher) | mit Worker |
|---|---|---|
| längste Blockade des Hauptthreads (Gründen bis „abgeglichen“) | 3,1–4,3 s | 0,12–0,17 s |
| Takte des 10-ms-Timers der Seite in dieser Zeit | ≈ 300 | ≈ 1 600–1 800 |
| Gesamtdauer Gründen + erste Runde | ≈ 15–17 s | ≈ 17–20 s |

Die Gesamtdauer wird um etwa 10–20 % länger (Klonen der Zustände, Nachrichten); dafür bleibt die Seite bedienbar. Test 15 prüft: ein Worker wurde gestartet, die Blockade liegt unter 250 ms (Grenze mit Luft für langsamere Rechner) und kürzer als ohne, der Timer lief weiter, „Gründen: Teil x von y“ wurde gezeigt, das Ergebnis (Stand, Mitglieder) ist ohne Worker gleich.

### 16.7 Tests

`tests/io/arbeiter/rechner.test.ts` (der Code des Workers läuft auf einem echten `MessageChannel`, jede Nachricht wird wie bei einem Browser-Worker strukturiert geklont): zwei Geräte spielen dasselbe Protokoll ein, eines im Worker, eines direkt — gleicher Prüfwert, gleicher Vollstand; Gründen im Worker = direkt; Fortschritt wird gemeldet und verschwindet; Ende des Workers (Sperre) lässt die laufende Aufgabe scheitern und beendet den Worker; Abbruchsignal; Ruhezeit; Fehler eines Rückrufs bleibt dasselbe Objekt; kein Worker / Worker fällt beim Start aus → direkt mit gleichem Ergebnis; `sitzungLoeschen()` beendet den Worker; SPG-Beispiel im Worker = direkt. `tests/build/csp.test.ts`, `testrahmen.test.ts` für `worker-src`. Messung: `tests/messung/arbeiter-messung.test.ts`.

### 16.8 Grenzen

1. **Was im Hauptthread bleibt:** der Beitragslauf selbst (der Bauer `beitragslaufVorgang` ist eine Funktion der Seite und kann nicht in den Worker; bei 500 Mitgliedschaften ≈ 1,5–2 s), jede andere Handlung über `stellen` (die Berechnung ist klein, nur die Ansicht danach läuft im Worker), das Entschlüsseln/Verschlüsseln und Schreiben des Bestands (`bestandSpeichern`, Prüfsummen der Blöcke, ≈ 0,1–0,4 s je Schreiben), Klonen der Zustände (je Nachricht einige 10 ms) und das Rendern. Der Test misst die längste Blockade mit 0,12–0,17 s.
2. **Gesamtdauer etwas länger** als im Hauptthread (16.6).
3. **Algorithmische Kosten bleiben:** `mitFeld` kopiert bei jeder Feldänderung die Objektliste, `idFrei` sucht linear im Protokoll, SHA-256 ist reines JavaScript (nötig, weil `pruefwert` synchron ist). Sie machen die Rechenzeit im Worker aus; zu beheben wäre das mit einer persistenten Datenstruktur bzw. Stapelverarbeitung (eigene Aufgabe, berührt `anwenden.ts`/`bestand.ts`).
4. **Ein Worker, Aufgaben nebeneinander:** mehrere Aufgaben teilen sich den einen Worker (sie laufen im Wechsel). Das ist kein Problem für die Reihenfolge (die Reihe der Maschine bleibt), kann aber eine kurze Aufgabe (Ansicht) hinter eine lange (Anwenden) stellen.
5. **Fortschritt ist grob:** die Teile im Gründungsvorgang (Prüfwerte je Teil) laufen in einem Aufruf von `vorgangErzeugen`; der Fortschritt zählt Vorgänge, nicht Teile.
6. **Ohne Worker** (Rückfall) blockiert die Seite wie vorher.
7. Der Arbeiter ist im Live- und im Testbereich-Build eingeschaltet (`standardRechnerEinrichten(browserArbeiter)` in `main.tsx`); in den Node-Tests rechnet die Maschine direkt.

## 17. Familienaktionen als Fachhelfer (21.11.2026)

Die vier Familienaktionen der Seite „Mitglied-Detail“ (und „Hauptmitglied tritt aus“) laufen bei aktivem Verein nicht mehr als allgemeine Änderung, sondern als **ein atomarer, signierter Vorgang** je Aktion (`logic/abgleich/fachvorgang.ts`, Aktionen `familie-*` in `io/abgleich/aktion.ts`). Die Datenänderung selbst machen unverändert die Bausteine aus `logic/modell/familie.ts`; ohne Maschine arbeitet die Seite wie vorher direkt. Seite des Vorgangs ist „mitglieder“, das Recht wird beim Anwenden je Objekt geprüft (wie bei den anderen Helfern). Der Ausgang steht unter „Meine Änderungen“ (Beschreibungen: „Angehörigen aufgenommen“, „… aus der Familie entfernt“, „Eigene Mitgliedschaft abgetrennt“, „Hauptmitglied gewechselt“).

### Entscheidungen

1. **Aufnahme-Schlüssel statt Verbot.** Eine Person kann nicht gleichzeitig in zwei Familien aufgenommen werden, ohne dass ein Gerät es merkt. Ein örtliches Verbot („schon in einer aktiven Mitgliedschaft“) gibt es bewusst nicht: Das Aufnehmen eines Mitglieds mit eigener Einzelmitgliedschaft in eine Familie ist heute erlaubt und üblich (die eigene endet getrennt). Geräteübergreifend entscheidet der Schlüssel `familie-aufnahme:<Person>:<n>`, **n = Zahl der Teilnahmen, die die Person bisher hatte** (auch beendete). Zwei Geräte vom selben Stand bauen denselben Schlüssel, in der Serverreihenfolge gewinnt das erste, das spätere wird als Ganzes ein **Vorschlag**. Weil n nach jeder Aufnahme wächst, darf dieselbe Person später in eine andere Familie (nächster Schlüssel, kein falscher Konflikt). Den Schlüssel registrieren auch **Umhängen** und **Abtrennen**, denn auch sie geben der Person eine neue Teilnahme (eine Aufnahme gegen ein gleichzeitiges Abtrennen derselben Person kollidiert damit ebenfalls).
2. **Schlüssel sind dauerhaft belegt**, ein Vorschlag belegt keinen (Regel des Anwendens). Eine als Vorschlag abgelegte Aufnahme kann nicht Feld für Feld übernommen werden (atomar): Wer sie doch will, führt die Aktion nach der Entscheidung neu aus.
3. **Atomar**, weil eine halbe Familienaktion (Teilnahme angelegt, aber Art der Mitgliedschaft nicht „Familie“; Teilnahme beendet, aber keine neue Mitgliedschaft) schlechter ist als keine.
4. **Klare Gründe.** Neu: `logic/abgleich/gruende.ts` — der Grund für einen vergebenen Schlüssel und für eine geänderte Voraussetzung wird für diese Fälle deutsch gesagt („Die Person wurde inzwischen auf einem anderen Gerät in eine Mitgliedschaft aufgenommen, umgehängt oder abgetrennt“, „Die Rolle in der Familie hat sich inzwischen geändert“); alle anderen Schlüssel und Felder behalten den technischen Text. Das Anwenden (`anwenden.ts`) ruft die beiden Funktionen an den zwei Stellen auf, an denen es den Grund zusammensetzt.

### Schlüssel und Voraussetzungen je Helfer

| Helfer / Aktion | Schlüssel | Voraussetzungen (gelesen) |
|---|---|---|
| `familieAufnehmenVorgang` / `familie-aufnehmen` | `familie-aufnahme:<Person>:<n>` | `art` der Mitgliedschaft; `rolle` jeder Teilnahme der Person |
| `familieEntfernenVorgang` / `familie-entfernen` | — | `rolle` der Teilnahme |
| `familieAbtrennenVorgang` / `familie-abtrennen` | `mitgliedsnummer:<neue Nummer>` (bei Kollision: „nummer-neu“, die spätere bekommt die nächste freie); `familie-aufnahme:<Person>:<n>` | `rolle` der Teilnahme; **alle Felder** der Mandate der Person und der Beitragszuordnungen, die beendet und kopiert werden (eine inzwischen geänderte Quelle würde eine veraltete Kopie ergeben) |
| `hauptmitgliedWechselnVorgang` / `familie-hauptmitglied` (`austreten: true` für „Hauptmitglied tritt aus“) | — | `rolle` des bisherigen und des neuen Hauptmitglieds; `zahlerPersonId` und `zahlerwechselVermerk` der Mitgliedschaft |
| `umhaengenVorgang` (schon vorhanden) | **neu:** `familie-aufnahme:<Person>:<n>` | wie bisher (keine ausdrücklichen; Feldänderungen mit „vorher“) |

Zwei gleichzeitige Hauptmitglied-Wechsel: beide ändern die `rolle` des bisherigen Hauptmitglieds; der spätere sieht sie verändert und wird als Ganzes ein Vorschlag — es gibt nie zwei Hauptmitglieder. Dasselbe Abtrennen zweimal: die `rolle`-Voraussetzung schlägt an, es entsteht genau **eine** eigene Mitgliedschaft. Zwei verschiedene Angehörige gleichzeitig abgetrennt: beide wollen dieselbe nächste Nummer, die spätere wird umnummeriert und dennoch übernommen („Nummer neu vergeben“).

### Tests

`tests/logic/abgleich/familie-vorgang.test.ts` (15: Gleichwertigkeit mit der direkten Funktion, Schlüssel und Voraussetzungen, Doppel-Aufnahme in beiden Reihenfolgen, Ankunftsreihenfolgen mit gleichem Prüfwert, später erneute Aufnahme, Nummernkollision, doppeltes Abtrennen, veraltete Mandatskopie, zwei Hauptmitglied-Wechsel, Austreten); `tests/io/abgleich/aktion.test.ts` (zwei Geräte über die Maschine, Ausgang „Vorschlag“ mit Grund unter „Meine Änderungen“); `tests/ui/abgleichVerdrahtung.test.ts` (die Seite ruft die vier Aktionen). Browser: MT-39 (`manual_tests/39_familie_verein.md`).

### Offen (Randfälle)

* ~~**Hauptmitglied bei „Aufnehmen“ mit Rolle „haupt“**~~ **Erledigt (21.11.2026):** `familieAufnehmenVorgang` meldet bei Rolle „haupt“ zusätzlich den Schlüssel `haupt:<Mitgliedschaft>:<Zahl der bisherigen Haupt-Teilnahmen>` an (`hauptSchluessel`); zwei gleichzeitige Aufnahmen kollidieren, die spätere wird Vorschlag („… neues Hauptmitglied bekommen“). Test in `familie-vorgang.test.ts`.
* **Zwei Geräte nehmen zwei verschiedene Personen in dieselbe Einzelmitgliedschaft auf:** beide wollen `art` von „einzel“ auf „familie“ ändern; die spätere Aufnahme wird (atomar) ein Vorschlag, obwohl sie fachlich verträglich wäre. Wer sie braucht, wiederholt sie nach dem Abgleich.
* **Dieselbe Aktion zweimal** (gleiches Entfernen, gleiches Abtrennen): bewusst **nicht** zu „gleich“ gemacht. Die Einträge unterscheiden sich in `erfasstAm`/Urheber; „gleich“ aus dem Inhalt abzuleiten hieße, den Vergleich der Einträge in `anwenden.ts` aufzuweichen und würde die Konvergenz- und Prüfwerte aller Fälle berühren. Die zweite Aktion wird ein harmloser Vorschlag („Die Rolle in der Familie hat sich inzwischen geändert“), den man verwirft.
* **Kopierte Mandate** behalten ihre Referenz (wie ohne Maschine); sie werden nicht als Schlüssel `mandatsreferenz:` registriert (sonst bekäme jede Kopie eine neue Referenz).
* **Zahlerwechsel-Abfrage:** `bestaetigungNoetig` bleibt Sache der Seite (der Knopf ist gesperrt, bis ein Vermerk gewählt ist); der Helfer führt auch ohne Vermerk aus, wie die direkte Funktion.

## 18. Zahlungen aus Kontoauszügen: ein Schlüssel je Zeile (21.11.2026)

**Ziel:** Eine Auszugszeile lässt sich vereinsweit höchstens einmal buchen. Zwei Geräte, die dieselbe Zeile buchen, bekommen in der Serverreihenfolge deterministisch: das erste „übernommen“, das zweite „abgelehnt“ mit dem Grund „Diese Auszugszeile wurde bereits gebucht von … am …“; es gibt keine zweite Buchung.

### 17.1 Der Schlüssel

Format `zahlung:kontoauszug:<32 Hex>:<n>` (`src/logic/beitraege/auszugsschluessel.ts`, `auszugsschluessel(zeilen)`). Er steht im signierten Kopf des Vorgangs (`eindeutig`) und im Stand des Geräts (`AnwendStand.eindeutig`).

* **Hash** = SHA-256 über einen Grundtext, auf 128 Bit gekürzt. Im Schlüssel steht kein Klartext (keine IBAN, kein Name, kein Zweck). Ein Salz braucht es nicht: der Schlüssel liegt nur im verschlüsselten Umschlag (der Server sieht Chiffrat und Größen, § 3) und im Stand der Geräte, die ohnehin alle Daten kennen.
* **Grundtext ohne Bankreferenz** (CSV, camt ohne Referenz): `i1|Buchungstag|Betrag in Cent|IBAN der Gegenseite|Verwendungszweck|Name`, Zweck und Name klein geschrieben, Leerraum zusammengezogen, IBAN ohne Leerzeichen in Großbuchstaben. **Nicht** die Zeilennummer: dieselbe Zeile steht in einem anderen Export woanders.
* **Grundtext mit Bankreferenz** (camt.053): `r1|IBAN des Kontos|Referenz|Buchungstag|Betrag|Position im Eintrag`. Die Referenz ist `AcctSvcrRef`, sonst `NtryRef` (auch in den `Refs` der Einzelbuchung); Platzhalter (`NOTPROVIDED`, `NONREF`) zählen nicht. Die Referenz macht den Schlüssel unabhängig von einer anders formulierten Verwendung; Tag und Betrag stehen trotzdem im Grundtext, damit eine Bank, die dieselbe Referenz mehrfach vergibt, nicht verschiedene Zeilen zusammenwirft. `EndToEndId` bleibt außen vor (häufig `NOTPROVIDED` oder je Auftrag gleich). Wertstellung ebenfalls: die CSV-Exporte tragen sie nicht einheitlich, sie würde gleiche Zeilen verschiedener Formate trennen.
* **`<n>` = Vorkommen:** die n-te Zeile gleichen Hashs im selben Auszug (ab 1). Zwei echte, inhaltsgleiche Überweisungen am selben Tag sind so zwei Zeilen. Die Reihenfolge der Zeilen spielt keine Rolle, weil gleiche Zeilen austauschbar sind.
* Eine CSV-Zeile und dieselbe Zeile aus camt (mit Referenz) bekommen **verschiedene** Schlüssel. Ein camt ohne Referenz und dieselbe CSV-Zeile bekommen denselben, wenn die Texte gleich sind.

### 17.2 Was die Zahlung speichert

`NeueZahlung.auszug` (neues, optionales Feld). `zahlungErfassen` legt die Buchung mit `bezug.auszug = <Schlüssel>` an (der Stornoeintrag erbt es, trägt aber `stornoVon`). Damit zeigt die Seite „schon gebucht“ vor dem Buchen. Eine **von Hand** erfasste Zahlung hat keinen Schlüssel und bleibt ungeprüft, wie bisher. Alte Zahlungen ohne `auszug` bleiben gültig; kein Leser wurde strenger (nur camt-Zeilen haben drei neue Felder: `bankReferenz`, `kontoIban`, `teil`).

### 17.3 Ablauf

* **Lokal, mit und ohne Maschine:** `zahlungErfassen` weist die Zeile ab, wenn in der eigenen Sicht (bei aktiver Maschine inklusive der eigenen noch nicht bestätigten Vorgänge) eine nicht stornierte Buchung mit demselben Schlüssel steht: „Diese Auszugszeile wurde bereits gebucht von … am …“. Das verhindert die Doppelbuchung auch ohne Server (z. B. dieselbe Datei zweimal eingelesen).
* **Mit Maschine:** `zahlungErfassenVorgang` meldet den Schlüssel in `eindeutig` an. Ist er in der Serverreihenfolge schon belegt, liefert `vorgangAnwenden` den Ausgang **abgelehnt** (nicht „Vorschlag“: ein Vorschlag auf ein nicht angelegtes Objekt ließe sich nicht sinnvoll bestätigen und lüde zur Doppelbuchung ein) mit dem Text aus `auszugGebuchtText`. Der Ausgang steht unter „Meine Änderungen“. Wer die Zeile wirklich noch einmal braucht (zwei verschiedene Zeilen, die der Zähler nicht trennte), erfasst sie als Zahlung von Hand.
* **Seite „Rückstände“:** `zahlungenZuordnen` liefert je Zeile `schluessel`, `bereitsGebucht` (Text, wenn die Zeile schon gebucht und nicht storniert ist; der Knopf ist dann gesperrt, es gibt kein „trotzdem“) und `zaehlerHinweis`.

### 17.4 Storno gibt die Zeile frei (Entscheidung)

Nach „Zahlung stornieren“ darf die Zeile erneut gebucht werden (z. B. auf die richtige Mitgliedschaft). Wie bei `soll:…` trägt der angemeldete Schlüssel dann die Zahl der früheren Buchungen: `<Schlüssel>#<k>` (`auszugEindeutig`). Ein zweites Gerät, das Buchung und Storno kennt und dieselbe Zeile neu bucht, kollidiert mit dem ersten (beide melden `#1`); ein Gerät, das das Storno noch nicht kennt, scheitert schon lokal an der ersten Buchung.

### 17.5 Die Restgrenze des Zählers

Der Zähler gilt je Auszug. Liest man dieselben Buchungen in einem **anderen Ausschnitt** ein (z. B. nur die zweite von zwei gleichen Zeilen), kann die Nummer abweichen:

* Die Zeile bekommt eine **kleinere** Nummer als bei der ersten Buchung. Ist die erste (Nr. 1) gebucht, wird die Zeile dann **abgelehnt** (Nr. 1 belegt), obwohl sie in Wahrheit Nr. 2 war: sicher, aber unbequem; Abhilfe: von Hand erfassen.
* Gebucht war nur Nr. 2, der Ausschnitt enthält die Zeile einmal und gibt ihr Nr. 1: frei, also buchbar — das wäre eine echte Doppelbuchung. Deshalb **warnt** `zahlungenZuordnen` (gelb, „trotzdem“ nötig), wenn dieselbe Hash-Klasse mit einer Nummer gebucht ist, die dieser Auszug gar nicht haben kann (`schonGebucht` + Hinweis „anderer Ausschnitt“). Entscheidung: lieber warnen als stillschweigend doppelt buchen; hart sperren geht nicht, weil die Warnung auch eine echte zweite Zeile treffen kann.
* Die bestehende Warnung „gleiche Zahlung (Mitgliedschaft, Tag, Betrag) schon gebucht“ bleibt als weiteres Netz bestehen (auch formatübergreifend, CSV gegen camt).

### 17.6 Tests

`tests/logic/beitraege/auszugsschluessel.test.ts` (Form ohne Klartext, gleiche Zeile in anderen CSV-Exporten und Positionen, jedes Feld zählt, Vorkommenszähler und Reihenfolge, camt mit Referenz und Platzhalter, camt ohne Referenz gleich CSV; `zahlungErfassen` mit Schlüssel, „bereits gebucht“ auf der Zuordnung, Storno gibt frei, Warnung beim anderen Ausschnitt, Zahlung von Hand ohne Schlüssel, falscher Schlüssel). `tests/logic/abgleich/zahlung-auszug.test.ts` (Schlüssel im Kopf, zwei Geräte in beiden Reihenfolgen: genau eine Buchung, Ablehnung mit Grund; gleicher Prüfwert bei jeder Zustellreihenfolge; Storno und erneute Buchung kollidieren wieder). Manuell: `manual_tests/40_kontoauszug_verein.md`.

## 19. Schlüsselwechsel nach einer Sperre (21.11.2026)

**Problem.** Alle Geräte teilen einen Vereinsschlüssel. Ein gesperrtes Gerät kennt ihn weiter: der Server weist es ab (403, es löscht beim nächsten Kontakt seine Daten), aber wer das Gerät vorher kopiert hat **und** an eine Kopie der Server-Datenbank kommt (Einbruch, alte Sicherung des Webspace-Anbieters), könnte jedes spätere Paket lesen.

**Ziel.** Nach einer Sperre gibt es einen neuen Schlüssel (eine neue **Epoche**). Jedes noch zugelassene Gerät bekommt ihn, das gesperrte nie. Neue Pakete gehen nur noch unter der neuen Epoche; alte Epochen bleiben für berechtigte Geräte lesbar. **Keine Server-Änderung** (der Server sieht weiter nur Chiffrat).

### 19.1 Entwurf

* **Epoche 0** ist der Schlüssel der Gründung (`abgleich:verein` → `schluessel`). Spätere Epochen liegen daneben (`epochen: [{epoche, schluessel, pruefwert}]`, gleicher Platz, mit dem Datenschlüssel des Benutzers verschlüsselt, beim Sperren mit gelöscht). `pruefwert` = SHA-256 über `bv-epoche:1|Verein|Epoche|Schlüssel`: öffentlich, auf allen Geräten gleich, er **benennt** den Schlüssel, ohne ihn zu verraten.
* **Die Epoche ist Teil des Bestands** (neue Objektart `schluessel`, `logic/abgleich/epochen.ts`), angelegt durch einen gewöhnlichen signierten Vorgang (Seite „Geräte“, atomar):
  * `schluessel:<n>` (Kopf): `epoche`, `pruefwert`, `ausgeschlossen` (die an dieser Stelle gesperrten Geräte, mit Leerzeichen getrennt, sortiert).
  * `schluessel:<n>:<Gerät>` (Umschlag): `epoche`, `geraet`, `oeffentlich` (flüchtiger ECDH-P-256-Punkt), `umschlag` (IV ‖ AES-GCM über die 32 Byte). Schlüssel des Umschlags: ECDH zwischen dem flüchtigen Schlüssel und dem **Tauschschlüssel** des Geräts aus dem Bestand (`geraet:<id>.bezug.tauschSchluessel`, seit Gründung und Kopplung vorhanden) → HKDF-SHA-256 mit `bv-umschlag:1|Verein|Epoche|Gerät` (auch als AAD). Öffnen kann ihn nur das Gerät mit dem passenden, nicht exportierbaren privaten Tauschschlüssel.
  * Empfänger: alle Geräte mit Status `aktiv`, deren Benutzer nicht gesperrt ist, mit Tauschschlüssel — **das wechselnde Gerät selbst eingeschlossen**: es übernimmt den neuen Schlüssel erst aus seinem Umschlag, wenn der Vorgang bestätigt ist. Ein abgelehnter Wechsel hinterlässt so keinen Schlüssel, den die anderen nicht haben.
* **Regeln beim Anwenden** (`schluesselTeileFehlt`, aufgerufen in `vertrauenFehlt`; jedes Gerät urteilt an derselben Stelle der Serverreihenfolge gleich): der Kopf ist die **nächste** Epoche (lückenlos), `ausgeschlossen` ist **genau** die Menge der dort gesperrten Geräte (eigene Sperre oder gesperrter Benutzer), kein Umschlag für ein dort gesperrtes oder nicht zugelassenes Gerät, Umschläge nur für die neueste Epoche, Form der Kennungen und Werte streng; an Objekten der Art `schluessel` wird **nie** ein Feld geändert. Recht: Schreibrecht der Seite „Geräte“ (wie das Sperren, `seiteVon`). Gründungsbestände mit `schluessel`-Objekten werden abgewiesen.
* **Gleichzeitige Wechsel:** zwei Geräte legen beide Epoche n an → der zweite trifft auf „Objekt gibt es schon, aber anders“ (bzw. auf einen Umschlag für ein inzwischen gesperrtes Gerät) und wird **als Ganzes abgelehnt**. Danach zeigt `wechselNoetig` (ein Gerät ist ausgeschlossen, das die neueste Epoche nicht ausschloss), ob ein weiterer Wechsel nötig ist; den macht das nächste berechtigte Gerät in seiner Runde.
* **Verschlüsseln** (`hochladen`, `vollstandSichern`): mit der neuesten Epoche, deren Kopf der **bestätigte** Stand mit gleichem Prüfwert hat (`versiegelnMit`). Ausnahme: ein Vorgang, der nur aus `schluessel`-Objekten besteht (Wechsel, nachgereichte Umschläge), geht unter **Epoche 0** — er enthält keine Mitgliederdaten, und so kann auch ein Gerät, dem eine neuere Epoche fehlt, seinen Umschlag lesen.
* **Entschlüsseln** (`paketeVorbereiten`): alle gehaltenen Schlüssel, neueste zuerst; die Blöcke mit dem Schlüssel, der das Paket öffnete. Beim Anwenden (`paketeAnwenden`, Eingabe `epochen` mit den Prüfwerten): ein Paket unter Epoche e > 0 zählt nur, wenn der Bestand **an seiner Stelle** Epoche e mit demselben Prüfwert kennt (sonst wird es wie ein unlesbares übersprungen — kein anderes Gerät hätte den Schlüssel). Öffnet **kein** Schlüssel ein Paket und nennt der Bestand dort eine Epoche, deren Schlüssel das Gerät nicht hat, **wartet** es (`schluesselWartet`, wie `blockWartet`): nichts danach wird angewendet, sonst liefen die Geräte auseinander.
* **Schlüssel aufnehmen** (`Maschine.epochenAufnehmen`): nach jeder Runde und beim Warten; je Epoche des bestätigten Stands ohne passenden Schlüssel den eigenen Umschlag öffnen und gegen den Prüfwert des Kopfs prüfen. Wartet das Gerät und ist sein Umschlag erst **später** in der Reihenfolge (nachgereicht), sucht `vorausSuchen` in den folgenden Paketen (unter Schlüsseln, die das Gerät hat) danach; der Prüfwert des schon angewendeten Kopfs beglaubigt den Schlüssel, gleich wer ihn nachreichte.
* **Pflege in der Runde** (`schluesselPflegen`, am Ende von `abgleichen`, nur mit Recht „Geräte“): Schlüssel aufnehmen → Wechsel, wenn `wechselNoetig` → sonst Umschläge **nachreichen** für zugelassene Geräte ohne Umschlag der neuesten Epoche (neu gekoppelt oder während des Wechsels aufgenommen; nur wer die neueste Epoche bestätigt hält). Was dabei entsteht, wird in derselben Runde hochgeladen.
* **Auslöser:** „Sperren“ auf der Seite „Geräte“ (`geraetSperrenAktion`) stellt den Wechsel **direkt hinter** die Sperre (gleiches Gerät, nächste Nummer); „Benutzer sperren“ ebenso (wenn der Benutzer das Recht „Geräte“ hat, sonst die nächste Runde eines berechtigten Geräts); von Hand: „Vereinsschlüssel jetzt wechseln“ (`schluesselWechseln({immer: true})`).
* **Kopplung:** der Kopplungstext trägt zusätzlich `epochen` (die späteren Schlüssel mit Prüfwert, mit dem Einmalcode versiegelt; optional, alte Texte bleiben lesbar); das neue Gerät prüft jeden Prüfwert und speichert sie. `vereinsschluessel` bleibt der Gründungsschlüssel.
* **Schwärzen (Z6):** eine geschwärzte Kopie wird mit dem Schlüssel der Epoche verschlüsselt, unter der das ursprüngliche Paket lag (sie bleibt an ihrer Stelle lesbar); das bestätigende Gerät prüft auch die Epoche der Kopie.
* **Vollstände** werden mit der neuesten bestätigten Epoche verschlüsselt; beim Beitreten werden alle gehaltenen Schlüssel versucht, danach die Umschläge im geladenen Stand geöffnet.

### 19.2 Oberfläche

Seite „Geräte“, Abschnitt „Vereinsschlüssel“ (`VereinAbschnitt.tsx`, `Maschine.schluesselStand()`): „Schlüssel der Gründung (Epoche 0) …“ bzw. „Epoche n · dieses Gerät verschlüsselt damit“ / „… hat erst Epoche m“; rote Warnung, solange ein gesperrtes Gerät den neuesten Schlüssel kennen kann; Hinweis auf Geräte ohne Umschlag; Knopf „Vereinsschlüssel jetzt wechseln“ (nur mit Schreibrecht „Geräte“). Die Meldung nach „Sperren“ nennt den Wechsel. „Meine Änderungen“: „Vereinsschlüssel gewechselt (nach einer Sperre)“, „Vereinsschlüssel (Epoche n) an weitere Geräte“.

### 19.3 Tests

* `tests/logic/abgleich/epochen.test.ts` (9): Umschlag nur für sein Gerät (Verein, Epoche, Gerät gebunden, verändert → nicht lesbar), Prüfwert ohne Schlüssel, neue Epoche nach Sperre (Kopf, Ausschluss, Umschläge, der private Schlüssel des Gesperrten öffnet keinen), gesperrter Benutzer, nachreichen, Regeln (nächste Epoche, alle Gesperrten, kein Umschlag für Gesperrte, nur neueste Epoche, nie ändern, Kennung ↔ Art), Recht wie Sperren.
* `tests/io/abgleich/schluesselwechsel.test.ts` (6, Stand-in-Server): Sperre → Epoche 1 für A und B, neues Paket nur mit dem neuen Schlüssel lesbar, alte mit dem alten, gesperrtes Gerät bekommt keinen Umschlag und sein Schlüssel öffnet keinen, nach der Sperre öffnet der alte Schlüssel nur den Wechselvorgang selbst; Kopplung nach dem Wechsel bringt die Epochen mit und spielt zum gleichen Prüfwert ab; zwei gleichzeitige Sperren mit Wechsel → einer gewinnt, ein zweiter Wechsel folgt, beide Gesperrte ausgeschlossen, gleicher Prüfwert; ein während des Wechsels aufgenommenes Gerät wartet (`schluesselWartet`, Meldung) und findet den nachgereichten Umschlag hinter der Wartestelle; Vollstand nach dem Wechsel nur mit dem neuen Schlüssel zu öffnen; „Sperren“ und „Benutzer sperren“ über `Betrieb` lösen den Wechsel aus.
* `tests/logic/abgleich/koppeln.test.ts`: Epochen im Kopplungstext (versiegelt, Prüfwert geprüft, alte Texte ohne Epochen).
* `tests/e2e/16-schluesselwechsel.cjs` (Browser, echter PHP-Server): drei Geräte, A sperrt C, A und B zeigen „Epoche 1 · dieses Gerät verschlüsselt damit“, ein danach angelegtes Mitglied kommt bei B an, gleicher Prüfwert, C löscht Vereinsschlüssel und Bestand.
* Handtest: `manual_tests/38_schluesselwechsel.md` (MT-38-01 – MT-38-06).

### 19.4 Grenzen und Annahmen

1. **Vor dem Wechsel Gelesenes bleibt gelesen:** Pakete und Vollstände unter einer alten Epoche kann ein gesperrtes Gerät mit einer Kopie der Server-Datenbank weiter öffnen. Das ist gewollt („alte Epochen bleiben lesbar“) und betrifft nur Daten, die es vor der Sperre schon hatte — **außer** dem **Fenster** zwischen Sperre und dem Augenblick, in dem ein anderes Gerät den Wechsel bestätigt hat: was andere Geräte in dieser Zeit hochladen, liegt noch unter der alten Epoche. Der Wechsel steht direkt hinter der Sperre und geht in derselben Runde hoch; die anderen Geräte wechseln in ihrer nächsten Runde (beim Hochladen **vor** dem Holen ist ihre erste Runde danach noch unter der alten Epoche).
2. **Wechselvorgänge liegen unter Epoche 0** (Annahme): ein Gesperrter sieht mit einer Datenbankkopie, dass es einen Wechsel gab, welche Geräte Umschläge bekamen und wer ausgeschlossen ist — keine Mitgliederdaten, keine Schlüssel.
3. **Alle Geräte brauchen diesen Programmstand vor dem ersten Wechsel:** ein alter Stand kennt die Objektart `schluessel` nicht und würde Pakete unter Epoche 1 als unlesbar überspringen (Prüfwerte liefen auseinander). Vor der ersten Sperre im Live-Betrieb also alle Geräte aktualisieren (Freigabe).
4. **Gerät ohne Tauschschlüssel** (gibt es aus der App nicht, nur von Hand eingetragen): bekommt keinen Umschlag und wartet an der ersten Stelle unter neuer Epoche; es muss ersetzt werden.
5. **Automatische Wechsel und Nachreichen** können bei mehreren berechtigten Geräten zugleich entstehen; die späteren werden abgelehnt (unter „Meine Änderungen“ sichtbar, zählen bei „Beachten“ mit). Harmlos, aber sichtbar.
6. **Entsperren eines Benutzers** löst keinen Wechsel aus; seine Geräte bekommen den neuesten Schlüssel durch Nachreichen in der nächsten Runde eines berechtigten Geräts. Wird er danach **wieder gesperrt**, steht er zwar schon unter „ausgeschlossen“ der neuesten Epoche, hat aber deren Schlüssel: ein Wechsel ist dann trotzdem nötig. `wechselNoetig` gilt deshalb auch, wenn ein ausgeschlossenes Gerät einen Umschlag der neuesten Epoche hat (Befund ABG-3, 27.11.2026).
7. **Dokumentdateien** auf dem Server (Weg D § 5) sind nicht Teil dieses Pakets; der Wechsel betrifft Pakete, Blöcke und Vollstände.
