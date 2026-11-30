// Consents under the GDPR: one object `einwilligung` per consent of a person for a purpose.
// Fixed reference: `personId`, `zweck` (a code of `ZWECKE`). Fields with validity: `erteilt` (true from the
// day it was given; ends the day before a revocation takes effect), `widerrufenAm` (the revocation day, for
// display), `nachweis` (note: how it was given). Nothing is removed; a renewed consent is a new object.
// Technical help for the club, not legal advice.
import { endenAm, tagDavor } from '../modell/bearbeiten';
import { aendern, BestandFehler, objektAnlegen, type Wer } from '../modell/bestand';
import { istTag, wertAm } from '../modell/eintraege';
import type { Kennungen } from '../modell/familie';
import type { Bestand, Eintrag, Tag, Wert } from '../modell/typen';

/** The purposes the club can ask consent for (a proposal; the code is stored, the text is shown). */
export const ZWECKE = [
  {
    code: 'geburtstagVeroeffentlichung',
    bezeichnung: 'Veröffentlichung des Geburtstags (z. B. im Vereinsheft)',
  },
  { code: 'fotos', bezeichnung: 'Fotos und Videos (Veröffentlichung)' },
  { code: 'emailVersand', bezeichnung: 'E-Mail-Versand (Einladungen, Rundschreiben)' },
  { code: 'lastschriftHinweis', bezeichnung: 'Hinweise zum Lastschrift-Mandat per E-Mail' },
  { code: 'adressweitergabe', bezeichnung: 'Weitergabe von Name und Anschrift an Dritte' },
] as const;

export type Zweck = (typeof ZWECKE)[number]['code'];

/** The purpose the birthday list asks for (rule action `vereinsheft`). */
export const ZWECK_GEBURTSTAG: Zweck = 'geburtstagVeroeffentlichung';

export const zweckText = (code: string): string =>
  ZWECKE.find((z) => z.code === code)?.bezeichnung ?? code;

const leer = (s: string | undefined) => s === undefined || s.trim() === '';

const eintrag = (wert: Wert, ab: Tag | undefined, wer: Wer): Eintrag => ({
  wert,
  ...(ab ? { gueltigAb: ab } : {}),
  erfasstAm: wer.am,
  quelle: wer.quelle ?? 'app',
  ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
  ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
});

/** Records that a person gave consent for a purpose from a day on. A consent already valid is refused. */
export function einwilligungErteilen(
  b: Bestand,
  neu: Kennungen,
  personId: string,
  zweck: string,
  ab: Tag,
  wer: Wer,
  nachweis?: string,
): { readonly bestand: Bestand; readonly id: string } {
  if (b.objekte.get(personId)?.art !== 'person') throw new BestandFehler('Keine Person');
  if (!ZWECKE.some((z) => z.code === zweck)) throw new BestandFehler(`Unbekannter Zweck ${zweck}`);
  if (!istTag(ab)) throw new BestandFehler('Das Datum ist kein echter Tag');
  const bestehende = [...b.objekte.values()].filter(
    (o) => o.art === 'einwilligung' && o.bezug.personId === personId && o.bezug.zweck === zweck,
  );
  if (
    bestehende.some((o) =>
      o.felder.erteilt?.some(
        (e) => e.wert === true && (e.gueltigBis === undefined || e.gueltigBis >= ab),
      ),
    )
  )
    throw new BestandFehler('Für diesen Zweck gibt es schon eine gültige Einwilligung');
  const id = `einwilligung:${neu()}`;
  let r = objektAnlegen(b, id, 'einwilligung', { personId, zweck });
  r = aendern(r, `dsg-${neu()}`, id, 'erteilt', [eintrag(true, ab, wer)], wer);
  if (!leer(nachweis))
    r = aendern(
      r,
      `dsg-${neu()}`,
      id,
      'nachweis',
      [eintrag((nachweis ?? '').trim(), undefined, wer)],
      wer,
    );
  return { bestand: r, id };
}

/**
 * Records the revocation: it takes effect on day `am` (the consent applies up to the day before). The note
 * is stored as a new entry of `nachweis`. Throws when the consent is already revoked. A revocation on the
 * day it was given (or before a later start) means the consent never applied.
 */
export function einwilligungWiderrufen(
  b: Bestand,
  neu: Kennungen,
  einwilligungId: string,
  am: Tag,
  wer: Wer,
  nachweis?: string,
): Bestand {
  const o = b.objekte.get(einwilligungId);
  if (o?.art !== 'einwilligung') throw new BestandFehler('Keine Einwilligung');
  if (!istTag(am)) throw new BestandFehler('Das Datum ist kein echter Tag');
  const erteilt = o.felder.erteilt ?? [];
  const offen = erteilt.filter((e) => e.gueltigBis === undefined);
  if (offen.length === 0) throw new BestandFehler('Die Einwilligung ist schon widerrufen');
  // an entry starting on or after the revocation day never came into force (a consent given today and
  // revoked today, NEU-G): it stays for the record as „not given“ on its first day and ends there
  const beginntAbWiderruf = (e: Eintrag) => e.gueltigAb !== undefined && e.gueltigAb >= am;
  const vorher = erteilt.filter((e) => !beginntAbWiderruf(e));
  const davor = tagDavor(am);
  const beendet = vorher.some((e) => e.gueltigBis === undefined || e.gueltigBis > davor)
    ? endenAm(vorher, davor, wer)
    : vorher;
  const nachher = [
    ...beendet,
    ...erteilt.filter(beginntAbWiderruf).map((e): Eintrag => ({
      ...e,
      wert: false,
      gueltigBis: e.gueltigAb as Tag,
      erfasstAm: wer.am,
    })),
  ];
  let r = aendern(b, `dsg-${neu()}`, einwilligungId, 'erteilt', nachher, wer);
  r = aendern(
    r,
    `dsg-${neu()}`,
    einwilligungId,
    'widerrufenAm',
    [...(o.felder.widerrufenAm ?? []), eintrag(am, undefined, wer)],
    wer,
  );
  if (!leer(nachweis))
    r = aendern(
      r,
      `dsg-${neu()}`,
      einwilligungId,
      'nachweis',
      [...(o.felder.nachweis ?? []), eintrag((nachweis ?? '').trim(), undefined, wer)],
      wer,
    );
  return r;
}

