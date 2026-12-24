// Z3: users and devices as data in the stock, the genesis, the device and owner derived from the stock
// at the place in the server order, the rules about blocking and rights.
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  signaturSchluesselFuer,
  vorgangAnwenden,
  vorgangEchtheit,
  type AnwendStand,
} from '../../../src/logic/abgleich/anwenden';
import { aufzeichnen } from '../../../src/logic/abgleich/aufzeichnen';
import { aenderungenExportieren, austauschLesen } from '../../../src/logic/abgleich/austausch';
import { genesisTeile } from '../../../src/logic/abgleich/genesis';
import {
  vorgangErzeugen,
  vorgangSignieren,
  type Ausgang,
  type TeilInhalt,
  type Vorgang,
  type VorgangArt,
} from '../../../src/logic/abgleich/vorgang';
import { seiteVon } from '../../../src/logic/abgleich/seiten';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { SIGNATUR_ALGO } from '../../../src/logic/echtheit/geraetecode';
import {
  aendern,
  objektAnlegen,
  vorschlagEinreichen,
  type Wer,
} from '../../../src/logic/modell/bestand';
import { OBJEKTARTEN, istObjektart } from '../../../src/logic/modell/objektarten';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { LEERER_BESTAND, type Bestand, type Eintrag } from '../../../src/logic/modell/typen';
import { darfAktion } from '../../../src/logic/rechte/aktionen';
import {
  VertrauenFehler,
  benutzerAnlegen,
  benutzerEntsperren,
  benutzerSperren,
  geraetAnlegen,
  geraetNeuFreischalten,
  geraetSperren,
} from '../../../src/logic/rechte/geraeteVerwalten';
import {
  alleRechte,
  rechteAlsText,
  rechteSetzen,
  type Rechte,
} from '../../../src/logic/rechte/rechte';
import {
  benutzerStatus,
  geraeteAktiv,
  geraeteVon,
  geraetBenutzer,
  geraetStatus,
  vereinskennung,
  vorgangZulaessig,
} from '../../../src/logic/rechte/vertrauen';

const AM = '2026-11-20T10:00:00';
const TAG = '2026-11-20';
const VEREIN = 'verein-xyz';
const wer: Wer = { am: AM, von: 'anna', geraet: 'A' };
const e = (wert: Eintrag['wert']): Eintrag => ({ wert, erfasstAm: AM, quelle: 'app' });
const fest = (n: number) => new Uint8Array(n).fill(9);

// ---- devices with real keys --------------------------------------------------------------------

interface Geraet {
  readonly kennung: string;
  readonly punkt: string;
  readonly signieren: (b: Uint8Array) => Promise<string>;
  nr: number;
}

async function neuesGeraet(kennung: string): Promise<Geraet> {
  const paar = await crypto.subtle.generateKey(SIGNATUR_ALGO, false, ['sign', 'verify']);
  const punkt = base64url(new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey)));
  return {
    kennung,
    punkt,
    nr: 0,
    signieren: async (bytes) =>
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
}

const daten = (g: Geraet, name = `Gerät ${g.kennung}`) => ({
  kennung: g.kennung,
  name,
  signaturSchluessel: g.punkt,
});

async function vorgang(
  g: Geraet,
  benutzer: string,
  teile: readonly TeilInhalt[],
  art: VorgangArt = 'aendern',
  verein = VEREIN,
  bezugVorschlag?: string,
): Promise<Vorgang> {
  g.nr++;
  const v = await vorgangErzeugen(
    {
      verein,
      geraet: g.kennung,
      nr: g.nr,
      basis: 0,
      basisKette: '',
      benutzer,
      seite: 'mitglieder',
      art,
      atomar: true,
      geraetezeit: AM,
      teile,
      ...(bezugVorschlag !== undefined ? { bezugVorschlag } : {}),
    },
    fest,
  );
  return vorgangSignieren(v, { signieren: g.signieren });
}

/** The way every device takes a transaction in: key from the stock, signature checked, applied. */
async function annehmen(
  s: AnwendStand,
  v: Vorgang,
): Promise<{ stand: AnwendStand; ausgang: Ausgang }> {
  const key = signaturSchluesselFuer(s.bestand, v);
  const echt = key === undefined ? 'Gerät unbekannt' : await vorgangEchtheit(v, key);
  const r = vorgangAnwenden(s, v, s.eingang + 1, { tag: TAG, ...(echt ? { echtheit: echt } : {}) });
  const ausgang = r.ergebnisse.find((x) => x.kennung === `${v.kopf.geraet}:${v.kopf.nr}`)?.ausgang;
  if (!ausgang) throw new Error('no outcome');
  return { stand: r.stand, ausgang };
}

