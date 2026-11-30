import { describe, expect, it } from 'vitest';
import {
  EINDEUTIG,
  anwendStandNeu,
  eindeutigNormal,
  standPruefwert,
  vorgangAnwenden,
  vorgangEchtheit,
  voraussetzungPruef,
  type AnwendKontext,
  type AnwendStand,
} from '../../../src/logic/abgleich/anwenden';
import {
  aenderungenExportieren,
  austauschLesen,
  austauschText,
} from '../../../src/logic/abgleich/austausch';
import { sha256Bytes, sha256Hex } from '../../../src/logic/abgleich/sha256';
import { seiteVon } from '../../../src/logic/abgleich/seiten';
import {
  VorgangFehler,
  ausgangText,
  vorgangErzeugen,
  vorgangKennung,
  vorgangSignieren,
  type Ausgang,
  type TeilInhalt,
  type Vorgang,
  type VorgangEingabe,
} from '../../../src/logic/abgleich/vorgang';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { SIGNATUR_ALGO } from '../../../src/logic/echtheit/geraetecode';
import { aendern, objektAnlegen } from '../../../src/logic/modell/bestand';
import { eintragAm, wertAm } from '../../../src/logic/modell/eintraege';
import { kanonisch } from '../../../src/logic/modell/kanonisch';
import { LEERER_BESTAND, type Bestand, type Eintrag } from '../../../src/logic/modell/typen';
import { AKTION_SEITE, aktionSeiten } from '../../../src/logic/rechte/aktionen';
import {
  KEINE_RECHTE,
  alleRechte,
  rechteAlsText,
  rechteSetzen,
  type Rechte,
} from '../../../src/logic/rechte/rechte';
import { RECHTE_SEITEN, istRechteSeite } from '../../../src/logic/rechte/seiten';
import { aenderungLesen } from '../../../src/logic/speicher/vereinsstand';

const AM = '2026-11-20T10:00:00';
const TAG = '2026-11-20';
const KT: AnwendKontext = { tag: TAG };
const fest = (n: number) => new Uint8Array(n).fill(5);
const e = (wert: Eintrag['wert']): Eintrag => ({ wert, erfasstAm: AM, quelle: 'app' });

async function vg(
  geraet: string,
  nr: number,
  benutzer: string,
  teile: TeilInhalt[],
  extra: Partial<VorgangEingabe> = {},
): Promise<Vorgang> {
  return vorgangErzeugen(
    {
      verein: 'v-1',
      geraet,
      nr,
      basis: 0,
      basisKette: '',
      benutzer,
      seite: 'mitglieder',
      art: 'aendern',
      geraetezeit: AM,
      teile,
      ...extra,
    },
    fest,
  );
}
const feld = (objektId: string, f: string, vorher: string[], nachher: string[]): TeilInhalt => ({
  typ: 'feld',
  objektId,
  feld: f,
  vorher: vorher.map(e),
  nachher: nachher.map(e),
});

function stand(): AnwendStand {
  let b = LEERER_BESTAND;
  for (const [id, art] of [
    ['p1', 'person'],
    ['m1', 'mitgliedschaft'],
    ['a1', 'anschrift'],
    ['t1', 'beitragsart'],
  ] as const)
    b = objektAnlegen(b, id, art);
  b = aendern(b, 's-1', 'p1', 'nachname', [e('X')], { am: AM });
  b = aendern(b, 's-2', 'a1', 'strasse', [e('Alt 1')], { am: AM });
  b = aendern(b, 's-3', 'm1', 'zahlart', [e('s')], { am: AM });
  return anwendStandNeu(b);
}

function mitRechten(s: AnwendStand): AnwendStand {
  let b = s.bestand;
  const w = { am: AM, von: 'anna' };
  const nur = (seite: string): Rechte => ({
    seiten: { [seite]: { lesen: true, schreiben: true } },
    rechteVerwalten: false,
  });
  b = rechteSetzen(b, 'r1', 'anna', 'anna', alleRechte(), TAG, w);
  b = rechteSetzen(b, 'r2', 'anna', 'berta', nur('mitglieder'), TAG, w);
  b = rechteSetzen(b, 'r3', 'anna', 'carl', nur('mitglieder'), TAG, w);
  return { ...s, bestand: b };
}

const einzeln = (s: AnwendStand, v: Vorgang, kt: AnwendKontext = KT) =>
  vorgangAnwenden(s, v, s.eingang + 1, kt);
