// Fixes from the second audit (2026-11-19): fee assignments follow the person, one head, numbers, hints.
import { describe, expect, it } from 'vitest';
import { mitgliederliste } from '../../../src/logic/ansichten/mitgliederliste';
import {
  beitragszuordnungAnlegen,
  beitragszuordnungBeenden,
  doppelteZuordnungen,
  inKraftAm,
} from '../../../src/logic/modell/beitraege';
import { BestandFehler } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import {
  abtrennen,
  angehoerigenAufnehmen,
  angehoerigenEntfernen,
  umhaengen,
} from '../../../src/logic/modell/familie';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { personenZusammenfuehren } from '../../../src/logic/modell/zusammenfuehren';
import type { Bestand } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const { bestand } = beispielAbbildung();
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'pc' };
// one counter for the whole file: every id of a change must be new
let nummer = 0;
const zaehler = () => () => `a${++nummer}`;
const liste = mitgliederliste(bestand, '2026-11-19');
const partner = liste.find((z) => z.rolle === 'partner' && z.aktiv);
if (!partner) throw new Error('no partner in the sample');
const teilnahme = (b: Bestand, personId: string) =>
  [...b.objekte.values()].find((o) => o.art === 'teilnahme' && o.bezug.personId === personId);

/** The partner with an own fee assignment inside the family (as the SPG import makes them). */
function mitZuordnung(): { b: Bestand; zid: string; tid: string; mid: string } {
  const t = teilnahme(bestand, partner?.personId ?? '');
  if (!t) throw new Error('no participation');
  const mid = t.bezug.mitgliedschaftId ?? '';
  const art = [...bestand.objekte.values()].find((o) => o.art === 'beitragsart');
  if (!art) throw new Error('no fee type');
  const n = zaehler();
  const { bestand: b, id: zid } = beitragszuordnungAnlegen(
    bestand,
    n,
    {
      mitgliedschaftId: mid,
      beitragsartId: art.id,
      zahlweise: 'j',
      status: 'a',
      seit: '2025-01-01',
      personId: partner?.personId ?? '',
    },
    wer,
  );
  return { b, zid, tid: t.id, mid };
}

const eigeneInKraft = (b: Bestand, personId: string, tag: string) =>
  [...b.objekte.values()].filter(
    (o) => o.art === 'beitragszuordnung' && o.bezug.personId === personId && inKraftAm(o, tag),
  );

describe('a planned end of a dependant fee survives splitting off and moving (MIT-8)', () => {
  const ende = '2027-06-30';
  const geplant = () => {
    const x = mitZuordnung();
    return { ...x, b: beitragszuordnungBeenden(x.b, zaehler(), x.zid, ende, wer) };
  };
  it('splitting off: the copy ends on the same day as the original would have', () => {
    const { b, tid } = geplant();
    const { bestand: neu } = abtrennen(b, zaehler(), tid, '2027-01-01', wer);
    // the sample partner may have own fees without an end: exactly the planned one stops
    const bisEnde = eigeneInKraft(neu, partner?.personId ?? '', '2027-06-30').length;
    expect(eigeneInKraft(neu, partner?.personId ?? '', '2027-07-01')).toHaveLength(bisEnde - 1);
  });
  it('moving: the copy in the target ends on the same day', () => {
    const { b, tid, mid } = geplant();
    const ziel = liste.find(
      (z) => z.rolle === 'haupt' && z.aktiv && z.mitgliedschaftId !== mid && z.art === 'familie',
    );
    if (!ziel) throw new Error('no target family');
    const r = umhaengen(b, zaehler(), tid, ziel.mitgliedschaftId, '2027-01-01', undefined, wer);
    // the sample partner may have own fees without an end: exactly the planned one stops
    const bisEnde = eigeneInKraft(r.bestand, partner?.personId ?? '', '2027-06-30').length;
    expect(eigeneInKraft(r.bestand, partner?.personId ?? '', '2027-07-01')).toHaveLength(
      bisEnde - 1,
    );
  });
  it('a fee that ends the day before the split is neither copied nor blocks the split', () => {
    const x = mitZuordnung();
    const ohne = abtrennen(x.b, zaehler(), x.tid, '2027-01-01', wer);
    const kopien = (b: Bestand, mid: string) =>
      [...b.objekte.values()].filter(
        (o) => o.art === 'beitragszuordnung' && o.bezug.mitgliedschaftId === mid,
      ).length;
    const b = beitragszuordnungBeenden(x.b, zaehler(), x.zid, '2026-12-31', wer);
    const { bestand: neu, neu: n } = abtrennen(b, zaehler(), x.tid, '2027-01-01', wer);
    expect(kopien(neu, n.mitgliedschaftId)).toBe(
      kopien(ohne.bestand, ohne.neu.mitgliedschaftId) - 1,
    );
  });
});

