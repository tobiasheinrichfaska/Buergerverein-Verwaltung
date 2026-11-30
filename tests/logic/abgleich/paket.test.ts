// The package of the exchange server (`paket.ts`): sealing is deterministic (a repeated upload meets „same
// block, same number“), only the club key opens it, a changed byte is refused, the id of a block is the
// SHA-256 of its bytes, the signature belongs to the sending device, the envelope is read strictly.
import { describe, expect, it } from 'vitest';
import {
  PaketFehler,
  blockOeffnen,
  dokumentKennung,
  paketErzeugen,
  paketOeffnen,
  paketSignaturPruefen,
  vereinsschluesselAus,
  vereinsschluesselRoh,
} from '../../../src/logic/abgleich/paket';
import {
  vorgangBlockEinsetzen,
  vorgangLesen,
  vorgangSignieren,
  vorgangErzeugen,
  type TeilInhalt,
} from '../../../src/logic/abgleich/vorgang';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { geraetBauen, zlibPacker } from './vollstandHilfen';

const fest = (n: number) => new Uint8Array(n).fill(3);
const eintrag = (w: string) => ({
  wert: w,
  erfasstAm: '2026-11-21T10:00:00',
  quelle: 'app' as const,
});

async function vorgangMit(teileAnzahl: number, g: Awaited<ReturnType<typeof geraetBauen>>) {
  const teile: TeilInhalt[] = [];
  for (let i = 0; i < teileAnzahl; i++) {
    teile.push({ typ: 'anlegen', objektId: `p${i}`, objektart: 'person', bezug: {} });
    teile.push({
      typ: 'feld',
      objektId: `p${i}`,
      feld: 'nachname',
      vorher: [],
      nachher: [eintrag(`Name${i}`.repeat(10))],
    });
  }
  return vorgangSignieren(
    await vorgangErzeugen(
      {
        verein: 'v-1',
        geraet: g.kennung,
        nr: 1,
        basis: 0,
        basisKette: '',
        benutzer: 'anna',
        seite: 'mitglieder',
        art: 'aendern',
        atomar: true,
        geraetezeit: '2026-11-21T10:00:00',
        teile,
      },
      fest,
    ),
    g.signierer,
  );
}

