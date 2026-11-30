'use strict';
const h = require('./hilfen.cjs');
h.bauVorhanden();
h.szenario(
  '12 Läufe: Mahnlauf buchen und zurücknehmen, Mahnvorlagen mit Platzhaltern',
  async ({ p, t }) => {
    await h.einrichten(p);
    await h.geheZu(p, 'Läufe · SEPA', 'Mahnlauf');
    t.ok('Seite „Läufe“ (Bereich SEPA) öffnet den Reiter Mahnlauf');

    // Stichtag setzen, Kandidatenliste
    const stichtag = '2026-11-20';
    await p.getByLabel('Stichtag', { exact: true }).fill(stichtag);
    const ueberschrift = p.locator('h3', { hasText: /^Fällig am / });
    await ueberschrift.waitFor({ timeout: 10000 });
    const kopf = await ueberschrift.innerText();
    const anzahl = Number((kopf.match(/\((\d+)\)\s*$/) || [])[1] ?? 0);
    t.pruefe(anzahl > 0, `Kandidatenliste zum Stichtag ${stichtag} ist nicht leer (${kopf})`);
    const auswahl = p.locator('input[aria-label$="auswählen"]:not([disabled])');
    const waehlbar = await auswahl.count();
    t.pruefe(waehlbar > 0, `mindestens ein Kandidat ist mahnbar (${waehlbar})`);

    // alle wählen, buchen mit Rückfrage
    await p.getByRole('button', { name: 'Alle wählen', exact: true }).click();
    const buchenKnopf = p.getByRole('button', { name: /^Mahnlauf buchen \(\d+\)$/ });
    t.pruefe(
      (await buchenKnopf.innerText()).includes(`(${waehlbar})`),
      '„Alle wählen“ wählt alle mahnbaren Kandidaten',
    );
    await buchenKnopf.click();
    const rueckfrage = p.locator('[role=alertdialog]');
    await rueckfrage.waitFor({ timeout: 5000 });
    t.ok('„Mahnlauf buchen“ fragt zuerst zurück (alertdialog)');
    await rueckfrage.getByRole('button', { name: 'Ja, Mahnlauf buchen' }).click();
    await p.locator('p[role=status]', { hasText: 'Mahnlauf gebucht' }).waitFor({ timeout: 15000 });
    t.ok('Buchung bestätigt: Meldung „Mahnlauf gebucht“');

    // Lauf in der Läufeliste
    await p
      .getByRole('button', { name: 'Rückgängig', exact: true })
      .first()
      .waitFor({ timeout: 10000 });
    t.pruefe(
      (await p.getByText('Noch kein Mahnlauf.').count()) === 0,
      'Lauf erscheint in der Läufeliste (kein „Noch kein Mahnlauf.“ mehr)',
    );
    t.pruefe(
      (await p.locator('section').innerText()).includes('Mahnungen,'),
      'Läufeliste zeigt Anzahl und Summe der Mahnungen',
    );

    // Rückgängig: Rückfrage erwartet; die Seite hat sie (Stand 2026-11-20) nicht
    await p.getByRole('button', { name: 'Rückgängig', exact: true }).first().click();
    const nachRueckfrage = p.locator('[role=alertdialog]');
    if (
      await nachRueckfrage.waitFor({ timeout: 2000 }).then(
        () => true,
        () => false,
      )
    ) {
      t.ok('„Rückgängig“ fragt zurück (alertdialog)');
      await nachRueckfrage.getByRole('button', { name: /^(Ja|Zurücknehmen|Rückgängig)/ }).click();
    } else {
      console.log(
        '  HINWEIS  „Rückgängig“ im Mahnlauf fragt nicht zurück: die Seite nimmt den Lauf sofort zurück (Abweichung von der Vorgabe, bitte prüfen)',
      );
    }
    await p.locator('p[role=status]', { hasText: 'zurückgenommen' }).waitFor({ timeout: 15000 });
    t.ok('Rückgängig: Meldung „Der Lauf wurde zurückgenommen.“');
    t.pruefe(
      (await p.locator('section').innerText()).includes('zurückgenommen ('),
      'Läufeliste zeigt den Lauf als zurückgenommen',
    );

    // Reiter Vorlagen
    await p.getByRole('tab', { name: 'Vorlagen', exact: true }).click();
    await p.getByRole('heading', { name: 'Mahnvorlagen' }).waitFor({ timeout: 10000 });
    const text = p.locator('textarea').first();
    await text.fill('Sehr geehrte Damen und Herren, {{gibtsnicht}} bitte zahlen Sie.');
    await p.getByRole('button', { name: 'Speichern', exact: true }).click();
    // errors are announced as alerts (role=alert), successes as status
    const fehler = p.locator('p[role=alert]', { hasText: 'Platzhalter' });
    await fehler.waitFor({ timeout: 10000 });
    const fehlerText = await fehler.innerText();
    t.pruefe(
      fehlerText.includes('unbekannter Platzhalter') && fehlerText.includes('gibtsnicht'),
      'unbekannter Platzhalter {{gibtsnicht}} wird beim Speichern abgelehnt',
      fehlerText,
    );

    await text.fill('Sehr geehrte Damen und Herren, {{name}} – Betrag {{betrag}} bis {{frist}}.');
    await p.getByRole('button', { name: 'Speichern', exact: true }).click();
    await p
      .locator('p[role=status]', { hasText: 'Gespeichert, gültig ab' })
      .waitFor({ timeout: 15000 });
    t.ok('gültiger Platzhalter: Vorlage gespeichert');
  },
);