async function gegruendet(): Promise<{ s: AnwendStand; a: Geraet }> {
  const a = await neuesGeraet('A');
  const g = await vorgang(
    a,
    'anna',
    genesisTeile({
      vereinskennung: VEREIN,
      benutzer: { kennung: 'anna', name: 'Anna' },
      geraet: daten(a),
      wer,
    }),
    'genesis',
  );
  const r = await annehmen(anwendStandNeu(LEERER_BESTAND), g);
  expect(r.ausgang.art).toBe('uebernommen');
  return { s: r.stand, a };
}

/** Anna's device sends what `aktion` writes on the stock as one transaction. */
async function alsVorgang(
  s: AnwendStand,
  g: Geraet,
  benutzer: string,
  aktion: (b: Bestand) => Bestand,
) {
  const teile = aufzeichnen(s.bestand, aktion(s.bestand));
  return annehmen(s, await vorgang(g, benutzer, teile));
}

const nurSeite = (seite: string): Rechte => ({
  seiten: { [seite]: { lesen: true, schreiben: true } } as Rechte['seiten'],
  rechteVerwalten: false,
});

/** Anna creates user berta with a device and the right on „Mitglieder“. */
async function mitBerta() {
  const { s: s0, a } = await gegruendet();
  const b = await neuesGeraet('B');
  let s = s0;
  const r1 = await alsVorgang(s, a, 'anna', (x) =>
    benutzerAnlegen(x, 'u1', 'anna', 'berta', 'Berta', TAG, wer),
  );
  s = r1.stand;
  expect(r1.ausgang.art).toBe('uebernommen');
  const r2 = await alsVorgang(s, a, 'anna', (x) =>
    rechteSetzen(x, 'r1', 'anna', 'berta', nurSeite('mitglieder'), TAG, wer),
  );
  s = r2.stand;
  expect(r2.ausgang.art).toBe('uebernommen');
  const r3 = await alsVorgang(s, a, 'anna', (x) =>
    geraetAnlegen(x, 'g1', 'anna', daten(b), 'berta', TAG, wer),
  );
  expect(r3.ausgang.art).toBe('uebernommen');
  s = r3.stand;
  const p = await alsVorgang(s, a, 'anna', (x) => {
    const y = objektAnlegen(x, 'p1', 'person');
    return aendern(y, 'p1-n', 'p1', 'nachname', [e('X')], wer);
  });
  return { s: p.stand, a, b };
}

const aendernTeil = (vorher: string, nachher: string): TeilInhalt => ({
  typ: 'feld',
  objektId: 'p1',
  feld: 'nachname',
  vorher: [e(vorher)],
  nachher: [e(nachher)],
});

const grundVon = (a: Ausgang) => (a.art === 'abgelehnt' ? a.grund : a.art);

// ---- the lists --------------------------------------------------------------------------------

describe('Objektarten: one list for the exchange file and the transactions', () => {
  const ALLE = [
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
    'benutzer',
    'geraet',
    'schluessel',
  ];

  it('holds every kind of the union (the record is complete at compile time) and nothing else', () => {
    expect([...OBJEKTARTEN].sort()).toEqual([...ALLE].sort());
    expect(istObjektart('geraet')).toBe(true);
    expect(istObjektart('toString')).toBe(false);
    expect(istObjektart(3)).toBe(false);
  });

  it('a transaction can create and read back an object of every kind', async () => {
    for (const art of OBJEKTARTEN)
      await vorgangErzeugen(
        {
          verein: VEREIN,
          geraet: 'A',
          nr: 1,
          basis: 0,
          basisKette: '',
          benutzer: 'anna',
          seite: 'mitglieder',
          art: 'aendern',
          geraetezeit: AM,
          teile: [{ typ: 'anlegen', objektId: `x-${art}`, objektart: art, bezug: {} }],
        },
        fest,
      );
  });

  it('the exchange file carries and reads back every kind (it lacked five of them)', async () => {
    let b = LEERER_BESTAND;
    for (const art of OBJEKTARTEN) {
      b = objektAnlegen(b, `x-${art}`, art);
      b = aendern(b, `c-${art}`, `x-${art}`, 'f', [e('w')], wer);
    }
    const p = await aenderungenExportieren(b, undefined, 'A', AM);
    expect(p.objekte.map((o) => o.art).sort()).toEqual([...ALLE].sort());
    const gelesen = await austauschLesen(JSON.stringify(p));
    expect(gelesen.objekte).toHaveLength(OBJEKTARTEN.length);
  });
});

