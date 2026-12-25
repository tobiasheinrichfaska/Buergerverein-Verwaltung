import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../src', import.meta.url));

interface Kante {
  readonly ziel: string;
  /** `import type` and imports of types only: gone in the built page, so they cannot form a cycle. */
  readonly nurTyp: boolean;
}

const nurTypen = (k: ts.ImportDeclaration | ts.ExportDeclaration): boolean => {
  if (ts.isExportDeclaration(k)) return k.isTypeOnly;
  const klausel = k.importClause;
  if (!klausel) return false;
  if (klausel.isTypeOnly) return true;
  const namen = klausel.namedBindings;
  return (
    klausel.name === undefined &&
    namen !== undefined &&
    ts.isNamedImports(namen) &&
    namen.elements.length > 0 &&
    namen.elements.every((e) => e.isTypeOnly)
  );
};

/** File (relative to src/, with /) → its static imports inside src/. */
function graphLesen(): Map<string, Kante[]> {
  const dateien = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((d) => d.replaceAll('\\', '/'))
    .filter((d) => /\.tsx?$/.test(d));
  const bekannt = new Set(dateien);
  return new Map(
    dateien.map((datei) => {
      const quelle = ts.createSourceFile(
        datei,
        readFileSync(path.join(SRC, datei), 'utf8'),
        ts.ScriptTarget.Latest,
      );
      const kanten = quelle.statements.flatMap((k): Kante[] => {
        if (!ts.isImportDeclaration(k) && !ts.isExportDeclaration(k)) return [];
        if (!k.moduleSpecifier || !ts.isStringLiteral(k.moduleSpecifier)) return [];
        if (!k.moduleSpecifier.text.startsWith('.')) return [];
        const roh = path.posix.join(path.posix.dirname(datei), k.moduleSpecifier.text);
        const ziel = [roh, `${roh}.ts`, `${roh}.tsx`, `${roh}/index.ts`].find((z) =>
          bekannt.has(z),
        );
        return ziel === undefined ? [] : [{ ziel, nurTyp: nurTypen(k) }];
      });
      return [datei, kanten];
    }),
  );
}

/** The first cycle found, as the path of its files; `undefined` when there is none. */
function zyklus(graph: ReadonlyMap<string, readonly string[]>): string[] | undefined {
  const fertig = new Set<string>();
  const weg: string[] = [];
  const besuchen = (datei: string): string[] | undefined => {
    const ab = weg.indexOf(datei);
    if (ab >= 0) return [...weg.slice(ab), datei];
    if (fertig.has(datei)) return undefined;
    weg.push(datei);
    for (const z of graph.get(datei) ?? []) {
      const gefunden = besuchen(z);
      if (gefunden) return gefunden;
    }
    weg.pop();
    fertig.add(datei);
    return undefined;
  };
  for (const datei of graph.keys()) {
    const gefunden = besuchen(datei);
    if (gefunden) return gefunden;
  }
  return undefined;
}

const graph = graphLesen();

/** Imports (types included) from one folder of src/ into places the test names. */
const importe = (ordner: string, verboten: (ziel: string) => boolean): string[] =>
  [...graph].flatMap(([datei, kanten]) =>
    datei.startsWith(ordner)
      ? kanten.filter((k) => verboten(k.ziel)).map((k) => `${datei} → ${k.ziel}`)
      : [],
  );

describe('Importe', () => {
  it('der Graph ist gelesen und die Suche findet einen Zyklus', () => {
    expect(graph.get('main.tsx')?.length).toBeGreaterThan(0);
    expect(zyklus(new Map(Object.entries({ a: ['b'], b: ['c'], c: ['b'] })))).toEqual([
      'b',
      'c',
      'b',
    ]);
  });

  it('keine Datei importiert sich über andere selbst', () => {
    const laufzeit = new Map(
      [...graph].map(([d, k]) => [d, k.filter((x) => !x.nurTyp).map((x) => x.ziel)] as const),
    );
    expect(zyklus(laufzeit)).toBeUndefined();
  });

  it('das Modell importiert keinen Nachbarordner', () => {
    expect(importe('logic/modell/', (z) => !/^logic\/(modell\/.+|[^/]+\.ts)$/.test(z))).toEqual([]);
  });

  it('die Beiträge importieren nichts aus dem Abgleich', () => {
    expect(importe('logic/beitraege/', (z) => z.startsWith('logic/abgleich/'))).toEqual([]);
  });
});
