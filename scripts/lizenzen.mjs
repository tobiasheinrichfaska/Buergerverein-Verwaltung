// Writes src/daten/lizenzen.txt and THIRD-PARTY-NOTICES.md (same data): the licence texts of the libraries the built page contains (runtime
// dependencies, recursively, from node_modules). The page shows the file under „Hilfe“ — the licences
// (MIT of React and others) demand their notice in every copy. Run after `npm ci`: `npm run lizenzen`.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const wurzel = fileURLToPath(new URL('..', import.meta.url));
const lesen = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** Collects the runtime dependencies (recursively) from node_modules of `basis`. IO only. */
export function sammeln(basis) {
  const eigene = lesen(join(basis, 'package.json'));
  const gefunden = new Map();
  const suchen = (name) => {
    if (gefunden.has(name)) return;
    const ordner = join(basis, 'node_modules', name);
    if (!existsSync(join(ordner, 'package.json'))) return;
    const info = lesen(join(ordner, 'package.json'));
    const datei = readdirSync(ordner).find((f) => /^(licen[cs]e|copying)(\..*)?$/i.test(f));
    gefunden.set(name, {
      version: info.version,
      lizenz: typeof info.license === 'string' ? info.license : '',
      text: datei
        ? readFileSync(join(ordner, datei), 'utf8').trim()
        : '(kein Lizenztext in der Bibliothek)',
    });
    for (const n of Object.keys({ ...info.dependencies, ...info.peerDependencies })) suchen(n);
  };
  for (const n of Object.keys(eigene.dependencies ?? {})) suchen(n);
  return gefunden;
}

const sortiert = (gefunden) => [...gefunden].sort((a, b) => a[0].localeCompare(b[0]));
const lizenzName = (d) => d.lizenz || 'Lizenz laut Text';

/** Pure: content of src/daten/lizenzen.txt. */
export function formatiereTxt(gefunden) {
  const teile = ['Bibliotheken von Dritten in dieser Seite', ''];
  for (const [name, d] of sortiert(gefunden)) {
    teile.push(`== ${name} ${d.version} (${lizenzName(d)}) ==`, '', d.text, '');
  }
  return teile.join('\n');
}

/** Pure: content of THIRD-PARTY-NOTICES.md. */
export function formatiereMd(gefunden) {
  const teile = [
    '# Hinweise zu Bibliotheken von Dritten',
    '',
    'Die ausgelieferte Seite enthält die folgenden Bibliotheken. Ihre Lizenztexte stehen hier, weil die Lizenzen verlangen, dass sie mit Kopien weitergegeben werden.',
    '',
  ];
  for (const [name, d] of sortiert(gefunden)) {
    teile.push(`## ${name} ${d.version} (${lizenzName(d)})`, '', '```', d.text, '```', '');
  }
  return teile.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const gefunden = sammeln(wurzel);
  writeFileSync(join(wurzel, 'src/daten/lizenzen.txt'), formatiereTxt(gefunden));
  writeFileSync(join(wurzel, 'THIRD-PARTY-NOTICES.md'), formatiereMd(gefunden));
  console.log(`${gefunden.size} Bibliotheken: ${[...gefunden.keys()].join(', ')}`);
}
