// Test helpers on transactions: redacted forms as another device may hold them, and reassembling a large
// transaction from its texts.
import {
  vorgangBlockEinsetzen,
  vorgangBlockLesen,
  vorgangLesen,
  type Vorgang,
  type VorgangBlock,
} from '../../../src/logic/abgleich/vorgang';

/**
 * Removes content and salt of the given parts (numbered through the whole transaction); head and signature
 * stay. A block whose parts are all redacted (and that holds no lists) becomes the marker.
 */
export function vorgangSchwaerzen(v: Vorgang, indizes: readonly number[]): Vorgang {
  const gesamt =
    v.kopf.blocks === undefined ? v.teile.length : v.kopf.blocks.reduce((s, b) => s + b.n, 0);
  for (const i of indizes)
    if (!Number.isInteger(i) || i < 0 || i >= gesamt) throw new Error(`Teil ${i} gibt es nicht`);
  const weg = new Set(indizes);
  if (v.kopf.blocks === undefined)
    return { ...v, teile: v.teile.map((t, i) => (weg.has(i) ? null : t)) };
  let ab = 0;
  const bloecke = (v.bloecke ?? []).map((b, bi) => {
    const start = ab;
    ab += v.kopf.blocks?.[bi]?.n ?? 0;
    if (!b) return b;
    const neu: VorgangBlock = {
      ...b,
      teile: b.teile.map((t, j) => (weg.has(start + j) ? { pruef: t.pruef, daten: null } : t)),
    };
    const leer =
      neu.teile.length > 0 &&
      neu.teile.every((t) => t.daten === null) &&
      (neu.eindeutig?.length ?? 0) === 0 &&
      (neu.voraussetzungen?.length ?? 0) === 0;
    return leer ? null : neu;
  });
  return { ...v, bloecke };
}

/** Redacts whole blocks: each becomes the marker (its check value stays in the head). */
export function vorgangBlockSchwaerzen(v: Vorgang, blockIndizes: readonly number[]): Vorgang {
  const weg = new Set(blockIndizes);
  return { ...v, bloecke: (v.bloecke ?? []).map((b, i) => (weg.has(i) ? null : b)) };
}

/** Head text and block texts together (any order, repeats; a wrong block throws): the transaction, perhaps incomplete. */
export function vorgangMitBloecken(kopfText: string, blockTexte: readonly string[]): Vorgang {
  let v = vorgangLesen(kopfText);
  for (const t of blockTexte) v = vorgangBlockEinsetzen(v, vorgangBlockLesen(t));
  return v;
}
