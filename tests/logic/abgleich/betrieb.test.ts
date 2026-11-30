import { describe, expect, it } from 'vitest';
import {
  abgleichFehlerText,
  befuellenOffenText,
  gruendungsUebersicht,
  markenAnsicht,
  paketeFehlen,
  pruefwertKurz,
  statusZeile,
  vereinsBenutzer,
  vereinsGeraete,
  vorZeit,
  type BetriebStatus,
} from '../../../src/logic/abgleich/betrieb';
import {
  aendern,
  objektAnlegen,
  vorschlagEinreichen,
  type Wer,
} from '../../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand, type Eintrag } from '../../../src/logic/modell/typen';
import { benutzerEintragen, geraetEintragen } from '../../../src/logic/rechte/geraeteVerwalten';
import { alleRechte, rechteAlsText, rechteObjektId } from '../../../src/logic/rechte/rechte';

const JETZT = Date.UTC(2026, 10, 21, 12, 0, 0);
const grund: BetriebStatus = {
  eingang: 12,
  ausstehend: 0,
  laeuft: false,
  offline: false,
  blockWartet: false,
  beachten: 0,
};
const wer: Wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'A1' };
const e = (wert: Eintrag['wert']): Eintrag => ({ wert, erfasstAm: wer.am, quelle: 'app' });

describe('time words', () => {
  it('says just now, minutes, hours and days', () => {
    expect(vorZeit(JETZT, JETZT - 10_000)).toBe('gerade eben');
    expect(vorZeit(JETZT, JETZT - 3 * 60_000)).toBe('vor 3 Min.');
    expect(vorZeit(JETZT, JETZT - 5 * 3_600_000)).toBe('vor 5 Std.');
    expect(vorZeit(JETZT, JETZT - 3 * 86_400_000)).toBe('vor 3 Tagen');
    expect(vorZeit(JETZT, JETZT - 24 * 3_600_000)).toBe('vor 24 Std.');
    expect(vorZeit(JETZT, JETZT + 5000)).toBe('gerade eben');
  });
});

describe('the status line', () => {
  it('shows stand, the last round and what is pending', () => {
    const z = statusZeile({ ...grund, ausstehend: 3, letzterErfolg: JETZT - 120_000 }, JETZT);
    expect(z.kurz).toBe('Stand 12 · abgeglichen vor 2 Min. · 3 ausstehend');
    expect(z.stufe).toBe('ok');
  });
  it('is friendly when offline: nothing is lost, it goes later', () => {
    const z = statusZeile({ ...grund, offline: true, ausstehend: 1 }, JETZT);
    expect(z.kurz).toContain('offline');
    expect(z.lang).toMatch(/bleiben auf diesem Gerät/);
    expect(z.stufe).toBe('warnung');
  });
  it('a failure is loud, a block that waits and own changes to look at are noted', () => {
    expect(statusZeile({ ...grund, fehler: 'Kaputt.' }, JETZT)).toMatchObject({
      stufe: 'fehler',
      lang: 'Kaputt.',
    });
    const w = statusZeile({ ...grund, blockWartet: true, beachten: 2 }, JETZT);
    expect(w.stufe).toBe('warnung');
    expect(w.lang).toMatch(/noch nicht vollständig/);
    expect(w.lang).toMatch(/2 eigene Änderungen/);
    expect(statusZeile({ ...grund, laeuft: true }, JETZT).kurz).toContain('gleicht ab');
    expect(statusZeile(grund, JETZT).kurz).toContain('noch nicht abgeglichen');
  });
  it('turns the kinds of server errors into German sentences', () => {
    expect(abgleichFehlerText('netz', '')).toMatch(/nicht erreichbar/);
    expect(abgleichFehlerText('unangemeldet', '')).toMatch(/kennt dieses Gerät/);
    expect(abgleichFehlerText('zu-gross', '')).toMatch(/zu groß/);
    expect(abgleichFehlerText(undefined, 'Boom')).toBe('Der Abgleich ist fehlgeschlagen: Boom');
  });
});

