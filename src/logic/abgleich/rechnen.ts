// The heavy, pure steps of the sync, as named tasks (`docs/ergebnisse/abgleich-verdrahtung.md`, chapter
// „Arbeiter“): founding the club from a stock, opening packages and putting their blocks in, applying them to
// the confirmed state, making a full state. Every task takes plain data in (structured clonable) and gives
// plain data back, and reaches the outside only through the small `Host` (signing, fetching a block,
// progress). So the same function runs in a Web Worker (`io/arbeiter/`) or directly on the main thread
// (fallback, tests) and gives the same result.
//
// What a task never gets: the device key (signing goes through `Host.signieren`, the key stays on the main
// thread), the stores, the network. The club key comes in as raw bytes for the length of one call and is not
// kept (`vereinsschluesselAus` derives non-extractable keys from it; nothing here holds on to them).
import type { Bestand, Tag } from '../modell/typen';
import { importModul } from 'bv-import-modul';
import type { ImportAus, ImportEin } from '../import/modul';
import { sichtBerechnen, type Sicht } from '../speicher/anwendstand';
import { standAusBloecken, type Kopf2 } from '../speicher/segmente';
import type { Vereinsstand } from '../speicher/vereinsstand';
import {
  eingaengeAnwenden,
  eingangUeberspringen,
  signaturSchluesselFuer,
  standPruefwert,
  vorgangEchtheit,
  type AnwendKontext,
  type AnwendStand,
  type Eingangsvorgang,
  type VorgangErgebnis,
} from './anwenden';
import type { GesehenerMarke } from './betrieb';
import { gruendungsTeile } from './gruendung';
import { epochenKopf, neuesteEpoche } from './epochen';
import { zieleAus, type Schwaerzungseintrag } from './schwaerzen';
import type { GenesisEingabe } from './genesis';
import {
  PaketFehler,
  type PaketInhalt,
  type PaketOptionen,
  blockOeffnen,
  paketErzeugen,
  paketOeffnen,
  type PaketAusgang,
  paketSignaturPruefen,
  vereinsschluesselAus,
} from './paket';
import {
  VorgangFehler,
  vorgangBlockEinsetzen,
  vorgangErzeugen,
  vorgangFehlendeBloecke,
  vorgangKennung,
  vorgangLesen,
  vorgangSignieren,
  vorgangTeile,
  type TeilInhalt,
  type Vorgang,
} from './vorgang';
import { markeLesen, vollstandErzeugen, type Packer, type VollstandKopf } from './vollstand';
import type { PaketEintrag } from '../server/protokoll';
import { geraetSchluessel } from '../rechte/vertrauen';

// ---- the way out: what a task may ask of its caller -------------------------------------------------------

/**
 * What a task reaches outside of its own computation. In the worker every call goes to the main thread
 * (`io/arbeiter/`); directly it is the real thing.
 */
export interface Host {
  /** The browser's deflate (or a test's). */
  readonly packer: Packer;
  /** Signs bytes with this device's signing key (the key never leaves the main thread). Base64url, P1363. */
  signieren(bytes: Uint8Array): Promise<string>;
  /** The content block with this id (local copy or server), `undefined` when the server does not hold it yet. */
  block(kennung: string): Promise<Uint8Array | undefined>;
  /**
   * `teil` of `von` steps done; also the place where a cancelled task stops (it throws then).
   * `text` names the step for the user (German), optional.
   */
  fortschritt(teil: number, von: number, text?: string): void;
}

// ---- founding ---------------------------------------------------------------------------------------------

/** Parts per founding transaction (the limit of one transaction is 20 000). */
export const GRUENDUNG_TEILE = 19_000;
/** Text per founding transaction (the limit of all blocks of one transaction is 8 MB). */
export const GRUENDUNG_BYTES = 6 * 1024 * 1024;