describe('package, blocks and club key', () => {
  it('a large transaction gives block documents and a small package; the same transaction gives the same bytes', async () => {
    const g = await geraetBauen('A');
    const schluessel = await vereinsschluesselAus(vereinsschluesselRoh());
    const v = await vorgangMit(1500, g);
    expect(v.kopf.blocks?.length).toBeGreaterThan(1);
    const opt = { verein: 'v-1', schluessel, packer: zlibPacker, signierer: g.signierer };
    const p1 = await paketErzeugen(v, opt);
    const p2 = await paketErzeugen(v, opt);
    expect(p1.bloecke.length).toBe(v.kopf.blocks?.length);
    expect(p1.bytes.length).toBeLessThan(10_000);
    expect(dokumentKennung(p1.bytes)).toBe(dokumentKennung(p2.bytes));
    expect(p1.bloecke.map((b) => b.kennung)).toEqual(p2.bloecke.map((b) => b.kennung));
    // open: head from the package, blocks from the documents, in any order
    const inhalt = await paketOeffnen(p1.bytes, { verein: 'v-1', schluessel, packer: zlibPacker });
    let x = vorgangLesen(inhalt.kopfText);
    expect(x.bloecke).toBeUndefined();
    for (const [i, kennung] of [...inhalt.bloecke.entries()].reverse()) {
      const b = p1.bloecke[i];
      expect(b?.kennung).toBe(kennung);
      x = vorgangBlockEinsetzen(
        x,
        await blockOeffnen(b?.bytes ?? new Uint8Array(), kennung, {
          verein: 'v-1',
          schluessel,
          packer: zlibPacker,
        }),
      );
    }
    expect(x.bloecke?.every((b) => b !== undefined)).toBe(true);
  });

  it('a small transaction is the package alone (no documents)', async () => {
    const g = await geraetBauen('A');
    const schluessel = await vereinsschluesselAus(vereinsschluesselRoh());
    const p = await paketErzeugen(await vorgangMit(3, g), {
      verein: 'v-1',
      schluessel,
      packer: zlibPacker,
      signierer: g.signierer,
    });
    expect(p.bloecke).toHaveLength(0);
    const i = await paketOeffnen(p.bytes, { verein: 'v-1', schluessel, packer: zlibPacker });
    expect(vorgangLesen(i.kopfText).teile).toHaveLength(6);
  });

  it('only the club key and the right club open it; a changed byte is refused', async () => {
    const g = await geraetBauen('A');
    const schluessel = await vereinsschluesselAus(vereinsschluesselRoh());
    const fremd = await vereinsschluesselAus(vereinsschluesselRoh());
    const p = await paketErzeugen(await vorgangMit(1500, g), {
      verein: 'v-1',
      schluessel,
      packer: zlibPacker,
      signierer: g.signierer,
    });
    const o = { packer: zlibPacker };
    await expect(paketOeffnen(p.bytes, { ...o, verein: 'v-1', schluessel: fremd })).rejects.toThrow(
      PaketFehler,
    );
    await expect(paketOeffnen(p.bytes, { ...o, verein: 'v-2', schluessel })).rejects.toThrow(
      PaketFehler,
    );
    const kaputt = new Uint8Array(p.bytes);
    kaputt[40] = (kaputt[40] ?? 0) ^ 1;
    await expect(paketOeffnen(kaputt, { ...o, verein: 'v-1', schluessel })).rejects.toThrow(
      PaketFehler,
    );
    // a block under another id, or changed, or opened as a package
    const b0 = p.bloecke[0];
    await expect(
      blockOeffnen(b0?.bytes ?? new Uint8Array(), 'f'.repeat(64), {
        ...o,
        verein: 'v-1',
        schluessel,
      }),
    ).rejects.toThrow(/Kennung/);
    await expect(
      paketOeffnen(b0?.bytes ?? new Uint8Array(), { ...o, verein: 'v-1', schluessel }),
    ).rejects.toThrow(PaketFehler);
  });

  it('the package signature belongs to the sending device', async () => {
    const g = await geraetBauen('A');
    const h = await geraetBauen('B');
    const schluessel = await vereinsschluesselAus(vereinsschluesselRoh());
    const p = await paketErzeugen(await vorgangMit(3, g), {
      verein: 'v-1',
      schluessel,
      packer: zlibPacker,
      signierer: g.signierer,
    });
    const punkt = async (k: CryptoKey) =>
      base64url(new Uint8Array(await crypto.subtle.exportKey('raw', k)));
    expect(
      await paketSignaturPruefen(p.bytes, p.signatur, await punkt(g.paare.signieren.publicKey)),
    ).toBe(true);
    expect(
      await paketSignaturPruefen(p.bytes, p.signatur, await punkt(h.paare.signieren.publicKey)),
    ).toBe(false);
    const anders = new Uint8Array(p.bytes);
    anders[20] = (anders[20] ?? 0) ^ 1;
    expect(
      await paketSignaturPruefen(anders, p.signatur, await punkt(g.paare.signieren.publicKey)),
    ).toBe(false);
    expect(await paketSignaturPruefen(p.bytes, p.signatur, 'kein-punkt')).toBe(false);
  });

  it('an unsigned transaction is not packed', async () => {
    const g = await geraetBauen('A');
    const schluessel = await vereinsschluesselAus(vereinsschluesselRoh());
    const v = await vorgangMit(3, g);
    const ohne = { kopf: v.kopf, teile: v.teile };
    await expect(
      paketErzeugen(ohne, {
        verein: 'v-1',
        schluessel,
        packer: zlibPacker,
        signierer: g.signierer,
      }),
    ).rejects.toThrow(/nicht unterschrieben/);
  });

  it('the club key must have 32 bytes', async () => {
    await expect(vereinsschluesselAus(new Uint8Array(16))).rejects.toThrow(PaketFehler);
  });
});
