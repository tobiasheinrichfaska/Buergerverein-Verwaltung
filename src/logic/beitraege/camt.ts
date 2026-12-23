// Reader for bank statements in camt.053 (ISO 20022, versions .001.02 and .001.08). Pure logic: a small
// strict XML reader of its own (no DOMParser, no DTD, no external entities) and the mapping of every
// booking entry (Ntry) to the same row type the CSV reader produces, so `zahlungenZuordnen` takes the
// rows unchanged. Names of elements are read without their namespace prefix.
import { istTag } from '../modell/eintraege';
import type { Auszugsfehler, Auszugszeile } from './zahlungen';

/** Upper limit of the file text (characters). */
export const CAMT_MAX_ZEICHEN = 20 * 1024 * 1024;
const MAX_TIEFE = 64;

/** A statement row plus what only camt carries. The extra fields are optional, so it is a plain row too. */
export interface CamtZeile extends Auszugszeile {
  readonly endToEndId: string;
  readonly mandatsreferenz: string;
  /** True when the entry carries return information (RtrInf), i.e. a returned direct debit. */
  readonly ruecklastschrift: boolean;
  /** Reason code or text of the return (RtrInf/Rsn), empty when none. */
  readonly rueckgrund: string;
  /**
   * Charges the bank states for the transaction (`Chrgs`: `TtlChrgsAndTaxAmt`, else the sum of the `Amt`
   * of its records), in cent; absent when the file states none or not in euro. Read only, never guessed.
   */
  readonly gebuehrCent?: number;
  /**
   * The bank's own reference of the entry (`AcctSvcrRef`, else `NtryRef`; also in the details' `Refs`),
   * empty when none or a placeholder (`NOTPROVIDED`, `NONREF`). Part of the statement row's key.
   */
  readonly bankReferenz: string;
  /** IBAN of the statement's own account (`Stmt/Acct/Id/IBAN`), empty when none. */
  readonly kontoIban: string;
  /** Position of the row inside its entry (0 for an entry with one detail, else the detail's index). */
  readonly teil: number;
}

export interface CamtAuszug {
  readonly zeilen: readonly CamtZeile[];
  /** Every problem with its line; the statement is only usable when this is empty. */
  readonly fehler: readonly Auszugsfehler[];
}

// ---------------------------------------------------------------------------------------------
// Minimal XML reader

interface Knoten {
  readonly name: string; // local name, prefix removed
  readonly zeile: number;
  readonly kinder: Knoten[];
  text: string;
  /** Value of the attribute `Ccy`, when present. */
  waehrung?: string;
}

class XmlFehler extends Error {
  readonly zeile: number;
  constructor(zeile: number, text: string) {
    super(text);
    this.zeile = zeile;
  }
}

const NAMEN = /^[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?$/;

function entitaeten(roh: string, zeile: number): string {
  if (!roh.includes('&')) return roh;
  return roh.replace(/&([^;&\s<]{1,12});?/g, (ganz, name: string) => {
    if (!ganz.endsWith(';')) throw new XmlFehler(zeile, `Ungültige Entität „${ganz}“`);
    switch (name) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
    }
    const m = /^#(?:(\d{1,7})|x([0-9a-fA-F]{1,6}))$/.exec(name);
    if (m) {
      const cp = m[1] !== undefined ? Number(m[1]) : parseInt(m[2] as string, 16);
      if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) || cp === 0)
        throw new XmlFehler(zeile, `Ungültiges Zeichen &#${name};`);
      return String.fromCodePoint(cp);
    }
    throw new XmlFehler(
      zeile,
      `Unbekannte Entität „&${name};“ (nur die fünf üblichen sind erlaubt)`,
    );
  });
}