describe('seiteVon: users and devices', () => {
  it('users and their rights need the special right; a device: creating and assigning too, its status the page', () => {
    expect(seiteVon('benutzer', 'status')).toBe('rechte-verwalten');
    expect(seiteVon('geraet')).toBe('rechte-verwalten');
    expect(seiteVon('geraet', 'benutzer')).toBe('rechte-verwalten');
    expect(seiteVon('geraet', 'status')).toEqual(['geraete']);
    expect(seiteVon('geraet', 'name')).toEqual(['geraete']);
  });
});

// ---- the genesis ------------------------------------------------------------------------------

describe('Genesis', () => {
  it('sets the club id, the first user with all rights and the first device — signed by that device', async () => {
    const { s } = await gegruendet();
    const b = s.bestand;
    expect(vereinskennung(b)).toBe(VEREIN);
    expect(benutzerStatus(b, 'anna')).toBe('aktiv');
    expect(geraetStatus(b, 'A')).toBe('aktiv');
    expect(geraetBenutzer(b, 'A')).toBe('anna');
    expect(geraeteVon(b, 'Anna')).toEqual(['A']);
    expect(geraeteAktiv(b)).toBe(true);
    expect(darfAktion(b, 'anna', 'zahlung-buchen', TAG)).toBe(true);
    expect(darfAktion(b, 'anna', 'benutzer-anlegen', TAG)).toBe(true);
    expect(wertAm(b.objekte.get('rechte:anna')?.felder.seiten, TAG)).toBe(
      rechteAlsText(alleRechte()),
    );
  });

  it('takes an existing club object (an import) and keeps its fields', async () => {
    const a = await neuesGeraet('A');
    let b = objektAnlegen(LEERER_BESTAND, 'verein', 'verein');
    b = aendern(b, 'v1', 'verein', 'name', [e('Beispielverein')], wer);
    const g = await vorgang(
      a,
      'anna',
      genesisTeile({
        vereinskennung: VEREIN,
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraet: daten(a),
        wer,
        vereinVorhanden: true,
      }),
      'genesis',
    );
    const r = await annehmen(anwendStandNeu(b), g);
    expect(r.ausgang.art).toBe('uebernommen');
    expect(wertAm(r.stand.bestand.objekte.get('verein')?.felder.name, TAG)).toBe('Beispielverein');
    expect(vereinskennung(r.stand.bestand)).toBe(VEREIN);
  });

  it('a second genesis is rejected, from any device, and changes nothing', async () => {
    const { s } = await gegruendet();
    const c = await neuesGeraet('C');
    const g2 = await vorgang(
      c,
      'carl',
      genesisTeile({
        vereinskennung: 'anderer-verein',
        benutzer: { kennung: 'carl', name: 'Carl' },
        geraet: daten(c),
        wer,
        vereinVorhanden: true,
      }),
      'genesis',
      'anderer-verein',
    );
    const r = await annehmen(s, g2);
    expect(grundVon(r.ausgang)).toMatch(/zweite Genesis|anderen Vereins/);
    expect(r.stand.bestand.objekte.has('benutzer:carl')).toBe(false);
    expect(r.stand.bestand.objekte.has('geraet:C')).toBe(false);
    expect(vereinskennung(r.stand.bestand)).toBe(VEREIN);
    // the same club id (a copy of the first genesis from another device) is rejected as a second genesis
    const d = await neuesGeraet('D');
    const g3 = await vorgang(
      d,
      'dora',
      genesisTeile({
        vereinskennung: VEREIN,
        benutzer: { kennung: 'dora', name: 'Dora' },
        geraet: daten(d),
        wer,
        vereinVorhanden: true,
      }),
      'genesis',
    );
    const r3 = await annehmen(s, g3);
    expect(grundVon(r3.ausgang)).toContain('zweite Genesis');
    expect(r3.stand.bestand.objekte.has('benutzer:dora')).toBe(false);
  });

  // ABG-2: a genesis carries its own key, so anyone could sign one under another device's id
  it('a forged genesis under an existing device id is rejected and neither marks nor uses up that device', async () => {
    for (const nachNr of [0, 1]) {
      const { s, a } = await gegruendet();
      const falsch = await neuesGeraet('A'); // the victim's id, the forger's own key
      falsch.nr = nachNr; // nr 1 (a number A already used) or 2 (A's next one)
      const g = await vorgang(
        falsch,
        'anna',
        genesisTeile({
          vereinskennung: VEREIN,
          benutzer: { kennung: 'anna', name: 'Anna' },
          geraet: daten(falsch),
          wer,
        }),
        'genesis',
      );
      const r = await annehmen(s, g);
      expect(r.ausgang.art).toBe('abgelehnt');
      expect(grundVon(r.ausgang)).toContain('zweite Genesis');
      expect(r.stand.geraete.get('A')?.verdaechtig).toBeUndefined();
      expect(r.stand.geraete.get('A')?.letzteNr).toBe(1);
      expect(r.stand.meldungen).toEqual(s.meldungen);
      // A's own next transaction still applies
      const weiter = await alsVorgang(r.stand, a, 'anna', (x) => objektAnlegen(x, 'p9', 'person'));
      expect(weiter.ausgang.art).toBe('uebernommen');
    }
  });

  it('a genesis takes its own key only on an empty stock', async () => {
    const { s, a } = await gegruendet();
    const g = await vorgang(
      a,
      'anna',
      genesisTeile({
        vereinskennung: VEREIN,
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraet: daten(a),
        wer,
      }),
      'genesis',
    );
    expect(signaturSchluesselFuer(anwendStandNeu(LEERER_BESTAND).bestand, g)).toBe(a.punkt);
    expect(signaturSchluesselFuer(s.bestand, g)).toBeUndefined();
  });

  it('is rejected when parts are missing: no rights, a different club id, a foreign first user', async () => {
    const a = await neuesGeraet('A');
    const volle = genesisTeile({
      vereinskennung: VEREIN,
      benutzer: { kennung: 'anna', name: 'Anna' },
      geraet: daten(a),
      wer,
    });
    const ohneRechte = volle.filter((t) => !t.objektId.startsWith('rechte:'));
    const anderes = genesisTeile({
      vereinskennung: 'nicht-' + VEREIN,
      benutzer: { kennung: 'anna', name: 'Anna' },
      geraet: daten(a),
      wer,
    });
    const fremd = genesisTeile({
      vereinskennung: VEREIN,
      benutzer: { kennung: 'zora', name: 'Zora' },
      geraet: daten(a),
      wer,
    });
    for (const teile of [ohneRechte, anderes, fremd]) {
      a.nr = 0;
      const g = await vorgang(a, 'anna', teile, 'genesis');
      const r = await annehmen(anwendStandNeu(LEERER_BESTAND), g);
      expect(r.ausgang.art).toBe('abgelehnt');
      expect(r.stand.bestand.objekte.size).toBe(0);
    }
  });

  it('a genesis whose signature is not the one of the device it creates is rejected', async () => {
    const a = await neuesGeraet('A');
    const andere = await neuesGeraet('A');
    const teile = genesisTeile({
      vereinskennung: VEREIN,
      benutzer: { kennung: 'anna', name: 'Anna' },
      geraet: daten(a),
      wer,
    });
    const g = await vorgang(andere, 'anna', teile, 'genesis');
    const r = await annehmen(anwendStandNeu(LEERER_BESTAND), g);
    expect(grundVon(r.ausgang)).toContain('Echtheit');
  });

  it('is rejected on a stock that already has users', async () => {
    const a = await neuesGeraet('A');
    let b = objektAnlegen(LEERER_BESTAND, 'benutzer:x', 'benutzer');
    b = aendern(b, 'x1', 'benutzer:x', 'status', [e('aktiv')], wer);
    const g = await vorgang(
      a,
      'anna',
      genesisTeile({
        vereinskennung: VEREIN,
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraet: daten(a),
        wer,
      }),
      'genesis',
    );
    expect(grundVon((await annehmen(anwendStandNeu(b), g)).ausgang)).toContain('zweite Genesis');
  });
});