const ausgangVon = (r: { ergebnisse: readonly { ausgang: Ausgang }[] }) => r.ergebnisse[0]?.ausgang;

describe('SHA-256 without promises', () => {
  it('equals the browser digest for every padding case', async () => {
    for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000]) {
      const daten = new Uint8Array(n).map((_, i) => (i * 31 + n) & 255);
      const soll = new Uint8Array(await crypto.subtle.digest('SHA-256', daten));
      expect(sha256Bytes(daten), `Länge ${n}`).toEqual(soll);
    }
    // a view into a larger buffer (offset) and several blocks
    const gross = new Uint8Array(5000).map((_, i) => (i * 13) & 255);
    const ausschnitt = gross.subarray(3, 4100);
    expect(sha256Bytes(ausschnitt)).toEqual(
      new Uint8Array(await crypto.subtle.digest('SHA-256', ausschnitt)),
    );
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('Anwenden: Reihenfolge der Prüfungen', () => {
  it('chain: kette(N) = SHA-256(kette(N-1) ‖ head check value), stored per receipt', async () => {
    const v1 = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const v2 = await vg('B', 1, 'berta', [feld('a1', 'strasse', ['Alt 1'], ['Neu'])]);
    const r1 = einzeln(stand(), v1);
    const k1 = sha256Hex('' + sha256Hex(kanonisch(v1.kopf)));
    expect(r1.stand.kette).toBe(k1);
    const r2 = vorgangAnwenden(r1.stand, v2, 2, KT);
    expect(r2.stand.kette).toBe(sha256Hex(k1 + sha256Hex(kanonisch(v2.kopf))));
    expect(r2.stand.ketten).toEqual(['', k1, r2.stand.kette]);
  });

  it('the receipt number must be the next one', async () => {
    const v = await vg('A', 1, 'anna', []);
    expect(() => vorgangAnwenden(stand(), v, 2, KT)).toThrow(VorgangFehler);
  });

  it('a fork is reported: basis names a chain value the device did not get from here', async () => {
    const s0 = stand();
    const v1 = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const s1 = einzeln(s0, v1).stand;
    const gut = await vg('B', 1, 'berta', [], { basis: 1, basisKette: s1.ketten[1] ?? '' });
    expect(einzeln(s1, gut).stand.meldungen).toEqual([]);
    const falsch = await vg('B', 1, 'berta', [], { basis: 1, basisKette: 'ab'.repeat(32) });
    expect(einzeln(s1, falsch).stand.meldungen.join()).toMatch(/Gabelung/);
    const zuNeu = await vg('B', 1, 'berta', [], { basis: 9 });
    expect(einzeln(s1, zuNeu).stand.meldungen.join()).toMatch(/Gabelung/);
  });

  it('authenticity first: a failed check or another club is rejected and uses up no number', async () => {
    const s0 = stand();
    const v = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    for (const kt of [
      { tag: TAG, echtheit: 'Signatur stimmt nicht' },
      { tag: TAG, verein: 'v-anders' },
    ] as AnwendKontext[]) {
      const r = einzeln(s0, v, kt);
      expect(ausgangVon(r)?.art).toBe('abgelehnt');
      expect(wertAm(r.stand.bestand.objekte.get('p1')?.felder.nachname, TAG)).toBe('X');
      // a forged copy must not block the real number 1 of that device
      const echt = vorgangAnwenden(r.stand, v, 2, KT);
      expect(ausgangVon(echt)?.art).toBe('uebernommen');
    }
  });

  it('the asynchronous check feeds the context: a real signature passes, a changed head fails', async () => {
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
    const v = await vorgangSignieren(
      await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]),
      signierer,
    );
    expect(await vorgangEchtheit(v, punkt)).toBeUndefined();
    const gefaelscht = { ...v, kopf: { ...v.kopf, benutzer: 'mallory' } };
    const grund = await vorgangEchtheit(gefaelscht, punkt);
    expect(grund).toMatch(/Signatur/);
    const r = einzeln(stand(), gefaelscht, { tag: TAG, echtheit: grund ?? 'fehlt' });
    expect(ausgangVon(r)).toMatchObject({ art: 'abgelehnt' });
  });

  it('a redacted part cannot be applied', async () => {
    const v = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const r = einzeln(stand(), { ...v, teile: [null] });
    expect(ausgangVon(r)).toMatchObject({ art: 'abgelehnt' });
  });

  it('a creation with an existing id but another kind or reference is rejected, an equal one is fine', async () => {
    const s0 = stand();
    const gleichAnlegen: TeilInhalt = {
      typ: 'anlegen',
      objektId: 'p1',
      objektart: 'person',
      bezug: {},
    };
    expect(ausgangVon(einzeln(s0, await vg('A', 1, 'anna', [gleichAnlegen])))?.art).toBe('gleich');
    const anders: TeilInhalt = {
      typ: 'anlegen',
      objektId: 'p1',
      objektart: 'anschrift',
      bezug: {},
    };
    expect(ausgangVon(einzeln(s0, await vg('A', 1, 'anna', [anders])))?.art).toBe('abgelehnt');
  });

  it('a change of an unknown object is rejected as a whole (follow-up of a rejected creation)', async () => {
    const r = einzeln(stand(), await vg('A', 1, 'anna', [feld('gibt-es-nicht', 'x', [], ['1'])]));
    expect(ausgangVon(r)).toMatchObject({ art: 'abgelehnt' });
  });

  it('invalid entries are rejected, not thrown', async () => {
    const schlecht: TeilInhalt = {
      typ: 'feld',
      objektId: 'p1',
      feld: 'nachname',
      vorher: [e('X')],
      nachher: [{ ...e('Y'), gueltigAb: '2026-13-45' }],
    };
    // reading refuses such an entry, so it is slipped in behind the check values (the signature would catch it)
    const v = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const r = einzeln(stand(), {
      ...v,
      teile: [{ salz: v.teile[0]?.salz ?? '', inhalt: schlecht }],
    });
    expect(ausgangVon(r)).toMatchObject({ art: 'abgelehnt' });
  });

  it('kinds without effect on the stock are neutral, redaction is not applied yet', async () => {
    const s0 = stand();
    expect(ausgangVon(einzeln(s0, await vg('A', 1, 'anna', [], { art: 'regelstand' })))?.art).toBe(
      'gleich',
    );
    expect(ausgangVon(einzeln(s0, await vg('A', 1, 'anna', [], { art: 'schwaerzen' })))?.art).toBe(
      'abgelehnt',
    );
  });
});

