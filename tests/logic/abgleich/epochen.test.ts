// Key epochs of the club key (key change after a block, abgleich-verdrahtung.md § 19): envelopes per device,
// the objects of a new epoch, and the rules every device applies at the same place of the server order.
import { describe, expect, it } from 'vitest';
import { aufzeichnen } from '../../../src/logic/abgleich/aufzeichnen';
import {
  ausgeschlosseneGeraete,
  empfaenger,
  epocheObjektId,
  epochePruefwert,
  epocheVorbereiten,
  neuesteEpoche,
  ohneUmschlag,
  schluesselObjekteAnlegen,
  schluesselTeileFehlt,
  umschlaegeVorbereiten,
  umschlagErzeugen,
  umschlagObjektId,
  umschlagOeffnen,
  umschlagVon,
  wechselNoetig,
} from '../../../src/logic/abgleich/epochen';
import { vereinsschluesselRoh } from '../../../src/logic/abgleich/paket';
import { seiteVon } from '../../../src/logic/abgleich/seiten';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { TAUSCH_ALGO } from '../../../src/logic/echtheit/geraetecode';
import { aendern, objektAnlegen, type Wer } from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';
import {
  benutzerEintragen,
  geraetEintragen,
  geraetSperren,
  benutzerSperren,
  benutzerEntsperren,
} from '../../../src/logic/rechte/geraeteVerwalten';

const AM = '2026-11-21T10:00:00';
const TAG = '2026-11-21';
const VEREIN = 'v-test';
const wer: Wer = { am: AM, von: 'anna', geraet: 'A' };

interface Geraet {
  readonly kennung: string;
  readonly paar: CryptoKeyPair;
  readonly punkt: string;
}

async function geraet(kennung: string): Promise<Geraet> {
  const paar = await crypto.subtle.generateKey(TAUSCH_ALGO, false, ['deriveBits']);
  return {
    kennung,
    paar,
    punkt: base64url(new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey))),
  };
}

async function signaturPunkt(): Promise<string> {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  return base64url(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey)));
}

/** A club with the users anna and berta and the devices given (anna owns all but the last, berta that). */
async function verein(geraete: readonly Geraet[]): Promise<Bestand> {
  let b = benutzerEintragen(LEERER_BESTAND, 'u1', 'anna', 'Anna', wer);
  b = benutzerEintragen(b, 'u2', 'berta', 'Berta', wer);
  for (const [i, g] of geraete.entries())
    b = geraetEintragen(
      b,
      `g${i}`,
      {
        kennung: g.kennung,
        name: g.kennung,
        signaturSchluessel: await signaturPunkt(),
        tauschSchluessel: g.punkt,
      },
      i === geraete.length - 1 ? 'berta' : 'anna',
      wer,
    );
  return b;
}

describe('envelopes', () => {
  it('only the device the envelope is for opens it; club, epoch and device are bound', async () => {
    const a = await geraet('A');
    const c = await geraet('C');
    const roh = vereinsschluesselRoh();
    const u = await umschlagErzeugen(roh, {
      verein: VEREIN,
      epoche: 1,
      geraet: 'A',
      tauschSchluessel: a.punkt,
    });
    const ort = { verein: VEREIN, epoche: 1, geraet: 'A' };
    expect(await umschlagOeffnen(u, a.paar.privateKey, ort)).toEqual(roh);
    expect(await umschlagOeffnen(u, c.paar.privateKey, ort)).toBeUndefined();
    expect(await umschlagOeffnen(u, a.paar.privateKey, { ...ort, epoche: 2 })).toBeUndefined();
    expect(await umschlagOeffnen(u, a.paar.privateKey, { ...ort, geraet: 'C' })).toBeUndefined();
    expect(
      await umschlagOeffnen(u, a.paar.privateKey, { ...ort, verein: 'v-anders' }),
    ).toBeUndefined();
    expect(
      await umschlagOeffnen(
        { ...u, umschlag: u.umschlag.slice(0, -2) + 'AA' },
        a.paar.privateKey,
        ort,
      ),
    ).toBeUndefined();
  });

  it('the check value names the key, not the key itself', () => {
    const roh = vereinsschluesselRoh();
    const p = epochePruefwert(VEREIN, 1, roh);
    expect(p).toMatch(/^[0-9a-f]{64}$/);
    expect(p).not.toContain(base64url(roh));
    expect(epochePruefwert(VEREIN, 2, roh)).not.toBe(p);
    expect(epochePruefwert(VEREIN, 1, vereinsschluesselRoh())).not.toBe(p);
  });
});

