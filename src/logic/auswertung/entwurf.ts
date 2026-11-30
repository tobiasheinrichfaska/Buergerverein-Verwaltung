// The configurator's working copy of a definition: everything as text and lists the form edits, without
// being valid yet. `entwurfZuDefinition` builds the definition the strict check then judges.
import type { Definition } from './definition';
import { spaltenDerQuelle, type Operator, type Quelle } from './katalog';

export interface EntwurfBedingung {
  /** '' = „Mitglied am Stichtag“ (operator `aktiv`). */
  readonly spalte: string;
  readonly operator: Operator;
  readonly wert: string;
  readonly bis: string;
}

export interface Entwurf {
  readonly name: string;
  readonly quelle: Quelle;
  readonly spalten: readonly { readonly id: string; readonly ueberschrift: string }[];
  readonly verknuepfung: 'und' | 'oder';
  readonly bedingungen: readonly EntwurfBedingung[];
  readonly sortierung: readonly { readonly spalte: string; readonly richtung: 'auf' | 'ab' }[];
  /** '' = no grouping. */
  readonly gruppe: string;
  readonly summen: readonly string[];
}

/** A new, empty working copy for a source with its first two columns. */
export function leererEntwurf(quelle: Quelle): Entwurf {
  return {
    name: '',
    quelle,
    spalten: spaltenDerQuelle(quelle)
      .slice(0, 2)
      .map((s) => ({ id: s.id, ueberschrift: '' })),
    verknuepfung: 'und',
    bedingungen: [],
    sortierung: [],
    gruppe: '',
    summen: [],
  };
}

/** UI-26: the working copy differs from the one last loaded or saved (switching would lose that). */
export function entwurfGeaendert(entwurf: Entwurf, basis: Entwurf): boolean {
  return JSON.stringify(entwurf) !== JSON.stringify(basis);
}

export function entwurfAusDefinition(d: Definition): Entwurf {
  return {
    name: d.name,
    quelle: d.quelle,
    spalten: d.spalten.map((s) => ({ id: s.id, ueberschrift: s.ueberschrift ?? '' })),
    verknuepfung: d.filter?.verknuepfung ?? 'und',
    bedingungen: (d.filter?.bedingungen ?? []).map((c) => ({
      spalte: c.spalte ?? '',
      operator: c.operator,
      wert: c.wert ?? '',
      bis: c.bis ?? '',
    })),
    sortierung: d.sortierung ?? [],
    gruppe: d.gruppierung?.spalte ?? '',
    summen: d.summen ?? [],
  };
}

/** Unchecked definition from a working copy (empty headings, values and lists are left out). */
export function entwurfZuDefinition(e: Entwurf): unknown {
  const gewaehlt = new Set(e.spalten.map((s) => s.id));
  const summen = e.summen.filter((id) => gewaehlt.has(id));
  return {
    name: e.name,
    quelle: e.quelle,
    spalten: e.spalten.map((s) => ({
      id: s.id,
      ...(s.ueberschrift.trim() !== '' ? { ueberschrift: s.ueberschrift } : {}),
    })),
    ...(e.bedingungen.length > 0
      ? {
          filter: {
            verknuepfung: e.verknuepfung,
            bedingungen: e.bedingungen.map((c) => {
              if (c.operator === 'aktiv')
                return {
                  operator: c.operator,
                  ...(c.wert.trim() !== '' ? { wert: c.wert.trim() } : {}),
                };
              if (c.operator === 'leer' || c.operator === 'nichtLeer')
                return { spalte: c.spalte, operator: c.operator };
              return {
                spalte: c.spalte,
                operator: c.operator,
                wert: c.wert,
                ...(c.operator === 'zwischen' ? { bis: c.bis } : {}),
              };
            }),
          },
        }
      : {}),
    ...(e.sortierung.length > 0 ? { sortierung: e.sortierung } : {}),
    ...(e.gruppe !== '' ? { gruppierung: { spalte: e.gruppe } } : {}),
    ...(summen.length > 0 ? { summen } : {}),
  };
}

/** Moves the entry at `i` by `schritt` places (−1 up, +1 down); stays put at the ends. */
export function verschieben<T>(liste: readonly T[], i: number, schritt: number): T[] {
  const j = i + schritt;
  const aus = [...liste];
  if (i < 0 || i >= aus.length || j < 0 || j >= aus.length) return aus;
  const a = aus[i] as T;
  aus[i] = aus[j] as T;
  aus[j] = a;
  return aus;
}
