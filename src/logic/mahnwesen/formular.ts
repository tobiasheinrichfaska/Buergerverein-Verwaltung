// The form of the dunning settings as texts. Only what the user typed is kept (by input name); every other
// input shows the settings of the chosen day, so that saving for a day with a planned setting does not put
// today's values over it.
import { vorlageFuer, type Mahnkonfiguration } from './konfiguration';

export interface Mahnformular {
  readonly mindest: string;
  readonly stufen: readonly {
    readonly bezeichnung: string;
    readonly nachTagen: string;
    readonly fristTage: string;
    readonly gebuehr: string;
  }[];
  readonly vorlagen: readonly { readonly betreff: string; readonly text: string }[];
}

/** What the user typed: `mindest`, `stufen.<i>.<input>` and `vorlagen.<i>.<input>`. */
export type Mahneingaben = Readonly<Record<string, string>>;

const eurosText = (cent: number) => (cent / 100).toFixed(2).replace('.', ',');

export function mahnFormular(k: Mahnkonfiguration, eingaben: Mahneingaben): Mahnformular {
  const wert = (name: string, sonst: string) => eingaben[name] ?? sonst;
  return {
    mindest: wert('mindest', eurosText(k.mindestbetragCent)),
    stufen: k.stufen.map((s, i) => ({
      bezeichnung: wert(`stufen.${i}.bezeichnung`, s.bezeichnung),
      nachTagen: wert(`stufen.${i}.nachTagen`, String(s.nachTagen)),
      fristTage: wert(`stufen.${i}.fristTage`, String(s.fristTage)),
      gebuehr: wert(`stufen.${i}.gebuehr`, eurosText(s.gebuehrCent)),
    })),
    vorlagen: k.stufen.map((s, i) => {
      const v = vorlageFuer(k, s.stufe);
      return {
        betreff: wert(`vorlagen.${i}.betreff`, v.betreff),
        text: wert(`vorlagen.${i}.text`, v.text),
      };
    }),
  };
}
