import { describe, expect, it } from 'vitest';
import { oberflaeche } from '../../../src/logic/sperre/oberflaeche';
import {
  OFFLINE_HINWEIS,
  dauerGueltig,
  eigeneOfflineMeldung,
  fremdeOfflineMeldung,
  offlineBis,
  offlineStufe,
  zeitText,
} from '../../../src/logic/sperre/offline';
import { sperreBewerten, schreibenErlaubt, type Gehalten } from '../../../src/logic/sperre/zustand';
import {
  HOECHSTDAUER_MS,
  RUECKFRAGE_MS,
  RUHE_MS,
  SIGNAL_MS,
  taktEntscheiden,
  vollstandBeiFreigabeFaellig,
} from '../../../src/logic/sperre/zeiten';

const TAG = 86_400;
const T0 = Date.UTC(2026, 10, 21, 14, 5) / 1000; // 21.11.2026 14:05 UTC
const marke = 'a'.repeat(32);
const meineOn: Gehalten = { marke, art: 'online', benutzer: 'tobias', seit: T0, bis: null };
const meineOff: Gehalten = {
  marke,
  art: 'offline',
  benutzer: 'tobias',
  seit: T0,
  bis: T0 + 2 * TAG,
};
const frei = { sperre: { frei: true } as const, kopf: 5, serverzeit: T0 };
const fremd = (art: 'online' | 'offline', bis: number | null = null) => ({
  sperre: {
    frei: false,
    art,
    benutzer: 'Anna',
    seit: T0,
    sekundenSeitKontakt: 1,
    bis,
    basisNr: 5,
  } as const,
  kopf: 5,
  serverzeit: T0 + 60,
});

describe('sperreBewerten', () => {
  it('is inactive when the regime is off, whatever else is known', () => {
    const z = sperreBewerten({ aktiv: false, antwort: fremd('online'), gehalten: meineOn });
    expect(z).toEqual({ art: 'inaktiv' });
    expect(schreibenErlaubt(z)).toBe(true);
  });

  it('is unknown before the first answer and after a failure; read-only', () => {
    expect(sperreBewerten({ aktiv: true })).toEqual({ art: 'unbekannt', grund: 'laedt' });
    const z = sperreBewerten({ aktiv: true, fehler: 'netz' });
    expect(z).toEqual({ art: 'unbekannt', grund: 'netz' });
    expect(schreibenErlaubt(z)).toBe(false);
    expect(sperreBewerten({ aktiv: true, fehler: 'sitzung' })).toEqual({
      art: 'unbekannt',
      grund: 'sitzung',
    });
  });

  it('tells free, foreign online and foreign offline', () => {
    expect(sperreBewerten({ aktiv: true, antwort: frei })).toEqual({ art: 'frei' });
    expect(sperreBewerten({ aktiv: true, antwort: fremd('online') })).toEqual({
      art: 'fremd-online',
      benutzer: 'Anna',
      seit: T0,
    });
    expect(sperreBewerten({ aktiv: true, antwort: fremd('offline', T0 + TAG) })).toEqual({
      art: 'fremd-offline',
      benutzer: 'Anna',
      seit: T0,
      bis: T0 + TAG,
    });
  });

  it('holds mine while the server says so, also without an answer (offline lock stays by design)', () => {
    const gut = {
      ...frei,
      sperre: fremd('online').sperre,
      meine: { gueltig: true, aufgehoben: false },
    };
    expect(sperreBewerten({ aktiv: true, antwort: gut, gehalten: meineOn }).art).toBe(
      'meine-online',
    );
    expect(sperreBewerten({ aktiv: true, gehalten: meineOn }).art).toBe('meine-online');
    const off = sperreBewerten({ aktiv: true, gehalten: meineOff });
    expect(off).toEqual({ art: 'meine-offline', seit: T0, bis: T0 + 2 * TAG, ohneKontakt: true });
    expect(schreibenErlaubt(off)).toBe(true);
  });

  it('is lost when the server no longer knows the mark, lifted when it was lifted', () => {
    const verl = { ...fremd('online'), meine: { gueltig: false, aufgehoben: false } };
    expect(sperreBewerten({ aktiv: true, antwort: verl, gehalten: meineOn })).toEqual({
      art: 'verloren',
      grund: 'andere',
      durch: 'Anna',
    });
    const abgel = { ...frei, meine: { gueltig: false, aufgehoben: false } };
    expect(sperreBewerten({ aktiv: true, antwort: abgel, gehalten: meineOn })).toEqual({
      art: 'verloren',
      grund: 'abgelaufen',
    });
    const auf = { ...frei, meine: { gueltig: false, aufgehoben: true } };
    const z = sperreBewerten({ aktiv: true, antwort: auf, gehalten: meineOff });
    expect(z).toEqual({ art: 'aufgehoben' });
    expect(schreibenErlaubt(z)).toBe(false);
  });
});

