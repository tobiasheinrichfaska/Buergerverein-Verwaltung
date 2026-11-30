import { describe, expect, it } from 'vitest';
import {
  AustauschFehler,
  aenderungenExportieren,
  austauschLesen,
  austauschText,
  markeNach,
  paketAlsVorschlaegeEinspielen,
  vorschlagsKennung,
} from '../../../src/logic/abgleich/austausch';
import {
  austauschEntschluesseln,
  austauschVerschluesseln,
  istVerschluesselt,
} from '../../../src/logic/abgleich/verschluesselung';
import { objektName, vorschlagsListe } from '../../../src/logic/abgleich/vorschlaege';
import { eintragErsetzen, neuerWertAb } from '../../../src/logic/modell/bearbeiten';
import {
  aendern,
  objektAnlegen,
  offeneVorschlaege,
  vorschlagBestaetigen,
  vorschlagPruefen,
} from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import type { Bestand } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const basis: Bestand = beispielAbbildung().bestand;
const person = [...basis.objekte.values()].find(
  (o) => o.art === 'person' && (o.felder.nachname?.length ?? 0) > 0,
);
if (!person) throw new Error('no person');
const PID = person.id;
const erster = (b: Bestand) => {
  const v = offeneVorschlaege(b)[0];
  if (!v) throw new Error('no proposal');
  return v;
};
const zaehler = (p: string) => {
  let n = 0;
  return () => `${p}${++n}`;
};
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'b' };
const am = '2026-11-19T12:00:00.000Z';

/** Device B works offline: two changes to the person's last name, one to a new object. */
function geraetB(): Bestand {
  const id = zaehler('b');
  let b = basis;
  const alt = b.objekte.get(PID)?.felder.nachname ?? [];
  b = aendern(
    b,
    id(),
    PID,
    'nachname',
    neuerWertAb(alt, 'Neuname', '2026-12-01', {
      am: '2026-11-19T11:00:00',
      von: 'bea',
      geraet: 'b',
    }),
    { am: '2026-11-19T11:00:00', von: 'bea', geraet: 'b', grund: 'Heirat' },
  );
  b = objektAnlegen(b, 'neu-1', 'kontakt', { personId: PID, art: 'email' });
  b = aendern(
    b,
    id(),
    'neu-1',
    'wert',
    [{ wert: 'a@b.de', erfasstAm: '2026-11-19T11:05:00', quelle: 'app' }],
    { am: '2026-11-19T11:05:00', von: 'bea', geraet: 'b' },
  );
  return b;
}

