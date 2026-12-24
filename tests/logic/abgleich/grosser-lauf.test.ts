// #19: a fee run in the size of a mid-size club (500 memberships, about 2 500 parts, about 0.8 MB of content)
// is ONE atomic transaction: small signed head, content in blocks of at most 200 KB. The same guarantees as
// for small ones: all or nothing, same result as the direct domain function, the same end on every device
// whatever the order the blocks arrive in, a missing block holds the transaction back without applying
// anything, a falsified block is found, redaction works. The data are made up here (no real data).
import { writeFileSync } from 'node:fs';
import { devNull } from 'node:os';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  bestandKanonisch,
  eingaengeAnwenden,
  signaturSchluesselFuer,
  standPruefwert,
  vorgangAnwenden,
  vorgangEchtheit,
  type AnwendKontext,
  type AnwendStand,
  type Eingangsvorgang,
} from '../../../src/logic/abgleich/anwenden';
import {
  beitragslaufVorgang,
  laufRueckgaengigVorgang,
  mitgliedAnlegenVorgang,
  type VorgangKontext,
} from '../../../src/logic/abgleich/fachvorgang';
import { aufzeichnen } from '../../../src/logic/abgleich/aufzeichnen';
import { genesisTeile } from '../../../src/logic/abgleich/genesis';
import {
  VORGANG_GRENZEN,
  vorgangBlockEinsetzen,
  vorgangBlockLesen,
  vorgangBlockText,
  vorgangEindeutig,
  vorgangErzeugen,
  vorgangFehlendeBloecke,
  vorgangKopfText,
  vorgangLesen,
  vorgangSignieren,
  vorgangText,
  type Ausgang,
  type Vorgang,
} from '../../../src/logic/abgleich/vorgang';
import { vorgangBlockSchwaerzen, vorgangMitBloecken } from './vorgangHilfen';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { SIGNATUR_ALGO } from '../../../src/logic/echtheit/geraetecode';
import { beitragsartAnlegen, beitragszuordnungAnlegen } from '../../../src/logic/modell/beitraege';
import { wertAm } from '../../../src/logic/modell/eintraege';
import { kanonisch } from '../../../src/logic/modell/kanonisch';
import { mitgliedAnlegen } from '../../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand } from '../../../src/logic/modell/typen';

const AM = '2026-11-20T10:00:00';
const TAG = '2026-11-20';
const KT: AnwendKontext = { tag: TAG };
const fest = (n: number) => new Uint8Array(n).fill(7);
const wer = { am: AM, von: 'anna', geraet: 'A' };
const LAUF = { jahr: 2027, zeitraum: 'jahr', stichtag: '2027-01-01' } as const;
const MITGLIEDER = 500;
const byteLaenge = (t: string) => new TextEncoder().encode(t).length;

const ctx = (geraet: string, nr = 1): VorgangKontext => ({
  verein: 'v-1',
  geraet,
  nr,
  basis: 0,
  basisKette: '',
  benutzer: 'anna',
  geraetezeit: AM,
  zufall: fest,
});
const zaehler = (praefix: string) => {
  let n = 0;
  return () => `${praefix}${++n}`;
};
const objekteVon = (b: Bestand) => kanonisch((bestandKanonisch(b) as { objekte: unknown }).objekte);
const einzeln = (s: AnwendStand, v: Vorgang) => vorgangAnwenden(s, v, s.eingang + 1, KT);
const ausgang = (r: { ergebnisse: readonly { ausgang: Ausgang }[] }) => r.ergebnisse[0]?.ausgang;
const summeSoll = (b: Bestand) =>
  [...b.objekte.values()]
    .filter((o) => o.art === 'kontobuchung' && o.bezug.laufId !== undefined && !o.bezug.storniertId)
    .reduce((s, o) => s + Number(wertAm(o.felder.betragCent, '2027-12-31') ?? 0), 0);

/** The club scaled up: n members, one fee type (24 €), one assignment each, paid yearly. */
function vereinBauen(n: number) {
  const neu = zaehler('v');
  let b: Bestand = LEERER_BESTAND;
  const art = beitragsartAnlegen(
    b,
    neu,
    { code: 'E', bezeichnung: 'Einzel', familie: false, betrag: 24, ab: '2020-01-01' },
    wer,
  );
  b = art.bestand;
  for (let i = 0; i < n; i++) {
    const m = mitgliedAnlegen(
      b,
      neu,
      { nachname: `Nachname${i}`, vorname: `Vorname${i}`, eintritt: '2020-01-01' },
      wer,
    );
    b = beitragszuordnungAnlegen(
      m.bestand,
      neu,
      {
        mitgliedschaftId: m.mitgliedschaftId,
        beitragsartId: art.id,
        zahlweise: 'j',
        status: 'a',
        seit: '2020-01-01',
      },
      wer,
    ).bestand;
  }
  return { b, neu };
}

