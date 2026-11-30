// The operation of the sync as the pages show it (#20b), pure: the status line and its words, friendly texts
// for what can go wrong on the way to the server, the check marks of the devices side by side, the device
// and user lists as the stock holds them (`geraet:<id>` / `benutzer:<id>`), the overview before founding.
// Nothing here reads a clock or a store.
import { kennungNormal } from '../benutzer/regeln';
import { wertAm } from '../modell/eintraege';
import type { Bestand, Tag } from '../modell/typen';
import { rechteAktiv, rechteVon } from '../rechte/rechte';
import { benutzerStatus, geraetBenutzer, geraetStatus, type Status } from '../rechte/vertrauen';
import type { Marke } from './vollstand';

// ---- the status line --------------------------------------------------------------------------------

/** What the machine's runner knows (plain data; `io/abgleich/betrieb.ts` fills it). */
export interface BetriebStatus {
  /** Last receipt number applied on this device. */
  readonly eingang: number;
  /** Own transactions not yet confirmed by the server. */
  readonly ausstehend: number;
  /** R4-1: of these, the ones without a receipt number (really not at the club); unknown before a round. */
  readonly ungesendet?: number;
  /** Device time (epoch ms) of the last round that went through. */
  readonly letzterErfolg?: number;
  readonly laeuft: boolean;
  /** The server could not be reached in the last round. */
  readonly offline: boolean;
  /** The last round failed for another reason (text for the user). */
  readonly fehler?: string;
  /** A package waits for a content block that is not on the server yet. */
  readonly blockWartet: boolean;
  /** Own changes that need a look (proposal, refused, number renewed). */
  readonly beachten: number;
  /** A heavy step runs in the background (the page stays usable): what and how far. */
  readonly arbeit?: ArbeitStand;
}

/**
 * R4-1: own changes are still not at the club, so the write lock must not go back. Counts only what has no
 * receipt number; before the first round knows that, every pending transaction counts (the safe side).
 */
export function istUngesendet(z: Pick<BetriebStatus, 'ausstehend' | 'ungesendet'>): boolean {
  return (z.ungesendet ?? z.ausstehend) > 0;
}

/** The heavy steps that report progress (`logic/abgleich/rechnen.ts` task names). */
export type ArbeitArt =
  | 'gruendung'
  | 'paket'
  | 'vorbereiten'
  | 'anwenden'
  | 'vollstand'
  | 'sicht'
  | 'standLesen'
  | 'importEinlesen';

export interface ArbeitStand {
  readonly was: ArbeitArt;
  /** Steps done of `von`. */
  readonly teil: number;
  readonly von: number;
  /** The step in words (German), optional. */
  readonly text?: string;
}

const ARBEIT_NAME: Record<ArbeitArt, string> = {
  gruendung: 'Gründen',
  paket: 'Pakete vorbereiten',
  vorbereiten: 'Pakete öffnen',
  anwenden: 'Änderungen anwenden',
  vollstand: 'Vollstand erstellen',
  sicht: 'Ansicht berechnen',
  standLesen: 'Bestand lesen',
  importEinlesen: 'Sicherung lesen',
};

/** „Gründen: Teil 2 von 3“ — the step being worked on, counted from 1. */
export function arbeitText(a: ArbeitStand): string {
  const von = Math.max(1, a.von);
  const teil = Math.min(von, Math.max(0, a.teil) + 1);
  return `${ARBEIT_NAME[a.was]}: Teil ${teil} von ${von}`;
}

export type Stufe = 'ok' | 'warnung' | 'fehler';

/** „gerade eben“, „vor 3 Min.“, „vor 2 Std.“, „vor 4 Tagen“. */
export function vorZeit(jetztMs: number, ms: number): string {
  const s = Math.max(0, Math.floor((jetztMs - ms) / 1000));
  if (s < 45) return 'gerade eben';
  const min = Math.round(s / 60);
  if (min < 60) return `vor ${min} Min.`;
  const std = Math.round(min / 60);
  if (std < 48) return `vor ${std} Std.`;
  const tage = Math.round(std / 24);
  return tage === 1 ? 'vor 1 Tag' : `vor ${tage} Tagen`;
}

const ausstehendText = (n: number) => (n === 1 ? '1 ausstehend' : `${n} ausstehend`);

/**
 * The line for the top bar (`kurz`), the sentence for the device page (`lang`) and how loud it is.
 * Offline and failures are not alarms by themselves: what was done stays on the device and is sent later.
 */
