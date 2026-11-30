// Static check of the server's SQL. The server runs PDO without emulated prepares: MySQL then refuses a
// named placeholder that appears twice in one statement (HY093). SQLite accepts it, so the PHP tests cannot
// see this; the sources are scanned instead (no PHP needed).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const QUELLEN = join(__dirname, '../../server/src');

/**
 * The string literals of a PHP source; literals joined by `.` (also across a variable) count as one.
 * Comments are skipped (their apostrophes are no strings). No heredocs.
 */
function texte(php: string): string[] {
  const muster =
    /\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"/g;
  const alle: string[] = [];
  let ende = -1;
  for (const m of php.matchAll(muster)) {
    const t = m[0];
    if (t[0] !== "'" && t[0] !== '"') continue;
    const dazwischen = ende < 0 ? '' : php.slice(ende, m.index).trim();
    const verkettet = /^\.(?:[^,;()[\]]*\.)?$/.test(dazwischen);
    if (verkettet) alle[alle.length - 1] += t.slice(1, -1);
    else alle.push(t.slice(1, -1));
    ende = m.index + t.length;
  }
  return alle;
}

const istSql = (t: string) => /^\s*(SELECT|INSERT|UPDATE|DELETE)\b/.test(t);

function doppelte(sql: string): string[] {
  const namen = [...sql.matchAll(/(?<![:\w]):([a-z_]\w*)/gi)].map((m) => m[1] as string);
  return [...new Set(namen.filter((n, i) => namen.indexOf(n) !== i))];
}

describe('SQL of the server', () => {
  it('the scan sees a doubled placeholder, also in joined literals, and not one in a comment', () => {
    const php = `// the holder's lock
      $a = 'INSERT INTO t (a, b) VALUES (:s, :s)';
      $b = "SELECT x FROM t WHERE a = :n " . $mehr . " OR b = :n";
      $c->execute([':s' => 1, ':n' => 2]);`;
    expect(texte(php).filter(istSql).flatMap(doppelte)).toEqual(['s', 'n']);
  });

  it('no statement uses a named placeholder twice', () => {
    let geprueft = 0;
    const funde: string[] = [];
    for (const datei of readdirSync(QUELLEN).filter((d) => d.endsWith('.php')))
      for (const sql of texte(readFileSync(join(QUELLEN, datei), 'utf8')).filter(istSql)) {
        geprueft++;
        for (const n of doppelte(sql)) funde.push(`${datei}: :${n} in „${sql}“`);
      }
    expect(geprueft).toBeGreaterThan(30);
    expect(funde).toEqual([]);
  });
});