describe('a new epoch on the stock', () => {
  it('after a block: head with the excluded device, envelopes for the admitted devices only', async () => {
    const [a, b, c] = await Promise.all(['A', 'B', 'C'].map(geraet));
    let s = await verein([a as Geraet, b as Geraet, c as Geraet]);
    expect(wechselNoetig(s)).toBe(false);
    s = geraetSperren(s, 'x1', 'anna', 'C', TAG, wer);
    expect(ausgeschlosseneGeraete(s)).toEqual(['C']);
    expect(wechselNoetig(s)).toBe(true);
    expect(empfaenger(s).map((e) => e.geraet)).toEqual(['A', 'B']);
    const roh = vereinsschluesselRoh();
    const v = await epocheVorbereiten(s, { verein: VEREIN, roh });
    expect(v.epoche).toBe(1);
    const teile = aufzeichnen(s, schluesselObjekteAnlegen(s, v.objekte));
    expect(schluesselTeileFehlt(s, teile)).toBeUndefined();
    const s1 = schluesselObjekteAnlegen(s, v.objekte);
    expect(neuesteEpoche(s1)).toBe(1);
    expect(wechselNoetig(s1)).toBe(false);
    expect(umschlagVon(s1, 1, 'C')).toBeUndefined();
    for (const g of [a, b] as Geraet[]) {
      const u = umschlagVon(s1, 1, g.kennung);
      if (!u) throw new Error('kein Umschlag');
      expect(
        await umschlagOeffnen(u, g.paar.privateKey, {
          verein: VEREIN,
          epoche: 1,
          geraet: g.kennung,
        }),
      ).toEqual(roh);
    }
    // the blocked device's own key opens none of the envelopes, under any name
    for (const g of ['A', 'B', 'C'])
      for (const ziel of ['A', 'B'])
        expect(
          await umschlagOeffnen(
            umschlagVon(s1, 1, ziel) ?? { oeffentlich: '', umschlag: '' },
            (c as Geraet).paar.privateKey,
            {
              verein: VEREIN,
              epoche: 1,
              geraet: g,
            },
          ),
        ).toBeUndefined();
    // a device blocked after the epoch was made may know the newest key: another change is needed
    const s2 = geraetSperren(s1, 'x2', 'anna', 'B', TAG, wer);
    expect(wechselNoetig(s2)).toBe(true);
  });

  it('a blocked user: all devices of that user are excluded', async () => {
    const gs = await Promise.all(['A', 'B'].map(geraet));
    let s = await verein(gs);
    s = benutzerSperren(s, 'x', 'anna', 'berta', TAG, wer);
    expect(ausgeschlosseneGeraete(s)).toEqual(['B']);
    expect(wechselNoetig(s)).toBe(true);
    expect(empfaenger(s).map((e) => e.geraet)).toEqual(['A']);
  });

  // ABG-3: unblocking hands the user the newest key again, so blocking him once more must change it
  it('block, unblock (envelope handed in), block again: another key change is needed', async () => {
    const gs = await Promise.all(['A', 'B'].map(geraet));
    let s = await verein(gs);
    s = benutzerSperren(s, 'x1', 'anna', 'berta', TAG, wer);
    const roh = vereinsschluesselRoh();
    s = schluesselObjekteAnlegen(s, (await epocheVorbereiten(s, { verein: VEREIN, roh })).objekte);
    expect(wechselNoetig(s)).toBe(false);
    s = benutzerEntsperren(s, 'x2', 'anna', 'berta', TAG, wer);
    expect(wechselNoetig(s)).toBe(false);
    expect(ohneUmschlag(s).map((e) => e.geraet)).toEqual(['B']);
    s = schluesselObjekteAnlegen(s, await umschlaegeVorbereiten(s, { verein: VEREIN, roh }));
    expect(umschlagVon(s, 1, 'B')).toBeDefined();
    s = benutzerSperren(s, 'x3', 'anna', 'berta', TAG, wer);
    expect(ausgeschlosseneGeraete(s)).toEqual(['B']);
    expect(wechselNoetig(s)).toBe(true);
    // the new epoch excludes B again and gives it no envelope: then no further change
    const roh2 = vereinsschluesselRoh();
    s = schluesselObjekteAnlegen(
      s,
      (await epocheVorbereiten(s, { verein: VEREIN, roh: roh2 })).objekte,
    );
    expect(neuesteEpoche(s)).toBe(2);
    expect(umschlagVon(s, 2, 'B')).toBeUndefined();
    expect(wechselNoetig(s)).toBe(false);
  });

  it('envelopes handed in later: only for admitted devices without one, with the newest key', async () => {
    const [a, b, c] = await Promise.all(['A', 'B', 'C'].map(geraet));
    let s = await verein([a as Geraet, b as Geraet]);
    s = geraetSperren(s, 'x1', 'anna', 'B', TAG, wer);
    const roh = vereinsschluesselRoh();
    s = schluesselObjekteAnlegen(s, (await epocheVorbereiten(s, { verein: VEREIN, roh })).objekte);
    expect(ohneUmschlag(s)).toEqual([]);
    // a device joins after the change
    s = geraetEintragen(
      s,
      'g9',
      {
        kennung: 'C',
        name: 'C',
        signaturSchluessel: await signaturPunkt(),
        tauschSchluessel: (c as Geraet).punkt,
      },
      'anna',
      wer,
    );
    expect(ohneUmschlag(s).map((e) => e.geraet)).toEqual(['C']);
    await expect(
      umschlaegeVorbereiten(s, { verein: VEREIN, roh: vereinsschluesselRoh() }),
    ).rejects.toThrow(/passt nicht/);
    const objekte = await umschlaegeVorbereiten(s, { verein: VEREIN, roh });
    expect(objekte.map((o) => o.id)).toEqual([umschlagObjektId(1, 'C')]);
    expect(
      schluesselTeileFehlt(s, aufzeichnen(s, schluesselObjekteAnlegen(s, objekte))),
    ).toBeUndefined();
  });
});

