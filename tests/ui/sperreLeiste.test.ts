// The bar and the section of the write lock, rendered to static markup (no React testing library in the repo):
// what a user reads and which buttons exist in each state. Behaviour is tested at the service.
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SperreDienst } from '../../src/io/sperre';
import type { SperreAnsicht } from '../../src/io/sperre';
import { oberflaeche } from '../../src/logic/sperre/oberflaeche';
import { OFFLINE_HINWEIS } from '../../src/logic/sperre/offline';
import type { SperreZustand } from '../../src/logic/sperre/zustand';
import { SperrLeiste } from '../../src/ui/SperrLeiste';
import { SperreAbschnitt } from '../../src/ui/seiten/SperreAbschnitt';
import { SperreKontext } from '../../src/ui/sperreKontext';

const T0 = Date.UTC(2026, 10, 21, 14, 5) / 1000;

const mit = (z: SperreZustand, extra: Partial<SperreAnsicht> = {}, dienst = true) => {
  const ansicht: SperreAnsicht = {
    zustand: z,
    oberflaeche: oberflaeche(z, T0 + 600, 'UTC'),
    rueckfrage: false,
    jetzt: T0 + 600,
    zone: 'UTC',
    ...extra,
  };
  return (k: ReactElement) =>
    renderToStaticMarkup(
      createElement(
        SperreKontext.Provider,
        { value: { dienst: dienst ? ({} as SperreDienst) : undefined, ansicht } },
        k,
      ),
    );
};

describe('SperrLeiste', () => {
  it('renders nothing without the regime (the app as before)', () => {
    expect(mit({ art: 'inaktiv' })(createElement(SperrLeiste))).toBe('');
    expect(mit({ art: 'inaktiv' })(createElement(SperreAbschnitt))).toBe('');
  });
  it('another user writes: reading mode with the name and the time', () => {
    const h = mit({ art: 'fremd-online', benutzer: 'Anna', seit: T0 })(createElement(SperrLeiste));
    expect(h).toContain('Lesemodus – Anna schreibt gerade seit 14:05.');
    expect(h).toContain('Sperre aufheben');
    expect(h).not.toContain('>Schreiben<');
  });
  it('free: „Schreiben“; own lock: „Fertig“', () => {
    expect(mit({ art: 'frei' })(createElement(SperrLeiste))).toContain('>Schreiben<');
    const h = mit({ art: 'meine-online', seit: T0, ohneKontaktS: 0 })(createElement(SperrLeiste));
    expect(h).toContain('>Fertig<');
    expect(h).not.toContain('>Schreiben<');
  });
  it('a lost lock says the input stays as a draft', () => {
    const h = mit({ art: 'verloren', grund: 'andere', durch: 'Anna' })(createElement(SperrLeiste));
    expect(h).toContain('Entwurf');
    expect(h).toContain('Verstanden');
  });
  it('asks after 60 minutes', () => {
    const h = mit(
      { art: 'meine-online', seit: T0, ohneKontaktS: 0 },
      { rueckfrage: true },
    )(createElement(SperrLeiste));
    expect(h).toContain('Weiterschreiben?');
  });
});

describe('SperreAbschnitt (Seite Geräte)', () => {
  it('shows the notice word for word and offers the lock for 1 to 7 days, 2 as proposed', () => {
    const h = mit({ art: 'frei' })(createElement(SperreAbschnitt));
    expect(h).toContain(OFFLINE_HINWEIS);
    expect(h).toContain('Offline-Sperre beantragen');
    expect(h).toContain('2 Tage (vorgesehen)');
    expect(h).toContain('7 Tage');
    expect(h).not.toContain('8 Tage');
  });
  it('own offline lock: return button and the day reminder', () => {
    const h = mit({ art: 'meine-offline', seit: T0, bis: T0 + 2 * 86_400, ohneKontakt: true })(
      createElement(SperreAbschnitt),
    );
    expect(h).toContain('Offline-Sperre zurückgeben');
    expect(h).not.toContain('beantragen');
  });
  it('somebody else offline: who, since when, overdue; lift button', () => {
    const z: SperreZustand = {
      art: 'fremd-offline',
      benutzer: 'Anna',
      seit: T0 - 3 * 86_400,
      bis: T0 - 86_400,
    };
    const h = mit(z)(createElement(SperreAbschnitt));
    expect(h).toContain('Anna arbeitet offline seit');
    expect(h).toContain('überfällig');
    expect(h).toContain('Sperre aufheben');
  });
});
