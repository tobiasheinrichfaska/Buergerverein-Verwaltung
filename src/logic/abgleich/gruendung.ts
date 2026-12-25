// The founding transaction of a club from a stock that already exists on the founding device (#20a;
// decision 9: the SPG takeover enters the club ONCE, as the founding change). The parts are the genesis
// parts (`genesis.ts`: club id, first user with all rights, first device) followed by the whole existing
// stock as a snapshot. What the genesis creates itself is taken out of the stock part: the object `verein`
// keeps the fields of the existing one (SPG club data); the rights of the first user are the genesis's
// (all rights).
// The uniqueness keys of the imported member numbers and mandate references go along, so a later duplicate
// of an imported number is recognised. Pure.
import type { Bestand, Objekt } from '../modell/typen';
import { rechteObjektId } from '../rechte/rechte';
import { VEREIN_OBJEKT } from '../modell/verein';
import { benutzerObjektId, geraetObjektId } from '../rechte/vertrauen';
import { eindeutigAusBestand } from '../speicher/anwendstand';
import { genesisTeile, type GenesisEingabe } from './genesis';
import { VORGANG_GRENZEN, VorgangFehler, type TeilInhalt, type VerlaufZeile } from './vorgang';

export interface Gruendungsteile {
  /** The genesis parts (club id, first user, first device); they open the first transaction. */
  readonly genesis: readonly TeilInhalt[];
  /** The existing stock as a snapshot: per object its creation and per field the whole list. */
  readonly bestand: readonly TeilInhalt[];
  /**
   * The log lines of the existing stock (the old program's history, app changes made before founding) as
   * parts of the kind „verlauf“, per object, oldest first; to be placed after the stock parts. Open proposals
   * are not carried (`vorschlaegeOffen` counts them).
   */
  readonly verlauf: readonly TeilInhalt[];
  /** Number of log lines carried, and of open proposals left out. */
  readonly verlaufZeilen: number;
  readonly vorschlaegeOffen: number;
  readonly eindeutig: readonly string[];
}

/**
 * The parts of the founding for the stock `b`. The stock enters as a SNAPSHOT (per object its creation, per
 * field the list as it is, `vorher` empty), not as a replay of its log: the log of an import (history of the
 * old program) is no chain of changes that fit each other, and what the stock was built from does not matter
 * for the others. The log lines (history) go separately as parts of the kind „verlauf“ (appended to the log
 * on every device, no effect on fields).
 */
export function gruendungsTeile(
  b: Bestand,
  e: Omit<GenesisEingabe, 'vereinVorhanden'>,
): Gruendungsteile {
  const eigene = new Set([
    VEREIN_OBJEKT,
    rechteObjektId(e.benutzer.kennung),
    benutzerObjektId(e.benutzer.kennung),
    geraetObjektId(e.geraet.kennung),
  ]);
  for (const [id, o] of b.objekte)
    if (o.art === 'benutzer' || o.art === 'geraet' || o.art === 'schluessel')
      throw new VorgangFehler(
        `Der Bestand hat schon ${o.art === 'benutzer' ? 'Benutzer' : o.art === 'geraet' ? 'Geräte' : 'Vereinsschlüssel'} (${id}): ein Verein wird nur einmal gegründet`,
      );
  const teile: TeilInhalt[] = [];
  const felder = (o: Objekt) => {
    for (const [feld, liste] of Object.entries(o.felder))
      if (liste.length > 0)
        teile.push({ typ: 'feld', objektId: o.id, feld, vorher: [], nachher: liste });
  };
  for (const o of b.objekte.values()) {
    if (eigene.has(o.id)) continue;
    teile.push({ typ: 'anlegen', objektId: o.id, objektart: o.art, bezug: o.bezug });
    felder(o);
  }
  // the object `verein` exists through the genesis: only its fields (e.g. the club data of the import)
  const verein = b.objekte.get(VEREIN_OBJEKT);
  if (verein) felder(verein);
  const nachObjekt = new Map<string, VerlaufZeile[]>();
  let verlaufZeilen = 0;
  let vorschlaegeOffen = 0;
  for (const a of b.protokoll) {
    if (a.status === 'vorschlag') {
      vorschlaegeOffen++;
      continue;
    }
    if (!b.objekte.has(a.objektId) || (eigene.has(a.objektId) && a.objektId !== VEREIN_OBJEKT))
      continue;
    const { objektId, eingang: _e, vorgang: _v, ergebnis: _g, ...zeile } = a;
    void objektId;
    void _e;
    void _v;
    void _g;
    const liste = nachObjekt.get(a.objektId) ?? [];
    liste.push(zeile as VerlaufZeile);
    nachObjekt.set(a.objektId, liste);
    verlaufZeilen++;
  }
  const verlauf: TeilInhalt[] = [];
  for (const [objektId, zeilen] of nachObjekt)
    for (let i = 0; i < zeilen.length; i += VORGANG_GRENZEN.verlaufZeilen)
      verlauf.push({
        typ: 'verlauf',
        objektId,
        zeilen: zeilen.slice(i, i + VORGANG_GRENZEN.verlaufZeilen),
      });
  const rest: Bestand = {
    ...b,
    objekte: new Map([...b.objekte].filter(([id]) => !eigene.has(id))),
  };
  return {
    genesis: genesisTeile(e),
    bestand: teile,
    verlauf,
    verlaufZeilen,
    vorschlaegeOffen,
    eindeutig: eindeutigAusBestand(rest),
  };
}
