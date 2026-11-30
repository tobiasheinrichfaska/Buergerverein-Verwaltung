// The club's stock on this device: encrypted blobs of the vault (`io/tresor`, local-vault in users mode) —
// the head under `bestand`, the blocks under `bestand:b:<id>`. A stored stock that cannot be opened or read
// is never overwritten by itself — the page says so, and only „Verwerfen“ or a new takeover replaces it.
// The plain `Kasten` (IndexedDB `bv-ablage`) keeps only what is not secret: counters, device bookkeeping,
// the user list (hashes), enrolment — and carries the vault.
import { GesperrtFehler, UnlesbarFehler, standardTresor, type Tresor } from './tresor';
import {
  STAND_FORMAT_2,
  blockName,
  blockPruefsumme,
  blockSlot,
  bloeckeEntwerfen,
  kopfLesen,
  kopfText,
  standAusBloecken,
  type BlockEintrag,
  type Kopf2,
} from '../logic/speicher/segmente';
import { StandFehler, type Vereinsstand } from '../logic/speicher/vereinsstand';
import { schreibenPruefen } from './schreibsperre';

/** The few operations the device store needs from a store (IndexedDB in the browser, a map in tests). */
export interface Kasten {
  get(schluessel: string): Promise<unknown>;
  put(schluessel: string, wert: unknown): Promise<void>;
  del(schluessel: string): Promise<void>;
  /** The value under the key, or `neu` stored there — in one step, so two tabs agree. */
  holenOderAnlegen<T>(schluessel: string, neu: T): Promise<unknown>;
  /** The vault of this device (everything encrypted lives there). Tests bring their own. */
  readonly tresor?: Tresor | undefined;
}

/** The vault that belongs to a store; throws when the store has none. */
export function tresorVon(k: Kasten): Tresor {
  const t = k.tresor;
  if (!t) throw new Error('Dieser Speicher hat keinen Tresor.');
  return t;
}

export { GesperrtFehler };

export const PLATZ_BESTAND = 'bestand';

export type Geladen =
  | { readonly art: 'leer' }
  | { readonly art: 'da'; readonly stand: Vereinsstand }
  | { readonly art: 'unlesbar'; readonly grund: string };

// Per vault: what the last load or write left in the store, so an unchanged block is recognised by
// reference without serialising it. Valid only while the head's `serie` is still the stored one.
interface Merk {
  serie: string;
  refs: Map<string, readonly unknown[]>;
}
const merk = new WeakMap<Tresor, Merk>();

const gleich = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

function merkenNach(t: Tresor, serie: string, stand: Vereinsstand): void {
  merk.set(t, {
    serie,
    refs: new Map(bloeckeEntwerfen(stand).map((e) => [blockName(e.art, e.nr), e.refs])),
  });
}

/** Builds the stock from the head and the plain texts of its blocks (default: here; the machine: the worker). */
export type BlockLeser = (kopf: Kopf2, texte: ReadonlyMap<string, string>) => Promise<Vereinsstand>;

export async function bestandLaden(k: Kasten, leser?: BlockLeser): Promise<Geladen> {
  const t = tresorVon(k);
  let kopfKlar: string | undefined;
  try {
    kopfKlar = await t.lesenText(PLATZ_BESTAND);
  } catch (e) {
    if (e instanceof GesperrtFehler) {
      // nobody set up (never, or wiped): there is nothing stored; with a ring the data wait for the login
      if ((await t.zustand()) === 'setup') return { art: 'leer' };
      return { art: 'unlesbar', grund: 'Der Schlüssel dieses Geräts fehlt.' };
    }
    if (e instanceof UnlesbarFehler)
      return { art: 'unlesbar', grund: 'Mit dem Schlüssel dieses Geräts nicht zu öffnen.' };
    throw e;
  }
  if (kopfKlar === undefined) return { art: 'leer' };
  try {
    const urteil = kopfLesen(kopfKlar);
    if (urteil.art === 'v1')
      return {
        art: 'unlesbar',
        grund: 'Das alte Speicherformat bv-stand:1 wird nicht mehr gelesen.',
      };
    const { kopf } = urteil;
    const texte = new Map<string, string>();
    for (const e of kopf.bloecke) {
      const wo = `Block ${e.art} ${e.nr}`;
      let klar: string | undefined;
      try {
        klar = await t.lesenText(e.slot);
      } catch (f) {
        if (f instanceof UnlesbarFehler)
          return { art: 'unlesbar', grund: `${wo} ist beschädigt oder nicht zu öffnen.` };
        throw f;
      }
      if (klar === undefined)
        return { art: 'unlesbar', grund: `${wo} fehlt im Speicher dieses Geräts.` };
      if ((await blockPruefsumme(klar)) !== e.pruef)
        return { art: 'unlesbar', grund: `${wo} ist beschädigt (Prüfsumme stimmt nicht).` };
      texte.set(e.slot, klar);
    }
    const stand = leser
      ? await leser(kopf, texte)
      : standAusBloecken(kopf, (e) => texte.get(e.slot) ?? '');
    merkenNach(t, kopf.serie, stand);
    return { art: 'da', stand };
  } catch (e) {
    if (e instanceof StandFehler) return { art: 'unlesbar', grund: e.message };
    throw e;
  }
}