export function statusZeile(
  s: BetriebStatus,
  jetztMs: number,
): { kurz: string; lang: string; stufe: Stufe } {
  const teile = [`Stand ${s.eingang}`];
  if (s.arbeit) teile.push(arbeitText(s.arbeit));
  else if (s.laeuft) teile.push('gleicht ab …');
  else if (s.offline) teile.push('offline');
  else if (s.fehler !== undefined) teile.push('Abgleich gestört');
  else if (s.letzterErfolg !== undefined)
    teile.push(`abgeglichen ${vorZeit(jetztMs, s.letzterErfolg)}`);
  else teile.push('noch nicht abgeglichen');
  if (s.ausstehend > 0) teile.push(ausstehendText(s.ausstehend));
  const kurz = teile.join(' · ');
  const lang: string[] = [];
  if (s.arbeit)
    lang.push(
      `${arbeitText(s.arbeit)}${s.arbeit.text !== undefined ? ` (${s.arbeit.text})` : ''}. Das läuft im Hintergrund; du kannst die Seite weiter bedienen.`,
    );
  if (s.offline)
    lang.push(
      s.ausstehend > 0
        ? `Der Vereinsserver ist nicht erreichbar. ${ausstehendText(s.ausstehend)}: Deine Änderungen bleiben auf diesem Gerät und werden gesendet, sobald das Netz wieder da ist.`
        : 'Der Vereinsserver ist nicht erreichbar. Du kannst weiterarbeiten; alles wird später abgeglichen.',
    );
  else if (s.fehler !== undefined) lang.push(s.fehler);
  if (s.blockWartet)
    lang.push(
      'Eine Änderung eines anderen Geräts ist noch nicht vollständig auf dem Server angekommen; ab dort wartet dieses Gerät.',
    );
  if (s.beachten > 0)
    lang.push(
      s.beachten === 1
        ? '1 eigene Änderung braucht einen Blick (siehe „Meine Änderungen“).'
        : `${s.beachten} eigene Änderungen brauchen einen Blick (siehe „Meine Änderungen“).`,
    );
  const stufe: Stufe =
    s.fehler !== undefined
      ? 'fehler'
      : s.offline || s.blockWartet || s.beachten > 0
        ? 'warnung'
        : 'ok';
  return { kurz, lang: lang.join(' '), stufe };
}

// ---- packages the server has deleted ----------------------------------------------------------------------

/**
 * Has the server deleted packages a device at receipt number `seit` still needs? `liste` is its answer to
 * „everything after `seit`“. The numbers are gapless, so the first one must be the next. An empty answer below
 * the head is a gap too (all deleted: `aelteste` 0), unless `aelteste` shows the next package is there (it
 * came in while the server was answering).
 */
export function paketeFehlen(
  seit: number,
  liste: {
    readonly pakete: readonly { readonly nr: number }[];
    readonly hoechste: number;
    readonly aelteste?: number | undefined;
  },
): boolean {
  const erstes = liste.pakete[0];
  if (erstes) return erstes.nr > seit + 1;
  if (liste.hoechste <= seit) return false;
  const a = liste.aelteste;
  return a === undefined || a === 0 || a > seit + 1;
}

export const standFehltText = (eingang: number, hoechste: number): string =>
  `Dieses Gerät kann nicht weiter abgleichen. Der Vereinsserver hat Änderungen schon gelöscht, die diesem Gerät noch fehlen (Stand dieses Geräts: ${eingang}, beim Verein: ${hoechste}). Änderungen der anderen kommen hier nicht mehr an. Noch nicht gesendete eigene Änderungen bleiben auf diesem Gerät. Bitte nichts löschen und einen Verwalter ansprechen.`;

/** Why a refill did not get the whole stock (what the fetch still waits for), `undefined` when it did. */
export function befuellenOffenText(geholt: {
  readonly blockWartet?: { readonly eingang: number } | undefined;
  readonly schluesselWartet?:
    { readonly eingang: number; readonly epochen: readonly number[] } | undefined;
}): string | undefined {
  const { schluesselWartet: s, blockWartet: b } = geholt;
  const was = s
    ? `Ab Änderung ${s.eingang} fehlt diesem Gerät der Vereinsschlüssel der Epoche ${s.epochen.join(', ')}.`
    : b
      ? `Ab Änderung ${b.eingang} fehlen auf dem Vereinsserver noch Inhalte.`
      : undefined;
  return was === undefined
    ? undefined
    : `Der Stand ist nicht vollständig angekommen, das Wiederbefüllen ist nicht gelungen. ${was} Bitte später noch einmal versuchen; bleibt es dabei, einen Verwalter ansprechen.`;
}