export interface GruendungEin {
  readonly bestand: Bestand;
  readonly verein: string;
  /** The device id at the server. */
  readonly geraet: string;
  readonly benutzer: { readonly kennung: string; readonly name: string };
  readonly geraetDaten: GenesisEingabe['geraet'];
  /** Device time of the founding (ISO). */
  readonly am: string;
  readonly teileJeVorgang?: number;
}

/**
 * The signed founding transactions: the genesis opens the first with as much of the stock as fits (parts and
 * size); what does not fit follows in transactions of kind „aendern“ with the next numbers, in order.
 */
export async function gruendungBauen(e: GruendungEin, host: Host): Promise<Vorgang[]> {
  host.fortschritt(0, 1, 'Bestand zerlegen');
  const g = gruendungsTeile(e.bestand, {
    vereinskennung: e.verein,
    benutzer: e.benutzer,
    geraet: e.geraetDaten,
    wer: { am: e.am, von: e.benutzer.kennung, geraet: e.geraet },
  });
  const maxTeile = Math.max(e.teileJeVorgang ?? GRUENDUNG_TEILE, g.genesis.length + 1);
  // the stock first, then its history (the lines belong to objects that exist by then)
  const alleTeile = [...g.genesis, ...g.bestand, ...g.verlauf];
  const stuecke: TeilInhalt[][] = [];
  let aktuell: TeilInhalt[] = [];
  let bytes = 0;
  for (const t of alleTeile) {
    // text of the part plus its salt and check value in the block
    const n = JSON.stringify(t).length + 130;
    if (aktuell.length > 0 && (aktuell.length >= maxTeile || bytes + n > GRUENDUNG_BYTES)) {
      stuecke.push(aktuell);
      aktuell = [];
      bytes = 0;
    }
    aktuell.push(t);
    bytes += n;
  }
  if (aktuell.length > 0) stuecke.push(aktuell);
  const vorgaenge: Vorgang[] = [];
  for (const [i, teile] of stuecke.entries()) {
    host.fortschritt(i + 1, stuecke.length + 1, 'Vorgang bauen und prüfen');
    vorgaenge.push(
      await vorgangSignieren(
        await vorgangErzeugen({
          verein: e.verein,
          geraet: e.geraet,
          nr: i + 1,
          basis: 0,
          basisKette: '',
          benutzer: e.benutzer.kennung,
          seite: 'mitglieder',
          art: i === 0 ? 'genesis' : 'aendern',
          atomar: true,
          geraetezeit: e.am,
          grund: 'Gründung des Vereins',
          ...(i === 0 ? { eindeutig: g.eindeutig } : {}),
          teile,
        }),
        host,
      ),
    );
  }
  host.fortschritt(stuecke.length + 1, stuecke.length + 1, 'Gründung fertig');
  return vorgaenge;
}

// ---- making a package -------------------------------------------------------------------------------------

export interface PaketEin {
  /** A complete, signed transaction. */
  readonly vorgang: Vorgang;
  readonly verein: string;
  /** The raw club key (32 bytes), for this call only. */
  readonly vereinsschluessel: Uint8Array;
}

/** Packs and seals a transaction: its content blocks as documents and the envelope as the package. */
export async function paketBauen(e: PaketEin, host: Host): Promise<PaketAusgang> {
  host.fortschritt(0, 1, 'Paket packen und verschlüsseln');
  const r = await paketErzeugen(e.vorgang, {
    verein: e.verein,
    schluessel: await vereinsschluesselAus(e.vereinsschluessel),
    packer: host.packer,
    signierer: host,
  });
  host.fortschritt(1, 1, 'Paket fertig');
  return r;
}

// ---- opening packages -------------------------------------------------------------------------------------

/** A package as the machine has opened it: what applying needs. */
export interface Vorbereitet {
  readonly eingang: number;
  readonly paketKennung: string;
  readonly uploader: string;
  readonly bytes: Uint8Array;
  readonly signatur: string;
  readonly zeit: number;
  readonly vorgang?: Vorgang;
  /** The package cannot be read: the receipt number is used up, nothing applies. */
  readonly ungueltig?: string;
  /** The reading failed on decryption (a wrong club key looks like this). */
  readonly entschluesselung?: true;
  /** The epoch of the club key that opened the package (0 = the founding key). */
  readonly epoche?: number;
  readonly wartet?: readonly number[];
  /** The ids of the block documents (their local copies go once the transaction is applied). */
  readonly bloecke?: readonly string[];
}

