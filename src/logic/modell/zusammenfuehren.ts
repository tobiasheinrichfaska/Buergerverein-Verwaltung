// Merging two persons (duplicates): nothing is deleted and nothing is overwritten. What belongs to the
// dropped person (addresses, contacts, bank accounts, honours, documents, participations) is copied
// under the kept person — entries unchanged, the source stays —, its own fees in memberships move to the
// kept person from the day of the merge, and the dropped person is marked with
// the field `zusammengefuehrtMit` (value = the kept id, from the day of the merge). Differing person
// values are not taken over but reported. Every step runs through `aendern` (the field before/after).
import { endenAm, tagDavor } from './bearbeiten';
import { aendern, BestandFehler, objektAnlegen, type Wer } from './bestand';
import { EintragFehler, wertAm } from './eintraege';
import { inKraftAm, zuordnungZaehltAb } from './beitraege';
import { zuordnungenMitnehmen, type Kennungen } from './familie';
import type { Bestand, Eintrag, Objekt, Objektart, Wert } from './typen';

/** Field on a person that marks it as merged into another one (value = the kept person's id). */
export const FELD_ZUSAMMENGEFUEHRT = 'zusammengefuehrtMit';
/** Field on a person: every entry's value is the id of a person that was judged „not a duplicate“. */
export const FELD_KEINE_DUBLETTE = 'keineDublette';

/** A person value that differs between the two persons (the kept one stays as it is). */
export interface Konflikt {
  readonly feld: string;
  /** Value of the kept person (`null` = none). */
  readonly behalten: Wert;
  /** Value of the dropped person, not taken over. */
  readonly entfallend: Wert;
}

export interface Zusammenfuehrung {
  readonly bestand: Bestand;
  readonly konflikte: readonly Konflikt[];
  /** New objects under the kept person: id of the copy and of its source. */
  readonly kopien: readonly {
    readonly neu: string;
    readonly quelle: string;
    readonly art: Objektart;
  }[];
  /** What the merge did not touch and a person should look at (mandates, memberships, …). */
  readonly hinweise: readonly string[];
  /** German sentences about memberships that stay (number and name); the running values stay with them. */
  readonly infos: readonly string[];
}

/** `dokumente.ts` FELD_PERSON (kept here so the model does not import the documents layer). */
const FELD_DOKUMENT_PERSON = 'zugeordnetPerson';

const KOPIERT: readonly Objektart[] = [
  'anschrift',
  'kontakt',
  'bankverbindung',
  'ehrung',
  'dokument',
];
/** Technical person fields that are no conflicts. */
const TECHNISCH = new Set([FELD_ZUSAMMENGEFUEHRT, FELD_KEINE_DUBLETTE, 'geloescht']);

const person = (b: Bestand, id: string): Objekt => {
  const o = b.objekte.get(id);
  if (!o || o.art !== 'person') throw new BestandFehler(`Person ${id} unbekannt`);
  return o;
};

const text = (w: unknown) => (w === null || w === undefined ? '' : String(w));

const markiert = (o: Objekt) => (o.felder[FELD_ZUSAMMENGEFUEHRT]?.length ?? 0) > 0;

/**
 * Merges `entfallendId` into `behaltenId` on the day of `wer.am`. Mandates, memberships, fee accounts and
 * the like stay where they are (they are reported in `hinweise`): moving a payer is a decision. Only the
 * dropped person's own fees inside a membership move along (`infos`).
 */