describe('Anwenden: Nummern je Gerät', () => {
  it('a gap is held back, then applied at the place of the later receipt; a repeat does nothing', async () => {
    const s0 = stand();
    const a1 = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const a2 = await vg('A', 2, 'anna', [feld('a1', 'strasse', ['Alt 1'], ['Neu'])]);
    const r1 = einzeln(s0, a2);
    expect(r1.ergebnisse).toEqual([
      { kennung: 'A:2', ausgang: { art: 'gesendet', eingang: 1 }, zurueckgestellt: true },
    ]);
    expect(wertAm(r1.stand.bestand.objekte.get('a1')?.felder.strasse, TAG)).toBe('Alt 1');
    const r2 = vorgangAnwenden(r1.stand, a1, 2, KT);
    expect(r2.ergebnisse.map((x) => [x.kennung, x.ausgang.art])).toEqual([
      ['A:1', 'uebernommen'],
      ['A:2', 'uebernommen'],
    ]);
    expect(r2.stand.zurueck.size).toBe(0);
    // lines of the released one carry the receipt that released it
    expect(
      r2.stand.bestand.protokoll.filter((a) => a.vorgang === 'A:2').map((a) => a.eingang),
    ).toEqual([2]);
    const r3 = vorgangAnwenden(r2.stand, a2, 3, KT);
    expect(ausgangVon(r3)?.art).toBe('gleich');
    expect(r3.stand.bestand).toBe(r2.stand.bestand);
  });

  it('two different held-back copies of one number: both rejected, the device is stopped', async () => {
    const s0 = stand();
    const x = await vg('A', 2, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const y = await vg('A', 2, 'anna', [feld('p1', 'nachname', ['X'], ['Z'])]);
    const r1 = einzeln(s0, x);
    const r2 = vorgangAnwenden(r1.stand, y, 2, KT);
    expect(r2.ergebnisse.every((r) => r.ausgang.art === 'abgelehnt')).toBe(true);
    expect(r2.stand.zurueck.size).toBe(0);
    expect(r2.stand.meldungen.join()).toMatch(/zwei verschiedene Vorgänge mit Nummer 2/);
    const danach = vorgangAnwenden(r2.stand, await vg('A', 1, 'anna', []), 3, KT);
    expect(ausgangVon(danach)?.art).toBe('abgelehnt');
  });

  it('a held-back copy twice is the same, not a forgery', async () => {
    const x = await vg('A', 2, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const r1 = einzeln(stand(), x);
    const r2 = vorgangAnwenden(r1.stand, x, 2, KT);
    expect(ausgangVon(r2)?.art).toBe('gesendet');
    expect(r2.stand.zurueck.size).toBe(1);
    expect(r2.stand.meldungen).toEqual([]);
  });
});

describe('Anwenden: Recht an der Stelle in der Serverreihenfolge', () => {
  it('without rights objects everything is allowed (as today)', async () => {
    const r = einzeln(stand(), await vg('A', 1, 'irgendwer', [feld('t1', 'name', [], ['Voll'])]));
    expect(ausgangVon(r)?.art).toBe('uebernommen');
  });

  it('a page without write right: rejected, not a proposal, nothing changed', async () => {
    const s = mitRechten(stand());
    const r = einzeln(s, await vg('B', 1, 'berta', [feld('t1', 'name', [], ['Voll'])]));
    expect(ausgangVon(r)).toMatchObject({ art: 'abgelehnt' });
    expect(JSON.stringify(ausgangVon(r))).toMatch(/Schreibrecht/);
    expect(r.stand.bestand.protokoll).toHaveLength(s.bestand.protokoll.length);
    expect(r.stand.bestand.protokoll.some((a) => a.status === 'vorschlag')).toBe(false);
  });

  it('Z-17: a right withdrawn earlier in the server order rejects what the user wrote offline before', async () => {
    const s = mitRechten(stand());
    const alt = s.bestand.objekte.get('rechte:berta')?.felder.seiten ?? [];
    const entzug = await vg('R', 1, 'anna', [
      {
        typ: 'feld',
        objektId: 'rechte:berta',
        feld: 'seiten',
        vorher: alt,
        nachher: [e(rechteAlsText(KEINE_RECHTE))],
      },
    ]);
    const bertas = await vg('B', 1, 'berta', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const erst = vorgangAnwenden(einzeln(s, entzug).stand, bertas, 2, KT);
    expect(ausgangVon(erst)).toMatchObject({ art: 'abgelehnt' });
    expect(wertAm(erst.stand.bestand.objekte.get('p1')?.felder.nachname, TAG)).toBe('X');
    const spaeter = vorgangAnwenden(einzeln(s, bertas).stand, entzug, 2, KT);
    expect(ausgangVon(einzeln(s, bertas))?.art).toBe('uebernommen');
    expect(spaeter.stand.eingang).toBe(2);
    expect(wertAm(spaeter.stand.bestand.objekte.get('p1')?.felder.nachname, TAG)).toBe('Y');
  });

  it('Z-18: one part without right rejects the whole transaction, nothing is half applied', async () => {
    const s = mitRechten(stand());
    const r = einzeln(
      s,
      await vg('B', 1, 'berta', [
        feld('a1', 'strasse', ['Alt 1'], ['Neu']),
        feld('m1', 'zahlart', ['s'], ['b']), // allowed with „Mitglieder“ (decision 1)
        feld('mandat1', 'ruecklastschriftAm', [], ['2026-11-01']), // needs „Mandate“ or „Rückstände“
      ]),
    );
    expect(ausgangVon(r)).toMatchObject({ art: 'abgelehnt' });
    expect(wertAm(r.stand.bestand.objekte.get('a1')?.felder.strasse, TAG)).toBe('Alt 1');
  });

  it("Z-20: raising one's own rights without „Benutzer und Rechte verwalten“ is rejected", async () => {
    const s = mitRechten(stand());
    const alt = s.bestand.objekte.get('rechte:berta')?.felder.seiten ?? [];
    const v = await vg('B', 1, 'berta', [
      {
        typ: 'feld',
        objektId: 'rechte:berta',
        feld: 'seiten',
        vorher: alt,
        nachher: [e(rechteAlsText(alleRechte()))],
      },
    ]);
    expect(ausgangVon(einzeln(s, v))).toMatchObject({ art: 'abgelehnt' });
  });
});

describe('Anwenden: Vorschläge und Entscheidungen', () => {
  async function mitVorschlag(s0: AnwendStand) {
    const a = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const b = await vg('B', 1, 'berta', [feld('p1', 'nachname', ['X'], ['Z'])]);
    let s = einzeln(s0, a).stand;
    s = einzeln(s, b).stand;
    return s;
  }

  it('the author of a proposal decides it without the right „Vorschläge“; another user needs it', async () => {
    const s = await mitVorschlag(mitRechten(stand()));
    const id = 'B:1:0';
    const fremd = await vg('C', 1, 'carl', [feld('p1', 'nachname', ['Y'], ['Z'])], {
      art: 'entscheidung',
      bezugVorschlag: id,
    });
    expect(ausgangVon(einzeln(s, fremd))).toMatchObject({ art: 'abgelehnt' });
    expect(JSON.stringify(ausgangVon(einzeln(s, fremd)))).toMatch(/vorschlaege/);
    const eigen = await vg('B', 2, 'berta', [feld('p1', 'nachname', ['Y'], ['Z'])], {
      art: 'entscheidung',
      bezugVorschlag: id,
    });
    const r = einzeln(s, eigen);
    expect(ausgangVon(r)?.art).toBe('uebernommen');
    expect(r.stand.bestand.protokoll.find((a) => a.id === id)?.status).toBe('uebernommen');
    expect(wertAm(r.stand.bestand.objekte.get('p1')?.felder.nachname, TAG)).toBe('Z');
    expect(r.stand.bestand.protokoll.at(-1)).toMatchObject({
      vorschlagId: id,
      eingang: 3,
      vorgang: 'B:2',
    });
  });

  it('an unknown proposal, wrong parts or no reference are rejected', async () => {
    const s = await mitVorschlag(stand());
    const ohne = await vg('C', 1, 'carl', [], { art: 'entscheidung' });
    expect(ausgangVon(einzeln(s, ohne))).toMatchObject({ art: 'abgelehnt' });
    const unbekannt = await vg('C', 1, 'carl', [], {
      art: 'entscheidung',
      bezugVorschlag: 'X:9:9',
    });
    expect(ausgangVon(einzeln(s, unbekannt))).toMatchObject({ art: 'abgelehnt' });
    const falsch = await vg('C', 1, 'carl', [feld('a1', 'strasse', [], ['x'])], {
      art: 'entscheidung',
      bezugVorschlag: 'B:1:0',
    });
    expect(ausgangVon(einzeln(s, falsch))).toMatchObject({ art: 'abgelehnt' });
  });

  it('a decision whose field changed meanwhile becomes a proposal itself, the first stays open', async () => {
    const s = await mitVorschlag(stand());
    const d = await vg('C', 1, 'carl', [feld('p1', 'nachname', ['Q'], ['Z'])], {
      art: 'entscheidung',
      bezugVorschlag: 'B:1:0',
    });
    const r = einzeln(s, d);
    expect(ausgangVon(r)?.art).toBe('vorschlag');
    expect(r.stand.bestand.protokoll.find((a) => a.id === 'B:1:0')?.status).toBe('vorschlag');
    expect(r.stand.bestand.protokoll.filter((a) => a.status === 'vorschlag')).toHaveLength(2);
  });

  it('a whole transaction in proposals is refused as a whole, never field by field', async () => {
    const s0 = stand();
    const lauf = (geraet: string, id: string) =>
      vg(
        geraet,
        1,
        geraet === 'A' ? 'anna' : 'berta',
        [
          { typ: 'anlegen', objektId: id, objektart: 'kontobuchung', bezug: {} },
          feld(id, 'betrag', [], ['3000']),
          feld('p1', 'nachname', ['X'], ['Y']),
        ],
        { atomar: true, eindeutig: [EINDEUTIG.soll('z1', '2027')] },
      );
    const s1 = einzeln(s0, await lauf('A', 'b1')).stand;
    const r2 = einzeln(s1, await lauf('B', 'b2'));
    expect(ausgangVon(r2)).toMatchObject({ art: 'vorschlag' });
    expect(r2.stand.bestand.objekte.has('b2')).toBe(false);
    expect(r2.stand.gruppen.has('B:1')).toBe(true);
    const offen = r2.stand.bestand.protokoll.filter((a) => a.status === 'vorschlag');
    expect(offen.map((a) => a.id)).toEqual(['B:1:1', 'B:1:2']);
    expect(
      offen.every((a) => a.eingang === 2 && a.vorgang === 'B:1' && a.ergebnis === 'vorschlag'),
    ).toBe(true);
    const bestaetigen = await vg('B', 2, 'berta', [feld('p1', 'nachname', ['Y'], ['Z'])], {
      art: 'entscheidung',
      bezugVorschlag: 'B:1:2',
    });
    expect(ausgangVon(einzeln(r2.stand, bestaetigen))).toMatchObject({ art: 'abgelehnt' });
    const verwerfen = await vg('B', 2, 'berta', [], {
      art: 'entscheidung',
      bezugVorschlag: 'B:1:1',
    });
    const r3 = einzeln(r2.stand, verwerfen);
    expect(ausgangVon(r3)?.art).toBe('uebernommen');
    expect(r3.stand.bestand.protokoll.filter((a) => a.status === 'vorschlag')).toHaveLength(0);
    expect(r3.stand.bestand.protokoll.filter((a) => a.status === 'verworfen')).toHaveLength(2);
  });
});

describe('Anwenden: Eindeutigkeit und neue Nummern', () => {
  it('keys are compared normalised: numbers without leading zeros, references ignoring case', () => {
    expect(eindeutigNormal('mitgliedsnummer:0124')).toBe('mitgliedsnummer:124');
    expect(EINDEUTIG.mandatsreferenz('BV-1')).toBe('mandatsreferenz:bv-1');
    expect(EINDEUTIG.soll('z1', '2027')).toBe('soll:z1:2027');
    expect(EINDEUTIG.storno('b1')).toBe('storno:b1');
  });

  it('a number already taken in the imported stock: the next free one, also past numbers only the keys know', async () => {
    let b = stand().bestand;
    b = objektAnlegen(b, 'm0', 'mitgliedschaft');
    b = aendern(b, 's-9', 'm0', 'mitgliedsnummer', [e('0099')], { am: AM });
    const s0 = anwendStandNeu(b, ['mitgliedsnummer:0099', 'mitgliedsnummer:0100']);
    const v = await vg(
      'A',
      1,
      'anna',
      [
        { typ: 'anlegen', objektId: 'mx', objektart: 'mitgliedschaft', bezug: {} },
        feld('mx', 'mitgliedsnummer', [], ['0099']),
      ],
      { eindeutig: ['mitgliedsnummer:0099'] },
    );
    const r = einzeln(s0, v);
    expect(ausgangVon(r)).toEqual({ art: 'nummer-neu', alt: '0099', neu: '0101' });
    expect(wertAm(r.stand.bestand.objekte.get('mx')?.felder.mitgliedsnummer, TAG)).toBe('0101');
    expect(r.stand.eindeutig.get('mitgliedsnummer:101')).toBe('A:1');
    // the next arrival cannot get 101 again
    const w = await vg(
      'B',
      1,
      'berta',
      [
        { typ: 'anlegen', objektId: 'my', objektart: 'mitgliedschaft', bezug: {} },
        feld('my', 'mitgliedsnummer', [], ['0101']),
      ],
      { eindeutig: ['mitgliedsnummer:0101'] },
    );
    expect(ausgangVon(einzeln(r.stand, w))).toEqual({
      art: 'nummer-neu',
      alt: '0101',
      neu: '0102',
    });
  });

  it('a mandate reference keeps its spelling, only the running number grows', async () => {
    const s0 = anwendStandNeu(stand().bestand, [
      'mandatsreferenz:BV-7-1',
      'mandatsreferenz:BV-7-2',
    ]);
    const v = await vg(
      'A',
      1,
      'anna',
      [
        { typ: 'anlegen', objektId: 'd1', objektart: 'mandat', bezug: {} },
        feld('d1', 'referenz', [], ['Bv-7-1']),
      ],
      { eindeutig: ['mandatsreferenz:Bv-7-1'] },
    );
    expect(ausgangVon(einzeln(s0, v))).toEqual({ art: 'nummer-neu', alt: 'Bv-7-1', neu: 'Bv-7-3' });
  });

  it('the same number held by the same transaction is no clash (a repeat)', async () => {
    const s0 = stand();
    const v = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])], {
      eindeutig: ['mitgliedsnummer:5'],
    });
    const r = einzeln(s0, v);
    expect(r.stand.eindeutig.get('mitgliedsnummer:5')).toBe('A:1');
  });

  it('another key held elsewhere makes the whole transaction a proposal, nothing is registered', async () => {
    const s0 = anwendStandNeu(stand().bestand, ['storno:b1']);
    const v = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])], {
      eindeutig: ['storno:b1', 'storno:b2'],
    });
    const r = einzeln(s0, v);
    expect(ausgangVon(r)).toMatchObject({ art: 'vorschlag' });
    expect(r.stand.eindeutig.has('storno:b2')).toBe(false);
  });

  it('a conflict without any field part has nothing to propose: rejected', async () => {
    const s0 = anwendStandNeu(stand().bestand, ['storno:b1']);
    const v = await vg(
      'A',
      1,
      'anna',
      [{ typ: 'anlegen', objektId: 'neu', objektart: 'person', bezug: {} }],
      {
        eindeutig: ['storno:b1'],
      },
    );
    expect(ausgangVon(einzeln(s0, v))).toMatchObject({ art: 'abgelehnt' });
  });

  it('a precondition is the check value of the field now', async () => {
    const s0 = stand();
    const lesen = s0.bestand.objekte.get('p1')?.felder.nachname ?? [];
    const gut = await vg('A', 1, 'anna', [feld('a1', 'strasse', ['Alt 1'], ['Neu'])], {
      voraussetzungen: [{ objektId: 'p1', feld: 'nachname', pruef: voraussetzungPruef(lesen) }],
    });
    expect(ausgangVon(einzeln(s0, gut))?.art).toBe('uebernommen');
    const schlecht = await vg('A', 1, 'anna', [feld('a1', 'strasse', ['Alt 1'], ['Neu'])], {
      voraussetzungen: [
        { objektId: 'p1', feld: 'nachname', pruef: voraussetzungPruef([e('anders')]) },
      ],
    });
    expect(ausgangVon(einzeln(s0, schlecht))?.art).toBe('vorschlag');
  });
});

