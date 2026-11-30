// #19: large transactions. The head stays small and signed; the content of the parts (and long lists of
// uniqueness keys and read preconditions) lies in content blocks that the head names by a check value.
import { describe, expect, it } from 'vitest';
import {
  VORGANG_GRENZEN,
  VorgangFehler,
  vorgangBlockEinsetzen,
  vorgangBlockLesen,
  vorgangBlockSchwaerzen,
  vorgangBlockText,
  vorgangEindeutig,
  vorgangErzeugen,
  vorgangFehlendeBloecke,
  vorgangKopfText,
  vorgangLesen,
  vorgangMitBloecken,
  vorgangPruefen,
  vorgangSchwaerzen,
  vorgangSignieren,
  vorgangTeile,
  vorgangText,
  vorgangVoraussetzungen,
  type TeilInhalt,
  type Vorgang,
  type VorgangEingabe,
} from '../../../src/logic/abgleich/vorgang';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { SIGNATUR_ALGO } from '../../../src/logic/echtheit/geraetecode';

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

const byteLaenge = (t: string) => new TextEncoder().encode(t).length;
const eintrag = (wert: string) => ({
  wert,
  erfasstAm: '2026-11-20T10:00:00',
  quelle: 'app' as const,
});
const viele = (n: number): TeilInhalt[] =>
  Array.from({ length: n }, (_, i): TeilInhalt => {
    return i % 2 === 0
      ? { typ: 'anlegen', objektId: `o${i}`, objektart: 'person', bezug: { n: String(i) } }
      : {
          typ: 'feld',
          objektId: `o${i - 1}`,
          feld: 'nachname',
          vorher: [],
          nachher: [eintrag(`Nachname-${i}-geheim`)],
        };
  });
const eingabe = (extra: Partial<VorgangEingabe> = {}): VorgangEingabe => ({
  verein: 'v-1',
  geraet: 'g-a',
  nr: 1,
  basis: 0,
  basisKette: '',
  benutzer: 'anna',
  seite: 'beitraege',
  art: 'aendern',
  atomar: true,
  geraetezeit: '2026-11-20T10:00:00',
  teile: viele(3000),
  ...extra,
});
const pruef = (k: { punkt: string }) => ({
  signaturSchluessel: k.punkt,
  geraet: 'g-a',
  letzteNr: 0,
});

async function gross(extra: Partial<VorgangEingabe> = {}) {
  const k = await schluessel();
  const v = await vorgangSignieren(await vorgangErzeugen(eingabe(extra)), k.signierer);
  return { k, v };
}
const bloeckeVon = (v: Vorgang) => (v.kopf.blocks ?? []).map((_, i) => vorgangBlockText(v, i));

