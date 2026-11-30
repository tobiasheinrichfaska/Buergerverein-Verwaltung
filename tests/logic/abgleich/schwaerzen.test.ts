// Z6: redaction („Schwärzen“, Art. 17). Invented data only.
import { describe, expect, it } from 'vitest';
import {
  anwendStandNeu,
  eingaengeAnwenden,
  standPruefwert,
  vorgangEchtheit,
  type AnwendKontext,
  type AnwendStand,
  type Eingangsvorgang,
  type VorgangErgebnis,
} from '../../../src/logic/abgleich/anwenden';
import { aufzeichnen } from '../../../src/logic/abgleich/aufzeichnen';
import { schwaerzenVorgang, type VorgangKontext } from '../../../src/logic/abgleich/fachvorgang';
import { genesisTeile } from '../../../src/logic/abgleich/genesis';
import {
  AUFTRAG_FORMAT,
  auftragKennung,
  auftragLesen,
  auftragText,
  schwaerzungsTeile,
  schwaerzungsVorschau,
  standSchwaerzen,
  schwaerzungseintragLesen,
  zielVon,
  zieleAus,
  type Schwaerzungseintrag,
} from '../../../src/logic/abgleich/schwaerzen';
import { inhaltText } from '../../../src/logic/abgleich/vollstand';
import {
  feldSchwaerzen,
  vorgangErzeugen,
  vorgangKennung,
  vorgangLesen,
  vorgangPruefen,
  vorgangSchwaerzenNach,
  vorgangSignieren,
  vorgangText,
  type TeilInhalt,
  type Vorgang,
  type VorgangArt,
} from '../../../src/logic/abgleich/vorgang';
import { base64url } from '../../../src/logic/echtheit/base64url';
import { SIGNATUR_ALGO } from '../../../src/logic/echtheit/geraetecode';
import { aendern, objektAnlegen, type Wer } from '../../../src/logic/modell/bestand';
import { bestandKanonisch } from '../../../src/logic/abgleich/anwenden';
import type { Bestand, Eintrag } from '../../../src/logic/modell/typen';
import { benutzerAnlegen, geraetAnlegen } from '../../../src/logic/rechte/geraeteVerwalten';
import { rechteSetzen, type Rechte } from '../../../src/logic/rechte/rechte';

const AM = '2026-11-21T10:00:00';
const TAG = '2026-11-21';
const VEREIN = 'verein-z6';
const wer: Wer = { am: AM, von: 'anna', geraet: 'A' };
const e = (wert: Eintrag['wert'], erfasstAm = AM): Eintrag => ({
  wert,
  erfasstAm,
  quelle: 'app',
});
const fest = (n: number) => new Uint8Array(n).fill(7);

// the invented values that must vanish
const GEHEIM = [
  'Zwetschgenbaum',
  'Pflaumenhain',
  'Quirin',
  'Holundergasse',
  'DE89370400440532013000',
];
const BLEIBT = 'Mustermann';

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

async function vorgang(
  g: Geraet,
  benutzer: string,
  teile: readonly TeilInhalt[],
  o: { art?: VorgangArt; basis?: number; atomar?: boolean; seite?: string } = {},
): Promise<Vorgang> {
  g.nr++;
  const v = await vorgangErzeugen(
    {
      verein: VEREIN,
      geraet: g.kennung,
      nr: g.nr,
      basis: o.basis ?? 0,
      basisKette: '',
      benutzer,
      seite: o.seite ?? 'mitglieder',
      art: o.art ?? 'aendern',
      atomar: o.atomar ?? true,
      geraetezeit: AM,
      teile,
    },
    fest,
  );
  return vorgangSignieren(v, { signieren: g.signieren });
}

const nur = (...seiten: string[]): Rechte => ({
  seiten: Object.fromEntries(
    seiten.map((s) => [s, { lesen: true, schreiben: true }]),
  ) as Rechte['seiten'],
  rechteVerwalten: false,
});

