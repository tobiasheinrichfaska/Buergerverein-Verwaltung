import { describe, expect, it } from 'vitest';
import {
  hilfeMaengel,
  hilfeThemenSuchen,
  inhaltsverzeichnis,
  sucheNormal,
  themaFuerOrt,
  themaMitId,
  themaTexte,
  verwandteThemen,
  verweisendeThemen,
  zitierteNamen,
  type HilfeBereich,
  type Hilfethema,
} from '../../../src/logic/hilfe/hilfe';
import {
  HILFE_ORTE,
  UNTERORTE,
  UNTERSEITEN,
  istHilfeOrt,
  wegeZu,
} from '../../../src/logic/hilfe/orte';
import { SEITEN } from '../../../src/logic/navigation/baum';
import { RECHTE_SEITEN } from '../../../src/logic/rechte/seiten';

const bereiche: HilfeBereich[] = [
  { id: 'b1', titel: 'Erste Schritte', beschreibung: 'Anfang' },
  { id: 'b2', titel: 'Geld', beschreibung: 'Beiträge' },
  { id: 'leer', titel: 'Leer', beschreibung: 'ohne Thema' },
];
const themen: Hilfethema[] = [
  {
    id: 'gebuehr',
    bereich: 'b2',
    titel: 'Gebühren',
    orte: ['beitraege'],
    wozu: 'Der Beitrag wird jährlich eingezogen.',
    stichwoerter: ['Müller'],
    verwandt: ['anmelden'],
  },
  {
    id: 'anmelden',
    bereich: 'b1',
    titel: 'Anmelden',
    orte: ['anmeldung', 'benutzer'],
    wozu: 'Eine Passphrase schützt den Zugang.',
    aufgaben: [{ titel: 'Schritt', schritte: ['„Anmelden“ wählen.'] }],
  },
  {
    id: 'mahnen',
    bereich: 'b2',
    titel: 'Mahnen',
    wozu: 'Wer nicht zahlt, bekommt eine Gebühr genannt.',
    gutZuWissen: ['Die Gebühren stehen im Schreiben.'],
    verwandt: ['gebuehr'],
  },
];

describe('table of contents', () => {
  it('follows the order of the areas, keeps the data order inside, drops empty areas', () => {
    const g = inhaltsverzeichnis(bereiche, themen);
    expect(g.map((x) => x.bereich.id)).toEqual(['b1', 'b2']);
    expect(g[1]?.themen.map((t) => t.id)).toEqual(['gebuehr', 'mahnen']);
  });
});

describe('lookup', () => {
  it('finds the topic of a place, none for an unknown place or no place', () => {
    expect(themaFuerOrt(themen, 'benutzer')?.id).toBe('anmelden');
    expect(themaFuerOrt(themen, 'beitraege')?.id).toBe('gebuehr');
    expect(themaFuerOrt(themen, 'mandate')).toBeUndefined();
    expect(themaFuerOrt(themen, undefined)).toBeUndefined();
    expect(themaMitId(themen, 'mahnen')?.titel).toBe('Mahnen');
    expect(themaMitId(themen, 'gibtsnicht')).toBeUndefined();
  });
  it('related topics in the given order, and the topics pointing here', () => {
    const geb = themaMitId(themen, 'gebuehr') as Hilfethema;
    expect(verwandteThemen(themen, geb).map((t) => t.id)).toEqual(['anmelden']);
    // „mahnen“ names „gebuehr“, „gebuehr“ does not name „mahnen“: shown as „Siehe auch“ there
    expect(verweisendeThemen(themen, geb).map((t) => t.id)).toEqual(['mahnen']);
    const anm = themaMitId(themen, 'anmelden') as Hilfethema;
    expect(verweisendeThemen(themen, anm).map((t) => t.id)).toEqual(['gebuehr']);
  });
  it('unknown related ids are left out', () => {
    const t: Hilfethema = { id: 'x', bereich: 'b1', titel: 'X', wozu: 'x', verwandt: ['weg'] };
    expect(verwandteThemen([t], t)).toEqual([]);
  });
});

describe('search', () => {
  it('an empty search finds nothing (the table of contents is shown)', () => {
    expect(hilfeThemenSuchen(themen, bereiche, '   ')).toEqual([]);
  });
  it('ignores case, umlauts and sharp s; written-out umlauts match too', () => {
    expect(hilfeThemenSuchen(themen, bereiche, 'GEBUEHREN').map((t) => t.id)).toContain('gebuehr');
    expect(hilfeThemenSuchen(themen, bereiche, 'mueller').map((t) => t.id)).toEqual(['gebuehr']);
    expect(hilfeThemenSuchen(themen, bereiche, 'PASSPHRASE').map((t) => t.id)).toEqual([
      'anmelden',
    ]);
    expect(sucheNormal('Straße Ä')).toBe('strasse a');
  });
  it('every word must occur; area titles, steps and notes count', () => {
    expect(hilfeThemenSuchen(themen, bereiche, 'erste passphrase').map((t) => t.id)).toEqual([
      'anmelden',
    ]);
    expect(hilfeThemenSuchen(themen, bereiche, 'schreiben').map((t) => t.id)).toEqual(['mahnen']);
    expect(hilfeThemenSuchen(themen, bereiche, 'passphrase gebühr')).toEqual([]);
  });
  it('a hit in title or key words comes first, the rest keeps the data order', () => {
    // „Gebühr“: in the title of „gebuehr“, only in the text of „mahnen“
    expect(hilfeThemenSuchen([...themen].reverse(), bereiche, 'gebühr').map((t) => t.id)).toEqual([
      'gebuehr',
      'mahnen',
    ]);
  });
});