describe('check marks side by side', () => {
  const m = (
    geraet: string,
    eingang: number,
    pruefwert: string,
    kennung = `${geraet}:${eingang}`,
  ) => ({
    geraet,
    eingang,
    pruefwert,
    kennung,
  });
  const namen = new Map([
    ['B', 'Büro'],
    ['C', 'Kasse'],
  ]);
  it('confirms with one other device of the same value and notes another value', () => {
    const eigen = { eingang: 7, pruefwert: 'aa' };
    const ok = markenAnsicht(eigen, [m('B', 7, 'aa'), m('C', 5, 'zz')], 'A', namen);
    expect(ok.bestaetigt).toBe(true);
    expect(ok.widerspruch).toBe(false);
    expect(ok.zeilen.map((z) => [z.name, z.vergleich])).toEqual([
      ['Büro', 'gleich'],
      ['Kasse', 'anderer-eingang'],
    ]);
    const fork = markenAnsicht(eigen, [m('B', 7, 'aa'), m('C', 7, 'bb')], 'A', namen);
    expect(fork.bestaetigt).toBe(true);
    expect(fork.widerspruch).toBe(true);
    const keine = markenAnsicht(eigen, [m('A', 7, 'aa')], 'A', namen);
    expect(keine).toMatchObject({ bestaetigt: false, zeilen: [] });
  });
  it('compares at the receipt number of the mark when this device had that state as the mark came in', () => {
    const eigen = { eingang: 9, pruefwert: 'neu' };
    const gleich = markenAnsicht(eigen, [{ ...m('B', 8, 'aa'), eigen: 'aa' }], 'A', namen);
    expect(gleich.zeilen[0]?.vergleich).toBe('gleich');
    expect(gleich).toMatchObject({ bestaetigt: true, widerspruch: false });
    const fork = markenAnsicht(eigen, [{ ...m('B', 8, 'aa'), eigen: 'bb' }], 'A', namen);
    expect(fork.zeilen[0]?.vergleich).toBe('abweichend');
    expect(fork).toMatchObject({ bestaetigt: false, widerspruch: true });
  });
  it('shows the newest mark per device and the check value in groups', () => {
    const a = markenAnsicht(
      { eingang: 9, pruefwert: 'x' },
      [m('B', 3, 'q'), m('B', 9, 'x')],
      'A',
      namen,
    );
    expect(a.zeilen).toHaveLength(1);
    expect(a.zeilen[0]?.eingang).toBe(9);
    expect(pruefwertKurz('0123456789abcdef0123456789abcdef0123456789abcdef')).toBe(
      '0123 4567 89ab cdef 0123 4567 89ab cdef',
    );
  });
});

function verein(): Bestand {
  let b = LEERER_BESTAND;
  b = benutzerEintragen(b, 'u1', 'anna', 'Anna Arnold', wer);
  b = benutzerEintragen(b, 'u2', 'berta', 'Berta Bode', wer);
  b = geraetEintragen(
    b,
    'g1',
    { kennung: 'A1', name: 'Laptop', signaturSchluessel: 'k', pruefcode: 'P1' },
    'anna',
    wer,
  );
  b = geraetEintragen(
    b,
    'g2',
    { kennung: 'B1', name: 'Büro-PC', signaturSchluessel: 'k' },
    'berta',
    wer,
  );
  b = aendern(b, 'g2s', 'geraet:B1', 'status', [e('gesperrt')], {
    ...wer,
    geraet: 'A1',
    am: '2026-11-21T08:00:00',
  });
  b = geraetEintragen(
    b,
    'g3',
    { kennung: 'B2', name: 'Büro-PC neu', signaturSchluessel: 'k' },
    'berta',
    wer,
    'B1',
  );
  b = objektAnlegen(b, rechteObjektId('anna'), 'rechte');
  return aendern(b, 'r1', rechteObjektId('anna'), 'seiten', [e(rechteAlsText(alleRechte()))], wer);
}

