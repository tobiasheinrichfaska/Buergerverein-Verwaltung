/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  aufraeumbareKennungen,
  artBeenden,
  artHinzufuegen,
  artenAm,
  dokumentAblegen,
  dokumentArtAendern,
  dokumentEntfernen,
  dokumentUmbenennen,
  dokumentZuordnen,
  dokumentliste,
  verwaisteKennungen,
  STANDARDARTEN,
} from '../../../src/logic/dokumente/dokumente';
import { BestandFehler } from '../../../src/logic/modell/bestand';
import { beispielAbbildung } from '../speicher/beispielstand';

const b0 = beispielAbbildung().bestand;
const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const tag = '2026-11-20';
const zaehler = () => {
  let n = 0;
  return () => `d${++n}`;
};
const personen = [...b0.objekte.values()].filter((o) => o.art === 'person');
const person = personen[0]!.id;
const andere = personen[1]!.id;
const kennung = 'a'.repeat(64);
const neuesDok = {
  name: 'Beitrittserklärung.pdf',
  art: 'beitritt',
  datum: '2026-11-19',
  personId: person,
  kennung,
  groesse: 1234,
  medientyp: 'application/pdf',
};

describe('document types as data', () => {
  it('standard types without stored field', () => {
    expect(artenAm(b0, tag)).toEqual([...STANDARDARTEN]);
  });
  it('add keeps the standard ones, ends by date, never twice', () => {
    const neu = zaehler();
    let b = artHinzufuegen(b0, neu, 'Protokoll', '2026-11-01', wer);
    expect(artenAm(b, tag)).toEqual([...STANDARDARTEN, 'Protokoll']);
    expect(artenAm(b, '2026-10-31')).not.toContain('Protokoll');
    expect(() => artHinzufuegen(b, neu, 'protokoll', tag, wer)).toThrow(BestandFehler);
    expect(() => artHinzufuegen(b, neu, 'kündigung', tag, wer)).toThrow(/gibt es schon/);
    expect(() => artHinzufuegen(b, neu, '  ', tag, wer)).toThrow(BestandFehler);
    b = artBeenden(b, neu, 'Protokoll', '2026-11-30', wer);
    expect(artenAm(b, '2026-11-30')).toContain('Protokoll');
    expect(artenAm(b, '2026-12-01')).not.toContain('Protokoll');
    expect(() => artBeenden(b, neu, 'gibtsnicht', tag, wer)).toThrow(BestandFehler);
    // both changes are in the log with the whole list before and after
    const a = b.protokoll.filter((p) => p.feld === 'dokumentarten');
    expect(a).toHaveLength(2);
    expect(a[1]!.vorher).toEqual(a[0]!.nachher);
  });

  // browser finding 3: „nicht mehr anbieten“ on the day the type was added said „gibt es nicht“
  it('a type added today can be withdrawn today (ended yesterday)', () => {
    const neu = zaehler();
    let b = artHinzufuegen(b0, neu, 'Nachtart', tag, wer);
    expect(artenAm(b, tag)).toContain('Nachtart');
    b = artBeenden(b, neu, 'Nachtart', '2026-11-19', wer);
    expect(artenAm(b, tag)).not.toContain('Nachtart');
    expect(artenAm(b, '2026-11-19')).not.toContain('Nachtart');
    expect(artenAm(b, tag)).toEqual([...STANDARDARTEN]);
    // it can be offered again
    b = artHinzufuegen(b, neu, 'Nachtart', tag, wer);
    expect(artenAm(b, tag)).toContain('Nachtart');
  });
});

