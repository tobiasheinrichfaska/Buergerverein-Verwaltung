'use strict';
// Key change after a block against the REAL exchange server (php -S with a temporary SQLite database; skipped
// when php is missing). Three browser contexts are three devices A, B, C of one empty club: A founds, couples
// B and C; A blocks C → the club key changes (epoch 1), A and B take it from their envelopes and seal with it,
// a member made on A after the change appears on B, both agree on the check value; C wipes its data at its
// next contact and its key is gone.
// Usage: NODE_PATH=$(npm root -g) node tests/e2e/16-schluesselwechsel.cjs
const fs = require('node:fs');
const path = require('node:path');
const { phpStarten } = require('./php.cjs');
const { UEBERSPRUNGEN } = require('./zusammenfassung.cjs');

/** Every stored key of the device: plain store `bv-ablage/daten`, the vault's blobs (`bvv-vault/blobs`) and `bund` when a key ring exists. */
const alleSchluessel = (p) =>
  p.evaluate(async () => {
    const oeffnen = (name) =>
      new Promise((ok, nein) => {
        const r = indexedDB.open(name);
        r.onerror = () => nein(r.error);
        r.onsuccess = () => ok(r.result);
      });
    const lies = (db, store, tun) =>
      new Promise((ok) => {
        if (!db.objectStoreNames.contains(store)) return ok([]);
        const tx = db.transaction(store, 'readonly');
        const r = tun(tx.objectStore(store));
        tx.oncomplete = () => ok(r.result);
      });
    const a = await oeffnen('bv-ablage');
    const plain = await lies(a, 'daten', (s) => s.getAllKeys());
    a.close();
    const v = await oeffnen('bvv-vault');
    const blobs = await lies(v, 'blobs', (s) => s.getAllKeys());
    const ring = await lies(v, 'vault', (s) => s.get('bundle'));
    v.close();
    return [...plain, ...blobs, ...(ring && !Array.isArray(ring) ? ['bund'] : [])].map(String);
  });

