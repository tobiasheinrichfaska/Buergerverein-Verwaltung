// The club's stock as it is kept on the device: the mapped objects with their
// whole history, the check report and the comparison counts — never the raw SPG tables (they hold
// columns the import must not keep). Written as JSON text, read back strictly: a stored text that
// does not have exactly this shape is refused as a whole.
//
// Two formats exist:
// - `bv-stand:1` (this file, `standText` / `standLesen`): the whole stock as ONE JSON text. Still read
//   everywhere (also from an older device store and in backup files) and the format of the backup file.
// - `bv-stand:2` (`segmente.ts`, written by `io/ablage`): the stock in SEGMENTS so a change rewrites
//   only the affected blocks instead of the whole stock (a club's stock can be many MB). The slot `bestand`
//   holds a small encrypted head (`Kopf2`: file, backup time, comparison counts, the list of blocks with
//   the SHA-256 of each block's plain text); the objects (in their stock order, 250 per block), the
//   change log (500 per block) and the check report (1000 per block) are blocks in slots
//   `bestand:b:<random id>`, each encrypted and bound to its slot like every other piece. A block is
//   never changed in place: a changed block gets a new slot, and writing the head is the single commit
//   step — a crash before it leaves the previous stock complete. A plain, unencrypted slot
//   `bestand-bloecke` lists every block slot that may exist (random ids, no content), so orphans of a
//   crash are cleaned up and a wipe needs no key. A store holding `bv-stand:1` is read as before and
//   converted by the next write.
import type { AnwendZusatz } from './anwendstand';
import { istObjektart } from '../modell/objektarten';
import type { Abbildung, Pruefeintrag } from '../import/typen';
import { istTag } from '../modell/eintraege';
import type { Aenderung, Eintrag, Objekt } from '../modell/typen';

export const STAND_FORMAT = 'bv-stand:1';

export interface Vereinsstand {
  /** Name of the file it came from. */
  readonly datei: string;
  /** The time of the SPG backup. */
  readonly sicherungAm: string;
  /** When it was taken over on this device. */
  readonly uebernommenAm: string;
  readonly abbildung: Abbildung;
  /**
   * Z4: the application state of the merge model beside the stock (`abbildung.bestand` is then the
   * server-confirmed stock) and the own transactions still pending. Absent = a stock that never saw the
   * server (receipt number 0; `anwendStandVon`).
   */
  readonly anwend?: AnwendZusatz;
}

export class StandFehler extends Error {}

const QUELLEN = new Set(['app', 'spg-stand', 'spg-protokoll', 'werkseinstellung']);
const STATUS = new Set(['angewendet', 'vorschlag', 'uebernommen', 'verworfen']);
const PRUEFARTEN = new Set(['gelesen', 'abgewiesen', 'familie', 'hinweis', 'vereinheitlicht']);

export type Roh = Record<string, unknown>;
export const istObjekt = (v: unknown): v is Roh =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function fehler(wo: string, was: string): never {
  throw new StandFehler(`Gespeicherter Bestand unlesbar: ${wo} – ${was}`);
}

export function nurFelder(o: Roh, erlaubt: readonly string[], wo: string) {
  for (const k of Object.keys(o)) if (!erlaubt.includes(k)) fehler(wo, `unbekanntes Feld „${k}“`);
}

export function text(o: Roh, k: string, wo: string, pflicht = true): string | undefined {
  const v = o[k];
  if (v === undefined && !pflicht) return undefined;
  if (typeof v !== 'string') fehler(wo, `„${k}“ ist kein Text`);
  return v;
}

