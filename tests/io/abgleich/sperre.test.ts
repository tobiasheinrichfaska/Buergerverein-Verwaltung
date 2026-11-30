// The sync machine under the write lock regime (F′): packages and full states go only with the lock's mark;
// without it they wait in the outbox; a refusal for want of the lock is not a failure of the round.
import { describe, expect, it } from 'vitest';
import type { SperrZugang } from '../../../src/io/abgleich/sperrzugang';
import { ServerFehler } from '../../../src/io/server/client';
import type { FehlerArt } from '../../../src/logic/server/protokoll';
import { fakeServer, geraetBauen, geraetId } from './hilfen';

const MARKE = 'ab'.repeat(16);

function aufbau(regime: boolean) {
  const server = fakeServer();
  const z = {
    regime,
    marke: undefined as string | undefined,
    abgelehnt: [] as FehlerArt[],
    gesendetMit: [] as (string | undefined)[],
    verweigern: undefined as FehlerArt | undefined,
    vollstandMit: [] as { bisNr?: number; marke?: string }[],
  };
  const sperre: SperrZugang = {
    aktiv: () => z.regime,
    marke: () => z.marke,
    abgelehnt: (a) => z.abgelehnt.push(a),
  };
  const echt = server.fuer(geraetId(1));
  const geraet = geraetBauen(server, 1, 'anna', {
    sperre: () => sperre,
    server: {
      ...echt,
      paketeSenden: async (block, sig, marke) => {
        z.gesendetMit.push(marke);
        if (z.verweigern) throw new ServerFehler(z.verweigern, 'abgelehnt', 423);
        return echt.paketeSenden(block, sig, marke);
      },
      vollstandLegen: async (id, bytes, bisNr, marke) => {
        z.vollstandMit.push({
          ...(bisNr !== undefined ? { bisNr } : {}),
          ...(marke !== undefined ? { marke } : {}),
        });
        return (await echt.vollstandLegen?.(id, bytes)) as never;
      },
    },
  });
  return { server, z, geraet };
}

describe('Maschine unter der Schreibsperre', () => {
  it('without the regime nothing changes: sent without a mark', async () => {
    const { server, z, geraet } = aufbau(false);
    const g = await geraet;
    await g.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
    await g.maschine.abgleichen();
    expect(server.pakete.length).toBeGreaterThan(0);
    expect(new Set(z.gesendetMit)).toEqual(new Set([undefined]));
  });

  it('with the regime and no lock nothing is sent; the package waits in the outbox', async () => {
    const { server, z, geraet } = aufbau(true);
    const g = await geraet;
    await g.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
    const r = await g.maschine.abgleichen();
    expect(r.art).toBe('ok');
    expect(server.pakete).toHaveLength(0);
    expect(z.gesendetMit).toHaveLength(0);
    expect((await g.maschine.status()).ausstehend).toBeGreaterThan(0);
    // the lock comes: now it goes, with the mark
    z.marke = MARKE;
    await g.maschine.abgleichen();
    expect(server.pakete.length).toBeGreaterThan(0);
    expect(new Set(z.gesendetMit)).toEqual(new Set([MARKE]));
  });

  it('a refusal for want of the lock stops the upload quietly and tells the lock service', async () => {
    const { server, z, geraet } = aufbau(true);
    const g = await geraet;
    await g.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
    z.marke = MARKE;
    z.verweigern = 'sperre-verloren';
    const r = await g.maschine.abgleichen();
    expect(r.art).toBe('ok');
    expect(z.abgelehnt).toEqual(['sperre-verloren']);
    expect(server.pakete).toHaveLength(0);
    // nothing is lost: with the lock held again the same package goes up
    z.verweigern = undefined;
    await g.maschine.abgleichen();
    expect(server.pakete.length).toBeGreaterThan(0);
  });

  it('a full state goes with the head it covers and the mark', async () => {
    const { z, geraet } = aufbau(true);
    const g = await geraet;
    await g.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' }, leer: true });
    z.marke = MARKE;
    await g.maschine.abgleichen();
    await g.maschine.abgleichen();
    await g.maschine.vollstandSichern();
    expect(z.vollstandMit).toHaveLength(1);
    expect(z.vollstandMit[0]?.marke).toBe(MARKE);
    expect(z.vollstandMit[0]?.bisNr).toBeGreaterThan(0);
  });
});

describe('Lesemodus der Schreibsperre', () => {
  it('refuses the changes the user starts but leaves the store open for what the sync downloads', async () => {
    const { aenderungAusfuehren } = await import('../../../src/io/abgleich/aktion');
    const { NurLesenFehler, serverLesemodusSetzen, mitSchreibsperre } =
      await import('../../../src/io/ablage');
    const { mapKasten } = await import('./hilfen');
    const { z, geraet } = aufbau(true);
    void z;
    const g = await geraet;
    serverLesemodusSetzen(true);
    try {
      await expect(aenderungAusfuehren(g.maschine, 'x', (b) => b)).rejects.toBeInstanceOf(
        NurLesenFehler,
      );
      await expect(aenderungAusfuehren(g.maschine, 'x', (b) => b)).rejects.toThrow(/Schreibsperre/);
      // the store itself stays writable: the download of the club's changes must go on
      const k = mitSchreibsperre(mapKasten());
      await expect(k.put('bestand', 1)).resolves.toBeUndefined();
    } finally {
      serverLesemodusSetzen(false);
    }
    await expect(aenderungAusfuehren(g.maschine, 'x', (b) => b)).rejects.not.toBeInstanceOf(
      NurLesenFehler,
    );
  });
});
