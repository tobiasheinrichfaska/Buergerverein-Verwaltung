# Leseinventar (Paket P0d)

Stand 25.12.2026, erhoben am Quelltext von `test`. Grundlage für die Leserechte (P4c), die Vertragsarbeit (P0c) und den
Rückbau (P12) im Plan `docs/umbau-server-fuehrend.md`. Hier steht, was der Client heute liest, nicht, was er künftig
lesen darf.

## Wie gelesen wurde

- Von jeder Seite aus wurden alle erreichbaren Funktionen verfolgt (Aufrufe, nicht bloß Importe) und darin die
  Zugriffe auf Objektarten gesammelt. Was eine Seite beim Speichern liest, zählt mit.
- **Direkt:** Die Art wird im Code genannt. **Über Bezug:** Ein Objekt der Art wird nur über eine Kennung
  (`personId`, `bankverbindungId` …) berührt. Manche dieser Kennungen werden nur verglichen; die Spalte ist also eher
  zu weit als zu eng.
- Zugriffe über feste Kennungen (`verein`, `einstellungen`, `auswertung:…`) sind von Hand ergänzt. „Mandate“ und
  „Geburtstage“ wurden zur Probe von Hand gegengelesen.
- Nicht erfasst: einzelne Felder und Zugriffe, deren Art erst zur Laufzeit feststeht. Vor einem Filter (P4c) braucht
  es deshalb zusätzlich einen Test, der jede Seite mit gefiltertem Bestand öffnet.

## Auf jeder Seite

`rechte`, `benutzer` und `geraet` liest die App selbst (Räder, Schreibschutz, Rechteprüfung). Nach dem Umbau kommt das
aus `/ich` (E6), die drei Arten entfallen im Bestand. In der Tabelle stehen sie nur, wo die Seite sie selbst zeigt.

## Seite → Objektarten

| Seite | Direkt | Über Bezug | Protokoll |
|---|---|---|---|
| Neues Mitglied | person, mitgliedschaft (legt an: anschrift, kontakt, teilnahme) | – | – |
| Mitglieder (Liste) | anschrift, teilnahme | person, mitgliedschaft | – |
| Mitglied (Einzelansicht) | person, anschrift, kontakt, mitgliedschaft, teilnahme, beitragsart, beitragszuordnung, bankverbindung, mandat, ehrung, kontobuchung, dokument, verein | – | ja |
| Familien | mitgliedschaft, teilnahme, beitragszuordnung, mandat | person, beitragsart | – |
| Dubletten | person, anschrift, kontakt, bankverbindung, mandat, mitgliedschaft, teilnahme, beitragszuordnung, dokument, ehrung | beitragsart | – |
| Beitragsarten | beitragsart, beitragszuordnung, mitgliedschaft | – | – |
| Beiträge | person, mitgliedschaft, teilnahme, beitragszuordnung, kontobuchung | beitragsart | – |
| Rückstände | mitgliedschaft, teilnahme, kontobuchung, bankverbindung, mandat, einzug | person | – |
| Läufe (Mahnlauf, Vorlagen) | mitgliedschaft, teilnahme, kontobuchung, mahnung, mandat, einzug, verein, auswertung (`auswertung:mahnwesen`) | person, bankverbindung | – |
| Mandate | mandat, mitgliedschaft, kontobuchung, einzug | person, bankverbindung | – |
| Einzug | mandat, mitgliedschaft, teilnahme, kontobuchung, einzug, kontakt, verein, auswertung (`einstellungen`) | person, bankverbindung | – |
| Ohne Zahlart | mandat, mitgliedschaft, teilnahme | person | – |
| Ablegen | person, anschrift, mitgliedschaft, teilnahme, verein (legt an: dokument) | – | – |
| Dokumente | dokument, anschrift, teilnahme, verein | person, mitgliedschaft | – |
| Rechnung | person, anschrift, kontakt, teilnahme, bankverbindung, mandat, kontobuchung, einzug, verein | mitgliedschaft | – |
| Geburtstage | person, anschrift, teilnahme, einwilligung, auswertung (`auswertung:geburtstage`, `einstellungen`) | mitgliedschaft | – |
| Auswertungen, Konfigurator | person, anschrift, kontakt, mitgliedschaft, teilnahme, beitragszuordnung, bankverbindung, ehrung, kontobuchung, auswertung | beitragsart | – |
| Prüfprotokoll | person, kontakt, mitgliedschaft, bankverbindung, mandat, verein | – | – |
| Vergleich | keine (nur Zahlen der Übernahme, liegen neben dem Bestand) | – | – |
| Import | keine; schreibt den ganzen Bestand | – | – |
| Vereinsdaten | verein | – | – |
| Einstellungen | auswertung (`einstellungen`) | – | – |
| Datenschutz (Reiter dort) | person, anschrift, kontakt, mitgliedschaft, teilnahme, beitragszuordnung, bankverbindung, mandat, ehrung, kontobuchung, mahnung, dokument, einwilligung, auswertung (`einstellungen`) | beitragsart | ja |
| Benutzer | benutzer, geraet, rechte | – | – |
| Sicherung | **ganzer Bestand** | – | ja, ganz |
| Abgleich, Geräte, Vorschläge | **ganzer Bestand** (entfallen mit P12) | – | ja |
| Meine Daten, Hilfe | keine | – | – |

