/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { describe, expect, it } from 'vitest';
import {
  dokumentAblegen,
  dokumentUmbenennen,
  dokumentliste,
} from '../../../src/logic/dokumente/dokumente';
import { BestandFehler } from '../../../src/logic/modell/bestand';
import { beispielstand } from '../speicher/beispielstand';

const b0 = beispielstand().abbildung.bestand;
const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
const tag = '2026-11-20';
const zaehler = () => {
  let n = 0;
  return () => `u${++n}`;
};
const person = [...b0.objekte.values()].find((o) => o.art === 'person')!.id;

/** A document filed under `name` (kept as given; the name is only cleaned, not checked, here). */
function mit(name: string) {
  const neu = zaehler();
  const { bestand, id } = dokumentAblegen(
    b0,
    neu,
    {
      name,
      art: 'sonstiges',
      datum: '2026-11-19',
      personId: person,
      kennung: 'b'.repeat(64),
      groesse: 1234,
      medientyp: 'application/pdf',
    },
    wer,
  );
  return { b: bestand, id, neu };
}

const namePlus = (b: ReturnType<typeof mit>['b'], id: string) =>
  dokumentliste(b, tag).find((z) => z.id === id)!.name;

describe('renaming keeps the file kind (extension)', () => {
  it('a name without extension may get an allowed one', () => {
    const { b, id, neu } = mit('Protokoll');
    const nach = dokumentUmbenennen(b, neu, id, 'Protokoll.pdf', wer);
    expect(namePlus(nach, id)).toBe('Protokoll.pdf');
  });

  it('a name without extension may not get a forbidden one', () => {
    const { b, id, neu } = mit('Protokoll');
    expect(() => dokumentUmbenennen(b, neu, id, 'x.exe', wer)).toThrow(BestandFehler);
    expect(() => dokumentUmbenennen(b, neu, id, 'x.exe', wer)).toThrow(/„.exe“/);
  });

  it('changing an extension is refused and names both extensions', () => {
    const { b, id, neu } = mit('a.pdf');
    expect(() => dokumentUmbenennen(b, neu, id, 'a.png', wer)).toThrow(
      'Die Dateiendung darf nicht von „.pdf“ zu „.png“ geändert werden.',
    );
  });

  it('removing an extension is refused and names the old one', () => {
    const { b, id, neu } = mit('a.pdf');
    expect(() => dokumentUmbenennen(b, neu, id, 'a', wer)).toThrow(BestandFehler);
    expect(() => dokumentUmbenennen(b, neu, id, 'a', wer)).toThrow(/„.pdf“/);
  });

  it('the same extension in another case and a changed base name are allowed', () => {
    const { b, id, neu } = mit('a.pdf');
    const nach = dokumentUmbenennen(b, neu, id, 'Neu.PDF', wer);
    expect(namePlus(nach, id)).toBe('Neu.PDF');
  });
});