/** The stock P is born with: person, address, bank account (with history), and an unrelated person. */
function personTeile(b: Bestand): TeilInhalt[] {
  let x = objektAnlegen(b, 'p1', 'person');
  x = aendern(x, 'p1-v', 'p1', 'vorname', [e('Quirin')], wer);
  x = aendern(x, 'p1-n', 'p1', 'nachname', [e('Zwetschgenbaum')], wer);
  x = objektAnlegen(x, 'an1', 'anschrift', { personId: 'p1', art: 'haupt' });
  x = aendern(x, 'an1-s', 'an1', 'strasse', [e('Holundergasse 7')], wer);
  x = objektAnlegen(x, 'bk1', 'bankverbindung', { personId: 'p1' });
  x = aendern(x, 'bk1-i', 'bk1', 'iban', [e('DE89370400440532013000')], wer);
  x = objektAnlegen(x, 'q1', 'person');
  x = aendern(x, 'q1-n', 'q1', 'nachname', [e(BLEIBT)], wer);
  return [
    ...aufzeichnen(b, x),
    // the old program's history of P (kind „verlauf“, as the founding brings it)
    {
      typ: 'verlauf',
      objektId: 'p1',
      zeilen: [
        {
          id: 'spg-1',
          feld: 'nachname',
          vorher: [e('Pflaumenhain', '2020-05-01T00:00:00')],
          nachher: [e('Zwetschgenbaum', '2021-05-01T00:00:00')],
          erfasstAm: '2021-05-01T00:00:00',
          quelle: 'spg-protokoll',
          status: 'angewendet',
        },
      ],
    },
  ];
}

interface Welt {
  a: Geraet;
  b: Geraet;
  c: Geraet;
  schluessel: Map<string, string>;
  /** Server order: every transaction. */
  folge: Vorgang[];
}

/** Echtheit for every transaction (the keys are fixed, so it can be judged beforehand). */
async function echtheiten(
  w: Welt,
  vs: readonly Vorgang[],
): Promise<Map<string, string | undefined>> {
  const m = new Map<string, string | undefined>();
  for (const v of vs)
    m.set(vorgangKennung(v.kopf), await vorgangEchtheit(v, w.schluessel.get(v.kopf.geraet) ?? ''));
  return m;
}

async function spielen(
  w: Welt,
  vs: readonly Vorgang[],
  ab: AnwendStand = anwendStandNeu(),
  ersterEingang = 1,
  reihenfolge?: readonly number[],
): Promise<{ stand: AnwendStand; ergebnisse: VorgangErgebnis[] }> {
  const echt = await echtheiten(w, vs);
  const eingaenge: Eingangsvorgang[] = vs.map((v, i) => ({
    eingang: ersterEingang + i,
    vorgang: v,
  }));
  const kontext = (x: Eingangsvorgang): AnwendKontext => {
    const g = echt.get(vorgangKennung(x.vorgang.kopf));
    return { tag: TAG, ...(g !== undefined ? { echtheit: g } : {}) };
  };
  let s = ab;
  const ergebnisse: VorgangErgebnis[] = [];
  // deliver in any order (the device keeps what it cannot apply yet)
  const ordnung = reihenfolge ?? eingaenge.map((_, i) => i);
  let wartend: Eingangsvorgang[] = [];
  for (const i of ordnung) {
    const r = eingaengeAnwenden(s, [...wartend, eingaenge[i] as Eingangsvorgang], kontext);
    s = r.stand;
    ergebnisse.push(...r.ergebnisse);
    wartend = [...r.wartend];
  }
  expect(wartend).toEqual([]);
  return { stand: s, ergebnisse };
}

const ausgang = (r: { ergebnisse: VorgangErgebnis[] }, v: Vorgang) =>
  r.ergebnisse.filter((x) => x.kennung === vorgangKennung(v.kopf)).at(-1)?.ausgang;

