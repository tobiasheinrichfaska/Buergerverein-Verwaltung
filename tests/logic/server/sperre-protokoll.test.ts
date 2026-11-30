import { describe, expect, it } from 'vitest';
import {
  ProtokollFehler,
  fehlerBefund,
  leseBenutzerAnmeldung,
  leseFreigegeben,
  leseSperreAbfrage,
  leseSperreAufgehoben,
  leseSperreGenommen,
  leseVorschlagListe,
  lesePaketListe,
} from '../../../src/logic/server/protokoll';

describe('Fehler des Servers für F′', () => {
  it('tells the kinds of 401, 409 and 423 apart', () => {
    expect(fehlerBefund(401, { fehler: 'sitzung-fehlt' }).art).toBe('keine-sitzung');
    expect(fehlerBefund(401, { fehler: 'anmeldung-falsch' }).art).toBe('anmeldung-falsch');
    expect(fehlerBefund(401, { fehler: 'anmeldung-ungueltig' }).art).toBe('unangemeldet');
    expect(fehlerBefund(409, { fehler: 'sperre-verloren' }).art).toBe('sperre-verloren');
    expect(fehlerBefund(409, { fehler: 'nicht-aktuell' }).art).toBe('nicht-aktuell');
    expect(fehlerBefund(409, { fehler: 'wiederholung' }).art).toBe('wiederholung');
    expect(fehlerBefund(423, { fehler: 'gesperrt-durch-anderen' }).meldung).toBe('Jemand anderes schreibt gerade.');
    expect(fehlerBefund(423, {}).art).toBe('sperre');
  });
});

const OK_MARKE = 'a'.repeat(32);

describe('Antworten zu Benutzern und Sperren', () => {
  it('reads a login answer strictly', () => {
    const ok = { sitzung: 'f'.repeat(48), gueltigBis: 5, benutzer: 'anna', lesen: true, schreiben: false, bund: '', serverzeit: 4 };
    expect(leseBenutzerAnmeldung(ok).benutzer).toBe('anna');
    for (const falsch of [{ ...ok, sitzung: 'zu kurz' }, { ...ok, lesen: 1 }, { ...ok, gueltigBis: -1 }, { ...ok, bund: 5 }, null, []])
      expect(() => leseBenutzerAnmeldung(falsch)).toThrow(ProtokollFehler);
  });

  it('reads the lock status: free, online, offline', () => {
    expect(leseSperreAbfrage({ sperre: { frei: true }, kopf: 3, serverzeit: 9 }).sperre).toEqual({ frei: true });
    const gehalten = { frei: false, art: 'offline', benutzer: 'anna', seit: 1, sekundenSeitKontakt: 2, bis: 100, basisNr: 3 };
    const a = leseSperreAbfrage({ sperre: gehalten, kopf: 3, serverzeit: 9, meine: { gueltig: false, aufgehoben: true } });
    expect(a.sperre).toMatchObject({ art: 'offline', bis: 100 });
    expect(a.meine).toEqual({ gueltig: false, aufgehoben: true });
    expect(leseSperreAbfrage({ sperre: { ...gehalten, art: 'online', bis: null }, kopf: 0, serverzeit: 1 }).sperre).toMatchObject({ bis: null });
    for (const falsch of [{ ...gehalten, art: 'komisch' }, { ...gehalten, frei: 'nein' }, { ...gehalten, basisNr: 'x' }])
      expect(() => leseSperreAbfrage({ sperre: falsch, kopf: 0, serverzeit: 1 })).toThrow(ProtokollFehler);
  });

  it('reads a taken lock, a lifted one and proposals', () => {
    expect(leseSperreGenommen({ marke: OK_MARKE, epoche: 2, art: 'online', basisNr: 0, bis: null, serverzeit: 1 }).marke).toBe(OK_MARKE);
    expect(() => leseSperreGenommen({ marke: 'x', epoche: 2, art: 'online', basisNr: 0, bis: null, serverzeit: 1 })).toThrow(ProtokollFehler);
    expect(leseSperreAufgehoben({ ok: true, aufgehoben: { benutzer: 'anna', art: 'offline', seit: 3 } }).benutzer).toBe('anna');
    const v = { nr: 1, kennung: 'b'.repeat(64), benutzer: 'anna', geraet: 'c'.repeat(32), epoche: 1, basisNr: 2, block: 'AQID', signatur: 'c2ln', zeit: 5 };
    expect([...(leseVorschlagListe({ vorschlaege: [v] })[0]?.block ?? [])]).toEqual([1, 2, 3]);
    expect(() => leseVorschlagListe({ vorschlaege: [{ ...v, block: '***' }] })).toThrow(ProtokollFehler);
    expect(() => leseVorschlagListe({ vorschlaege: 'nein' })).toThrow(ProtokollFehler);
  });

  it('the package list may carry the oldest number the server holds', () => {
    const p = { nr: 4, kennung: 'd'.repeat(64), geraet: 'c'.repeat(32), block: 'AQID', signatur: 'c2ln', zeit: 1 };
    const l = lesePaketListe({ pakete: [p], letzte: 4, hoechste: 6, aelteste: 4, mehr: true, serverzeit: 1 });
    expect(l.aelteste).toBe(4);
    expect(lesePaketListe({ pakete: [], letzte: 0, hoechste: 0, mehr: false, serverzeit: 1 }).aelteste).toBeUndefined();
  });
});

// SRV-7: the server says whether it still held the lock; the answer was thrown away
describe('giving the lock back', () => {
  it('reads `war`', () => {
    expect(leseFreigegeben({ ok: true, war: true })).toBe(true);
    expect(leseFreigegeben({ ok: true, war: false })).toBe(false);
    // an older server without the field
    expect(leseFreigegeben({ ok: true })).toBe(true);
    expect(() => leseFreigegeben({ ok: false })).toThrow(ProtokollFehler);
  });
});
