import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Benutzer } from '../../src/ui/seiten/Benutzer';

// the page as it renders in read mode (club without the write lock, second tab)
vi.mock('../../src/ui/bestandKontext', () => ({
  NICHT_UEBERNOMMEN: '',
  GESPEICHERT_WIRD: '',
  useBestand: () => ({ stand: undefined, nurLesen: true }),
}));
vi.mock('../../src/ui/abgleichKontext', () => ({
  useAbgleich: () => ({ betrieb: undefined, zustand: undefined }),
}));
vi.mock('../../src/ui/rechteKontext', () => ({
  useSeitenRecht: () => ({ lesen: true, schreiben: true }),
}));
vi.mock('../../src/ui/benutzerKontext', () => ({
  useBenutzer: () => ({
    benutzer: 'anna',
    benutzerliste: [{ kennung: 'anna', anzeigename: 'Anna' }],
  }),
}));

/** Is the button with this text inside a disabled fieldset? */
function gesperrt(markup: string, knopf: string): boolean {
  const ende = markup.indexOf(`>${knopf}</button>`);
  expect(ende, `button ${knopf}`).toBeGreaterThan(-1);
  const offen: boolean[] = [];
  for (const t of markup.slice(0, ende).matchAll(/<(\/?)fieldset([^>]*)>/g))
    if (t[1]) offen.pop();
    else offen.push(/\sdisabled=/.test(t[2] ?? ''));
  return offen.includes(true);
}

describe('page „Benutzer“ in read mode', () => {
  const markup = renderToStaticMarkup(createElement(Benutzer));

  it('log-out and the own passphrase stay usable', () => {
    expect(gesperrt(markup, 'Abmelden')).toBe(false);
    expect(gesperrt(markup, 'Ändern')).toBe(false);
  });
  it('creating users stays locked', () => {
    expect(gesperrt(markup, 'Anlegen')).toBe(true);
  });
});