/** Founding with P, users berta (Mitglieder) and carl (Mitglieder + Datenschutz), their devices. */
async function welt(): Promise<Welt & { s: AnwendStand }> {
  const a = await neuesGeraet('A');
  const b = await neuesGeraet('B');
  const c = await neuesGeraet('C');
  const schluessel = new Map([
    ['A', a.punkt],
    ['B', b.punkt],
    ['C', c.punkt],
  ]);
  const w: Welt = { a, b, c, schluessel, folge: [] };
  const g = await vorgang(
    a,
    'anna',
    [
      ...genesisTeile({
        vereinskennung: VEREIN,
        benutzer: { kennung: 'anna', name: 'Anna' },
        geraet: { kennung: 'A', name: 'A', signaturSchluessel: a.punkt },
        wer,
      }),
    ],
    { art: 'genesis' },
  );
  w.folge.push(g);
  let s = (await spielen(w, [g])).stand;
  const schritt = async (f: (x: Bestand) => Bestand) => {
    const v = await vorgang(a, 'anna', aufzeichnen(s.bestand, f(s.bestand)), { basis: s.eingang });
    w.folge.push(v);
    const r = await spielen(w, [v], s, s.eingang + 1);
    expect(ausgang(r, v)?.art).toBe('uebernommen');
    s = r.stand;
  };
  await schritt((x) => {
    let y = benutzerAnlegen(x, 'u1', 'anna', 'berta', 'Berta', TAG, wer);
    y = rechteSetzen(y, 'r1', 'anna', 'berta', nur('mitglieder'), TAG, wer);
    y = geraetAnlegen(
      y,
      'g1',
      'anna',
      { kennung: 'B', name: 'B', signaturSchluessel: b.punkt },
      'berta',
      TAG,
      wer,
    );
    y = benutzerAnlegen(y, 'u2', 'anna', 'carl', 'Carl', TAG, wer);
    y = rechteSetzen(y, 'r2', 'anna', 'carl', nur('mitglieder', 'datenschutz'), TAG, wer);
    return geraetAnlegen(
      y,
      'g2',
      'anna',
      { kennung: 'C', name: 'C', signaturSchluessel: c.punkt },
      'carl',
      TAG,
      wer,
    );
  });
  // P comes with the stock (as with the take-over), with its history
  const pv = await vorgang(a, 'anna', personTeile(s.bestand), { basis: s.eingang });
  w.folge.push(pv);
  const r = await spielen(w, [pv], s, s.eingang + 1);
  expect(ausgang(r, pv)?.art).toBe('uebernommen');
  s = r.stand;
  // a later change of the name (the old one stays in the log)
  await schritt((x) =>
    aendern(
      x,
      'p1-n2',
      'p1',
      'nachname',
      [
        ...(x.objekte.get('p1')?.felder.nachname ?? []),
        e('Zwetschgenbaum-Neu', '2026-11-21T11:00:00'),
      ],
      wer,
    ),
  );
  return { ...w, s };
}

const ctx = (g: Geraet, benutzer: string, basis: number): VorgangKontext => ({
  verein: VEREIN,
  geraet: g.kennung,
  nr: g.nr + 1,
  basis,
  basisKette: '',
  benutzer,
  geraetezeit: AM,
  zufall: fest,
});

const enthaeltGeheim = (text: string) => GEHEIM.filter((g) => text.includes(g));

describe('Z6 Schwärzen: the parts and the preview', () => {
  it('covers the person, address, bank account; not the technical marks; values never in the parts', async () => {
    const { s } = await welt();
    const teile = schwaerzungsTeile(s.bestand, 'p1');
    expect(teile).toEqual([
      { typ: 'schwaerzen', objektId: 'p1', felder: ['nachname', 'vorname'] },
      { typ: 'schwaerzen', objektId: 'an1', felder: ['strasse'] },
      { typ: 'schwaerzen', objektId: 'bk1', felder: ['iban'] },
    ]);
    expect(enthaeltGeheim(JSON.stringify(teile))).toEqual([]);
    const v = schwaerzungsVorschau(s.bestand, teile);
    expect(v.objekte).toBe(3);
    expect(v.felder).toBe(4);
    expect(v.eintraege).toBe(5);
    expect(v.protokollzeilen).toBeGreaterThanOrEqual(6);
  });
});

