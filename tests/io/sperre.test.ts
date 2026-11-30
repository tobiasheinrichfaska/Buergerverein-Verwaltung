// The write lock service against a stand-in server with the server's rules (the real PHP server:
// `tests/io/server/sperre-dienst.integration.test.ts`): who may write, the sign of life, giving back,
// the offline lock, lifting, a lost lock that keeps the input, the switch that leaves the app as it was.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { schreibenErlaubt } from '../../src/logic/sperre/zustand';
import { SperreDienst, type SperreOptionen, type SperreServer } from '../../src/io/sperre';
import { ServerFehler } from '../../src/io/server/client';
import { mapKasten } from './abgleich/hilfen';

interface Halter {
  benutzer: string;
  art: 'online' | 'offline';
  marke: string;
  seit: number;
  bis: number | null;
  kontakt: number;
}

/** One lock, a head, a clock: just what the service asks. */
function fakeVerein() {
  const v = {
    zeit: 1_800_000_000,
    kopf: 0,
    halter: undefined as Halter | undefined,
    aufgehoben: new Set<string>(),
    netz: true,
    zaehler: 0,
    aufrufe: [] as string[],
    /** the lock runs out 5 minutes after the last contact */
    verfallen() {
      if (v.halter?.art === 'online' && v.zeit - v.halter.kontakt > 300) v.halter = undefined;
    },
    fuer(benutzer: string, angemeldet = true, schreiben = true): SperreServer {
      const pruefen = () => {
        if (!v.netz) throw new ServerFehler('netz', 'Keine Verbindung.');
        v.verfallen();
      };
      return {
        angemeldet,
        sperreStatus: async (marke) => {
          pruefen();
          v.aufrufe.push('status');
          const h = v.halter;
          return {
            sperre: h
              ? {
                  frei: false,
                  art: h.art,
                  benutzer: h.benutzer,
                  seit: h.seit,
                  sekundenSeitKontakt: v.zeit - h.kontakt,
                  bis: h.bis,
                  basisNr: 0,
                }
              : { frei: true },
            kopf: v.kopf,
            serverzeit: v.zeit,
            ...(marke
              ? { meine: { gueltig: h?.marke === marke, aufgehoben: v.aufgehoben.has(marke) } }
              : {}),
          };
        },
        sperreAnfordern: async (a) => {
          pruefen();
          v.aufrufe.push(`anfordern ${a.art}`);
          if (!schreiben) throw new ServerFehler('verboten', 'nicht erlaubt', 403);
          if (v.halter)
            throw new ServerFehler('sperre', 'belegt', 423, undefined, '', { sperre: v.halter });
          if (a.stand !== v.kopf)
            throw new ServerFehler('nicht-aktuell', 'alt', 409, undefined, 'nicht-aktuell', {
              kopf: v.kopf,
            });
          const marke = (++v.zaehler).toString(16).padStart(32, '0');
          v.halter = {
            benutzer,
            art: a.art,
            marke,
            seit: v.zeit,
            bis: a.bis ?? null,
            kontakt: v.zeit,
          };
          return {
            marke,
            epoche: 1,
            art: a.art,
            basisNr: v.kopf,
            bis: a.bis ?? null,
            serverzeit: v.zeit,
          };
        },
        sperreSignal: async (marke) => {
          pruefen();
          v.aufrufe.push('signal');
          if (v.halter?.marke !== marke)
            throw new ServerFehler(
              'sperre-verloren',
              'verloren',
              409,
              undefined,
              'sperre-verloren',
            );
          v.halter.kontakt = v.zeit;
        },
        sperreFreigeben: async (marke) => {
          pruefen();
          v.aufrufe.push('freigeben');
          if (v.halter?.marke !== marke) return false;
          v.halter = undefined;
          return true;
        },
        sperreAufheben: async () => {
          pruefen();
          v.aufrufe.push('aufheben');
          if (!schreiben) throw new ServerFehler('verboten', 'nicht erlaubt', 403);
          const h = v.halter;
          if (!h) throw new ServerFehler('nicht-gefunden', 'keine', 404);
          v.aufgehoben.add(h.marke);
          v.halter = undefined;
          return { benutzer: h.benutzer, art: h.art, seit: h.seit };
        },
      };
    },
  };
  return v;
}

type Verein = ReturnType<typeof fakeVerein>;