describe('file a document', () => {
  it('creates object with fields and references only', () => {
    const { bestand, id } = dokumentAblegen(b0, zaehler(), neuesDok, wer);
    const o = bestand.objekte.get(id)!;
    expect(o.art).toBe('dokument');
    expect(o.bezug).toMatchObject({
      personId: person,
      kennung,
      groesse: '1234',
      medientyp: 'application/pdf',
    });
    const z = dokumentliste(bestand, tag, { personId: person }).find((x) => x.id === id)!;
    expect(z).toMatchObject({
      name: 'Beitrittserklärung.pdf',
      art: 'beitritt',
      datum: '2026-11-19',
      kennung,
    });
    expect(z.inhaltVorgesehen).toBe(true);
  });
  it('refuses unknown type, person, bad date and bad identifier', () => {
    const neu = zaehler();
    expect(() => dokumentAblegen(b0, neu, { ...neuesDok, art: 'x' }, wer)).toThrow(/gibt es nicht/);
    expect(() => dokumentAblegen(b0, neu, { ...neuesDok, personId: 'nix' }, wer)).toThrow(
      BestandFehler,
    );
    expect(() => dokumentAblegen(b0, neu, { ...neuesDok, datum: '2026-02-30' }, wer)).toThrow(
      BestandFehler,
    );
    expect(() => dokumentAblegen(b0, neu, { ...neuesDok, kennung: 'zz' }, wer)).toThrow(
      BestandFehler,
    );
    expect(() => dokumentAblegen(b0, neu, { ...neuesDok, mitgliedschaftId: person }, wer)).toThrow(
      BestandFehler,
    );
  });
  it('the name is cleaned', () => {
    const { bestand, id } = dokumentAblegen(
      b0,
      zaehler(),
      { ...neuesDok, name: '../x/a:b.pdf' },
      wer,
    );
    expect(dokumentliste(bestand, tag).find((z) => z.id === id)!.name).toBe('a_b.pdf');
  });
});

describe('change, move, remove', () => {
  const neu = zaehler();
  const { bestand: b1, id } = dokumentAblegen(b0, neu, neuesDok, wer);
  it('rename and type keep the old values in the history', () => {
    const w2 = { ...wer, am: '2026-11-21T09:00:00' };
    let b = dokumentUmbenennen(b1, neu, id, 'Neu.pdf', w2);
    b = dokumentArtAendern(b, neu, id, 'mandat', w2);
    const z = dokumentliste(b, '2026-11-21').find((x) => x.id === id)!;
    expect(z).toMatchObject({ name: 'Neu.pdf', art: 'mandat' });
    expect(dokumentliste(b, '2026-11-20').find((x) => x.id === id)!.name).toBe(
      'Beitrittserklärung.pdf',
    );
    const aend = b.protokoll.filter((p) => p.objektId === id && p.feld === 'name');
    expect(aend.at(-1)!.vorher[0]!.wert).toBe('Beitrittserklärung.pdf');
    expect(() => dokumentArtAendern(b, neu, id, 'erfunden', w2)).toThrow(BestandFehler);
  });
  it('renaming twice on one day corrects instead of piling up', () => {
    let b = dokumentUmbenennen(b1, neu, id, 'Eins.pdf', wer);
    b = dokumentUmbenennen(b, neu, id, 'Zwei.pdf', wer);
    expect(dokumentliste(b, tag).find((x) => x.id === id)!.name).toBe('Zwei.pdf');
  });
  it('assign to another person from today, history stays', () => {
    const b = dokumentZuordnen(b1, neu, id, { personId: andere }, wer);
    expect(dokumentliste(b, tag, { personId: andere }).map((z) => z.id)).toContain(id);
    expect(dokumentliste(b, tag, { personId: person }).map((z) => z.id)).not.toContain(id);
    expect(() => dokumentZuordnen(b1, neu, id, { personId: 'nix' }, wer)).toThrow(BestandFehler);
  });
  it('remove ends the validity; the object and every entry stay', () => {
    const vorher = b1.objekte.get(id)!.felder;
    const b = dokumentEntfernen(b1, neu, id, '2026-11-20', wer);
    expect(dokumentliste(b, '2026-11-21').map((z) => z.id)).not.toContain(id);
    expect(dokumentliste(b, '2026-11-20').map((z) => z.id)).toContain(id);
    const mit = dokumentliste(b, '2026-11-21', { mitEntfernten: true }).find((z) => z.id === id)!;
    expect(mit.entfernt).toBe(true);
    const o = b.objekte.get(id)!;
    for (const f of Object.keys(vorher)) expect(o.felder[f]).toEqual(vorher[f]);
    expect(b.protokoll.length).toBeGreaterThan(b1.protokoll.length);
    expect(() => dokumentEntfernen(b, neu, id, '2026-11-25', wer)).toThrow(/schon entfernt/);
    expect(verwaisteKennungen(b, '2026-11-21', [kennung])).toEqual([kennung]);
    expect(verwaisteKennungen(b1, '2026-11-21', [kennung])).toEqual([]);
  });
});