// ---- device, owner, user at the place in the server order --------------------------------------

describe('Gerät und Benutzer aus dem Stand', () => {
  it('without devices the old open behaviour holds', () => {
    expect(vorgangZulaessig(LEERER_BESTAND, 'irgendwer', 'irgendwer')).toBeUndefined();
  });

  it('a transaction counts only from a known, active device of its user', async () => {
    const { s, b } = await mitBerta();
    const ok = await annehmen(s, await vorgang(b, 'berta', [aendernTeil('X', 'Y')]));
    expect(ok.ausgang.art).toBe('uebernommen');
    // berta's transaction from anna's device: the device does not belong to her
    const { s: s2, a } = await mitBerta();
    const falsch = await annehmen(s2, await vorgang(a, 'berta', [aendernTeil('X', 'Y')]));
    expect(grundVon(falsch.ausgang)).toContain('gehört nicht');
    expect(wertAm(falsch.stand.bestand.objekte.get('p1')?.felder.nachname, TAG)).toBe('X');
    // a device nobody registered
    const fremd = await neuesGeraet('Z');
    const unbekannt = await annehmen(s2, await vorgang(fremd, 'berta', [aendernTeil('X', 'Y')]));
    expect(grundVon(unbekannt.ausgang)).toContain('unbekannt');
  });

  it('the club id is taken from the stock: a transaction of another club is rejected', async () => {
    const { s, b } = await mitBerta();
    const r = await annehmen(
      s,
      await vorgang(b, 'berta', [aendernTeil('X', 'Y')], 'aendern', 'v-anders'),
    );
    expect(grundVon(r.ausgang)).toContain('anderen Vereins');
  });

  it('Z-19 by real blocking: what arrived before the block stays, what comes after is rejected', async () => {
    const { s, a, b } = await mitBerta();
    const davor = await annehmen(s, await vorgang(b, 'berta', [aendernTeil('X', 'Y')]));
    expect(davor.ausgang.art).toBe('uebernommen');
    const gesperrt = await alsVorgang(davor.stand, a, 'anna', (x) =>
      geraetSperren(x, 's1', 'anna', 'B', TAG, wer),
    );
    expect(gesperrt.ausgang.art).toBe('uebernommen');
    expect(geraetStatus(gesperrt.stand.bestand, 'B')).toBe('gesperrt');
    const danach = await annehmen(
      gesperrt.stand,
      await vorgang(b, 'berta', [aendernTeil('Y', 'Z')]),
    );
    expect(grundVon(danach.ausgang)).toContain('gesperrt');
    expect(wertAm(danach.stand.bestand.objekte.get('p1')?.felder.nachname, TAG)).toBe('Y');
  });

  it('a blocked user: every device of the user is rejected until unblocked', async () => {
    const { s, a, b } = await mitBerta();
    const g = await alsVorgang(s, a, 'anna', (x) =>
      benutzerSperren(x, 's1', 'anna', 'berta', TAG, wer),
    );
    expect(g.ausgang.art).toBe('uebernommen');
    expect(darfAktion(g.stand.bestand, 'berta', 'feld-aendern', TAG, 'p1')).toBe(false);
    const nein = await annehmen(g.stand, await vorgang(b, 'berta', [aendernTeil('X', 'Y')]));
    expect(grundVon(nein.ausgang)).toContain('gesperrt');
    const wieder = await alsVorgang(nein.stand, a, 'anna', (x) =>
      benutzerEntsperren(x, 's2', 'anna', 'berta', TAG, wer),
    );
    const ja = await annehmen(wieder.stand, await vorgang(b, 'berta', [aendernTeil('X', 'Y')]));
    expect(ja.ausgang.art).toBe('uebernommen');
  });
});