describe('merging moves the own fee of the dropped person in a family (MIT-9)', () => {
  it('the fee goes to the kept person from the day of the merge; the old one ends the day before', () => {
    const { b, mid } = mitZuordnung();
    const behalten = liste.find(
      (z) => z.rolle === 'haupt' && z.aktiv && z.mitgliedschaftId !== mid,
    );
    if (!behalten) throw new Error('no other member');
    const pid = partner?.personId ?? '';
    const inFamilie = (x: Bestand, personId: string, tag: string) =>
      eigeneInKraft(x, personId, tag).filter((o) => o.bezug.mitgliedschaftId === mid);
    const vorher = inFamilie(b, pid, '2026-11-18').length;
    expect(vorher).toBeGreaterThan(0);
    const r = personenZusammenfuehren(b, zaehler(), behalten.personId, pid, wer);
    expect(inFamilie(r.bestand, pid, '2026-11-19')).toHaveLength(0);
    expect(inFamilie(r.bestand, pid, '2026-11-18')).toHaveLength(vorher);
    expect(inFamilie(r.bestand, behalten.personId, '2026-11-19')).toHaveLength(vorher);
    expect(inFamilie(r.bestand, behalten.personId, '2026-11-18')).toHaveLength(0);
    expect(r.infos.some((t) => t.includes('eigenen Beiträge'))).toBe(true);
    // a later split-off of the kept person finds the fee and takes it along
    const t = [...r.bestand.objekte.values()].find(
      (o) =>
        o.art === 'teilnahme' &&
        o.bezug.personId === behalten.personId &&
        o.bezug.mitgliedschaftId === mid &&
        wertAm(o.felder.rolle, '2026-12-31') !== null,
    );
    if (!t) throw new Error('no participation of the kept person');
    const a = abtrennen(r.bestand, zaehler(), t.id, '2027-01-01', wer);
    expect(inFamilie(a.bestand, behalten.personId, '2027-01-01')).toHaveLength(0);
    expect(
      eigeneInKraft(a.bestand, behalten.personId, '2027-01-01').filter(
        (o) => o.bezug.mitgliedschaftId === a.neu.mitgliedschaftId,
      ),
    ).toHaveLength(vorher);
  });
  it('R8-1: a same fee of the kept person that only begins later stops the move (no overlap later)', () => {
    const { b, mid, zid } = mitZuordnung();
    const behalten = liste.find(
      (z) => z.rolle === 'haupt' && z.aktiv && z.mitgliedschaftId !== mid,
    );
    if (!behalten) throw new Error('no other member');
    const artId = b.objekte.get(zid)?.bezug.beitragsartId ?? '';
    const spaeter = beitragszuordnungAnlegen(
      b,
      zaehler(),
      {
        mitgliedschaftId: mid,
        beitragsartId: artId,
        zahlweise: 'j',
        status: 'a',
        seit: '2027-01-01',
        personId: behalten.personId,
      },
      wer,
    ).bestand;
    expect(doppelteZuordnungen(spaeter, mid).size).toBe(0);
    const r = personenZusammenfuehren(
      spaeter,
      zaehler(),
      behalten.personId,
      partner?.personId ?? '',
      wer,
    );
    expect(doppelteZuordnungen(r.bestand, mid).size).toBe(0);
    expect(r.hinweise.some((t) => t.includes('nicht übertragen'))).toBe(true);
  });
});

describe('fee assignments of a dependant follow the person', () => {
  it('splitting off ends the original, the copy runs on the new membership', () => {
    const { b, tid } = mitZuordnung();
    const { bestand: neu, neu: n } = abtrennen(b, zaehler(), tid, '2027-01-01', wer);
    const vorher = eigeneInKraft(b, partner?.personId ?? '', '2026-12-31');
    const aktiv = eigeneInKraft(neu, partner?.personId ?? '', '2027-02-01');
    // as many assignments as before, none charged twice: all of them on the new membership
    expect(aktiv).toHaveLength(vorher.length);
    expect(aktiv.length).toBeGreaterThan(0);
    for (const z of aktiv) expect(z.bezug.mitgliedschaftId).toBe(n.mitgliedschaftId);
    // before the split only the originals count: nobody is charged twice on any day
    expect(eigeneInKraft(neu, partner?.personId ?? '', '2026-12-31')).toHaveLength(vorher.length);
    for (const z of eigeneInKraft(neu, partner?.personId ?? '', '2026-12-31'))
      expect(z.bezug.mitgliedschaftId).not.toBe(n.mitgliedschaftId);
  });

  it('leaving the family ends the assignment', () => {
    const { b, tid } = mitZuordnung();
    const neu = angehoerigenEntfernen(b, zaehler(), tid, '2026-12-31', wer);
    expect(eigeneInKraft(neu, partner?.personId ?? '', '2027-01-01')).toHaveLength(0);
    expect(eigeneInKraft(neu, partner?.personId ?? '', '2026-12-31').length).toBeGreaterThan(0);
  });

  it('moving to another membership moves the assignment', () => {
    const { b, tid, mid } = mitZuordnung();
    const ziel = liste.find(
      (z) => z.rolle === 'haupt' && z.aktiv && z.mitgliedschaftId !== mid && z.art === 'familie',
    );
    if (!ziel) throw new Error('no target family');
    const r = umhaengen(b, zaehler(), tid, ziel.mitgliedschaftId, '2027-01-01', undefined, wer);
    const vorher = eigeneInKraft(b, partner?.personId ?? '', '2026-12-31');
    const aktiv = eigeneInKraft(r.bestand, partner?.personId ?? '', '2027-02-01');
    expect(aktiv).toHaveLength(vorher.length);
    expect(aktiv.length).toBeGreaterThan(0);
    for (const z of aktiv) expect(z.bezug.mitgliedschaftId).toBe(ziel.mitgliedschaftId);
  });
});

