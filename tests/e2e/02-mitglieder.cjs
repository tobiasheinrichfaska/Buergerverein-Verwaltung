'use strict';
const h = require('./hilfen.cjs');
h.bauVorhanden();
h.szenario(
  '2 Mitgliederliste, Suche, Detail, Änderung mit Gültigkeit, Verlauf',
  async ({ p, t }) => {
    await h.einrichten(p);
    await h.zuMitglieder(p);
    await p.locator('li[role=button]').first().waitFor();
    t.pruefe(
      (await p
        .locator('section > p')
        .filter({ hasText: /^\d+ von \d+$/ })
        .innerText()) === '120 von 120',
      'Beispielverein: 120 von 120 aktiven Mitgliedern',
    );
    const s = p.getByLabel('Mitglieder suchen');
    await s.fill('kuehnast');
    const n1 = await h.listenNamen(p);
    t.pruefe(
      n1.length > 0 && n1.every((x) => x.startsWith('Kühnast')),
      'Suche „kuehnast“ findet Kühnast (Umlaute/Groß-Klein egal)',
      JSON.stringify(n1),
    );
    await s.fill('MUSTERMANN');
    t.pruefe((await h.listenNamen(p)).length > 5, 'Suche ignoriert Groß-/Kleinschreibung');
    await s.fill('Mueller');
    t.gleich(await h.listenNamen(p), [], 'Suche „Mueller“ findet im Beispielverein nichts');
    // create Müller, then both spellings find it
    await h.geheZu(p, 'Neu · Mitglieder', 'Neues Mitglied');
    await p.getByLabel('Vorname').fill('Karl');
    await p.getByLabel('Nachname (Pflicht)').fill('Müller');
    await p.getByRole('button', { name: 'Mitglied anlegen' }).click();
    await p.locator('[role=status]', { hasText: 'angelegt' }).waitFor();
    await h.zuMitglieder(p);
    for (const q of ['Mueller', 'Müller', 'muller']) {
      await p.getByLabel('Mitglieder suchen').fill(q);
      const l = await h.listenNamen(p);
      t.pruefe(
        l.length === 1 && l[0].startsWith('Müller'),
        `Suche „${q}“ findet Müller, Karl`,
        JSON.stringify(l),
      );
    }
    // detail
    const zeile = await h.mitgliedOeffnen(p, 'Dieter');
    t.pruefe(zeile.startsWith('Mustermann, Dieter'), 'Detail geöffnet: ' + zeile.split('\n')[0]);
    const knopf = p.locator(
      'xpath=(//span[normalize-space(.)="Vorname"]/following-sibling::button[contains(.,"Ändern")])[1]',
    );
    const zeileText = await knopf.locator('xpath=..').innerText();
    await knopf.click();
    const fs = p.locator('fieldset', { hasText: 'Neuer Wert' }).first();
    await fs.getByLabel('Wert').fill('Neuwert');
    await fs.getByLabel('gilt ab').fill('2026-01-15');
    await fs.getByLabel('Grund (optional)').fill('E2E');
    await fs.getByRole('button', { name: 'Speichern' }).click();
    await p.locator('summary', { hasText: 'Verlauf' }).waitFor();
    t.pruefe(
      (await knopf.locator('xpath=..').innerText()).includes('Neuwert'),
      'neuer Wert im Detail sichtbar (Feld: ' + zeileText.split('\n')[0] + ')',
    );
    await knopf.click();
    const eintraege = await p.locator('ul li').filter({ hasText: 'gilt' }).allInnerTexts();
    t.pruefe(
      eintraege.some((e) => e.includes('Neuwert') && e.includes('ab 15.01.2026')),
      'Eintrag „Neuwert“ gilt ab 15.01.2026',
      JSON.stringify(eintraege.slice(0, 4)),
    );
    t.pruefe(eintraege.length >= 2, 'alter Eintrag bleibt als Verlauf erhalten (nie gelöscht)');
    await p.locator('summary', { hasText: 'Verlauf' }).click();
    const v = await p.locator('details li').first().innerText();
    t.pruefe(
      /anna/i.test(v) && v.includes('Neuwert') && v.includes('E2E'),
      'Verlauf nennt Benutzer, neuen Wert und Grund',
      v,
    );
  },
);
