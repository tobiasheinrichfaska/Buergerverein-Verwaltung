# Paket „anmeldung“: persönliche Anmeldung auf dem Gerät

Stand 19.11.2026. Lokale Benutzer auf dem Gerät, bis der Server sie ablöst.

## Gebaut

- `src/logic/benutzer/hash.ts`: `hashErzeugen` / `hashPruefen`, PBKDF2-SHA-256, 210 000 Runden, 16 Byte
  Salt, Vergleich in konstanter Zeit. Gespeichert wird `pbkdf2-sha256$<Runden>$<Salt>$<Hash>`; die Runden
  stehen im Wert, sie lassen sich später erhöhen.
- `src/logic/benutzer/regeln.ts`: Passphrase mindestens 10 Zeichen; Kennung 2–32 Zeichen; Sperre ab dem
  5. Fehlversuch in Folge: 30 s, jeder weitere verdoppelt, höchstens 1 Stunde (`wartezeitMs`,
  `sperreRestMs` aus Zeitstempeln); Leerlauf 15 Minuten (`leerlaufErreicht`).
- `src/logic/benutzer/benutzer.ts`: `einrichten` (nur solange es keinen Benutzer gibt), `anlegen` (nur durch
  einen angemeldeten Benutzer), `anmelden` (zählt Fehlversuche, sperrt; unbekannte Kennung und falsche
  Passphrase sehen gleich aus), `passphraseAendern` (alte Passphrase nötig).
- `src/io/benutzerspeicher.ts`: `benutzerLaden` / `benutzerSpeichern` über `Kasten`, eigener Schlüssel
  `benutzer`; der Bestand-Schlüssel wird nicht angefasst. Nicht lesbarer Inhalt wirft
  `BenutzerSpeicherFehler` und wird nicht überschrieben.
- `src/ui/benutzerKontext.tsx`: `BenutzerAnbieter` und `useBenutzer()` mit `benutzer`, `anzeigename`,
  `benutzerliste`, `geladen`, `ladefehler`, `einrichtungNoetig`, `anmelden`, `abmelden`, `anlegen`,
  `passphraseAendern`. Abmeldung nach 15 Minuten ohne Eingabe (Zeiger, Taste, Rad, Touch; Prüfung alle 5 s).
- `src/ui/seiten/Anmeldung.tsx`: `Anmeldung` (Einrichtung / Anmelden / Abmelden) und `NurAngemeldet`
  (zeigt die Kinder nur nach Anmeldung, sonst den Anmeldebildschirm).
- `src/ui/seiten/Benutzer.tsx`: Liste, Benutzer anlegen, eigene Passphrase ändern, Abmelden.
- Tests: `tests/logic/benutzer/*.test.ts`, `tests/io/benutzerspeicher.test.ts`; manuell
  `manual_tests/04_anmeldung.md`.

Keine Passphrase wird im Klartext gespeichert oder protokolliert; die Oberfläche leert die Felder nach
jedem Versuch.

## Integration (wenige Zeilen, danach durch die Integration zu machen)

1. In `src/main.tsx` (oder dort, wo `BestandAnbieter` eingehängt ist) den Benutzer-Anbieter **um** den
   Bestand-Anbieter legen und den Zugang sperren, bis angemeldet ist:

   ```tsx
   <BenutzerAnbieter>
     <NurAngemeldet>
       <BestandAnbieter>
         <App />
       </BestandAnbieter>
     </NurAngemeldet>
   </BenutzerAnbieter>
   ```

   Dann wird der Bestand erst nach der Anmeldung gelesen, und bei der automatischen Abmeldung verschwindet
   die ganze Oberfläche. (Offen: der Bestand-Anbieter wird bei Abmeldung ausgehängt und beim Anmelden neu
   geladen; ungespeicherte Eingaben in Formularen gehen dabei verloren. Falls das stört, `NurAngemeldet`
   nur um `<App />` legen und den Bestand-Anbieter darüber lassen, dann ist der Bestand im Speicher aber
   auch ohne Anmeldung geladen.)
2. In `src/ui/seiten/MitgliedDetail.tsx` die Konstante `BENUTZER = 'lokal'` (Zeile 38) entfernen und in der
   Komponente `const { benutzer: BENUTZER } = useBenutzer();` bzw. besser `const benutzer = useBenutzer().benutzer ?? ''`
   verwenden; dann `urheber()` (`von: benutzer`) und `darf(benutzer, 'feld-aendern', …)` damit versorgen.
   Unter `NurAngemeldet` ist `benutzer` immer gesetzt. `darf` in `src/logic/modell/bestand.ts` bleibt
   unverändert (antwortet immer ja).
3. Die Seite „Benutzer“ in `BAUM` und `App.tsx` eintragen (siehe unten).

## Registrierung der Seite

Seite `Benutzer` (`src/ui/seiten/Benutzer.tsx`, Export `Benutzer`) im Bereich „Einstellungen“ (oder wo der
Baum Platz hat) in `src/logic/navigation/baum.ts` und in `src/ui/App.tsx` eintragen. Die Anmeldung selbst ist
keine Seite des Rads, sondern die Schranke `NurAngemeldet` um die App; „Abmelden“ steht auf der Seite
„Benutzer“.

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/benutzer/`, `src/io/benutzerspeicher.ts` | Local users until the server takes over: `hash.ts` PBKDF2-SHA-256 (210 000 rounds, salt, constant-time compare), `regeln.ts` (passphrase ≥ 10, lockout from the 5th failure 30 s doubling up to 1 h, idle 15 min), `benutzer.ts` (`einrichten`, `anlegen`, `anmelden`, `passphraseAendern`); stored in IndexedDB under key `benutzer` |
| `src/ui/benutzerKontext.tsx`, `src/ui/seiten/{Anmeldung,Benutzer}.tsx` | `BenutzerAnbieter` + `useBenutzer()`, idle logout; login/setup screen with `NurAngemeldet`; users page |

## Offene Punkte

- Lokale Benutzer sind **kein** Schutz gegen jemanden mit Zugriff auf das Gerät und die Browserdaten: der
  Bestand ist mit dem Geräteschlüssel verschlüsselt, nicht mit der Passphrase. Das ist erst mit dem Server
  (und einer Passphrase-gebundenen Sperre, siehe `tresor.ts`) sinnvoll lösbar.
- Die Fehlversuch-Sperre wird mit der Uhr des Geräts berechnet und lässt sich dort umgehen
  (Browserdaten ändern); der Server-Abgleich später ist maßgeblich.
- Kein Zurücksetzen vergessener Passphrasen und keine Benutzer-Sperrung/-Löschung; Benutzer sind nur
  anlegbar. Passt zum Plan (Rechte später), muss aber vor dem Server-Betrieb entschieden werden.
- Die Passphrase eines anderen Benutzers kann nur dieser selbst ändern.
- Kein Test der React-Teile (keine DOM-die private Testumgebung im Projekt); Leerlauf-Logik ist in `regeln.ts` getestet.