// the page „Dokumente“ once offered to delete every stored file when the stock was unreadable (the example club
// is shown then): nothing this stock does not know about may ever be freed
describe('freeing stored contents never touches what the stock does not know', () => {
  const neu = zaehler();
  const { bestand: b1, id } = dokumentAblegen(b0, neu, neuesDok, wer);
  const weg = dokumentEntfernen(b1, neu, id, '2026-11-20', wer);
  const fremd = 'b'.repeat(64);
  const echt = { beispiel: false, unlesbar: undefined };

  it('an unknown content is not an orphan of this stock', () => {
    expect(verwaisteKennungen(b1, '2026-11-21', [fremd])).toEqual([]);
    expect(verwaisteKennungen(weg, '2026-11-21', [fremd, kennung])).toEqual([kennung]);
  });
  it('nothing is offered for the example club or an unreadable stock', () => {
    const frei = (zustand: { beispiel: boolean; unlesbar: string | undefined }) =>
      aufraeumbareKennungen(weg, '2026-11-21', [kennung], zustand);
    expect(frei(echt)).toEqual([kennung]);
    expect(frei({ ...echt, beispiel: true })).toEqual([]);
    expect(frei({ ...echt, unlesbar: 'Prüfsumme' })).toEqual([]);
  });
  it('the page uses the guarded function', () => {
    const seite = readFileSync('src/ui/seiten/Dokumente.tsx', 'utf8');
    expect(seite).toContain('aufraeumbareKennungen(');
    expect(seite).not.toContain('verwaisteKennungen');
  });

  // R6-1: with the sync the stock shown holds the own pending changes. A removal the club later refuses
  // brings the document back, so its file may go only once the confirmed stock no longer needs it
  describe('with the sync, the confirmed stock decides as well', () => {
    const frei = (bestaetigt: typeof b1 | undefined, gezeigt = weg) =>
      aufraeumbareKennungen(gezeigt, '2026-11-21', [kennung], {
        ...echt,
        abgleich: { bestaetigt },
      });
    it('a removal still pending (the club has the document in force) frees nothing', () => {
      expect(frei(b1)).toEqual([]);
    });
    it('once the club confirmed the removal the file can go', () => {
      expect(frei(weg)).toEqual([kennung]);
    });
    it('while the confirmed stock is not known yet nothing is offered', () => {
      expect(frei(undefined)).toEqual([]);
    });
    it('a content a pending own change needs again stays, though the club has it removed', () => {
      const wieder = dokumentAblegen(weg, neu, neuesDok, wer).bestand;
      expect(frei(weg, wieder)).toEqual([]);
    });
    it('the page asks the machine for the confirmed stock, also right before deleting', () => {
      const seite = readFileSync('src/ui/seiten/Dokumente.tsx', 'utf8');
      expect(seite).toContain('abgleich: m');
      expect(seite.match(/\.bestaetigt\(\)/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    });
  });
});

describe('imported SPG documents', () => {
  it('are listed without content', () => {
    const mit = beispielAbbildung({ dokumente: true }).bestand;
    const z = dokumentliste(mit, tag, {});
    expect(z.length).toBeGreaterThan(0);
    expect(z.every((x) => x.kennung === undefined && !x.inhaltVorgesehen)).toBe(true);
    expect(dokumentliste(mit, tag, { suche: 'zzzzzz' })).toEqual([]);
  });
});
