# Umstieg auf local-vault (Benutzermodus): Ergebnis

Stand 2026-11-22. Entscheidung des Projekts: Weg „a“ – der eigene Schlüsselbund der Verwaltung wird durch den Benutzermodus von
`local-vault` ersetzt, und alles mit dem Datenschlüssel Verschlüsselte liegt als Blobs im Tresor. Im Verein gab es noch keine
Geräte mit Daten: **keine Wanderung** gebaut, der Altcode dafür ist entfernt.

## Was jetzt gilt

- **Ein Tresor je Gerät** (`src/io/tresor.ts`, `createVault`, `mode: 'users'`, Präfix `bvv`, IndexedDB `bvv-vault`). Das
  Präfix ist Teil der verschlüsselten Daten und darf nie geändert werden; es ist kein Wortanfang eines anderen Präfixes der
  Seite (`bv-ablage` ist eine andere Datenbank und beginnt mit `bv-`, nicht `bvv-`). PBKDF2-SHA-256, 600 000 Runden
  (`TRESOR_RUNDEN`); Tests senken nur über `minRounds` des Test-Tresors.
- **Der Datenschlüssel ist nirgends in der App.** `sitzungSchluessel/-Roh/-Setzen`, der CryptoKey-Weg und der Geräteschlüssel
  für Daten sind weg. Die schmale Schnittstelle (`Tresor`): `schreiben`, `lesen`, `lesenText`, `entfernen`, `auflisten`,
  `groessen`; `einrichten`, `anmelden`, `benutzerHinzufuegen`, `passphraseAendern`; `schliessen`, `vernichten`.
- **Blobnamen** (alle von `isBlobName` erlaubt, unverändert zu früher): `bestand` (Kopf), `bestand:b:<uuid>` (Blöcke),
  `datei:<sha256>`, `ausgang:liste`, `abgleich:verein`. Der Tresor schneidet jeden Blob in Blöcke (2 MiB) mit eigener
  Beglaubigung; die Prüfsummen der Bestandsblöcke (`blockPruefsumme`) bleiben zusätzlich.
- **Weg des Bestands:** Blöcke zuerst, dann der Kopf (= Übernahme), danach werden überholte Blöcke entfernt. Der Klartext-Index
  `bestand-bloecke` entfällt (der Tresor listet die Blöcke), ebenso `dateien-index` (Größen aus `listBytesInfo`).
- **`Kasten` bleibt** für Unverschlüsseltes (Zähler, Gerätebuchführung, Benutzerliste, Serveranmeldung, `echtheit:*`), trägt
  aber den Tresor (`Kasten.tresor`, `idbKasten()` → `standardTresor()`), damit die ~300 Aufrufstellen unverändert bleiben und
  Tests je Kasten einen eigenen Tresor haben.
- **Schreibschutz** (zweiter Tab): `schreibsperre.ts` (aus `ablage.ts` herausgelöst, dort wieder ausgeführt). Der Tresor lehnt
  *jedes* Schreiben und Entfernen ab, solange der Tab nur liest (`NurLesenFehler`); der Schreibmodus der Serversperre
  (`serverLesemodus`) bleibt wie er war (Felder und Aktionen prüfen).
- **Anmeldung:** lokale Benutzerverwaltung (Hash, Sperrzeiten) bleibt; danach öffnet `tresor.anmelden` mit derselben
  Passphrase. Wiederherstellung der Reihenfolge „Ring entscheidet“ bei unterbrochenem Passphrasenwechsel bleibt.
- **Neuer Benutzer:** `addUser` braucht die Passphrase des Anlegenden (der Tresor gibt den Datenschlüssel nicht heraus). Die
  Seite „Benutzer“ hat dafür das Feld „Deine eigene Passphrase“ (wird nicht aufbewahrt).
- **Wipe** (Frist-Ablauf, Sperre durch den Verein): `datenBeiSperreLoeschen` ruft `tresor.vernichten()` (= `startAnew`:
  alle Blobs und der Ring weg), danach nur noch Benutzerliste, Vertraute, Marken. Gerätekennung und Geräteschlüssel der
  Echtheit bleiben. `wiederbefuellen` richtet danach den Ring neu ein (`einrichten`).
- **Serverübergabe unverändert:** Format `bv-bund:1` / `bv-verein-zugang:1` jetzt in `logic/speicher/zugangseintrag.ts`
  (reine Funktionen `eintragErzeugen/-Oeffnen/-Pruefen`), `bundText.ts`, `vereinsNutzlast.ts`. Das Vereinsschlüssel-Material
  (`paket.ts`, Epochen, `siegel.ts` = frühere `logic/speicher/tresor.ts`) ist ein anderer Schlüssel und blieb unberührt.
- **Entfernt:** `src/io/schluesselbund.ts`, `src/io/sitzungsschluessel.ts`, der lokale Ring (`Bund`, `bundLesen`, …),
  `bundEinrichten`-Umschlüsselung, `PLATZ_UMGESCHLUESSELT`, `umschluesselnFortsetzen`, `lesekandidaten`/`schreibschluessel`,
  `bestandUmschluesseln`, `dateienUmschluesseln`, der Geräteschlüssel (AES) und das Lesen von `bv-stand:1` im Speicherpfad.
  Die Rückfallstrecke „Vollstand ohne Verein mit dem Datenschlüssel“ in `VollstandSichern.tsx` ist weg (der Datenschlüssel ist
  nicht mehr greifbar; ohne Verein meldet die Seite, dass erst ein Verein gegründet oder gekoppelt werden muss).