describe('Anwenden: ein Stand, ein Prüfwert', () => {
  it('equal after the same transactions, different after another outcome', async () => {
    const v = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]);
    const a = einzeln(stand(), v).stand;
    const b = einzeln(stand(), v).stand;
    expect(standPruefwert(a)).toBe(standPruefwert(b));
    const w = await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Z'])]);
    expect(standPruefwert(einzeln(stand(), w).stand)).not.toBe(standPruefwert(a));
    expect(standPruefwert(stand())).not.toBe(standPruefwert(a));
  });
});

describe('Ausgang in Worten', () => {
  it('words every outcome in German', () => {
    expect(ausgangText({ art: 'gesendet' })).toBe('gesendet');
    expect(ausgangText({ art: 'gesendet', eingang: 41 })).toBe('gesendet (Eingang 41)');
    expect(ausgangText({ art: 'uebernommen' })).toBe('übernommen');
    expect(ausgangText({ art: 'gleich' })).toMatch(/nichts zu tun/);
    expect(ausgangText({ art: 'vorschlag' })).toBe('nur noch ein Vorschlag – bitte prüfen');
    expect(ausgangText({ art: 'vorschlag', grund: 'Feld inzwischen geändert' })).toBe(
      'nur noch ein Vorschlag – bitte prüfen (Feld inzwischen geändert)',
    );
    expect(ausgangText({ art: 'abgelehnt', grund: 'ohne Schreibrecht für mandate' })).toBe(
      'abgelehnt: ohne Schreibrecht für mandate',
    );
    expect(ausgangText({ art: 'nummer-neu', alt: '0124', neu: '0125' })).toBe(
      'Nummer neu vergeben: 0125 (deine Nummer 0124 war schon vergeben)',
    );
  });
});

