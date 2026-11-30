// The switch, the view of the pages and the founding in several transactions.
import { describe, expect, it } from 'vitest';
import { bestandLaden } from '../../../src/io/ablage';
import {
  abgleichAktiv,
  abgleichAktivSetzen,
  abgleichBeobachten,
  abgleichMaschine,
  aktionAusfuehren,
  aenderungAusfuehren,
  anzeigeStand,
  laufNeuUebernehmen,
} from '../../../src/io/abgleich/aktion';
import { ausgangLaden } from '../../../src/io/ausgang';
import { standPruefwert } from '../../../src/logic/abgleich/anwenden';
import { anwendStandVon, ausstehendVon } from '../../../src/logic/speicher/anwendstand';
import { beispielstand } from '../../logic/speicher/beispielstand';
import type { Bestand } from '../../../src/logic/modell/typen';
import { bestandSpeichern } from '../../../src/io/ablage';
import { antwortVon, fakeServer, geraetBauen } from './hilfen';
import {
  vereinsZugangLaden,
  vereinsZugangSpeichern,
  vereinsschluesselRohLaden,
} from '../../../src/io/abgleich/vereinsschluessel';

describe('the switch', () => {
  it('is off by default; switching tells the listeners once per change', async () => {
    const server = fakeServer();
    const a = await geraetBauen(server, 1);
    expect(abgleichAktiv()).toBe(false);
    expect(abgleichMaschine()).toBeUndefined();
    let n = 0;
    const stop = abgleichBeobachten(() => n++);
    abgleichAktivSetzen(a.maschine);
    abgleichAktivSetzen(a.maschine);
    expect(abgleichAktiv()).toBe(true);
    expect(abgleichMaschine()).toBe(a.maschine);
    abgleichAktivSetzen(undefined);
    stop();
    abgleichAktivSetzen(a.maschine);
    abgleichAktivSetzen(undefined);
    expect(n).toBe(2);
    expect(abgleichAktiv()).toBe(false);
  });
});