function dienstBauen(
  v: Verein,
  benutzer: string,
  extra: Partial<SperreOptionen> = {},
  angemeldet = true,
) {
  const k = {
    stand: v.kopf,
    abgleichProblem: undefined as string | undefined,
    abgleichAufrufe: 0,
    ungespeichert: false,
    /** the upload stops silently (423 during the round): pending stays, no problem is reported */
    sendenBricht: false,
    lesemodus: undefined as boolean | undefined,
    vollstaende: 0,
  };
  const dienst = new SperreDienst({
    kasten: mapKasten(),
    server: () => v.fuer(benutzer, angemeldet),
    benutzer: () => benutzer,
    stand: async () => k.stand,
    abgleichen: async () => {
      k.abgleichAufrufe++;
      if (!k.abgleichProblem) {
        k.stand = v.kopf; // a round brings the device to the head
        if (!k.sendenBricht) k.ungespeichert = false; // and sends what was pending
      }
      return k.abgleichProblem;
    },
    ungespeichert: () => k.ungespeichert,
    vollstand: async () => void k.vollstaende++,
    jetzt: () => v.zeit * 1000,
    lesemodus: (an) => void (k.lesemodus = an),
    schreibenderTab: () => true,
    zone: 'UTC',
    ...extra,
  });
  return { dienst, k };
}

const zeitVor = (v: Verein, sekunden: number) => {
  v.zeit += sekunden;
  vi.setSystemTime(v.zeit * 1000);
};

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['setInterval', 'clearInterval', 'Date'] });
});
afterEach(() => vi.useRealTimers());

describe('der Schalter', () => {
  it('without a login at the server nothing is locked and the app stays as it was', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna', {}, false);
    await dienst.starten();
    expect(dienst.ansicht().zustand).toEqual({ art: 'inaktiv' });
    expect(dienst.ansicht().oberflaeche.nurLesen).toBe(false);
    expect(k.lesemodus).toBe(false);
    expect(dienst.aktiv()).toBe(false);
    expect(v.aufrufe).toEqual([]);
    dienst.beenden();
  });

  it('without a server at all the same', async () => {
    const v = fakeVerein();
    const { dienst } = dienstBauen(v, 'anna', { server: () => undefined });
    await dienst.starten();
    expect(dienst.ansicht().zustand.art).toBe('inaktiv');
    dienst.beenden();
  });
});

