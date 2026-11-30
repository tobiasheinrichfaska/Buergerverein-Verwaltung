// R5B-1: with the sync, anonymising freed the document files as soon as the change was pending; a refused
// transaction or a proposal brought the person back without her files. Invented data.
import { describe, expect, it } from 'vitest';
import { nachAnnahmeFreigeben, type Bestaetigung } from '../../src/io/freigabeNachAnnahme';
import { dokumentEntfernen } from '../../src/logic/dokumente/dokumente';
import { objektAnlegen } from '../../src/logic/modell/bestand';
import { LEERER_BESTAND, type Bestand } from '../../src/logic/modell/typen';

const wer = { am: '2026-11-28T10:00:00', von: 'anna', geraet: 'pc' };
const K = 'b'.repeat(64);
const TAG = '2026-11-28';
const mitDokument = objektAnlegen(LEERER_BESTAND, 'dokument:1', 'dokument', {
  personId: 'person:x',
  kennung: K,
});
let n = 0;
const entfernt = dokumentEntfernen(mitDokument, () => `d${++n}`, 'dokument:1', '2026-11-27', wer);

/** A machine whose confirmed stock and pending count the test sets, then reports a change. */
function maschine(bestand: Bestand, ausstehend: number, gezeigt?: Bestand) {
  const hoerer = new Set<() => void>();
  let stand = { bestand, ausstehend };
  const m: Bestaetigung = {
    beobachten: (f) => {
      hoerer.add(f);
      return () => void hoerer.delete(f);
    },
    bestaetigt: () => Promise.resolve(stand),
    // the stock shown: the confirmed one with the own pending changes on top
    anzeige: () => Promise.resolve({ abbildung: { bestand: gezeigt ?? stand.bestand } }),
  };
  return {
    m,
    hoerer,
    setzen: (b: Bestand, a: number) => {
      stand = { bestand: b, ausstehend: a };
      for (const f of [...hoerer]) f();
    },
  };
}

const warten = () => new Promise((r) => setTimeout(r, 0));

function lauf(bestand: Bestand, ausstehend: number, gezeigt?: Bestand) {
  const x = maschine(bestand, ausstehend, gezeigt);
  const geloescht: string[] = [];
  const fehler: string[] = [];
  nachAnnahmeFreigeben(
    x.m,
    [K],
    () => TAG,
    (k) => {
      geloescht.push(...k);
      return Promise.resolve(undefined);
    },
    (f) => fehler.push(f),
  );
  return { ...x, geloescht, fehler };
}

describe('R5B-1: files are freed only once the club accepted the anonymising', () => {
  it('pending: nothing is freed; accepted: the file goes and the watch ends', async () => {
    const l = lauf(mitDokument, 1);
    await warten();
    expect(l.geloescht).toEqual([]);
    l.setzen(entfernt, 0);
    await warten();
    expect(l.geloescht).toEqual([K]);
    expect(l.hoerer.size).toBe(0);
  });

  it('refused or turned into a proposal: the files stay and the watch ends', async () => {
    const l = lauf(mitDokument, 1);
    await warten();
    l.setzen(mitDokument, 0);
    await warten();
    expect(l.geloescht).toEqual([]);
    expect(l.hoerer.size).toBe(0);
    expect(l.fehler).toEqual([]);
  });

  it('a file the club no longer needs at once (already confirmed) is freed at once', async () => {
    const l = lauf(entfernt, 0);
    await warten();
    expect(l.geloescht).toEqual([K]);
  });

  // R6-2: the content is the same file for every document with that identifier. A pending own change that
  // files the same file again (for another person) needs it, though the club already has the anonymising
  it('a file a later pending own change files again is not freed', async () => {
    const wieder = objektAnlegen(entfernt, 'dokument:2', 'dokument', {
      personId: 'person:y',
      kennung: K,
    });
    const l = lauf(entfernt, 1, wieder);
    await warten();
    expect(l.geloescht).toEqual([]);
    expect(l.hoerer.size).toBe(1); // still watching: the later change may be refused
  });
});