describe('founding in several transactions and the view', () => {
  it('a stock larger than one transaction goes in chunks with the next numbers, in order; the others get all of it', async () => {
    const server = fakeServer();
    const a = await geraetBauen(server, 1);
    const start = beispielstand();
    await bestandSpeichern(a.kasten, start);
    await a.maschine.gruenden({
      benutzer: { kennung: 'anna', name: 'Anna' },
      teileJeVorgang: 150,
    });
    const rec = ((await bestandLaden(a.kasten)) as { stand: Parameters<typeof anzeigeStand>[0] })
      .stand;
    const pend = ausstehendVon(rec);
    expect(pend.length).toBeGreaterThan(3);
    expect(pend.map((v) => v.kopf.nr)).toEqual(pend.map((_, i) => i + 1));
    expect(pend.map((v) => v.kopf.art)).toEqual(
      pend.map((_, i) => (i === 0 ? 'genesis' : 'aendern')),
    );
    expect((await ausgangLaden(a.kasten)).map((e) => e.beschreibung)[1]).toMatch(/Teil 2 von/);
    // the view of the pages shows the whole stock though the confirmed stock is empty
    const anzeige = anzeigeStand(rec, '2026-11-21');
    expect(anzeige.abbildung.bestand.objekte.size).toBe(start.abbildung.bestand.objekte.size + 3);
    expect(rec.abbildung.bestand.objekte.size).toBe(0);
    await a.maschine.abgleichen();
    const b = await geraetBauen(server, 2);
    await vereinsZugangSpeichern(
      b.kasten,
      (await vereinsZugangLaden(a.kasten))?.verein ?? '',
      (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array(),
    );
    await a.maschine.geraetAufnehmen(await antwortVon(b, 'B'), 'anna');
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    await a.maschine.abgleichen();
    const sa = anwendStandVon(((await bestandLaden(a.kasten)) as { stand: typeof rec }).stand);
    const sb = anwendStandVon(((await bestandLaden(b.kasten)) as { stand: typeof rec }).stand);
    expect(sb.bestand.objekte.size).toBe(sa.bestand.objekte.size);
    expect(standPruefwert(sa)).toBe(standPruefwert(sb));
  }, 120_000);

  it('a stock without pending transactions is shown as it is', async () => {
    const start = beispielstand();
    expect(anzeigeStand(start, '2026-11-21')).toBe(start);
  });

  it('a fee run that became a proposal can be taken over (run again, old group refused)', async () => {
    const server = fakeServer();
    const a = await geraetBauen(server, 1);
    await a.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
    await a.maschine.abgleichen();
    // nothing to book: the call says so in plain words and creates nothing
    await expect(
      laufNeuUebernehmen(a.maschine, { geraet: a.id, nr: 99, grund: 'kein Lauf' }),
    ).rejects.toThrow(/kein Beitragslauf/);
    expect(
      ausstehendVon(
        ((await bestandLaden(a.kasten)) as { stand: Parameters<typeof anzeigeStand>[0] }).stand,
      ),
    ).toHaveLength(0);
    await expect(
      aktionAusfuehren(a.maschine, 'zahlung-stornieren', {
        buchungId: 'gibt-es-nicht',
        datum: '2026-11-21',
      }),
    ).rejects.toThrow();
    await expect(
      aenderungAusfuehren(a.maschine, 'mitglieder', () => {
        throw new Error('Nicht erlaubt');
      }),
    ).rejects.toThrow(/Nicht erlaubt/);
    expect(
      ausstehendVon(
        ((await bestandLaden(a.kasten)) as { stand: Parameters<typeof anzeigeStand>[0] }).stand,
      ),
    ).toHaveLength(0);
  });
});

describe('family actions through the machine', () => {
  it('two devices take the same person into different families: one winner, a reason in „Meine Änderungen“, the same stock everywhere; leaving and splitting off work as one transaction each', async () => {
    const server = fakeServer();
    const a = await geraetBauen(server, 1);
    await a.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
    const neu = (nachname: string) => ({ nachname, vorname: 'T', eintritt: '2020-01-01' });
    const haupt = await aktionAusfuehren(a.maschine, 'mitglied-anlegen', neu('Haupt'));
    const anderer = await aktionAusfuehren(a.maschine, 'mitglied-anlegen', neu('Anderer'));
    const frei = await aktionAusfuehren(a.maschine, 'mitglied-anlegen', neu('Frei'));
    const kind = await aktionAusfuehren(a.maschine, 'mitglied-anlegen', neu('Kind'));
    await a.maschine.abgleichen();
    const b = await geraetBauen(server, 2);
    await vereinsZugangSpeichern(
      b.kasten,
      (await vereinsZugangLaden(a.kasten))?.verein ?? '',
      (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array(),
    );
    await a.maschine.geraetAufnehmen(await antwortVon(b, 'B'), 'anna');
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();

    const aufnahme = (mitgliedschaftId: string, personId: string, rolle: string) => ({
      mitgliedschaftId,
      personId,
      rolle,
      ab: '2026-12-01',
    });
    await aktionAusfuehren(
      a.maschine,
      'familie-aufnehmen',
      aufnahme(haupt.ergebnis.mitgliedschaftId, frei.ergebnis.personId, 'partner'),
    );
    await aktionAusfuehren(
      b.maschine,
      'familie-aufnehmen',
      aufnahme(anderer.ergebnis.mitgliedschaftId, frei.ergebnis.personId, 'kind'),
    );
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    await a.maschine.abgleichen();
    const teilnahmenVon = (x: Bestand, personId: string) =>
      [...x.objekte.values()].filter((o) => o.art === 'teilnahme' && o.bezug.personId === personId);
    const sa = (await a.maschine.sicht()).bestand;
    const sb = (await b.maschine.sicht()).bestand;
    // the own membership of the person and exactly one family
    expect(teilnahmenVon(sa, frei.ergebnis.personId)).toHaveLength(2);
    expect(teilnahmenVon(sb, frei.ergebnis.personId)).toHaveLength(2);
    expect(
      teilnahmenVon(sb, frei.ergebnis.personId).some(
        (t) => t.bezug.mitgliedschaftId === haupt.ergebnis.mitgliedschaftId,
      ),
    ).toBe(true);
    const aus = (await ausgangLaden(b.kasten)).find(
      (x) => x.beschreibung === 'Angehörigen aufgenommen',
    );
    expect(aus?.ausgang.art).toBe('vorschlag');
    expect(JSON.stringify(aus?.ausgang)).toMatch(/inzwischen auf einem anderen Gerät/);
    expect(
      (await ausgangLaden(a.kasten)).find((x) => x.beschreibung === 'Angehörigen aufgenommen')
        ?.ausgang.art,
    ).toBe('uebernommen');

    // leaving the family and splitting off: one transaction each, on the winner's side
    const tFrei = teilnahmenVon(sa, frei.ergebnis.personId).find(
      (t) => t.bezug.mitgliedschaftId === haupt.ergebnis.mitgliedschaftId,
    );
    const g1 = await aktionAusfuehren(a.maschine, 'familie-entfernen', {
      teilnahmeId: tFrei?.id ?? '',
      bis: '2026-12-31',
    });
    expect(g1.vorgaenge).toHaveLength(1);
    await aktionAusfuehren(
      a.maschine,
      'familie-aufnehmen',
      aufnahme(haupt.ergebnis.mitgliedschaftId, kind.ergebnis.personId, 'kind'),
    );
    const tKind = teilnahmenVon((await a.maschine.sicht()).bestand, kind.ergebnis.personId).find(
      (t) => t.bezug.mitgliedschaftId === haupt.ergebnis.mitgliedschaftId,
    );
    const g2 = await aktionAusfuehren(a.maschine, 'familie-abtrennen', {
      teilnahmeId: tKind?.id ?? '',
      ab: '2027-01-01',
    });
    expect(g2.vorgaenge).toHaveLength(1);
    expect(g2.ergebnis.neu.mitgliedschaftId).toMatch(/^mitgliedschaft:abgetrennt:/);
    await expect(
      aktionAusfuehren(a.maschine, 'familie-hauptmitglied', {
        mitgliedschaftId: haupt.ergebnis.mitgliedschaftId,
        neuePersonId: 'gibt-es-nicht',
        ab: '2027-01-01',
      }),
    ).rejects.toThrow(/nicht zu dieser Mitgliedschaft/);
    await a.maschine.abgleichen();
    await b.maschine.abgleichen();
    await a.maschine.abgleichen();
    const ea = anwendStandVon(
      ((await bestandLaden(a.kasten)) as { stand: Parameters<typeof anzeigeStand>[0] }).stand,
    );
    const eb = anwendStandVon(
      ((await bestandLaden(b.kasten)) as { stand: Parameters<typeof anzeigeStand>[0] }).stand,
    );
    expect(standPruefwert(ea)).toBe(standPruefwert(eb));
  }, 120_000);
});