## Wohin Regeln und Tests gewandert sind

| Regel | Test jetzt |
|---|---|
| unlesbarer Bestand wird nicht überschrieben; Kopf/Block/Prüfsumme | `tests/io/ablage.test.ts`, `ablage-segmente.test.ts`, `ablage-anwend.test.ts` |
| Daten nur nach Anmeldung, Schreiben ohne Anmeldung verweigert, gefälschter Ringeintrag, Passphrasenwechsel, zweiter Eintrag, Mindestlänge in Zeichen | `tests/io/tresor.test.ts` (ersetzt `schluesselbund.test.ts`) |
| Format des Server-Eintrags | `tests/logic/speicher/zugangseintrag.test.ts`, `vereinsNutzlast.test.ts`, `anmeldegeheimnis.test.ts` |
| Schreibschutz inkl. Tresor | `tests/io/schreibsperre.test.ts` |
| Frist-Wipe, Sperre, Wiederbefüllen (echter PHP-Server) | `geraet*.test.ts`, `serverKontakt.test.ts`, `wiederbefuellen.integration.test.ts`, `abgleich/*` |
| Dokumente ≤ 10 MB, getauschte/beschädigte Stücke, Größen | `tests/io/dokumentablage.test.ts`, `dokumentcache.test.ts` |
| Ausgang, Vereinsschlüssel | `tests/io/ausgang.test.ts`, `abgleich/*` |
| im Speicher nichts lesbar, Tresor ohne Schlüsselzugriff | `tests/io/tresor.test.ts` (Schnittstelle), `local-vault-anschluss.test.ts` |
| Ende der Sitzung beendet den Worker | `tests/io/arbeiter/rechner.test.ts` |

Ersatzlos entfallen nur Migrationsregeln (Umschlüsseln eines Bestands aus dem Geräteschlüssel, Wiederaufnahme einer
unterbrochenen Umschlüsselung, Lesen/Umwandeln von `bv-stand:1`, „der Geräteschlüssel ist nicht auslesbar“ – das gilt jetzt
im Tresor und wird dort geprüft).

## Was local-vault fehlte (Stand 2026-11-22, Nachtrag: gelöst mit `a0aee2a`)

1. ~~Kein `close()` ohne Seitenneuladen.~~ **Gelöst:** `Tresor.schliessen()` ruft `vault.close()` (Promise; Rückrufe
   zuerst und sofort, der Tresor sperrt sofort, Ausstehendes wird vorher gespeichert; `anmelden` und die Blob-Aufrufe warten
   darauf). Mit `ringNeuLesen` wird danach der Ring neu gelesen (Änderung der Benutzer in einem anderen Fenster).
2. ~~`slots` darf nicht leer sein.~~ **Gelöst:** `slots: []`, der Platzhalter ist weg.
3. **`addUser` braucht die Passphrase des Anlegenden.** Unverändert (siehe oben).
4. ~~Blöcke eines unterbrochenen Schreibens ohne Kopf bleiben unsichtbar.~~ **Gelöst:** `sweepBlobs()` läuft im Hintergrund nach
   jedem erfolgreichen Login und nach dem Einrichten (best effort, ein Fehler stört nie die Anmeldung; `Tresor.aufgeraeumt()` für
   Tests).
5. **`removeUser` dreht den Datenschlüssel nicht** (bekannt); die Verwaltung nutzt es nicht.
6. Nur im Speicher und in Chromium geprüft, nicht auf Safari/iPad.
7. ~~Ein Löschen in einem Tab schließt den Tresor anderer Tabs nicht.~~ **Gelöst:** `onExternalChange` →
   `src/io/fremdaenderung.ts` → `BenutzerAnbieter`: bei `startAnew` schließt das Fenster den Tresor, beendet die Sitzung und zeigt
   nur noch „Die Daten dieses Geräts wurden in einem anderen Fenster gelöscht – bitte neu laden.“ mit dem Knopf „Neu laden“
   (kein automatisches Neuladen, keine Schleife); bei `keys` schließt es, liest den Ring neu, zeigt „Benutzer wurden in einem
   anderen Fenster geändert – bitte neu anmelden.“ über der Anmeldung. Das eigene Ereignis kommt nicht zurück (getestet: eigenes
   `vernichten()` löst nichts aus). Einschränkung: ohne `BroadcastChannel` (alte Browser) kein Hinweis.

## Ergebnis der Anpassung (2026-11-22)

local-vault auf `a0aee2a` angehoben; `tresor.ts` (Platzhalter weg, `close()`, Sweep, `beiFremderAenderung`), neu
`io/fremdaenderung.ts`, `benutzerKontext.tsx` (Reaktion). Tests: `tresor.test.ts` (+8), `fremdaenderung.test.ts` (4),
`tests/ui/fremdaenderungVerdrahtung.test.ts` (4), E2E `18-zwei-fenster.cjs`; Handtest MT-04-06.
