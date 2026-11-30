// The worker's side: runs the named tasks of `logic/abgleich/rechnen.ts` for the main thread. It holds no
// state between tasks (the raw club key comes in with a task and goes with it), reaches the main thread only
// through the host calls `signieren` and `block`, and reports progress. A cancelled task stops at its next
// progress report or call (cooperative); the client also ends the worker when it is the only task.
import { AUFGABEN, type AufgabeName, type Host } from '../../logic/abgleich/rechnen';
import { browserPacker } from '../vollstand';
import {
  ArbeitAbgebrochen,
  fehlerName,
  fehlerText,
  type AnArbeiter,
  type Kanal,
  type RueckrufName,
  type VonArbeiter,
} from './protokoll';

export function arbeiterStarten(kanal: Kanal<VonArbeiter, AnArbeiter>): void {
  const abgebrochen = new Set<number>();
  const offen = new Map<string, { ok: (w: unknown) => void; nein: (e: Error) => void }>();
  let rid = 0;

  const host = (id: number): Host => {
    const pruefen = () => {
      if (abgebrochen.has(id)) throw new ArbeitAbgebrochen();
    };
    const rufen = <T>(name: RueckrufName, arg: unknown): Promise<T> => {
      pruefen();
      return new Promise<T>((ok, nein) => {
        const r = ++rid;
        offen.set(`${id}:${r}`, { ok: ok as (w: unknown) => void, nein });
        kanal.post({ t: 'rueckruf', id, rid: r, name, arg });
      });
    };
    return {
      packer: browserPacker,
      signieren: (bytes) => rufen<string>('signieren', bytes),
      block: (kennung) => rufen<Uint8Array | undefined>('block', kennung),
      fortschritt: (teil, von, text) => {
        pruefen();
        kanal.post({ t: 'fortschritt', id, teil, von, ...(text !== undefined ? { text } : {}) });
      },
    };
  };

  kanal.hoeren((m) => {
    if (m.t === 'abbruch') {
      abgebrochen.add(m.id);
      return;
    }
    if (m.t === 'antwort') {
      const w = offen.get(`${m.id}:${m.rid}`);
      offen.delete(`${m.id}:${m.rid}`);
      if (!w) return;
      if (m.ok) w.ok(m.wert);
      else
        w.nein(Object.assign(new Error(m.fehler ?? 'Rückruf fehlgeschlagen'), { rueckruf: true }));
      return;
    }
    const id = m.id;
    const aufgabe = AUFGABEN[m.name as AufgabeName] as (ein: unknown, h: Host) => Promise<unknown>;
    void (async () => {
      try {
        if (!aufgabe) throw new Error(`Unbekannte Aufgabe ${m.name}`);
        const aus = await aufgabe(m.ein, host(id));
        kanal.post({ t: 'fertig', id, aus });
      } catch (e) {
        kanal.post({
          t: 'fehler',
          id,
          name: fehlerName(e),
          meldung: fehlerText(e),
          ...((e as { rueckruf?: boolean }).rueckruf ? { rueckruf: true as const } : {}),
        });
      } finally {
        abgebrochen.delete(id);
      }
    })();
  });
  kanal.post({ t: 'bereit' });
}