export interface EinwilligungStand {
  readonly id: string;
  readonly personId: string;
  readonly zweck: string;
  readonly bezeichnung: string;
  /** The consent applies on the day. */
  readonly gilt: boolean;
  /** Day it was given (the start of the first entry), or ''. */
  readonly erteiltAm: Tag | '';
  /** Day the revocation took effect, or ''. */
  readonly widerrufenAm: Tag | '';
  readonly nachweis: string;
}

const t = (w: Wert) => (w === null ? '' : String(w));

function stand(b: Bestand, id: string, tag: Tag): EinwilligungStand | undefined {
  const o = b.objekte.get(id);
  if (o?.art !== 'einwilligung') return undefined;
  const erteilt = o.felder.erteilt ?? [];
  const ab = erteilt
    .map((e) => e.gueltigAb)
    .filter((x): x is Tag => x !== undefined)
    .sort()[0];
  return {
    id,
    personId: o.bezug.personId ?? '',
    zweck: o.bezug.zweck ?? '',
    bezeichnung: zweckText(o.bezug.zweck ?? ''),
    gilt: wertAm(erteilt, tag) === true,
    erteiltAm: ab ?? '',
    widerrufenAm: t(o.felder.widerrufenAm?.at(-1)?.wert ?? null),
    nachweis: t(o.felder.nachweis?.at(-1)?.wert ?? null),
  };
}

/** All consents of one person (valid and revoked), by purpose, then by the day given. */
export function einwilligungenVon(b: Bestand, personId: string, tag: Tag): EinwilligungStand[] {
  const liste: EinwilligungStand[] = [];
  for (const o of b.objekte.values()) {
    if (o.art !== 'einwilligung' || o.bezug.personId !== personId) continue;
    const s = stand(b, o.id, tag);
    if (s) liste.push(s);
  }
  return liste.sort(
    (x, y) => x.zweck.localeCompare(y.zweck) || x.erteiltAm.localeCompare(y.erteiltAm),
  );
}

/** Does the person have a valid consent for the purpose on the day? */
export function hatEinwilligung(b: Bestand, personId: string, zweck: string, tag: Tag): boolean {
  return einwilligungenVon(b, personId, tag).some((e) => e.zweck === zweck && e.gilt);
}

/** A fast test „person has a valid consent for the purpose on a day“ for many persons. */
export function einwilligungsPruefer(
  b: Bestand,
  zweck: string,
): (personId: string, tag: Tag) => boolean {
  const nach = new Map<string, (readonly Eintrag[])[]>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'einwilligung' || o.bezug.zweck !== zweck) continue;
    const pid = o.bezug.personId ?? '';
    nach.set(pid, [...(nach.get(pid) ?? []), o.felder.erteilt ?? []]);
  }
  return (personId, tag) => (nach.get(personId) ?? []).some((f) => wertAm(f, tag) === true);
}

export interface PersonMitEinwilligungen {
  readonly personId: string;
  readonly name: string;
  readonly einwilligungen: readonly EinwilligungStand[];
}

/** „Who has which consent“: every person with at least one consent, by name. Filter by purpose when given. */
export function einwilligungsListe(
  b: Bestand,
  tag: Tag,
  zweck?: string,
): PersonMitEinwilligungen[] {
  const nach = new Map<string, EinwilligungStand[]>();
  for (const o of b.objekte.values()) {
    if (o.art !== 'einwilligung') continue;
    if (zweck !== undefined && o.bezug.zweck !== zweck) continue;
    const s = stand(b, o.id, tag);
    if (s) nach.set(s.personId, [...(nach.get(s.personId) ?? []), s]);
  }
  const name = (id: string) => {
    const p = b.objekte.get(id);
    const n = [t(wertAm(p?.felder.vorname, tag)), t(wertAm(p?.felder.nachname, tag))]
      .filter(Boolean)
      .join(' ');
    return n || p?.bezug.spgMitgliedId || id;
  };
  return [...nach.entries()]
    .map(([personId, einwilligungen]) => ({
      personId,
      name: name(personId),
      einwilligungen: einwilligungen.sort((x, y) => x.zweck.localeCompare(y.zweck)),
    }))
    .sort((x, y) => x.name.localeCompare(y.name, 'de'));
}
