// Format `bv-stand:2` (see the header of `vereinsstand.ts`): the stock cut into blocks. Pure logic:
// cutting the stock into blocks, the head (`Kopf2`) and reading it all back strictly. Storing and
// encrypting is `io/ablage`.
//
// Block layout (deterministic, so an unchanged part gives an unchanged block):
// - `objekte`: the objects in the order of the stock's map, 250 per block; a new object is appended, so
//   it touches only the last block, a changed object only its own block.
// - `protokoll`: the change log in order, 500 per block (appending touches the last block; deciding a
//   proposal changes the block that holds it).
// - `pruef`: the check report, 1000 per block.
// - Z4, the application state (`anwendstand.ts`, only when the stock has one): `meta` (1 block: receipt
//   number, chain, numbers per device, groups, notes), `eindeutig` and `koepfe` (1000 each), `ausgaenge`
//   (500), `ketten` (500, the last ones only), and one block per held-back (`zurueck`) and per pending
//   own transaction (`ausstehend`). A stock without a `meta` block has no application state yet.
import type { Aenderung, Objekt } from '../modell/typen';
import type { Pruefeintrag } from '../import/typen';
import { zusatzLesen, sektionenAus, type AnwendSektionen } from './anwendstand';
import {
  StandFehler,
  aenderungLesen,
  fehler,
  istObjekt,
  nurFelder,
  objektLesen,
  pruefeintragLesen,
  text,
  vergleichPruefen,
  type Roh,
  type Vereinsstand,
} from './vereinsstand';

export const STAND_FORMAT_2 = 'bv-stand:2';
export const OBJEKTE_JE_BLOCK = 250;
export const PROTOKOLL_JE_BLOCK = 500;
export const PRUEF_JE_BLOCK = 1000;

export type BlockArt =
  | 'objekte'
  | 'protokoll'
  | 'pruef'
  | 'meta'
  | 'eindeutig'
  | 'koepfe'
  | 'ausgaenge'
  | 'zurueck'
  | 'ketten'
  | 'ausstehend';
const BLOCKARTEN: readonly BlockArt[] = [
  'objekte',
  'protokoll',
  'pruef',
  'meta',
  'eindeutig',
  'koepfe',
  'ausgaenge',
  'zurueck',
  'ketten',
  'ausstehend',
];
/** Elements per block of each kind. */
const JE_BLOCK: Readonly<Record<BlockArt, number>> = {
  objekte: OBJEKTE_JE_BLOCK,
  protokoll: PROTOKOLL_JE_BLOCK,
  pruef: PRUEF_JE_BLOCK,
  meta: 1,
  eindeutig: 1000,
  koepfe: 1000,
  ausgaenge: 500,
  zurueck: 1,
  ketten: 500,
  ausstehend: 1,
};

export interface BlockEintrag {
  /** Storage slot of the block (random id). */
  readonly slot: string;
  readonly art: BlockArt;
  readonly nr: number;
  readonly anzahl: number;
  /** SHA-256 (hex) of the block's plain text. */
  readonly pruef: string;
}

export interface Kopf2 {
  readonly format: typeof STAND_FORMAT_2;
  /** Random id of this commit (a writer compares it to know its cache is still valid). */
  readonly serie: string;
  readonly datei: string;
  readonly sicherungAm: string;
  readonly uebernommenAm: string;
  readonly vergleich: Readonly<Record<string, number>>;
  readonly bloecke: readonly BlockEintrag[];
}

/** One block as the writer sees it: its place, the elements it holds and its text on demand. */
export interface BlockEntwurf {
  readonly art: BlockArt;
  readonly nr: number;
  /** The very elements (by reference) — equal references mean an unchanged block. */
  readonly refs: readonly unknown[];
  text(): string;
}

export const blockName = (art: BlockArt, nr: number) => `${art}:${nr}`;

function zerlegen<T>(art: BlockArt, liste: readonly T[], je: number, aus: BlockEntwurf[]): void {
  for (let nr = 0; nr * je < liste.length; nr++) {
    const refs = liste.slice(nr * je, (nr + 1) * je);
    aus.push({
      art,
      nr,
      refs,
      text: () => JSON.stringify({ art, nr, eintraege: refs }),
    });
  }
}

