// The history part („verlauf“) of the founding and the rule „the last manager of users and rights stays“
// in the helper layer and where transactions are applied.
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  signaturSchluesselFuer,
  vorgangAnwenden,
  vorgangEchtheit,
  type AnwendStand,
} from '../../../src/logic/abgleich/anwenden';
import { aufzeichnen } from '../../../src/logic/abgleich/aufzeichnen';
import { genesisTeile } from '../../../src/logic/abgleich/genesis';
import { gruendungsTeile } from '../../../src/logic/abgleich/gruendung';
import {
  VORGANG_GRENZEN,
  VorgangFehler,
  vorgangErzeugen,
  vorgangLesen,
  vorgangSignieren,
  vorgangText,
  type Ausgang,
  type TeilInhalt,
  type Vorgang,
  type VerlaufZeile,
  type VorgangArt,
} from '../../../src/logic/abgleich/vorgang';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { SIGNATUR_ALGO } from '../../../src/logic/echtheit/geraetecode';
import {
  aendern,
  objektAnlegen,
  vorschlagEinreichen,
  type Wer,
} from '../../../src/logic/modell/bestand';
import {
  LEERER_BESTAND,
  type Aenderung,
  type Bestand,
  type Eintrag,
} from '../../../src/logic/modell/typen';
import {
  LETZTER_VERWALTER,
  VertrauenFehler,
  benutzerAnlegen,
  benutzerSperren,
  geraetAnlegen,
  letzterVerwalter,
} from '../../../src/logic/rechte/geraeteVerwalten';
import {
  RechteFehler,
  alleRechte,
  rechteAlsText,
  rechteSetzen,
} from '../../../src/logic/rechte/rechte';

const AM = '2026-11-20T10:00:00';
const TAG = '2026-11-20';
const VEREIN = 'verein-xyz';
const wer: Wer = { am: AM, von: 'anna', geraet: 'A' };
const e = (wert: Eintrag['wert'], quelle: Eintrag['quelle'] = 'app'): Eintrag => ({
  wert,
  erfasstAm: AM,
  quelle,
});
const fest = (n: number) => new Uint8Array(n).fill(9);

interface Geraet {
  readonly kennung: string;
  readonly punkt: string;
  readonly signieren: (b: Uint8Array) => Promise<string>;
  nr: number;
}
async function neuesGeraet(kennung: string): Promise<Geraet> {
  const paar = await crypto.subtle.generateKey(SIGNATUR_ALGO, false, ['sign', 'verify']);
  const punkt = base64url(new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey)));
  return {
    kennung,
    punkt,
    nr: 0,
    signieren: async (bytes) =>
      base64url(
        new Uint8Array(
          await crypto.subtle.sign(
            { name: 'ECDSA', hash: 'SHA-256' },
            paar.privateKey,
            bytes as BufferSource,
          ),
        ),
      ),
  };
}
async function vorgang(
  g: Geraet,
  benutzer: string,
  teile: readonly TeilInhalt[],
  art: VorgangArt = 'aendern',
): Promise<Vorgang> {
  g.nr++;
  const v = await vorgangErzeugen(
    {
      verein: VEREIN,
      geraet: g.kennung,
      nr: g.nr,
      basis: 0,
      basisKette: '',
      benutzer,
      seite: 'mitglieder',
      art,
      atomar: true,
      geraetezeit: AM,
      teile,
    },
    fest,
  );
  return vorgangSignieren(v, { signieren: g.signieren });
}
async function annehmen(
  s: AnwendStand,
  v: Vorgang,
): Promise<{ stand: AnwendStand; ausgang: Ausgang }> {
  const key = signaturSchluesselFuer(s.bestand, v);
  const echt = key === undefined ? 'Gerät unbekannt' : await vorgangEchtheit(v, key);
  const r = vorgangAnwenden(s, v, s.eingang + 1, { tag: TAG, ...(echt ? { echtheit: echt } : {}) });
  const ausgang = r.ergebnisse.find((x) => x.kennung === `${v.kopf.geraet}:${v.kopf.nr}`)?.ausgang;
  if (!ausgang) throw new Error('no outcome');
  return { stand: r.stand, ausgang };
}
async function gegruendet() {
  const a = await neuesGeraet('A');
  const gen = await vorgang(
    a,
    'anna',
    genesisTeile({
      vereinskennung: VEREIN,
      benutzer: { kennung: 'anna', name: 'Anna' },
      geraet: { kennung: 'A', name: 'A', signaturSchluessel: a.punkt },
      wer,
    }),
    'genesis',
  );
  const r = await annehmen(anwendStandNeu(LEERER_BESTAND), gen);
  expect(r.ausgang.art).toBe('uebernommen');
  return { s: r.stand, a };
}

