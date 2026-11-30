// The list of open proposals for the page „Vorschläge“: who, when, which field of which object, in
// words a person can read. Pure view data over the stock.
import { feldBezeichnung } from '../ansichten/mitgliedDetail';
import { vorschlagPruefen, offeneVorschlaege } from '../modell/bestand';
import { feldPruefen } from '../pruefung/feld';
import { ECHTHEIT_UNGEPRUEFT, ECHTHEIT_VORSATZ } from './austausch';
import { zahlfeldLesen } from '../modell/betrag';
import { EintragFehler, wertAm } from '../modell/eintraege';
import { eintragErsetzen, type Urheber } from '../modell/bearbeiten';
import type { Bestand, Feld, Objekt, Objektart, Tag, Wert } from '../modell/typen';

export interface VorschlagZeile {
  readonly id: string;
  readonly objektId: string;
  readonly objektName: string;
  readonly feld: string;
  readonly feldName: string;
  readonly wer: string;
  readonly geraet: string;
  readonly am: string;
  readonly grund: string;
  /** What the authenticity check said when the proposal was taken in (first part of the reason). */
  readonly echtheit: string;
  /** True only if a trusted device's valid signature stood under the file. */
  readonly absenderGeprueft: boolean;
  readonly inzwischenGeaendert: boolean;
  /** The object does not exist (its creation was part of a transaction that became a proposal as a whole). */
  readonly objektFehlt: boolean;
  /** The transaction (`<device>:<number>`) the proposal came from; empty for proposals from an exchange file. */
  readonly vorgang: string;
  /** Receipt number of the package it arrived in (Weg D). */
  readonly eingang?: number;
  /** Part of a transaction that is decided only as a whole (atomic transaction or several lines). */
  readonly gruppe: boolean;
  /** How many open proposals the transaction has. */
  readonly gruppeAnzahl: number;
  /** Why the change became a proposal (the reason the applying step wrote), for transactions; else empty. */
  readonly konfliktGrund: string;
  /** The reason of the transaction's head when it is a fee run (`Beitragslauf …`): „neu berechnen“ reads the settings from it. */
  readonly laufGrund?: string;
}

/** Splits `<conflict reason> [<head reason>]` as `vorschlaegeAblegen` writes it. */
export function grundTeilen(grund: string): { readonly konflikt: string; readonly kopf?: string } {
  const m = /^(.*) \[(Beitragslauf [^\]]+)\]$/s.exec(grund);
  return m ? { konflikt: m[1] ?? '', kopf: m[2] ?? '' } : { konflikt: grund };
}

const ART: Readonly<Record<Objektart, string>> = {
  person: 'Person',
  anschrift: 'Anschrift',
  kontakt: 'Kontakt',
  mitgliedschaft: 'Mitgliedschaft',
  teilnahme: 'Teilnahme',
  beitragszuordnung: 'Beitragszuordnung',
  abteilung: 'Abteilung',
  beitragsart: 'Beitragsart',
  beitragssatz: 'Beitragssatz',
  bankverbindung: 'Bankverbindung',
  mandat: 'SEPA-Mandat',
  ehrung: 'Ehrung',
  kontobuchung: 'Kontobuchung',
  dokument: 'Dokument',
  verein: 'Verein',
  auswertung: 'Auswertung',
  einwilligung: 'Einwilligung',
  mahnung: 'Mahnung',
  einzug: 'Einzug',
  rechte: 'Rechte',
  benutzer: 'Benutzer',
  geraet: 'Gerät',
  schluessel: 'Vereinsschlüssel',
};

const text = (o: Objekt | undefined, feld: string, tag: Tag) => {
  const w = o ? wertAm(o.felder[feld], tag) : null;
  return w === null ? '' : String(w);
};

