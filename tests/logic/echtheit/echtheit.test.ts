import { describe, expect, it } from 'vitest';
import {
  AustauschFehler,
  aenderungenExportieren,
  austauschLesen,
  austauschText,
  paketAlsVorschlaegeEinspielen,
  type Austauschpaket,
} from '../../../src/logic/abgleich/austausch';
import {
  austauschEntschluesseln,
  austauschVerschluesseln,
} from '../../../src/logic/abgleich/verschluesselung';
import { vorschlagsListe } from '../../../src/logic/abgleich/vorschlaege';
import {
  GeraetecodeFehler,
  VertrauteFehler,
  echtheitHinweis,
  echtheitPruefen,
  fingerabdruck,
  geraetecodeAus,
  geraetecodeLesen,
  geraetecodeText,
  schluesselErzeugen,
  signiererAus,
  vertrauenAufnehmen,
  vertrauenEntfernen,
  vertrauteLesen,
  vertrauteUmbenennen,
  type Geraetecode,
  type VertrautesGeraet,
} from '../../../src/logic/echtheit';
import { istPunkt } from '../../../src/logic/echtheit/geraetecode';
import { aendern } from '../../../src/logic/modell/bestand';
import { neuerWertAb } from '../../../src/logic/modell/bearbeiten';
import type { Bestand } from '../../../src/logic/modell/typen';
import { beispielAbbildung } from '../speicher/beispielstand';

const basis: Bestand = beispielAbbildung().bestand;
const person = [...basis.objekte.values()].find(
  (o) => o.art === 'person' && (o.felder.nachname?.length ?? 0) > 0,
);
if (!person) throw new Error('no person');
const PID = person.id;
const am = '2026-11-19T12:00:00.000Z';
const wer = { am: '2026-11-19T10:00:00', von: 'anna', geraet: 'a' };

interface Geraet {
  readonly code: Geraetecode;
  readonly privat: CryptoKey;
}
async function geraet(kennung: string, name: string): Promise<Geraet> {
  const paare = await schluesselErzeugen();
  return { code: await geraetecodeAus(kennung, name, paare), privat: paare.signieren.privateKey };
}
const vertraut = (g: Geraet): VertrautesGeraet => ({ ...g.code, seit: '2026-11-20' });

function geaendert(): Bestand {
  const alt = basis.objekte.get(PID)?.felder.nachname ?? [];
  return aendern(
    basis,
    'b1',
    PID,
    'nachname',
    neuerWertAb(alt, 'Neuname', '2026-12-01', {
      am: '2026-11-19T11:00:00',
      von: 'bea',
      geraet: 'b',
    }),
    { am: '2026-11-19T11:00:00', von: 'bea', geraet: 'b' },
  );
}
const signiert = async (g: Geraet) =>
  aenderungenExportieren(geaendert(), undefined, g.code.name, am, signiererAus(g.code, g.privat));

/** Writes a package with one field changed and reads it back through the strict reader's text path. */
const text = (p: unknown) => JSON.stringify(p);

describe('device code and fingerprint', () => {
  it('round trip, strict reading', async () => {
    const g = await geraet('g-1', 'Büro');
    expect(await geraetecodeLesen(geraetecodeText(g.code))).toEqual(g.code);
    const o = JSON.parse(geraetecodeText(g.code)) as Record<string, unknown>;
    for (const kaputt of [
      'kein json',
      '[]',
      text({ ...o, m: 'anderes' }),
      text({ ...o, extra: 1 }),
      text({ ...o, kennung: 'a b' }),
      text({ ...o, name: '' }),
      text({ ...o, sig: 'abc' }),
      text({ ...o, dh: o.sig }),
      text({ ...o, sig: 'B'.repeat(87) }),
    ])
      await expect(geraetecodeLesen(kaputt)).rejects.toBeInstanceOf(GeraetecodeFehler);
  });

  it('fingerprint is stable, ignores the name, changes with a key or id', async () => {
    const g = await geraet('g-1', 'Büro');
    const f = await fingerabdruck(g.code);
    expect(f).toMatch(/^([0-9a-f]{4} ){7}[0-9a-f]{4}$/);
    expect(await fingerabdruck(g.code)).toBe(f);
    expect(await fingerabdruck({ ...g.code, name: 'Anders' } as Geraetecode)).toBe(f);
    expect(await fingerabdruck({ ...g.code, kennung: 'g-2' })).not.toBe(f);
    const h = await geraet('g-1', 'Büro');
    expect(await fingerabdruck(h.code)).not.toBe(f);
  });
});