describe('Schreiben und Fertig', () => {
  it('reads first; „Schreiben“ takes the lock after bringing the device to the head', async () => {
    const v = fakeVerein();
    v.kopf = 7;
    const { dienst, k } = dienstBauen(v, 'anna');
    k.stand = 3; // behind
    await dienst.starten();
    expect(dienst.ansicht().zustand).toEqual({ art: 'frei' });
    expect(k.lesemodus).toBe(true);
    expect(dienst.marke()).toBeUndefined();
    expect(await dienst.schreiben()).toBe(true);
    expect(k.abgleichAufrufe).toBeGreaterThan(0);
    expect(dienst.ansicht().zustand.art).toBe('meine-online');
    expect(k.lesemodus).toBe(false);
    expect(dienst.marke()).toMatch(/^[0-9a-f]{32}$/);
    dienst.beenden();
  });

  it('asks again after „nicht-aktuell“ (somebody wrote in between) and then succeeds', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna', {
      abgleichen: async () => {
        // the first round leaves the device behind: somebody wrote right after it
        const kopf = v.kopf;
        if (v.aufrufe.filter((a) => a.startsWith('anfordern')).length === 0) v.kopf += 1;
        k.stand = kopf;
        return undefined;
      },
    });
    await dienst.starten();
    expect(await dienst.schreiben()).toBe(true);
    expect(v.aufrufe.filter((a) => a === 'anfordern online')).toHaveLength(2);
    dienst.beenden();
  });

  it('is refused while somebody else writes: reading mode with „X schreibt gerade seit …“', async () => {
    const v = fakeVerein();
    const anna = dienstBauen(v, 'anna');
    const bob = dienstBauen(v, 'bob');
    await anna.dienst.starten();
    await bob.dienst.starten();
    await anna.dienst.schreiben();
    await bob.dienst.aktualisieren();
    expect(bob.dienst.ansicht().oberflaeche.text).toBe(
      'Lesemodus – anna schreibt gerade seit 08:00.',
    );
    expect(await bob.dienst.schreiben()).toBe(false);
    expect(bob.dienst.ansicht().meldung?.text).toContain('jemand anderes');
    expect(bob.k.lesemodus).toBe(true);
    expect(await anna.dienst.fertig()).toBe(true);
    await bob.dienst.aktualisieren();
    expect(bob.dienst.ansicht().zustand.art).toBe('frei');
    expect(await bob.dienst.schreiben()).toBe(true);
    anna.dienst.beenden();
    bob.dienst.beenden();
  });

  it('says so when the user has no write right at the server', async () => {
    const v = fakeVerein();
    const { dienst } = dienstBauen(v, 'lena', { server: () => v.fuer('lena', true, false) });
    await dienst.starten();
    expect(await dienst.schreiben()).toBe(false);
    expect(dienst.ansicht().meldung?.text).toBe('Du hast am Server kein Schreibrecht.');
    dienst.beenden();
  });

  it('will not take the lock when the sync fails (no connection)', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna');
    await dienst.starten();
    k.abgleichProblem = 'keine Verbindung';
    expect(await dienst.schreiben()).toBe(false);
    expect(dienst.ansicht().meldung?.text).toContain('auf den Stand des Servers');
    expect(dienst.ansicht().zustand.art).toBe('frei');
    dienst.beenden();
  });

  it('„Fertig“ uploads first, lays a full state when due, then gives the lock back', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna');
    await dienst.starten();
    v.kopf = 0;
    await dienst.schreiben();
    v.kopf = 5; // own packages went up under the mark
    k.stand = 5;
    expect(await dienst.fertig()).toBe(true);
    expect(k.vollstaende).toBe(1);
    expect(v.halter).toBeUndefined();
    expect(dienst.ansicht().zustand.art).toBe('frei');
    expect(k.lesemodus).toBe(true);
    dienst.beenden();
  });

  it('keeps the lock and says so when the last upload fails', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna');
    await dienst.starten();
    await dienst.schreiben();
    k.abgleichProblem = 'keine Verbindung';
    expect(await dienst.fertig()).toBe(false);
    expect(v.halter).toBeDefined();
    expect(dienst.ansicht().zustand.art).toBe('meine-online');
    expect(dienst.ansicht().meldung?.text).toContain('noch einmal „Fertig“');
    dienst.beenden();
  });

  // SRV-7: the upload broke off on 423 inside the round, which still reported no problem
  it('keeps the lock when own changes are still unsent after the round', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna');
    await dienst.starten();
    await dienst.schreiben();
    k.ungespeichert = true;
    k.sendenBricht = true;
    expect(await dienst.fertig()).toBe(false);
    expect(v.halter).toBeDefined();
    expect(v.aufrufe).not.toContain('freigeben');
    expect(dienst.ansicht().meldung).toMatchObject({ art: 'fehler' });
    expect(dienst.ansicht().meldung?.text).toContain('nicht beim Verein');
    dienst.beenden();
  });

  it('does not report „zurückgegeben“ when the lock was lost during the last upload', async () => {
    const v = fakeVerein();
    const ref: { d?: SperreDienst; scharf?: boolean } = {};
    const { dienst } = dienstBauen(v, 'anna', {
      abgleichen: async () => {
        if (!ref.scharf) return undefined;
        v.halter = undefined; // somebody lifted it meanwhile
        ref.d?.abgelehnt('sperre-verloren');
        return undefined;
      },
    });
    ref.d = dienst;
    await dienst.starten();
    expect(await dienst.schreiben()).toBe(true);
    ref.scharf = true;
    expect(await dienst.fertig()).toBe(false);
    expect(dienst.ansicht().meldung?.text).toContain('ging beim Senden verloren');
    dienst.beenden();
  });
});

