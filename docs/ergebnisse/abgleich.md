# Ergebnis: Paket „abgleich“

## Registrierung der Seite

- `src/ui/seiten/Vorschlaege.tsx` exportiert `Vorschlaege`, `src/ui/seiten/Abgleich.tsx` exportiert `Abgleich`;
  beide in `App.tsx` an passenden Blättern des Baums (`baum.ts`) einhängen (Vorschlag: Bereich
  „Übernahme“, Blätter „Vorschläge“ und „Abgleich“).

## Zeilen für die CLAUDE.md-Tabelle

| `src/logic/abgleich/` | Exchange file without a server: `austausch.ts` (`aenderungenExportieren`, `austauschLesen`, `paketAlsVorschlaegeEinspielen`, format `bv-austausch:1`, SHA-256 checksum), `verschluesselung.ts` (PBKDF2 → AES-GCM, `bv-austausch-verschluesselt:1`), `vorschlaege.ts` (readable list of open proposals) |
| `src/ui/seiten/Vorschlaege.tsx`, `Abgleich.tsx`, `src/io/austauschdatei.ts` | Pages „Vorschläge“ (before / now / proposed, proposed list editable, take / refuse) and „Abgleich“ (export, read file with passphrase); file download / read |

## Offene Punkte

- Die Marke „seit dem letzten Export“ liegt im `localStorage` des Browsers (Annehmlichkeit, nicht
  verlässlich); der Export ohne Marke nimmt alle eigenen Änderungen.
- Benutzer (`lokal`) und Gerätename sind noch Platzhalter bis zu persönlichen Anmeldungen.
- Der Austausch kennt nur Änderungen mit Quelle `app`; Neuanlagen von Objekten reisen als Definition
  (Kennung, Art, Bezug) mit, ihre Werte als Änderungen.
- Beim Einspielen wird der Einspielende in `grund` des Vorschlags vermerkt (das Datenmodell hat kein
  eigenes Feld dafür).
