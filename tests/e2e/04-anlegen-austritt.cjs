'use strict';
const h = require('./hilfen.cjs');
h.bauVorhanden();
h.szenario('4 Mitglied anlegen und Austritt', async ({ p, t }) => {
  await h.einrichten(p);
  await h.geheZu(p, 'Neu · Mitglieder', 'Neues Mitglied');
  // missing required field: error
  await p.getByRole('button', { name: 'Mitglied anlegen' }).click();
  await p.locator('[role=alert]').waitFor();
  t.ok('ohne Nachname: Fehlermeldung „' + (await p.locator('[role=alert]').innerText()) + '“');
  await p.getByLabel('Vorname').fill('Berta');
  await p.getByLabel('Nachname (Pflicht)').fill('Testfrau');
  await p.getByLabel('Straße').fill('Probeweg');
  await p.getByLabel('Hausnummer').fill('7');
  await p.getByLabel('PLZ').fill('12345');
  await p.getByLabel('Ort').fill('Probedorf');
  await p.getByLabel('Kontaktwert').fill('berta@example.org');
  await p.getByRole('button', { name: 'Kontakt übernehmen' }).click();
  await p.getByLabel('Eintritt (Pflicht)').fill('2020-01-01');
  await p.getByRole('button', { name: 'Mitglied anlegen' }).click();
  const erfolg = p.locator('[role=status]', { hasText: 'angelegt' });
  await erfolg.waitFor();
  const txt = await erfolg.innerText();
  t.pruefe(
    /Berta Testfrau angelegt, Mitgliedsnummer 0*\d+/.test(txt),
    'Erfolgsmeldung mit Mitgliedsnummer',
    txt,
  );
  const nr = /Mitgliedsnummer (\S+?)\./.exec(txt)[1];
  t.pruefe(nr === '0000001414', 'nächste Nummer = höchste vorhandene (0000001413) + 1', nr);
  await h.zuMitglieder(p);
  const nachher = await p
    .locator('section > p')
    .filter({ hasText: /^\d+ von \d+$/ })
    .innerText();
  t.pruefe(nachher === '121 von 121', 'Liste zählt jetzt 121', nachher);
  await h.mitgliedOeffnen(p, 'Testfrau');
  const body = await p.locator('section').first().innerText();
  t.pruefe(
    body.includes('Probeweg') && body.includes('berta@example.org'),
    'Detail zeigt Anschrift und Kontakt',
  );
  // exit
  t.pruefe(
    (await p.locator('body').innerText()).includes('Kein Austritt erfasst'),
    'zunächst „Kein Austritt erfasst“',
  );
  await p.getByRole('button', { name: 'Austritt erfassen …' }).click();
  const fs = p.locator('fieldset', { hasText: 'Austritt erfassen' });
  await fs.getByLabel('Austritt zum').fill('2026-06-30');
  await fs.getByLabel('Grund (optional)').fill('Umzug');
  await fs.getByRole('button', { name: 'Speichern' }).click();
  await p.getByText('Ausgetreten zum 30.06.2026').waitFor();
  t.ok('Austritt zum 30.06.2026 erfasst');
  await p.getByRole('button', { name: '← Zurück' }).click();
  await p.getByLabel('Mitglieder suchen').fill('Testfrau');
  t.gleich(
    (await h.listenNamen(p)).length,
    0,
    'Ausgetretene steht nicht mehr in der aktiven Liste',
  );
  await p.getByLabel('auch ausgetretene').check();
  const z = await p.locator('li[role=button]').allInnerTexts();
  t.pruefe(
    z.length === 1 && z[0].includes('ausgetreten 30.06.2026'),
    'mit Häkchen sichtbar als ausgetreten',
    JSON.stringify(z),
  );
  // take it back: the page asks first (native confirm); cancelling keeps the leaving
  await p.locator('li[role=button]').first().click();
  const frage = (antwort) =>
    new Promise((fertig) =>
      p.once('dialog', (d) => {
        fertig(d.message());
        void (antwort ? d.accept() : d.dismiss());
      }),
    );
  const abgelehnt = frage(false);
  await p.getByRole('button', { name: 'Austritt zurücknehmen' }).click();
  const text = await abgelehnt;
  t.pruefe(
    text.includes('Berta Testfrau') &&
      text.includes('30.06.2026') &&
      text.includes('zurücknehmen?'),
    'Rückfrage nennt Person und Austrittstag',
    text,
  );
  await p.waitForTimeout(300);
  t.pruefe(
    (await p.getByText('Ausgetreten zum 30.06.2026').count()) === 1 &&
      (await p.getByText('Kein Austritt erfasst').count()) === 0,
    'Abbrechen lässt den Austritt stehen',
  );
  const angenommen = frage(true);
  await p.getByRole('button', { name: 'Austritt zurücknehmen' }).click();
  await angenommen;
  await p.getByText('Kein Austritt erfasst').waitFor();
  t.ok('Austritt nach Bestätigung zurückgenommen');
});