export function personenZusammenfuehren(
  b: Bestand,
  neu: Kennungen,
  behaltenId: string,
  entfallendId: string,
  wer: Wer,
): Zusammenfuehrung {
  if (behaltenId === entfallendId)
    throw new BestandFehler('Eine Person kann nicht mit sich selbst zusammengeführt werden');
  const behalten = person(b, behaltenId);
  const entfallend = person(b, entfallendId);
  if (markiert(entfallend)) throw new BestandFehler('Die Person ist schon zusammengeführt');
  if (markiert(behalten))
    throw new BestandFehler('Die zu behaltende Person ist selbst schon zusammengeführt');
  const heute = wer.am.slice(0, 10);
  const stempel = (wert: Wert, ab?: string): Eintrag => ({
    wert,
    ...(ab ? { gueltigAb: ab } : {}),
    erfasstAm: wer.am,
    quelle: wer.quelle ?? 'app',
    ...(wer.von !== undefined ? { erfasstVon: wer.von } : {}),
    ...(wer.geraet !== undefined ? { geraet: wer.geraet } : {}),
  });
  const setzen = (r: Bestand, objektId: string, feld: string, nachher: readonly Eintrag[]) =>
    aendern(r, `zf-${neu()}`, objektId, feld, nachher, {
      ...wer,
      grund: wer.grund ?? 'Personen zusammengeführt',
    });

  // conflicts: person fields of both that differ today, and values only the dropped person has
  const konflikte: Konflikt[] = [];
  for (const [feld, eintraege] of Object.entries(entfallend.felder)) {
    if (TECHNISCH.has(feld)) continue;
    const w = wertAm(eintraege, heute);
    if (w === null || w === '') continue;
    const mein = wertAm(behalten.felder[feld], heute);
    if (mein !== w) konflikte.push({ feld, behalten: mein, entfallend: w });
  }

  // memberships of the dropped person that are active today: they stay, with their running values
  const infos: string[] = [];
  const nameVon = (o: Objekt) =>
    [text(wertAm(o.felder.vorname, heute)), text(wertAm(o.felder.nachname, heute))]
      .filter(Boolean)
      .join(' ') || '(ohne Namen)';
  const behaltenName = nameVon(behalten);
  const entfallendName = nameVon(entfallend);

  let r = b;
  const beendenFehlt: string[] = [];
  const kopien: { neu: string; quelle: string; art: Objektart }[] = [];
  const kopieren = (o: Objekt, bezug: Record<string, string>) => {
    const id = `${o.art}:${neu()}`;
    r = objektAnlegen(r, id, o.art, { ...bezug, kopiertVon: o.id });
    for (const [feld, eintraege] of Object.entries(o.felder)) {
      if (o.art === 'dokument' && feld === FELD_DOKUMENT_PERSON) continue;
      if (eintraege.length > 0) r = setzen(r, id, feld, eintraege);
    }
    kopien.push({ neu: id, quelle: o.id, art: o.art });
    return id;
  };

  const alle = [...b.objekte.values()];
  // a document belongs to the person it is assigned to today (`zugeordnetPerson`), else to
  // `bezug.personId` (MIT-16); its copy belongs to the kept person through `bezug` alone
  const gehoertEntfallend = (o: Objekt) =>
    o.art === 'dokument'
      ? (text(wertAm(o.felder[FELD_DOKUMENT_PERSON], heute)) || (o.bezug.personId ?? '')) ===
        entfallendId
      : o.bezug.personId === entfallendId;
  for (const o of alle) {
    if (KOPIERT.includes(o.art) && gehoertEntfallend(o)) {
      kopieren(o, { ...o.bezug, personId: behaltenId });
    }
  }
  // participations: copied unless the kept person already takes part in that membership; ended today
  for (const t of alle) {
    if (t.art !== 'teilnahme' || t.bezug.personId !== entfallendId) continue;
    const mid = t.bezug.mitgliedschaftId ?? '';
    const schon = alle.some(
      (x) =>
        x.art === 'teilnahme' &&
        x.bezug.personId === behaltenId &&
        x.bezug.mitgliedschaftId === mid &&
        (x.felder.rolle?.length ?? 0) > 0 &&
        wertAm(x.felder.rolle, heute) !== null,
    );
    const aktiv = wertAm(t.felder.rolle, heute) !== null;
    if (aktiv) {
      const m = b.objekte.get(mid);
      const nummer = text(wertAm(m?.felder.mitgliedsnummer, heute)) || '(ohne Nummer)';
      if (wertAm(t.felder.rolle, heute) === 'haupt')
        infos.push(
          `Mitgliedschaft ${nummer} von ${entfallendName} bleibt bestehen; laufende Beiträge, Mandate und Zahler dieser Mitgliedschaft gehören weiter zu ihr und werden nicht automatisch auf ${behaltenName} übertragen – bitte prüfen.`,
        );
      else
        infos.push(
          `${entfallendName} war in Mitgliedschaft ${nummer} nur Teilnehmer, nicht Hauptmitglied; die Mitgliedschaft bleibt unverändert, die Teilnahme dort endet am Vortag der Zusammenführung – bitte prüfen.`,
        );
    }
    if (!schon) kopieren(t, { ...t.bezug, personId: behaltenId });
    if (aktiv) {
      try {
        r = setzen(r, t.id, 'rolle', endenAm(t.felder.rolle ?? [], tagDavor(heute), wer));
      } catch (e) {
        if (!(e instanceof EintragFehler)) throw e;
        beendenFehlt.push(t.id);
      }
    }
  }
  // the dropped person's own fees inside memberships go to the kept person from today on: otherwise they
  // stay with a person who takes part nowhere and are found by no later split-off
  const davor = tagDavor(heute);
  const nummerVon = (mid: string) =>
    text(wertAm(b.objekte.get(mid)?.felder.mitgliedsnummer, heute)) || '(ohne Nummer)';
  const eigeneBeitraege = [...r.objekte.values()].filter(
    (o) =>
      o.art === 'beitragszuordnung' &&
      o.bezug.personId === entfallendId &&
      (inKraftAm(o, davor) || inKraftAm(o, heute)),
  );
  const nichtVerschoben: string[] = [];
  const verschieben = eigeneBeitraege.filter((z) => {
    const doppelt = [...r.objekte.values()].some(
      (o) =>
        o.art === 'beitragszuordnung' &&
        o.bezug.personId === behaltenId &&
        o.bezug.mitgliedschaftId === z.bezug.mitgliedschaftId &&
        o.bezug.beitragsartId === z.bezug.beitragsartId &&
        // R8-1: also one that only begins later, which the moved one would overlap (as R7A-1 refuses)
        zuordnungZaehltAb(o, heute) !== undefined,
    );
    // the kept person already pays this fee there, or the fee only begins today: the user decides
    const ok = !doppelt && inKraftAm(z, davor);
    if (!ok) nichtVerschoben.push(nummerVon(z.bezug.mitgliedschaftId ?? ''));
    return ok;
  });
  r = zuordnungenMitnehmen(r, neu, verschieben, { personId: behaltenId }, heute, {
    ...wer,
    grund: wer.grund ?? 'Personen zusammengeführt',
  });
  for (const mid of new Set(verschieben.map((z) => z.bezug.mitgliedschaftId ?? '')))
    infos.push(
      `Die eigenen Beiträge von ${entfallendName} in Mitgliedschaft ${nummerVon(mid)} gelten ab dem Tag der Zusammenführung für ${behaltenName}.`,
    );

  // the marker (the dropped person stays, with everything it has)
  r = setzen(r, entfallendId, FELD_ZUSAMMENGEFUEHRT, [
    ...(entfallend.felder[FELD_ZUSAMMENGEFUEHRT] ?? []),
    stempel(behaltenId, heute),
  ]);

  const hinweise: string[] = [];
  // the kept person must not end up as head of two memberships unnoticed
  const hauptIn = [...r.objekte.values()].filter(
    (o) =>
      o.art === 'teilnahme' &&
      o.bezug.personId === behaltenId &&
      wertAm(o.felder.rolle, heute) === 'haupt',
  );
  if (hauptIn.length > 1)
    hinweise.push(
      `Die behaltene Person ist nun in ${hauptIn.length} Mitgliedschaften Hauptmitglied – ggf. die Mitgliedschaften zusammenlegen.`,
    );
  // two addresses of the same kind: nothing is ended automatically, the user chooses
  for (const art of ['haupt', 'post']) {
    const hat = (pid: string) =>
      alle.some((o) => o.art === 'anschrift' && o.bezug.personId === pid && o.bezug.art === art);
    if (hat(behaltenId) && hat(entfallendId))
      hinweise.push(
        `Beide Personen haben eine ${art === 'haupt' ? 'Haupt' : 'Post'}anschrift – bitte eine davon beenden.`,
      );
  }
  const bankIds = new Set(
    alle
      .filter((o) => o.art === 'bankverbindung' && o.bezug.personId === entfallendId)
      .map((o) => o.id),
  );
  if (alle.some((o) => o.art === 'mandat' && bankIds.has(o.bezug.bankverbindungId ?? '')))
    hinweise.push(
      'SEPA-Mandate der entfallenden Person wurden nicht kopiert (sonst würde doppelt eingezogen).',
    );
  if (
    alle.some(
      (o) => o.art === 'mitgliedschaft' && wertAm(o.felder.zahlerPersonId, heute) === entfallendId,
    )
  )
    hinweise.push('Die entfallende Person ist noch Zahler einer Mitgliedschaft.');
  if (nichtVerschoben.length > 0)
    hinweise.push(
      `Eigene Beiträge der entfallenden Person nicht übertragen (die behaltene Person hat dieselbe Beitragsart dort schon, oder der Beitrag beginnt erst heute oder später), Mitgliedschaft ${[...new Set(nichtVerschoben)].join(', ')} – bitte prüfen.`,
    );
  if (beendenFehlt.length > 0)
    hinweise.push(`Teilnahme(n) nicht beendet (beginnen erst später): ${beendenFehlt.join(', ')}`);
  return { bestand: r, konflikte, kopien, hinweise, infos };
}
