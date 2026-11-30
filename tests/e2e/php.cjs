'use strict';
// Starts the real exchange server (server/, PHP) with a temporary SQLite database for the scenarios that talk
// to it, and serves the built page (dist/index.html) from the same origin: the server accepts only requests
// whose Origin is its own host, and the page reaches it at `/api` (the app's default address).
// Without php (or without pdo_sqlite / openssl) `phpStarten` returns undefined and the scenario skips itself.
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const WURZEL = path.resolve(__dirname, '../..');
const EINRICHTUNGSCODE = 'einrichtungscode-fuer-den-test';

function phpDa() {
  try {
    execFileSync('php', [
      '-r',
      'exit(extension_loaded("pdo_sqlite") && extension_loaded("openssl") ? 0 : 1);',
    ]);
    return true;
  } catch {
    return false;
  }
}

const freierPort = () =>
  new Promise((ok, nein) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => ok(p));
    });
    s.on('error', nein);
  });

async function phpStarten() {
  if (!phpDa()) return undefined;
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'bv-e2e-'));
  const hash = execFileSync('php', [
    '-r',
    'echo password_hash($argv[1], PASSWORD_BCRYPT, ["cost" => 4]);',
    EINRICHTUNGSCODE,
  ]).toString();
  const konfig = path.join(ordner, 'config.php');
  fs.writeFileSync(
    konfig,
    `<?php return [
  'datenbank' => ['dsn' => 'sqlite:${path.join(ordner, 'db.sqlite')}', 'benutzer' => null, 'passwort' => null],
  'speicher_pfad' => '${path.join(ordner, 'storage')}',
  'einrichtungscode_hash' => '${hash.replace(/'/g, "\\'")}',
  'grenzen' => [],
];`,
  );
  const umgebung = { ...process.env, BV_KONFIG: konfig };
  execFileSync('php', [path.join(WURZEL, 'server/bin/installieren.php')], { env: umgebung });
  const router = path.join(ordner, 'router.php');
  fs.writeFileSync(
    router,
    `<?php
$pfad = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if ($pfad === '/api' || strpos($pfad, '/api/') === 0) {
    require ${JSON.stringify(path.join(WURZEL, 'server/public/api.php'))};
    return true;
}
if ($pfad === '/' || $pfad === '/index.html') {
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    readfile(${JSON.stringify(path.join(WURZEL, 'dist/index.html'))});
    return true;
}
if ($pfad === '/favicon.ico') {
    http_response_code(204);
    return true;
}
http_response_code(404);
`,
  );
  const port = await freierPort();
  const proc = spawn('php', ['-S', `127.0.0.1:${port}`, router], {
    env: umgebung,
    stdio: 'ignore',
  });
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${url}api/pakete`);
      if (r.status > 0) break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (i === 99) {
      proc.kill();
      throw new Error('php -S did not start');
    }
  }
  return {
    url,
    einrichtungscode: EINRICHTUNGSCODE,
    /** One number from the server's database (for checks that must not go through the app). */
    zahl(sql) {
      return Number(
        execFileSync('php', [
          '-r',
          '$d = new PDO($argv[1]); echo (string) $d->query($argv[2])->fetchColumn();',
          `sqlite:${path.join(ordner, 'db.sqlite')}`,
          sql,
        ]).toString(),
      );
    },
    ende() {
      proc.kill();
      fs.rmSync(ordner, { recursive: true, force: true });
    },
  };
}

module.exports = { phpStarten };