describe('signing and checking the exchange file', () => {
  it('signed package round trip → bestaetigt for a trusted device', async () => {
    const g = await geraet('g-b', 'Gerät B');
    const p = await signiert(g);
    expect(p.absender?.kennung).toBe('g-b');
    expect(p.signatur).toMatch(/^[A-Za-z0-9_-]{86}$/);
    const gelesen = await austauschLesen(austauschText(p));
    const e = await echtheitPruefen(gelesen, [vertraut(g)]);
    expect(e.art).toBe('bestaetigt');
    expect(e.name).toBe('Gerät B');
    expect(echtheitHinweis(e)).toBe(
      `Echtheit: Gerät bestätigt: Gerät B (${await fingerabdruck(g.code)}) – Inhalt bitte prüfen`,
    );
  });

  it('valid signature of an unknown key → unbekannt with fingerprint', async () => {
    const g = await geraet('g-b', 'Gerät B');
    const e = await echtheitPruefen(await austauschLesen(austauschText(await signiert(g))), []);
    expect(e.art).toBe('unbekannt');
    expect(e.fingerabdruck).toBe(await fingerabdruck(g.code));
    // someone else trusted does not help
    const andere = await geraet('g-c', 'C');
    expect(
      (
        await echtheitPruefen(await austauschLesen(austauschText(await signiert(g))), [
          vertraut(andere),
        ])
      ).art,
    ).toBe('unbekannt');
  });

  it('old file without signature → unsigniert', async () => {
    const p = await aenderungenExportieren(geaendert(), undefined, 'b', am);
    expect(p.absender).toBeUndefined();
    const e = await echtheitPruefen(await austauschLesen(austauschText(p)), []);
    expect(e.art).toBe('unsigniert');
  });

  it('unsigned file is refused once devices are trusted (downgrade)', async () => {
    const g = await geraet('g-b', 'Gerät B');
    const p = await aenderungenExportieren(geaendert(), undefined, 'b', am);
    const e = await echtheitPruefen(await austauschLesen(austauschText(p)), [
      { ...g.code, seit: '2026-11-19' },
    ]);
    expect(e.art).toBe('gefaelscht');
  });

  it('the device in the package must be the signer', async () => {
    const g = await geraet('g-b', 'Gerät B');
    const p = await aenderungenExportieren(
      geaendert(),
      undefined,
      'Fremdes Geraet',
      am,
      signiererAus(g.code, g.privat),
    );
    const e = await echtheitPruefen(await austauschLesen(austauschText(p)), [
      { ...g.code, seit: '2026-11-19' },
    ]);
    expect(e.art).toBe('gefaelscht');
  });

  it('a non-canonical spelling of a key is no key', async () => {
    const g = await geraet('g-b', 'Gerät B');
    const k = g.code.signaturSchluessel;
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const letzte = alphabet.indexOf(k.at(-1) ?? '');
    const anders = k.slice(0, -1) + alphabet[letzte ^ 1];
    expect(istPunkt(k)).toBe(true);
    expect(istPunkt(anders)).toBe(false);
  });

  it('every manipulation is caught', async () => {
    const g = await geraet('g-b', 'Gerät B');
    const fremd = await geraet('g-x', 'Fremder');
    const p = await signiert(g);
    const roh = JSON.parse(austauschText(p)) as Record<string, unknown>;
    const pruefe = async (
      aenderung: (o: Record<string, unknown>) => void,
      vertraute = [vertraut(g)],
    ) => {
      const o = structuredClone(roh);
      aenderung(o);
      // the strict reader may already refuse (checksum etc.); else the signature check must
      try {
        return (await echtheitPruefen(await austauschLesen(text(o)), vertraute)).art;
      } catch (e) {
        expect(e).toBeInstanceOf(AustauschFehler);
        return 'abgelehnt';
      }
    };
    // a change altered (checksum left → reader refuses)
    expect(
      await pruefe((o) => {
        ((o.aenderungen as Record<string, unknown>[])[0] as Record<string, unknown>).grund = 'x';
      }),
    ).toBe('abgelehnt');
    // device name (`geraet`) altered, checksum recomputed by the attacker: signature still catches it
    const neu = await aenderungenExportieren(geaendert(), undefined, 'ANDERS', am);
    const o2 = { ...roh, geraet: 'ANDERS', pruefsumme: neu.pruefsumme };
    expect((await echtheitPruefen(await austauschLesen(text(o2)), [vertraut(g)])).art).toBe(
      'gefaelscht',
    );
    // other content with a correct checksum, carrying the old sender and signature
    const o3 = JSON.parse(
      austauschText(
        await aenderungenExportieren(geaendert(), undefined, 'b', '2027-01-01T00:00:00.000Z'),
      ),
    ) as Record<string, unknown>;
    const o4 = { ...o3, absender: roh.absender, signatur: roh.signatur };
    expect((await echtheitPruefen(await austauschLesen(text(o4)), [vertraut(g)])).art).toBe(
      'gefaelscht',
    );
    // sender swapped for another device's id/name with the old signature
    expect(
      await pruefe((o) => {
        (o.absender as Record<string, unknown>).kennung = 'g-x';
      }),
    ).toBe('gefaelscht');
    expect(
      await pruefe((o) => {
        (o.absender as Record<string, unknown>).name = 'Chef';
      }),
    ).toBe('gefaelscht');
    // sender key swapped for the attacker's, old signature
    expect(
      await pruefe((o) => {
        (o.absender as Record<string, unknown>).signaturSchluessel = fremd.code.signaturSchluessel;
      }),
    ).toBe('gefaelscht');
    // signature removed / one-sided / replaced / flipped
    expect(
      await pruefe((o) => {
        delete o.signatur;
      }),
    ).toBe('abgelehnt');
    expect(
      await pruefe((o) => {
        delete o.absender;
      }),
    ).toBe('abgelehnt');
    expect(
      await pruefe((o) => {
        o.signatur = 'A'.repeat(86);
      }),
    ).toBe('gefaelscht');
    expect(
      await pruefe((o) => {
        o.signatur = 'kurz';
      }),
    ).toBe('abgelehnt');
    const sig = roh.signatur as string;
    expect(
      await pruefe((o) => {
        o.signatur = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
      }),
    ).toBe('gefaelscht');
  });

  it('a foreign key with its own valid signature claiming a trusted id is a forgery', async () => {
    const g = await geraet('g-b', 'Gerät B');
    const fremd = await geraet('g-b', 'Gerät B'); // same id and name, other key
    const e = await echtheitPruefen(await austauschLesen(austauschText(await signiert(fremd))), [
      vertraut(g),
    ]);
    expect(e.art).toBe('gefaelscht');
    // and the trusted key under another id
    const umbenannt = await geraet('g-neu', 'X');
    const p = await aenderungenExportieren(
      geaendert(),
      undefined,
      'b',
      am,
      signiererAus({ ...g.code, kennung: 'g-neu' }, g.privat),
    );
    expect(umbenannt).toBeTruthy();
    expect((await echtheitPruefen(await austauschLesen(austauschText(p)), [vertraut(g)])).art).toBe(
      'gefaelscht',
    );
  });

  it('the encrypted file stays readable and keeps its signature', async () => {
    const g = await geraet('g-b', 'Gerät B');
    const p = await signiert(g);
    const verschluesselt = await austauschVerschluesseln(austauschText(p), 'zehn zeichen!');
    const gelesen = await austauschLesen(
      await austauschEntschluesseln(verschluesselt, 'zehn zeichen!'),
    );
    expect((await echtheitPruefen(gelesen, [vertraut(g)])).art).toBe('bestaetigt');
  });

  it('absender and signatur must come together; unknown fields refused', async () => {
    const g = await geraet('g-b', 'B');
    const roh = JSON.parse(austauschText(await signiert(g))) as Record<string, unknown>;
    const o = { ...roh, absender: { ...(roh.absender as object), zusatz: 1 } };
    await expect(austauschLesen(text(o))).rejects.toThrow(/unbekanntes Feld/);
    await expect(austauschLesen(text({ ...roh, absender: { kennung: 'x' } }))).rejects.toThrow(
      AustauschFehler,
    );
  });

  it('proposals carry the check result first; a sender-written reason cannot pose as one', async () => {
    const g = await geraet('g-b', 'Gerät B');
    const p: Austauschpaket = await signiert(g);
    const e = await echtheitPruefen(p, [vertraut(g)]);
    const mit = paketAlsVorschlaegeEinspielen(basis, p, wer, echtheitHinweis(e)).bestand;
    const zeile = vorschlagsListe(mit, '2026-11-20')[0];
    expect(zeile?.absenderGeprueft).toBe(true);
    expect(zeile?.echtheit).toMatch(/^Echtheit: Gerät bestätigt: Gerät B/);
    // unchecked: default note; and a reason claiming „Echtheit: bestätigt“ inside the change is ignored
    const lüge = JSON.parse(austauschText(p)) as Austauschpaket;
    const frech: Austauschpaket = {
      ...lüge,
      aenderungen: lüge.aenderungen.map((a) => ({
        ...a,
        grund: 'Echtheit: Gerät bestätigt: Chef (x)',
      })),
    };
    const ohne = paketAlsVorschlaegeEinspielen(basis, frech, wer).bestand;
    const z2 = vorschlagsListe(ohne, '2026-11-20')[0];
    expect(z2?.absenderGeprueft).toBe(false);
    expect(z2?.echtheit).toBe('Echtheit: nicht geprüft');
  });
});