describe('large transactions: form', () => {
  it('a small transaction stays embedded, exactly as before (no blocks in the head)', async () => {
    const v = await vorgangErzeugen(eingabe({ teile: viele(4) }));
    expect(v.kopf.blocks).toBeUndefined();
    expect(v.kopf.teile).toHaveLength(4);
    expect(v.teile).toHaveLength(4);
    expect(vorgangFehlendeBloecke(v)).toEqual([]);
    expect(vorgangLesen(vorgangText(v))).toEqual(v);
  });

  it('3000 parts become blocks of at most 200 KB; the head is small and holds no content', async () => {
    const { v } = await gross();
    expect(v.kopf.teile).toEqual([]);
    expect(v.teile).toEqual([]);
    const bloecke = v.kopf.blocks ?? [];
    expect(bloecke.length).toBeGreaterThan(2);
    expect(bloecke.reduce((s, b) => s + b.n, 0)).toBe(3000);
    for (const [i] of bloecke.entries())
      expect(byteLaenge(vorgangBlockText(v, i))).toBeLessThanOrEqual(VORGANG_GRENZEN.blockBytes);
    const kopf = vorgangKopfText(v);
    expect(byteLaenge(kopf)).toBeLessThan(VORGANG_GRENZEN.kopfBytes);
    expect(kopf).not.toContain('geheim');
    expect(vorgangTeile(v)).toHaveLength(3000);
    expect(vorgangTeile(v)[1]?.inhalt).toEqual(viele(3000)[1]);
  });

  it('long lists of uniqueness keys and read preconditions go into blocks, the head stays small', async () => {
    const eindeutig = Array.from({ length: 3000 }, (_, i) => `soll:zuordnung-${i}:2027-J`);
    const voraussetzungen = Array.from({ length: 3000 }, (_, i) => ({
      objektId: `zuordnung-${i}`,
      feld: 'zahlweise',
      pruef: 'a'.repeat(64),
    }));
    const { k, v } = await gross({ teile: viele(10), eindeutig, voraussetzungen });
    expect(v.kopf.eindeutig).toEqual([]);
    expect(v.kopf.voraussetzungen).toEqual([]);
    expect(byteLaenge(vorgangKopfText(v))).toBeLessThan(VORGANG_GRENZEN.kopfBytes);
    expect(vorgangEindeutig(v)).toEqual(eindeutig);
    expect(vorgangVoraussetzungen(v)).toEqual(voraussetzungen);
    expect((await vorgangPruefen(v, pruef(k))).ok).toBe(true);
    for (const [i] of (v.kopf.blocks ?? []).entries())
      expect(byteLaenge(vorgangBlockText(v, i))).toBeLessThanOrEqual(VORGANG_GRENZEN.blockBytes);
  });

  it('the whole text reads back identically (stored form)', async () => {
    const { v } = await gross({ teile: viele(1200) });
    expect(vorgangLesen(vorgangText(v))).toEqual(v);
  });

  it('is signed and checked: signature, group check values, every part', async () => {
    const { k, v } = await gross({ teile: viele(1200) });
    const r = await vorgangPruefen(v, pruef(k));
    expect(r.ok).toBe(true);
    expect(r.teile).toHaveLength(1200);
    expect(r.teile.every((t) => t === 'ok')).toBe(true);
    const k2 = await schluessel();
    expect((await vorgangPruefen(v, pruef(k2))).ok).toBe(false);
  });

  it('refuses what is beyond the limits', async () => {
    await expect(
      vorgangErzeugen(eingabe({ teile: viele(VORGANG_GRENZEN.teile + 1) })),
    ).rejects.toThrow(VorgangFehler);
    const riesig: TeilInhalt = {
      typ: 'anlegen',
      objektId: 'x',
      objektart: 'person',
      bezug: { a: 'y'.repeat(VORGANG_GRENZEN.blockBytes) },
    };
    await expect(vorgangErzeugen(eingabe({ teile: [riesig] }))).rejects.toThrow(VorgangFehler);
    // 50 parts of about 190 KB: over 8 MB in all
    const dick: TeilInhalt[] = Array.from({ length: 50 }, (_, i) => ({
      typ: 'anlegen',
      objektId: `d${i}`,
      objektart: 'person',
      bezug: { a: 'y'.repeat(190 * 1024) },
    }));
    await expect(vorgangErzeugen(eingabe({ teile: dick }))).rejects.toThrow(/8 MB|größer/);
  });
});