„Rückstände“, „Mandate“ und „Einzug“ öffnen die Einzelansicht eines Mitglieds nur mit dem Leserecht für „Mitglieder“;
dann gilt zusätzlich deren Zeile. Dasselbe gilt für „Mitglieder“ selbst.

`abteilung` und `beitragssatz` nennt keine Seite. `schluessel` (Schlüsselwechsel) liest nur der Abgleich.

### Was daraus für die Leserechte folgt

1. **Ein Filter nur nach Objektart schützt wenig.** `person`, `mitgliedschaft` und `teilnahme` braucht fast jede Seite,
   `bankverbindung` und `mandat` auch „Dubletten“, „Rechnung“ und „Auswertungen“. Das stützt E8 (zuerst grob).
2. **Gut abtrennbar** sind `einwilligung` (Datenschutz, Geburtstage), `mahnung` (Läufe, Datenschutz), `dokument`
   (Mitglied, Dubletten, Dokumente, Ablegen, Datenschutz) und `ehrung`.
3. **Das Protokoll enthält die Werte aller Arten.** Wer filtert, muss es mitfiltern; sonst stehen dort die Werte, die
   im Bestand fehlen. Von den bleibenden Seiten lesen es nur Mitglied, Datenschutz und Sicherung.
4. **Sicherung und Wiederherstellen brauchen alles** und passen nur zum Verwalter (E10).
5. **Schreiben liest mehr als Anzeigen:** Zusammenführen von Dubletten und Beitragslauf rechnen über fremde Objekte. Mit
   einem gefilterten Bestand würden sie falsch rechnen. Ein Filter muss sich deshalb nach der ganzen Zeile richten, nicht
   nach dem, was man auf der Seite sieht.

## Woher Vorschläge kommen (E4)

Ein Vorschlag (`status: 'vorschlag'`) entsteht heute nur an diesen Stellen:

| Quelle | Stelle | Nach dem Umbau |
|---|---|---|
| Vorgang trifft auf einen geänderten Stand oder verletzt eine Voraussetzung | `src/logic/abgleich/anwenden.ts` | entfällt: „Basis = Kopf“, 409 und Nachladen |
| Offline-Arbeit nach Verlust der Schreibsperre | `src/io/abgleich/vorschlaege.ts` → `anwenden.ts` | entfällt (E3) |
| Austauschdatei eines anderen Geräts | `paketAlsVorschlaegeEinspielen` in `src/logic/abgleich/austausch.ts` | entfällt (E3) |

**Der Import erzeugt keine Vorschläge.** Ein Importmodul liefert über `ImportAus` einen fertigen Bestand, der den alten
ersetzt; in `src/logic/import/` kommt der Status nicht vor. Die offene Frage aus E4 ist damit beantwortet: Die Seite
„Vorschläge“ kann mit P12 (a) entfallen.

Offene Vorschläge gehen schon heute bei der Gründung nicht mit; für die Erstbefüllung (P11) gilt dasselbe.

## Tote und künftig tote Dateien

### Heute