export interface VorbereitenEin {
  readonly pakete: readonly PaketEintrag[];
  readonly verein: string;
  /** The raw club key (32 bytes), for this call only. */
  readonly vereinsschluessel: Uint8Array;
  /**
   * All keys of the epochs this device holds (newest first, epoch 0 = the founding key), for this call only;
   * each package is opened with the first that fits. Default: `vereinsschluessel` as epoch 0.
   */
  readonly epochen?: readonly { readonly epoche: number; readonly roh: Uint8Array }[];
}

/**
 * Opens the packages (club key), reads the transaction head and brings in the content blocks (`host.block`:
 * local copy or server). A package that cannot be read is marked, one whose block is missing waits and
 * ends the list (nothing after it can be applied).
 */
export async function paketeVorbereiten(e: VorbereitenEin, host: Host): Promise<Vorbereitet[]> {
  const schluessel: { epoche: number; opt: Omit<PaketOptionen, 'signierer'> }[] = [];
  for (const k of e.epochen ?? [{ epoche: 0, roh: e.vereinsschluessel }])
    schluessel.push({
      epoche: k.epoche,
      opt: { verein: e.verein, schluessel: await vereinsschluesselAus(k.roh), packer: host.packer },
    });
  const aus: Vorbereitet[] = [];
  let nr = 0;
  for (const p of e.pakete) {
    host.fortschritt(nr++, e.pakete.length, 'Pakete öffnen');
    const basis = {
      eingang: p.nr,
      paketKennung: p.kennung,
      uploader: p.geraet,
      bytes: p.block,
      signatur: p.signatur,
      zeit: p.zeit,
    };
    // the keys of all epochs, newest first: the blocks of a package are sealed with the package's key
    let inhalt: PaketInhalt | undefined;
    let opt = schluessel[0]?.opt;
    let epoche = 0;
    let grund = 'Kein Vereinsschlüssel';
    for (const k of schluessel) {
      try {
        inhalt = await paketOeffnen(p.block, k.opt);
        opt = k.opt;
        epoche = k.epoche;
        break;
      } catch (err) {
        grund = err instanceof PaketFehler ? err.message : String(err);
      }
    }
    if (inhalt === undefined || opt === undefined) {
      aus.push({ ...basis, ungueltig: grund, entschluesselung: true });
      continue;
    }
    const geoeffnet = { ...basis, epoche };
    let v: Vorgang;
    try {
      v = vorgangLesen(inhalt.kopfText);
    } catch (err) {
      aus.push({
        ...geoeffnet,
        ungueltig: err instanceof VorgangFehler ? err.message : String(err),
      });
      continue;
    }
    const blocks = v.kopf.blocks?.length ?? 0;
    if (inhalt.bloecke.length !== blocks) {
      aus.push({ ...geoeffnet, ungueltig: 'Zahl der Blöcke passt nicht zum Kopf' });
      continue;
    }
    const fehlend: number[] = [];
    let kaputt: string | undefined;
    for (let i = 0; i < blocks && kaputt === undefined; i++) {
      host.fortschritt(nr, e.pakete.length, 'Blöcke prüfen');
      const kennung = inhalt.bloecke[i] as string;
      const bytes = await host.block(kennung);
      if (bytes === undefined) {
        fehlend.push(i);
        continue;
      }
      try {
        v = vorgangBlockEinsetzen(v, await blockOeffnen(bytes, kennung, opt));
      } catch (err) {
        kaputt = err instanceof Error ? err.message : String(err);
      }
    }
    if (kaputt !== undefined) {
      aus.push({ ...geoeffnet, ungueltig: kaputt });
      continue;
    }
    if (fehlend.length > 0) {
      aus.push({ ...geoeffnet, vorgang: v, wartet: fehlend, bloecke: inhalt.bloecke });
      break; // nothing after a waiting receipt can be applied: do not fetch more
    }
    aus.push({ ...geoeffnet, vorgang: v, bloecke: inhalt.bloecke });
  }
  host.fortschritt(e.pakete.length, e.pakete.length, 'Pakete öffnen');
  return aus;
}

