// The pages of a SQL Server backup. An uncompressed `.bak` is a Microsoft Tape Format
// stream whose data streams carry the database's 8 KB pages unchanged and 8 KB aligned in the file.
// We do not walk the tape format: we look at every 8 KB block and keep those whose header is a
// plausible page header. A media file may hold several backup sets one after the other (the same
// pages again); the last set wins, it is the newest.

export const SEITE = 8192;
export const KOPF = 96;

/** Page types we know (SQL Server 2005 and later). */
export const SEITENTYP = {
  daten: 1,
  index: 2,
  textMix: 3,
  textBaum: 4,
  sortierung: 7,
  gam: 8,
  sgam: 9,
  iam: 10,
  pfs: 11,
  boot: 13,
  dateikopf: 15,
  diffMap: 16,
  mlMap: 17,
} as const;

const BEKANNT = new Set<number>(Object.values(SEITENTYP));

export interface SeitenKopf {
  readonly typ: number;
  readonly ebene: number;
  readonly indexId: number;
  readonly vorherige: SeitenZeiger;
  readonly naechste: SeitenZeiger;
  readonly slots: number;
  readonly objektId: number;
  readonly freiAb: number;
  readonly seite: SeitenZeiger;
  readonly geister: number;
}

export interface SeitenZeiger {
  readonly datei: number;
  readonly seite: number;
}

export interface Seite {
  readonly kopf: SeitenKopf;
  readonly daten: Uint8Array;
}

export const zeigerText = (z: SeitenZeiger) => `${z.datei}:${z.seite}`;

/** A page pointer of 6 bytes: page id (4) then file id (2). */
export function zeigerLesen(daten: Uint8Array, offset: number): SeitenZeiger {
  const dv = new DataView(daten.buffer, daten.byteOffset + offset, 6);
  return { seite: dv.getUint32(0, true), datei: dv.getUint16(4, true) };
}

/** The header of a page, or undefined if the 96 bytes do not look like one. */
export function kopfLesen(daten: Uint8Array): SeitenKopf | undefined {
  if (daten.length < SEITE) return undefined;
  const dv = new DataView(daten.buffer, daten.byteOffset, KOPF);
  if (dv.getUint8(0) !== 1) return undefined;
  const typ = dv.getUint8(1);
  if (!BEKANNT.has(typ)) return undefined;
  const slots = dv.getUint16(22, true);
  const freiAb = dv.getUint16(30, true);
  const datei = dv.getUint16(36, true);
  if (freiAb < KOPF || freiAb > SEITE || slots > 4096 || datei === 0 || datei > 32767) {
    return undefined;
  }
  // the slot array must fit between the free space and the end of the page
  if (freiAb + slots * 2 > SEITE) return undefined;
  return {
    typ,
    ebene: dv.getUint8(3),
    indexId: dv.getUint16(6, true),
    vorherige: zeigerLesen(daten, 8),
    naechste: zeigerLesen(daten, 16),
    slots,
    objektId: dv.getUint32(24, true),
    freiAb,
    seite: { seite: dv.getUint32(32, true), datei },
    geister: dv.getUint16(58, true),
  };
}

/** Offset of slot `i` on a page (0 = slot empty). */
export function slotOffset(seite: Uint8Array, i: number): number {
  const at = SEITE - 2 - 2 * i;
  return (seite[at] ?? 0) | ((seite[at + 1] ?? 0) << 8);
}

export interface Seitensammlung {
  readonly seiten: ReadonlyMap<string, Seite>;
  /** How many backup sets the file held (only the last one is kept). */
  readonly saetze: number;
}

/**
 * Offsets of the Microsoft Tape Format "start of set" blocks (SSET). A descriptor block starts on a
 * 512-byte boundary with its four-letter type and carries at byte 50 the XOR of its first 25 16-bit
 * words — so text inside a page that happens to read "SSET" is not taken for one.
 */
export function satzAnfaenge(datei: Uint8Array): number[] {
  const anfaenge: number[] = [];
  for (let o = 0; o + 52 <= datei.length; o += 512) {
    if (
      datei[o] !== 0x53 ||
      datei[o + 1] !== 0x53 ||
      datei[o + 2] !== 0x45 ||
      datei[o + 3] !== 0x54
    ) {
      continue;
    }
    let x = 0;
    for (let i = 0; i < 50; i += 2) x ^= (datei[o + i] ?? 0) | ((datei[o + i + 1] ?? 0) << 8);
    if (x === ((datei[o + 50] ?? 0) | ((datei[o + 51] ?? 0) << 8))) anfaenge.push(o);
  }
  return anfaenge;
}

/**
 * Every page of the last backup set in the file. Sets are told apart by their SSET blocks (the file
 * header page is not always a set's first page: SQL Server 2022 writes it last in a second set);
 * bare pages without the tape format count as one set.
 */
export function seitenFinden(datei: Uint8Array): Seitensammlung {
  const anfaenge = satzAnfaenge(datei);
  const ab = anfaenge.at(-1) ?? 0;
  // pages lie 8 KB apart, but not always on 8 KB boundaries of the file (a second set may start
  // 4 KB off): the boundary most page headers sit on wins
  const treffer = new Map<number, number>();
  for (let o = ab; o + SEITE <= datei.length; o += 512) {
    if (kopfLesen(datei.subarray(o, o + SEITE))) {
      treffer.set(o % SEITE, (treffer.get(o % SEITE) ?? 0) + 1);
    }
  }
  const rest = [...treffer].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0;
  const seiten = new Map<string, Seite>();
  const erste = ab + ((rest - (ab % SEITE) + SEITE) % SEITE);
  for (let o = erste; o + SEITE <= datei.length; o += SEITE) {
    const daten = datei.subarray(o, o + SEITE);
    const kopf = kopfLesen(daten);
    if (kopf) seiten.set(zeigerText(kopf.seite), { kopf, daten });
  }
  return { seiten, saetze: Math.max(1, anfaenge.length) };
}

/**
 * The allocation unit a data page belongs to, from its header: SQL Server 2005+ build the id as
 * (indexId << 48) | (objectId << 16). As a decimal string (it exceeds the safe integers).
 */
export function zuordnungseinheit(kopf: SeitenKopf): string {
  return ((BigInt(kopf.indexId) << 48n) | (BigInt(kopf.objektId) << 16n)).toString();
}
