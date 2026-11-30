# Ergebnis Paket J: Gerätesperre und Geräteübersicht

Clientseitig, ohne Server. Die „Serverzeit“ ist die abstrakte Schnittstelle `ServerZeit`
(`src/logic/geraete/frist.ts`); Tests rechnen mit festen Zeiten.

## Registrierung der Seite

- `src/logic/navigation/baum.ts`: Seite „Geräte“ eintragen (Vorschlag: Bereich Verwaltung/Einstellungen).
- `src/ui/App.tsx`: Seite `Geraete` aus `src/ui/seiten/Geraete.tsx` einhängen (nutzt `idbKasten()` selbst, kein `useBestand`).
- Einbindung der Sperre (nicht gemacht):
  1. Beim Start: `geraetekennung`, `letzterKontakt`, `letzteNutzung`, `gesperrtVomServer` (`src/io/geraet.ts`) lesen,
     dann `fristStand(kontakt, serverJetzt, Date.now(), nutzung, { gesperrtVomServer })`.
     `serverJetzt` = letzte bekannte Serverzeit plus seit dem Kontakt vergangene Gerätezeit; mit Server `ServerZeit.jetzt()`.
  2. `art === 'gesperrt'`: statt der App nur `<Sperre stand onVerbinden />` zeigen (keine Daten sichtbar).
     `art === 'warnung'`: `<SperrWarnung stand />` oberhalb der Seiten.
  3. Bei jedem Start/Minutentakt `nutzungVermerken(kasten, Date.now())`; nach erfolgreichem Serverkontakt
     `kontaktVermerken(kasten, serverZeit)` und `serverSperreVermerken(kasten, false)` bei Entsperrung.
  4. Meldet der Server „gesperrt“: `datenBeiSperreLoeschen(kasten)` aufrufen und im `BestandAnbieter` den Bestand
     auf den Beispielverein zurücksetzen bzw. gar nichts zeigen (die Funktion löscht nur den gespeicherten
     Bestand mit `bestandVerwerfen`, nicht den Zustand im Speicher).

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/geraete/{frist,uebersicht}.ts` | Device lock (day 7 warning, day 10 lock, clock set back = lock, server block) and device overview (sort longest offline first, highlight, lock/unlock log) |
| `src/io/geraet.ts` | Device id, last use/contact in the store under own keys `geraet:*`, `datenBeiSperreLoeschen` (stock only) |
| `src/ui/seiten/Geraete.tsx`, `src/ui/Sperre.tsx`, `src/ui/SperrWarnung.tsx` | Device page, lock screen, warning bar (not yet wired) |

## Offene Punkte

- Annahme: Tage = abgerundete ganze 24-Stunden-Tage seit dem letzten Kontakt; „noch nie Kontakt“ = gesperrt.
  Der Beispielverein ohne Server darf nicht gesperrt werden: die Integration muss die Sperre erst ab einer
  Serveranmeldung einschalten.
- Zeiten in der Geräteliste sind lokale ISO-Zeiten (`jetzt()`), Fristen rechnen in Millisekunden.
- Die Geräteliste in der UI ist lokal (nur dieses Gerät plus von Hand eingetragene); „Alle Geräte eines Benutzers
  sperren“ (`benutzerSperren`) ist als Logik da, aber noch nicht in der UI.
- Der Benutzer fürs Protokoll wird eingetippt, bis es persönliche Anmeldung gibt.
- Echter Server: Sperre wirkt nur dort (Abgleich verweigern, Änderungen nicht annehmen) – nicht Teil dieses Pakets.