// ---- applying ---------------------------------------------------------------------------------------------

/** The epochs the stock names (1 … newest) for which this device holds no key with the same check value. */
function fehlendeEpochen(b: Bestand, gehalten: ReadonlyMap<number, string>): number[] {
  const aus: number[] = [];
  for (let n = 1; n <= neuesteEpoche(b); n++)
    if (gehalten.get(n) !== epochenKopf(b, n)?.pruefwert) aus.push(n);
  return aus;
}

/** The server's day of a receipt (UTC): the same on every device, the rights of that day apply. */
export const serverTag = (zeitSekunden: number) =>
  new Date(zeitSekunden * 1000).toISOString().slice(0, 10);

export interface AnwendenEin {
  readonly stand: AnwendStand;
  readonly pakete: readonly Vorbereitet[];
  readonly verein: string;
  /**
   * The epochs whose keys this device holds, with their check values. With it a package counts only under an
   * epoch the stock knows at its place (same check value), and a package no key opens WAITS while the stock
   * names an epoch this device has no key for (its envelope is applied but not opened yet, or missing).
   */
  readonly epochen?: readonly { readonly epoche: number; readonly pruefwert: string }[];
}

export interface AnwendenAus {
  readonly stand: AnwendStand;
  readonly ergebnisse: readonly VorgangErgebnis[];
  readonly neueMarken: readonly GesehenerMarke[];
  /** Z6: redactions applied here (ids and field names only). */
  readonly schwaerzungenNeu: readonly Schwaerzungseintrag[];
  readonly angewendet: number;
  readonly blockWartet?: { readonly eingang: number; readonly bloecke: readonly number[] };
  /** The very first package could not be opened: the club key of this device does not fit the server's. */
  readonly schluesselFalsch?: true;
  /** A package waits for a key: the stock names epochs this device holds no key for (it and all after it). */
  readonly schluesselWartet?: { readonly eingang: number; readonly epochen: readonly number[] };
}

/**
 * Applies the prepared packages at their places: package signature (when the sending device is known),
 * signature and check values of the transaction, then the application itself, in the server's order.
 */
