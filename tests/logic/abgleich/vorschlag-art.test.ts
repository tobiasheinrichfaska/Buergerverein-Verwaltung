// The transaction kind „vorschlag“: what a device did offline under a lock that was lifted comes in as proposals
// (nothing changes), one open proposal per field, decided one by one — not as a group.
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  vorgangAnwenden,
  type AnwendKontext,
} from '../../../src/logic/abgleich/anwenden';
import { vorschlagsListe } from '../../../src/logic/abgleich/vorschlaege';
import {
  vorgangErzeugen,
  type TeilInhalt,
  type Vorgang,
} from '../../../src/logic/abgleich/vorgang';
import { aendern, objektAnlegen, vorschlagPruefen } from '../../../src/logic/modell/bestand';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { LEERER_BESTAND, type Eintrag } from '../../../src/logic/modell/typen';
import { alleRechte, rechteSetzen, KEINE_RECHTE } from '../../../src/logic/rechte/rechte';

const AM = '2026-11-21T10:00:00';
const TAG = '2026-11-21';
const KT: AnwendKontext = { tag: TAG };
const e = (wert: Eintrag['wert']): Eintrag => ({ wert, erfasstAm: AM, quelle: 'app' });
const feld = (objektId: string, f: string, vorher: string[], nachher: string[]): TeilInhalt => ({
  typ: 'feld',
  objektId,
  feld: f,
  vorher: vorher.map(e),
  nachher: nachher.map(e),
});
const vg = (nr: number, benutzer: string, teile: TeilInhalt[], grund?: string): Promise<Vorgang> =>
  vorgangErzeugen(
    {
      verein: 'v-1',
      geraet: 'g1',
      nr,
      basis: 0,
      basisKette: '',
      benutzer,
      seite: 'vorschlaege',
      art: 'vorschlag',
      geraetezeit: AM,
      ...(grund !== undefined ? { grund } : {}),
      teile,
    },
    () => new Uint8Array(16).fill(3),
  );

function stand() {
  let b = objektAnlegen(LEERER_BESTAND, 'p1', 'person');
  b = aendern(b, 's-1', 'p1', 'nachname', [e('Alt')], { am: AM });
  return anwendStandNeu(b);
}

describe('transaction kind „vorschlag“', () => {
  it('turns every field part into an open proposal and changes nothing', async () => {
    const v = await vg(
      1,
      'anna',
      [feld('p1', 'nachname', ['Alt'], ['Neu']), feld('p1', 'vorname', [], ['Vera'])],
      'von bob (Gerät g9), 3 Änderungen',
    );
    const r = vorgangAnwenden(stand(), v, 1, KT);
    expect(r.ergebnisse[0]?.ausgang.art).toBe('vorschlag');
    const b = r.stand.bestand;
    expect(wertAm(b.objekte.get('p1')?.felder.nachname, TAG)).toBe('Alt');
    const z = vorschlagsListe(b, TAG, r.stand.gruppen);
    expect(z.map((x) => x.feld).sort()).toEqual(['nachname', 'vorname']);
    // decided one by one: no group
    expect(r.stand.gruppen.size).toBe(0);
    expect(z.every((x) => !x.gruppe)).toBe(true);
    expect(z[0]?.grund).toContain(
      'Offline-Änderung einer aufgehobenen Sperre: von bob (Gerät g9), 3 Änderungen',
    );
    expect(z[0]?.wer).toBe('anna');
    // the proposal shows before / now / proposed
    const nachname = z.find((x) => x.feld === 'nachname');
    const p = vorschlagPruefen(b, nachname?.id ?? '');
    expect(p.vorgeschlagen.map((x) => x.wert)).toEqual(['Neu']);
    expect(p.jetzt.map((x) => x.wert)).toEqual(['Alt']);
  });
  it('missing objects are created empty (a member created offline can be taken over field by field)', async () => {
    const v = await vg(1, 'anna', [
      { typ: 'anlegen', objektId: 'p2', objektart: 'person', bezug: {} },
      feld('p2', 'nachname', [], ['Neu']),
    ]);
    const r = vorgangAnwenden(stand(), v, 1, KT);
    const o = r.stand.bestand.objekte.get('p2');
    expect(o?.art).toBe('person');
    expect(o?.felder.nachname ?? []).toEqual([]);
    expect(vorschlagsListe(r.stand.bestand, TAG).map((x) => [x.objektId, x.feld])).toEqual([
      ['p2', 'nachname'],
    ]);
  });
  it('users, devices, rights and keys are refused; so is a transaction with nothing to propose', async () => {
    for (const art of ['benutzer', 'geraet', 'rechte', 'schluessel', 'verein'] as const) {
      const v = await vg(1, 'anna', [
        { typ: 'anlegen', objektId: `${art}:x`, objektart: art, bezug: {} },
        feld(`${art}:x`, 'status', [], ['aktiv']),
      ]);
      const r = vorgangAnwenden(stand(), v, 1, KT);
      expect(r.ergebnisse[0]?.ausgang.art, art).toBe('abgelehnt');
    }
    const leer = await vg(1, 'anna', [
      { typ: 'anlegen', objektId: 'p3', objektart: 'person', bezug: {} },
    ]);
    expect(vorgangAnwenden(stand(), leer, 1, KT).ergebnisse[0]?.ausgang.art).toBe('abgelehnt');
  });
  it('the taking-in user needs the right for the page „Vorschläge“ once rights are on', async () => {
    const w = { am: AM, von: 'anna' };
    let s = stand();
    let b = rechteSetzen(s.bestand, 'r1', 'anna', 'anna', alleRechte(), TAG, w);
    b = rechteSetzen(b, 'r2', 'anna', 'berta', KEINE_RECHTE, TAG, w);
    s = { ...s, bestand: b };
    const ohne = await vg(1, 'berta', [feld('p1', 'nachname', ['Alt'], ['Neu'])]);
    expect(vorgangAnwenden(s, ohne, 1, KT).ergebnisse[0]?.ausgang.art).toBe('abgelehnt');
    const mit = await vg(1, 'anna', [feld('p1', 'nachname', ['Alt'], ['Neu'])]);
    expect(vorgangAnwenden(s, mit, 1, KT).ergebnisse[0]?.ausgang.art).toBe('vorschlag');
  });
});