/** The segment head stored now, if it opens and is one (else `undefined`). */
async function kopfAlt(t: Tresor): Promise<Kopf2 | undefined> {
  try {
    const klar = await t.lesenText(PLATZ_BESTAND);
    if (klar === undefined) return undefined;
    const u = kopfLesen(klar);
    return u.art === 'v2' ? u.kopf : undefined;
  } catch (e) {
    if (e instanceof GesperrtFehler) throw e;
    return undefined; // an unreadable head is replaced by this write
  }
}

/**
 * Writes the stock in segments (`bv-stand:2`): only blocks whose content changed are written, each
 * under a new name; the head is written last and is the commit. A crash before that leaves the
 * previous stock readable; superseded blocks are deleted after the commit (the vault lists the blocks, so
 * blocks of an interrupted write are found and swept by the next write).
 */
export async function bestandSpeichern(k: Kasten, stand: Vereinsstand): Promise<void> {
  const t = tresorVon(k);
  try {
    const entwuerfe = bloeckeEntwerfen(stand);
    const alt = await kopfAlt(t);
    const m = merk.get(t);
    const refsAlt = alt !== undefined && m?.serie === alt.serie ? m.refs : undefined;
    const altNamen = new Map((alt?.bloecke ?? []).map((b) => [blockName(b.art, b.nr), b]));

    const neu: BlockEintrag[] = [];
    const zuSchreiben: { slot: string; klar: string }[] = [];
    for (const e of entwuerfe) {
      const name = blockName(e.art, e.nr);
      const vorher = altNamen.get(name);
      const rv = refsAlt?.get(name);
      if (vorher !== undefined && rv !== undefined && gleich(rv, e.refs)) {
        neu.push(vorher);
        continue;
      }
      const klar = e.text();
      const pruef = await blockPruefsumme(klar);
      if (vorher !== undefined && vorher.pruef === pruef && vorher.anzahl === e.refs.length) {
        neu.push(vorher);
        continue;
      }
      const slot = blockSlot(crypto.randomUUID());
      neu.push({ slot, art: e.art, nr: e.nr, anzahl: e.refs.length, pruef });
      zuSchreiben.push({ slot, klar });
    }
    const neuSlots = new Set(neu.map((b) => b.slot));
    const moeglich = new Set([
      ...(await t.auflisten(BLOCK_VORSILBE)),
      ...(alt?.bloecke ?? []).map((b) => b.slot),
    ]);
    const ueberfluessig = [...moeglich].filter((s) => !neuSlots.has(s));

    const unveraendert =
      alt !== undefined &&
      zuSchreiben.length === 0 &&
      ueberfluessig.length === 0 &&
      neu.length === alt.bloecke.length &&
      alt.datei === stand.datei &&
      alt.sicherungAm === stand.sicherungAm &&
      alt.uebernommenAm === stand.uebernommenAm &&
      JSON.stringify(alt.vergleich) === JSON.stringify(stand.abbildung.vergleich);
    if (unveraendert) {
      merkenNach(t, alt.serie, stand);
      return;
    }

    // 1. the new blocks, then the head = commit
    for (const z of zuSchreiben) await t.schreiben(z.slot, z.klar);
    const serie = crypto.randomUUID();
    const kopf: Kopf2 = {
      format: STAND_FORMAT_2,
      serie,
      datei: stand.datei,
      sicherungAm: stand.sicherungAm,
      uebernommenAm: stand.uebernommenAm,
      vergleich: stand.abbildung.vergleich,
      bloecke: neu,
    };
    await t.schreiben(PLATZ_BESTAND, kopfText(kopf));
    // 2. after the commit: superseded blocks go. The stock is stored now, so a failure here is not a failed
    // write (R5B-5: the caller would take a stored change back and a retry would make it twice); a block
    // left over is listed and removed by the next write
    try {
      for (const s of ueberfluessig) await t.entfernen(s);
    } catch {
      /* left for the next write */
    }
    merkenNach(t, serie, stand);
  } catch (e) {
    merk.delete(t); // the store's state is uncertain: read the head again next time
    throw e;
  }
}

