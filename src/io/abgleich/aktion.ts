// The ONE place where the actions of the user meet the sync machine (#20a). With a machine registered
// (`abgleichAktivSetzen`) an action becomes a transaction (`Maschine.stellen`); without one nothing here is
// used and the pages work on the stock directly as before.
//
//   aktionAusfuehren(m, art, param)      the actions with uniqueness keys, preconditions or atomicity
//                                        (`logic/abgleich/fachvorgang.ts`): new member, leaving, mandate,
//                                        fee run, payment, reversals, debit mark, merge, decisions
//   aenderungAusfuehren(m, seite, fn)    everything else: any function `stock → new stock` is described as the
//                                        difference (`aufzeichnen`) and sent as a transaction of kind
//                                        „aendern“ — without uniqueness keys and preconditions, so two devices
//                                        that do the same thing at once get a proposal at best (see the doc)
//   anzeigeStand(record, tag)            the record the pages show: the confirmed stock with the pending own
//                                        transactions on top
import {
  austrittErfassenVorgang,
  austrittZuruecknehmenVorgang,
  beitragslaufVorgang,
  einzugFreigebenVorgang,
  einzugVermerkenVorgang,
  familieAbtrennenVorgang,
  familieAufnehmenVorgang,
  familieEntfernenVorgang,
  hauptmitgliedWechselnVorgang,
  laufRueckgaengigVorgang,
  laufUebernehmen,
  mahnlaufBuchenVorgang,
  mahnlaufRueckgaengigVorgang,
  mandatAnlegenVorgang,
  mandatBeendenVorgang,
  mitgliedAnlegenVorgang,
  personenZusammenfuehrenVorgang,
  ruecklastschriftBuchenVorgang,
  ruecklastschriftMarkeAufhebenVorgang,
  umhaengenVorgang,
  vorgangAusAktion,
  vorschlagBestaetigenVorgang,
  vorschlagVerwerfenVorgang,
  zahlungErfassenVorgang,
  zahlungStornierenVorgang,
  type VorgangKontext,
} from '../../logic/abgleich/fachvorgang';
import type { Bestand, Tag } from '../../logic/modell/typen';
import { aenderungVerweigert } from '../ablage';
import { einzeln, type Gestellt, type Maschine } from './maschine';

// ---- the switch ---------------------------------------------------------------------------------

let aktive: Maschine | undefined;
const hoerer = new Set<() => void>();

/** The registered machine, or `undefined` while the pages work directly on the stock. */
export const abgleichMaschine = (): Maschine | undefined => aktive;
export const abgleichAktiv = (): boolean => aktive !== undefined;

/** Switches the sync on (a machine) or off (`undefined`). */
export function abgleichAktivSetzen(m: Maschine | undefined): void {
  if (aktive === m) return;
  aktive = m;
  for (const h of [...hoerer]) h();
}

/** Called when the switch changes; returns the way to stop listening. */
export function abgleichBeobachten(f: () => void): () => void {
  hoerer.add(f);
  return () => void hoerer.delete(f);
}

// ---- the actions with a helper -----------------------------------------------------------------

type K = VorgangKontext;
type B = Bestand;
type N = () => string;

