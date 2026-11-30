// The help's content: complete (every place of the app has a topic), consistent, and naming only
// buttons and fields that exist. A new page, tab or sub-page without a topic fails here.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HILFE_BEREICHE, HILFE_THEMEN } from '../../../src/daten/hilfe';
import {
  hilfeMaengel,
  hilfeThemenSuchen,
  themaFuerOrt,
  themaTexte,
  zitierteNamen,
} from '../../../src/logic/hilfe/hilfe';
import { HILFE_ORTE, UNTERSEITEN } from '../../../src/logic/hilfe/orte';
import { SEITEN, type SeitenId } from '../../../src/logic/navigation/baum';
import { RECHTE_SEITEN } from '../../../src/logic/rechte/seiten';
import { LEERLAUF_MS, PASSPHRASE_MIN } from '../../../src/logic/benutzer/regeln';
import { SPERRE_AB_TAGEN } from '../../../src/logic/geraete/frist';
import { PASSPHRASE_MIN as SICHERUNG_MIN } from '../../../src/logic/speicher/sicherung';

const wurzel = join(__dirname, '../../..');
function dateien(ordner: string): string[] {
  return readdirSync(ordner).flatMap((n) => {
    const p = join(ordner, n);
    return statSync(p).isDirectory() ? dateien(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}
const hilfeOrdner = join(wurzel, 'src', 'daten', 'hilfe');
/** Everything the app shows or names, without the help texts themselves. */
const quelltext = dateien(join(wurzel, 'src'))
  .filter((p) => !p.startsWith(hilfeOrdner))
  .map((p) => readFileSync(p, 'utf8'))
  .join('\n')
  // JSX breaks long texts over lines and inserts {' '}
  .replace(/\{' '\}/g, ' ')
  .replace(/\s+/g, ' ');
const uiQuelltext = dateien(join(wurzel, 'src', 'ui'))
  .map((p) => readFileSync(p, 'utf8'))
  .join('\n');

const text = (id: string) =>
  themaTexte(
    HILFE_THEMEN.find((t) => t.id === id) ?? { id, bereich: '', titel: '', wozu: '' },
  ).join(' ');

describe('the help is complete', () => {
  it('has no defects: every place has exactly one topic, links and areas are known', () => {
    expect(hilfeMaengel(HILFE_BEREICHE, HILFE_THEMEN, HILFE_ORTE)).toEqual([]);
  });
  it('every page of the wheels opens its own topic', () => {
    for (const s of Object.keys(SEITEN) as SeitenId[])
      expect(themaFuerOrt(HILFE_THEMEN, s), s).toBeDefined();
  });
  it('every tab with a right of its own and every sub-page opens its own topic', () => {
    for (const s of RECHTE_SEITEN) expect(themaFuerOrt(HILFE_THEMEN, s), s).toBeDefined();
    for (const s of UNTERSEITEN) expect(themaFuerOrt(HILFE_THEMEN, s), s).toBeDefined();
  });
  it('every place outside the tree is wired in the screens (tab, hook or button)', () => {
    for (const o of HILFE_ORTE.filter((o) => !(o in SEITEN))) {
      const muster = new RegExp(`(hilfe: |useHilfeOrt\\(|ort=)['"]${o}['"]`);
      expect(uiQuelltext, o).toMatch(muster);
    }
  });
  it('every tab row names the help place of each tab (a new tab without one fails)', () => {
    const reiter = [...uiQuelltext.matchAll(/\{ id: '([^']+)', name: '([^']+)'([^}]*)\}/g)];
    expect(reiter.length).toBeGreaterThanOrEqual(6);
    for (const [ganz, , , rest] of reiter) expect(rest, ganz).toMatch(/hilfe: '/);
  });
  it('every page shows „Hilfe zu dieser Seite“ and the wheel has the general help', () => {
    const app = readFileSync(join(wurzel, 'src/ui/App.tsx'), 'utf8');
    expect(app).toContain('<SeitenHilfe seite={seite as SeitenId} />');
    expect(app).toContain("extraAction={{ label: 'Hilfe'");
    const main = readFileSync(join(wurzel, 'src/main.tsx'), 'utf8');
    // outside the login and the lock: help before login and on the lock pages
    expect(main.indexOf('<HilfeAnbieter>')).toBeLessThan(main.indexOf('<SperrWaechter>'));
    expect(main.indexOf('<HilfeAnbieter>')).toBeLessThan(main.indexOf('<NurAngemeldet>'));
  });
});

describe('the help is correct', () => {
  it('names only buttons, fields and texts that exist in the app', () => {
    const fehlen: string[] = [];
    for (const t of HILFE_THEMEN)
      for (const s of themaTexte(t))
        for (const n of zitierteNamen(s))
          if (!quelltext.includes(n.replace(/\s+/g, ' '))) fehlen.push(`${t.id}: „${n}“`);
    expect(fehlen).toEqual([]);
  });
  it('states the numbers the code really uses', () => {
    expect(SICHERUNG_MIN).toBe(PASSPHRASE_MIN);
    expect(text('anmeldung')).toContain(`mindestens ${PASSPHRASE_MIN} Zeichen`);
    expect(text('anmeldung')).toContain(`Nach ${LEERLAUF_MS / 60_000} Minuten`);
    expect(text('sicherung')).toContain(`mindestens ${PASSPHRASE_MIN} Zeichen`);
    expect(text('sperre')).toContain(`Nach ${SPERRE_AB_TAGEN} Tagen`);
  });
  it('every topic says what it is for and has steps, notes or limits', () => {
    for (const t of HILFE_THEMEN) {
      expect(t.wozu.length, t.id).toBeGreaterThan(20);
      expect(
        (t.aufgaben?.length ?? 0) + (t.gutZuWissen?.length ?? 0) + (t.nochNicht?.length ?? 0),
        t.id,
      ).toBeGreaterThan(0);
    }
  });
  it('keeps the old sections (now topics)', () => {
    const ids = HILFE_THEMEN.map((t) => t.id);
    for (const id of [
      'mitglieder',
      'familie',
      'beitraege',
      'abgleich',
      'sicherung',
      'anmeldung',
      'tastatur',
      'grenzen',
      'daten-ort',
      'speicher-voll',
      'tab-doppelt',
      'sperre',
    ])
      expect(ids).toContain(id);
  });
  it('is found by the search', () => {
    const ids = (frage: string) =>
      hilfeThemenSuchen(HILFE_THEMEN, HILFE_BEREICHE, frage).map((t) => t.id);
    expect(ids('buchführung')).toContain('grenzen');
    expect(ids('privates fenster')).toContain('speicher-voll');
    expect(ids('doppelt tab')).toContain('tab-doppelt');
    expect(ids('lastschrift')).toEqual(expect.arrayContaining(['einzug', 'mandate']));
    expect(ids('passwort')).toContain('anmeldung');
    expect(ids('rueckstaende')).toContain('rueckstaende');
  });
});
