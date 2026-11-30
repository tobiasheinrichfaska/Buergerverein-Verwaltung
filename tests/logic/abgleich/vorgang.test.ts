import { describe, expect, it } from 'vitest';
import { kanonisch as kanonischAusstausch } from '../../../src/logic/abgleich/austausch';
import {
  AUSGANG_ARTEN,
  VORGANG_GRENZEN,
  VorgangFehler,
  vorgangErzeugen,
  vorgangKennung,
  vorgangLesen,
  vorgangPruefen,
  vorgangSchwaerzen,
  vorgangSignieren,
  vorgangText,
  type Ausgang,
  type TeilInhalt,
  type Vorgang,
  type VorgangEingabe,
} from '../../../src/logic/abgleich/vorgang';
import { aufzeichnen, vorgangAufzeichnen } from '../../../src/logic/abgleich/aufzeichnen';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { SIGNATUR_ALGO } from '../../../src/logic/echtheit/geraetecode';
import {
  aendern,
  objektAnlegen,
  vorschlagBestaetigen,
  vorschlagEinreichen,
  vorschlagVerwerfen,
} from '../../../src/logic/modell/bestand';
import { neuerWertAb } from '../../../src/logic/modell/bearbeiten';
import { gleich } from '../../../src/logic/modell/eintraege';
import { kanonisch } from '../../../src/logic/modell/kanonisch';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { personenZusammenfuehren } from '../../../src/logic/modell/zusammenfuehren';
import { LEERER_BESTAND, type Bestand, type Feld } from '../../../src/logic/modell/typen';

async function schluessel() {
  const paar = await crypto.subtle.generateKey(SIGNATUR_ALGO, false, ['sign', 'verify']);
  const punkt = base64url(new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey)));
  const signierer = {
    signieren: async (bytes: Uint8Array) =>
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
  return { punkt, signierer };
}

const eintrag = (wert: string) => ({
  wert,
  erfasstAm: '2026-11-20T10:00:00',
  quelle: 'app' as const,
});
const teile: TeilInhalt[] = [
  { typ: 'anlegen', objektId: 'p1', objektart: 'person', bezug: {} },
  { typ: 'feld', objektId: 'p1', feld: 'nachname', vorher: [], nachher: [eintrag('Muster')] },
];
const eingabe = (extra: Partial<VorgangEingabe> = {}): VorgangEingabe => ({
  verein: 'v-1',
  geraet: 'g-a',
  nr: 1,
  basis: 0,
  basisKette: '',
  benutzer: 'anna',
  seite: 'mitglieder',
  art: 'aendern',
  geraetezeit: '2026-11-20T10:00:00',
  teile,
  ...extra,
});
const fest = (n: number) => new Uint8Array(n).fill(7);

async function signiert(e: Partial<VorgangEingabe> = {}) {
  const k = await schluessel();
  const v = await vorgangSignieren(await vorgangErzeugen(eingabe(e)), k.signierer);
  return { k, v };
}

describe('Vorgang: round trip', () => {
  it('create, sign, write, read, check', async () => {
    const { k, v } = await signiert();
    expect(vorgangKennung(v.kopf)).toBe('g-a:1');
    const gelesen = vorgangLesen(vorgangText(v));
    expect(gelesen).toEqual(v);
    const r = await vorgangPruefen(gelesen, {
      signaturSchluessel: k.punkt,
      geraet: 'g-a',
      letzteNr: 0,
    });
    expect(r).toEqual({ ok: true, fehler: [], teile: ['ok', 'ok'] });
  });
  it('values are not in the signed part: only salted check values', async () => {
    const { v } = await signiert();
    expect(JSON.stringify(v.kopf)).not.toContain('Muster');
    expect(v.kopf.teile.map((t) => t.pruef)).toHaveLength(2);
  });
  it('the same part gets different check values (random salt)', async () => {
    const a = await vorgangErzeugen(eingabe());
    const b = await vorgangErzeugen(eingabe());
    expect(a.kopf.teile[0]?.pruef).not.toBe(b.kopf.teile[0]?.pruef);
  });
  it('a fixed random source makes it reproducible', async () => {
    const a = await vorgangErzeugen(eingabe(), fest);
    const b = await vorgangErzeugen(eingabe(), fest);
    expect(a).toEqual(b);
  });
  it('signing again replaces the signature', async () => {
    const { k, v } = await signiert();
    const nochmal = await vorgangSignieren(v, k.signierer);
    expect(nochmal.signatur).toBeDefined();
  });
});

