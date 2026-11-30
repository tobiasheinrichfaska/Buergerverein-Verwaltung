import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Maschine } from '../../src/io/abgleich/maschine';
import { LEERER_BESTAND, type Bestand } from '../../src/logic/modell/typen';
import type { Vereinsstand } from '../../src/logic/speicher/vereinsstand';
import { alleRechte, rechteSetzen } from '../../src/logic/rechte/rechte';
import {
  aenderungStarten,
  schreibMeldung,
  schreibenMit,
  type AenderungsUmgebung,
} from '../../src/ui/aenderung';

const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'pc' };
// the only manager gives up managing: refused by the rules
const regelbruch = (alt: Bestand) =>
  rechteSetzen(
    alt,
    'c1',
    'anna',
    'anna',
    { ...alleRechte(), rechteVerwalten: false },
    '2026-11-20',
    wer,
  );

const stand = { abbildung: { bestand: LEERER_BESTAND } } as unknown as Vereinsstand;
const verein = {
  stellen: async (bauen: (c: unknown, b: Bestand, n: () => string) => Promise<unknown>) =>
    bauen({}, LEERER_BESTAND, () => 'x'),
} as unknown as Maschine;

const umgebung = (u: Partial<AenderungsUmgebung> = {}): AenderungsUmgebung => ({
  aktuell: stand,
  zu: false,
  ohneSperre: false,
  maschine: undefined,
  melden: vi.fn(),
  ablegen: () => Promise.resolve(),
  ...u,
});

// „Rechte … gespeichert“ appeared although the club had refused the change
describe('a write the caller waits for', () => {
  it('passes a rule violation of the club transaction on to the caller', async () => {
    const a = aenderungStarten(regelbruch, umgebung({ maschine: verein }));
    await expect(a.fertig).rejects.toThrow(/Mindestens ein Benutzer/);
  });
  it('passes a failed device write on to the caller', async () => {
    const a = aenderungStarten(
      (alt) => ({ ...alt }),
      umgebung({ ablegen: () => Promise.reject(new Error('Speicher voll')) }),
    );
    await expect(a.fertig).rejects.toThrow('Speicher voll');
  });
  it('refuses without the write lock and in a reading tab', async () => {
    for (const u of [{ ohneSperre: true }, { zu: true }]) {
      const a = aenderungStarten((alt) => ({ ...alt }), umgebung(u));
      expect(a.genommen).toBe(false);
      await expect(a.fertig).rejects.toThrow(Error);
    }
  });
  it('reports success only once the write is through', async () => {
    await expect(schreibMeldung(Promise.resolve(), 'gut', 'schlecht')).resolves.toEqual({
      ok: true,
      text: 'gut',
    });
    await expect(
      schreibMeldung(Promise.reject(new Error('Speicher voll')), 'gut', 'schlecht'),
    ).resolves.toEqual({ ok: false, text: 'schlecht: Speicher voll' });
  });
  it('rights and the collection note wait for the write', () => {
    for (const seite of ['Rechte', 'Einzug']) {
      const quelle = readFileSync(`src/ui/seiten/${seite}.tsx`, 'utf8');
      expect(quelle, seite).toContain('schreibMeldung(');
      expect(quelle, seite).toContain('bestandSchreiben(');
      expect(quelle, seite).not.toContain('bestandAendern');
    }
    expect(readFileSync('src/ui/seiten/Einzug.tsx', 'utf8')).toContain('<SpeicherHinweis />');
  });
});

// NEU-C: „Ablegen“ and „Abgleich: Datei einlesen“ read the builder's result right after handing the change over;
// with the sync the builder runs later inside the transaction, so the page threw „nicht übernommen“ although
// the document was filed (and a retry filed it twice)
describe('a change with a result (NEU-C)', () => {
  // the club: the builder runs only after a turn, as in `Maschine.stellen` (`nacheinander`)
  const spaeterVerein = {
    stellen: async (bau: (c: unknown, b: Bestand, n: () => string) => Promise<unknown>) => {
      await new Promise((r) => setTimeout(r, 0));
      return bau({}, LEERER_BESTAND, () => 'x');
    },
  } as unknown as Maschine;
  // unchanged stock: the stand-in needs no signed transaction, the builder still runs inside `stellen`
  const mitErgebnis = (alt: Bestand) => ({ bestand: alt, id: 'dok-1' });

  it('the builder has not run yet when the change is handed over', () => {
    let gelaufen = false;
    const a = aenderungStarten(
      (alt) => {
        gelaufen = true;
        return { ...alt };
      },
      umgebung({ maschine: spaeterVerein }),
    );
    expect(a.genommen).toBe(true);
    expect(gelaufen).toBe(false);
  });

  it('schreibenMit resolves with the result once the transaction is through', async () => {
    const schreiben = (f: (alt: Bestand) => Bestand) =>
      aenderungStarten(f, umgebung({ maschine: spaeterVerein })).fertig;
    await expect(schreibenMit(schreiben, mitErgebnis)).resolves.toMatchObject({ id: 'dok-1' });
  });

  it('schreibenMit passes a refusal on', async () => {
    const schreiben = (f: (alt: Bestand) => Bestand) =>
      aenderungStarten(f, umgebung({ ohneSperre: true })).fertig;
    await expect(schreibenMit(schreiben, mitErgebnis)).rejects.toThrow(Error);
  });

  it('„Ablegen“ and „Abgleich“ read the result through schreibenMit', () => {
    for (const seite of ['Ablegen', 'Abgleich']) {
      const quelle = readFileSync(`src/ui/seiten/${seite}.tsx`, 'utf8');
      expect(quelle, seite).toContain('await schreibenMit(bestandSchreiben');
      expect(quelle, seite).not.toContain('bestandAendern');
    }
  });
});
