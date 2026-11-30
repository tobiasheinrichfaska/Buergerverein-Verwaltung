// The calculator the sync machine uses for the heavy steps: runs a named task (`logic/abgleich/rechnen.ts`)
// in a Web Worker, or directly on the main thread where no worker can be had (Node tests, old browsers, a
// policy that refuses it, a worker that fails to start). Same function, same result either way.
//
//   RechnerDirekt    runs the task here (a cancel signal stops it at its next progress report)
//   RechnerArbeiter  one worker, started on demand, ended after 20 s of rest, on `beenden()` (lock, logout,
//                    wipe) and when the only task is cancelled; the key material is in a message only for
//                    the length of a task
//   RechnerAuto      worker first; when it is not available the task (and every later one) runs directly
import { AUFGABEN, type AufgabeName, type Aufgaben, type Host } from '../../logic/abgleich/rechnen';
import type { Packer } from '../../logic/abgleich/vollstand';
import { browserPacker } from '../vollstand';
import { beiSitzungsende } from '../tresor';
import { arbeitSetzen } from './fortschritt';
import {
  ArbeitAbgebrochen,
  ArbeiterNichtVerfuegbar,
  fehlerBauen,
  type AnArbeiter,
  type ArbeiterKanal,
  type VonArbeiter,
} from './protokoll';

/** What the main thread answers for a task: signing (the key stays here) and fetching a content block. */
export interface Rueckrufe {
  signieren?(bytes: Uint8Array): Promise<string>;
  block?(kennung: string): Promise<Uint8Array | undefined>;
}

export interface Optionen {
  readonly abbruch?: AbortSignal;
}

export interface Rechner {
  readonly art: 'arbeiter' | 'direkt';
  ausfuehren<N extends AufgabeName>(
    name: N,
    ein: Aufgaben[N]['ein'],
    rueckrufe?: Rueckrufe,
    opt?: Optionen,
  ): Promise<Aufgaben[N]['aus']>;
  /** Ends every running task (they fail with `ArbeitAbgebrochen`) and the worker; nothing stays behind. */
  beenden(): void;
}

const keinRueckruf = (was: string) => async (): Promise<never> => {
  throw new Error(`Für diese Aufgabe ist kein Rückruf „${was}“ vorgesehen.`);
};

// ---- directly -------------------------------------------------------------------------------------------

export class RechnerDirekt implements Rechner {
  readonly art = 'direkt' as const;
  private readonly laufend = new Set<AbortController>();
  constructor(private readonly packer: Packer = browserPacker) {}

  async ausfuehren<N extends AufgabeName>(
    name: N,
    ein: Aufgaben[N]['ein'],
    rueckrufe: Rueckrufe = {},
    opt: Optionen = {},
  ): Promise<Aufgaben[N]['aus']> {
    const eigen = new AbortController();
    this.laufend.add(eigen);
    const pruefen = () => {
      if (eigen.signal.aborted || opt.abbruch?.aborted) throw new ArbeitAbgebrochen();
    };
    const host: Host = {
      packer: this.packer,
      signieren: async (b) => {
        pruefen();
        return (rueckrufe.signieren ?? keinRueckruf('signieren'))(b);
      },
      block: async (k) => {
        pruefen();
        return (rueckrufe.block ?? keinRueckruf('block'))(k);
      },
      fortschritt: (teil, von, text) => {
        pruefen();
        arbeitSetzen({ was: name, teil, von, ...(text !== undefined ? { text } : {}) });
      },
    };
    try {
      pruefen();
      const f = AUFGABEN[name] as (e: unknown, h: Host) => Promise<unknown>;
      return (await f(ein, host)) as Aufgaben[N]['aus'];
    } finally {
      this.laufend.delete(eigen);
      if (this.laufend.size === 0) arbeitSetzen(undefined);
    }
  }

  beenden(): void {
    for (const c of this.laufend) c.abort();
  }
}

// ---- in a worker ----------------------------------------------------------------------------------------