describe('Vorgang: every forgery is found', () => {
  const pruefen = async (v: Vorgang, k: { punkt: string }, opt = {}) =>
    vorgangPruefen(v, { signaturSchluessel: k.punkt, geraet: 'g-a', letzteNr: 0, ...opt });

  it('changed head', async () => {
    const { k, v } = await signiert();
    const r = await pruefen({ ...v, kopf: { ...v.kopf, benutzer: 'mallory' } }, k);
    expect(r.ok).toBe(false);
    expect(r.fehler.join()).toMatch(/Signatur/);
  });
  it('changed part content', async () => {
    const { k, v } = await signiert();
    const teil = v.teile[1];
    if (!teil) throw new Error('x');
    const falsch = {
      ...teil,
      inhalt: { ...teil.inhalt, nachher: [eintrag('Anders')] },
    } as typeof teil;
    const r = await pruefen({ ...v, teile: [v.teile[0] ?? null, falsch] }, k);
    expect(r.ok).toBe(false);
    expect(r.teile).toEqual(['ok', 'falsch']);
  });
  it('changed salt', async () => {
    const { k, v } = await signiert();
    const teil = v.teile[0];
    if (!teil) throw new Error('x');
    const r = await pruefen(
      { ...v, teile: [{ ...teil, salz: 'AAAAAAAAAAAAAAAAAAAAAA' }, v.teile[1] ?? null] },
      k,
    );
    expect(r.ok).toBe(false);
    expect(r.teile[0]).toBe('falsch');
  });
  it('changed signature', async () => {
    const { k, v } = await signiert();
    const sig = v.signatur ?? '';
    const r = await pruefen({ ...v, signatur: (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1) }, k);
    expect(r.ok).toBe(false);
  });
  it('missing signature', async () => {
    const k = await schluessel();
    const v = await vorgangErzeugen(eingabe());
    expect((await pruefen(v, k)).ok).toBe(false);
  });
  it('wrong number (gap, repeat)', async () => {
    const { k, v } = await signiert({ nr: 3 });
    expect((await pruefen(v, k, { letzteNr: 1 })).fehler.join()).toMatch(/Nummer/);
    expect((await pruefen(v, k, { letzteNr: 3 })).ok).toBe(false);
    expect((await pruefen(v, k, { letzteNr: 2 })).ok).toBe(true);
  });
  it('signed by another device key', async () => {
    const { v } = await signiert();
    const fremd = await schluessel();
    expect((await pruefen(v, fremd)).ok).toBe(false);
  });
  it('named device differs from the expected one', async () => {
    const { k, v } = await signiert();
    const r = await pruefen(v, k, { geraet: 'g-b' });
    expect(r.ok).toBe(false);
    expect(r.fehler.join()).toMatch(/Gerät/);
  });
  it('a part dropped from head and body together breaks the signature', async () => {
    const { k, v } = await signiert();
    const kurz: Vorgang = {
      ...v,
      kopf: { ...v.kopf, teile: v.kopf.teile.slice(0, 1) },
      teile: v.teile.slice(0, 1),
    };
    expect((await pruefen(kurz, k)).ok).toBe(false);
  });
  it('body and head disagree in length', async () => {
    const { k, v } = await signiert();
    expect((await pruefen({ ...v, teile: v.teile.slice(0, 1) }, k)).ok).toBe(false);
  });
});

describe('Vorgang: redaction preparation', () => {
  it('content and salt are gone, the signature stays valid, the part reports „geschwaerzt“', async () => {
    const { k, v } = await signiert();
    const s = vorgangSchwaerzen(v, [1]);
    expect(s.teile[1]).toBeNull();
    expect(vorgangText(s)).not.toContain('Muster');
    expect(s.kopf).toEqual(v.kopf);
    const r = await vorgangPruefen(vorgangLesen(vorgangText(s)), {
      signaturSchluessel: k.punkt,
      geraet: 'g-a',
    });
    expect(r).toEqual({ ok: true, fehler: [], teile: ['ok', 'geschwaerzt'] });
  });
  it('rejects an index that does not exist', async () => {
    const { v } = await signiert();
    expect(() => vorgangSchwaerzen(v, [5])).toThrow(VorgangFehler);
  });
});

