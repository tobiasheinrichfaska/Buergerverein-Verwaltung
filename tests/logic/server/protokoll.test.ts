import { describe, expect, it } from 'vitest';
import {
  ProtokollFehler,
  fehlerBefund,
  istVollstandId,
  leseAnmeldung,
  leseEinladung,
  leseLebenszeichen,
  lesePaketAblage,
  lesePaketListe,
  leseVollstandListe,
  neuerEinmalwert,
  signaturText,
} from '../../../src/logic/server/protokoll';

const H = 'ab'.repeat(32);
const ID = '0123456789abcdef0123456789abcdef';

describe('signaturText (what server/src/Pruefer.php::kanonisch checks)', () => {
  it('is the six lines joined by LF, with no trailing newline', () => {
    expect(signaturText('POST', '/pakete?seit=0', H, 7, 'abcdEFGH12')).toBe(
      `bv-anfrage:1\nPOST\n/pakete?seit=0\n${H}\n7\nabcdEFGH12`,
    );
  });
  it('refuses what the server would not accept', () => {
    expect(() => signaturText('post', '/x', H, 1, 'abcdefgh')).toThrow(RangeError);
    expect(() => signaturText('GET', 'x', H, 1, 'abcdefgh')).toThrow(RangeError);
    expect(() => signaturText('GET', '/x\n', H, 1, 'abcdefgh')).toThrow(RangeError);
    expect(() => signaturText('GET', '/x', 'AB', 1, 'abcdefgh')).toThrow(RangeError);
    expect(() => signaturText('GET', '/x', H, 0, 'abcdefgh')).toThrow(RangeError);
    expect(() => signaturText('GET', '/x', H, 1, 'kurz')).toThrow(RangeError);
  });
  it('makes one-time values the server accepts, never twice the same', () => {
    const a = neuerEinmalwert();
    expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(neuerEinmalwert()).not.toBe(a);
  });
});

describe('fehlerBefund', () => {
  it('knows the blocked device only by 403 with gesperrt:true', () => {
    expect(fehlerBefund(403, { gesperrt: true }).art).toBe('gesperrt');
    expect(fehlerBefund(403, { fehler: 'nicht-erlaubt' }).art).toBe('verboten');
    expect(fehlerBefund(401, { gesperrt: true }).art).toBe('unangemeldet');
  });
  it('maps the statuses and reads Retry-After', () => {
    expect(fehlerBefund(409, { fehler: 'wiederholung' }).art).toBe('wiederholung');
    expect(fehlerBefund(413, {}).art).toBe('zu-gross');
    expect(fehlerBefund(507, { fehler: 'speicher-voll' }).meldung).toMatch(/Speicherplatz/);
    expect(fehlerBefund(422, { fehler: 'pruefsumme-falsch' }).art).toBe('ungueltig');
    expect(fehlerBefund(429, {}, '17')).toMatchObject({ art: 'zu-viele-anfragen', wartenS: 17 });
    expect(fehlerBefund(429, {}, 'bald').wartenS).toBeUndefined();
    expect(fehlerBefund(502, null).art).toBe('server');
  });
  it('never throws and never passes server text on', () => {
    const b = fehlerBefund(400, { fehler: '<script>' });
    expect(b.code).toBe('');
    expect(b.meldung).not.toContain('<script>');
    expect(fehlerBefund(500, 'text').art).toBe('server');
  });
});

describe('strict readers', () => {
  it('read the answers of the server', () => {
    expect(leseEinladung({ einladungscode: ID, gueltigBis: 5, verwalter: true })).toMatchObject({
      verwalter: true,
    });
    expect(leseAnmeldung({ geraetId: ID, verwalter: false, serverzeit: 9 }).serverzeit).toBe(9);
    expect(leseLebenszeichen({ ok: true, serverzeit: 1 }).serverzeit).toBe(1);
    expect(lesePaketAblage({ nr: 3, kennung: H, neu: false }).nr).toBe(3);
  });
  it('refuse wrong shapes', () => {
    expect(() => leseEinladung({ einladungscode: 'x', gueltigBis: 5, verwalter: true })).toThrow(
      ProtokollFehler,
    );
    expect(() => leseLebenszeichen({ ok: false, serverzeit: 1 })).toThrow(ProtokollFehler);
    expect(() => leseLebenszeichen({ ok: true, serverzeit: 1.5 })).toThrow(ProtokollFehler);
    expect(() => lesePaketAblage({ nr: 0, kennung: H, neu: true })).toThrow(ProtokollFehler);
    expect(() => leseAnmeldung([])).toThrow(ProtokollFehler);
  });
  const paket = (nr: number) => ({
    nr,
    kennung: H,
    geraet: ID,
    block: btoa('hallo'),
    signatur: 'c2ln',
    zeit: 1,
  });
  const liste = (pakete: unknown[]) => ({
    pakete,
    letzte: 2,
    hoechste: 2,
    mehr: false,
    serverzeit: 1,
  });
  it('reads a package list and decodes the blocks', () => {
    const l = lesePaketListe(liste([paket(1), paket(2)]));
    expect(l.pakete).toHaveLength(2);
    expect(new TextDecoder().decode(l.pakete[0]?.block)).toBe('hallo');
  });
  it('refuses a list with a gap, a bad block or a foreign shape', () => {
    expect(() => lesePaketListe(liste([paket(1), paket(3)]))).toThrow(/lückenlos/);
    expect(() => lesePaketListe(liste([{ ...paket(1), block: '!!' }]))).toThrow(ProtokollFehler);
    expect(() => lesePaketListe({ ...liste([]), pakete: 'x' })).toThrow(ProtokollFehler);
  });
  it('reads the snapshot list', () => {
    expect(
      leseVollstandListe({
        vollstaende: [{ id: '2026-11-20', groesse: 3, sha256: H, geraet: ID, zeit: 4 }],
      }),
    ).toHaveLength(1);
    expect(() => leseVollstandListe({ vollstaende: [{ id: '2026-13-40' }] })).toThrow(
      ProtokollFehler,
    );
  });
  it('checks calendar days', () => {
    expect(istVollstandId('2026-02-28')).toBe(true);
    expect(istVollstandId('2026-02-30')).toBe(false);
    expect(istVollstandId('2026-2-3')).toBe(false);
  });
});

describe('leseGeraeteListe', () => {
  it('reads the last contact of each device and refuses a malformed list', async () => {
    const { leseGeraeteListe } = await import('../../../src/logic/server/protokoll');
    const id = 'a'.repeat(32);
    expect(
      leseGeraeteListe({ geraete: [{ geraetId: id, gesperrt: false, letzterKontakt: 1700000000 }] }),
    ).toEqual([{ geraetId: id, gesperrt: false, letzterKontakt: 1700000000 }]);
    expect(() => leseGeraeteListe({})).toThrow();
    expect(() => leseGeraeteListe({ geraete: [{ geraetId: 'x', gesperrt: false, letzterKontakt: 1 }] })).toThrow();
  });
});
