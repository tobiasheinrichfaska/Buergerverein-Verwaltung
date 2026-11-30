'use strict';
const h = require('./hilfen.cjs');
h.bauVorhanden();
h.szenario('6 Dubletten-Seite lädt', async ({ p, t }) => {
  await h.einrichten(p);
  await h.geheZu(p, 'Dubletten · Mitglieder', 'Dubletten');
  await p.waitForTimeout(800);
  const text = await p.locator('section').first().innerText();
  t.pruefe(
    text.includes('Dubletten') && !/Lade …/.test(text),
    'Seite „Dubletten“ ist geladen',
    text.slice(0, 120),
  );
  const knoepfe = await p.getByRole('button', { name: /Kein Duplikat/ }).count();
  const hinweisLeer = /keine|nichts/i.test(text);
  t.pruefe(
    knoepfe > 0 || hinweisLeer,
    `zeigt Funde (${knoepfe} Knöpfe „Kein Duplikat“) oder einen Leer-Hinweis`,
    text.slice(0, 200),
  );
  t.pruefe((await p.locator('[role=alert]').count()) === 0, 'keine Fehlermeldung auf der Seite');
});