/** Parses well-formed XML into a tree. Rejects DOCTYPE and every entity but the five predefined ones. */
function xmlLesen(xml: string): Knoten {
  let pos = 0;
  let zeile = 1;
  const stapel: Knoten[] = [];
  let wurzel: Knoten | undefined;
  const vor = (bis: number) => {
    for (let i = pos; i < bis; i++) if (xml.charCodeAt(i) === 10) zeile++;
    pos = bis;
  };
  while (pos < xml.length) {
    const lt = xml.indexOf('<', pos);
    const textEnde = lt < 0 ? xml.length : lt;
    if (textEnde > pos) {
      const roh = xml.slice(pos, textEnde);
      const aktuell = stapel[stapel.length - 1];
      if (aktuell) aktuell.text += entitaeten(roh, zeile);
      else if (roh.trim() !== '') throw new XmlFehler(zeile, 'Text außerhalb des Wurzelelements');
      vor(textEnde);
      if (lt < 0) break;
    }
    if (xml.startsWith('<!--', pos)) {
      const e = xml.indexOf('-->', pos + 4);
      if (e < 0) throw new XmlFehler(zeile, 'Kommentar nicht geschlossen');
      vor(e + 3);
    } else if (xml.startsWith('<![CDATA[', pos)) {
      const e = xml.indexOf(']]>', pos + 9);
      const aktuell = stapel[stapel.length - 1];
      if (e < 0) throw new XmlFehler(zeile, 'CDATA nicht geschlossen');
      if (!aktuell) throw new XmlFehler(zeile, 'CDATA außerhalb des Wurzelelements');
      aktuell.text += xml.slice(pos + 9, e);
      vor(e + 3);
    } else if (xml.startsWith('<!', pos)) {
      throw new XmlFehler(
        zeile,
        xml.startsWith('<!DOCTYPE', pos) || xml.startsWith('<!doctype', pos)
          ? 'DOCTYPE ist nicht erlaubt'
          : 'Unbekannte Markierung <!',
      );
    } else if (xml.startsWith('<?', pos)) {
      const e = xml.indexOf('?>', pos + 2);
      if (e < 0) throw new XmlFehler(zeile, 'Verarbeitungsanweisung nicht geschlossen');
      vor(e + 2);
    } else if (xml.startsWith('</', pos)) {
      const e = xml.indexOf('>', pos);
      if (e < 0) throw new XmlFehler(zeile, 'Schlusstag nicht geschlossen');
      const name = xml.slice(pos + 2, e).trim();
      const offen = stapel.pop();
      const lokal = name.includes(':') ? name.slice(name.indexOf(':') + 1) : name;
      if (!offen || offen.name !== lokal)
        throw new XmlFehler(zeile, `Schlusstag </${name}> passt nicht zum geöffneten Element`);
      vor(e + 1);
    } else {
      // start tag: name, attributes, optional "/"
      const m = /^<([^\s/>]+)/.exec(xml.slice(pos, pos + 300));
      if (!m || !NAMEN.test(m[1] as string)) throw new XmlFehler(zeile, 'Ungültiger Elementname');
      const startZeile = zeile;
      let i = pos + m[0].length;
      let selbst = false;
      let waehrung: string | undefined;
      for (;;) {
        while (i < xml.length && /\s/.test(xml[i] as string)) {
          if (xml[i] === '\n') zeile++;
          i++;
        }
        if (i >= xml.length) throw new XmlFehler(startZeile, 'Starttag nicht geschlossen');
        if (xml[i] === '>') {
          i++;
          break;
        }
        if (xml[i] === '/' && xml[i + 1] === '>') {
          selbst = true;
          i += 2;
          break;
        }
        const a = /^[^\s=/>]+\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(xml.slice(i, i + 4000));
        if (!a) throw new XmlFehler(zeile, 'Ungültiges Attribut');
        const attrWert = entitaeten((a[1] ?? a[2]) as string, zeile);
        if (/^Ccy\s*=/.test(a[0])) waehrung = attrWert;
        for (const c of a[0]) if (c === '\n') zeile++;
        i += a[0].length;
      }
      const roh = m[1] as string;
      const knoten: Knoten = {
        name: roh.includes(':') ? roh.slice(roh.indexOf(':') + 1) : roh,
        zeile: startZeile,
        kinder: [],
        text: '',
        ...(waehrung !== undefined ? { waehrung } : {}),
      };
      const eltern = stapel[stapel.length - 1];
      if (eltern) eltern.kinder.push(knoten);
      else if (wurzel) throw new XmlFehler(startZeile, 'Mehr als ein Wurzelelement');
      else wurzel = knoten;
      pos = i;
      if (!selbst) {
        if (stapel.length >= MAX_TIEFE)
          throw new XmlFehler(startZeile, 'XML zu tief verschachtelt');
        stapel.push(knoten);
      }
    }
  }
  if (stapel.length > 0)
    throw new XmlFehler(
      zeile,
      `Element <${(stapel[stapel.length - 1] as Knoten).name}> nicht geschlossen`,
    );
  if (!wurzel) throw new XmlFehler(1, 'Kein XML-Inhalt');
  return wurzel;
}