describe('the rules at the place of the server order', () => {
  async function aufbau() {
    const [a, b, c] = await Promise.all(['A', 'B', 'C'].map(geraet));
    let s = await verein([a as Geraet, b as Geraet, c as Geraet]);
    s = geraetSperren(s, 'x1', 'anna', 'C', TAG, wer);
    const roh = vereinsschluesselRoh();
    const v = await epocheVorbereiten(s, { verein: VEREIN, roh });
    return { s, v, roh, c: c as Geraet };
  }

  it('the epoch must be the next one and know every blocked device of that place', async () => {
    const { s, v } = await aufbau();
    const nach = schluesselObjekteAnlegen(s, v.objekte);
    const teile = aufzeichnen(s, nach);
    // applied again after itself: the head exists the same (the general rule makes it „gleich“)
    expect(schluesselTeileFehlt(nach, teile)).toBeUndefined();
    // a concurrent block came first in the server order: the change does not know it
    const spaeter = geraetSperren(s, 'x2', 'anna', 'B', TAG, wer);
    expect(schluesselTeileFehlt(spaeter, teile)).toMatch(/kennt nicht alle gesperrten/);
    // no epoch 1 yet, a head for epoch 2
    const zwei = teile.map((t) =>
      t.typ === 'anlegen' && t.objektId === epocheObjektId(1)
        ? { ...t, objektId: epocheObjektId(2), bezug: { ...t.bezug, epoche: '2' } }
        : t,
    );
    expect(schluesselTeileFehlt(s, zwei)).toMatch(/folgt nicht/);
  });

  it('no envelope for a device blocked at that place; envelopes only for the newest epoch', async () => {
    const { s, roh, c } = await aufbau();
    const fremd = await umschlagErzeugen(roh, {
      verein: VEREIN,
      epoche: 1,
      geraet: 'C',
      tauschSchluessel: c.punkt,
    });
    const v = await epocheVorbereiten(s, { verein: VEREIN, roh });
    const mitC = [
      ...v.objekte,
      { id: umschlagObjektId(1, 'C'), bezug: { epoche: '1', geraet: 'C', ...fremd } },
    ];
    expect(schluesselTeileFehlt(s, aufzeichnen(s, schluesselObjekteAnlegen(s, mitC)))).toMatch(
      /gesperrt oder nicht zugelassen/,
    );
    // an envelope for epoch 1 while epoch 1 does not exist (no head in the transaction)
    const nurUmschlag = v.objekte.filter((o) => o.id === umschlagObjektId(1, 'A'));
    expect(
      schluesselTeileFehlt(s, aufzeichnen(s, schluesselObjekteAnlegen(s, nurUmschlag))),
    ).toMatch(/nur für die neueste Epoche/);
  });

  it('nothing of a key epoch is ever changed; ids and kinds go together', async () => {
    const { s, v } = await aufbau();
    const nach = schluesselObjekteAnlegen(s, v.objekte);
    const geaendert = aendern(
      nach,
      'c1',
      epocheObjektId(1),
      'notiz',
      [{ wert: 'x', erfasstAm: AM, quelle: 'app' }],
      wer,
    );
    expect(schluesselTeileFehlt(nach, aufzeichnen(nach, geaendert))).toMatch(/nie geändert/);
    const falsch = objektAnlegen(s, 'schluessel:1', 'person');
    expect(schluesselTeileFehlt(s, aufzeichnen(s, falsch))).toMatch(/falsche Art/);
    const falscheId = objektAnlegen(s, 'p1', 'schluessel', { epoche: '1' });
    expect(schluesselTeileFehlt(s, aufzeichnen(s, falscheId))).toMatch(/falsche Kennung/);
  });

  it('a key change needs the write right of the page „Geräte“ (like blocking)', () => {
    expect(seiteVon('schluessel', undefined, epocheObjektId(1))).toEqual(
      seiteVon('geraet', 'status'),
    );
  });
});
