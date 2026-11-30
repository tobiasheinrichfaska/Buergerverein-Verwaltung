'use strict';
const h = require('./hilfen.cjs');
h.bauVorhanden();
h.szenario('1 Einrichtung, Anmeldung, Abmeldung, falsche Passphrase', async ({ p, t }) => {
  await h.einrichten(p);
  t.ok('Einrichtung des ersten Benutzers führt in die App');
  await h.geheZu(p, 'Benutzer · Verein', 'Benutzer');
  t.pruefe(
    (await p.locator('body').innerText()).includes('Anna Beispiel'),
    'Benutzerseite zeigt den Anzeigenamen',
  );
  await p.getByRole('button', { name: 'Abmelden' }).click();
  await p.getByRole('button', { name: 'Anmelden', exact: true }).waitFor();
  t.ok('Nach Abmelden erscheint das Anmeldeformular');
  await h.anmelden(p, h.BENUTZER, 'falsche-passphrase-x');
  await p.locator('[role=alert]').first().waitFor({ timeout: 15000 });
  t.pruefe(
    (await p.locator('nav[aria-label="Weg"]').count()) === 0,
    'falsche Passphrase: nicht angemeldet',
  );
  t.pruefe(
    (await p.locator('[role=alert]').first().innerText()).length > 0,
    'falsche Passphrase: Fehlermeldung sichtbar',
    await p.locator('body').innerText(),
  );
  await h.anmelden(p);
  await p.locator('nav[aria-label="Weg"]').waitFor({ timeout: 15000 });
  t.ok('richtige Passphrase meldet an');
  await p.reload();
  await p.getByRole('button', { name: 'Anmelden', exact: true }).waitFor({ timeout: 15000 });
  t.ok('nach Neuladen wieder Anmeldeformular (Benutzer bleibt gespeichert, Sitzung nicht)');
  await h.anmelden(p);
  await p.locator('nav[aria-label="Weg"]').waitFor({ timeout: 15000 });
  t.ok('Anmeldung nach Neuladen klappt');
});
