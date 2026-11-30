'use strict';
// Beitragslauf on the page „Beiträge“: preview of the whole year, booking with confirmation, a second
// booking does nothing, reversal with confirmation, booking possible again.
const h = require('./hilfen.cjs');
h.bauVorhanden();

// „12,34 €“ → 1234 (whole cents, as the page shows them)
const centVon = (text) =>
  Math.round(parseFloat(text.replace(/[^\d,]/g, '').replace(',', '.')) * 100);
const sollAnzahl = (text) => {
  const m = text.match(/(\d+) Sollbuchungen zu buchen/);
  return m ? Number(m[1]) : undefined;
};

h.szenario('10 Beitragslauf: vorschau, buchen, zweites Buchen, rückgängig', async ({ p, t }) => {
  await h.einrichten(p);
  t.ok('Einrichtung führt in die App');
  await h.geheZu(p, 'Beiträge · Beiträge', 'Beiträge');
  t.ok('Seite „Beiträge“ geöffnet');

  // Zeitraum „Ganzes Jahr“ (value „jahr“); the year field keeps its default (next year)
  await p.getByLabel(/^Zeitraum/).selectOption('jahr');
  const vorschau = p.getByText(/^Vorschau /).first();
  await vorschau.waitFor({ timeout: 10000 });
  const vorschauText = await vorschau.innerText();
  t.pruefe(await p.getByRole('table').first().isVisible(), 'Vorschau: Tabelle sichtbar');
  const summe = centVon(await p.locator('tfoot th').last().innerText());
  t.pruefe(summe > 0, 'Vorschau: Summe größer als 0', `Summe ${summe} Cent`);
  const anzahl = sollAnzahl(vorschauText);
  t.pruefe(anzahl > 0, 'Vorschau: Sollbuchungen zu buchen', vorschauText);
  t.pruefe((await p.getByText(/Ganzes Jahr/).count()) > 0, 'Vorschau nennt den Zeitraum');
  t.pruefe(
    (await p.getByText(/Noch kein Lauf in der App gebucht/).count()) > 0,
    'vor dem Buchen: noch kein Lauf in der Liste',
  );

  // first booking, with confirmation
  await p.getByRole('button', { name: 'Buchen', exact: true }).click();
  const frage = p.getByRole('alertdialog');
  await frage.waitFor({ timeout: 5000 });
  const frageText = await frage.innerText();
  t.pruefe(
    frageText.includes(`${anzahl} Sollbuchungen`) && frageText.includes('€'),
    'Rückfrage nennt Anzahl und Summe',
    frageText,
  );
  await frage.getByRole('button', { name: 'Ja, buchen' }).click();
  await p.getByText(/Sollbuchungen gebucht \(0 waren schon gebucht\)/).waitFor({ timeout: 10000 });
  t.ok(`Buchung: ${anzahl} Sollbuchungen gebucht (Meldung)`);

  const nachBuchen = await vorschau.innerText();
  t.pruefe(
    /(^|[^\d])0 Sollbuchungen zu buchen/.test(nachBuchen) &&
      nachBuchen.includes(`${anzahl} schon gebucht`),
    'nach dem Buchen: Vorschau zeigt „schon gebucht“',
    nachBuchen,
  );
  const buchenKnopf = p.getByRole('button', { name: 'Buchen', exact: true });
  t.pruefe(await buchenKnopf.isDisabled(), 'nach dem Buchen: Buchen-Knopf gesperrt');
  const laufZeilen = () => p.locator('li', { hasText: /Buchungen · / });
  t.gleich(await laufZeilen().count(), 1, 'nach dem Buchen: genau ein Lauf in der Liste');
  const laufText = await laufZeilen().first().innerText();
  t.pruefe(
    laufText.includes(`${anzahl} Buchungen`) && !laufText.includes('rückgängig gemacht'),
    'Lauf in der Liste: Anzahl stimmt, nicht rückgängig',
    laufText,
  );

  // second attempt: the button is locked; a forced click must start no confirmation and book nothing
  await buchenKnopf.click({ force: true }).catch(() => {});
  await p.waitForTimeout(500);
  t.pruefe(
    (await p.getByRole('alertdialog').count()) === 0,
    'zweiter Buchungsversuch: keine Rückfrage',
  );
  t.gleich(await laufZeilen().count(), 1, 'zweiter Buchungsversuch: kein zweiter Lauf');
  t.pruefe(
    (await p.getByText(/0 Sollbuchungen gebucht/).count()) === 0,
    'zweiter Buchungsversuch: keine neue Meldung „gebucht“',
  );

  // reversal, with confirmation
  await p.getByRole('button', { name: 'Rückgängig', exact: true }).click();
  const rueckfrage = p.getByRole('alertdialog');
  await rueckfrage.waitFor({ timeout: 5000 });
  t.ok('Rückgängig fragt nach');
  await rueckfrage.getByRole('button', { name: 'Ja, rückgängig' }).click();
  await p.getByText(/Der Lauf ist rückgängig gemacht/).waitFor({ timeout: 10000 });
  t.ok('Rückgängig: Meldung „rückgängig gemacht“');
  t.pruefe(
    (await p.locator('li', { hasText: 'rückgängig gemacht' }).count()) === 1,
    'Lauf in der Liste als rückgängig gemacht markiert',
  );

  // bookable again
  const nachRueck = await vorschau.innerText();
  t.gleich(
    sollAnzahl(nachRueck),
    anzahl,
    'nach Rückgängig: wieder so viele Sollbuchungen zu buchen',
  );
  t.pruefe(
    await p.getByRole('button', { name: 'Buchen', exact: true }).isEnabled(),
    'nach Rückgängig: Buchen wieder möglich',
  );
  t.pruefe(
    !nachRueck.includes('schon gebucht'),
    'nach Rückgängig: nichts mehr als „schon gebucht“ ausgewiesen',
    nachRueck,
  );
});