describe('large transactions: transport (head and blocks separate)', () => {
  it('head alone is incomplete; blocks in any order complete it; repeats are harmless', async () => {
    const { k, v } = await gross({ teile: viele(1500) });
    const texte = bloeckeVon(v);
    const nurKopf = vorgangLesen(vorgangKopfText(v));
    expect(nurKopf.kopf).toEqual(v.kopf);
    expect(nurKopf.signatur).toBe(v.signatur);
    expect(vorgangFehlendeBloecke(nurKopf)).toEqual(texte.map((_, i) => i));
    expect(() => vorgangText(nurKopf)).toThrow(VorgangFehler);

    let x = nurKopf;
    for (const i of [...texte.keys()].reverse()) {
      x = vorgangBlockEinsetzen(x, vorgangBlockLesen(texte[i] ?? ''));
      x = vorgangBlockEinsetzen(x, vorgangBlockLesen(texte[i] ?? '')); // twice
    }
    expect(vorgangFehlendeBloecke(x)).toEqual([]);
    expect(x).toEqual(v);
    expect((await vorgangPruefen(x, pruef(k))).ok).toBe(true);
    expect(vorgangMitBloecken(vorgangKopfText(v), texte)).toEqual(v);
  });

  it('a missing block is named and the check fails', async () => {
    const { k, v } = await gross({ teile: viele(1500) });
    const texte = bloeckeVon(v);
    const x = vorgangMitBloecken(vorgangKopfText(v), texte.slice(1));
    expect(vorgangFehlendeBloecke(x)).toEqual([0]);
    const r = await vorgangPruefen(x, pruef(k));
    expect(r.ok).toBe(false);
    expect(r.fehler.join()).toMatch(/Block 1 fehlt/);
  });

  it('a falsified block is found: content, check values, wrong place, wrong transaction', async () => {
    const { k, v } = await gross({ teile: viele(1500) });
    const texte = bloeckeVon(v);
    const nurKopf = vorgangLesen(vorgangKopfText(v));
    const einsetzen = (text: string) => vorgangBlockEinsetzen(nurKopf, vorgangBlockLesen(text));

    // changed content, check values untouched
    expect(() =>
      einsetzen((texte[0] ?? '').replace('Nachname-1-geheim', 'Nachname-1-FALSCH')),
    ).toThrow(VorgangFehler);
    // check value list changed
    const roh = JSON.parse(texte[0] ?? '') as { block: { teile: { pruef: string }[] } };
    const a = roh.block.teile[0];
    const b = roh.block.teile[1];
    if (a && b) [a.pruef, b.pruef] = [b.pruef, a.pruef];
    expect(() => einsetzen(JSON.stringify(roh))).toThrow(VorgangFehler);
    // a block from another place
    const anders = JSON.parse(texte[1] ?? '') as { i: number };
    anders.i = 0;
    expect(() => einsetzen(JSON.stringify(anders))).toThrow(VorgangFehler);
    // a block of another transaction
    const fremd = await gross({ nr: 2, teile: viele(1500) });
    expect(() => einsetzen(vorgangBlockText(fremd.v, 0))).toThrow(VorgangFehler);
    // a block of the right place but not the one named in the head
    expect(() => einsetzen(vorgangBlockText(fremd.v, 0).replace('g-a:2', 'g-a:1'))).toThrow(
      VorgangFehler,
    );

    // bypassing the insertion: the check still fails
    const kaputt: Vorgang = {
      ...v,
      bloecke: (v.bloecke ?? []).map((bl, i) =>
        i === 0 && bl
          ? {
              ...bl,
              teile: bl.teile.map((t, j) =>
                j === 1 && t.daten
                  ? {
                      ...t,
                      daten: {
                        ...t.daten,
                        inhalt: {
                          typ: 'feld' as const,
                          objektId: 'o0',
                          feld: 'nachname',
                          vorher: [],
                          nachher: [eintrag('Fremd')],
                        },
                      },
                    }
                  : t,
              ),
            }
          : bl,
      ),
    };
    const r = await vorgangPruefen(kaputt, pruef(k));
    expect(r.ok).toBe(false);
    expect(r.teile[1]).toBe('falsch');
  });

  it('a changed head breaks the signature', async () => {
    const { k, v } = await gross({ teile: viele(1500) });
    const kopf = { ...v.kopf, benutzer: 'mallory' };
    const r = await vorgangPruefen({ ...v, kopf }, pruef(k));
    expect(r.ok).toBe(false);
    expect(r.fehler.join()).toMatch(/Signatur/);
    // swapping two block entries in the head changes the signed text too
    const bl = [...(v.kopf.blocks ?? [])];
    bl.reverse();
    expect((await vorgangPruefen({ ...v, kopf: { ...v.kopf, blocks: bl } }, pruef(k))).ok).toBe(
      false,
    );
  });

  /* eslint-disable @typescript-eslint/no-explicit-any */
  it('strict reading: unknown keys and wrong shapes are refused', async () => {
    const { v } = await gross({ teile: viele(1500) });
    const kopf = JSON.parse(vorgangKopfText(v)) as Record<string, any>;
    for (const aendere of [
      (o: any) => (o.kopf.blocks[0].extra = 1),
      (o: any) => (o.kopf.blocks[0].i = 5),
      (o: any) => (o.kopf.blocks[0].pruef = 'x'),
      (o: any) => (o.kopf.teile = [{ i: 0, pruef: 'a'.repeat(64) }]),
      (o: any) => (o.kopf.eindeutig = ['a']),
      (o: any) => (o.kopf.blocks = []),
      (o: any) =>
        (o.kopf.blocks = Array.from({ length: 65 }, (_, i) => ({
          i,
          n: 1,
          pruef: 'a'.repeat(64),
        }))),
    ]) {
      const kopie = structuredClone(kopf);
      aendere(kopie);
      expect(() => vorgangLesen(JSON.stringify(kopie))).toThrow(VorgangFehler);
    }
    const bl = JSON.parse(vorgangBlockText(v, 0)) as Record<string, any>;
    for (const aendere of [
      (o: any) => (o.extra = 1),
      (o: any) => (o.format = 'x'),
      (o: any) => (o.block.teile[0].extra = 1),
      (o: any) => (o.block.teile[0].salz = 'kurz'),
      (o: any) => delete o.block.teile[0].pruef,
    ]) {
      const kopie = structuredClone(bl);
      aendere(kopie);
      expect(() => vorgangBlockLesen(JSON.stringify(kopie))).toThrow(VorgangFehler);
    }
  });
});

