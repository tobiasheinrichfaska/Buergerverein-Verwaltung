import { useState } from 'react';
import { zelleText, type Tabelle } from '../logic/auswertung/ausfuehren';
import { alsCsv, alsText } from '../logic/auswertung/ausgabe';
import { heute } from '../logic/zeit';
import { knopf } from './stile';

/** Rows shown in the preview; the copy and the CSV always hold every row. */
const VORSCHAU_ZEILEN = 200;

const dateiname = (name: string) =>
  `${
    name
      .toLocaleLowerCase('de')
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'auswertung'
  }-${heute()}.csv`;

function csvLaden(inhalt: string, name: string) {
  // UTF-8 with BOM so that Excel reads the umlauts
  const blob = new Blob(['﻿', inhalt], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = dateiname(name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const rechts = (art: string) => (art === 'betrag' || art === 'zahl' ? 'right' : 'left');

/** The result of an evaluation as a table (first rows), with copy as text and CSV download. */
export function AuswertungVorschau({ tabelle }: { tabelle: Tabelle }) {
  const [meldung, setMeldung] = useState<string>();
  const kopieren = async () => {
    try {
      await navigator.clipboard.writeText(alsText(tabelle));
      setMeldung(`${tabelle.anzahl} Zeilen in die Zwischenablage kopiert.`);
    } catch {
      setMeldung('Kopieren nicht möglich – bitte „CSV laden“ benutzen.');
    }
  };
  const summenZeile = (summen: Readonly<Record<string, number>>, label: string) => (
    <tr style={{ borderTop: '2px solid #d0d7de', fontWeight: 600 }}>
      {tabelle.spalten.map((s, i) => {
        const w = summen[s.id];
        return (
          <td key={s.id} style={{ textAlign: rechts(s.art) }}>
            {w === undefined ? (i === 0 ? label : '') : zelleText(s.art, w)}
          </td>
        );
      })}
    </tr>
  );
  const hatSummen = Object.keys(tabelle.summen).length > 0;
  // the preview shows the first rows over all groups
  const sichtbar: Tabelle['zeilen'][] = [];
  let vorn = 0;
  for (const zeilen of tabelle.gruppen.length > 0
    ? tabelle.gruppen.map((g) => g.zeilen)
    : [tabelle.zeilen]) {
    sichtbar.push(zeilen.slice(0, Math.max(0, VORSCHAU_ZEILEN - vorn)));
    vorn += zeilen.length;
  }
  const zeilenAus = (zeilen: Tabelle['zeilen']) =>
    zeilen.map((z, i) => {
      return (
        <tr key={i} style={{ borderTop: '1px solid #d0d7de' }}>
          {z.map((w, j) => (
            <td key={j} style={{ textAlign: rechts(tabelle.spalten[j]?.art ?? 'text') }}>
              {zelleText(tabelle.spalten[j]?.art ?? 'text', w)}
            </td>
          ))}
        </tr>
      );
    });
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={knopf} onClick={() => void kopieren()}>
          Als Text kopieren
        </button>
        <button type="button" style={knopf} onClick={() => csvLaden(alsCsv(tabelle), tabelle.name)}>
          CSV laden
        </button>
      </div>
      {meldung && (
        <p role="status" style={{ margin: 0 }}>
          {meldung}
        </p>
      )}
      <p style={{ margin: 0, color: '#57606a' }}>
        {tabelle.anzahl} Zeilen am {zelleText('datum', tabelle.tag)}
        {tabelle.anzahl > VORSCHAU_ZEILEN
          ? ` – die Vorschau zeigt die ersten ${VORSCHAU_ZEILEN}, Text und CSV enthalten alle`
          : ''}
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <caption style={{ textAlign: 'left', fontWeight: 600 }}>{tabelle.name}</caption>
          <thead>
            <tr>
              {tabelle.spalten.map((s) => (
                <th key={s.id} scope="col" style={{ textAlign: rechts(s.art) }}>
                  {s.ueberschrift}
                </th>
              ))}
            </tr>
          </thead>
          {tabelle.gruppen.length > 0 ? (
            tabelle.gruppen.map((g, gi) => (
              <tbody key={g.schluessel}>
                <tr>
                  <th
                    scope="rowgroup"
                    colSpan={tabelle.spalten.length}
                    style={{ textAlign: 'left', paddingTop: 10 }}
                  >
                    {tabelle.gruppenSpalte}: {g.schluessel} ({g.anzahl})
                  </th>
                </tr>
                {zeilenAus(sichtbar[gi] ?? [])}
                {hatSummen && summenZeile(g.summen, 'Summe')}
              </tbody>
            ))
          ) : (
            <tbody>{zeilenAus(sichtbar[0] ?? [])}</tbody>
          )}
          {(hatSummen || tabelle.gruppen.length > 0) && (
            <tfoot>{summenZeile(tabelle.summen, `Gesamt (${tabelle.anzahl})`)}</tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