describe('Lebenszeichen', () => {
  it('sends one every 45 s only while worked on; gives the lock back after a quiet while', async () => {
    const v = fakeVerein();
    const { dienst } = dienstBauen(v, 'anna');
    await dienst.starten();
    await dienst.schreiben();
    v.aufrufe.length = 0;
    // typing: a sign every ~45 s
    for (let i = 0; i < 4; i++) {
      zeitVor(v, 15);
      dienst.aktivitaet();
      await vi.advanceTimersByTimeAsync(0);
    }
    for (let i = 0; i < 4; i++) {
      zeitVor(v, 15);
      dienst.aktivitaet();
      await vi.advanceTimersByTimeAsync(15_000);
    }
    expect(v.aufrufe.filter((a) => a === 'signal').length).toBeGreaterThanOrEqual(1);
    expect(v.halter).toBeDefined();
    // quiet for four minutes (no input, nothing unsaved): the device lets go itself
    for (let i = 0; i < 20; i++) {
      zeitVor(v, 15);
      await vi.advanceTimersByTimeAsync(15_000);
    }
    expect(v.halter).toBeUndefined();
    expect(dienst.ansicht().zustand.art).toBe('frei');
    expect(dienst.ansicht().meldung?.text).toContain('ohne Eingabe');
    dienst.beenden();
  });

  it('keeps sending while changes are unsaved, even without input', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna');
    await dienst.starten();
    await dienst.schreiben();
    k.ungespeichert = true;
    v.aufrufe.length = 0;
    for (let i = 0; i < 24; i++) {
      zeitVor(v, 15);
      await vi.advanceTimersByTimeAsync(15_000);
    }
    expect(v.halter).toBeDefined();
    expect(v.aufrufe.filter((a) => a === 'signal').length).toBeGreaterThan(4);
    dienst.beenden();
  });

  it('asks after 60 minutes; „weiter“ goes on, no answer gives the lock back', async () => {
    const v = fakeVerein();
    const { dienst } = dienstBauen(v, 'anna');
    await dienst.starten();
    await dienst.schreiben();
    for (let i = 0; i < 244; i++) {
      zeitVor(v, 15);
      dienst.aktivitaet();
      await vi.advanceTimersByTimeAsync(15_000);
      if (dienst.ansicht().rueckfrage) break;
    }
    expect(dienst.ansicht().rueckfrage).toBe(true);
    await dienst.rueckfrageBeantworten(true);
    expect(dienst.ansicht().rueckfrage).toBe(false);
    expect(v.halter).toBeDefined();
    // the next question waits another 60 minutes; this time nobody answers
    for (let i = 0; i < 245; i++) {
      zeitVor(v, 15);
      dienst.aktivitaet();
      await vi.advanceTimersByTimeAsync(15_000);
      if (dienst.ansicht().rueckfrage) break;
    }
    expect(dienst.ansicht().rueckfrage).toBe(true);
    for (let i = 0; i < 16; i++) {
      zeitVor(v, 15);
      await vi.advanceTimersByTimeAsync(15_000);
    }
    expect(v.halter).toBeUndefined();
    dienst.beenden();
  });
});

describe('verlorene Sperre', () => {
  it('a lost lock turns the page read-only, says the input stays as a draft, and sends nothing more', async () => {
    const v = fakeVerein();
    const anna = dienstBauen(v, 'anna');
    const bob = dienstBauen(v, 'bob');
    await anna.dienst.starten();
    await bob.dienst.starten();
    await anna.dienst.schreiben();
    anna.k.ungespeichert = true; // an unsent change
    // anna's phone sleeps: the lock runs out, bob takes it
    zeitVor(v, 400);
    await bob.dienst.aktualisieren();
    expect(await bob.dienst.schreiben()).toBe(true);
    anna.dienst.aktivitaet();
    await vi.advanceTimersByTimeAsync(15_000);
    await anna.dienst.aktualisieren();
    const a = anna.dienst.ansicht();
    expect(a.zustand).toMatchObject({ art: 'verloren', grund: 'andere', durch: 'bob' });
    expect(a.oberflaeche.nurLesen).toBe(true);
    expect(a.oberflaeche.text).toContain('Entwurf');
    expect(anna.k.lesemodus).toBe(true);
    expect(anna.dienst.marke()).toBeUndefined();
    // „Verstanden“ clears the notice; the draft is not touched by the service
    await anna.dienst.verstanden();
    expect(anna.dienst.ansicht().zustand.art).toBe('fremd-online');
    anna.dienst.beenden();
    bob.dienst.beenden();
  });

  it("the machine's refusal („sperre-verloren“) is taken as news about the lock", async () => {
    const v = fakeVerein();
    const anna = dienstBauen(v, 'anna');
    await anna.dienst.starten();
    await anna.dienst.schreiben();
    v.halter = undefined;
    anna.dienst.abgelehnt('sperre-verloren');
    await anna.dienst.aktualisieren();
    expect(anna.dienst.ansicht().zustand.art).toBe('verloren');
    anna.dienst.beenden();
  });

  it('a lock kept by the device survives a reload and is still hers', async () => {
    const v = fakeVerein();
    const kasten = mapKasten();
    const eins = dienstBauen(v, 'anna', { kasten });
    await eins.dienst.starten();
    await eins.dienst.schreiben();
    eins.dienst.beenden();
    const zwei = dienstBauen(v, 'anna', { kasten });
    await zwei.dienst.starten();
    expect(zwei.dienst.ansicht().zustand.art).toBe('meine-online');
    zwei.dienst.beenden();
  });

  it('without a connection the lock is kept, writing goes on, a warning shows after a while', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna');
    await dienst.starten();
    await dienst.schreiben();
    v.netz = false;
    k.ungespeichert = true;
    for (let i = 0; i < 12; i++) {
      zeitVor(v, 15);
      await vi.advanceTimersByTimeAsync(15_000);
    }
    const z = dienst.ansicht();
    expect(z.zustand).toMatchObject({ art: 'meine-online' });
    expect(schreibenErlaubt(z.zustand)).toBe(true);
    expect(z.oberflaeche.stufe).toBe('warnung');
    expect(z.oberflaeche.text).toContain('Deine Änderungen bleiben auf diesem Gerät');
    dienst.beenden();
  });
});