describe('Seite eines Objekts', () => {
  it('every answer names real pages; it agrees with the actions the pages use', () => {
    const arten = [
      'person',
      'anschrift',
      'kontakt',
      'mitgliedschaft',
      'teilnahme',
      'beitragszuordnung',
      'abteilung',
      'beitragsart',
      'beitragssatz',
      'bankverbindung',
      'mandat',
      'ehrung',
      'kontobuchung',
      'dokument',
      'verein',
      'auswertung',
      'einwilligung',
      'mahnung',
      'einzug',
      'rechte',
    ] as const;
    for (const art of arten) {
      const a = seiteVon(art);
      if (a === 'rechte-verwalten') expect(art).toBe('rechte');
      else {
        expect(a.length, art).toBeGreaterThan(0);
        for (const s of a) {
          expect(istRechteSeite(s), `${art}: ${s}`).toBe(true);
          expect(RECHTE_SEITEN).toContain(s);
        }
      }
    }
    let b = LEERER_BESTAND;
    for (const [id, art] of [
      ['p', 'person'],
      ['m', 'mitgliedschaft'],
      ['v', 'verein'],
      ['bs', 'beitragssatz'],
    ] as const)
      b = objektAnlegen(b, id, art);
    expect(seiteVon('person', 'nachname')).toEqual(aktionSeiten(b, 'feld-aendern', 'p'));
    expect(seiteVon('verein', 'name')).toEqual(aktionSeiten(b, 'feld-aendern', 'v'));
    expect([...seiteVon('mitgliedschaft', 'beitrag')].sort()).toEqual(
      aktionSeiten(b, 'feld-aendern', 'm').sort(),
    );
    expect(seiteVon('beitragssatz', 'betragJahr')).toEqual(aktionSeiten(b, 'beitrag-aendern'));
    expect(seiteVon('einwilligung')).toEqual(AKTION_SEITE['einwilligung.erteilen']);
    expect(seiteVon('person', 'zusammengefuehrtMit')).toEqual(['dubletten']);
    expect(seiteVon('person', 'anonymisiertAm')).toEqual(AKTION_SEITE['person.anonymisieren']);
    // owner decision 1: the write right of „Mitglieder“ may also change the Zahlart
    expect([...seiteVon('mitgliedschaft', 'zahlart')].sort()).toEqual(
      ['einzug', 'mitglieder', 'ohne-zahlart'].sort(),
    );
    // MIT-4: „Ohne Zahlart“ is enough for the Zahlart only; the payer needs „Mandate“ or the member page
    for (const feld of ['eintritt', 'austritt', 'art', 'mitgliedsnummer'])
      expect(seiteVon('mitgliedschaft', feld)).toEqual(['mitglieder']);
    expect([...seiteVon('mitgliedschaft', 'zahlerPersonId')].sort()).toEqual([
      'mandate',
      'mitglieder',
    ]);
    expect(seiteVon('mitgliedschaft', 'zahlart')).toEqual(
      expect.arrayContaining([...(AKTION_SEITE['zahlart-nachtragen'] ?? [])]),
    );
    expect(seiteVon('auswertung', 'definition', 'auswertung:geburtstage')).toEqual(['geburtstage']);
    expect(seiteVon('auswertung', 'definition', 'einstellungen')).toEqual(
      AKTION_SEITE['einstellung-aendern'],
    );
    expect(seiteVon('rechte', 'seiten')).toBe('rechte-verwalten');
  });
});

