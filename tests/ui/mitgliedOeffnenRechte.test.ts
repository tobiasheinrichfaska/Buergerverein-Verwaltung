import { readFileSync, readdirSync } from 'node:fs';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mitgliederliste } from '../../src/logic/ansichten/mitgliederliste';
import { mitgliedDetail } from '../../src/logic/ansichten/mitgliedDetail';
import type { Bestand } from '../../src/logic/modell/typen';
import { rechteSetzen } from '../../src/logic/rechte/rechte';
import { vorlageAnwenden } from '../../src/logic/rechte/vorlagen';
import { heute } from '../../src/logic/zeit';
import { benutzerNameSetzen } from '../../src/ui/benutzerName';
import { SeiteKontext } from '../../src/ui/rechteKontext';
import { MitgliedDetailSeite } from '../../src/ui/seiten/MitgliedDetail';
import { MitgliedOeffnenHuelle } from '../../src/ui/seiten/MitgliedOeffnenHuelle';
import { beispielAbbildung } from '../logic/speicher/beispielstand';

// UI-2 / UI-18 (owner decision 2026-11-28): the member detail opens only for users who may read
// „Mitglieder“ — whichever page it is opened from — and „Mitglied öffnen“ shows only for them.
const TAG = heute();
const wer = { am: `${TAG}T10:00:00`, von: 'anna', geraet: 'pc' };
const { bestand: beispiel } = beispielAbbildung();

/** carl: „Rückstände“, „Ohne Zahlart“, „Mandate“, „Einzug“, no „Mitglieder“; bert: template „Kassenwart“. */
function mitRechten(): Bestand {
  const c = rechteSetzen(
    beispiel,
    'r1',
    'anna',
    'carl',
    {
      seiten: {
        rueckstaende: { lesen: true, schreiben: true },
        'ohne-zahlart': { lesen: true, schreiben: true },
        mandate: { lesen: true, schreiben: true },
        einzug: { lesen: true, schreiben: true },
      },
      rechteVerwalten: false,
    },
    TAG,
    wer,
  );
  return vorlageAnwenden(c, 'r2', 'anna', 'bert', 'kassenwart', TAG, wer);
}

const stand = { abbildung: { bestand: mitRechten() } };
vi.mock('../../src/ui/bestandKontext', () => ({
  NICHT_UEBERNOMMEN: '',
  GESPEICHERT_WIRD: '',
  useBestand: () => ({
    stand,
    nurLesen: false,
    beispiel: false,
    speicher: { art: 'gespeichert' },
    bestandSchreiben: async () => undefined,
  }),
}));

// a person with a bank account, so the test can see whether bank data leak
const liste = mitgliederliste(beispiel, TAG);
const mitBank = liste.find(
  (z) => (mitgliedDetail(beispiel, z.personId, TAG)?.banken.length ?? 0) > 0,
);
const personId = mitBank?.personId ?? '';
const iban = String(
  mitgliedDetail(beispiel, personId, TAG)?.banken[0]?.felder.find((f) => f.feld === 'iban')?.wert ??
    '',
);
const nachname = mitBank?.nachname ?? '';

const detail = (seite: 'rueckstaende' | 'ohne-zahlart' | 'mandate' | 'mitglieder') =>
  renderToStaticMarkup(
    createElement(
      SeiteKontext.Provider,
      { value: seite },
      createElement(MitgliedDetailSeite, {
        personId,
        onZurueck: () => undefined,
        onOeffnen: () => undefined,
      }),
    ),
  );

/** Is the element starting at `stelle` inside a disabled fieldset? */
function gesperrtBei(markup: string, stelle: number): boolean {
  const offen: boolean[] = [];
  for (const t of markup.slice(0, stelle).matchAll(/<(\/?)fieldset([^>]*)>/g))
    if (t[1]) offen.pop();
    else offen.push(/\sdisabled=/.test(t[2] ?? ''));
  return offen.includes(true);
}

afterEach(() => benutzerNameSetzen(undefined));