const DIST = path.resolve(__dirname, '../../dist/index.html');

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
      '\n== 16 Schlüsselwechsel nach einer Sperre\n  ÜBERSPR. php (mit pdo_sqlite und openssl) ist nicht vorhanden',
    );
    process.exit(UEBERSPRUNGEN);
  }
  process.env.BV_URL = server.url;
  const h = require('./hilfen.cjs');
  try {
    await h.szenario(
      '16 Schlüsselwechsel nach einer Sperre (echter PHP-Server)',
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
        const neuesGeraet = async (name) => {
          const c = await browser.newContext({ viewport: h.VIEWPORT, acceptDownloads: true });
          await ohneWorker(c);
          const p = await c.newPage();
          p.on('pageerror', (e) => t.seitenFehler.push(`${name} pageerror: ${e}`));
          p.on('console', (m) => {
            if (
              m.type() === 'error' &&
              !/status of 403/.test(m.text()) &&
              !h.erwarteterNetzfehler(m)
            )
              t.seitenFehler.push(`${name} console.error: ${m.text()}`);
          });
          p.on('dialog', (d) => void d.accept());
          return { c, p };
        };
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
        const epoche = async (p) => {
          await zuGeraete(p);
          const e = p.locator('[data-testid=schluessel-epoche]');
          await e.waitFor({ timeout: 20000 });
          return e.innerText();
        };

        // ---- A: an empty club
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
        t.pruefe(/Epoche 0/.test(await epoche(pA)), 'A: Vereinsschlüssel der Gründung (Epoche 0)');

        // ---- couple B and C
        const koppeln = async (name) => {
          const { c, p } = await neuesGeraet(name);
          await zuGeraete(pA);
          await pA.getByRole('button', { name: 'Einladung erstellen' }).click();
          const code = (await pA.getByLabel('Einmalcode', { exact: true }).innerText()).trim();
          const text = await pA.getByLabel('Kopplungstext').inputValue();
          await h.einrichten(p);
          await zuGeraete(p);
          await p.getByLabel('Kopplungstext').fill(text);
          await p.getByLabel('Einmalcode', { exact: true }).fill(code);
          await p.getByLabel('Name dieses Geräts').last().fill(name);
          await p.getByRole('button', { name: 'Mit Verein verbinden' }).click();
          await p.locator('h4', { hasText: 'Mit Verein verbunden' }).waitFor({ timeout: 300000 });
          const antwort = await p.getByLabel('Antwort für das einladende Gerät').inputValue();
          await pA.getByLabel('Antwort des neuen Geräts').fill(antwort);
          // R7B-1: check first, compare the two codes, then admit
          await pA.getByRole('button', { name: 'Antwort prüfen' }).click();
          const codeA = (await pA.getByLabel('Prüfcode der Antwort').innerText()).trim();
          const codeB = (await p.getByLabel('Prüfcode', { exact: true }).innerText()).trim();
          if (codeA !== codeB) throw new Error(`Prüfcode A ${codeA} ≠ B ${codeB}`);
          await pA.getByRole('button', { name: 'Stimmt, Gerät aufnehmen' }).click();
          await pA
            .locator('[role=status]', { hasText: 'ist aufgenommen' })
            .waitFor({ timeout: 300000 });
          await abgleichen(pA);
          for (let i = 0; i < 20; i++) {
            await abgleichen(p);
            if ((await p.getByText(/noch nicht in den Verein aufgenommen/).count()) === 0) break;
          }
          t.pruefe(
            (await p.getByText(/noch nicht in den Verein aufgenommen/).count()) === 0,
            `${name}: aufgenommen`,
          );
          return { c, p };
        };
        const { c: ctxB, p: pB } = await koppeln('Gerät B');
        const { c: ctxC, p: pC } = await koppeln('Gerät C');

        // ---- A blocks C: the key changes
        await zuGeraete(pA);
        await pA
          .getByRole('table', { name: 'Geräte des Vereins' })
          .locator('tr', { hasText: 'Gerät C' })
          .getByRole('button', { name: 'Sperren' })
          .click();
        await pA.getByText(/ist gesperrt, auch am Server/).waitFor({ timeout: 30000 });
        t.pruefe(
          (await pA.getByText(/Der Vereinsschlüssel wird gewechselt/).count()) === 1,
          'A: die Meldung nennt den Schlüsselwechsel',
        );
        for (let i = 0; i < 3; i++) await abgleichen(pA);
        const eA = await epoche(pA);
        t.pruefe(
          /Epoche 1 · dieses Gerät verschlüsselt damit/.test(eA),
          'A: neuer Vereinsschlüssel (Epoche 1), A verschlüsselt damit',
          eA,
        );
        t.pruefe(
          (await pA.locator('[data-testid=schluessel-warnung]').count()) === 0,
          'A: keine Warnung „gesperrtes Gerät kennt den Schlüssel“ mehr',
        );
        await abgleichen(pB);
        await abgleichen(pB);
        const eB = await epoche(pB);
        t.pruefe(
          /Epoche 1 · dieses Gerät verschlüsselt damit/.test(eB),
          'B: hat den neuen Schlüssel aus seinem Umschlag',
          eB,
        );

        // ---- a member made on A after the change appears on B
        await h.geheZu(pA, 'Neu · Mitglieder', 'Neues Mitglied');
        await pA.getByLabel('Vorname').fill('Nora');
        await pA.getByLabel('Nachname (Pflicht)').fill('Nachsperre');
        await pA.getByLabel('Eintritt (Pflicht)').fill('2026-01-01');
        await pA.getByRole('button', { name: 'Mitglied anlegen' }).click();
        await pA.locator('[role=status]', { hasText: 'angelegt' }).waitFor();
        await abgleichen(pA);
        await abgleichen(pB);
        await h.zuMitglieder(pB);
        await pB.getByLabel('Mitglieder suchen').fill('Nachsperre');
        await pB.locator('li[role="button"]').first().waitFor({ timeout: 15000 });
        t.ok('B: das nach dem Wechsel auf A angelegte Mitglied ist da');

        // ---- both agree on the state
        await h.geheZu(pA, 'Vorschläge · Geräte', 'Vorschläge');
        await h.geheZu(pB, 'Vorschläge · Geräte', 'Vorschläge');
        t.gleich(
          await pB.getByTestId('pruefwert').innerText(),
          await pA.getByTestId('pruefwert').innerText(),
          'Prüfwert des Stands auf A und B ist gleich',
        );

        // ---- C: wiped at its next contact, the club key gone
        // C's own rounds may have met the block already (the page then shows the lock screen)
        const gesperrtDialog = pC.getByRole('alertdialog', { name: 'Gerät gesperrt' });
        if ((await gesperrtDialog.count()) === 0) {
          await zuGeraete(pC);
          await pC.getByRole('button', { name: 'Jetzt abgleichen' }).click();
        }
        await gesperrtDialog.waitFor({ timeout: 300000 });
        t.ok('C: zeigt „Gerät gesperrt“');
        const rest = await alleSchluessel(pC);
        t.pruefe(
          !rest.includes('abgleich:verein') && !rest.includes('bestand'),
          'C: Vereinsschlüssel und Bestand gelöscht',
          rest.join(', '),
        );
        await ctxB.close();
        await ctxC.close();
      },
    );
  } finally {
    server.ende();
  }
})();
