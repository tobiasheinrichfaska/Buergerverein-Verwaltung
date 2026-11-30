'use strict';
// Second tab of the same origin. Until the write lock („nur lesen“) exists, only loading is checked;
// with ZWEITER_TAB_NUR_LESEN=1 the second tab must refuse changes and show a hint.
const h = require('./hilfen.cjs');
h.bauVorhanden();
// the read-only tab is built: checked by default (ZWEITER_TAB_NUR_LESEN=0 only checks that both tabs load)
const NUR_LESEN = process.env.ZWEITER_TAB_NUR_LESEN !== '0';

const hinweisErster = (seite) => seite.getByText(/nur zum Lesen/i).count();

h.szenario(
  `9 Zweiter Tab (${NUR_LESEN ? 'nur lesen erwartet' : 'nur Laden geprüft'})`,
  async ({ p, ctx, t }) => {
    await h.einrichten(p);
    await h.zuMitglieder(p);
    const p2 = await ctx.newPage();
    await h.oeffnen(p2);
    // the session is per tab: the second tab shows the login form
    if (await p2.getByRole('button', { name: 'Anmelden', exact: true }).count())
      await h.anmelden(p2);
    await p2.locator('nav[aria-label="Weg"]').waitFor({ timeout: 15000 });
    t.ok('beide Tabs laden (zweiter Tab nach Anmeldung)');
    await h.zuMitglieder(p2);
    t.pruefe(
      (await p2.locator('li[role=button]').count()) > 0,
      'zweiter Tab zeigt die Mitgliederliste',
    );
    if (!NUR_LESEN) {
      t.uebersprungenMelden(
        'zweiter Tab lehnt Änderungen ab',
        'ZWEITER_TAB_NUR_LESEN=1 nicht gesetzt (Sperre „nur lesen“ noch nicht gebaut)',
      );
      return;
    }
    await h.mitgliedOeffnen(p2, 'Dieter');
    const hinweis = p2.getByText(/nur lesen|schreibgeschützt|anderen Tab|anderen Fenster/i).first();
    t.pruefe((await hinweis.count()) > 0, 'zweiter Tab zeigt einen „nur lesen“-Hinweis');
    // nothing can be typed in a reading tab: the editor may open (it shows the entries) but its fields
    // and buttons are disabled — the change is not refused at saving, it cannot be started
    const knopf = p2.locator(
      'xpath=(//span[normalize-space(.)="Vorname"]/following-sibling::button[contains(.,"Ändern")])[1]',
    );
    if (await knopf.count()) {
      if (await knopf.isEnabled()) await knopf.click();
      const fs = p2
        .locator('fieldset', { has: p2.locator('legend', { hasText: 'Neuer Wert' }) })
        .first();
      if (await fs.count()) {
        t.pruefe(
          await fs.getByLabel('Wert').isDisabled(),
          'Eingabefeld im zweiten Tab ist gesperrt',
        );
        t.pruefe(
          await fs.getByRole('button', { name: 'Speichern' }).isDisabled(),
          'Speichern im zweiten Tab ist gesperrt',
        );
      } else t.ok('Änderungsformular im zweiten Tab gar nicht erst offen');
    } else {
      t.ok('Änderungsknopf im zweiten Tab nicht vorhanden');
    }
    // the first tab still writes
    t.pruefe((await hinweisErster(p)) === 0, 'der erste Tab zeigt keinen „nur lesen“-Hinweis');
  },
);