describe('Vorgang: strict reading', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const roh = async () => JSON.parse(vorgangText((await signiert()).v)) as Record<string, any>;
  const lesen = (o: unknown) => vorgangLesen(JSON.stringify(o));

  it('refuses text that is not JSON', () => {
    expect(() => vorgangLesen('{')).toThrow(VorgangFehler);
  });
  it('unknown keys at every level', async () => {
    for (const aendere of [
      (o: any) => (o.extra = 1),
      (o: any) => (o.kopf.extra = 1),
      (o: any) => (o.kopf.teile[0].extra = 1),
      (o: any) => (o.teile[0].extra = 1),
      (o: any) => (o.teile[0].inhalt.extra = 1),
      (o: any) =>
        (o.teile[1].inhalt.vorher = [{ wert: 'x', erfasstAm: 'a', quelle: 'app', extra: 1 }]),
    ]) {
      const o = await roh();
      aendere(o);
      expect(() => lesen(o)).toThrow(VorgangFehler);
    }
  });
  it('wrong types and unknown kinds', async () => {
    for (const aendere of [
      (o: any) => (o.format = 'bv-vorgang:2'),
      (o: any) => (o.kopf.v = 2),
      (o: any) => (o.kopf.nr = '1'),
      (o: any) => (o.kopf.nr = 0),
      (o: any) => (o.kopf.nr = 1.5),
      (o: any) => (o.kopf.art = 'loeschen'),
      (o: any) => (o.kopf.atomar = 'ja'),
      (o: any) => (o.kopf.geraet = 'a b'),
      (o: any) => (o.kopf.eindeutig = 'x'),
      (o: any) => (o.kopf.voraussetzungen = [{ objektId: 'a', feld: 'b', pruef: 'zz' }]),
      (o: any) => (o.teile[0].inhalt.typ = 'loeschen'),
      (o: any) => (o.teile[0].inhalt.objektart = 'unbekannt'),
      (o: any) => (o.teile[0].inhalt.bezug = { a: 1 }),
      (o: any) => (o.teile[1].inhalt.nachher = 'x'),
      (o: any) => (o.teile[0].salz = 'kurz'),
      (o: any) => (o.signatur = 'x'),
    ]) {
      const o = await roh();
      aendere(o);
      expect(() => lesen(o)).toThrow(VorgangFehler);
    }
  });
  it('limits: more than 500 parts', async () => {
    const o = await roh();
    o.kopf.teile = Array.from({ length: 501 }, (_, i) => ({ i, pruef: 'a'.repeat(64) }));
    o.teile = Array.from({ length: 501 }, () => null);
    expect(() => lesen(o)).toThrow(/Teile/);
  });
  it('limits: more than 200 entries in a list', async () => {
    const o = await roh();
    o.teile[1].inhalt.nachher = Array.from({ length: 201 }, () => eintrag('x'));
    expect(() => lesen(o)).toThrow(/200/);
  });
  it('limits: size 256 KB on reading', async () => {
    const o = await roh();
    o.teile[0].inhalt.bezug = { a: 'y'.repeat(VORGANG_GRENZEN.bytes) };
    expect(() => lesen(o)).toThrow(VorgangFehler);
  });
  it('limits: creating refuses a too large part, too many parts, too long lists', async () => {
    const gross: TeilInhalt = {
      typ: 'anlegen',
      objektId: 'x',
      objektart: 'person',
      bezug: { a: 'y'.repeat(300_000) },
    };
    await expect(vorgangErzeugen(eingabe({ teile: [gross] }))).rejects.toThrow(/größer/);
    const viele = Array.from({ length: VORGANG_GRENZEN.teile + 1 }, (_, i): TeilInhalt => ({
      typ: 'anlegen',
      objektId: `o${i}`,
      objektart: 'person',
      bezug: {},
    }));
    await expect(vorgangErzeugen(eingabe({ teile: viele }))).rejects.toThrow(/Teile/);
    const lang = Array.from({ length: 201 }, () => eintrag('x'));
    await expect(
      vorgangErzeugen(
        eingabe({ teile: [{ typ: 'feld', objektId: 'p', feld: 'f', vorher: [], nachher: lang }] }),
      ),
    ).rejects.toThrow(/200/);
  });
  it('the example is small', async () => {
    const { v } = await signiert();
    expect(new TextEncoder().encode(vorgangText(v)).length).toBeLessThan(2000);
  });
});