describe('exchange file', () => {
  it('exports own app changes with the objects they need', async () => {
    const p = await aenderungenExportieren(geraetB(), undefined, 'b', am);
    expect(p.format).toBe('bv-austausch:1');
    expect(p.aenderungen.map((a) => a.id)).toEqual(['b1', 'b2']);
    expect(p.objekte.map((o) => o.id).sort()).toEqual([PID, 'neu-1'].sort());
    expect(p.pruefsumme).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(p.objekte)).not.toContain('Neuname');
  });

  it('leaves out SPG changes, proposals, confirmed proposals and anything before the mark', async () => {
    const b = geraetB();
    const p1 = await aenderungenExportieren(b, undefined, 'b', am);
    const p2 = await aenderungenExportieren(b, markeNach(p1), 'b', am);
    expect(p2.aenderungen).toHaveLength(0);
    const nachMarke = await aenderungenExportieren(
      b,
      { erfasstAm: '2026-11-19T11:00:00', id: 'b1' },
      'b',
      am,
    );
    expect(nachMarke.aenderungen.map((a) => a.id)).toEqual(['b2']);
    // the proposal flow: A confirms a proposal, the confirmed change must not bounce back
    const a = paketAlsVorschlaegeEinspielen(basis, p1, wer).bestand;
    const v = erster(a);
    const bestaetigt = vorschlagBestaetigen(a, v.id, 'a-x', wer);
    const pa = await aenderungenExportieren(bestaetigt, undefined, 'a', am);
    expect(pa.aenderungen).toHaveLength(0);
    // the untouched SPG base has no app changes
    expect((await aenderungenExportieren(basis, undefined, 'a', am)).aenderungen).toHaveLength(0);
  });

  it('round trip: B exports, A takes the changes in as proposals only', async () => {
    const paket = await aenderungenExportieren(geraetB(), undefined, 'b', am);
    const gelesen = await austauschLesen(austauschText(paket));
    expect(gelesen).toEqual(paket);
    const e = paketAlsVorschlaegeEinspielen(basis, gelesen, wer);
    expect(e.neu).toBe(2);
    expect(e.bekannt).toBe(0);
    expect(e.abgelehnt).toEqual([]);
    expect(e.objekteAngelegt).toBe(1);
    // nothing applies yet
    expect(e.bestand.objekte.get(PID)?.felder.nachname).toEqual(
      basis.objekte.get(PID)?.felder.nachname,
    );
    expect(e.bestand.objekte.get('neu-1')?.felder).toEqual({});
    const offen = offeneVorschlaege(e.bestand);
    expect(offen.map((v) => v.id)).toEqual([
      vorschlagsKennung('b', 'b1'),
      vorschlagsKennung('b', 'b2'),
    ]);
    expect(offen[0]).toMatchObject({ erfasstVon: 'bea', geraet: 'b', status: 'vorschlag' });
    expect(offen[0]?.grund).toContain('Heirat');
    // one by one confirmation applies it
    const ok = vorschlagBestaetigen(e.bestand, erster(e.bestand).id, 'a1', wer);
    expect(wertAm(ok.objekte.get(PID)?.felder.nachname, '2026-12-02')).toBe('Neuname');
  });

  it('is idempotent: a second import changes nothing', async () => {
    const paket = await aenderungenExportieren(geraetB(), undefined, 'b', am);
    const e1 = paketAlsVorschlaegeEinspielen(basis, paket, wer);
    const e2 = paketAlsVorschlaegeEinspielen(e1.bestand, paket, wer);
    expect(e2.neu).toBe(0);
    expect(e2.bekannt).toBe(2);
    expect(e2.bestand).toBe(e1.bestand);
    // also after deciding
    const v = erster(e1.bestand);
    const entschieden = vorschlagBestaetigen(e1.bestand, v.id, 'a1', wer);
    expect(paketAlsVorschlaegeEinspielen(entschieden, paket, wer).neu).toBe(0);
  });

  it("skips this device's own changes coming back", async () => {
    const b = geraetB();
    const paket = await aenderungenExportieren(b, undefined, 'b', am);
    const e = paketAlsVorschlaegeEinspielen(b, paket, wer);
    expect(e.neu).toBe(0);
    expect(e.bekannt).toBe(2);
  });

  it('rejects an object of another kind and reports why', async () => {
    const paket = await aenderungenExportieren(geraetB(), undefined, 'b', am);
    const stand = objektAnlegen(basis, 'neu-1', 'ehrung');
    const e = paketAlsVorschlaegeEinspielen(stand, paket, wer);
    expect(e.neu).toBe(1);
    expect(e.abgelehnt).toHaveLength(1);
    expect(e.abgelehnt[0]?.grund).toContain('neu-1');
  });

  it('refuses a changed checksum, unknown fields, wrong format and foreign status', async () => {
    const paket = await aenderungenExportieren(geraetB(), undefined, 'b', am);
    const text = austauschText(paket);
    const manipuliert = text.replace('Neuname', 'Anderer');
    await expect(austauschLesen(manipuliert)).rejects.toThrow(/Prüfsumme/);
    await expect(austauschLesen(JSON.stringify({ ...paket, extra: 1 }))).rejects.toThrow(
      /unbekanntes Feld/,
    );
    await expect(austauschLesen(JSON.stringify({ ...paket, format: 'x' }))).rejects.toThrow(
      /anderes Format/,
    );
    await expect(austauschLesen('kein json')).rejects.toBeInstanceOf(AustauschFehler);
    const vorschlag = {
      ...paket,
      aenderungen: paket.aenderungen.map((a) => ({ ...a, status: 'vorschlag' })),
    };
    await expect(austauschLesen(JSON.stringify(vorschlag))).rejects.toThrow(/Status/);
    const ohneObjekt = { ...paket, objekte: [] };
    await expect(austauschLesen(JSON.stringify(ohneObjekt))).rejects.toThrow(/nicht im Paket/);
  });
});

