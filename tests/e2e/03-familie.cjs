'use strict';
const h = require('./hilfen.cjs');
h.bauVorhanden();
h.szenario('3 Familie: abtrennen, aufnehmen, Fehler beim Hauptmitglied', async ({ p, t }) => {
  await h.einrichten(p);
  await h.zuMitglieder(p);
  const oeffnen = async (suche, text) => {
    await p.getByLabel('Mitglieder suchen').fill(suche);
    await p.locator('li[role=button]', { hasText: text }).first().click();
    await p.locator('h2').first().waitFor();
  };
  // Elke Fiktiv is a dependant (Angehörige/r) of a family membership
  await oeffnen('Fiktiv', 'Fiktiv, Elke');
  t.pruefe(
    (await p.locator('h2').first().innerText()).includes('Elke'),
    'Detail von Elke Fiktiv (Angehörige) geöffnet',
  );
  t.pruefe(
    (await p.getByRole('button', { name: /Eigene Mitgliedschaft abtrennen/ }).count()) === 1,
    'Angehörige hat „Eigene Mitgliedschaft abtrennen …“',
  );
  t.pruefe(
    (await p.getByRole('button', { name: /Person aufnehmen/ }).count()) === 0,
    'Angehörige hat kein „Person aufnehmen …“',
  );
  // find the head via the participants list
  const kopfLink = p.locator('a[href="#"]').first();
  const kopfName = (await kopfLink.innerText()).trim();
  t.ok('Hauptmitglied laut Teilnehmerliste: ' + kopfName);
  await kopfLink.click();
  await p
    .locator('h2', { hasText: kopfName.split(' ')[0] })
    .first()
    .waitFor();
  t.pruefe(
    (await p.getByRole('button', { name: /Eigene Mitgliedschaft abtrennen/ }).count()) === 0,
    'Hauptmitglied hat kein „abtrennen“',
  );
  t.pruefe(
    (await p.getByRole('button', { name: /Person aufnehmen/ }).count()) === 1,
    'Hauptmitglied hat „Person aufnehmen …“',
  );
  // error: take in Elke who already belongs to this membership
  await p.getByRole('button', { name: /Person aufnehmen/ }).click();
  const fam = p.locator('fieldset', { has: p.locator('legend', { hasText: 'Person aufnehmen' }) });
  await fam.getByLabel('Person suchen').fill('Fiktiv');
  await fam.locator('label', { hasText: 'Fiktiv, Elke' }).locator('input').check();
  await fam.getByRole('button', { name: 'Ausführen' }).click();
  const alarm = fam.locator('[role=alert]');
  await alarm.waitFor();
  t.pruefe(
    (await alarm.innerText()).includes('gehört schon zu dieser Mitgliedschaft'),
    'Fehlermeldung: Person gehört schon zur Mitgliedschaft',
    await alarm.innerText(),
  );
  // take in Lena Fiktiv (single member) as partner
  await fam.getByLabel('Person suchen').fill('Lena');
  await fam.locator('label', { hasText: 'Fiktiv, Lena (Nr. 0000001072)' }).locator('input').check();
  await fam.getByRole('button', { name: 'Ausführen' }).click();
  await p
    .locator('fieldset', { has: p.locator('legend', { hasText: 'Person aufnehmen' }) })
    .waitFor({ state: 'detached' });
  const teil = await p
    .locator('div', { hasText: /^Teilnehmer \(diese Person/ })
    .last()
    .locator('xpath=..')
    .innerText();
  t.pruefe(teil.includes('Lena'), 'Lena steht nach „Person aufnehmen“ unter den Teilnehmern', teil);
  // back to Elke, split her off
  await p.locator('a[href="#"]', { hasText: 'Elke' }).first().click();
  await p.locator('h2', { hasText: 'Elke' }).first().waitFor();
  await p.getByRole('button', { name: /Eigene Mitgliedschaft abtrennen/ }).click();
  const ab = p.locator('fieldset', { hasText: 'Abtrennen' });
  await ab.getByRole('button', { name: 'Ausführen' }).click();
  await ab.waitFor({ state: 'detached' });
  t.pruefe(
    (await p.getByRole('button', { name: /Eigene Mitgliedschaft abtrennen/ }).count()) === 0,
    'nach dem Abtrennen kein „abtrennen“-Knopf mehr (eigene Mitgliedschaft)',
  );
  await p.getByRole('button', { name: '← Zurück' }).click();
  await p.getByLabel('Mitglieder suchen').fill('Elke');
  const z = await p.locator('li[role=button]', { hasText: 'Fiktiv, Elke' }).allInnerTexts();
  t.pruefe(
    z.length >= 1 && z.every((x) => !x.includes('Angehörige')),
    'Elke erscheint in der Liste nicht mehr als Angehörige',
    JSON.stringify(z),
  );
});