/** The blocks of a stock, in a fixed order (objects, change log, check report). */
export function bloeckeEntwerfen(s: Vereinsstand): BlockEntwurf[] {
  const { bestand, pruefprotokoll } = s.abbildung;
  const aus: BlockEntwurf[] = [];
  zerlegen('objekte', [...bestand.objekte.values()], OBJEKTE_JE_BLOCK, aus);
  zerlegen('protokoll', bestand.protokoll, PROTOKOLL_JE_BLOCK, aus);
  zerlegen('pruef', pruefprotokoll, PRUEF_JE_BLOCK, aus);
  if (s.anwend) {
    const k = sektionenAus(s.anwend);
    zerlegen('meta', [k.meta], JE_BLOCK.meta, aus);
    zerlegen('eindeutig', k.eindeutig, JE_BLOCK.eindeutig, aus);
    zerlegen('koepfe', k.koepfe, JE_BLOCK.koepfe, aus);
    zerlegen('ausgaenge', k.ausgaenge, JE_BLOCK.ausgaenge, aus);
    zerlegen('zurueck', k.zurueck, JE_BLOCK.zurueck, aus);
    zerlegen('ketten', k.ketten, JE_BLOCK.ketten, aus);
    zerlegen('ausstehend', k.ausstehend, JE_BLOCK.ausstehend, aus);
  }
  return aus;
}

/** SHA-256 of a block's plain text, lower-case hex. */
export async function blockPruefsumme(klar: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(klar));
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function kopfText(k: Kopf2): string {
  return JSON.stringify(k);
}

export const blockSlot = (id: string) => `bestand:b:${id}`;
const SLOT_MUSTER = /^bestand:b:[0-9a-f-]{8,64}$/;
export const istBlockSlot = (s: unknown): s is string =>
  typeof s === 'string' && SLOT_MUSTER.test(s);

/** What the head of a stored stock says: the old single text, or the segment head. */
export type Kopfurteil = { readonly art: 'v1' } | { readonly art: 'v2'; readonly kopf: Kopf2 };

/** Reads the head text strictly; any shape but the two formats is refused as a whole. */
export function kopfLesen(klar: string): Kopfurteil {
  let roh: unknown;
  try {
    roh = JSON.parse(klar);
  } catch {
    fehler('Text', 'kein JSON');
  }
  if (!istObjekt(roh)) fehler('Text', 'kein Objekt');
  if (roh.format === 'bv-stand:1') return { art: 'v1' };
  if (roh.format !== STAND_FORMAT_2) fehler('Kopf', 'anderes Format');
  nurFelder(
    roh,
    ['format', 'serie', 'datei', 'sicherungAm', 'uebernommenAm', 'vergleich', 'bloecke'],
    'Kopf',
  );
  const serie = text(roh, 'serie', 'Kopf') ?? '';
  const datei = text(roh, 'datei', 'Kopf') ?? '';
  const sicherungAm = text(roh, 'sicherungAm', 'Kopf') ?? '';
  const uebernommenAm = text(roh, 'uebernommenAm', 'Kopf') ?? '';
  const vergleich = vergleichPruefen(roh.vergleich);
  if (!Array.isArray(roh.bloecke)) fehler('Kopf', '„bloecke“ ist keine Liste');
  const namen = new Set<string>();
  const slots = new Set<string>();
  const bloecke = roh.bloecke.map((b: unknown, i): BlockEintrag => {
    const wo = `Block ${i + 1}`;
    if (!istObjekt(b)) fehler(wo, 'kein Objekt');
    nurFelder(b, ['slot', 'art', 'nr', 'anzahl', 'pruef'], wo);
    if (!istBlockSlot(b.slot)) fehler(wo, 'ungültiger Platz');
    if (!BLOCKARTEN.includes(b.art as BlockArt)) fehler(wo, 'Art unbekannt');
    if (!Number.isInteger(b.nr) || (b.nr as number) < 0) fehler(wo, 'Nummer ungültig');
    if (!Number.isInteger(b.anzahl) || (b.anzahl as number) < 1) fehler(wo, 'Anzahl ungültig');
    if (typeof b.pruef !== 'string' || !/^[0-9a-f]{64}$/.test(b.pruef))
      fehler(wo, 'Prüfsumme ungültig');
    const name = blockName(b.art as BlockArt, b.nr as number);
    if (namen.has(name)) fehler(wo, 'Block doppelt');
    namen.add(name);
    if (slots.has(b.slot)) fehler(wo, 'Platz doppelt');
    slots.add(b.slot);
    return b as unknown as BlockEintrag;
  });
  // per kind the numbers must run 0, 1, 2 … without a gap
  for (const art of BLOCKARTEN) {
    const n = bloecke.filter((b) => b.art === art).length;
    for (let i = 0; i < n; i++)
      if (!namen.has(blockName(art, i))) fehler('Kopf', `Block ${art} ${i} fehlt in der Liste`);
  }
  return {
    art: 'v2',
    kopf: { format: STAND_FORMAT_2, serie, datei, sicherungAm, uebernommenAm, vergleich, bloecke },
  };
}