/** A readable name of an object: a person by name, everything else by kind and its person or number. */
export function objektName(b: Bestand, id: string, tag: Tag): string {
  const o = b.objekte.get(id);
  if (!o) return id;
  const person = (pid: string | undefined) => {
    const p = pid === undefined ? undefined : b.objekte.get(pid);
    return [text(p, 'vorname', tag), text(p, 'nachname', tag)].filter(Boolean).join(' ');
  };
  if (o.art === 'person') return person(o.id) || o.bezug.spgMitgliedId || o.id;
  const nummer = text(o, 'mitgliedsnummer', tag);
  const besitzer = person(o.bezug.personId);
  const bez = text(o, 'bezeichnung', tag) || text(o, 'name', tag);
  const zusatz = [nummer && `Nr. ${nummer}`, besitzer, bez].filter(Boolean).join(', ');
  return zusatz ? `${ART[o.art]} (${zusatz})` : ART[o.art];
}

/** Only the very first part of the reason counts: it is written by the taking-in, never by the file. */
function echtheitVon(grund: string | undefined): string {
  const erster = (grund ?? '').split(' · ')[0] ?? '';
  return erster.startsWith(ECHTHEIT_VORSATZ) ? erster : ECHTHEIT_UNGEPRUEFT;
}

/**
 * The open proposals, oldest first, in readable form. `gruppen` = the transactions the applying step marked
 * as atomic (`AnwendStand.gruppen`, decided only as a whole); without it every transaction with several open
 * proposals counts as a group. With it only those do: the proposals of a transaction of kind `vorschlag` (taken in
 * from a lifted offline lock) and field-wise conflicts are decided one by one.
 */
export function vorschlagsListe(
  b: Bestand,
  tag: Tag,
  gruppen?: ReadonlySet<string>,
): VorschlagZeile[] {
  const offen = offeneVorschlaege(b);
  const anzahl = new Map<string, number>();
  for (const v of offen)
    if (v.vorgang !== undefined) anzahl.set(v.vorgang, (anzahl.get(v.vorgang) ?? 0) + 1);
  return offen
    .map((v) => {
      const vorgang = v.vorgang ?? '';
      const n = vorgang === '' ? 0 : (anzahl.get(vorgang) ?? 0);
      const ausVorgang = vorgang !== '';
      const echtheit = ausVorgang
        ? `${ECHTHEIT_VORSATZ}Gerät bestätigt: signierter Vorgang ${vorgang}${v.eingang !== undefined ? `, Eingang ${v.eingang}` : ''}`
        : echtheitVon(v.grund);
      return {
        id: v.id,
        objektId: v.objektId,
        objektName: objektName(b, v.objektId, tag),
        feld: v.feld,
        feldName: feldBezeichnung(v.feld),
        wer: v.erfasstVon ?? 'unbekannt',
        geraet: v.geraet ?? '',
        am: v.erfasstAm,
        grund: v.grund ?? '',
        echtheit,
        absenderGeprueft: echtheit.startsWith(`${ECHTHEIT_VORSATZ}Gerät bestätigt: `),
        objektFehlt: !b.objekte.has(v.objektId),
        inzwischenGeaendert:
          b.objekte.has(v.objektId) && vorschlagPruefen(b, v.id).inzwischenGeaendert,
        vorgang,
        ...(v.eingang !== undefined ? { eingang: v.eingang } : {}),
        gruppe: ausVorgang && (gruppen !== undefined ? gruppen.has(vorgang) : n > 1),
        gruppeAnzahl: n,
        konfliktGrund: ausVorgang ? grundTeilen(v.grund ?? '').konflikt : '',
        ...(ausVorgang && grundTeilen(v.grund ?? '').kopf !== undefined
          ? { laufGrund: grundTeilen(v.grund ?? '').kopf as string }
          : {}),
      };
    })
    .sort((x, y) => x.am.localeCompare(y.am) || x.id.localeCompare(y.id));
}

export interface Befund {
  readonly wert: string;
  readonly meldung: string;
  /** `fehler`: the value is wrong (e.g. an IBAN with a wrong check digit); `hinweis`: odd, but possible. */
  readonly art: 'fehler' | 'hinweis';
}