const zeile = (
  id: string,
  feld: string,
  nachher: string,
  quelle: Eintrag['quelle'] = 'spg-protokoll',
): VerlaufZeile => ({
  id,
  feld,
  vorher: [],
  nachher: [e(nachher, quelle)],
  erfasstAm: '2020-05-01T10:00:00',
  quelle,
  status: 'angewendet',
});

describe('history part (verlauf)', () => {
  it('is read back strictly and refuses too many lines, unknown sources and unknown keys', async () => {
    const teil: TeilInhalt = {
      typ: 'verlauf',
      objektId: 'p1',
      zeilen: [zeile('z1', 'nachname', 'A')],
    };
    const v = await vorgangErzeugen(
      {
        verein: VEREIN,
        geraet: 'A',
        nr: 1,
        basis: 0,
        basisKette: '',
        benutzer: 'anna',
        seite: 'mitglieder',
        art: 'aendern',
        geraetezeit: AM,
        teile: [teil],
      },
      fest,
    );
    expect(vorgangLesen(vorgangText(v)).teile[0]?.inhalt).toEqual(teil);
    const zuViele: TeilInhalt = {
      typ: 'verlauf',
      objektId: 'p1',
      zeilen: Array.from({ length: VORGANG_GRENZEN.verlaufZeilen + 1 }, (_, i) =>
        zeile(`z${i}`, 'f', 'x'),
      ),
    };
    await expect(
      vorgangErzeugen(
        {
          verein: VEREIN,
          geraet: 'A',
          nr: 1,
          basis: 0,
          basisKette: '',
          benutzer: 'a',
          seite: 'm',
          art: 'aendern',
          geraetezeit: AM,
          teile: [zuViele],
        },
        fest,
      ),
    ).rejects.toThrow(VorgangFehler);
    const text = vorgangText(v);
    expect(() => vorgangLesen(text.replace('"spg-protokoll"', '"erfunden"'))).toThrow(
      /Quelle unbekannt/,
    );
    expect(() =>
      vorgangLesen(text.replace('"status":"angewendet"', '"status":"vorschlag"')),
    ).toThrow(/Status ungültig/);
    expect(() => vorgangLesen(text.replace('"zeilen"', '"zeilen":[],"mehr":1,"x"'))).toThrow();
  });
});

describe('founding parts carry the history', () => {
  const zeilenVon = (
    n: number,
    objekt: string,
    status: Aenderung['status'] = 'angewendet',
  ): Aenderung[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `${objekt}-${i}`,
      objektId: objekt,
      feld: 'nachname',
      vorher: [],
      nachher: [e(`N${i}`, 'spg-protokoll')],
      erfasstAm: `2020-05-${String((i % 28) + 1).padStart(2, '0')}T10:00:00`,
      quelle: 'spg-protokoll',
      status,
    }));

  it('groups the lines per object in parts of at most 25, leaves open proposals out and keeps the order', () => {
    let b: Bestand = objektAnlegen(objektAnlegen(LEERER_BESTAND, 'p1', 'person'), 'p2', 'person');
    b = {
      ...b,
      protokoll: [
        ...zeilenVon(60, 'p1'),
        ...zeilenVon(3, 'p2'),
        ...zeilenVon(2, 'p2', 'vorschlag'),
      ],
    };
    const g = gruendungsTeile(b, {
      vereinskennung: VEREIN,
      benutzer: { kennung: 'anna', name: 'Anna' },
      geraet: { kennung: 'A', name: 'A', signaturSchluessel: 'x' },
      wer,
    });
    expect(g.verlaufZeilen).toBe(63);
    expect(g.vorschlaegeOffen).toBe(2);
    const teile = g.verlauf.flatMap((t) => (t.typ === 'verlauf' ? [t] : []));
    expect(teile.map((t) => [t.objektId, t.zeilen.length])).toEqual([
      ['p1', 25],
      ['p1', 25],
      ['p1', 10],
      ['p2', 3],
    ]);
    expect(teile[0]?.zeilen[0]?.id).toBe('p1-0');
    expect(teile[2]?.zeilen[9]?.id).toBe('p1-59');
    // no receipt data inside the lines
    expect(Object.keys(teile[0]?.zeilen[0] ?? {})).not.toContain('objektId');
  });

  it('a log line of an object that is not in the stock is left out', () => {
    const b: Bestand = {
      ...objektAnlegen(LEERER_BESTAND, 'p1', 'person'),
      protokoll: zeilenVon(2, 'weg'),
    };
    const g = gruendungsTeile(b, {
      vereinskennung: VEREIN,
      benutzer: { kennung: 'anna', name: 'Anna' },
      geraet: { kennung: 'A', name: 'A', signaturSchluessel: 'x' },
      wer,
    });
    expect(g.verlauf).toEqual([]);
    expect(g.verlaufZeilen).toBe(0);
  });
});