function blockInhalt(klar: string, e: BlockEintrag): readonly unknown[] {
  const wo = `Block ${e.art} ${e.nr}`;
  let roh: unknown;
  try {
    roh = JSON.parse(klar);
  } catch {
    fehler(wo, 'kein JSON');
  }
  if (!istObjekt(roh)) fehler(wo, 'kein Objekt');
  nurFelder(roh as Roh, ['art', 'nr', 'eintraege'], wo);
  if (roh.art !== e.art || roh.nr !== e.nr) fehler(wo, 'gehört an eine andere Stelle');
  if (!Array.isArray(roh.eintraege) || roh.eintraege.length !== e.anzahl)
    fehler(wo, 'Anzahl der Einträge stimmt nicht mit dem Kopf überein');
  return roh.eintraege;
}

/**
 * Builds the stock from the head and the plain texts of its blocks (`klar` gives the text of a block,
 * already checked against `pruef` by the caller). Strict like `standLesen`; throws `StandFehler`.
 */
export function standAusBloecken(kopf: Kopf2, klar: (e: BlockEintrag) => string): Vereinsstand {
  const objekte = new Map<string, Objekt>();
  const protokoll: Aenderung[] = [];
  const pruefprotokoll: Pruefeintrag[] = [];
  const anwend: Record<string, unknown[]> = {};
  const ids = new Set<string>();
  for (const art of BLOCKARTEN) {
    const dieser = kopf.bloecke.filter((b) => b.art === art).sort((a, b) => a.nr - b.nr);
    for (const e of dieser) {
      const inhalt = blockInhalt(klar(e), e);
      const basis = e.nr * JE_BLOCK[art];
      if (art === 'objekte')
        inhalt.forEach((v, i) => {
          const o = objektLesen(v, basis + i);
          if (objekte.has(o.id)) fehler(`Objekt ${basis + i + 1}`, 'Kennung doppelt');
          objekte.set(o.id, o);
        });
      else if (art === 'protokoll')
        inhalt.forEach((v, i) => {
          const a = aenderungLesen(v, basis + i);
          if (ids.has(a.id)) fehler(`Änderung ${basis + i + 1}`, 'Kennung doppelt');
          ids.add(a.id);
          protokoll.push(a);
        });
      else if (art === 'pruef')
        inhalt.forEach((v, i) => pruefprotokoll.push(pruefeintragLesen(v, basis + i)));
      else (anwend[art] ??= []).push(...inhalt);
    }
  }
  let zusatz;
  if (anwend.meta !== undefined) {
    if (anwend.meta.length !== 1) fehler('Anwendungsstand', 'Meta nicht genau einmal');
    zusatz = zusatzLesen({
      meta: anwend.meta[0],
      eindeutig: anwend.eindeutig ?? [],
      koepfe: anwend.koepfe ?? [],
      ausgaenge: anwend.ausgaenge ?? [],
      zurueck: anwend.zurueck ?? [],
      ketten: anwend.ketten ?? [],
      ausstehend: anwend.ausstehend ?? [],
    } as AnwendSektionen);
  } else if (Object.keys(anwend).length > 0) fehler('Anwendungsstand', 'Meta fehlt');
  return {
    datei: kopf.datei,
    sicherungAm: kopf.sicherungAm,
    uebernommenAm: kopf.uebernommenAm,
    abbildung: {
      bestand: { objekte, protokoll },
      pruefprotokoll,
      vergleich: { ...kopf.vergleich },
    },
    ...(zusatz ? { anwend: zusatz } : {}),
  };
}

export { StandFehler };