describe('Ausgang type', () => {
  it('names the six outcomes', () => {
    const beispiele: Ausgang[] = [
      { art: 'gesendet', eingang: 12 },
      { art: 'uebernommen' },
      { art: 'gleich' },
      { art: 'vorschlag' },
      { art: 'abgelehnt', grund: 'ohne Recht' },
      { art: 'nummer-neu', alt: '0124', neu: '0125' },
    ];
    expect(beispiele.map((a) => a.art)).toEqual([...AUSGANG_ARTEN]);
  });
});

describe('canonical comparison', () => {
  it('kanonisch is shared with the exchange file', () => {
    expect(kanonischAusstausch).toBe(kanonisch);
  });
  it('entries with another key order are equal', () => {
    const a: Feld = [{ wert: 'x', gueltigAb: '2026-01-01', erfasstAm: 't', quelle: 'app' }];
    const b: Feld = [{ quelle: 'app', erfasstAm: 't', gueltigAb: '2026-01-01', wert: 'x' }];
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    expect(gleich(a, b)).toBe(true);
  });
  it('different content or order of the list differs', () => {
    const e = (w: string): Feld[number] => ({ wert: w, erfasstAm: 't', quelle: 'app' });
    expect(gleich([e('a')], [e('b')])).toBe(false);
    expect(gleich([e('a'), e('b')], [e('b'), e('a')])).toBe(false);
    const mitUndefined = { ...e('a'), gueltigAb: undefined } as unknown as Feld[number];
    expect(gleich([mitUndefined], [e('a')])).toBe(true);
  });
});

// ---- recording from the real functions -----------------------------------------------------------

const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'g-a' };
let zaehl = 0;
const neu = () => `k${++zaehl}`;

/** Replays parts onto a stock: the property Z2 will rely on. */
function nachspielen(b: Bestand, t: readonly TeilInhalt[]): Bestand {
  const objekte = new Map(b.objekte);
  for (const x of t) {
    if (x.typ === 'anlegen')
      objekte.set(x.objektId, { id: x.objektId, art: x.objektart, bezug: x.bezug, felder: {} });
    else if (x.typ === 'feld') {
      const o = objekte.get(x.objektId);
      if (!o) throw new Error(`Objekt ${x.objektId} fehlt`);
      objekte.set(x.objektId, { ...o, felder: { ...o.felder, [x.feld]: x.nachher } });
    }
  }
  return { objekte, protokoll: [] };
}
const sortiert = (b: Bestand) => [...b.objekte.entries()].sort(([x], [y]) => x.localeCompare(y));
const gleicheObjekte = (a: Bestand, b: Bestand) =>
  kanonisch(sortiert(a)) === kanonisch(sortiert(b));

