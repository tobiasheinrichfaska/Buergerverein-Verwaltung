'use strict';
// Redaction (Art. 17) with two users against the REAL exchange server (php -S with a temporary SQLite
// database; skipped when php is missing). Two browser contexts: A (anna, founder) and B (berta, a second
// user with the right „Datenschutz“ and her own device). A makes a member, creates berta, gives her the
// right, couples her device; A redacts the member and sends the deletion order; B checks and confirms it;
// the server then holds a redacted copy of the packages (the old ones are listed as removed) and both
// devices show the member without name.
// Usage: NODE_PATH=$(npm root -g) node tests/e2e/17-schwaerzen.cjs
const fs = require('node:fs');
const path = require('node:path');
const { phpStarten } = require('./php.cjs');
const { UEBERSPRUNGEN } = require('./zusammenfassung.cjs');

const DIST = path.resolve(__dirname, '../../dist/index.html');
const BERTA = { kennung: 'berta', name: 'Berta Beispiel', pass: 'berta-passphrase-2' };

(async () => {
  if (!fs.existsSync(DIST)) {
    console.error(`dist/index.html fehlt – zuerst "npm run build" ausführen (${DIST}).`);
    process.exit(2);
  }
  let server;
  try {
    server = await phpStarten();
  } catch (e) {
    console.error(`PHP-Server nicht startbar: ${e && e.message}`);
    process.exit(2);
  }
  if (!server) {
    console.log(
      '\n== 17 Schwärzen mit zwei Benutzern\n  ÜBERSPR. php (mit pdo_sqlite und openssl) ist nicht vorhanden',
    );
    process.exit(UEBERSPRUNGEN);
  }
  process.env.BV_URL = server.url;
  const h = require('./hilfen.cjs');
  try {
    await h.szenario(
      '17 Schwärzen mit zwei Benutzern (echter PHP-Server)',
      async ({ p: pA, ctx, browser, t }) => {
        const ohneWorker = async (c) => {
          await c.route('**/sw.js', (r) =>
            r.fulfill({
              status: 200,
              contentType: 'application/javascript',
              body: '// kein Worker',
            }),
          );
          await c.route('**/freigabe.json', (r) =>
            r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
          );
        };
        await ohneWorker(ctx);
        pA.on('dialog', (d) => void d.accept());
        const ctxB = await browser.newContext({ viewport: h.VIEWPORT, acceptDownloads: true });
        await ohneWorker(ctxB);
        const pB = await ctxB.newPage();
        pB.on('pageerror', (e) => t.seitenFehler.push(`B pageerror: ${e}`));
        pB.on('console', (m) => {
          if (m.type() === 'error' && !/status of 403/.test(m.text()) && !h.erwarteterNetzfehler(m))
            t.seitenFehler.push(`B console.error: ${m.text()}`);
        });
        pB.on('dialog', (d) => void d.accept());

        const zuGeraete = (p) => h.geheZu(p, 'Geräte · Geräte', 'Geräte');
        const status = (p) => p.locator('[data-testid=abgleich-status]');
        const abgleichen = async (p) => {
          await zuGeraete(p);
          const knopf = p.getByRole('button', { name: 'Jetzt abgleichen' });
          await knopf.waitFor({ timeout: 20000 });
          await knopf.click();
          await p.waitForTimeout(300);
          await status(p)
            .filter({ hasText: /abgeglichen|offline|gestört/ })
            .waitFor({ timeout: 300000 });
          await p.waitForFunction(
            () =>
              !/gleicht ab/.test(
                document.querySelector('[data-testid=abgleich-status]')?.textContent ?? '',
              ),
            undefined,
            { timeout: 300000 },
          );
        };
        const zuDatenschutz = async (p) => {
          await h.geheZu(p, 'Einstellungen · Verein', 'Einstellungen');
          await p.getByRole('tab', { name: 'Datenschutz', exact: true }).click();
          await p.locator('h3', { hasText: 'Schwärzen (Art. 17)' }).waitFor({ timeout: 20000 });
        };
        const personWaehlen = async (p, text) => {
          await p.getByLabel('Person suchen').fill(text);
          await p
            .getByRole('button', { name: new RegExp(text) })
            .first()
            .click();
        };

        // ---- A: an empty club with a member
        await h.einrichten(pA);
        await zuGeraete(pA);
        await pA.getByLabel('Einladungs- oder Einrichtungscode').fill(server.einrichtungscode);
        await pA.getByRole('button', { name: 'Mit dem Server verbinden' }).click();
        await pA
          .getByText(/Mit dem Server verbunden/)
          .first()
          .waitFor({ timeout: 30000 });
        await pA.locator('h4', { hasText: 'Verein gründen' }).waitFor({ timeout: 20000 });
        await pA.getByLabel('Name dieses Geräts').first().fill('Gerät A');
        await pA.getByLabel(/Ich beginne mit einem leeren Verein/).check();
        await pA.getByRole('button', { name: 'Mit leerem Verein beginnen' }).click();
        await pA.waitForFunction(
          () =>
            /Stand [1-9]\d* · abgeglichen(?!.*ausstehend)/.test(
              document.querySelector('[data-testid=abgleich-status]')?.textContent ?? '',
            ),
          undefined,
          { timeout: 300000 },
        );
        t.ok('A: leerer Verein gegründet');
        await h.geheZu(pA, 'Neu · Mitglieder', 'Neues Mitglied');
        await pA.getByLabel('Vorname').fill('Zora');
        await pA.getByLabel('Nachname (Pflicht)').fill('Zwetschgenbaum');
        await pA.getByLabel('Eintritt (Pflicht)').fill('2026-01-01');
        await pA.getByRole('button', { name: 'Mitglied anlegen' }).click();
        await pA.locator('[role=status]', { hasText: 'angelegt' }).waitFor();
        t.ok('A: Mitglied „Zwetschgenbaum“ angelegt');

        // ---- A: create berta and give her the right „Datenschutz“
        await h.geheZu(pA, 'Benutzer · Verein', 'Benutzer');
        await pA.getByLabel('Kennung').fill(BERTA.kennung);
        await pA.getByLabel('Anzeigename').fill(BERTA.name);
        await pA.getByRole('button', { name: 'Anlegen', exact: true }).click();
        await pA.getByText(/ist im Verein angelegt/).waitFor({ timeout: 60000 });
        const rechte = pA
          .locator('section, div')
          .filter({ has: pA.locator('h3', { hasText: /^Rechte$/ }) })
          .last();
        await rechte.locator('select').first().selectOption(BERTA.kennung);
        for (const seite of ['Mitglieder', 'Geräte', 'Vorschläge', 'Einstellungen'])
          await pA.getByLabel(`${seite} lesen`, { exact: true }).check();
        await pA.getByLabel('Geräte schreiben', { exact: true }).check();
        await pA.getByLabel('Datenschutz lesen').check();
        await pA.getByLabel('Datenschutz schreiben').check();
        await pA.getByRole('button', { name: 'Speichern', exact: true }).click();
        await pA
          .getByText(/gespeichert|Rechte .* gesetzt/i)
          .first()
          .waitFor({ timeout: 60000 });
        t.ok('A: Berta angelegt, Recht „Datenschutz“ gesetzt');
        await pA.evaluate(() => window.scrollTo(0, 0));
        await abgleichen(pA);

        // ---- B: berta's own device, coupled by A
        await zuGeraete(pA);
        await pA.getByLabel('Für den Benutzer').selectOption(BERTA.kennung);
        await pA.getByRole('button', { name: 'Einladung erstellen' }).click();
        const code = (await pA.getByLabel('Einmalcode', { exact: true }).innerText()).trim();
        const text = await pA.getByLabel('Kopplungstext').inputValue();
        await h.einrichten(pB, BERTA);
        await zuGeraete(pB);
        await pB.getByLabel('Kopplungstext').fill(text);
        await pB.getByLabel('Einmalcode', { exact: true }).fill(code);
        await pB.getByLabel('Name dieses Geräts').last().fill('Gerät B');
        await pB.getByRole('button', { name: 'Mit Verein verbinden' }).click();
        await pB.locator('h4', { hasText: 'Mit Verein verbunden' }).waitFor({ timeout: 300000 });
        const antwort = await pB.getByLabel('Antwort für das einladende Gerät').inputValue();
        await pA.getByLabel('Antwort des neuen Geräts').fill(antwort);
        // R7B-1: check first, compare the two codes, then admit
        await pA.getByRole('button', { name: 'Antwort prüfen' }).click();
        const codeA = (await pA.getByLabel('Prüfcode der Antwort').innerText()).trim();
        const codeB = (await pB.getByLabel('Prüfcode', { exact: true }).innerText()).trim();
        if (codeA !== codeB) throw new Error(`Prüfcode A ${codeA} ≠ B ${codeB}`);
        await pA.getByRole('button', { name: 'Stimmt, Gerät aufnehmen' }).click();
        await pA
          .locator('[role=status]', { hasText: 'ist aufgenommen' })
          .waitFor({ timeout: 300000 });
        await abgleichen(pA);
        for (let i = 0; i < 20; i++) {
          await abgleichen(pB);
          if ((await pB.getByText(/noch nicht in den Verein aufgenommen/).count()) === 0) break;
        }
        t.pruefe(
          (await pB.getByText(/noch nicht in den Verein aufgenommen/).count()) === 0,
          'B: Berta ist mit ihrem Gerät aufgenommen',
        );
        await h.zuMitglieder(pB);
        await pB.getByLabel('Mitglieder suchen').fill('Zwetschgenbaum');
        await pB.locator('li[role="button"]').first().waitFor({ timeout: 15000 });
        t.ok('B: sieht das Mitglied (vor dem Schwärzen)');

        // ---- A redacts the member
        await zuDatenschutz(pA);
        await personWaehlen(pA, 'Zwetschgenbaum');
        await pA.getByLabel('Grund der Schwärzung').fill('Antrag nach Art. 17 (Test)');
        await pA.getByRole('button', { name: 'Schwärzen …' }).click();
        await pA.getByLabel(/Verstanden/).check();
        await pA.getByRole('button', { name: 'Ja, endgültig schwärzen' }).click();
        await pA.getByText(/Geschwärzt \(\d+ Objekte\)/).waitFor({ timeout: 120000 });
        t.ok('A: Schwärzung ausgelöst');
        await abgleichen(pA);
        await abgleichen(pB);

        // ---- A sends the deletion order; the server waits for the second device
        await zuDatenschutz(pA);
        await pA.getByRole('button', { name: 'Löschauftrag senden' }).click();
        await pA
          .getByText(/Löschauftrag gesendet – wartet auf zweites Gerät/)
          .waitFor({ timeout: 300000 });
        t.pruefe(
          server.zahl('SELECT COUNT(*) FROM schwaerzungen WHERE ausgefuehrt IS NULL') === 1,
          'Server: ein Löschauftrag liegt, noch nicht ausgeführt',
        );
        t.pruefe(
          server.zahl('SELECT COUNT(*) FROM entfernte_pakete') === 0,
          'Server: noch kein Paket ersetzt',
        );

        // ---- B checks the order itself and confirms
        await abgleichen(pB);
        await zuDatenschutz(pB);
        await pB.getByRole('button', { name: 'Prüfen und bestätigen' }).click();
        await pB.getByText(/Bestätigt und auf dem Server gelöscht/).waitFor({ timeout: 300000 });
        t.ok('B: hat den Auftrag geprüft und bestätigt');
        t.pruefe(
          server.zahl('SELECT COUNT(*) FROM schwaerzungen WHERE ausgefuehrt IS NOT NULL') === 1,
          'Server: der Löschauftrag ist ausgeführt',
        );
        t.pruefe(
          server.zahl('SELECT COUNT(*) FROM entfernte_pakete') >= 1,
          'Server: alte Pakete sind durch geschwärzte Kopien ersetzt',
        );
        t.pruefe(
          server.zahl('SELECT COUNT(*) FROM vollstaende') === 1,
          'Server: nur noch der neue Vollstand liegt dort',
        );

        // ---- both devices show the member without name; A sees „ausgeführt“
        for (const p of [pA, pB, pA, pB]) await abgleichen(p);
        await zuDatenschutz(pA);
        await pA
          .getByText(/ausgeführt am/)
          .first()
          .waitFor({ timeout: 60000 })
          .catch(() => undefined);
        t.pruefe(
          (await pA.getByText(/ausgeführt am/).count()) >= 1,
          'A: der Auftrag steht als „ausgeführt“',
        );
        for (const [name, p] of [
          ['A', pA],
          ['B', pB],
        ]) {
          await h.zuMitglieder(p);
          await p.getByLabel('Mitglieder suchen').fill('Zwetschgenbaum');
          await p.waitForTimeout(500);
          t.pruefe(
            (await p.locator('li[role="button"]').count()) === 0,
            `${name}: „Zwetschgenbaum“ ist nicht mehr zu finden`,
          );
        }
        const pruefwert = async (p) => {
          await h.geheZu(p, 'Vorschläge · Geräte', 'Vorschläge');
          return p.getByTestId('pruefwert').innerText();
        };
        let wA = '';
        let wB = '';
        // a few more rounds: each device fetches what the other laid last (marks, the new full state)
        for (let i = 0; i < 4; i++) {
          for (const p of [pA, pB, pA]) await abgleichen(p);
          wA = await pruefwert(pA);
          wB = await pruefwert(pB);
          if (wA === wB) break;
        }
        t.gleich(wB, wA, 'Prüfwert des Stands auf A und B ist gleich');
        await ctxB.close();
      },
    );
  } finally {
    server.ende();
  }
})();