function eintragLesen(v: unknown, wo: string): Eintrag {
  if (!istObjekt(v)) fehler(wo, 'Eintrag ist kein Objekt');
  nurFelder(
    v,
    [
      'wert',
      'gueltigAb',
      'gueltigBis',
      'erfasstAm',
      'erfasstVon',
      'geraet',
      'quelle',
      'geschwaerzt',
    ],
    wo,
  );
  const w = v.wert;
  if (v.geschwaerzt !== undefined && (v.geschwaerzt !== true || w !== null))
    fehler(wo, '„geschwaerzt“ ungültig');
  if (
    !(w === null || typeof w === 'string' || typeof w === 'boolean' || typeof w === 'number') ||
    (typeof w === 'number' && !Number.isFinite(w))
  )
    fehler(wo, 'Wert ungültig');
  for (const k of ['gueltigAb', 'gueltigBis'] as const) {
    const t = text(v, k, wo, false);
    if (t !== undefined && !istTag(t)) fehler(wo, `„${k}“ ist kein Tag`);
  }
  if (
    typeof v.gueltigAb === 'string' &&
    typeof v.gueltigBis === 'string' &&
    v.gueltigAb > v.gueltigBis
  )
    fehler(wo, '„gilt ab“ liegt nach „gilt bis“');
  text(v, 'erfasstAm', wo);
  text(v, 'erfasstVon', wo, false);
  text(v, 'geraet', wo, false);
  if (!QUELLEN.has(String(v.quelle))) fehler(wo, 'Quelle unbekannt');
  return v as unknown as Eintrag;
}

function feldLesen(v: unknown, wo: string): readonly Eintrag[] {
  if (!Array.isArray(v)) fehler(wo, 'Feld ist keine Liste');
  return v.map((e, i) => eintragLesen(e, `${wo}[${i}]`));
}

export function objektLesen(v: unknown, i: number): Objekt {
  const wo = `Objekt ${i + 1}`;
  if (!istObjekt(v)) fehler(wo, 'kein Objekt');
  nurFelder(v, ['id', 'art', 'bezug', 'felder'], wo);
  const id = text(v, 'id', wo) ?? '';
  if (!id) fehler(wo, 'ohne Kennung');
  if (!istObjektart(v.art)) fehler(wo, 'Art unbekannt');
  if (!istObjekt(v.bezug)) fehler(wo, '„bezug“ ist kein Objekt');
  for (const [k, b] of Object.entries(v.bezug))
    if (typeof b !== 'string') fehler(wo, `Bezug „${k}“ ist kein Text`);
  if (!istObjekt(v.felder)) fehler(wo, '„felder“ ist kein Objekt');
  for (const [k, f] of Object.entries(v.felder)) feldLesen(f, `${wo}.${k}`);
  return v as unknown as Objekt;
}

export function aenderungLesen(v: unknown, i: number): Aenderung {
  const wo = `Änderung ${i + 1}`;
  if (!istObjekt(v)) fehler(wo, 'kein Objekt');
  nurFelder(
    v,
    [
      'id',
      'objektId',
      'feld',
      'vorher',
      'nachher',
      'erfasstAm',
      'erfasstVon',
      'geraet',
      'grund',
      'quelle',
      'status',
      'vorschlagId',
      'entschiedenVon',
      'entschiedenAm',
      'eingang',
      'vorgang',
      'ergebnis',
    ],
    wo,
  );
  for (const k of ['id', 'objektId', 'feld', 'erfasstAm']) text(v, k, wo);
  for (const k of [
    'erfasstVon',
    'geraet',
    'grund',
    'vorschlagId',
    'entschiedenVon',
    'entschiedenAm',
    'vorgang',
  ])
    text(v, k, wo, false);
  if (v.eingang !== undefined && !(Number.isSafeInteger(v.eingang) && Number(v.eingang) >= 1))
    fehler(wo, '„eingang“ ist keine Nummer');
  if (v.ergebnis !== undefined && !STATUS.has(String(v.ergebnis))) fehler(wo, 'Ergebnis unbekannt');
  feldLesen(v.vorher, `${wo} vorher`);
  feldLesen(v.nachher, `${wo} nachher`);
  if (!QUELLEN.has(String(v.quelle))) fehler(wo, 'Quelle unbekannt');
  if (!STATUS.has(String(v.status))) fehler(wo, 'Status unbekannt');
  return v as unknown as Aenderung;
}