export async function paketeAnwenden(e: AnwendenEin, host: Host): Promise<AnwendenAus> {
  let a: AnwendStand = e.stand;
  const ergebnisse: VorgangErgebnis[] = [];
  const neueMarken: GesehenerMarke[] = [];
  const schwaerzungenNeu: Schwaerzungseintrag[] = [];
  let angewendet = 0;
  let blockWartet: { eingang: number; bloecke: readonly number[] } | undefined;
  let nr = 0;
  const gehalten = e.epochen ? new Map(e.epochen.map((x) => [x.epoche, x.pruefwert])) : undefined;
  const fertig = (): AnwendenAus => ({
    stand: a,
    ergebnisse,
    neueMarken,
    schwaerzungenNeu,
    angewendet,
    ...(blockWartet ? { blockWartet } : {}),
  });
  for (const p of e.pakete) {
    host.fortschritt(nr++, e.pakete.length, 'Änderungen anwenden');
    if (p.eingang <= a.eingang) continue;
    if (p.eingang !== a.eingang + 1) break;
    if (p.ungueltig !== undefined) {
      if (p.entschluesselung && a.eingang === 0) return { ...fertig(), schluesselFalsch: true };
      if (p.entschluesselung && gehalten) {
        const fehlen = fehlendeEpochen(a.bestand, gehalten);
        if (fehlen.length > 0)
          return { ...fertig(), schluesselWartet: { eingang: p.eingang, epochen: fehlen } };
      }
      a = eingangUeberspringen(a, p.eingang, p.paketKennung, p.ungueltig);
      angewendet++;
      continue;
    }
    // a package under an epoch counts only once the stock knows that epoch with the same key (a key of a
    // refused key change, or one the stock does not know yet, is a key the other devices do not have)
    if (gehalten && p.epoche !== undefined && p.epoche > 0) {
      const kopf = epochenKopf(a.bestand, p.epoche);
      if (kopf === undefined || kopf.pruefwert !== gehalten.get(p.epoche)) {
        a = eingangUeberspringen(
          a,
          p.eingang,
          p.paketKennung,
          `Paket unter einem Vereinsschlüssel (Epoche ${p.epoche}), den der Bestand an dieser Stelle nicht kennt`,
        );
        angewendet++;
        continue;
      }
    }
    const v = p.vorgang as Vorgang;
    if (p.wartet !== undefined || vorgangFehlendeBloecke(v).length > 0) {
      blockWartet = { eingang: p.eingang, bloecke: p.wartet ?? vorgangFehlendeBloecke(v) };
      break;
    }
    // the package signature, when the sending device is known here
    const absender = geraetSchluessel(a.bestand, p.uploader);
    let ungueltig: string | undefined;
    if (absender !== undefined && !(await paketSignaturPruefen(p.bytes, p.signatur, absender)))
      ungueltig = 'Die Paketsignatur stimmt nicht zum absendenden Gerät';
    if (ungueltig !== undefined) {
      a = eingangUeberspringen(a, p.eingang, p.paketKennung, ungueltig);
      angewendet++;
      continue;
    }
    const key = signaturSchluesselFuer(a.bestand, v);
    const echt =
      key === undefined
        ? `Der Schlüssel des Geräts ${v.kopf.geraet} ist hier unbekannt`
        : await vorgangEchtheit(v, key);
    if (echt === undefined) {
      const m = markeLesen(v);
      // a mark names the state its device had; if this device stands at that very number now, the value of
      // the state BEFORE the mark is the one to compare (afterwards the mark's own transaction is in it)
      if (m) neueMarken.push(m.eingang === a.eingang ? { ...m, eigen: standPruefwert(a) } : m);
    }
    const kontext: AnwendKontext = {
      tag: serverTag(p.zeit),
      verein: e.verein,
      ...(echt !== undefined ? { echtheit: echt } : {}),
    };
    const eingang: Eingangsvorgang = { eingang: p.eingang, vorgang: v };
    const r = eingaengeAnwenden(a, [eingang], () => kontext);
    a = r.stand;
    ergebnisse.push(...r.ergebnisse);
    angewendet++;
    // Z6: an applied redaction goes onto the list (ids and field names only)
    const kennung = vorgangKennung(v.kopf);
    if (v.kopf.art === 'schwaerzen' && a.ausgaenge.get(kennung)?.art === 'uebernommen')
      schwaerzungenNeu.push({
        kennung,
        eingang: p.eingang,
        benutzer: v.kopf.benutzer,
        am: v.kopf.geraetezeit,
        ziele: [...zieleAus(vorgangTeile(v).flatMap((t) => (t ? [t.inhalt] : [])))].map(
          ([id, f]) => [id, [...f].sort()] as const,
        ),
      });
  }
  host.fortschritt(e.pakete.length, e.pakete.length, 'Änderungen anwenden');
  return fertig();
}

// ---- the full state ---------------------------------------------------------------------------------------

export interface VollstandEin {
  readonly stand: AnwendStand;
  readonly verein: string;
  readonly geraet: string;
  /** The raw club key (32 bytes), for this call only. */
  readonly vereinsschluessel: Uint8Array;
  /** Device time, display only (ISO). */
  readonly jetzt: string;
}