// ---------------------------------------------------------------------------------------------
// Mapping

const kind = (k: Knoten | undefined, name: string): Knoten | undefined =>
  k?.kinder.find((c) => c.name === name);
const pfad = (k: Knoten | undefined, ...namen: string[]): Knoten | undefined =>
  namen.reduce<Knoten | undefined>((a, n) => kind(a, n), k);
const wert = (k: Knoten | undefined): string => (k ? k.text.trim() : '');
const alle = (k: Knoten, name: string, ziel: Knoten[] = []): Knoten[] => {
  for (const c of k.kinder) {
    if (c.name === name) ziel.push(c);
    alle(c, name, ziel);
  }
  return ziel;
};

/** `1234.56` → 123456; `undefined` for anything but digits with an optional point and ≤ 2 decimals. */
function betragInCent(s: string): number | undefined {
  const m = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(s.trim());
  if (!m) return undefined;
  return Number(m[1]) * 100 + Number(((m[2] ?? '') + '00').slice(0, 2));
}

function gegenseite(k: Knoten | undefined, rolle: 'Dbtr' | 'Cdtr'): { name: string; iban: string } {
  const partei = kind(k, rolle);
  // .001.08 nests the name under Pty
  const name = wert(pfad(partei, 'Nm')) || wert(pfad(partei, 'Pty', 'Nm'));
  const konto = kind(k, `${rolle}Acct`);
  const iban = wert(pfad(konto, 'Id', 'IBAN'))
    .replace(/\s+/g, '')
    .toUpperCase();
  return { name, iban };
}

/** The charges of a transaction (or entry) as the bank states them, in cent; `undefined` when none. */
function gebuehrenLesen(k: Knoten | undefined): number | undefined {
  if (!k) return undefined;
  const chrgs = k.kinder.filter((c) => c.name === 'Chrgs');
  if (chrgs.length === 0) return undefined;
  let summe = 0;
  for (const c of chrgs) {
    const gesamt = kind(c, 'TtlChrgsAndTaxAmt');
    // .001.02: `Chrgs` repeats with `Amt`; .001.08: `Chrgs/Rcrd/Amt`, or the total
    const betraege = gesamt
      ? [gesamt]
      : [
          ...c.kinder.filter((x) => x.name === 'Amt'),
          ...alle(c, 'Rcrd').flatMap((r) => r.kinder.filter((x) => x.name === 'Amt')),
        ];
    for (const a of betraege) {
      if (a.waehrung !== undefined && a.waehrung !== 'EUR') return undefined;
      const cent = betragInCent(wert(a));
      if (cent === undefined) return undefined;
      summe += cent;
    }
  }
  return summe > 0 ? summe : undefined;
}

const PLATZHALTER = new Set(['notprovided', 'nonref', 'not provided', 'n/a', 'na']);
const referenzWert = (s: string): string =>
  PLATZHALTER.has(s.trim().toLowerCase()) ? '' : s.trim();

