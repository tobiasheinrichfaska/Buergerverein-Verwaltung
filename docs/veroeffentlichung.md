# Veröffentlichung von „test“ und „main“ (geplant, noch nicht gebaut)

Stand 28.11.2026. Ziel: Beide Zweige werden automatisch veröffentlicht, `test` an eine Testadresse, `main` an die
echte Adresse. Die Zweigregel selbst steht in `CLAUDE.md` unter „Branches“.

## Ablauf, wie geplant

1. Push auf `test` oder `main`.
2. Die Prüfungen laufen (Typen, Lint, Format, Unit-Tests, Build).
3. Nur wenn sie grün sind, wird genau das gebaute Ergebnis hochgeladen.

Getrennt für beide Ziele: Adresse, Zugangsdaten, Datenbank des Vereinsservers. Die Testadresse zeigt nur erfundene
Daten.

## Vorher zu klären

- **Ziele:** Wo liegen Testadresse und echte Adresse? Die Seite ist eine HTML-Datei, der Vereinsserver braucht
  PHP und MySQL.
- **Zugangsdaten:** nur als Geheimnisse des Hosting-Dienstes bzw. von GitHub, nie im Repo. Der Schritt mit den
  Zugangsdaten führt keinen Code der App aus.
- **Freigabe für `main`:** Automatisch heißt, dass jeder Merge nach `main` sofort bei den Nutzern ankommt. Der Merge
  ist dann die Freigabe.
- **Vereinsserver:** Änderungen am Server und an der Datenbank brauchen eine eigene Regel (Reihenfolge, Sicherung,
  Rückweg).
- **Test der Zweigregel:** „bestanden“ verlangt das Ausprobieren an der Testadresse; die gibt es erst mit diesem Plan.

## Freigabeschlüssel

`npm run release:pruefen` schlägt fehl, solange noch der Platzhalter-Schlüssel in `public/sw.js` oder `src/logic/freigabe/schluessel.ts` steht; vor jeder Veröffentlichung ausführen (läuft nicht in `npm test` oder `npm run build`).

### Schlüssel erzeugen und aufbewahren

Das Werkzeug `scripts/freigabe-schluessel.mjs` erzeugt das Schlüsselpaar (ECDSA P-256) und legt den privaten Teil nur verschlüsselt ab (PBKDF2-SHA-256 mit mindestens 600 000 Runden, AES-256-GCM; Format `bv-freigabeschluessel:1`).

- **Erzeugen:** `npm run freigabe:schluessel -- neu <datei>`. Die Passphrase kommt aus der Umgebungsvariable `FREIGABE_PASSPHRASE` oder wird verdeckt abgefragt (mindestens 16 Zeichen, bei der Abfrage zweimal). Die Datei darf nicht im Git-Arbeitsverzeichnis dieses Repos liegen (sonst Abbruch; nur mit `--auch-im-repo` erzwingbar). Ausgegeben wird nur der öffentliche Teil (`x`, `y`) mit den zwei Stellen, an die er gehört: `public/sw.js` und `src/logic/freigabe/schluessel.ts`; dort außerdem `FREIGABE_PLATZHALTER = false` setzen. Danach `npm run release:pruefen`.
- **Öffentlichen Teil anzeigen:** `npm run freigabe:schluessel -- oeffentlich <datei>` (ohne Passphrase).
- **Prüfen und Wiederherstellung:** `npm run freigabe:schluessel -- pruefen <datei>` entschlüsselt die Datei, signiert und prüft eine Testnachricht und gibt nur `ok` aus. Das ist auch die Probe nach dem Zurückspielen einer Sicherung.
- **Wo die Datei liegen darf:** Weil sie verschlüsselt ist, darf sie im privaten Begleit-Repo liegen (nie in diesem Repo). Die Passphrase steht nur in einem Passwortmanager, nie in einem Repo, einer Umgebung der CI oder einer Nachricht. Eine zweite Sicherung der Datei gehört auf einen Stick, der offline aufbewahrt wird.
- **Schlüssel verloren:** Ohne die Datei oder ohne Passphrase kann niemand mehr eine Freigabe signieren. Dann muss ein neuer Schlüssel erzeugt werden, und jede installierte App braucht den neuen öffentlichen Schlüssel, bevor die nächste Freigabe sie erreicht: Das geht nur über eine App-Version, die noch mit dem alten Schlüssel signiert wurde, sonst nur durch Neuinstallation. Deshalb die Sicherung ernst nehmen.