describe('devices and users of the club', () => {
  it('lists the devices: own first, owner with name, blocked and replaced, last change', () => {
    const z = vereinsGeraete(verein(), 'A1', '2026-11-21');
    expect(z.map((g) => g.kennung)).toEqual(['A1', 'B1', 'B2']);
    expect(z[0]).toMatchObject({
      eigenes: true,
      benutzerName: 'Anna Arnold',
      status: 'aktiv',
      pruefcode: 'P1',
    });
    expect(z[1]).toMatchObject({ status: 'gesperrt', ersetztDurch: 'B2', benutzer: 'berta' });
    expect(z[2]).toMatchObject({ ersetzt: 'B1', status: 'aktiv' });
    expect(z[0]?.letzteAenderung).toBe('2026-11-21T08:00:00');
  });
  it('lists the users with their active devices and the right to manage', () => {
    const u = vereinsBenutzer(verein(), '2026-11-21');
    expect(u.map((x) => [x.kennung, x.verwalter, x.geraete])).toEqual([
      ['anna', true, 1],
      ['berta', false, 1],
    ]);
  });
});

describe('the overview before founding', () => {
  it('counts objects by kind, history lines, open proposals and the rough size', () => {
    let b = objektAnlegen(objektAnlegen(LEERER_BESTAND, 'p1', 'person'), 'p2', 'person');
    b = objektAnlegen(b, 'm1', 'mitgliedschaft');
    b = aendern(b, 'c1', 'p1', 'nachname', [e('A')], wer);
    b = vorschlagEinreichen(b, 'v1', 'p1', 'nachname', [e('A')], [e('B')], wer);
    const u = gruendungsUebersicht(b);
    expect(u.objekte).toBe(3);
    expect(u.nachArt).toEqual([
      { art: 'person', anzahl: 2 },
      { art: 'mitgliedschaft', anzahl: 1 },
    ]);
    expect(u.verlauf).toBe(1);
    expect(u.offeneVorschlaege).toBe(1);
    expect(u.kilobyte).toBeGreaterThanOrEqual(1);
  });
});

describe('packages the server has deleted', () => {
  const liste = (nrn: number[], hoechste: number, aelteste?: number) => ({
    pakete: nrn.map((nr) => ({ nr })),
    hoechste,
    aelteste,
  });

  it('a gap before the first package, or nothing left below the head', () => {
    expect(paketeFehlen(2, liste([5, 6], 6, 5))).toBe(true);
    expect(paketeFehlen(2, liste([], 6, 0))).toBe(true);
    expect(paketeFehlen(0, liste([], 6))).toBe(true);
  });

  it('no gap: the next one is there, or the device is up to date', () => {
    expect(paketeFehlen(2, liste([3, 4], 4, 1))).toBe(false);
    expect(paketeFehlen(2, liste([3], 3, 3))).toBe(false);
    expect(paketeFehlen(6, liste([], 6, 0))).toBe(false);
    expect(paketeFehlen(0, liste([], 0, 0))).toBe(false);
  });

  it('a package that came in while the server answered is no gap', () => {
    expect(paketeFehlen(6, liste([], 7, 1))).toBe(false);
    expect(paketeFehlen(6, liste([], 7, 7))).toBe(false);
    // all older ones deleted and the new one is not the next: a gap
    expect(paketeFehlen(2, liste([], 7, 7))).toBe(true);
  });
});

describe('a refill that did not get everything', () => {
  it('names what is missing; nothing for a complete one', () => {
    expect(befuellenOffenText({})).toBeUndefined();
    expect(befuellenOffenText({ blockWartet: { eingang: 7 } })).toMatch(
      /Ab Änderung 7 fehlen auf dem Vereinsserver noch Inhalte/,
    );
    expect(befuellenOffenText({ schluesselWartet: { eingang: 3, epochen: [1, 2] } })).toMatch(
      /Ab Änderung 3 fehlt diesem Gerät der Vereinsschlüssel der Epoche 1, 2/,
    );
  });
});
