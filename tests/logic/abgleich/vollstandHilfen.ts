// Helpers for the tests of the application state and the full state: a chain of transactions with a bit of
// everything (changes, an object creation with a uniqueness key, a proposal, a held-back transaction).
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import {
  anwendStandNeu,
  eingaengeAnwenden,
  type AnwendKontext,
  type AnwendStand,
  type Eingangsvorgang,
} from '../../../src/logic/abgleich/anwenden';
import type { Packer } from '../../../src/logic/abgleich/vollstand';
import {
  vorgangErzeugen,
  vorgangSignieren,
  type TeilInhalt,
  type Vorgang,
  type VorgangEingabe,
  type VorgangSignierer,
} from '../../../src/logic/abgleich/vorgang';
import {
  geraetecodeAus,
  schluesselErzeugen,
  type Geraetecode,
  type Schluesselpaare,
} from '../../../src/logic/echtheit/geraetecode';
import { signiererAus } from '../../../src/logic/echtheit/pruefen';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Eintrag } from '../../../src/logic/modell/typen';

export const AM = '2026-11-20T10:00:00';
export const TAG = '2026-11-20';
export const KT: AnwendKontext = { tag: TAG };
export const VEREIN = 'v-1';
const fest = (n: number) => new Uint8Array(n).fill(5);

export const eintrag = (wert: Eintrag['wert']): Eintrag => ({
  wert,
  erfasstAm: AM,
  quelle: 'app',
});

/** Node's zlib instead of the browser's streams (the logic only sees the interface). */
export const zlibPacker: Packer = {
  packen: async (k) => new Uint8Array(deflateRawSync(k)),
  entpacken: async (g, max) => new Uint8Array(inflateRawSync(g, { maxOutputLength: max })),
};

export interface Geraet {
  readonly kennung: string;
  readonly code: Geraetecode;
  readonly paare: Schluesselpaare;
  readonly signierer: VorgangSignierer;
}

export async function geraetBauen(kennung: string): Promise<Geraet> {
  const paare = await schluesselErzeugen();
  const code = await geraetecodeAus(kennung, kennung, paare);
  const s = signiererAus(code, paare.signieren.privateKey);
  return { kennung, code, paare, signierer: { signieren: s.signieren } };
}

export async function datenschluessel(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function vorgang(
  geraet: string,
  nr: number,
  teile: TeilInhalt[],
  extra: Partial<VorgangEingabe> = {},
  signierer?: VorgangSignierer,
): Promise<Vorgang> {
  const v = await vorgangErzeugen(
    {
      verein: VEREIN,
      geraet,
      nr,
      basis: 0,
      basisKette: '',
      benutzer: `u-${geraet}`,
      seite: 'mitglieder',
      art: 'aendern',
      geraetezeit: AM,
      teile,
      ...extra,
    },
    fest,
  );
  return signierer ? vorgangSignieren(v, signierer) : v;
}

export const nachname = (von: string, nach: string): TeilInhalt => ({
  typ: 'feld',
  objektId: 'p1',
  feld: 'nachname',
  vorher: [eintrag(von)],
  nachher: [eintrag(nach)],
});

export function startStand(): AnwendStand {
  let b = LEERER_BESTAND;
  b = objektAnlegen(b, 'p1', 'person', {});
  b = aendern(b, 's-1', 'p1', 'nachname', [eintrag('n0')], { am: AM, quelle: 'werkseinstellung' });
  b = aendern(b, 's-2', 'p1', 'vorname', [eintrag('V0')], { am: AM, quelle: 'werkseinstellung' });
  return anwendStandNeu(b);
}

/**
 * `anzahl` packages (receipt numbers 1 … anzahl): device A changes `nachname` n(i-1) → n(i); at 3 a member is
 * created with a uniqueness key; every 7th a stale change of B becomes a proposal; every 5th a change of
 * `vorname`. Returns the packages, the unsigned transactions and the state after every receipt number.
 */
export async function kette(anzahl: number): Promise<{
  eingaenge: Eingangsvorgang[];
  staende: AnwendStand[];
}> {
  const eingaenge: Eingangsvorgang[] = [];
  const staende: AnwendStand[] = [startStand()];
  let a = 0;
  let b = 0;
  let n = 0;
  let vorname = 0;
  for (let i = 1; i <= anzahl; i++) {
    let v: Vorgang;
    if (i === 3) {
      v = await vorgang(
        'A',
        ++a,
        [
          { typ: 'anlegen', objektId: 'm1', objektart: 'mitgliedschaft', bezug: {} },
          {
            typ: 'feld',
            objektId: 'm1',
            feld: 'mitgliedsnummer',
            vorher: [],
            nachher: [eintrag('0001')],
          },
        ],
        { eindeutig: ['mitgliedsnummer:0001'] },
      );
    } else if (i % 7 === 0) {
      v = await vorgang('B', ++b, [nachname('veraltet', `b${i}`)]);
    } else if (i % 5 === 0) {
      v = await vorgang('A', ++a, [
        {
          typ: 'feld',
          objektId: 'p1',
          feld: 'vorname',
          vorher: [eintrag(`V${vorname}`)],
          nachher: [eintrag(`V${++vorname}`)],
        },
      ]);
    } else {
      v = await vorgang('A', ++a, [nachname(`n${n}`, `n${++n}`)]);
    }
    eingaenge.push({ eingang: i, vorgang: v });
    const r = eingaengeAnwenden(
      staende[i - 1] as AnwendStand,
      [{ eingang: i, vorgang: v }],
      () => KT,
    );
    staende.push(r.stand);
  }
  return { eingaenge, staende };
}