interface Lauf {
  readonly name: AufgabeName;
  readonly rueckrufe: Rueckrufe;
  readonly ok: (w: unknown) => void;
  readonly nein: (e: unknown) => void;
  /** The error a call to the main thread threw: handed on as it was when the task fails because of it. */
  rueckrufFehler?: unknown;
  readonly aufraeumen: () => void;
}

const RUHE_MS = 20_000;

export class RechnerArbeiter implements Rechner {
  readonly art = 'arbeiter' as const;
  private kanal: ArbeiterKanal | undefined;
  private readonly laeufe = new Map<number, Lauf>();
  private nr = 0;
  private ruhe: ReturnType<typeof setTimeout> | undefined;
  private bereit = false;

  constructor(
    private readonly erzeugen: () => ArbeiterKanal,
    private readonly ruheMs = RUHE_MS,
  ) {}

  private starten(): ArbeiterKanal {
    if (this.kanal) return this.kanal;
    let k: ArbeiterKanal;
    try {
      k = this.erzeugen();
    } catch (e) {
      throw new ArbeiterNichtVerfuegbar(e instanceof Error ? e.message : String(e));
    }
    this.kanal = k;
    this.bereit = false;
    k.hoeren((m) => {
      if (this.kanal === k) this.empfangen(m);
    });
    k.beiFehler((meldung) => {
      if (this.kanal !== k) return;
      const vorher = this.bereit;
      this.verwerfen(vorher ? new Error(meldung) : new ArbeiterNichtVerfuegbar(meldung));
    });
    return k;
  }

  private verwerfen(grund: unknown): void {
    const k = this.kanal;
    this.kanal = undefined;
    this.bereit = false;
    if (this.ruhe !== undefined) clearTimeout(this.ruhe);
    this.ruhe = undefined;
    try {
      k?.beenden();
    } catch {
      /* already gone */
    }
    const l = [...this.laeufe.values()];
    this.laeufe.clear();
    for (const x of l) {
      x.aufraeumen();
      x.nein(grund);
    }
    arbeitSetzen(undefined);
  }

  private ruheStarten(): void {
    if (this.laeufe.size > 0) return;
    if (this.ruhe !== undefined) clearTimeout(this.ruhe);
    this.ruhe = setTimeout(() => this.verwerfen(new ArbeitAbgebrochen()), this.ruheMs);
    (this.ruhe as { unref?: () => void }).unref?.();
  }

  private empfangen(m: VonArbeiter): void {
    if (m.t === 'bereit') {
      this.bereit = true;
      return;
    }
    const l = this.laeufe.get(m.id);
    if (!l) return;
    switch (m.t) {
      case 'fortschritt':
        arbeitSetzen({
          was: l.name,
          teil: m.teil,
          von: m.von,
          ...(m.text !== undefined ? { text: m.text } : {}),
        });
        return;
      case 'rueckruf': {
        const antworten = (a: Omit<Extract<AnArbeiter, { t: 'antwort' }>, 't' | 'id' | 'rid'>) =>
          this.kanal?.post({ t: 'antwort', id: m.id, rid: m.rid, ...a });
        const f = m.name === 'signieren' ? l.rueckrufe.signieren : l.rueckrufe.block;
        if (!f) {
          antworten({ ok: false, fehler: `Kein Rückruf „${m.name}“` });
          return;
        }
        void (f as (a: unknown) => Promise<unknown>)(m.arg).then(
          (wert) => antworten({ ok: true, wert }),
          (e) => {
            l.rueckrufFehler = e;
            antworten({ ok: false, fehler: e instanceof Error ? e.message : String(e) });
          },
        );
        return;
      }
      case 'fertig':
        this.laeufe.delete(m.id);
        l.aufraeumen();
        l.ok(m.aus);
        this.ende();
        return;
      case 'fehler':
        this.laeufe.delete(m.id);
        l.aufraeumen();
        l.nein(
          m.rueckruf && l.rueckrufFehler !== undefined
            ? l.rueckrufFehler
            : fehlerBauen(m.name, m.meldung),
        );
        this.ende();
        return;
    }
  }

  private ende(): void {
    if (this.laeufe.size === 0) {
      arbeitSetzen(undefined);
      this.ruheStarten();
    }
  }