/** Reads a camt.053 statement into rows for `zahlungenZuordnen`. Never throws. */
export function camtLesen(xmlText: string): CamtAuszug {
  if (xmlText.length > CAMT_MAX_ZEICHEN)
    return { zeilen: [], fehler: [{ zeile: 1, text: 'Die Datei ist größer als 20 MB' }] };
  let wurzel: Knoten;
  try {
    wurzel = xmlLesen(xmlText);
  } catch (e) {
    if (e instanceof XmlFehler)
      return { zeilen: [], fehler: [{ zeile: e.zeile, text: e.message }] };
    throw e;
  }
  if (wurzel.name !== 'Document' || !kind(wurzel, 'BkToCstmrStmt'))
    return {
      zeilen: [],
      fehler: [
        { zeile: wurzel.zeile, text: 'Keine camt.053-Datei (Document/BkToCstmrStmt fehlt)' },
      ],
    };
  const zeilen: CamtZeile[] = [];
  const fehler: Auszugsfehler[] = [];
  const eintraege = alle(wurzel, 'Ntry');
  // the account of the statement each entry belongs to
  const kontoVon = new Map<Knoten, string>();
  for (const stmt of alle(wurzel, 'Stmt')) {
    const iban = wert(pfad(stmt, 'Acct', 'Id', 'IBAN'))
      .replace(/\s+/g, '')
      .toUpperCase();
    for (const n of alle(stmt, 'Ntry')) kontoVon.set(n, iban);
  }
  if (eintraege.length === 0)
    fehler.push({ zeile: wurzel.zeile, text: 'Der Auszug enthält keine Buchungen (Ntry)' });
  for (const n of eintraege) {
    const fehl = (text: string) => fehler.push({ zeile: n.zeile, text });
    const dc = wert(kind(n, 'CdtDbtInd'));
    if (dc !== 'CRDT' && dc !== 'DBIT') {
      fehl('Soll/Haben-Kennzeichen (CdtDbtInd) fehlt oder ist unbekannt');
      continue;
    }
    const datumRoh =
      wert(pfad(n, 'BookgDt', 'Dt')) || wert(pfad(n, 'BookgDt', 'DtTm')).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datumRoh) || !istTag(datumRoh)) {
      fehl(`Buchungsdatum „${datumRoh}“ ist kein echter Tag`);
      continue;
    }
    const amt = kind(n, 'Amt');
    if (amt?.waehrung !== undefined && amt.waehrung !== 'EUR') {
      fehl(`Währung „${amt.waehrung}“ wird nicht unterstützt (nur EUR)`);
      continue;
    }
    const cent = betragInCent(wert(amt));
    if (cent === undefined || !Number.isSafeInteger(cent)) {
      fehl(`Betrag „${wert(amt)}“ ist ungültig`);
      continue;
    }
    const storno = wert(kind(n, 'RvslInd')).toLowerCase();
    const gedreht = storno === 'true' || storno === '1';
    // ISO 20022: CdtDbtInd is the direction of the entry itself, also of a reversal entry (RvslInd), so a
    // DBIT never counts as money coming in. A CRDT reversal is still read as outgoing (docs/ergebnisse/camt.md).
    const eingang = dc === 'CRDT' && !gedreht;
    // RvslInd: the parties are those of the original entry, which went the other way
    const urspruenglichEingang = (dc === 'CRDT') !== gedreht;
    const details = alle(n, 'TxDtls');
    const einzel = details.length > 1 ? details : [];
    const gruppen: (Knoten | undefined)[] = einzel.length > 0 ? einzel : [details[0]];
    const eintragsRef = referenzWert(wert(kind(n, 'AcctSvcrRef')) || wert(kind(n, 'NtryRef')));
    for (const [teil, d] of gruppen.entries()) {
      let betrag = cent;
      if (einzel.length > 0) {
        const ta = wert(pfad(d, 'AmtDtls', 'TxAmt', 'Amt')) || wert(pfad(d, 'Amt'));
        const c2 = betragInCent(ta);
        if (c2 === undefined) {
          fehl(`Betrag „${ta}“ einer Einzelbuchung ist ungültig`);
          continue;
        }
        betrag = c2;
      }
      const parteien = kind(d, 'RltdPties');
      const g = gegenseite(parteien, urspruenglichEingang ? 'Dbtr' : 'Cdtr');
      const zweck = (d ? alle(d, 'Ustrd') : alle(n, 'Ustrd')).map(wert).filter(Boolean).join(' ');
      const refs = kind(d, 'Refs');
      const ruecklast = d ? alle(d, 'RtrInf') : [];
      const gebuehr = gebuehrenLesen(d) ?? (einzel.length === 0 ? gebuehrenLesen(n) : undefined);
      const grund = ruecklast
        .map((r) => wert(pfad(r, 'Rsn', 'Cd')) || wert(pfad(r, 'Rsn', 'Prtry')))
        .find(Boolean);
      zeilen.push({
        zeile: n.zeile,
        datum: datumRoh,
        betragCent: eingang ? betrag : -betrag,
        verwendungszweck: zweck,
        name: g.name,
        iban: g.iban,
        endToEndId: wert(kind(refs, 'EndToEndId')),
        mandatsreferenz: wert(kind(refs, 'MndtId')) || (d ? wert(alle(d, 'MndtId')[0]) : ''),
        ruecklastschrift: ruecklast.length > 0,
        rueckgrund: grund ?? '',
        ...(gebuehr !== undefined ? { gebuehrCent: gebuehr } : {}),
        bankReferenz: eintragsRef || referenzWert(wert(kind(refs, 'AcctSvcrRef'))),
        kontoIban: kontoVon.get(n) ?? '',
        teil,
      });
    }
  }
  return { zeilen, fehler };
}