describe('Offline-Sperre', () => {
  it('is asked with a duration, stays without any sign of life, sends only when handed back', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna');
    await dienst.starten();
    expect(await dienst.offlineBeantragen(2)).toBe(true);
    const z = dienst.ansicht().zustand;
    expect(z).toMatchObject({ art: 'meine-offline' });
    expect(v.halter?.bis).toBe(v.zeit + 2 * 86_400);
    expect(dienst.ansicht().oberflaeche.nurLesen).toBe(false);
    // the machine does not send during the offline lock
    expect(dienst.marke()).toBeUndefined();
    v.aufrufe.length = 0;
    k.ungespeichert = true;
    for (let i = 0; i < 40; i++) {
      zeitVor(v, 60);
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(v.aufrufe.filter((a) => a === 'signal')).toHaveLength(0);
    expect(v.halter).toBeDefined();
    expect(await dienst.offlineZurueckgeben()).toBe(true);
    expect(v.halter).toBeUndefined();
    dienst.beenden();
  });

  // SRV-7: „Deine Änderungen sind beim Verein“ although the upload broke off
  it('keeps the offline lock while own changes are still unsent after the round', async () => {
    const v = fakeVerein();
    const { dienst, k } = dienstBauen(v, 'anna');
    await dienst.starten();
    expect(await dienst.offlineBeantragen(2)).toBe(true);
    k.ungespeichert = true;
    k.sendenBricht = true;
    expect(await dienst.offlineZurueckgeben()).toBe(false);
    expect(v.halter).toBeDefined();
    expect(dienst.ansicht().meldung?.text).not.toContain('sind beim Verein');
    dienst.beenden();
  });

  it('says when the server no longer held the offline lock', async () => {
    const v = fakeVerein();
    const { dienst } = dienstBauen(v, 'anna');
    await dienst.starten();
    expect(await dienst.offlineBeantragen(2)).toBe(true);
    v.halter = undefined; // ended at the server meanwhile
    expect(await dienst.offlineZurueckgeben()).toBe(true);
    expect(dienst.ansicht().meldung?.text).toContain('war am Server schon beendet');
    dienst.beenden();
  });

  it('hands the mark to the machine while returning', async () => {
    const v = fakeVerein();
    const marken: (string | undefined)[] = [];
    const ref: { d?: SperreDienst } = {};
    const { dienst } = dienstBauen(v, 'anna', {
      abgleichen: async () => {
        marken.push(ref.d?.marke());
        return undefined;
      },
    });
    ref.d = dienst;
    await dienst.starten();
    await dienst.offlineBeantragen(2);
    marken.length = 0;
    expect(dienst.marke()).toBeUndefined();
    await dienst.offlineZurueckgeben();
    expect(marken[0]).toMatch(/^[0-9a-f]{32}$/);
    dienst.beenden();
  });

  it('refuses a duration beyond 7 days', async () => {
    const v = fakeVerein();
    const { dienst } = dienstBauen(v, 'anna');
    await dienst.starten();
    expect(await dienst.offlineBeantragen(8)).toBe(false);
    expect(v.halter).toBeUndefined();
    dienst.beenden();
  });

  it('shows others who works offline and when it is overdue', async () => {
    const v = fakeVerein();
    const anna = dienstBauen(v, 'anna');
    const bob = dienstBauen(v, 'bob');
    await anna.dienst.starten();
    await bob.dienst.starten();
    await anna.dienst.offlineBeantragen(1);
    await bob.dienst.aktualisieren();
    expect(bob.dienst.ansicht().oberflaeche.text).toMatch(
      /^Lesemodus – anna arbeitet offline seit .* bis .*\.$/,
    );
    zeitVor(v, 2 * 86_400);
    await bob.dienst.aktualisieren();
    expect(bob.dienst.ansicht().oberflaeche.text).toContain('überfällig');
    anna.dienst.beenden();
    bob.dienst.beenden();
  });

  it('an own offline lock shows the reminders by day', async () => {
    const v = fakeVerein();
    const { dienst } = dienstBauen(v, 'anna');
    await dienst.starten();
    await dienst.offlineBeantragen(2);
    zeitVor(v, 8 * 86_400);
    dienst.auffrischen();
    expect(dienst.ansicht().oberflaeche.text).toContain('löscht sich dieses Gerät');
    dienst.beenden();
  });

  it('a lifted offline lock: notice, read-only, the draft stays', async () => {
    const v = fakeVerein();
    const anna = dienstBauen(v, 'anna');
    const bob = dienstBauen(v, 'bob');
    await anna.dienst.starten();
    await bob.dienst.starten();
    await anna.dienst.offlineBeantragen(2);
    await bob.dienst.aktualisieren();
    const r = await bob.dienst.aufheben();
    expect(r).toMatchObject({ benutzer: 'anna', art: 'offline' });
    await anna.dienst.aktualisieren();
    expect(anna.dienst.ansicht().zustand.art).toBe('aufgehoben');
    expect(anna.dienst.ansicht().oberflaeche.text).toContain('Entwurf');
    expect(anna.k.lesemodus).toBe(true);
    expect(anna.dienst.marke()).toBeUndefined();
    anna.dienst.beenden();
    bob.dienst.beenden();
  });

  it('only a user with write right may lift', async () => {
    const v = fakeVerein();
    const anna = dienstBauen(v, 'anna');
    const lena = dienstBauen(v, 'lena', { server: () => v.fuer('lena', true, false) });
    await anna.dienst.starten();
    await lena.dienst.starten();
    await anna.dienst.schreiben();
    await lena.dienst.aktualisieren();
    expect(await lena.dienst.aufheben()).toBeUndefined();
    expect(lena.dienst.ansicht().meldung?.text).toContain('Schreibrecht');
    expect(v.halter).toBeDefined();
    anna.dienst.beenden();
    lena.dienst.beenden();
  });
});

