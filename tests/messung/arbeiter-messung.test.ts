// Measurement, not a check: which steps of founding and the first round take how long (Node, direct path),
// and which of them the worker takes off the main thread. Runs only with BV_MESSEN=1:
//   BV_MESSEN=1 npx vitest run tests/messung --testTimeout=300000 --disableConsoleIntercept
// The numbers in `docs/ergebnisse/abgleich-verdrahtung.md` (chapter „Arbeiter“) come from here.
import { describe, it } from 'vitest';
import { bestandSpeichern } from '../../src/io/ablage';
import { aktionAusfuehren } from '../../src/io/abgleich/aktion';
import {
  vereinsZugangLaden,
  vereinsZugangSpeichern,
  vereinsschluesselRohLaden,
} from '../../src/io/abgleich/vereinsschluessel';
import { RechnerDirekt, type Rechner } from '../../src/io/arbeiter/rechner';
import { beitragsartAnlegen, beitragszuordnungAnlegen } from '../../src/logic/modell/beitraege';
import { mitgliedAnlegen } from '../../src/logic/modell/mitglied';
import { LEERER_BESTAND, type Bestand } from '../../src/logic/modell/typen';
import { beispielstand } from '../logic/speicher/beispielstand';
import { antwortVon, fakeServer, geraetBauen } from '../io/abgleich/hilfen';

const an = process.env.BV_MESSEN === '1';

function messend(zeiten: Map<string, number>): Rechner {
  const r = new RechnerDirekt();
  return {
    art: 'direkt',
    beenden: () => r.beenden(),
    ausfuehren: async (name, ein, rueckrufe, opt) => {
      const t0 = performance.now();
      try {
        return await r.ausfuehren(name, ein, rueckrufe, opt);
      } finally {
        zeiten.set(name, (zeiten.get(name) ?? 0) + performance.now() - t0);
      }
    },
  };
}

const ms = (t0: number) => Math.round(performance.now() - t0);
const zeigen = (was: string, zeiten: Map<string, number>, gesamt: number) =>
  process.stderr.write(
    `MESSUNG ${was}: gesamt ${gesamt} ms; im Arbeiter laufen: ${[...zeiten].map(([k, v]) => `${k} ${Math.round(v)} ms`).join(', ') || '–'}\n`,
  );

function gross(n: number): Bestand {
  let z = 0;
  const neu = () => `s${++z}`;
  const wer = { am: '2026-11-20T10:00:00', von: 'anna', geraet: 'x' };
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
  return b;
}

describe.skipIf(!an)('Messung', () => {
  for (const [name, bestand] of [
    ['Beispielverein A', () => beispielstand().abbildung.bestand],
    ['500 Mitglieder', () => gross(500)],
  ] as const) {
    it(
      name,
      async () => {
        const server = fakeServer();
        const zeiten = new Map<string, number>();
        const a = await geraetBauen(server, 1, 'anna', { rechner: messend(zeiten) });
        await bestandSpeichern(a.kasten, {
          ...beispielstand(),
          abbildung: { ...beispielstand().abbildung, bestand: bestand() },
        });
        let t0 = performance.now();
        await a.maschine.gruenden({ benutzer: { kennung: 'anna', name: 'Anna' } });
        zeigen(`${name}: Gründen`, new Map(zeiten), ms(t0));
        zeiten.clear();
        t0 = performance.now();
        await a.maschine.abgleichen();
        zeigen(`${name}: erste Runde von A (hochladen + holen)`, new Map(zeiten), ms(t0));
        zeiten.clear();
        const b = await geraetBauen(server, 2, 'anna', { rechner: messend(zeiten) });
        await vereinsZugangSpeichern(
          b.kasten,
          (await vereinsZugangLaden(a.kasten))?.verein ?? '',
          (await vereinsschluesselRohLaden(a.kasten)) ?? new Uint8Array(),
        );
        await a.maschine.geraetAufnehmen(await antwortVon(b, 'B'), 'anna');
        await a.maschine.abgleichen();
        zeiten.clear();
        t0 = performance.now();
        await b.maschine.abgleichen();
        zeigen(`${name}: erste Runde eines neuen Geräts`, new Map(zeiten), ms(t0));
        zeiten.clear();
        t0 = performance.now();
        await a.maschine.vollstandSichern();
        zeigen(`${name}: Vollstand`, new Map(zeiten), ms(t0));
        if (name === '500 Mitglieder') {
          t0 = performance.now();
          await aktionAusfuehren(a.maschine, 'beitragslauf', {
            jahr: 2027,
            zeitraum: 'jahr',
            stichtag: '2027-01-01',
          });
          process.stderr.write(
            `MESSUNG ${name}: Beitragslauf bauen (bleibt im Hauptthread): ${ms(t0)} ms\n`,
          );
        }
      },
      300_000,
    );
  }
});
