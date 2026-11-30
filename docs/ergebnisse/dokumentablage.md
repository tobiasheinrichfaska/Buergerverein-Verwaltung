# Ergebnis: Dokumentablage (Paket `dokumentablage`)

Entscheidungen des Projekts 20.11.2026: höchstens 10 MB je Datei, Warnung ab 500 MB Gesamtgröße auf dem Gerät.

## Was gebaut ist

- `src/logic/dokumente/datei.ts`: Grenzen, erlaubte Dateiarten (PDF, Bilder, Text, Office/OpenDocument; ausführbare Dateien, Skripte, HTML/SVG abgelehnt), Dateinamen bereinigen, Dateikennung (SHA-256), Füllstand.
- `src/logic/dokumente/dokumente.ts`: Dokumentarten als Daten, `dokumentAblegen`, Umbenennen, Art/Datum ändern, Zuordnen, Entfernen (Gültigkeitsende, Feld `gueltig`), Liste mit Filter, `verwaisteKennungen`.
- `src/io/dokumentablage.ts`: Dateien verschlüsselt (AES-GCM, Geräteschlüssel des Bestands, Platz `datei:<kennung>`) im selben `Kasten` (IndexedDB `bv-ablage`), Index `dateien-index` (Kennung → Größe, unverschlüsselt) für die Summe, gleiche Inhalte nur einmal, beschädigte/vertauschte Stücke werden nicht geliefert.
- `src/ui/seiten/Ablegen.tsx`, `src/ui/seiten/Dokumente.tsx`; `manual_tests/18_dokumentablage.md`.
- Kleine Änderungen an fremden Dateien: `src/logic/speicher/tresor.ts` (neu `verschliessenBytes`/`oeffnenBytes`, die Text-Funktionen rufen sie auf, Verhalten gleich), `src/io/ablage.ts` (`geraeteschluessel` exportiert).

## Entwurfsentscheidungen

- **Dokumentarten**: ein Feld `dokumentarten` am Objekt `verein`, ein Eintrag je Art (Wert = Name, Gültigkeit = solange angeboten). Schlanker als ein Objekt je Art: Hinzufügen = neuer Eintrag, Entfernen = Gültigkeitsende, Verlauf kommt von `aendern`, keine neue `Objektart` (kein Eingriff in `typen.ts`/Austauschformat). Ohne Feld gelten die Standardarten (die des SPG-Imports). Die erste Änderung legt das Feld samt Standardarten an.
- **Bestand und Dateien getrennt**: im Bestand nur `bezug.kennung`, `groesse`, `medientyp`. Importierte SPG-Dokumente haben keine Kennung → „Inhalt nicht vorhanden“.
- **Zuordnen**: die erste Zuordnung steht in `bezug.personId`/`mitgliedschaftId` (wie beim SPG-Import); ein Umhängen schreibt die Felder `zugeordnetPerson`/`zugeordnetMitgliedschaft` mit Verlauf. `dokumentliste`/`dokumentzeile` werten das aus.
- **Entfernen** beendet nur die Gültigkeit; der Inhalt bleibt auf dem Gerät, bis „Inhalt entfernter Dokumente löschen“ bestätigt wird.

## Registrierung der Seite

In `src/ui/App.tsx` (Integration): `ablegen` → `<Ablegen />`, `dokumente` → `<Dokumente />` (beide ohne Parameter, nutzen `useBestand()`). In `baum.ts` sind `ablegen` und `dokumente` schon vorhanden (`geplant: true` entfernen). Die Seite „Arten“ entfällt, Arten werden unten auf „Dokumente“ gepflegt.

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/dokumente/{datei,dokumente}.ts` | Dokumentablage, reine Logik: Grenzen (10 MB je Datei, Warnung ab 500 MB), erlaubte Dateiarten, Dateinamen bereinigen, Kennung = SHA-256; `dokumentAblegen`, Umbenennen/Art/Datum/Zuordnen, `dokumentEntfernen` (Gültigkeitsende), Dokumentarten als Feld `dokumentarten` am Objekt `verein`, `dokumentliste` |
| `src/io/dokumentablage.ts` | Dateiinhalte verschlüsselt (Geräteschlüssel, Platz `datei:<kennung>`) im `Kasten`, Index für die Gesamtgröße, `dateiAnbieten` (Download über Blob-URL) |
| `src/ui/seiten/Ablegen.tsx`, `Dokumente.tsx` | Seiten „Ablegen“ und „Dokumente“ |
| `manual_tests/18_dokumentablage.md` | MT-18-01–18-06 |

## Dateien in der Sicherung (`bv-sicherung`) – nur beschrieben, nicht umgesetzt

Heute enthält `bv-sicherung:1` nur den Bestand; Dateien fehlen, ein Einspielen auf einem anderen Gerät ließe alle Dokumente „Inhalt nicht auf diesem Gerät vorhanden“ zeigen. Vorschlag (ändert das Format, daher als `bv-sicherung:2` mit Lesbarkeit von `:1`):

1. Die Sicherung bekommt neben dem Bestand eine Liste `dateien: [{kennung, groesse, medientyp}]` und je Datei einen eigenen verschlüsselten Block. Jede Datei wird **einzeln** mit dem Schlüssel aus der Passphrase (derselbe PBKDF2-Schlüssel, eigener IV je Datei, Zusatzdaten `datei:<kennung>`) verschlüsselt – nicht als ein Riesenblock, damit bei 500 MB nicht alles im Speicher liegen muss (Streaming/Einzel-Chunks).
2. Beim Einspielen: Block entschlüsseln, SHA-256 mit der Kennung vergleichen (Kennung = Inhalts-Hash, daher Manipulation/Beschädigung erkennbar), dann mit `dateiSpeichern` auf dem Gerät ablegen. Fehlende oder beschädigte Dateien werden gemeldet, der Bestand wird trotzdem eingespielt.
3. Beim Sichern nur Kennungen aufnehmen, auf die ein Dokument in Kraft verweist (`verwaisteKennungen` liefert die Gegenmenge); Auswahl „mit/ohne Dateien“ anbieten, da Größe bis 500 MB+ möglich ist.
4. Die Sicherungsgröße in der Oberfläche vorab nennen (`belegung`).

## Offene Punkte

- `src/logic/ansichten/mitgliedDetail.ts` sucht Dokumente nur über `bezug.personId`; nach einem Umhängen (`zugeordnetPerson`) zeigt das Mitglied-Detail das Dokument noch bei der alten Person. Dort `dokumentzeile(o, tag).personId` nutzen und den Hinweis „nur Namen, Ablage folgt“ ändern.
- Austausch/Abgleich (`bv-austausch`) und Treffpunkt tragen keine Dateien; Dateien wandern nicht zwischen Geräten (bis zur Sicherung oder zum Server).
- Mehrere Tabs: der Index wird nur innerhalb eines Tabs geordnet geschrieben.
- Kein Öffnen im Browser (nur Download), keine Vorschau; die Prüfung des Dateityps beruht auf Endung und gemeldetem Typ, nicht auf dem Inhalt.
- Dateien über 10 MB scheitern; Safari kann IndexedDB nach 7 Tagen ohne Nutzung räumen (siehe CLAUDE.md, Speicherhinweis).
- Seiten sind nicht per Browser getestet (nur Typen, Lint, Build).