describe('one head, numbers, clear errors', () => {
  it('a second head cannot be taken in', () => {
    const t = teilnahme(bestand, partner?.personId ?? '');
    const mid = t?.bezug.mitgliedschaftId ?? '';
    const andere = liste.find(
      (z) => z.personId !== partner?.personId && z.mitgliedschaftId !== mid,
    );
    if (!andere) throw new Error('no other person');
    expect(() =>
      angehoerigenAufnehmen(
        bestand,
        zaehler(),
        { mitgliedschaftId: mid, personId: andere.personId, rolle: 'haupt', ab: '2027-01-01' },
        wer,
      ),
    ).toThrow(BestandFehler);
  });

  it('a person created in the app gets the next free number when splitting off', () => {
    const t = teilnahme(bestand, partner?.personId ?? '');
    const mid = t?.bezug.mitgliedschaftId ?? '';
    const n = zaehler();
    let b = mitgliedAnlegen(
      bestand,
      n,
      { nachname: 'Neu', vorname: 'Kind', eintritt: '2026-01-01' },
      wer,
    ).bestand;
    const neuePerson = [...b.objekte.values()].find(
      (o) => o.art === 'person' && o.felder.nachname?.[0]?.wert === 'Neu',
    );
    if (!neuePerson) throw new Error('person not created');
    b = angehoerigenAufnehmen(
      b,
      n,
      { mitgliedschaftId: mid, personId: neuePerson.id, rolle: 'kind', ab: '2026-06-01' },
      wer,
    );
    const tk = [...b.objekte.values()].find(
      (o) =>
        o.art === 'teilnahme' &&
        o.bezug.personId === neuePerson.id &&
        o.bezug.mitgliedschaftId === mid,
    );
    const r = abtrennen(b, n, tk?.id ?? '', '2027-01-01', wer);
    const nummer = wertAm(
      r.bestand.objekte.get(r.neu.mitgliedschaftId)?.felder.mitgliedsnummer,
      '2027-01-01',
    );
    expect(String(nummer ?? '')).not.toBe('');
  });

  it('a participation that has already ended gives a clear error', () => {
    const t = teilnahme(bestand, partner?.personId ?? '');
    const raus = angehoerigenEntfernen(bestand, zaehler(), t?.id ?? '', '2026-12-31', wer);
    expect(() => abtrennen(raus, zaehler(), t?.id ?? '', '2027-01-01', wer)).toThrow(BestandFehler);
    expect(() => angehoerigenEntfernen(raus, zaehler(), t?.id ?? '', '2026-12-31', wer)).toThrow(
      BestandFehler,
    );
  });

  it('numbers equal as numbers are duplicates', () => {
    const vorhanden = [...bestand.objekte.values()]
      .filter((o) => o.art === 'mitgliedschaft')
      .map((o) => String(wertAm(o.felder.mitgliedsnummer, '2026-11-19') ?? ''))
      .find((n) => /^0\d+$/.test(n));
    if (!vorhanden) throw new Error('no number with leading zero');
    expect(() =>
      mitgliedAnlegen(
        bestand,
        zaehler(),
        { nachname: 'Doppelt', eintritt: '2026-01-01', mitgliedsnummer: String(Number(vorhanden)) },
        wer,
      ),
    ).toThrow(BestandFehler);
  });
});

describe('merging persons reports what it leaves open', () => {
  it('two heads of their own memberships and two main addresses are named in the hints', () => {
    const einzel = liste.filter((z) => z.art === 'einzel' && z.rolle === 'haupt' && z.aktiv);
    const a = einzel[0];
    const c = einzel[1];
    if (!a || !c) throw new Error('need two members');
    const r = personenZusammenfuehren(bestand, zaehler(), a.personId, c.personId, wer);
    expect(r.hinweise.some((h) => h.includes('Mitgliedschaften Hauptmitglied'))).toBe(true);
    const beideAnschrift = [...bestand.objekte.values()].some(
      (o) => o.art === 'anschrift' && o.bezug.personId === a.personId && o.bezug.art === 'haupt',
    );
    if (beideAnschrift) expect(r.hinweise.some((h) => h.includes('Hauptanschrift'))).toBe(true);
  });
});