/** The user's words for a failed round: the kind of the server's refusal and its message. */
export function abgleichFehlerText(art: string | undefined, meldung: string): string {
  switch (art) {
    case 'netz':
      return 'Der Vereinsserver ist nicht erreichbar.';
    case 'unangemeldet':
      return 'Der Server kennt dieses Gerät nicht (mehr). Bitte auf der Seite „Geräte“ prüfen oder das Gerät neu koppeln.';
    case 'zu-viele-anfragen':
      return 'Der Server bittet um eine kurze Pause; der Abgleich versucht es gleich noch einmal.';
    case 'server':
      return 'Der Vereinsserver hat einen Fehler gemeldet; der Abgleich versucht es später noch einmal.';
    case 'zu-gross':
      return 'Eine Änderung ist für den Server zu groß. Bitte die Handlung in kleineren Schritten wiederholen.';
    case 'antwort':
      return 'Die Antwort des Servers war nicht lesbar; der Abgleich versucht es später noch einmal.';
    default:
      return meldung === ''
        ? 'Der Abgleich ist fehlgeschlagen.'
        : `Der Abgleich ist fehlgeschlagen: ${meldung}`;
  }
}

// ---- the check marks ------------------------------------------------------------------------------------

/**
 * A mark as stored: `eigen` = this device's own check value for the mark's receipt number, taken at the moment
 * the mark came in (the state before it), when this device stood at that number then.
 */
export type GesehenerMarke = Marke & { readonly eigen?: string };

export interface MarkenZeile {
  readonly geraet: string;
  readonly name: string;
  readonly eingang: number;
  readonly pruefwert: string;
  /**
   * Do the values agree? Compared at the receipt number of the mark: when the mark came in this device had that
   * very state (`eigen`), else only a mark of this device's current number can be compared.
   */
  readonly vergleich: 'gleich' | 'abweichend' | 'anderer-eingang';
}

export interface MarkenAnsicht {
  /** At least one other device marked this device's receipt number with the same value. */
  readonly bestaetigt: boolean;
  /** Another device marked this receipt number with another value (a fork or a faulty device). */
  readonly widerspruch: boolean;
  /** The newest mark of every other device. */
  readonly zeilen: readonly MarkenZeile[];
}

/** The 64-hex check value as 8 groups of 4 for reading aloud: `a1b2 c3d4 …` (the first 32 characters). */
export const pruefwertKurz = (p: string): string =>
  (p.slice(0, 32).match(/.{1,4}/g) ?? []).join(' ');

function vergleichen(
  m: GesehenerMarke,
  eigen: { readonly eingang: number; readonly pruefwert: string },
): MarkenZeile['vergleich'] {
  // the value this device had at the mark's number (taken when the mark came in) …
  if (m.eigen !== undefined) return m.eigen === m.pruefwert ? 'gleich' : 'abweichend';
  // … or, without it, only a mark of the current number can be compared
  if (m.eingang !== eigen.eingang) return 'anderer-eingang';
  return m.pruefwert === eigen.pruefwert ? 'gleich' : 'abweichend';
}