/**
 * The field checks (IBAN, BIC, postcode, e-mail, dates …) for the values a proposal would put into the
 * stock: only entries that are new or changed against the stock now. A taken-in proposal is checked like
 * a typed value — the signature of a device says where it came from, not that the content is right.
 * `bearbeitet` = the list as the confirming user edited it.
 */
export function vorschlagBefunde(
  b: Bestand,
  vorschlagId: string,
  tag: Tag,
  bearbeitet?: readonly { readonly wert: unknown }[],
): Befund[] {
  const p = vorschlagPruefen(b, vorschlagId);
  const o = b.objekte.get(p.vorschlag.objektId);
  if (!o) return [];
  const liste = bearbeitet ?? p.vorgeschlagen;
  // „unchanged“ only against entries still in force: an ended value that is proposed again is new
  const bekannt = new Set(
    p.jetzt.filter((e) => e.gueltigBis == null || e.gueltigBis >= tag).map((e) => String(e.wert)),
  );
  const kontext = {
    tag,
    ...(o.bezug.art !== undefined ? { kontaktart: o.bezug.art } : {}),
    ...(o.art === 'anschrift' ? { land: text(o, 'land', tag) || null } : {}),
  };
  const r: Befund[] = [];
  const gesehen = new Set<string>();
  for (const e of liste) {
    if (typeof e.wert !== 'string' && typeof e.wert !== 'number') continue;
    const w = String(e.wert);
    if (bekannt.has(w) || gesehen.has(w)) continue;
    gesehen.add(w);
    const f = feldPruefen(o.art, p.vorschlag.feld, w, kontext);
    if (f && (!f.ok || f.meldung !== undefined) && f.meldung !== undefined)
      r.push({ wert: w, meldung: f.meldung, art: f.ok ? 'hinweis' : f.art });
  }
  return r;
}

/** One proposed entry as the page edits it (texts; '' = empty / open bound). */
export interface VorschlagBearbeitung {
  readonly wert: string;
  readonly ab: string;
  readonly bis: string;
}

/** The proposed entries as texts for editing. */
export const alsBearbeitung = (f: Feld): VorschlagBearbeitung[] =>
  f.map((e) => ({
    wert: e.wert === null ? '' : String(e.wert),
    ab: e.gueltigAb ?? '',
    bis: e.gueltigBis ?? '',
  }));

/**
 * The proposed list with the user's edits (UI-11): an entry whose texts are unchanged stays as it is.
 * A half-typed or contradictory date is not thrown (it was thrown while the page rendered, which lost the
 * edit): it comes back as `fehler`, and the page keeps „Übernehmen“ locked. A number that is not clear
 * (`1.000`, `1,000`, a text) is such a finding too; `feldname` picks the rule (cent, yearly rate, plain).
 */
export function bearbeitungAnwenden(
  vorgeschlagen: Feld,
  werte: readonly VorschlagBearbeitung[],
  urheber: Urheber,
  feldname = '',
): { readonly feld: Feld } | { readonly fehler: string } {
  let f: Feld = vorgeschlagen;
  try {
    werte.forEach((w, i) => {
      const alt = vorgeschlagen[i];
      if (!alt) return;
      const urspruenglich = alsBearbeitung([alt])[0];
      if (
        urspruenglich &&
        urspruenglich.wert === w.wert &&
        urspruenglich.ab === w.ab &&
        urspruenglich.bis === w.bis
      )
        return;
      const zahl = typeof alt.wert === 'number';
      // a number field never takes a guess or a text (R12-1)
      const wert: Wert = zahl ? zahlfeldLesen(feldname, w.wert) : w.wert;
      f = eintragErsetzen(
        f,
        i,
        { wert, gueltigAb: w.ab || null, gueltigBis: w.bis || null },
        urheber,
      );
    });
  } catch (e) {
    if (e instanceof EintragFehler)
      return { fehler: `Eingabe unvollständig oder ungültig: ${e.message}` };
    throw e;
  }
  return { feld: f };
}