describe('Eintrag am Tag: bei Gleichstand entscheidet die Listenstelle, nicht die Uhr', () => {
  it('a wrong device clock does not decide', () => {
    const frueh = { ...e('alt'), gueltigAb: '2026-11-20', erfasstAm: '2028-01-01T00:00:00' };
    const spaet = { ...e('neu'), gueltigAb: '2026-11-20', erfasstAm: '2026-11-20T09:00:00' };
    expect(eintragAm([frueh, spaet], '2026-11-21')?.wert).toBe('neu');
    expect(eintragAm([spaet, frueh], '2026-11-21')?.wert).toBe('alt');
    // a known start still beats an unknown one
    expect(
      eintragAm([{ ...e('ab'), gueltigAb: '2026-01-01' }, e('offen')], '2026-11-21')?.wert,
    ).toBe('ab');
  });
});

describe('Neue Felder der Änderung', () => {
  const basis = {
    id: 'x',
    objektId: 'o',
    feld: 'f',
    vorher: [],
    nachher: [],
    erfasstAm: AM,
    quelle: 'app',
    status: 'angewendet',
  };
  it('are read strictly with the stock', () => {
    const ok = aenderungLesen({ ...basis, eingang: 7, vorgang: 'A:1', ergebnis: 'angewendet' }, 0);
    expect(ok.eingang).toBe(7);
    expect(() => aenderungLesen({ ...basis, eingang: 0 }, 0)).toThrow();
    expect(() => aenderungLesen({ ...basis, eingang: '7' }, 0)).toThrow();
    expect(() => aenderungLesen({ ...basis, ergebnis: 'gleich' }, 0)).toThrow();
    expect(() => aenderungLesen({ ...basis, vorgang: 5 }, 0)).toThrow();
    expect(() => aenderungLesen({ ...basis, dazu: 1 }, 0)).toThrow();
    expect(aenderungLesen(basis, 0)).toEqual(basis);
  });

  it('stay out of the exchange file bv-austausch:1', async () => {
    const s = einzeln(stand(), await vg('A', 1, 'anna', [feld('p1', 'nachname', ['X'], ['Y'])]));
    const b: Bestand = s.stand.bestand;
    expect(b.protokoll.some((a) => a.eingang !== undefined)).toBe(true);
    const paket = await aenderungenExportieren(b, undefined, 'Gerät A', AM);
    expect(paket.aenderungen.length).toBeGreaterThan(0);
    for (const a of paket.aenderungen) expect(Object.keys(a)).not.toContain('eingang');
    expect(() => austauschLesen(austauschText(paket))).not.toThrow();
    expect(vorgangKennung({ geraet: 'A', nr: 1 })).toBe('A:1');
  });
});