const BLOCK_VORSILBE = 'bestand:b:';

/** Removes the stored stock with all its blocks (the ring and the other encrypted pieces stay). */
export async function bestandVerwerfen(k: Kasten): Promise<void> {
  const t = tresorVon(k);
  merk.delete(t);
  await t.entfernen(PLATZ_BESTAND); // the head first: no half stock stays readable
  for (const s of await t.auflisten(BLOCK_VORSILBE)) await t.entfernen(s);
}

function anfrage<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((ok, nein) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => nein(r.error ?? new Error('IndexedDB-Fehler'));
  });
}

function fertig(t: IDBTransaction): Promise<void> {
  return new Promise((ok, nein) => {
    t.oncomplete = () => ok();
    // a full store aborts without an error event (seen in the the original app)
    t.onabort = () => nein(t.error ?? new Error('Speichern abgebrochen – Speicher voll?'));
    t.onerror = () => nein(t.error ?? new Error('IndexedDB-Fehler'));
  });
}

export {
  NurLesenFehler,
  aenderungVerweigert,
  schreibsperreAktiv,
  schreibsperreSetzen,
  serverLesemodusAktiv,
  serverLesemodusSetzen,
} from './schreibsperre';

/** A store that refuses writes (put, delete, create) to the data slots while this tab only reads. */
export function mitSchreibsperre(k: Kasten): Kasten {
  return {
    get tresor() {
      return k.tresor;
    },
    get: (s) => k.get(s),
    put: async (s, v) => {
      schreibenPruefen(s);
      await k.put(s, v);
    },
    del: async (s) => {
      schreibenPruefen(s);
      await k.del(s);
    },
    holenOderAnlegen: async (s, neu) => {
      const da = await k.get(s);
      if (da !== undefined) return da;
      schreibenPruefen(s);
      return k.holenOderAnlegen(s, neu);
    },
  };
}

/** The browser's store: database `bv-ablage`, one object store `daten`. */
export function idbKasten(name = 'bv-ablage'): Kasten {
  return mitSchreibsperre(idbKastenRoh(name));
}

function idbKastenRoh(name: string): Kasten {
  let db: Promise<IDBDatabase> | undefined;
  const oeffnenDb = () =>
    (db ??= new Promise((ok, nein) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('daten');
      r.onsuccess = () => {
        r.result.onversionchange = () => r.result.close();
        ok(r.result);
      };
      r.onerror = () => nein(r.error ?? new Error('IndexedDB nicht verfügbar'));
      r.onblocked = () => nein(new Error('IndexedDB blockiert – andere Fenster der App schließen'));
    }));
  const mit = async <T>(
    modus: IDBTransactionMode,
    tun: (s: IDBObjectStore) => Promise<T>,
  ): Promise<T> => {
    const t = (await oeffnenDb()).transaction('daten', modus);
    const ende = fertig(t);
    const wert = await tun(t.objectStore('daten'));
    await ende;
    return wert;
  };
  return {
    get tresor() {
      return standardTresor();
    },
    get: (k) => mit('readonly', (s) => anfrage(s.get(k))),
    put: (k, v) => mit('readwrite', async (s) => void (await anfrage(s.put(v, k)))),
    del: (k) => mit('readwrite', async (s) => void (await anfrage(s.delete(k)))),
    holenOderAnlegen: (k, neu) =>
      mit('readwrite', async (s) => {
        const da: unknown = await anfrage(s.get(k));
        if (da !== undefined) return da;
        await anfrage(s.put(neu, k));
        return neu;
      }),
  };
}