describe('member detail without the read right of „Mitglieder“ (UI-2)', () => {
  beforeEach(() => benutzerNameSetzen('carl'));

  it('the example person has bank data (the test would prove nothing otherwise)', () => {
    expect(personId).not.toBe('');
    expect(iban).toMatch(/^[A-Z]{2}\d{2}/);
  });

  for (const seite of ['rueckstaende', 'ohne-zahlart', 'mandate'] as const)
    it(`opened from „${seite}“ shows neither name nor bank data, only the reason`, () => {
      const m = detail(seite);
      expect(m).not.toContain(iban);
      expect(m).not.toContain(nachname);
      expect(m).not.toContain('Beitragskonto');
      expect(m).toContain('role="alert"');
      expect(m).toContain('„Mitglieder“');
      expect(m).toContain('← Zurück');
    });
});

describe('member detail with „Mitglieder“ read only (template „Kassenwart“)', () => {
  beforeEach(() => benutzerNameSetzen('bert'));

  it('opened from „Rückstände“ (write right there) every change is locked like on „Mitglieder“', () => {
    const m = detail('rueckstaende');
    expect(m).toContain(nachname);
    const austritt = m.indexOf('Austritt erfassen');
    expect(austritt).toBeGreaterThan(-1);
    expect(gesperrtBei(m, austritt)).toBe(true);
    const zuordnen = m.indexOf('>Zuordnen<');
    if (zuordnen > -1) expect(gesperrtBei(m, zuordnen)).toBe(true);
  });
});

describe('„Mitglied öffnen“ shows only for users who may read „Mitglieder“ (UI-18)', () => {
  const huelle = (wer: string) => {
    benutzerNameSetzen(wer);
    return renderToStaticMarkup(
      createElement(MitgliedOeffnenHuelle, {
        liste: (onOeffnen?: (personId: string) => void): ReactNode =>
          onOeffnen ? 'KNOPF-DA' : 'KNOPF-FEHLT',
      }),
    );
  };

  it('without the right the list gets no opener (the button is hidden)', () => {
    expect(huelle('carl')).toContain('KNOPF-FEHLT');
  });
  it('with the read right the list gets the opener', () => {
    expect(huelle('bert')).toContain('KNOPF-DA');
  });
});

describe('every path to the member detail goes through the one check', () => {
  const lesen = (p: string) => readFileSync(p, 'utf8');
  const dateien = [
    ...readdirSync('src/ui/seiten').map((f) => `src/ui/seiten/${f}`),
    ...readdirSync('src/ui')
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => `src/ui/${f}`),
  ];

  it('the detail asks the logic layer, not mitgliedDetail directly', () => {
    const s = lesen('src/ui/seiten/MitgliedDetail.tsx');
    expect(s).toContain('mitgliedOeffnen(b, benutzerName(), personId, heute())');
    expect(s).not.toMatch(/\bmitgliedDetail\(/);
    expect(s).toContain('<SeiteKontext.Provider value={MITGLIED_SEITE}>');
  });

  it('only the hosts of the page „Mitglieder“ and the one shell render the detail', () => {
    const nutzer = dateien.filter((p) => /<MitgliedDetailSeite\b/.test(lesen(p))).sort();
    expect(nutzer).toEqual([
      'src/ui/seiten/MitgliedOeffnenHuelle.tsx',
      'src/ui/seiten/Mitglieder.tsx',
      'src/ui/seiten/MitgliederReiter.tsx',
    ]);
  });

  it('„Rückstände“, „Mandate“ and „Einzug“ (with „Zahlart nachtragen“) open members through the shell', () => {
    expect(lesen('src/ui/seiten/RueckstaendeReiter.tsx')).toContain('<MitgliedOeffnenHuelle');
    const app = lesen('src/ui/App.tsx');
    expect(app).toContain(
      'mandate: () => <MitgliedOeffnenHuelle liste={(o) => <Mandate onOeffnen={o} />} />',
    );
    expect(app).toContain(
      'einzug: () => <MitgliedOeffnenHuelle liste={(o) => <Einzug onOeffnen={o} />} />',
    );
    expect(lesen('src/ui/seiten/Einzug.tsx')).toContain('<OhneZahlart onOeffnen={onOeffnen} />');
  });
});
