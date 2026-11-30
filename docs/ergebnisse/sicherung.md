# Ergebnis: Paket „sicherung“

## Registrierung der Seite

In `src/ui/App.tsx` die Seiten-IDs `sicherung` (Sicherung), `pruefprotokoll` (Pruefprotokoll) und
`vergleich` (Vergleich) auf die Komponenten aus `src/ui/seiten/` abbilden; in `baum.ts` jeweils
`geplant: true` entfernen.

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/speicher/sicherung.ts` | Sicherungsdatei `bv-sicherung:1`: Bestand mit Passphrase (PBKDF2-SHA-256 600 000 Runden, AES-GCM) verschlüsseln/entschlüsseln, Eckdaten, Dateiname, Stärkehinweis |
| `src/ui/seiten/Sicherung.tsx`, `Pruefprotokoll.tsx`, `Vergleich.tsx` | Sicherung speichern/einspielen · Prüfprotokoll nach Art mit Suche · Vergleichszahlen als Tabelle und Text |
| `src/ui/vergleichBeschriftung.ts` | Beschriftungen der Vergleichszahlen |

## Offene Punkte

- Die Sicherung enthält nur den Bestand (`bv-stand:1`), keine Dokumente-Dateien.
- Passphrase vergessen = Sicherung unlesbar (gewollt).
- Seiten sind nicht mit Navigation verbunden (Integration).