describe('encryption', () => {
  it('round trips and detects the format', async () => {
    const paket = await aenderungenExportieren(geraetB(), undefined, 'b', am);
    const klar = austauschText(paket);
    const v = await austauschVerschluesseln(klar, 'geheim-passphrase');
    expect(istVerschluesselt(v)).toBe(true);
    expect(istVerschluesselt(klar)).toBe(false);
    expect(v).not.toContain('Neuname');
    expect(await austauschEntschluesseln(v, 'geheim-passphrase')).toBe(klar);
    expect(await austauschLesen(await austauschEntschluesseln(v, 'geheim-passphrase'))).toEqual(
      paket,
    );
  });

  it('reports a wrong passphrase, a damaged file and a missing passphrase cleanly', async () => {
    const v = await austauschVerschluesseln('inhalt', 'richtig-passphrase');
    await expect(austauschEntschluesseln(v, 'falsch')).rejects.toThrow(/falsche Passphrase/);
    const kaputt = JSON.parse(v) as { daten: string };
    kaputt.daten = kaputt.daten.slice(0, -6) + 'AAAAAA';
    await expect(
      austauschEntschluesseln(JSON.stringify(kaputt), 'richtig-passphrase'),
    ).rejects.toThrow(/Entschlüsseln fehlgeschlagen/);
    await expect(austauschEntschluesseln(v, '')).rejects.toThrow(/Passphrase fehlt/);
    await expect(austauschVerschluesseln('x', '')).rejects.toThrow(/Passphrase fehlt/);
    await expect(austauschEntschluesseln('{"format":"x"}', 'a')).rejects.toBeInstanceOf(
      AustauschFehler,
    );
    await expect(
      austauschEntschluesseln(
        JSON.stringify({ ...JSON.parse(v), iterationen: 5 }),
        'richtig-passphrase',
      ),
    ).rejects.toThrow(/Iterationszahl/);
  });
});