/** Action name → what it builds from (context, view, ids, parameters). */
const AKTIONEN = {
  'mitglied-anlegen': (c: K, b: B, n: N, p: Parameters<typeof mitgliedAnlegenVorgang>[3]) =>
    mitgliedAnlegenVorgang(c, b, n, p),
  'austritt-erfassen': (
    c: K,
    b: B,
    n: N,
    p: { mitgliedschaftId: string; austritt: Parameters<typeof austrittErfassenVorgang>[4] },
  ) => austrittErfassenVorgang(c, b, n, p.mitgliedschaftId, p.austritt),
  'austritt-zuruecknehmen': (c: K, b: B, n: N, p: { mitgliedschaftId: string }) =>
    austrittZuruecknehmenVorgang(c, b, n, p.mitgliedschaftId),
  umhaengen: (
    c: K,
    b: B,
    n: N,
    p: { teilnahmeId: string; zielMitgliedschaftId: string; ab: Tag; rolle?: string },
  ) => umhaengenVorgang(c, b, n, p.teilnahmeId, p.zielMitgliedschaftId, p.ab, p.rolle),
  'familie-aufnehmen': (c: K, b: B, n: N, p: Parameters<typeof familieAufnehmenVorgang>[3]) =>
    familieAufnehmenVorgang(c, b, n, p),
  'familie-entfernen': (c: K, b: B, n: N, p: { teilnahmeId: string; bis: Tag }) =>
    familieEntfernenVorgang(c, b, n, p.teilnahmeId, p.bis),
  'familie-abtrennen': (c: K, b: B, n: N, p: { teilnahmeId: string; ab: Tag }) =>
    familieAbtrennenVorgang(c, b, n, p.teilnahmeId, p.ab),
  'familie-hauptmitglied': (
    c: K,
    b: B,
    n: N,
    p: Parameters<typeof hauptmitgliedWechselnVorgang>[3],
  ) => hauptmitgliedWechselnVorgang(c, b, n, p),
  'mandat-anlegen': (c: K, b: B, n: N, p: Parameters<typeof mandatAnlegenVorgang>[3]) =>
    mandatAnlegenVorgang(c, b, n, p),
  beitragslauf: (c: K, b: B, n: N, p: Parameters<typeof beitragslaufVorgang>[3]) =>
    beitragslaufVorgang(c, b, n, p),
  'zahlung-erfassen': (c: K, b: B, n: N, p: Parameters<typeof zahlungErfassenVorgang>[3]) =>
    zahlungErfassenVorgang(c, b, n, p),
  'zahlung-stornieren': (c: K, b: B, n: N, p: { buchungId: string; datum: Tag }) =>
    zahlungStornierenVorgang(c, b, n, p.buchungId, p.datum),
  'ruecklastschrift-buchen': (
    c: K,
    b: B,
    n: N,
    p: Parameters<typeof ruecklastschriftBuchenVorgang>[3],
  ) => ruecklastschriftBuchenVorgang(c, b, n, p),
  'mandat-beenden': (c: K, b: B, n: N, p: { mandatId: string; ab: Tag }) =>
    mandatBeendenVorgang(c, b, n, p.mandatId, p.ab),
  'mandat-markierung-aufheben': (c: K, b: B, n: N, p: { mandatId: string }) =>
    ruecklastschriftMarkeAufhebenVorgang(c, b, n, p.mandatId),
  'lauf-rueckgaengig': (c: K, b: B, n: N, p: { laufId: string }) =>
    laufRueckgaengigVorgang(c, b, n, p.laufId),
  'einzug-vermerken': (
    c: K,
    b: B,
    n: N,
    p: {
      lauf: Parameters<typeof einzugVermerkenVorgang>[3];
      angaben: Parameters<typeof einzugVermerkenVorgang>[4];
    },
  ) => einzugVermerkenVorgang(c, b, n, p.lauf, p.angaben),
  'einzug-freigeben': (
    c: K,
    b: B,
    n: N,
    p: { einzugId: string; mitgliedschaftIds: readonly string[] },
  ) => einzugFreigebenVorgang(c, b, n, p.einzugId, p.mitgliedschaftIds),
  'mahnlauf-buchen': (
    c: K,
    b: B,
    n: N,
    p: { kandidaten: Parameters<typeof mahnlaufBuchenVorgang>[3]; tag: Tag },
  ) => mahnlaufBuchenVorgang(c, b, n, p.kandidaten, p.tag),
  'mahnlauf-rueckgaengig': (c: K, b: B, n: N, p: { laufId: string; tag: Tag }) =>
    mahnlaufRueckgaengigVorgang(c, b, n, p.laufId, p.tag),
  'personen-zusammenfuehren': (c: K, b: B, n: N, p: { behaltenId: string; entfallendId: string }) =>
    personenZusammenfuehrenVorgang(c, b, n, p.behaltenId, p.entfallendId),
  'vorschlag-bestaetigen': (
    c: K,
    b: B,
    n: N,
    p: {
      vorschlagId: string;
      bearbeitet?: Parameters<typeof vorschlagBestaetigenVorgang>[4];
      grund?: string;
    },
  ) => vorschlagBestaetigenVorgang(c, b, n, p.vorschlagId, p.bearbeitet, p.grund),
  'vorschlag-verwerfen': (c: K, b: B, _n: N, p: { vorschlagId: string; gruppe?: boolean }) =>
    vorschlagVerwerfenVorgang(c, b, p.vorschlagId, p.gruppe ?? false),
};

type Tabelle = typeof AKTIONEN;
export type AktionsArt = keyof Tabelle;
export type AktionsParameter<K extends AktionsArt> = Parameters<Tabelle[K]>[3];
export type AktionsErgebnis<K extends AktionsArt> =
  Awaited<ReturnType<Tabelle[K]>> extends { ergebnis: infer R } ? R : never;