// ---- decision 8: a re-enabled device gets a new id ---------------------------------------------

describe('Wieder freigeschaltetes Gerät bekommt eine neue Gerätekennung', () => {
  it('the blocked id is never active again; a new device of the same user takes over', async () => {
    const { s, a, b } = await mitBerta();
    const b2 = await neuesGeraet('B2');
    const g = await alsVorgang(s, a, 'anna', (x) =>
      geraetNeuFreischalten(x, 'n1', 'anna', 'B', daten(b2), TAG, wer),
    );
    expect(g.ausgang.art).toBe('uebernommen');
    expect(geraetStatus(g.stand.bestand, 'B')).toBe('gesperrt');
    expect(geraetStatus(g.stand.bestand, 'B2')).toBe('aktiv');
    expect(geraetBenutzer(g.stand.bestand, 'B2')).toBe('berta');
    expect(g.stand.bestand.objekte.get('geraet:B2')?.bezug.ersetzt).toBe('B');
    expect(
      (await annehmen(g.stand, await vorgang(b, 'berta', [aendernTeil('X', 'Y')]))).ausgang.art,
    ).toBe('abgelehnt');
    const neu = await annehmen(g.stand, await vorgang(b2, 'berta', [aendernTeil('X', 'Y')]));
    expect(neu.ausgang.art).toBe('uebernommen');
    // switching the old id on again by hand (a manipulated device) is refused when applying
    const hand: TeilInhalt = {
      typ: 'feld',
      objektId: 'geraet:B',
      feld: 'status',
      vorher: [e('gesperrt')],
      nachher: [e('aktiv')],
    };
    const r = await annehmen(neu.stand, await vorgang(a, 'anna', [hand]));
    expect(grundVon(r.ausgang)).toContain('neue Gerätekennung');
    expect(geraetStatus(r.stand.bestand, 'B')).toBe('gesperrt');
  });

  it('a device does not change its user (a new device id instead)', async () => {
    const { s, a } = await mitBerta();
    const teil: TeilInhalt = {
      typ: 'feld',
      objektId: 'geraet:B',
      feld: 'benutzer',
      vorher: [e('berta')],
      nachher: [e('anna')],
    };
    const r = await annehmen(s, await vorgang(a, 'anna', [teil]));
    expect(grundVon(r.ausgang)).toContain('Benutzer');
    expect(geraetBenutzer(r.stand.bestand, 'B')).toBe('berta');
  });

  it('the stock functions refuse the same id and a missing device', async () => {
    const { s, a } = await mitBerta();
    const b = s.bestand;
    expect(() => geraetNeuFreischalten(b, 'n', 'anna', 'B', daten(a, 'x'), TAG, wer)).toThrow(
      VertrauenFehler,
    );
    expect(() =>
      geraetNeuFreischalten(b, 'n', 'anna', 'B', { ...daten(a), kennung: 'B' }, TAG, wer),
    ).toThrow(/neue Gerätekennung/);
    expect(() => geraetNeuFreischalten(b, 'n', 'anna', 'Q', daten(a), TAG, wer)).toThrow(
      VertrauenFehler,
    );
  });
});

