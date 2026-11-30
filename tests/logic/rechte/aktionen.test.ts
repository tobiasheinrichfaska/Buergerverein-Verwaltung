import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { darf, darfPrueferSetzen, objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND } from '../../../src/logic/modell/typen';
import {
  AKTIONEN_RECHTE,
  AKTION_SEITE,
  aktionSeiten,
  darfAktion,
} from '../../../src/logic/rechte/aktionen';
import { baumFiltern } from '../../../src/logic/rechte/baumFiltern';
import { rechteSetzen } from '../../../src/logic/rechte/rechte';
import { RECHTE_SEITEN } from '../../../src/logic/rechte/seiten';
import { vorlageAnwenden } from '../../../src/logic/rechte/vorlagen';
import { BAUM, seitenIn } from '../../../src/logic/navigation/baum';

const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const TAG = '2026-11-20';

afterEach(() => darfPrueferSetzen(undefined));

describe('actions and pages', () => {
  it('every action named in the pages is in the table', () => {
    const dir = 'src/ui/seiten';
    const gefunden = new Set<string>();
    for (const f of readdirSync(dir)) {
      const text = readFileSync(`${dir}/${f}`, 'utf8');
      for (const m of text.matchAll(/(?:darf\(benutzerName\(\),|ausfuehren\()\s*'([a-z.-]+)'/g))
        gefunden.add(m[1] as string);
      for (const m of text.matchAll(/'(geraet-(?:ent)?sperren|dokument-aendern)'/g))
        gefunden.add(m[1] as string);
    }
    expect(gefunden.size).toBeGreaterThan(10);
    expect(
      [...gefunden].filter((a) => !(a in AKTION_SEITE) && !AKTIONEN_RECHTE.some((r) => r === a)),
    ).toEqual([]);
  });

  it('the table names only known pages', () => {
    for (const seiten of Object.values(AKTION_SEITE))
      for (const s of seiten) expect(RECHTE_SEITEN).toContain(s);
  });

  it('feld-aendern depends on the object', () => {
    let b = objektAnlegen(LEERER_BESTAND, 'v', 'verein');
    b = objektAnlegen(b, 'm', 'mitgliedschaft');
    b = objektAnlegen(b, 'p', 'person');
    expect(aktionSeiten(b, 'feld-aendern', 'v')).toEqual(['vereinsdaten']);
    // the right „Ohne Zahlart“ only fills in the Zahlart, it never changes other membership fields (MIT-4)
    expect(aktionSeiten(b, 'feld-aendern', 'm')).toEqual(['mitglieder']);
    expect(aktionSeiten(b, 'zahlart-nachtragen', 'm')).toEqual(['einzug', 'ohne-zahlart']);
    expect(aktionSeiten(b, 'feld-aendern', 'p')).toEqual(['mitglieder']);
    expect(aktionSeiten(b, 'auswertung.definieren', 'auswertung:geburtstage')).toEqual([
      'geburtstage',
    ]);
  });

  it('darfAktion: everything without rights; with rights by page write right', () => {
    expect(darfAktion(LEERER_BESTAND, 'x', 'zahlung-buchen', TAG)).toBe(true);
    const b = vorlageAnwenden(LEERER_BESTAND, 'k1', 'anna', 'kasse', 'kassenwart', TAG, wer);
    expect(darfAktion(b, 'kasse', 'zahlung-buchen', TAG)).toBe(true);
    expect(darfAktion(b, 'kasse', 'einwilligung.erteilen', TAG)).toBe(false);
    expect(darfAktion(b, 'kasse', 'unbekannte-aktion', TAG)).toBe(false);
    expect(darfAktion(b, 'kasse', 'benutzer-anlegen', TAG)).toBe(false);
    expect(darfAktion(b, 'anna', 'benutzer-anlegen', TAG)).toBe(true);
    expect(darfAktion(b, 'anna', 'unbekannte-aktion', TAG)).toBe(false);
  });

  it('read-only on the page is no write for the action', () => {
    const b = vorlageAnwenden(LEERER_BESTAND, 'k2', 'anna', 'les', 'lesezugriff', TAG, wer);
    expect(darfAktion(b, 'les', 'zahlung-buchen', TAG)).toBe(false);
  });

  // UI-14: the page „Abgleich“ read files in (proposals) and trusted devices without asking for a right
  it('reading a file in and trusting a device need the write right of „Abgleich“', () => {
    const mit = (schreiben: boolean) =>
      rechteSetzen(
        LEERER_BESTAND,
        'k4',
        'anna',
        'bert',
        { seiten: { abgleich: { lesen: true, schreiben } }, rechteVerwalten: false },
        TAG,
        wer,
      );
    for (const aktion of ['abgleich-einlesen', 'geraet-vertrauen']) {
      expect(darfAktion(mit(true), 'bert', aktion, TAG)).toBe(true);
      expect(darfAktion(mit(false), 'bert', aktion, TAG)).toBe(false);
    }
  });

  it('darf stays yes until a rule is installed, then follows it', () => {
    expect(darf('x', 'zahlung-buchen')).toBe(true);
    const b = rechteSetzen(
      LEERER_BESTAND,
      'k3',
      'anna',
      'bert',
      { seiten: {}, rechteVerwalten: false },
      TAG,
      wer,
    );
    darfPrueferSetzen((u, a, o) => darfAktion(b, u, a, TAG, o));
    expect(darf('bert', 'zahlung-buchen')).toBe(false);
    expect(darf('anna', 'zahlung-buchen')).toBe(true);
    darfPrueferSetzen(undefined);
    expect(darf('bert', 'zahlung-buchen')).toBe(true);
  });
});

describe('filtering the tree', () => {
  it('keeps pages with a read right, drops empty areas, leaves the tree alone', () => {
    const vorher = JSON.stringify(BAUM);
    const f = baumFiltern(BAUM, (s) => s === 'einzug' || s === 'mandate');
    expect(seitenIn(f)).toEqual(['mandate', 'einzug']);
    expect(f.kinder?.map((k) => k.id)).toEqual(['sepa']);
    expect(JSON.stringify(BAUM)).toBe(vorher);
  });
  it('everything allowed gives the same pages', () => {
    expect(seitenIn(baumFiltern(BAUM, () => true))).toEqual(seitenIn(BAUM));
  });
  it('nothing allowed gives no areas', () => {
    expect(baumFiltern(BAUM, () => false).kinder).toEqual([]);
  });
});