/** The full state after `stand.eingang`: packed, sealed with the club key, signed (by `host.signieren`). */
export async function vollstandBauen(
  e: VollstandEin,
  host: Host,
): Promise<{ block: Uint8Array; kopf: VollstandKopf }> {
  host.fortschritt(0, 1, 'Vollstand packen');
  const schluessel = (await vereinsschluesselAus(e.vereinsschluessel)).aes;
  const r = await vollstandErzeugen(e.stand, {
    verein: e.verein,
    geraet: e.geraet,
    schluessel,
    signierer: host,
    packer: host.packer,
    jetzt: e.jetzt,
  });
  host.fortschritt(1, 1, 'Vollstand fertig');
  return r;
}

// ---- the local view ---------------------------------------------------------------------------------------

export interface SichtEin {
  readonly stand: AnwendStand;
  readonly ausstehend: readonly Vorgang[];
  readonly tag: Tag;
}

/**
 * The view: the confirmed state with the pending own transactions applied on top (`sichtBerechnen`). With a
 * big pending transaction (the founding) this is the longest single calculation on the page.
 */
export async function sichtRechnen(e: SichtEin, host: Host): Promise<Sicht> {
  host.fortschritt(0, 1, 'Ansicht berechnen');
  const r = sichtBerechnen(e.stand, e.ausstehend, e.tag);
  host.fortschritt(1, 1, 'Ansicht fertig');
  return r;
}

// ---- reading the stored stock -------------------------------------------------------------------------------

export interface StandLesenEin {
  readonly kopf: Kopf2;
  /** Slot → plain text of the block (decrypted and checked against its check sum by the caller). */
  readonly texte: readonly (readonly [string, string])[];
}

/**
 * Builds the stock record from the plain texts of its blocks (strict, `StandFehler` when it is damaged).
 * Reading re-checks every part of the stored pending transactions, which is the bulk of the work.
 */
export async function standLesen(e: StandLesenEin, host: Host): Promise<Vereinsstand> {
  host.fortschritt(0, 1, 'Bestand lesen');
  const texte = new Map(e.texte);
  const r = standAusBloecken(e.kopf, (b) => texte.get(b.slot) ?? '');
  host.fortschritt(1, 1, 'Bestand gelesen');
  return r;
}

// ---- reading a source program's backup (import module) ----------------------------------------------------

/** Reads the backup tables and maps them to the data model (the import's heavy part: ≈ 0.4 s per 14 MB + mapping). */
export async function importEinlesen(e: ImportEin, host: Host): Promise<ImportAus> {
  if (!importModul) throw new Error('In dieser Fassung ist kein Importmodul eingebaut');
  return importModul.einlesen(e, (n, von, text) => host.fortschritt(n, von, text));
}

// ---- the registry ------------------------------------------------------------------------------------------

/** Task name → input and output; the one list the worker, the client and the tests share. */
export interface Aufgaben {
  gruendung: { ein: GruendungEin; aus: Vorgang[] };
  paket: { ein: PaketEin; aus: PaketAusgang };
  vorbereiten: { ein: VorbereitenEin; aus: Vorbereitet[] };
  anwenden: { ein: AnwendenEin; aus: AnwendenAus };
  vollstand: { ein: VollstandEin; aus: { block: Uint8Array; kopf: VollstandKopf } };
  sicht: { ein: SichtEin; aus: Sicht };
  standLesen: { ein: StandLesenEin; aus: Vereinsstand };
  importEinlesen: { ein: ImportEin; aus: ImportAus };
}
export type AufgabeName = keyof Aufgaben;

export const AUFGABEN: {
  [N in AufgabeName]: (ein: Aufgaben[N]['ein'], host: Host) => Promise<Aufgaben[N]['aus']>;
} = {
  gruendung: gruendungBauen,
  paket: paketBauen,
  vorbereiten: paketeVorbereiten,
  anwenden: paketeAnwenden,
  vollstand: vollstandBauen,
  sicht: sichtRechnen,
  standLesen,
  importEinlesen,
};

export const AUFGABEN_NAMEN = Object.keys(AUFGABEN) as readonly AufgabeName[];
