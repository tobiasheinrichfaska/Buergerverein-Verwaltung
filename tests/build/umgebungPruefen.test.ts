// Static check of the stand-alone environment probe (no PHP needed): it must stay one self-contained,
// access-protected, write-nothing script. `php -l` runs only where PHP is installed.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DATEI = join(__dirname, '../../server/bin/umgebung-pruefen.php');
const quelle = existsSync(DATEI) ? readFileSync(DATEI, 'utf8') : '';

describe('server/bin/umgebung-pruefen.php', () => {
  it('exists', () => {
    expect(existsSync(DATEI)).toBe(true);
  });

  it('refuses to run while the access code is the placeholder', () => {
    expect(quelle).toContain("const ZUGANGSCODE = 'HIER-AENDERN';");
    expect(quelle).toMatch(/ZUGANGSCODE === PLATZHALTER/);
    expect(quelle).toContain('hash_equals(ZUGANGSCODE');
    expect(quelle).toContain('http_response_code(403)');
  });

  it('sends no-cache and noindex headers', () => {
    expect(quelle).toContain('Cache-Control: no-store');
    expect(quelle).toContain('X-Robots-Tag: noindex');
  });

  it('leaks nothing: no phpinfo, no environment, no getcwd', () => {
    expect(quelle).not.toMatch(/phpinfo|getenv|\$_ENV|get_defined_vars|\bgetcwd\b/);
  });

  it('writes only a temp file, never with file_put_contents or into other folders', () => {
    expect(quelle).not.toMatch(/file_put_contents|\bmkdir\b|\brename\b|\bcopy\(|touch\(/);
    expect(quelle).toContain('tempnam(sys_get_temp_dir()');
    expect(quelle).toContain('@unlink($tmp)');
    expect(quelle.match(/\bfopen\(/g)?.length).toBe(1);
  });

  it('is self-contained: no require/include', () => {
    expect(quelle).not.toMatch(/\b(require|include)(_once)?\b/);
  });

  it('sets the __Host- cookie with the required attributes', () => {
    expect(quelle).toContain("'__Host-bvpruefung'");
    expect(quelle).toMatch(/'path' => '\/'/);
    expect(quelle).toMatch(/'secure' => true/);
    expect(quelle).toMatch(/'httponly' => true/);
    expect(quelle).toMatch(/'samesite' => 'Strict'/);
    expect(quelle).not.toMatch(/'domain'/);
  });

  it('passes php -l when PHP is available', (ctx) => {
    const r = spawnSync('php', ['-l', DATEI], { encoding: 'utf8' });
    if (r.error) ctx.skip();
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});