describe('Z-21: redaction of a person with name and IBAN in the history', () => {
  it('applies, redacts fields and log, rejects a late change with old content, leaves nothing to find', async () => {
    const w = await welt();
    let s = w.s;
    const basisVorher = s.eingang;
    // B writes BEFORE it learns of the redaction (basis before Sw)
    const spaet = await vorgang(
      w.b,
      'berta',
      [
        {
          typ: 'feld',
          objektId: 'p1',
          feld: 'nachname',
          vorher: s.bestand.objekte.get('p1')?.felder.nachname ?? [],
          nachher: [e('Zwetschgenbaum-Falsch')],
        },
      ],
      { basis: basisVorher },
    );
    const f = await schwaerzenVorgang(
      ctx(w.c, 'carl', s.eingang),
      s.bestand,
      'p1',
      'Antrag nach Art. 17',
    );
    w.c.nr++;
    const sw = await vorgangSignieren(f.vorgang, { signieren: w.c.signieren });
    expect(sw.kopf.art).toBe('schwaerzen');
    expect(sw.kopf.atomar).toBe(true);
    expect(enthaeltGeheim(vorgangText(sw))).toEqual([]);
    const r = await spielen(w, [sw, spaet], s, s.eingang + 1);
    expect(ausgang(r, sw)).toEqual({ art: 'uebernommen' });
    const b = ausgang(r, spaet);
    expect(b?.art).toBe('abgelehnt');
    expect(b?.art === 'abgelehnt' && b.grund).toMatch(/Inhalt entfernt/);
    s = r.stand;
    w.folge.push(sw, spaet);

    // the fields: every entry null, marked; dates stay
    const p = s.bestand.objekte.get('p1');
    for (const feld of ['vorname', 'nachname'])
      for (const x of p?.felder[feld] ?? [])
        expect(x).toMatchObject({ wert: null, geschwaerzt: true });
    expect(p?.felder.nachname).toHaveLength(2);
    expect(p?.felder.geschwaerztAm?.[0]?.wert).toBe(TAG);
    expect(s.bestand.objekte.get('bk1')?.felder.iban?.[0]).toMatchObject({
      wert: null,
      geschwaerzt: true,
    });
    // nothing to find: state, full state, fingerprint input
    const voll = inhaltText(s).text;
    expect(enthaeltGeheim(voll)).toEqual([]);
    expect(enthaeltGeheim(JSON.stringify(bestandKanonisch(s.bestand)))).toEqual([]);
    expect(voll).toContain(BLEIBT);
    // the log of P: lines stay (with ids), their values are gone
    const zeilen = s.bestand.protokoll.filter((a) => a.objektId === 'p1' && a.feld === 'nachname');
    expect(zeilen.map((z) => z.id)).toContain('spg-1');
    for (const z of zeilen) for (const x of [...z.vorher, ...z.nachher]) expect(x.wert).toBeNull();
  });

  it('earlier transactions: content and salt removed, heads and signatures checkable, the chain stays', async () => {
    const w = await welt();
    const f = await schwaerzenVorgang(ctx(w.c, 'carl', w.s.eingang), w.s.bestand, 'p1', 'Art. 17');
    w.c.nr++;
    const sw = await vorgangSignieren(f.vorgang, { signieren: w.c.signieren });
    const alle = [...w.folge, sw];
    const ziel = zielVon(zieleAus(schwaerzungsTeile(w.s.bestand, 'p1')));
    const K = vorgangKennung(sw.kopf);
    const kopien = alle.map((v) => vorgangSchwaerzenNach(v, ziel, K) ?? v);
    // the founding and the users' transactions do not touch P; P's transactions are redacted
    expect(kopien.filter((k, i) => k !== alle[i])).toHaveLength(2);
    for (const k of kopien) {
      const text = vorgangText(k);
      expect(enthaeltGeheim(text)).toEqual([]);
      const gelesen = vorgangLesen(text);
      expect(gelesen).toEqual(k);
      const pr = await vorgangPruefen(gelesen, {
        signaturSchluessel: w.schluessel.get(k.kopf.geraet) ?? '',
      });
      expect(pr.ok).toBe(true);
      expect(k.kopf).toEqual(alle[kopien.indexOf(k)]?.kopf);
    }
    expect(
      (await vorgangPruefen(kopien[2] as Vorgang, { signaturSchluessel: w.a.punkt })).teile,
    ).toContain('geschwaerzt');
    // a device that replays the redacted copies from the beginning ends exactly like one that saw the originals
    const original = await spielen(w, alle);
    const nachgespielt = await spielen(w, kopien);
    expect(standPruefwert(nachgespielt.stand)).toBe(standPruefwert(original.stand));
    expect(nachgespielt.stand.kette).toBe(original.stand.kette);
    expect(enthaeltGeheim(inhaltText(nachgespielt.stand).text)).toEqual([]);
  });

  it('ABG-7: a redacted copy whose field part carries values again is refused, not taken as genuine', async () => {
    const w = await welt();
    const f = await schwaerzenVorgang(ctx(w.c, 'carl', w.s.eingang), w.s.bestand, 'p1', 'Art. 17');
    w.c.nr++;
    const sw = await vorgangSignieren(f.vorgang, { signieren: w.c.signieren });
    const alle = [...w.folge, sw];
    const ziel = zielVon(zieleAus(schwaerzungsTeile(w.s.bestand, 'p1')));
    const kopien = alle.map((v) => vorgangSchwaerzenNach(v, ziel, vorgangKennung(sw.kopf)) ?? v);
    const i = kopien.findIndex((k, n) => k !== alle[n]);
    const kopie = kopien[i] as Vorgang;
    const j = kopie.teile.findIndex(
      (t) => t?.geschwaerzt !== undefined && t.inhalt.typ === 'feld' && t.inhalt.feld === 'iban',
    );
    expect(j).toBeGreaterThanOrEqual(0);
    const alt = kopie.teile[j];
    if (!alt || alt.inhalt.typ !== 'feld') throw new Error('kein Feldteil');
    // the head and its signature stay; only the unsigned skeleton gets another IBAN
    const gefaelscht: Vorgang = {
      ...kopie,
      teile: kopie.teile.map((t, n) =>
        n === j ? { ...alt, inhalt: { ...alt.inhalt, nachher: [e('DE02120300000000202051')] } } : t,
      ),
    };
    expect((await vorgangPruefen(gefaelscht, { signaturSchluessel: w.a.punkt })).ok).toBe(true);
    const folge = kopien.map((k, n) => (n === i ? gefaelscht : k));
    const r = await spielen(w, folge);
    const a = ausgang(r, gefaelscht);
    expect(a?.art).toBe('abgelehnt');
    expect(a?.art === 'abgelehnt' && a.grund).toMatch(/trägt noch Werte/);
    expect(inhaltText(r.stand).text).not.toContain('DE02120300000000202051');
  });

  it('converges over every delivery order (originals and redacted copies, with repeats)', async () => {
    const w = await welt();
    const spaet = await vorgang(
      w.b,
      'berta',
      [
        {
          typ: 'feld',
          objektId: 'an1',
          feld: 'strasse',
          vorher: w.s.bestand.objekte.get('an1')?.felder.strasse ?? [],
          nachher: [e('Holundergasse 9')],
        },
      ],
      { basis: w.s.eingang },
    );
    const f = await schwaerzenVorgang(ctx(w.c, 'carl', w.s.eingang), w.s.bestand, 'p1', 'Art. 17');
    w.c.nr++;
    const sw = await vorgangSignieren(f.vorgang, { signieren: w.c.signieren });
    const alle = [...w.folge, sw, spaet];
    const ziel = zielVon(zieleAus(schwaerzungsTeile(w.s.bestand, 'p1')));
    const kopien = alle.map((v) => vorgangSchwaerzenNach(v, ziel, vorgangKennung(sw.kopf)) ?? v);
    expect(enthaeltGeheim(vorgangText(kopien.at(-1) as Vorgang))).toEqual([]);
    const ziel0 = standPruefwert((await spielen(w, alle)).stand);
    const n = alle.length;
    let zufall = 3;
    for (let runde = 0; runde < 6; runde++) {
      const ordnung = [...Array(n).keys()].sort(
        () => ((zufall = (zufall * 7919 + 13) % 104729) % 3) - 1,
      );
      expect(standPruefwert((await spielen(w, alle, undefined, 1, ordnung)).stand)).toBe(ziel0);
      expect(standPruefwert((await spielen(w, kopien, undefined, 1, ordnung)).stand)).toBe(ziel0);
    }
    const r = await spielen(w, kopien);
    expect(ausgang(r, spaet)?.art).toBe('abgelehnt');
  });

  it('the list of redactions: an older state (before Sw) is cleaned at once and then meets the others', async () => {
    const w = await welt();
    const alt = w.s; // e.g. a full state or a backup from before the redaction
    const f = await schwaerzenVorgang(ctx(w.c, 'carl', alt.eingang), alt.bestand, 'p1', 'Art. 17');
    w.c.nr++;
    const sw = await vorgangSignieren(f.vorgang, { signieren: w.c.signieren });
    const eintrag: Schwaerzungseintrag = {
      kennung: vorgangKennung(sw.kopf),
      eingang: alt.eingang + 1,
      benutzer: 'carl',
      am: AM,
      ziele: [...zieleAus(sw.teile.flatMap((t) => (t ? [t.inhalt] : [])))].map(([id, s]) => [
        id,
        [...s],
      ]),
    };
    expect(schwaerzungseintragLesen(JSON.parse(JSON.stringify(eintrag)))).toEqual(eintrag);
    const gereinigt = standSchwaerzen(alt, eintrag);
    expect(enthaeltGeheim(inhaltText(gereinigt).text)).toEqual([]);
    expect(standSchwaerzen(gereinigt, eintrag)).toEqual(gereinigt);
    const ende = await spielen(w, [sw], gereinigt, alt.eingang + 1);
    const normal = await spielen(w, [sw], alt, alt.eingang + 1);
    expect(standPruefwert(ende.stand)).toBe(standPruefwert(normal.stand));
  });

  it('without the right of the page „Datenschutz“ the redaction is rejected and changes nothing', async () => {
    const w = await welt();
    const f = await schwaerzenVorgang(ctx(w.b, 'berta', w.s.eingang), w.s.bestand, 'p1', 'Art. 17');
    w.b.nr++;
    const sw = await vorgangSignieren(f.vorgang, { signieren: w.b.signieren });
    const r = await spielen(w, [sw], w.s, w.s.eingang + 1);
    const a = ausgang(r, sw);
    expect(a).toEqual({ art: 'abgelehnt', grund: 'ohne Schreibrecht für datenschutz' });
    expect(r.stand.bestand).toEqual(w.s.bestand);
  });

  it('refuses parts of kind „schwärzen“ outside a redaction, and objects of another person', async () => {
    const w = await welt();
    const falsch = await vorgang(w.c, 'carl', [
      { typ: 'schwaerzen', objektId: 'p1', felder: ['nachname'] },
    ]);
    const r = await spielen(w, [falsch], w.s, w.s.eingang + 1);
    expect(ausgang(r, falsch)?.art).toBe('abgelehnt');
    const fremd = await vorgang(
      w.c,
      'carl',
      [
        { typ: 'schwaerzen', objektId: 'p1', felder: ['nachname'] },
        { typ: 'schwaerzen', objektId: 'q1', felder: ['nachname'] },
      ],
      { art: 'schwaerzen', basis: r.stand.eingang, seite: 'datenschutz' },
    );
    const r2 = await spielen(w, [fremd], r.stand, r.stand.eingang + 1);
    const a = ausgang(r2, fremd);
    expect(a?.art === 'abgelehnt' && a.grund).toMatch(/gehört nicht zur Person/);
  });

  it('a change written after the redaction on the redacted values (vorher = redacted) applies normally', async () => {
    const w = await welt();
    const f = await schwaerzenVorgang(ctx(w.c, 'carl', w.s.eingang), w.s.bestand, 'p1', 'Art. 17');
    w.c.nr++;
    const sw = await vorgangSignieren(f.vorgang, { signieren: w.c.signieren });
    const r = await spielen(w, [sw], w.s, w.s.eingang + 1);
    const jetzt = r.stand.bestand.objekte.get('p1')?.felder.nachname ?? [];
    const neu = await vorgang(
      w.b,
      'berta',
      [
        {
          typ: 'feld',
          objektId: 'p1',
          feld: 'nachname',
          vorher: jetzt,
          nachher: [...jetzt, e('Anonym')],
        },
      ],
      { basis: r.stand.eingang },
    );
    const r2 = await spielen(w, [neu], r.stand, r.stand.eingang + 1);
    expect(ausgang(r2, neu)).toEqual({ art: 'uebernommen' });
  });
});