describe('quoted names', () => {
  it('finds every name in German quotes', () => {
    expect(zitierteNamen('„Speichern“ oder „Ja, buchen“ wählen, nicht "x"')).toEqual([
      'Speichern',
      'Ja, buchen',
    ]);
    expect(zitierteNamen('ohne')).toEqual([]);
  });
  it('the texts of a topic include title, purpose, steps and notes', () => {
    expect(themaTexte(themen[1] as Hilfethema)).toEqual([
      'Anmelden',
      'Eine Passphrase schützt den Zugang.',
      'Schritt',
      '„Anmelden“ wählen.',
    ]);
  });
});

describe('checking the help data', () => {
  const orte = ['beitraege', 'anmeldung', 'benutzer'] as const;
  it('finds nothing in sound data', () => {
    expect(hilfeMaengel(bereiche.slice(0, 2), themen, orte)).toEqual([]);
  });
  it('names a place without topic and a place with two', () => {
    expect(hilfeMaengel(bereiche.slice(0, 2), themen, [...orte, 'mandate'])).toEqual([
      'Ort mandate ohne Thema',
    ]);
    const zwei = [...themen, { ...themen[2], id: 'z', orte: ['benutzer'] } as Hilfethema];
    expect(hilfeMaengel(bereiche.slice(0, 2), zwei, orte)).toContain('Ort benutzer hat 2 Themen');
  });
  it('names duplicate and unknown ids, empty texts and empty tasks', () => {
    const kaputt: Hilfethema[] = [
      ...themen,
      { id: 'mahnen', bereich: 'b9', titel: ' ', wozu: 'x', verwandt: ['nix', 'mahnen'] },
      { id: 'a', bereich: 'b1', titel: 'A', wozu: 'a', aufgaben: [{ titel: 'T', schritte: [] }] },
      { id: 'o', bereich: 'b1', titel: 'O', wozu: 'o', orte: ['mandate'] },
    ];
    const m = hilfeMaengel(bereiche, kaputt, orte);
    expect(m).toEqual(
      expect.arrayContaining([
        'Thema mahnen doppelt',
        'Thema mahnen: Bereich b9 unbekannt',
        'Thema mahnen: verwandtes Thema nix unbekannt',
        'Thema mahnen verweist auf sich selbst',
        'Thema mahnen: leerer Text',
        'Thema a: Aufgabe ohne Schritte',
        'Thema o: Ort mandate unbekannt',
        'Bereich leer ohne Thema',
      ]),
    );
    expect(hilfeMaengel([...bereiche, bereiche[0] as HilfeBereich], themen, orte)).toContain(
      'Bereich b1 doppelt',
    );
  });
});

describe('places of the app', () => {
  it('every page of the tree, every tab with a right and every sub-page is a place, once', () => {
    for (const s of Object.keys(SEITEN)) expect(HILFE_ORTE).toContain(s);
    for (const s of RECHTE_SEITEN) expect(HILFE_ORTE).toContain(s);
    for (const s of UNTERSEITEN) expect(HILFE_ORTE).toContain(s);
    expect(new Set(HILFE_ORTE).size).toBe(HILFE_ORTE.length);
    expect(istHilfeOrt('familien')).toBe(true);
    expect(istHilfeOrt('gibtsnicht')).toBe(false);
  });
  it('every place outside the tree says where it lives', () => {
    for (const o of HILFE_ORTE.filter((o) => !(o in SEITEN)))
      expect(Object.keys(UNTERORTE)).toContain(o);
  });
  it('gives the way through the wheels', () => {
    expect(wegeZu('dubletten')).toEqual(['Mitglieder › Dubletten']);
    expect(wegeZu('familien')).toEqual(['Mitglieder › Mitglieder › Reiter „Familien“']);
    expect(wegeZu('mahnvorlagen')).toEqual(['SEPA › Läufe › Reiter „Vorlagen“']);
    expect(wegeZu('anmeldung')).toEqual(['vor der Anmeldung, beim Start der App']);
    expect(wegeZu('hilfe')).toEqual(['Ich › Hilfe']);
  });
});
