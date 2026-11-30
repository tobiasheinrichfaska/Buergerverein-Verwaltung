'use strict';
const h = require('./hilfen.cjs');
h.bauVorhanden();

const beschr = (p) =>
  p.evaluate(() => {
    const e = document.activeElement;
    if (!e || e === document.body) return 'BODY';
    return `${e.tagName.toLowerCase()}|${e.getAttribute('aria-label') || (e.labels && e.labels[0] ? e.labels[0].innerText.split('\n')[0] : '') || (e.textContent || '').trim().slice(0, 40)}`;
  });

h.szenario('7 Tastaturbedienung', async ({ p, t }) => {
  await h.oeffnen(p);
  // setup form (UI-9: passphrase typed twice): Tab order Kennung -> Anzeigename -> Passphrase -> Wiederholung -> Knopf
  const folge = [];
  // the help button „Hilfe zu dieser Seite“ is the first stop of every page; the order of the form is what counts
  for (let i = 0; i < 6; i++) {
    await p.keyboard.press('Tab');
    folge.push(await beschr(p));
  }
  const ohneHilfe = (l) =>
    l.filter((x) => !x.includes('Hilfe zu dieser Seite')).slice(0, l.length - 1);
  t.gleich(
    ohneHilfe(folge),
    [
      'input|Kennung',
      'input|Anzeigename',
      'input|Passphrase (mindestens 10 Zeichen)',
      'input|Passphrase wiederholen',
      'button|Anlegen und anmelden',
    ],
    'Einrichtungsformular: Tab-Reihenfolge Kennung, Anzeigename, Passphrase, Passphrase wiederholen, Knopf',
  );
  // fill by keyboard and submit with Enter; a slip in the repeat is refused with a message
  await p.getByLabel('Kennung').focus();
  await p.keyboard.type(h.BENUTZER.kennung);
  await p.keyboard.press('Tab');
  await p.keyboard.type(h.BENUTZER.name);
  await p.keyboard.press('Tab');
  await p.keyboard.type(h.BENUTZER.pass);
  await p.keyboard.press('Tab');
  await p.keyboard.type(h.BENUTZER.pass + 'x');
  await p.keyboard.press('Enter');
  await p
    .locator('[role=alert]', { hasText: 'Die beiden Passphrasen sind nicht gleich.' })
    .waitFor({ timeout: 5000 });
  t.pruefe(
    (await p.locator('nav[aria-label="Weg"]').count()) === 0,
    'ungleiche Wiederholung per Tastatur: Meldung, kein Benutzer angelegt',
  );
  await p.getByLabel('Passphrase wiederholen').fill('');
  await p.getByLabel('Passphrase wiederholen').focus();
  await p.keyboard.type(h.BENUTZER.pass);
  await p.keyboard.press('Enter');
  await p.locator('nav[aria-label="Weg"]').waitFor({ timeout: 15000 });
  t.ok('Einrichtung allein per Tastatur (Enter sendet das Formular)');
  // login form order after logout
  await h.geheZu(p, 'Benutzer · Verein', 'Benutzer');
  await p.getByRole('button', { name: 'Abmelden' }).click();
  await p.getByRole('button', { name: 'Anmelden', exact: true }).waitFor();
  const f2 = [];
  for (let i = 0; i < 4; i++) {
    await p.keyboard.press('Tab');
    f2.push(await beschr(p));
  }
  t.gleich(
    ohneHilfe(f2),
    ['input|Kennung', 'input|Passphrase', 'button|Anmelden'],
    'Anmeldeformular: Tab-Reihenfolge Kennung, Passphrase, Knopf',
  );
  await h.anmelden(p);
  await p.locator('nav[aria-label="Weg"]').waitFor({ timeout: 15000 });

  // detail: tab order and focus return
  await h.zuMitglieder(p);
  await p.locator('li[role=button]').first().focus();
  await p.keyboard.press('Enter');
  await p.getByRole('button', { name: '← Zurück' }).waitFor();
  const stops = await p.evaluate(() => {
    const sel =
      'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select,textarea,summary,[tabindex]:not([tabindex="-1"])';
    const alle = [...document.querySelectorAll(sel)].filter(
      (e) => e.getClientRects().length > 0 || e.closest('svg'),
    );
    return alle.map((e) => (e.textContent || '').trim().slice(0, 20));
  });
  const iZurueck = stops.indexOf('← Zurück');
  const iAendern = stops.findIndex((s) => s.startsWith('Ändern'));
  t.pruefe(
    iZurueck >= 0 && iAendern > iZurueck,
    'Detail: „← Zurück“ kommt vor dem ersten „Ändern / Verlauf“ in der Tab-Reihenfolge',
    JSON.stringify(stops.slice(0, 20)),
  );
  // real tabbing reaches the buttons in that order
  await p.getByRole('button', { name: '← Zurück' }).focus();
  const reihe = [];
  for (let i = 0; i < 4; i++) {
    await p.keyboard.press('Tab');
    reihe.push(await beschr(p));
  }
  t.pruefe(
    reihe.some((r) => r.startsWith('button|Ändern / Verlauf')),
    'Tab von „← Zurück“ erreicht „Ändern / Verlauf“ innerhalb von 4 Schritten',
    JSON.stringify(reihe),
  );

  // U4: focus returns to the toggle after saving
  const knopf = p.locator(
    'xpath=(//span[normalize-space(.)="Vorname"]/following-sibling::button[contains(.,"Ändern")])[1]',
  );
  await knopf.focus();
  await p.keyboard.press('Enter');
  const fs = p.locator('fieldset', { hasText: 'Neuer Wert' }).first();
  await fs.getByLabel('Wert').fill('Tastenwert');
  await fs.getByRole('button', { name: 'Speichern' }).focus();
  await p.keyboard.press('Enter');
  await p.waitForTimeout(400);
  const aktiv = await p.evaluate(() => {
    const e = document.activeElement;
    return {
      text: (e.textContent || '').trim(),
      vorher: e.previousElementSibling
        ? e.previousElementSibling.previousElementSibling &&
          e.previousElementSibling.previousElementSibling.textContent
        : '',
      expanded: e.getAttribute('aria-expanded'),
    };
  });
  t.pruefe(
    aktiv.text === 'Ändern / Verlauf' && aktiv.expanded === 'false',
    'Fokus nach Speichern wieder auf „Ändern / Verlauf“ (zugeklappt)',
    JSON.stringify(aktiv),
  );
  t.pruefe(
    aktiv.vorher === 'Vorname',
    'es ist der Knopf desselben Feldes (Vorname)',
    JSON.stringify(aktiv),
  );
  // Escape-free: Enter on the list row opened the detail (done above); Space too
});