describe('Z6 with content blocks (a large transaction)', () => {
  it('redacts the part inside its block, the block check value and signature stay, replay converges', async () => {
    const w = await welt();
    // a large transaction: 600 contacts, one of them P's (with an e-mail address that must vanish)
    let x = w.s.bestand;
    x = objektAnlegen(x, 'k-p1', 'kontakt', { personId: 'p1', art: 'email' });
    x = aendern(x, 'k-p1-w', 'k-p1', 'wert', [e('quirin@zwetschgenbaum.invalid')], wer);
    for (let i = 0; i < 600; i++) {
      x = objektAnlegen(x, `k-${i}`, 'kontakt', { personId: 'q1', art: 'telefon' });
      x = aendern(x, `k-${i}-w`, `k-${i}`, 'wert', [e(`0000-${i}`)], wer);
    }
    const gross = await vorgang(w.a, 'anna', aufzeichnen(w.s.bestand, x), { basis: w.s.eingang });
    expect(gross.kopf.blocks?.length).toBeGreaterThan(0);
    const r0 = await spielen(w, [gross], w.s, w.s.eingang + 1);
    expect(ausgang(r0, gross)?.art).toBe('uebernommen');
    const f = await schwaerzenVorgang(
      ctx(w.c, 'carl', r0.stand.eingang),
      r0.stand.bestand,
      'p1',
      'Art. 17',
    );
    w.c.nr++;
    const sw = await vorgangSignieren(f.vorgang, { signieren: w.c.signieren });
    const alle = [...w.folge, gross, sw];
    const ziel = zielVon(zieleAus(schwaerzungsTeile(r0.stand.bestand, 'p1')));
    const kopie = vorgangSchwaerzenNach(gross, ziel, vorgangKennung(sw.kopf));
    expect(kopie).toBeDefined();
    const k = kopie as Vorgang;
    expect(k.kopf).toEqual(gross.kopf);
    expect(vorgangText(k)).not.toContain('zwetschgenbaum.invalid');
    expect(vorgangText(gross)).toContain('zwetschgenbaum.invalid');
    // only the block that holds P's contact changed
    const geaendert = (k.bloecke ?? []).filter((b, i) => b !== gross.bloecke?.[i]);
    expect(geaendert).toHaveLength(1);
    expect(
      (await vorgangPruefen(vorgangLesen(vorgangText(k)), { signaturSchluessel: w.a.punkt })).ok,
    ).toBe(true);
    const kopien = alle.map((v) => vorgangSchwaerzenNach(v, ziel, vorgangKennung(sw.kopf)) ?? v);
    const original = await spielen(w, alle);
    const nach = await spielen(w, kopien);
    expect(standPruefwert(nach.stand)).toBe(standPruefwert(original.stand));
    expect(inhaltText(nach.stand).text).not.toContain('zwetschgenbaum.invalid');
  });
});