describe('Zeitregeln', () => {
  const basis = {
    jetzt: 1_000_000,
    seit: 1_000_000,
    letztesSignal: 1_000_000,
    letzteAktivitaet: 1_000_000,
    ungespeichert: false,
  };
  it('sends a sign of life every 45 s while the user types', () => {
    expect(taktEntscheiden({ ...basis, jetzt: basis.jetzt + SIGNAL_MS - 1 })).toBe('nichts');
    expect(
      taktEntscheiden({
        ...basis,
        jetzt: basis.jetzt + SIGNAL_MS,
        letzteAktivitaet: basis.jetzt + SIGNAL_MS - 1000,
      }),
    ).toBe('signal');
  });
  it('lets go after a few quiet minutes, unless changes are unsaved', () => {
    const still = { ...basis, jetzt: basis.jetzt + RUHE_MS };
    expect(taktEntscheiden(still)).toBe('freigeben');
    expect(taktEntscheiden({ ...still, ungespeichert: true })).toBe('signal');
  });
  it('asks after 60 minutes and lets go when nobody answers', () => {
    const lang = {
      ...basis,
      jetzt: basis.jetzt + HOECHSTDAUER_MS,
      letzteAktivitaet: basis.jetzt + HOECHSTDAUER_MS,
    };
    expect(taktEntscheiden(lang)).toBe('rueckfrage');
    expect(taktEntscheiden({ ...lang, rueckfrageSeit: lang.jetzt - 1000 })).toBe('nichts');
    expect(taktEntscheiden({ ...lang, rueckfrageSeit: lang.jetzt - RUECKFRAGE_MS })).toBe(
      'freigeben',
    );
  });
  it('a full state is due after 200 packages or a day, only with something new', () => {
    const l = { eingang: 100, zeitMs: 0 };
    expect(vollstandBeiFreigabeFaellig(undefined, 0, 0)).toBe(false);
    expect(vollstandBeiFreigabeFaellig(undefined, 3, 0)).toBe(true);
    expect(vollstandBeiFreigabeFaellig(l, 100, 10 ** 12)).toBe(false);
    expect(vollstandBeiFreigabeFaellig(l, 150, 1000)).toBe(false);
    expect(vollstandBeiFreigabeFaellig(l, 300, 1000)).toBe(true);
    expect(vollstandBeiFreigabeFaellig(l, 101, 86_400_000)).toBe(true);
  });
});

describe('Offline-Sperre: Dauer und Erinnerungen', () => {
  it('keeps the wording of the notice', () => {
    expect(OFFLINE_HINWEIS).toBe(
      'Für eine Offline-Bearbeitung sind 2 Tage vorgesehen. Ab 7 Tagen wird es ein Problem (alle anderen können so lange nicht schreiben). Nach 10 Tagen ohne Verbindung löscht dieses Gerät seine Daten, und Ihre Änderungen sind verloren.',
    );
  });
  it('accepts 1 to 7 days, the end is that many days ahead', () => {
    expect([0, 1, 7, 8, 2.5].map(dauerGueltig)).toEqual([false, true, true, false, false]);
    expect(offlineBis(T0, 2)).toBe(T0 + 2 * TAG);
    expect(() => offlineBis(T0, 8)).toThrow();
  });
  it('reminds from day 2, 7, 8 and 10', () => {
    const stufe = (tage: number) => offlineStufe(T0, T0 + tage * TAG);
    expect([0, 1, 2, 6, 7, 8, 9, 10, 12].map(stufe)).toEqual([
      'geplant',
      'geplant',
      'laenger',
      'laenger',
      'problem',
      'loeschung',
      'loeschung',
      'verloren',
      'verloren',
    ]);
    const text = (tage: number) =>
      eigeneOfflineMeldung(T0, T0 + 2 * TAG, T0 + tage * TAG, 'UTC').text;
    expect(text(0)).toContain('Du arbeitest offline');
    expect(text(2)).toContain('länger als vorgesehen');
    expect(text(7)).toContain('Es wird ein Problem');
    expect(text(8)).toContain('In 2 Tagen löscht sich dieses Gerät');
    expect(text(9)).toContain('In 1 Tag löscht sich dieses Gerät');
    expect(text(10)).toContain('verloren');
  });
  it('shows others who works offline, since when, until when, and „überfällig“', () => {
    const ok = fremdeOfflineMeldung('Anna', T0, T0 + 2 * TAG, T0 + TAG, 'UTC');
    expect(ok.ueberfaellig).toBe(false);
    expect(ok.text).toBe('Anna arbeitet offline seit Sa., 21.11., 14:05 bis Mo., 23.11., 14:05.');
    const spaet = fremdeOfflineMeldung('Anna', T0, T0 + 2 * TAG, T0 + 3 * TAG, 'UTC');
    expect(spaet.ueberfaellig).toBe(true);
    expect(spaet.text).toContain('überfällig');
  });
  it('writes the clock time alone on the same day', () => {
    expect(zeitText(T0, T0 + 600, 'UTC')).toBe('14:05');
  });
});