// built once: the stock is immutable, every test takes its own counter for new ids
let gebaut: Bestand | undefined;
function verein(n: number) {
  gebaut ??= vereinBauen(n).b;
  return { b: gebaut, neu: zaehler(`t${++nummer}-`) };
}
let nummer = 0;

async function schluessel() {
  const paar = await crypto.subtle.generateKey(SIGNATUR_ALGO, false, ['sign', 'verify']);
  const punkt = base64url(new Uint8Array(await crypto.subtle.exportKey('raw', paar.publicKey)));
  const signieren = async (bytes: Uint8Array) =>
    base64url(
      new Uint8Array(
        await crypto.subtle.sign(
          { name: 'ECDSA', hash: 'SHA-256' },
          paar.privateKey,
          bytes as BufferSource,
        ),
      ),
    );
  return { punkt, signierer: { signieren } };
}

/** A pseudo random permutation (seeded: reproducible). */
function mischen<T>(liste: readonly T[], samen: number): T[] {
  const a = [...liste];
  let x = samen;
  for (let i = a.length - 1; i > 0; i--) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    const j = x % (i + 1);
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

const messwerte: Record<string, number | string> = {};
const gemessen = async <T>(name: string, f: () => Promise<T> | T): Promise<T> => {
  const t0 = performance.now();
  const r = await f();
  messwerte[`${name}_ms`] = Math.round(performance.now() - t0);
  return r;
};

describe('#19: a fee run of 500 memberships as one transaction', { timeout: 120_000 }, () => {
  it('builds one signed transaction with blocks, applies it equal to the direct function, in any block order', async () => {
    const { b, neu } = await gemessen('verein_bauen', () => verein(MITGLIEDER));
    const k = await schluessel();
    const lauf = await gemessen('lauf_vorgang_erzeugen', () =>
      beitragslaufVorgang(ctx('A'), b, neu, LAUF),
    );
    expect(lauf.ergebnis.gebucht).toBe(MITGLIEDER);
    const v = await vorgangSignieren(lauf.vorgang, k.signierer);

    // form: atomic, small head, blocks of at most 200 KB, everything in the blocks
    expect(v.kopf.atomar).toBe(true);
    const bloecke = v.kopf.blocks ?? [];
    const teileGesamt = bloecke.reduce((s, x) => s + x.n, 0);
    expect(teileGesamt).toBeGreaterThanOrEqual(2500);
    expect(vorgangEindeutig(v)).toHaveLength(MITGLIEDER);
    expect(v.kopf.eindeutig).toEqual([]);
    const blockTexte = bloecke.map((_, i) => vorgangBlockText(v, i));
    for (const t of blockTexte)
      expect(byteLaenge(t)).toBeLessThanOrEqual(VORGANG_GRENZEN.blockBytes);
    const kopfText = vorgangKopfText(v);
    expect(byteLaenge(kopfText)).toBeLessThan(VORGANG_GRENZEN.kopfBytes);
    // every block fits one package of the server (256 KB decoded) after packing and encrypting: deflate,
    // AES-GCM (12 bytes IV, 16 bytes tag) and a generous 1 KB for the frame
    // (with real random salts: the fixed ones of the tests would compress far too well)
    const { zufall: _zufall, ...ohneFest } = ctx('A');
    void _zufall;
    const echt = (await beitragslaufVorgang(ohneFest, b, zaehler('r'), LAUF)).vorgang;
    const echteTexte = (echt.kopf.blocks ?? []).map((_, i) => vorgangBlockText(echt, i));
    const gepackt = echteTexte.map((t) => deflateRawSync(Buffer.from(t)).length + 12 + 16 + 1024);
    for (const g of gepackt) expect(g).toBeLessThanOrEqual(256 * 1024);
    const inhaltBytes = blockTexte.reduce((s, t) => s + byteLaenge(t), 0);
    expect(inhaltBytes).toBeLessThan(VORGANG_GRENZEN.gesamtBytes);
    Object.assign(messwerte, {
      mitgliedschaften: MITGLIEDER,
      teile: teileGesamt,
      eindeutigkeitsschluessel: MITGLIEDER,
      bloecke: bloecke.length,
      kopf_bytes: byteLaenge(kopfText),
      inhalt_bytes_gesamt: inhaltBytes,
      block_bytes_groesster: Math.max(...blockTexte.map(byteLaenge)),
      block_gepackt_verschluesselt_groesster: Math.max(...gepackt),
      inhalt_gepackt_gesamt: gepackt.reduce((a, b) => a + b, 0),
      block_bytes_kleinster: Math.min(...blockTexte.map(byteLaenge)),
      gespeicherter_text_bytes: byteLaenge(vorgangText(v)),
    });

    // direct = through the transaction (equivalence), signature and all check values
    const direkt = await gemessen('anwenden_direkt', () => einzeln(anwendStandNeu(b), v));
    expect(ausgang(direkt)?.art).toBe('uebernommen');
    expect(objekteVon(direkt.stand.bestand)).toBe(objekteVon(lauf.bestand));
    expect(summeSoll(direkt.stand.bestand)).toBe(MITGLIEDER * 2400);
    expect(await gemessen('echtheit', () => vorgangEchtheit(v, k.punkt))).toBeUndefined();

    // transport: head and blocks separate; another device assembles in several orders, with repeats
    const sollPruef = standPruefwert(direkt.stand);
    const reihenfolgen = [
      blockTexte.map((_, i) => i),
      blockTexte.map((_, i) => blockTexte.length - 1 - i),
      mischen(
        blockTexte.map((_, i) => i),
        42,
      ),
      mischen(
        blockTexte.map((_, i) => i),
        7,
      ),
    ];
    for (const reihe of reihenfolgen) {
      const mitDoppelten = [...reihe, ...reihe.slice(0, 2)];
      const x = await gemessen('zusammensetzen', () =>
        vorgangMitBloecken(
          kopfText,
          mitDoppelten.map((i) => blockTexte[i] ?? ''),
        ),
      );
      expect(vorgangFehlendeBloecke(x)).toEqual([]);
      expect(x).toEqual(v);
      expect(await vorgangEchtheit(x, k.punkt)).toBeUndefined();
      const r = einzeln(anwendStandNeu(b), x);
      expect(standPruefwert(r.stand)).toBe(sollPruef);
    }
    // the stored text reads back to the same transaction
    expect(vorgangLesen(vorgangText(v))).toEqual(v);
    writeFileSync(process.env.MESSWERTE_DATEI ?? devNull, JSON.stringify(messwerte, null, 2));
  });

  it('a block that is missing holds the transaction back: nothing half applied, order kept', async () => {
    const { b, neu } = verein(MITGLIEDER);
    const k = await schluessel();
    const lauf = await beitragslaufVorgang(ctx('A'), b, neu, LAUF);
    const v = await vorgangSignieren(lauf.vorgang, k.signierer);
    const texte = (v.kopf.blocks ?? []).map((_, i) => vorgangBlockText(v, i));
    const spaeter = await mitgliedAnlegenVorgang(ctx('B'), b, zaehler('b'), {
      nachname: 'Nachzuegler',
      eintritt: '2026-11-01',
    });
    const s0 = anwendStandNeu(b);
    const vor = standPruefwert(s0);
    const kontextFuer = () => KT;

    // head alone: direct call changes nothing and names the blocks
    const nurKopf = vorgangLesen(vorgangKopfText(v));
    const direkt = vorgangAnwenden(s0, nurKopf, 1, KT);
    expect(direkt.stand).toBe(s0);
    expect(direkt.ergebnisse[0]?.wartetAufBloecke).toEqual(texte.map((_, i) => i));

    // two transactions arrive, the large one without its blocks: both wait, the later one too
    const e1: Eingangsvorgang = { eingang: 1, vorgang: nurKopf };
    const e2: Eingangsvorgang = { eingang: 2, vorgang: spaeter.vorgang };
    const warte = eingaengeAnwenden(s0, [e2, e1], kontextFuer);
    expect(standPruefwert(warte.stand)).toBe(vor);
    expect(warte.stand.eingang).toBe(0);
    expect(warte.ergebnisse).toEqual([]);
    expect(warte.wartend.map((e) => e.eingang)).toEqual([1, 2]);
    expect(warte.blockWartet).toEqual({ eingang: 1, bloecke: texte.map((_, i) => i) });

    // all but one block: still waiting, the missing one is named
    let teil = nurKopf;
    for (const i of mischen(
      texte.map((_, j) => j),
      5,
    ).slice(1))
      teil = vorgangBlockEinsetzen(teil, vorgangBlockLesen(texte[i] ?? ''));
    const fehlt = vorgangFehlendeBloecke(teil);
    expect(fehlt).toHaveLength(1);
    const noch = eingaengeAnwenden(s0, [{ eingang: 1, vorgang: teil }, e2], kontextFuer);
    expect(standPruefwert(noch.stand)).toBe(vor);
    expect(noch.blockWartet?.bloecke).toEqual(fehlt);

    // the last one arrives: both are applied in the order of the server
    const komplett = vorgangBlockEinsetzen(teil, vorgangBlockLesen(texte[fehlt[0] ?? 0] ?? ''));
    const fertig = eingaengeAnwenden(s0, [{ eingang: 1, vorgang: komplett }, e2], kontextFuer);
    expect(fertig.stand.eingang).toBe(2);
    expect(fertig.wartend).toEqual([]);
    expect(fertig.blockWartet).toBeUndefined();
    expect(fertig.ergebnisse.map((x) => x.ausgang.art)).toEqual(['uebernommen', 'uebernommen']);
    // = applied one after the other with everything there from the start
    const referenz = einzeln(einzeln(s0, v).stand, spaeter.vorgang);
    expect(standPruefwert(fertig.stand)).toBe(standPruefwert(referenz.stand));
    expect(summeSoll(fertig.stand.bestand)).toBe(MITGLIEDER * 2400);
  });

  it('a falsified block is found: at putting it in and, bypassing that, by the check', async () => {
    const { b, neu } = verein(MITGLIEDER);
    const k = await schluessel();
    const v = await vorgangSignieren(
      (await beitragslaufVorgang(ctx('A'), b, neu, LAUF)).vorgang,
      k.signierer,
    );
    const texte = (v.kopf.blocks ?? []).map((_, i) => vorgangBlockText(v, i));
    const nurKopf = vorgangLesen(vorgangKopfText(v));
    // one amount changed in a block (the check values stay): refused when put in
    const ziel = texte.findIndex((t) => t.includes('"betragCent"'));
    const faelschung = (texte[ziel] ?? '').replace(/"wert":2400/, '"wert":1');
    expect(faelschung).not.toBe(texte[ziel]);
    expect(() => vorgangBlockEinsetzen(nurKopf, vorgangBlockLesen(faelschung))).toThrow(
      /Inhalt passt nicht|Prüfwert/,
    );
    // bypassing the put-in: the check of the whole transaction says so, the run is rejected, nothing applied
    const kaputt: Vorgang = {
      ...v,
      bloecke: (v.bloecke ?? []).map((bl, i) =>
        i === ziel && bl
          ? {
              ...bl,
              teile: bl.teile.map((t) =>
                t.daten?.inhalt.typ === 'feld' && t.daten.inhalt.feld === 'betragCent'
                  ? {
                      ...t,
                      daten: {
                        ...t.daten,
                        inhalt: {
                          ...t.daten.inhalt,
                          nachher: t.daten.inhalt.nachher.map((e) => ({ ...e, wert: 1 })),
                        },
                      },
                    }
                  : t,
              ),
            }
          : bl,
      ),
    };
    const grund = await vorgangEchtheit(kaputt, k.punkt);
    expect(grund).toMatch(/Prüfwert/);
    const r = vorgangAnwenden(anwendStandNeu(b), kaputt, 1, { tag: TAG, echtheit: grund ?? '' });
    expect(ausgang(r)?.art).toBe('abgelehnt');
    expect(objekteVon(r.stand.bestand)).toBe(objekteVon(b));
  });

  it('redaction: a block redacted whole is a marker; the signature stays; the run can no longer be applied', async () => {
    const { b, neu } = verein(MITGLIEDER);
    const k = await schluessel();
    const v = await vorgangSignieren(
      (await beitragslaufVorgang(ctx('A'), b, neu, LAUF)).vorgang,
      k.signierer,
    );
    const s = vorgangBlockSchwaerzen(v, [2]);
    const marke = vorgangBlockText(s, 2);
    expect(byteLaenge(marke)).toBeLessThan(400);
    expect(await vorgangEchtheit(vorgangLesen(vorgangText(s)), k.punkt)).toBeUndefined();
    const r = einzeln(anwendStandNeu(b), vorgangLesen(vorgangText(s)));
    expect(ausgang(r)).toMatchObject({ art: 'abgelehnt' });
    expect(objekteVon(r.stand.bestand)).toBe(objekteVon(b));
  });

  it('reversing the whole run (500 counter bookings) is one transaction too, equal to the direct function', async () => {
    const { b, neu } = verein(MITGLIEDER);
    const lauf = await beitragslaufVorgang(ctx('A'), b, neu, LAUF);
    const s1 = einzeln(anwendStandNeu(b), lauf.vorgang).stand;
    const storno = await gemessen('storno_erzeugen', () =>
      laufRueckgaengigVorgang(ctx('A', 2), lauf.bestand, zaehler('s'), lauf.ergebnis.laufId),
    );
    expect(storno.vorgang.kopf.blocks?.length).toBeGreaterThan(1);
    expect(vorgangEindeutig(storno.vorgang)).toHaveLength(MITGLIEDER);
    const r = einzeln(s1, storno.vorgang);
    expect(ausgang(r)?.art).toBe('uebernommen');
    expect(objekteVon(r.stand.bestand)).toBe(objekteVon(storno.bestand));
    // a second device that reversed the same run at the same time: a whole proposal, nothing twice
    const doppelt = await laufRueckgaengigVorgang(
      ctx('B'),
      lauf.bestand,
      zaehler('t'),
      lauf.ergebnis.laufId,
    );
    const r2 = einzeln(r.stand, doppelt.vorgang);
    expect(ausgang(r2)?.art).toBe('vorschlag');
    expect(summeSoll(r2.stand.bestand)).toBe(summeSoll(r.stand.bestand));
  });

  it('the same run on two devices: the later one is a whole proposal (also with blocks)', async () => {
    const { b } = verein(MITGLIEDER);
    const a = await beitragslaufVorgang(ctx('A'), b, zaehler('a'), LAUF);
    const c = await beitragslaufVorgang(ctx('B'), b, zaehler('b'), LAUF);
    const s1 = einzeln(anwendStandNeu(b), a.vorgang).stand;
    const r = einzeln(s1, c.vorgang);
    expect(ausgang(r)?.art).toBe('vorschlag');
    expect(summeSoll(r.stand.bestand)).toBe(MITGLIEDER * 2400);
  });
});

describe('#19: the genesis with an imported stock as one transaction', { timeout: 120_000 }, () => {
  it('the club stock (500 members) as the founding transaction: blocks, one atomic application', async () => {
    const { b } = verein(MITGLIEDER);
    const k = await schluessel();
    const teile = [
      ...genesisTeile({
        vereinskennung: 'v-1',
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraet: { kennung: 'A', name: 'Gerät A', signaturSchluessel: k.punkt },
        wer,
      }),
      ...aufzeichnen(LEERER_BESTAND, b),
    ];
    const v = await vorgangSignieren(
      await vorgangErzeugen(
        {
          verein: 'v-1',
          geraet: 'A',
          nr: 1,
          basis: 0,
          basisKette: '',
          benutzer: 'anna',
          seite: 'mitglieder',
          art: 'genesis',
          atomar: true,
          geraetezeit: AM,
          teile,
        },
        fest,
      ),
      k.signierer,
    );
    expect(v.kopf.blocks?.length).toBeGreaterThan(2);
    Object.assign(messwerte, {
      genesis_teile: teile.length,
      genesis_bloecke: v.kopf.blocks?.length ?? 0,
    });
    // the device that knows nothing yet takes it from the transport form
    const x = vorgangMitBloecken(
      vorgangKopfText(v),
      (v.kopf.blocks ?? []).map((_, i) => vorgangBlockText(v, i)).reverse(),
    );
    const s = anwendStandNeu(LEERER_BESTAND);
    const key = signaturSchluesselFuer(s.bestand, x);
    expect(key).toBe(k.punkt);
    const echt = await vorgangEchtheit(x, key ?? '');
    expect(echt).toBeUndefined();
    const r = einzeln(s, x);
    expect(ausgang(r)?.art).toBe('uebernommen');
    expect([...r.stand.bestand.objekte.values()].filter((o) => o.art === 'person')).toHaveLength(
      MITGLIEDER,
    );
  });
});
