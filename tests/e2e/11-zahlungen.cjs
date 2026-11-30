'use strict';
const h = require('./hilfen.cjs');
h.bauVorhanden();

// Kontoauszug: Kopfzeile, zwei Buchungen (Zeile 2 mit Mitgliedsnummer im Verwendungszweck).
const auszug = (zeilen) =>
  Buffer.from(
    '﻿' + ['Buchungstag;Betrag;Verwendungszweck;Name;IBAN', ...zeilen].join('\r\n') + '\r\n',
    'utf8',
  );

h.szenario(
  '11 Rückstände: Zahlung erfassen, stornieren, Kontoauszug einlesen',
  async ({ p, t }) => {
    await h.einrichten(p);
    await h.geheZu(p, 'Rückstände · Beiträge', 'Rückstände');
    t.pruefe(
      (await p.locator('h2', { hasText: 'Rückstände' }).count()) > 0,
      'Seite „Rückstände“ geöffnet',
    );

    // Liste: Mitgliedsnummern aus der Tabelle (Spalte „Nr.“)
    const zeilen = p.locator('table tbody tr');
    await zeilen.first().waitFor({ timeout: 10000 });
    const nummern = await zeilen.locator('td:first-child').allInnerTexts();
    t.pruefe(nummern.length >= 2, `Liste sichtbar: ${nummern.length} Mitgliedschaften`);
    const nr1 = nummern[0].trim();
    const nr2 = nummern[1].trim();

    // Zahlung erfassen
    await p.getByLabel('Mitgliedsnummer', { exact: true }).fill(nr1);
    const datumFeld = p.getByLabel('Datum', { exact: true });
    const heuteText = await datumFeld.inputValue();
    t.pruefe(/^\d{2}\.\d{2}\.\d{4}$/.test(heuteText), `Datum vorbelegt mit heute: ${heuteText}`);
    await p.getByLabel('Betrag (€)', { exact: true }).fill('10,00');
    await p.getByRole('button', { name: 'Buchen', exact: true }).click();
    // the first role=status is the app's version bar; the page's message contains the amount
    const meldung = p.locator('[role=status]', { hasText: 'gebucht' }).first();
    await meldung.waitFor({ timeout: 10000 });
    const text1 = await meldung.innerText();
    t.pruefe(
      text1.includes('10,00') && text1.includes('gebucht'),
      'Zahlung erfasst: Meldung „' + text1.trim() + '“',
      'Abweichung: Meldung lautet „gebucht“ statt „erfasst“',
    );

    // Zahlung in der Liste der in der App erfassten Zahlungen, dann stornieren
    const zeileZahlung = p
      .locator('span')
      .filter({ hasText: /·\s*10,00 €/ })
      .first()
      .locator('xpath=..');
    await zeileZahlung.waitFor({ timeout: 10000 });
    await zeileZahlung.getByRole('button', { name: 'Stornieren' }).click();
    await p.getByRole('alertdialog').getByRole('button', { name: 'Ja, stornieren' }).click();
    await p.locator('[role=status]', { hasText: 'storniert' }).first().waitFor({ timeout: 10000 });
    t.ok('Zahlung storniert (Gegenbuchung angelegt)');
    t.pruefe(
      (await p.getByRole('button', { name: 'Stornieren' }).count()) === 0,
      'stornierte Zahlung nicht mehr in der Liste der App-Zahlungen',
    );

    // Kontoauszug: gültige CSV mit zwei Zeilen
    const dateiEingang = p.locator('input[type=file]');
    await dateiEingang.setInputFiles({
      name: 'kontoauszug-test.csv',
      mimeType: 'text/csv',
      buffer: auszug([
        `15.11.2026;12,50;Beitrag 2026 Nr ${nr2};Testperson Eins;DE89370400440532013000`,
        '16.11.2026;7,00;Spende Testperson Zwei;Testperson Zwei;DE89370400440532013001',
      ]),
    });
    const zuordnung = p.locator('li', { hasText: 'Zeile 2' }).first();
    await zuordnung.waitFor({ timeout: 10000 });
    t.pruefe(
      (await p.locator('li', { hasText: 'Zeile' }).count()) >= 2,
      'Zuordnungsliste erscheint mit beiden Zeilen',
    );
    // Zeile 2 bestätigen und buchen (Mitgliedsnummer im Verwendungszweck → Vorschlag)
    const eingabeNummer = zuordnung.getByPlaceholder('andere Mitgliedsnr.');
    await eingabeNummer.fill(nr2);
    await zuordnung.getByRole('button', { name: 'Als Zahlung buchen' }).click();
    await p
      .locator('[role=status]', { hasText: 'Zeile 2 gebucht' })
      .first()
      .waitFor({ timeout: 10000 });
    t.ok('Zeile 2 des Kontoauszugs gebucht');
    t.pruefe((await zuordnung.innerText()).includes('Gebucht.'), 'gebuchte Zeile zeigt „Gebucht.“');

    // Fehlerhafte CSV: Zeile 3 mit einem Datum, das es nicht gibt
    await dateiEingang.setInputFiles({
      name: 'kontoauszug-fehler.csv',
      mimeType: 'text/csv',
      buffer: auszug([
        '15.11.2026;12,50;Beitrag;Testperson Eins;DE89370400440532013000',
        '31.02.2026;7,00;Fehlerhafte Zeile;Testperson Zwei;DE89370400440532013001',
      ]),
    });
    const fehler = p.locator('[role=alert]', { hasText: 'nicht übernommen' });
    await fehler.waitFor({ timeout: 10000 });
    const fehlerText = await fehler.innerText();
    t.pruefe(
      /Zeile 3: .*31\.02\.2026/.test(fehlerText),
      'fehlerhafte CSV-Zeile wird mit Zeilennummer abgelehnt',
      fehlerText,
    );
    t.pruefe(
      (await p.getByRole('button', { name: 'Als Zahlung buchen' }).count()) === 0,
      'bei fehlerhafter Datei keine Zuordnung und keine Buchung',
    );
  },
);