describe('large transactions: redaction', () => {
  it('parts redacted inside a block: content and salt gone, check values stay, signature valid', async () => {
    const { k, v } = await gross({ teile: viele(1500) });
    const s = vorgangSchwaerzen(v, [1, 3, 5]);
    expect(vorgangTeile(s)[1]).toBeNull();
    expect(vorgangTeile(s)[0]).not.toBeNull();
    const text = vorgangText(s);
    expect(text).not.toContain('Nachname-1-geheim');
    expect(text).not.toContain('Nachname-3-geheim');
    expect(text).toContain('Nachname-7-geheim');
    const r = await vorgangPruefen(vorgangLesen(text), pruef(k));
    expect(r.ok).toBe(true);
    expect(r.teile[1]).toBe('geschwaerzt');
    expect(r.teile[2]).toBe('ok');
    expect(() => vorgangSchwaerzen(v, [1500])).toThrow(VorgangFehler);
  });

  it('a block redacted whole is replaced by a marker with its check value; the rest still checks', async () => {
    const { k, v } = await gross({ teile: viele(1500) });
    const s = vorgangBlockSchwaerzen(v, [0]);
    const marke = vorgangBlockText(s, 0);
    expect(byteLaenge(marke)).toBeLessThan(400);
    expect(marke).not.toContain('geheim');
    expect(vorgangBlockLesen(marke).block).toBeNull();
    const r = await vorgangPruefen(vorgangLesen(vorgangText(s)), pruef(k));
    expect(r.ok).toBe(true);
    expect(r.teile[0]).toBe('geschwaerzt');
    // the marker fits the head's check value, a marker for the wrong block does not
    const nurKopf = vorgangLesen(vorgangKopfText(v));
    const x = vorgangBlockEinsetzen(nurKopf, vorgangBlockLesen(marke));
    expect(vorgangFehlendeBloecke(x)).not.toContain(0);
    const falsch = JSON.parse(marke) as { pruef: string };
    falsch.pruef = 'b'.repeat(64);
    expect(() => vorgangBlockEinsetzen(nurKopf, vorgangBlockLesen(JSON.stringify(falsch)))).toThrow(
      VorgangFehler,
    );
  });

  it('redacting every part of a block collapses it to the marker', async () => {
    const { v } = await gross({ teile: viele(1500) });
    const n = v.kopf.blocks?.[0]?.n ?? 0;
    const s = vorgangSchwaerzen(
      v,
      Array.from({ length: n }, (_, i) => i),
    );
    expect(s.bloecke?.[0]).toBeNull();
  });
});