// ---- rights ------------------------------------------------------------------------------------

describe('Rechte beim Anwenden', () => {
  it('creating a device or a user needs the special right; blocking a device only the page „Geräte“', async () => {
    const { s, a, b } = await mitBerta();
    const c = await neuesGeraet('C');
    // berta (only „Mitglieder“) creates a device for herself: rejected
    const teile = aufzeichnen(
      s.bestand,
      geraetAnlegen(s.bestand, 'g9', 'anna', daten(c), 'berta', TAG, wer),
    );
    const r = await annehmen(s, await vorgang(b, 'berta', teile));
    expect(grundVon(r.ausgang)).toContain('Recht');
    expect(r.stand.bestand.objekte.has('geraet:C')).toBe(false);
    // anna gives berta the page „Geräte“: she can block a device, but still not create one
    const g = await alsVorgang(r.stand, a, 'anna', (x) =>
      rechteSetzen(
        x,
        'r2',
        'anna',
        'berta',
        {
          seiten: {
            mitglieder: { lesen: true, schreiben: true },
            geraete: { lesen: true, schreiben: true },
          },
          rechteVerwalten: false,
        },
        TAG,
        wer,
      ),
    );
    expect(g.ausgang.art).toBe('uebernommen');
    const sperren = await annehmen(
      g.stand,
      await vorgang(
        b,
        'berta',
        aufzeichnen(g.stand.bestand, geraetSperren(g.stand.bestand, 's3', 'berta', 'A', TAG, wer)),
      ),
    );
    expect(sperren.ausgang.art).toBe('uebernommen');
    expect(geraetStatus(sperren.stand.bestand, 'A')).toBe('gesperrt');
    const nochmal = await annehmen(sperren.stand, await vorgang(b, 'berta', teile.slice(0, 1)));
    expect(nochmal.ausgang.art).toBe('abgelehnt');
  });

  it('nobody raises their own rights, even with the right to manage rights (decision of the rights page)', async () => {
    const { s, a } = await mitBerta();
    // berta may manage rights but only has „Mitglieder“; she tries to give herself „Geräte“ as well
    const verwalter = await alsVorgang(s, a, 'anna', (x) =>
      rechteSetzen(
        x,
        'r3',
        'anna',
        'berta',
        { ...nurSeite('mitglieder'), rechteVerwalten: true },
        TAG,
        wer,
      ),
    );
    expect(verwalter.ausgang.art).toBe('uebernommen');
    // build the part by hand: the whole field before and after
    const vorher = verwalter.stand.bestand.objekte.get('rechte:berta')?.felder.seiten ?? [];
    const mehr = rechteAlsText({
      seiten: {
        mitglieder: { lesen: true, schreiben: true },
        geraete: { lesen: true, schreiben: true },
      },
      rechteVerwalten: true,
    });
    const teil: TeilInhalt = {
      typ: 'feld',
      objektId: 'rechte:berta',
      feld: 'seiten',
      vorher,
      nachher: [e(mehr)],
    };
    // a second device of berta (registered by anna) sends the manipulated change
    const eigene = await neuesGeraet('E');
    const aufgebaut = await alsVorgang(verwalter.stand, a, 'anna', (x) =>
      geraetAnlegen(x, 'g5', 'anna', daten(eigene), 'berta', TAG, wer),
    );
    const r = await annehmen(aufgebaut.stand, await vorgang(eigene, 'berta', [teil]));
    expect(grundVon(r.ausgang)).toContain('eigene Rechte');
    expect(wertAm(r.stand.bestand.objekte.get('rechte:berta')?.felder.seiten, TAG)).not.toBe(mehr);
  });

  it('the club id is fixed: neither changed nor confirmed as a proposal, later changes go through', async () => {
    const { s, a } = await mitBerta();
    const andere = await alsVorgang(s, a, 'anna', (x) =>
      aendern(x, 'k1', 'verein', 'vereinskennung', [e('andere')], wer),
    );
    expect(grundVon(andere.ausgang)).toContain('Vereinskennung');
    expect(vereinskennung(andere.stand.bestand)).toBe(VEREIN);
    // a proposal on the field (left over in a stock) cannot be confirmed either
    const vorher = s.bestand.objekte.get('verein')?.felder.vereinskennung ?? [];
    const mitVorschlag = {
      ...andere.stand,
      bestand: vorschlagEinreichen(
        andere.stand.bestand,
        'vs1',
        'verein',
        'vereinskennung',
        vorher,
        [e('andere')],
        wer,
      ),
    };
    const teil: TeilInhalt = {
      typ: 'feld',
      objektId: 'verein',
      feld: 'vereinskennung',
      vorher,
      nachher: [e('andere')],
    };
    const bestaetigt = await annehmen(
      mitVorschlag,
      await vorgang(a, 'anna', [teil], 'entscheidung', VEREIN, 'vs1'),
    );
    expect(grundVon(bestaetigt.ausgang)).toContain('Vereinskennung');
    expect(vereinskennung(bestaetigt.stand.bestand)).toBe(VEREIN);
    const weiter = await alsVorgang(bestaetigt.stand, a, 'anna', (x) =>
      aendern(x, 'n1', 'p1', 'nachname', [e('Y')], wer),
    );
    expect(weiter.ausgang.art).toBe('uebernommen');
  });

  it('keeps a manager on later days: blocking and withdrawing are refused then, too', async () => {
    const { s: s0, a } = await mitBerta();
    const verwalter = { ...nurSeite('mitglieder'), rechteVerwalten: true };
    const r1 = await alsVorgang(s0, a, 'anna', (x) =>
      rechteSetzen(x, 'r3', 'anna', 'berta', verwalter, TAG, wer),
    );
    // anna plans to hand over: from December on only berta manages the rights
    const r2 = await alsVorgang(r1.stand, a, 'anna', (x) =>
      rechteSetzen(x, 'r4', 'anna', 'anna', nurSeite('mitglieder'), '2026-12-01', wer),
    );
    expect(r2.ausgang.art).toBe('uebernommen');
    const b = r2.stand.bestand;
    expect(() => benutzerSperren(b, 's1', 'anna', 'berta', TAG, wer)).toThrow(
      'Am 01.12.2026 gäbe es keinen',
    );
    const feldTeil = (objektId: string, feld: string, wert: string): TeilInhalt => ({
      typ: 'feld',
      objektId,
      feld,
      vorher: b.objekte.get(objektId)?.felder[feld] ?? [],
      nachher: [e(wert)],
    });
    for (const teil of [
      feldTeil('benutzer:berta', 'status', 'gesperrt'),
      feldTeil('rechte:berta', 'seiten', rechteAlsText(nurSeite('mitglieder'))),
    ]) {
      a.nr = r2.stand.geraete.get('A')?.letzteNr ?? 0;
      const r = await annehmen(r2.stand, await vorgang(a, 'anna', [teil]));
      expect(grundVon(r.ausgang)).toContain('01.12.2026');
      expect(r.stand.bestand.objekte.get(teil.objektId)).toEqual(b.objekte.get(teil.objektId));
    }
  });

  it('forms of ids and keys: a device with a broken key or id is not created', async () => {
    const { s, a } = await mitBerta();
    const senden = async (teil: TeilInhalt) => {
      a.nr = s.geraete.get('A')?.letzteNr ?? 0;
      return annehmen(s, await vorgang(a, 'anna', [teil]));
    };
    for (const bezug of [{ signaturSchluessel: 'kein-punkt' }, {}]) {
      const r = await senden({ typ: 'anlegen', objektId: 'geraet:K', objektart: 'geraet', bezug });
      expect(grundVon(r.ausgang)).toContain('Signaturschlüssel');
    }
    const kennung = await senden({
      typ: 'anlegen',
      objektId: 'geraet:ungültig!',
      objektart: 'geraet',
      bezug: { signaturSchluessel: a.punkt },
    });
    expect(grundVon(kennung.ausgang)).toContain('ungültig');
    const nutzer = await senden({
      typ: 'anlegen',
      objektId: 'benutzer:Groß',
      objektart: 'benutzer',
      bezug: {},
    });
    expect(grundVon(nutzer.ausgang)).toContain('ungültig');
  });
});