Jede Datei in `src/` ist vom Programm, vom Build oder vom Importmodul aus erreichbar, mit einer Ausnahme:
`src/logic/modell/mandatsreferenz.ts` benutzt nur der eigene Test. Sie gehört zum Anlegen von Mandaten, das noch keine
Oberfläche hat, und **bleibt**. Zu löschen ist heute nichts.

### Kandidaten für P12 (90 Dateien, rund 20 300 Zeilen)

**Erst löschen, wenn G4 bestanden ist und P6 bis P11 grün sind.** 74 Testdateien importieren sie.

| Schritt | Dateien |
|---|---|
| (a) Seiten | `src/ui/seiten/{Abgleich,Geraete,GeraeteCode,ServerAbschnitt,SperreAbschnitt,VereinAbschnitt,Vorschlaege}.tsx`, `src/ui/{MeineAenderungen,SperrLeiste,SperrWarnung,Sperre,VollstandSichern,Wiederbefuellen,abgleichKontext,sperreKontext}.tsx`, `src/ui/{abgleichRechte,sperreAktionen,waechterAnzeige}.ts` |
| (b) Transport im Browser | `src/io/abgleich/`, `src/io/server/`, `src/io/{ausgang,austauschdatei,geraet,geraeteschluessel,schreibsperre,serverAbgleich,serverBenutzer,serverKontakt,serverSitzung,sperre,tresor,vertraute,vollstand,wiederbefuellen,speicherNamen,freigabeNachAnnahme}.ts` |
| (c) Transport-Logik | `src/logic/{abgleich,geraete,echtheit,sperre}/`, `src/logic/rechte/geraeteVerwalten.ts`, `src/logic/speicher/{anmeldegeheimnis,bundText,siegel,vereinsNutzlast,zugangseintrag}.ts` |
| (e) Freigabe | `src/logic/freigabe/`, `src/io/freigabe.ts`, `src/ui/FreigabeWarnung.tsx`, `src/ui/freigabeStatus.ts` |

Der Schritt (d) betrifft nur den Server und ist hier nicht erhoben.

### Nicht blind löschen

| Datei | Warum | Paket |
|---|---|---|
| `src/io/abgleich/aktion.ts` | die Naht: elf bleibende Dateien in `ui/seiten/` und `ui/{aenderung.ts,bestand.tsx}` stellen darüber ihre Aufträge | P6 |
| `src/logic/abgleich/fachvorgang.ts` | Eindeutigkeitsschlüssel und Lesevoraussetzungen je Aktion | P4a, P6 |
| `src/logic/abgleich/anwenden.ts` | Prüfreihenfolge, nächste freie Mitgliedsnummer und Mandatsreferenz | P4a, P6 |
| `src/logic/abgleich/aufzeichnen.ts` | macht aus einer Änderung die Teile des Auftrags | P6 |
| `src/logic/abgleich/seiten.ts` | Seitenrecht je Objektart und Feld | P3a |
| `src/logic/abgleich/schwaerzen.ts` | was beim Schwärzen verschwinden muss | P9 |
| `src/io/arbeiter/`, `src/logic/abgleich/rechnen.ts` | der Rechner im Hintergrund liest auch die Importdatei ein | P11 |
| `src/logic/echtheit/base64url.ts` | auch `src/logic/server/protokoll.ts` benutzt sie | P5 |
| `src/logic/speicher/anwendstand.ts` | importiert `anwenden.ts` und `vorgang.ts`, selbst nicht als Kandidat gezählt | P6 |
| `src/io/freigabeNachAnnahme.ts` | gibt Dokumentdateien erst nach der Bestätigung frei | P8 |
| `src/logic/geraete/frist.ts`, `src/logic/sperre/zeiten.ts` | die Online-Hilfe nennt Zahlen daraus | P12 (a) |

Weitere bleibende Dateien mit Importen aus den Kandidaten, die vorher umzustellen sind: `src/main.tsx`,
`src/ui/{App,benutzerKontext}.tsx`, `src/ui/seiten/{Benutzer,Rechte,MeineDaten,Sicherung,SchwaerzenAbschnitt,Datenschutz,Dokumente}.tsx`,
`src/io/{ablage,fremdaenderung,dokumentablage,dokumentcache,dokumentquelle,einlesen}.ts`.