describe('Vollstand während fremder Offline-Sperre', () => {
  it('a device with write right lays one without a lock of its own when the head is covered', async () => {
    const v = fakeVerein();
    v.kopf = 4;
    const anna = dienstBauen(v, 'anna');
    const bob = dienstBauen(v, 'bob');
    await anna.dienst.starten();
    await anna.dienst.offlineBeantragen(2);
    bob.k.stand = 4;
    await bob.dienst.starten(); // the status shows anna's offline lock; one full state is due
    expect(bob.k.vollstaende).toBe(1);
    await bob.dienst.aktualisieren(); // not again within six hours
    expect(bob.k.vollstaende).toBe(1);
    anna.dienst.beenden();
    bob.dienst.beenden();
  });
});

describe('zweiter Tab, der nur liest', () => {
  it('never holds, signals or gives back the lock the writing tab keeps', async () => {
    const v = fakeVerein();
    const kasten = mapKasten();
    const schreibt = dienstBauen(v, 'anna', { kasten });
    await schreibt.dienst.starten();
    await schreibt.dienst.schreiben();
    const liest = dienstBauen(v, 'anna', { kasten, schreibenderTab: () => false });
    await liest.dienst.starten();
    expect(liest.dienst.ansicht().zustand.art).toBe('fremd-online'); // the lock is „annas“, but not this tab's
    expect(liest.dienst.marke()).toBeUndefined();
    expect(await liest.dienst.schreiben()).toBe(false);
    expect(liest.dienst.ansicht().meldung?.text).toContain('anderen Tab');
    // quiet for ten minutes: the reading tab must not release the writing tab's lock
    v.aufrufe.length = 0;
    for (let i = 0; i < 40; i++) {
      zeitVor(v, 15);
      schreibt.dienst.aktivitaet();
      await vi.advanceTimersByTimeAsync(15_000);
    }
    expect(v.aufrufe).not.toContain('freigeben');
    expect(v.halter).toBeDefined();
    schreibt.dienst.beenden();
    liest.dienst.beenden();
  });
});
