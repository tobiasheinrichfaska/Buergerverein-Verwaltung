// R5B-1: with the sync a change is only pending once it is written on this device; the club may still refuse
// it or turn it into a proposal. Document files exist only on the device that filed them, so they are freed
// only once the club's confirmed stock no longer needs them.
import { verwaisteKennungen } from '../logic/dokumente/dokumente';
import type { Bestand, Tag } from '../logic/modell/typen';
import type { Maschine } from './abgleich/maschine';

export type Bestaetigung = Pick<Maschine, 'beobachten' | 'bestaetigt'> & {
  /** The stock shown (confirmed plus the own pending changes); `Maschine.anzeige` fits. */
  readonly anzeige: () => Promise<{ readonly abbildung: { readonly bestand: Bestand } }>;
};

/**
 * Watches the machine and frees each of `kennungen` once the confirmed stock names it as no longer needed.
 * Stops when all are freed, or when nothing of this device is pending any more and the rest is still
 * needed (the change was refused or became a proposal: the files stay). Returns the way to stop early.
 * `freigeben` deletes the files and returns an error text, `undefined` when it worked.
 */
export function nachAnnahmeFreigeben(
  m: Bestaetigung,
  kennungen: readonly string[],
  tag: () => Tag,
  freigeben: (k: readonly string[]) => Promise<string | undefined>,
  melden: (fehler: string) => void,
): () => void {
  const offen = new Set(kennungen);
  let aus = false;
  let laeuft = false;
  let nochmal = false;
  const stop = () => {
    aus = true;
    weg();
  };
  const pruefen = async (): Promise<void> => {
    if (aus) return;
    if (laeuft) {
      nochmal = true;
      return;
    }
    laeuft = true;
    try {
      const { bestand, ausstehend } = await m.bestaetigt();
      const t = tag();
      let frei = verwaisteKennungen(bestand, t, offen);
      // R6-2: a file is one content for every document with its identifier; a later own change still
      // pending may file the same content again, so the stock shown must not need it either
      if (frei.length > 0) {
        const gezeigt = new Set(verwaisteKennungen((await m.anzeige()).abbildung.bestand, t, frei));
        frei = frei.filter((k) => gezeigt.has(k));
      }
      if (frei.length > 0) {
        for (const k of frei) offen.delete(k);
        const fehler = await freigeben(frei);
        if (fehler !== undefined) melden(fehler);
      }
      if (offen.size === 0 || ausstehend === 0) stop();
    } catch (e) {
      melden(e instanceof Error ? e.message : String(e));
      stop();
    } finally {
      laeuft = false;
    }
    if (nochmal && !aus) {
      nochmal = false;
      await pruefen();
    }
  };
  const weg = m.beobachten(() => void pruefen());
  if (offen.size === 0) stop();
  else void pruefen();
  return stop;
}
