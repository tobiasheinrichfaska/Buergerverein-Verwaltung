// Release gate: fails while the placeholder release-signing public key is still in the code.
// Not part of `npm test` or `npm run build`; run it by hand with `npm run release:pruefen`.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PLATZHALTER_X = 'AMnq9xxey8rxMytSnJjYQOOJ94yw5e5yBsEJbYzP15Y';

/** Pure check of one file's text; returns the list of problems (empty = fine). */
export function pruefeSchluesselText(text) {
  const probleme = [];
  if (text.includes(PLATZHALTER_X)) probleme.push('enthält den Platzhalter-Schlüssel');
  if (/\bx:\s*['"]x['"]/.test(text)) probleme.push('enthält den Schlüsselwert „x“');
  if (/FREIGABE_PLATZHALTER\s*=\s*true/.test(text))
    probleme.push('hat FREIGABE_PLATZHALTER = true');
  return probleme;
}

/** Checks all files ({ pfad: text }); ok only if none has a problem. */
export function pruefeRelease(dateien) {
  const meldungen = [];
  for (const [pfad, text] of Object.entries(dateien))
    for (const p of pruefeSchluesselText(text)) meldungen.push(`${pfad} ${p}.`);
  return { ok: meldungen.length === 0, meldungen };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pfade = ['public/sw.js', 'src/logic/freigabe/schluessel.ts'];
  const r = pruefeRelease(Object.fromEntries(pfade.map((p) => [p, readFileSync(p, 'utf8')])));
  if (r.ok) console.log('Release-Prüfung bestanden: kein Platzhalter-Schlüssel mehr.');
  else {
    console.error('Release-Prüfung fehlgeschlagen:');
    for (const m of r.meldungen) console.error(`- ${m}`);
    console.error(
      'Schlüssel erzeugen mit `npm run freigabe:schluessel -- neu <datei>`, den öffentlichen Teil (ECDSA P-256) in public/sw.js und src/logic/freigabe/schluessel.ts eintragen; siehe docs/veroeffentlichung.md.',
    );
  }
  process.exit(r.ok ? 0 : 1);
}