describe('Z6: fields, parts and the deletion order', () => {
  it('feldSchwaerzen keeps dates and author, is idempotent', () => {
    const f: Eintrag[] = [
      { wert: 'x', gueltigAb: '2020-01-01', erfasstAm: AM, erfasstVon: 'u', quelle: 'app' },
    ];
    const g = feldSchwaerzen(f);
    expect(g).toEqual([
      {
        wert: null,
        gueltigAb: '2020-01-01',
        erfasstAm: AM,
        erfasstVon: 'u',
        quelle: 'app',
        geschwaerzt: true,
      },
    ]);
    expect(feldSchwaerzen(g)).toEqual(g);
  });

  it('a redacted part cannot carry a salt; only field and history parts are redacted', () => {
    const roh = (t: unknown) =>
      JSON.stringify({
        format: 'bv-vorgang:1',
        kopf: {
          v: 1,
          verein: 'v',
          geraet: 'A',
          nr: 1,
          basis: 0,
          basisKette: '',
          benutzer: 'a',
          seite: 'mitglieder',
          art: 'aendern',
          atomar: false,
          geraetezeit: AM,
          teile: [{ i: 0, pruef: '0'.repeat(64) }],
          eindeutig: [],
          voraussetzungen: [],
        },
        teile: [t],
      });
    const anlegen = { typ: 'anlegen', objektId: 'x', objektart: 'person', bezug: {} };
    expect(() => vorgangLesen(roh({ geschwaerzt: 'C:1', inhalt: anlegen }))).toThrow();
    expect(() =>
      vorgangLesen(roh({ geschwaerzt: 'C:1', salz: 'a'.repeat(22), inhalt: anlegen })),
    ).toThrow();
    const feld = { typ: 'feld', objektId: 'x', feld: 'n', vorher: [], nachher: [] };
    expect(vorgangLesen(roh({ geschwaerzt: 'C:1', inhalt: feld })).teile[0]?.geschwaerzt).toBe(
      'C:1',
    );
    expect(() => vorgangLesen(roh({ geschwaerzt: 'kaputt', inhalt: feld }))).toThrow();
  });

  it('the order text is canonical; reading is strict', () => {
    const a = {
      f: AUFTRAG_FORMAT,
      verein: 'v',
      schwaerzung: 'C:3',
      eingang: 9,
      pakete: [
        { nr: 7, alt: 'a'.repeat(64), neu: 'b'.repeat(64), signatur: 'sig' },
        { nr: 2, alt: 'c'.repeat(64), neu: 'd'.repeat(64), signatur: 'sig' },
      ],
      dokumente: ['e'.repeat(64), 'e'.repeat(64)],
      vollstaende: ['2026-11-21'],
    } as const;
    const t = auftragText(a);
    expect(auftragLesen(t).pakete.map((p) => p.nr)).toEqual([2, 7]);
    expect(auftragLesen(t).dokumente).toHaveLength(1);
    expect(auftragKennung(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(() => auftragLesen(JSON.stringify(a))).toThrow();
    expect(() => auftragLesen(t.replace('"C:3"', '"C:x"'))).toThrow();
  });
});