describe('recording: aufzeichnen(b0, b1)', () => {
  it('mitgliedAnlegen: objects created and fields, replay gives the same stock', () => {
    const b0 = LEERER_BESTAND;
    const r = mitgliedAnlegen(
      b0,
      neu,
      {
        nachname: 'Muster',
        vorname: 'Max',
        eintritt: '2026-11-01',
        anschrift: { strasse: 'Weg 1' },
      },
      wer,
    );
    const t = aufzeichnen(b0, r.bestand);
    const anlegen = t.filter((x) => x.typ === 'anlegen');
    expect(anlegen.map((x) => x.objektart)).toEqual(
      [...r.bestand.objekte.values()].map((o) => o.art),
    );
    expect(anlegen.map((x) => x.objektId)).toContain(r.personId);
    expect(anlegen.map((x) => x.objektId)).toContain(r.mitgliedschaftId);
    expect(t.filter((x) => x.typ === 'feld')).toHaveLength(r.bestand.protokoll.length);
    // creations come first, so every field part refers to an object that exists
    expect(t.slice(0, anlegen.length).every((x) => x.typ === 'anlegen')).toBe(true);
    expect(gleicheObjekte(nachspielen(b0, t), r.bestand)).toBe(true);
  });
  it('neuerWertAb through aendern: one field part with the whole list before and after', () => {
    let b0 = objektAnlegen(LEERER_BESTAND, 'p1', 'person');
    b0 = aendern(b0, 'c1', 'p1', 'nachname', [eintrag('Alt')], wer);
    const vorher = b0.objekte.get('p1')?.felder.nachname ?? [];
    const nachher = neuerWertAb(vorher, 'Neu', '2026-12-01', { am: wer.am, von: 'anna' });
    const b1 = aendern(b0, 'c2', 'p1', 'nachname', nachher, wer);
    expect(aufzeichnen(b0, b1)).toEqual([
      { typ: 'feld', objektId: 'p1', feld: 'nachname', vorher, nachher },
    ]);
  });
  it('personenZusammenfuehren: atomic bundle replays to the same stock', () => {
    let b = LEERER_BESTAND;
    for (const id of ['p1', 'p2']) {
      b = objektAnlegen(b, id, 'person');
      b = aendern(b, `n${id}`, id, 'nachname', [eintrag(id)], wer);
      b = objektAnlegen(b, `a${id}`, 'anschrift', { personId: id, art: 'wohnort' });
      b = aendern(b, `s${id}`, `a${id}`, 'strasse', [eintrag('Weg')], wer);
    }
    const z = personenZusammenfuehren(b, neu, 'p1', 'p2', wer);
    const t = aufzeichnen(b, z.bestand);
    expect(
      t.some((x) => x.typ === 'feld' && x.objektId === 'p2' && x.feld === 'zusammengefuehrtMit'),
    ).toBe(true);
    expect(t.some((x) => x.typ === 'anlegen' && x.objektart === 'anschrift')).toBe(true);
    expect(gleicheObjekte(nachspielen(b, t), z.bestand)).toBe(true);
  });
  it('nothing changed: no parts', () => {
    expect(aufzeichnen(LEERER_BESTAND, LEERER_BESTAND)).toEqual([]);
  });
  it('refuses when b1 does not continue b0', () => {
    const b0 = aendern(
      objektAnlegen(LEERER_BESTAND, 'p', 'person'),
      'c1',
      'p',
      'f',
      [eintrag('x')],
      wer,
    );
    const anders = aendern(
      objektAnlegen(LEERER_BESTAND, 'p', 'person'),
      'c9',
      'p',
      'f',
      [eintrag('x')],
      wer,
    );
    expect(() => aufzeichnen(b0, anders)).toThrow(VorgangFehler);
    expect(() => aufzeichnen(b0, LEERER_BESTAND)).toThrow(VorgangFehler);
  });
  it('proposals are no parts; decisions are reported', () => {
    let b0 = objektAnlegen(LEERER_BESTAND, 'p', 'person');
    b0 = aendern(b0, 'c1', 'p', 'f', [eintrag('x')], wer);
    const b1 = vorschlagEinreichen(b0, 'v1', 'p', 'f', [eintrag('x')], [eintrag('y')], wer);
    const e = vorgangAufzeichnen(b0, () => b1);
    expect(e.teile).toEqual([]);
    expect(e.vorschlaege).toEqual(['v1']);
    const b2 = vorschlagBestaetigen(b1, 'v1', 'c2', wer);
    const f = vorgangAufzeichnen(b1, () => b2);
    expect(f.teile).toHaveLength(1);
    expect(f.bezugVorschlag).toBe('v1');
    expect(f.entscheidungen).toEqual([{ vorschlagId: 'v1', status: 'uebernommen' }]);
    const b3 = vorschlagVerwerfen(b1, 'v1', wer);
    const g = vorgangAufzeichnen(b1, () => b3);
    expect(g.teile).toEqual([]);
    expect(g.entscheidungen).toEqual([{ vorschlagId: 'v1', status: 'verworfen' }]);
  });
  it('vorgangAufzeichnen takes an action that returns {bestand}; the parts make a vorgang', async () => {
    const r = vorgangAufzeichnen(LEERER_BESTAND, (b) =>
      mitgliedAnlegen(b, neu, { nachname: 'Neu', eintritt: '2026-11-01' }, wer),
    );
    expect(r.ergebnis.personId).toBeTruthy();
    expect(r.bestand).toBe(r.ergebnis.bestand);
    const v = await vorgangErzeugen(eingabe({ teile: r.teile, atomar: true }));
    expect(v.teile).toHaveLength(r.teile.length);
  });
});
