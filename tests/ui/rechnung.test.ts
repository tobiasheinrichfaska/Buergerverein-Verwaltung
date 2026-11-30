import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Kontext } from '../../src/ui/bestandKontext';
import type { Vereinsbestand } from '../../src/ui/bestandKontext';
import { Rechnung } from '../../src/ui/seiten/Rechnung';
import { beispielAbbildung } from '../logic/speicher/beispielstand';

const abbildung = beispielAbbildung();

function seite(teil: Partial<Vereinsbestand>): string {
  const wert: Vereinsbestand = {
    stand: {
      datei: 'x',
      sicherungAm: '2026-11-01T09:30:00',
      uebernommenAm: '2026-11-19T10:00:00',
      abbildung,
    },
    beispiel: true,
    fehler: undefined,
    unlesbar: undefined,
    speicher: { art: 'beispiel' },
    uebernehmen: () => undefined,
    bestandSchreiben: () => Promise.resolve(),
    bestandErsetzen: () => undefined,
    nurLesen: false,
    verwerfen: () => undefined,
    ...teil,
  };
  return renderToStaticMarkup(
    createElement(Kontext.Provider, { value: wert }, createElement(Rechnung)),
  );
}

describe('page Rechnung (server-side render smoke test)', () => {
  it('shows the form, the disclaimer and the seller from the club object', () => {
    const html = seite({});
    expect(html).toContain('Rechnung schreiben');
    expect(html).toContain('Technische Erzeugung, keine steuerliche Beratung');
    expect(html).toContain('Musterverein Beispielstadt e.V.');
    expect(html).toContain('Käufer');
    expect(html).toContain('XML laden');
    expect(html).toContain('PDF laden');
    expect(html).toContain('nicht</strong> als PDF/A-3');
  });

  it('lists what is missing and keeps both download buttons disabled', () => {
    const html = seite({});
    expect(html).toContain('Noch nicht vollständig');
    expect(html.match(/<button[^>]*disabled=""[^>]*>(XML|PDF) laden<\/button>/g)).toHaveLength(2);
  });

  it('offers the people of the stock for the buyer', () => {
    expect(seite({})).toContain('Person wählen');
  });

  it('shows a waiting text while the stock loads and the error when it cannot be read', () => {
    expect(seite({ stand: undefined })).toContain('Lade');
    expect(seite({ stand: undefined, fehler: 'kaputt' })).toContain('Bestand nicht lesbar: kaputt');
  });
});