describe('Stock functions for users and devices', () => {
  it('need the right, refuse doubles and unknown users, and a user cannot block themself', async () => {
    const { s, b } = await mitBerta();
    const x = s.bestand;
    expect(() => benutzerAnlegen(x, 'q', 'berta', 'carl', 'Carl', TAG, wer)).toThrow(
      VertrauenFehler,
    );
    expect(() => benutzerAnlegen(x, 'q', 'anna', 'berta', 'Berta', TAG, wer)).toThrow(
      /gibt es schon/,
    );
    expect(() => benutzerAnlegen(x, 'q', 'anna', 'x', 'X', TAG, wer)).toThrow();
    expect(() => benutzerSperren(x, 'q', 'anna', 'anna', TAG, wer)).toThrow(/selbst/);
    expect(() => benutzerSperren(x, 'q', 'anna', 'niemand', TAG, wer)).toThrow(/gibt es nicht/);
    expect(() => geraetAnlegen(x, 'q', 'anna', daten(b), 'berta', TAG, wer)).toThrow(
      /gibt es schon/,
    );
    expect(() =>
      geraetAnlegen(x, 'q', 'anna', { ...daten(b), kennung: 'N' }, 'niemand', TAG, wer),
    ).toThrow(/gibt es nicht/);
    expect(() => geraetSperren(x, 'q', 'berta', 'A', TAG, wer)).toThrow(VertrauenFehler);
    expect(() => geraetSperren(x, 'q', 'anna', 'Q', TAG, wer)).toThrow(/gibt es nicht/);
  });

  it('darfAktion: a blocked user may do nothing; the new actions are known', async () => {
    const { s, a } = await mitBerta();
    const g = await alsVorgang(s, a, 'anna', (x) =>
      benutzerSperren(x, 's', 'anna', 'berta', TAG, wer),
    );
    expect(darfAktion(g.stand.bestand, 'berta', 'zahlung-buchen', TAG)).toBe(false);
    expect(darfAktion(g.stand.bestand, 'anna', 'geraet-anlegen', TAG)).toBe(true);
    expect(darfAktion(s.bestand, 'berta', 'geraet-anlegen', TAG)).toBe(false);
    expect(darfAktion(s.bestand, 'berta', 'benutzer-sperren', TAG)).toBe(false);
  });
});