export function pruefeintragLesen(v: unknown, i: number): Pruefeintrag {
  const wo = `Prüfeintrag ${i + 1}`;
  if (!istObjekt(v)) fehler(wo, 'kein Objekt');
  nurFelder(v, ['art', 'mitglied', 'text'], wo);
  if (!PRUEFARTEN.has(String(v.art))) fehler(wo, 'Art unbekannt');
  text(v, 'mitglied', wo, false);
  text(v, 'text', wo);
  return v as unknown as Pruefeintrag;
}

/** Checks that the comparison counts are numbers. */
export function vergleichPruefen(v: unknown): Record<string, number> {
  if (!istObjekt(v)) fehler('Kopf', '„vergleich“ ist kein Objekt');
  for (const [k, n] of Object.entries(v))
    if (typeof n !== 'number' || !Number.isFinite(n)) fehler('Vergleich', `„${k}“ keine Zahl`);
  return v as Record<string, number>;
}

/** The stock as text for the device's store. */
export function standText(s: Vereinsstand): string {
  const { bestand, pruefprotokoll, vergleich } = s.abbildung;
  return JSON.stringify({
    format: STAND_FORMAT,
    datei: s.datei,
    sicherungAm: s.sicherungAm,
    uebernommenAm: s.uebernommenAm,
    objekte: [...bestand.objekte.values()],
    protokoll: bestand.protokoll,
    pruefprotokoll,
    vergleich,
  });
}

/** Reads a stored stock back; throws `StandFehler` on anything but exactly this shape. */
export function standLesen(textJson: string): Vereinsstand {
  let roh: unknown;
  try {
    roh = JSON.parse(textJson);
  } catch {
    fehler('Text', 'kein JSON');
  }
  if (!istObjekt(roh)) fehler('Text', 'kein Objekt');
  nurFelder(
    roh,
    [
      'format',
      'datei',
      'sicherungAm',
      'uebernommenAm',
      'objekte',
      'protokoll',
      'pruefprotokoll',
      'vergleich',
    ],
    'Kopf',
  );
  if (roh.format !== STAND_FORMAT) fehler('Kopf', 'anderes Format');
  const datei = text(roh, 'datei', 'Kopf') ?? '';
  const sicherungAm = text(roh, 'sicherungAm', 'Kopf') ?? '';
  const uebernommenAm = text(roh, 'uebernommenAm', 'Kopf') ?? '';
  if (!Array.isArray(roh.objekte)) fehler('Kopf', '„objekte“ ist keine Liste');
  if (!Array.isArray(roh.protokoll)) fehler('Kopf', '„protokoll“ ist keine Liste');
  if (!Array.isArray(roh.pruefprotokoll)) fehler('Kopf', '„pruefprotokoll“ ist keine Liste');
  if (!istObjekt(roh.vergleich)) fehler('Kopf', '„vergleich“ ist kein Objekt');
  const objekte = new Map<string, Objekt>();
  roh.objekte.forEach((v, i) => {
    const o = objektLesen(v, i);
    if (objekte.has(o.id)) fehler(`Objekt ${i + 1}`, 'Kennung doppelt');
    objekte.set(o.id, o);
  });
  const protokoll = roh.protokoll.map(aenderungLesen);
  const ids = new Set<string>();
  protokoll.forEach((a, i) => {
    if (ids.has(a.id)) fehler(`Änderung ${i + 1}`, 'Kennung doppelt');
    ids.add(a.id);
  });
  const pruefprotokoll = roh.pruefprotokoll.map(pruefeintragLesen);
  for (const [k, n] of Object.entries(roh.vergleich))
    if (typeof n !== 'number' || !Number.isFinite(n)) fehler('Vergleich', `„${k}“ keine Zahl`);
  return {
    datei,
    sicherungAm,
    uebernommenAm,
    abbildung: {
      bestand: { objekte, protokoll },
      pruefprotokoll,
      vergleich: roh.vergleich as Record<string, number>,
    },
  };
}
