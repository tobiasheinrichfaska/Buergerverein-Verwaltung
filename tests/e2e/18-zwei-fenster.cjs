'use strict';
// Two windows of the same browser on one device (same origin, one IndexedDB, one BroadcastChannel `bvv-vault`):
// a change of the keys in one window (own passphrase) closes the vault of the other and sends it to the login
// with a notice; a wipe announced by a further window closes the vault of the others and shows nothing but
// the notice with „Neu laden“ (no silent working). The wipe is announced here by the vault's own message
// (the real wipe, by deadline or block, is covered with two vault instances in tests/io/fremdaenderung.test.ts).
const h = require('./hilfen.cjs');
h.bauVorhanden();
const NEUE_PASS = 'neue-passphrase-9';

h.szenario('18 Zwei Fenster: fremde Änderung am Gerät', async ({ p, ctx, t }) => {
  await h.einrichten(p);
  const p2 = await ctx.newPage();
  await h.oeffnen(p2);
  await h.anmelden(p2);
  await p2.locator('nav[aria-label="Weg"]').waitFor({ timeout: 15000 });
  t.ok('beide Fenster angemeldet');

  // 1. own passphrase changed in window 1 -> window 2 is closed and asks for a new login
  await h.geheZu(p, 'Benutzer · Verein', 'Benutzer');
  const aendern = p.locator('form', { hasText: 'Eigene Passphrase ändern' });
  await aendern.getByLabel('Alte Passphrase').fill(h.BENUTZER.pass);
  await aendern.getByLabel('Neue Passphrase (mindestens 10 Zeichen)').fill(NEUE_PASS);
  // UI-9: the new passphrase is typed twice; a slip changes nothing
  await aendern.getByLabel('Neue Passphrase wiederholen').fill(NEUE_PASS + 'x');
  await aendern.getByRole('button', { name: 'Ändern' }).click();
  await aendern
    .locator('[role=alert]', { hasText: 'Die beiden Passphrasen sind nicht gleich.' })
    .waitFor({ timeout: 5000 });
  await p.waitForTimeout(500);
  t.pruefe(
    (await p2.locator('nav[aria-label="Weg"]').count()) === 1,
    'ungleiche Wiederholung: abgelehnt, Fenster 2 bleibt angemeldet (nichts geändert)',
  );
  await aendern.getByLabel('Neue Passphrase wiederholen').fill(NEUE_PASS);
  await aendern.getByRole('button', { name: 'Ändern' }).click();
  await p.locator('[role=status]', { hasText: 'geändert' }).waitFor({ timeout: 15000 });
  t.ok('Fenster 1: Passphrase geändert');
  await p2
    .getByText('Benutzer wurden in einem anderen Fenster geändert – bitte neu anmelden.')
    .waitFor({ timeout: 15000 });
  t.ok('Fenster 2: Hinweis auf die Änderung der Benutzer');
  t.pruefe(
    (await p2.locator('nav[aria-label="Weg"]').count()) === 0 &&
      (await p2.getByRole('button', { name: 'Anmelden', exact: true }).count()) === 1,
    'Fenster 2: abgemeldet, Anmeldeformular da',
  );
  t.pruefe(
    (await p.locator('nav[aria-label="Weg"]').count()) === 1,
    'Fenster 1 (der Absender) bleibt angemeldet – kein Echo auf die eigene Änderung',
  );
  await h.anmelden(p2, h.BENUTZER, h.BENUTZER.pass);
  await p2
    .locator('[role=alert]')
    .filter({ hasText: /Passphrase stimmt nicht/ })
    .first()
    .waitFor({ timeout: 15000 });
  t.ok('Fenster 2: die alte Passphrase wird abgelehnt');
  await h.anmelden(p2, h.BENUTZER, NEUE_PASS);
  await p2.locator('nav[aria-label="Weg"]').waitFor({ timeout: 15000 });
  t.ok('Fenster 2: mit der neuen Passphrase wieder angemeldet');

  // 2. a further window announces that it gave up the device's data
  const p3 = await ctx.newPage();
  await h.oeffnen(p3);
  await p3.evaluate(() => {
    const k = new BroadcastChannel('bvv-vault');
    k.postMessage(JSON.stringify({ v: 1, from: 'fremdes-fenster', kind: 'startAnew' }));
    setTimeout(() => k.close(), 500);
  });
  for (const [name, seite] of [
    ['Fenster 1', p],
    ['Fenster 2', p2],
  ]) {
    await seite
      .getByText(
        'Die Daten dieses Geräts wurden in einem anderen Fenster gelöscht – bitte neu laden.',
      )
      .waitFor({ timeout: 15000 });
    t.pruefe(
      (await seite.locator('nav[aria-label="Weg"]').count()) === 0 &&
        (await seite.getByRole('button', { name: 'Neu laden' }).count()) === 1,
      `${name}: nur der Hinweis mit „Neu laden“, die App arbeitet nicht still weiter`,
    );
  }
  await p2.getByRole('button', { name: 'Neu laden' }).click();
  await p2.locator('form').first().waitFor({ timeout: 15000 });
  t.ok(
    'Fenster 2: nach „Neu laden“ wieder die Anmeldung (die Daten sind hier nicht wirklich gelöscht)',
  );
});