describe('applying a history part', () => {
  const teile = (objekt: string): TeilInhalt[] => [
    { typ: 'anlegen', objektId: objekt, objektart: 'person', bezug: {} },
    { typ: 'feld', objektId: objekt, feld: 'nachname', vorher: [], nachher: [e('Alt')] },
    {
      typ: 'verlauf',
      objektId: objekt,
      zeilen: [zeile('h1', 'nachname', 'Älter'), zeile('h2', 'vorname', 'Ida')],
    },
  ];

  it('appends the lines to the log with receipt data, changes no field and is applied once', async () => {
    const { s, a } = await gegruendet();
    const r = await annehmen(s, await vorgang(a, 'anna', teile('p1')));
    expect(r.ausgang.art).toBe('uebernommen');
    const o = r.stand.bestand.objekte.get('p1');
    expect(o?.felder.vorname).toBeUndefined();
    expect(o?.felder.nachname?.[0]?.wert).toBe('Alt');
    const h = r.stand.bestand.protokoll.filter((x) => x.quelle === 'spg-protokoll');
    expect(h.map((x) => x.id)).toEqual(['h1', 'h2']);
    expect(h[0]).toMatchObject({
      objektId: 'p1',
      status: 'angewendet',
      vorgang: 'A:2',
      eingang: 2,
    });
    // the same lines again (a second transaction): nothing new, ended „gleich“
    const nochmal = await annehmen(
      r.stand,
      await vorgang(a, 'anna', [
        { typ: 'verlauf', objektId: 'p1', zeilen: [zeile('h1', 'nachname', 'Älter')] },
      ]),
    );
    expect(nochmal.ausgang.art).toBe('gleich');
    expect(nochmal.stand.bestand.protokoll.filter((x) => x.id === 'h1')).toHaveLength(1);
  });

  it('is refused for a user without the right to manage users and rights, and for an unknown object', async () => {
    const { s, a } = await gegruendet();
    const berta = await neuesGeraet('B');
    // berta may only write „Mitglieder“ and has a device of her own
    const mitBerta = (b: Bestand) => {
      const b1 = benutzerAnlegen(b, 'u1', 'anna', 'berta', 'Berta', TAG, wer);
      const b2 = rechteSetzen(
        b1,
        'r1',
        'anna',
        'berta',
        { seiten: { mitglieder: { lesen: true, schreiben: true } }, rechteVerwalten: false },
        TAG,
        wer,
      );
      return geraetAnlegen(
        b2,
        'g1',
        'anna',
        { kennung: 'B', name: 'B', signaturSchluessel: berta.punkt },
        'berta',
        TAG,
        wer,
      );
    };
    let x = (
      await annehmen(s, await vorgang(a, 'anna', aufzeichnen(s.bestand, mitBerta(s.bestand))))
    ).stand;
    x = (
      await annehmen(
        x,
        await vorgang(a, 'anna', [
          { typ: 'anlegen', objektId: 'p1', objektart: 'person', bezug: {} },
        ]),
      )
    ).stand;
    const r = await annehmen(
      x,
      await vorgang(berta, 'berta', [
        { typ: 'verlauf', objektId: 'p1', zeilen: [zeile('h9', 'f', 'x')] },
      ]),
    );
    expect(r.ausgang).toMatchObject({ art: 'abgelehnt', grund: expect.stringMatching(/Verlauf/) });
    const unbekannt = await annehmen(
      r.stand,
      await vorgang(a, 'anna', [
        { typ: 'verlauf', objektId: 'nirgends', zeilen: [zeile('h9', 'f', 'x')] },
      ]),
    );
    expect(unbekannt.ausgang).toMatchObject({ art: 'abgelehnt' });
    expect(unbekannt.stand.bestand.protokoll.some((p) => p.id === 'h9')).toBe(false);
  });
});