const TEXT: Record<AktionsArt, string> = {
  'mitglied-anlegen': 'Neues Mitglied',
  'austritt-erfassen': 'Austritt erfasst',
  'austritt-zuruecknehmen': 'Austritt zurückgenommen',
  umhaengen: 'Angehörigen umgehängt',
  'familie-aufnehmen': 'Angehörigen aufgenommen',
  'familie-entfernen': 'Angehörigen aus der Familie entfernt',
  'familie-abtrennen': 'Eigene Mitgliedschaft abgetrennt',
  'familie-hauptmitglied': 'Hauptmitglied gewechselt',
  'mandat-anlegen': 'Mandat angelegt',
  beitragslauf: 'Beitragslauf',
  'zahlung-erfassen': 'Zahlung erfasst',
  'zahlung-stornieren': 'Zahlung storniert',
  'ruecklastschrift-buchen': 'Rücklastschrift gebucht',
  'mandat-beenden': 'Mandat beendet',
  'mandat-markierung-aufheben': 'Rücklastschrift-Markierung aufgehoben',
  'lauf-rueckgaengig': 'Beitragslauf rückgängig',
  'einzug-vermerken': 'Einzug vermerkt',
  'einzug-freigeben': 'Einzug wieder freigegeben',
  'mahnlauf-buchen': 'Mahnlauf',
  'mahnlauf-rueckgaengig': 'Mahnlauf zurückgenommen',
  'personen-zusammenfuehren': 'Personen zusammengeführt',
  'vorschlag-bestaetigen': 'Vorschlag übernommen',
  'vorschlag-verwerfen': 'Vorschlag abgelehnt',
};

/** Runs an action as a transaction: signed, pending, shown at once. Throws what the domain function throws. */
export function aktionAusfuehren<K extends AktionsArt>(
  m: Maschine,
  art: K,
  param: AktionsParameter<K>,
  beschreibung: string = TEXT[art],
): Promise<Gestellt<AktionsErgebnis<K>>> {
  const verweigert = aenderungVerweigert();
  if (verweigert) return Promise.reject(verweigert);
  const bauer = AKTIONEN[art] as unknown as (
    c: Parameters<Parameters<Maschine['stellen']>[0]>[0],
    b: Bestand,
    n: () => string,
    p: AktionsParameter<K>,
  ) => Promise<{ vorgang: never; bestand: Bestand; ergebnis: AktionsErgebnis<K> }>;
  return m.stellen(
    async (ctx, ansicht, neu) => einzeln(await bauer(ctx, ansicht, neu, param)),
    beschreibung,
  );
}

/** „Übernehmen“ of a fee run that became a proposal: the run again with today's numbers, then the old group refused. */
export function laufNeuUebernehmen(
  m: Maschine,
  kopf: Parameters<typeof laufUebernehmen>[3],
): Promise<Gestellt<undefined>> {
  const verweigert = aenderungVerweigert();
  if (verweigert) return Promise.reject(verweigert);
  return m.stellen(async (ctx, ansicht, neu) => {
    const r = await laufUebernehmen(ctx, ansicht, neu, kopf);
    return {
      vorgaenge: [...(r.neuerLauf ? [r.neuerLauf.vorgang] : []), r.verwerfen.vorgang],
      bestand: r.bestand,
      ergebnis: undefined,
    };
  }, 'Beitragslauf neu berechnet');
}

// ---- everything else, as a difference --------------------------------------------------------

/**
 * Any change of the stock as a transaction: `aendern` is applied to the local view, what it wrote is
 * described as parts (`aufzeichnen`). Without uniqueness keys and read preconditions (see the file comment).
 */
export function aenderungAusfuehren(
  m: Maschine,
  seite: string,
  aendern: (alt: Bestand) => Bestand,
  beschreibung = 'Änderung',
): Promise<Gestellt<undefined>> {
  const verweigert = aenderungVerweigert();
  if (verweigert) return Promise.reject(verweigert);
  return m.stellen(async (ctx, ansicht) => {
    // nothing changed: no transaction
    if (aendern(ansicht) === ansicht)
      return { vorgaenge: [], bestand: ansicht, ergebnis: undefined };
    const r = await vorgangAusAktion(ctx, ansicht, (b) => aendern(b), { seite });
    return einzeln({ ...r, ergebnis: undefined });
  }, beschreibung);
}

export { anzeigeStand } from './anzeige';