export function markenAnsicht(
  eigen: { readonly eingang: number; readonly pruefwert: string },
  marken: readonly GesehenerMarke[],
  eigeneKennung: string,
  namen: ReadonlyMap<string, string>,
): MarkenAnsicht {
  const neueste = new Map<string, GesehenerMarke>();
  for (const m of marken) {
    if (m.geraet === eigeneKennung) continue;
    const alt = neueste.get(m.geraet);
    if (!alt || m.eingang >= alt.eingang) neueste.set(m.geraet, m);
  }
  const zeilen = [...neueste.values()]
    .map((m): MarkenZeile => ({
      geraet: m.geraet,
      name: namen.get(m.geraet) ?? m.geraet.slice(0, 8),
      eingang: m.eingang,
      pruefwert: m.pruefwert,
      vergleich: vergleichen(m, eigen),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const andere = marken.filter((m) => m.geraet !== eigeneKennung);
  return {
    bestaetigt: andere.some((m) => vergleichen(m, eigen) === 'gleich'),
    widerspruch: andere.some((m) => vergleichen(m, eigen) === 'abweichend'),
    zeilen,
  };
}

// ---- devices and users as the stock holds them -----------------------------------------------------------

export interface VereinsGeraet {
  readonly kennung: string;
  readonly name: string;
  /** Identifier of the owner, normalised. */
  readonly benutzer: string;
  readonly benutzerName: string;
  readonly status: Status;
  /** The blocked device this one replaced. */
  readonly ersetzt?: string;
  /** Another device replaced this (blocked) one. */
  readonly ersetztDurch?: string;
  readonly pruefcode: string;
  /** Device time of the newest change this device wrote into the log (`''` = none yet). */
  readonly letzteAenderung: string;
  readonly eigenes: boolean;
}

const text = (w: unknown): string => (typeof w === 'string' ? w : '');

/** The devices of the club (objects `geraet:<id>`), the own first, then by name. */
export function vereinsGeraete(
  b: Bestand,
  eigeneKennung: string | undefined,
  tag: Tag,
): VereinsGeraet[] {
  const zuletzt = new Map<string, string>();
  for (const a of b.protokoll)
    if (a.geraet !== undefined && a.erfasstAm > (zuletzt.get(a.geraet) ?? ''))
      zuletzt.set(a.geraet, a.erfasstAm);
  const objekte = [...b.objekte.values()].filter((o) => o.art === 'geraet');
  const ersetztDurch = new Map<string, string>();
  for (const o of objekte)
    if (o.bezug.ersetzt !== undefined)
      ersetztDurch.set(o.bezug.ersetzt, o.id.slice('geraet:'.length));
  const zeilen = objekte.map((o): VereinsGeraet => {
    const kennung = o.id.slice('geraet:'.length);
    const benutzer = geraetBenutzer(b, kennung) ?? '';
    const ersetzt = o.bezug.ersetzt;
    const durch = ersetztDurch.get(kennung);
    return {
      kennung,
      name: text(wertAm(o.felder.name, tag)) || kennung.slice(0, 8),
      benutzer,
      benutzerName:
        text(wertAm(b.objekte.get(`benutzer:${benutzer}`)?.felder.name, tag)) || benutzer,
      status: geraetStatus(b, kennung),
      ...(ersetzt !== undefined ? { ersetzt } : {}),
      ...(durch !== undefined ? { ersetztDurch: durch } : {}),
      pruefcode: o.bezug.pruefcode ?? '',
      letzteAenderung: zuletzt.get(kennung) ?? '',
      eigenes: kennung === eigeneKennung,
    };
  });
  return zeilen.sort(
    (x, y) => Number(y.eigenes) - Number(x.eigenes) || x.name.localeCompare(y.name, 'de'),
  );
}

export interface VereinsBenutzer {
  readonly kennung: string;
  readonly name: string;
  readonly status: Status;
  /** May manage users and rights today (always true while no rights exist). */
  readonly verwalter: boolean;
  readonly geraete: number;
}

/** The users of the club (objects `benutzer:<id>`), by name. */
export function vereinsBenutzer(b: Bestand, tag: Tag): VereinsBenutzer[] {
  const geraete = new Map<string, number>();
  for (const o of b.objekte.values())
    if (o.art === 'geraet' && geraetStatus(b, o.id.slice(7)) === 'aktiv') {
      const k = geraetBenutzer(b, o.id.slice('geraet:'.length));
      if (k !== undefined) geraete.set(k, (geraete.get(k) ?? 0) + 1);
    }
  return [...b.objekte.values()]
    .filter((o) => o.art === 'benutzer')
    .map((o): VereinsBenutzer => {
      const kennung = o.id.slice('benutzer:'.length);
      return {
        kennung,
        name: text(wertAm(o.felder.name, tag)) || kennung,
        status: benutzerStatus(b, kennung),
        verwalter: !rechteAktiv(b) || rechteVon(b, kennung, tag).rechteVerwalten,
        geraete: geraete.get(kennungNormal(kennung)) ?? 0,
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name, 'de'));
}

// ---- before founding -----------------------------------------------------------------------------------------

export interface GruendungsUebersicht {
  readonly objekte: number;
  /** Objects per kind, the larger first. */
  readonly nachArt: readonly { readonly art: string; readonly anzahl: number }[];
  /** Log lines that go along as history. */
  readonly verlauf: number;
  /** Open proposals: they do not go along (decide them first). */
  readonly offeneVorschlaege: number;
  /** Rough size of what goes to the server, in kilobytes (plain text before packing and sealing). */
  readonly kilobyte: number;
}

export function gruendungsUebersicht(b: Bestand): GruendungsUebersicht {
  const art = new Map<string, number>();
  let bytes = 0;
  for (const o of b.objekte.values()) {
    art.set(o.art, (art.get(o.art) ?? 0) + 1);
    bytes += JSON.stringify(o).length;
  }
  let verlauf = 0;
  let offen = 0;
  for (const a of b.protokoll)
    if (a.status === 'vorschlag') offen++;
    else {
      verlauf++;
      bytes += JSON.stringify(a).length;
    }
  return {
    objekte: b.objekte.size,
    nachArt: [...art.entries()]
      .map(([k, anzahl]) => ({ art: k, anzahl }))
      .sort((x, y) => y.anzahl - x.anzahl || x.art.localeCompare(y.art)),
    verlauf,
    offeneVorschlaege: offen,
    kilobyte: Math.max(1, Math.round(bytes / 1024)),
  };
}