describe('proposals on the receiving device', () => {
  it('lists readable proposals, shows before/now/proposed and flags "meanwhile changed"', async () => {
    const paket = await aenderungenExportieren(geraetB(), undefined, 'b', am);
    const e = paketAlsVorschlaegeEinspielen(basis, paket, wer);
    const liste = vorschlagsListe(e.bestand, '2026-11-19');
    expect(liste).toHaveLength(2);
    expect(liste[0]).toMatchObject({
      feldName: 'Nachname',
      wer: 'bea',
      inzwischenGeaendert: false,
    });
    expect(liste[0]?.objektName).toBe(objektName(basis, PID, '2026-11-19'));
    expect(liste[1]?.objektName).toContain('Kontakt');
    // A changes the same field meanwhile
    const id = vorschlagsKennung('b', 'b1');
    const alt = e.bestand.objekte.get(PID)?.felder.nachname ?? [];
    const inzwischen = aendern(
      e.bestand,
      'a-neu',
      PID,
      'nachname',
      neuerWertAb(alt, 'Dazwischen', '2026-11-25', { am: '2026-11-19T13:00:00' }),
      { am: '2026-11-19T13:00:00', von: 'anna' },
    );
    const p = vorschlagPruefen(inzwischen, id);
    expect(p.inzwischenGeaendert).toBe(true);
    expect(p.vorher).toEqual(basis.objekte.get(PID)?.felder.nachname);
    expect(p.jetzt).not.toEqual(p.vorher);
    expect(vorschlagsListe(inzwischen, '2026-11-19')[0]?.inzwischenGeaendert).toBe(true);
  });

  it('edit and confirm: the edited list is applied and refers to the proposal', async () => {
    const paket = await aenderungenExportieren(geraetB(), undefined, 'b', am);
    const e = paketAlsVorschlaegeEinspielen(basis, paket, wer);
    const id = vorschlagsKennung('b', 'b1');
    const p = vorschlagPruefen(e.bestand, id);
    const bearbeitet = eintragErsetzen(
      p.vorgeschlagen,
      p.vorgeschlagen.length - 1,
      { wert: 'Korrigiert', gueltigAb: '2027-01-01' },
      { am: '2026-11-20T09:00:00', von: 'anna' },
    );
    const ok = vorschlagBestaetigen(
      e.bestand,
      id,
      'a-ok',
      { am: '2026-11-20T09:00:00', von: 'anna' },
      bearbeitet,
    );
    const f = ok.objekte.get(PID)?.felder.nachname;
    expect(wertAm(f, '2027-01-02')).toBe('Korrigiert');
    const neu = ok.protokoll.find((a) => a.id === 'a-ok');
    expect(neu).toMatchObject({ vorschlagId: id, status: 'angewendet', erfasstVon: 'bea' });
    expect(ok.protokoll.find((a) => a.id === id)?.status).toBe('uebernommen');
    expect(vorschlagsListe(ok, '2026-11-19').map((z) => z.id)).toEqual([
      vorschlagsKennung('b', 'b2'),
    ]);
  });
});

describe('fixes from the audit', () => {
  it('refuses field and reference names from the prototype chain', async () => {
    const p = await aenderungenExportieren(geraetB(), undefined, 'b', am);
    for (const name of ['__proto__', 'constructor', 'toString']) {
      const kaputt = JSON.parse(austauschText(p)) as { aenderungen: { feld: string }[] };
      const erste = kaputt.aenderungen[0];
      if (!erste) throw new Error('no change');
      erste.feld = name;
      await expect(austauschLesen(JSON.stringify(kaputt))).rejects.toThrow(/Feldname/);
    }
    const bezug = JSON.parse(austauschText(p)) as { objekte: { bezug: Record<string, string> }[] };
    const objekt0 = bezug.objekte[0];
    if (!objekt0) throw new Error('no object');
    Object.defineProperty(objekt0.bezug, '__proto__', {
      value: 'x',
      enumerable: true,
      configurable: true,
      writable: true,
    });
    await expect(austauschLesen(JSON.stringify(bezug))).rejects.toThrow(AustauschFehler);
  });

  it('the field label of an unknown name is the name itself, never an object', async () => {
    const { feldBezeichnung } = await import('../../../src/logic/ansichten/mitgliedDetail');
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty'])
      expect(feldBezeichnung(name)).toBe(name);
  });

  it('a short passphrase is refused when encrypting, never when decrypting', async () => {
    await expect(austauschVerschluesseln('x', 'kurz')).rejects.toThrow(/mindestens 10/);
    const v = await austauschVerschluesseln('x', 'lang-genug-1');
    expect(await austauschEntschluesseln(v, 'lang-genug-1')).toBe('x');
  });

  it('„only new“ follows the place in the log, not the clock', async () => {
    const b = geraetB();
    const erstes = await aenderungenExportieren(b, undefined, 'b', am);
    const marke = markeNach(erstes);
    // a later change stamped with an EARLIER time (device clock corrected backwards)
    const spaeter = aendern(
      b,
      'b9',
      'neu-1',
      'wert',
      [{ wert: 'c@d.de', erfasstAm: '2020-01-01T00:00:00', quelle: 'app' }],
      { am: '2020-01-01T00:00:00', von: 'bea', geraet: 'b' },
    );
    const nur = await aenderungenExportieren(spaeter, marke, 'b', am);
    expect(nur.aenderungen.map((a) => a.id)).toEqual(['b9']);
  });
});