describe('the last manager of users and rights', () => {
  async function zweiVerwalter() {
    const { s, a } = await gegruendet();
    const mit = (b: Bestand) => {
      const b1 = benutzerAnlegen(b, 'u1', 'anna', 'berta', 'Berta', TAG, wer);
      return rechteSetzen(b1, 'r1', 'anna', 'berta', alleRechte(), TAG, wer);
    };
    const r = await annehmen(s, await vorgang(a, 'anna', aufzeichnen(s.bestand, mit(s.bestand))));
    expect(r.ausgang.art).toBe('uebernommen');
    return { s: r.stand, a };
  }

  it('a blocked manager does not count: the other cannot take their own right away', async () => {
    const { s } = await zweiVerwalter();
    const b = s.bestand;
    expect(letzterVerwalter(b, 'anna', TAG)).toBe(false);
    const gesperrt = benutzerSperren(b, 's1', 'anna', 'berta', TAG, wer);
    expect(letzterVerwalter(gesperrt, 'anna', TAG)).toBe(true);
    expect(() =>
      rechteSetzen(
        gesperrt,
        'r2',
        'anna',
        'anna',
        { seiten: {}, rechteVerwalten: false },
        TAG,
        wer,
      ),
    ).toThrow(RechteFehler);
  });

  it('helper layer: the last manager cannot be blocked', async () => {
    const { s } = await zweiVerwalter();
    const gesperrt = benutzerSperren(s.bestand, 's1', 'anna', 'berta', TAG, wer);
    // anna is the only one left; a second blocker would be berta (blocked: no right) — the rule itself:
    expect(() => benutzerSperren(gesperrt, 's2', 'anna', 'anna', TAG, wer)).toThrow(
      VertrauenFehler,
    );
    expect(LETZTER_VERWALTER).toMatch(/letzte/);
  });

  it('applying: a transaction that blocks the last manager or takes their right is refused', async () => {
    const { s, a } = await zweiVerwalter();
    // berta is blocked first (by anna)
    const g = await annehmen(
      s,
      await vorgang(
        a,
        'anna',
        aufzeichnen(s.bestand, benutzerSperren(s.bestand, 's1', 'anna', 'berta', TAG, wer)),
      ),
    );
    expect(g.ausgang.art).toBe('uebernommen');
    // written around the helpers: anna blocks herself, anna writes her own right away
    const roh1 = aendern(g.stand.bestand, 'x1', 'benutzer:anna', 'status', [e('gesperrt')], wer);
    const r1 = await annehmen(
      g.stand,
      await vorgang(a, 'anna', aufzeichnen(g.stand.bestand, roh1)),
    );
    expect(r1.ausgang).toMatchObject({ art: 'abgelehnt', grund: expect.stringMatching(/letzte/) });
    const roh2 = aendern(
      r1.stand.bestand,
      'x2',
      'rechte:anna',
      'seiten',
      [e(rechteAlsText({ seiten: {}, rechteVerwalten: false }))],
      wer,
    );
    const r2 = await annehmen(
      r1.stand,
      await vorgang(a, 'anna', aufzeichnen(r1.stand.bestand, roh2)),
    );
    expect(r2.ausgang.art).toBe('abgelehnt');
    // vorschlagEinreichen is unaffected (imported only to keep the helper list honest)
    expect(typeof vorschlagEinreichen).toBe('function');
  });
});