describe('oberflaeche', () => {
  const jetzt = T0 + 600;
  it('shows nothing and allows everything without the regime', () => {
    const o = oberflaeche({ art: 'inaktiv' }, jetzt);
    expect([o.aktiv, o.nurLesen, o.text]).toEqual([false, false, '']);
  });
  it('says who writes since when, and is read-only', () => {
    const o = oberflaeche({ art: 'fremd-online', benutzer: 'Anna', seit: T0 }, jetzt, 'UTC');
    expect(o.text).toBe('Lesemodus – Anna schreibt gerade seit 14:05.');
    expect(o.nurLesen).toBe(true);
    expect(o.knoepfe).toMatchObject({ schreiben: false, aufheben: true });
  });
  it('offers „Schreiben“ when free and „Fertig“ for the holder', () => {
    expect(oberflaeche({ art: 'frei' }, jetzt).knoepfe.schreiben).toBe(true);
    const o = oberflaeche({ art: 'meine-online', seit: T0, ohneKontaktS: 0 }, jetzt, 'UTC');
    expect([o.nurLesen, o.knoepfe.fertig, o.stufe]).toEqual([false, true, 'ok']);
  });
  it('a lost lock says the input stays as a draft', () => {
    const o = oberflaeche({ art: 'verloren', grund: 'andere', durch: 'Anna' }, jetzt);
    expect(o.text).toContain('Anna schreibt jetzt');
    expect(o.text).toContain('Entwurf');
    expect(o.nurLesen).toBe(true);
  });
  it('an overdue foreign offline lock is a warning', () => {
    const o = oberflaeche(
      { art: 'fremd-offline', benutzer: 'Anna', seit: T0, bis: T0 + 10 },
      jetzt,
      'UTC',
    );
    expect(o.stufe).toBe('warnung');
    expect(o.text).toContain('überfällig');
  });
});

import { aufhebenFrage, dauerWorte } from '../../../src/logic/sperre/oberflaeche';

describe('aufhebenFrage', () => {
  it('names holder and duration; nothing to lift when it is free or mine', () => {
    const jetzt = T0 + 3 * 3600;
    const q = aufhebenFrage({ art: 'fremd-online', benutzer: 'Anna', seit: T0 }, jetzt, 'UTC');
    expect(q).toContain('Anna schreibt seit 14:05 (3 Stunden)');
    const o = aufhebenFrage(
      { art: 'fremd-offline', benutzer: 'Anna', seit: T0, bis: T0 + TAG },
      T0 + 2 * TAG,
      'UTC',
    );
    expect(o).toContain('Anna arbeitet offline seit');
    expect(o).toContain('überfällig');
    expect(o).toContain('schon 2 Tage');
    expect(aufhebenFrage({ art: 'frei' }, jetzt)).toBeUndefined();
    expect(
      aufhebenFrage({ art: 'meine-online', seit: T0, ohneKontaktS: 0 }, jetzt),
    ).toBeUndefined();
  });
  it('spans in words', () => {
    expect([30, 600, 3600, 7200, 86_400, 3 * 86_400].map(dauerWorte)).toEqual([
      'weniger als 2 Minuten',
      '10 Minuten',
      '1 Stunde',
      '2 Stunden',
      '1 Tag',
      '3 Tage',
    ]);
  });
});