  ausfuehren<N extends AufgabeName>(
    name: N,
    ein: Aufgaben[N]['ein'],
    rueckrufe: Rueckrufe = {},
    opt: Optionen = {},
  ): Promise<Aufgaben[N]['aus']> {
    if (opt.abbruch?.aborted) return Promise.reject(new ArbeitAbgebrochen());
    let kanal: ArbeiterKanal;
    try {
      kanal = this.starten();
    } catch (e) {
      return Promise.reject(e);
    }
    if (this.ruhe !== undefined) clearTimeout(this.ruhe);
    this.ruhe = undefined;
    const id = ++this.nr;
    return new Promise((ok, nein) => {
      const beiAbbruch = () => {
        if (!this.laeufe.has(id)) return;
        const l = this.laeufe.get(id) as Lauf;
        this.laeufe.delete(id);
        l.aufraeumen();
        l.nein(new ArbeitAbgebrochen());
        if (this.laeufe.size === 0) this.verwerfen(new ArbeitAbgebrochen());
        else kanal.post({ t: 'abbruch', id });
      };
      opt.abbruch?.addEventListener('abort', beiAbbruch);
      this.laeufe.set(id, {
        name,
        rueckrufe,
        ok: ok as (w: unknown) => void,
        nein,
        aufraeumen: () => opt.abbruch?.removeEventListener('abort', beiAbbruch),
      });
      arbeitSetzen({ was: name, teil: 0, von: 1 });
      try {
        kanal.post({ t: 'aufgabe', id, name, ein });
      } catch (e) {
        // not clonable or the worker is gone: hand it to the fallback
        this.laeufe.delete(id);
        arbeitSetzen(undefined);
        nein(new ArbeiterNichtVerfuegbar(e instanceof Error ? e.message : String(e)));
      }
    });
  }

  beenden(): void {
    this.verwerfen(new ArbeitAbgebrochen());
  }
}

// ---- worker first, directly when none can be had ------------------------------------------------------

export class RechnerAuto implements Rechner {
  private arbeiter: RechnerArbeiter | undefined;
  private direkt: RechnerDirekt;
  private aus = false;
  constructor(erzeugen: (() => ArbeiterKanal) | undefined, packer?: Packer, ruheMs?: number) {
    this.direkt = new RechnerDirekt(packer);
    if (erzeugen) this.arbeiter = new RechnerArbeiter(erzeugen, ruheMs);
    else this.aus = true;
  }

  get art(): 'arbeiter' | 'direkt' {
    return this.aus || !this.arbeiter ? 'direkt' : 'arbeiter';
  }

  async ausfuehren<N extends AufgabeName>(
    name: N,
    ein: Aufgaben[N]['ein'],
    rueckrufe?: Rueckrufe,
    opt?: Optionen,
  ): Promise<Aufgaben[N]['aus']> {
    if (!this.aus && this.arbeiter) {
      try {
        return await this.arbeiter.ausfuehren(name, ein, rueckrufe, opt);
      } catch (e) {
        if (!(e instanceof ArbeiterNichtVerfuegbar)) throw e;
        this.aus = true; // from now on directly, the result is the same
      }
    }
    return this.direkt.ausfuehren(name, ein, rueckrufe, opt);
  }

  beenden(): void {
    this.arbeiter?.beenden();
    this.direkt.beenden();
  }
}

// ---- the page's one calculator ------------------------------------------------------------------------

let standard: Rechner | undefined;

/** The page's calculator: direct until `standardRechnerEinrichten` wired the browser's worker in. */
export function standardRechner(): Rechner {
  standard ??= new RechnerAuto(undefined);
  return standard;
}

/** Wires the browser's worker in (called once by `main.tsx`; tests leave it out and compute directly). */
export function standardRechnerEinrichten(erzeugen: () => ArbeiterKanal): void {
  standard?.beenden();
  standard = new RechnerAuto(erzeugen);
}

/** Ends the running work and the worker: logout, lock, wipe of the data. */
export function rechnerBeenden(): void {
  standard?.beenden();
}

// the session key goes (logout, lock, wipe): so does the work that holds club key material
beiSitzungsende(rechnerBeenden);