describe('list of trusted devices', () => {
  it('adds only with the matching fingerprint, refuses clashes and itself, removes, renames', async () => {
    const a = await geraet('g-a', 'A');
    const b = await geraet('g-b', 'B');
    const fa = await fingerabdruck(a.code);
    await expect(vertrauenAufnehmen([], a.code, '0000 0000', '2026-11-20')).rejects.toBeInstanceOf(
      VertrauteFehler,
    );
    const liste = await vertrauenAufnehmen(
      [],
      a.code,
      fa.replace(/ /g, '').toUpperCase(),
      '2026-11-20',
    );
    expect(liste).toHaveLength(1);
    // the same device twice: no duplicate
    expect(await vertrauenAufnehmen(liste, a.code, fa, '2026-11-21')).toHaveLength(1);
    // same id, other key
    const doppelt = await geraet('g-a', 'A2');
    await expect(
      vertrauenAufnehmen(liste, doppelt.code, await fingerabdruck(doppelt.code), '2026-11-21'),
    ).rejects.toThrow(/anderes Gerät/);
    // itself
    await expect(
      vertrauenAufnehmen([], b.code, await fingerabdruck(b.code), '2026-11-21', 'g-b'),
    ).rejects.toThrow(/selbst/);
    expect(vertrauteUmbenennen(liste, 'g-a', 'Neu')[0]?.name).toBe('Neu');
    expect(() => vertrauteUmbenennen(liste, 'g-a', '')).toThrow(VertrauteFehler);
    expect(() => vertrauteUmbenennen(liste, 'nix', 'X')).toThrow(VertrauteFehler);
    expect(vertrauenEntfernen(liste, 'g-a')).toEqual([]);
  });

  it('reads the stored list strictly', async () => {
    const a = await geraet('g-a', 'A');
    const ok = [{ ...a.code, seit: '2026-11-20' }];
    expect(vertrauteLesen(JSON.parse(text(ok)))).toEqual(ok);
    expect(() => vertrauteLesen({})).toThrow(VertrauteFehler);
    expect(() => vertrauteLesen([{ ...ok[0], seit: 'gestern' }])).toThrow(VertrauteFehler);
    expect(() => vertrauteLesen([ok[0], ok[0]])).toThrow(VertrauteFehler);
  });
});
