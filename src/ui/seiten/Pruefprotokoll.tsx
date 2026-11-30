import { useMemo, useState } from 'react';
import { ersteN } from '../abgeschnitten';
import type { Pruefeintrag } from '../../logic/import/typen';
import { useBestand } from '../bestandKontext';
import { bestandPruefen } from '../../logic/pruefung/feld';

const ARTEN: readonly { art: Pruefeintrag['art']; name: string }[] = [
  { art: 'abgewiesen', name: 'Abgewiesen' },
  { art: 'hinweis', name: 'Hinweis' },
  { art: 'familie', name: 'Familie' },
  { art: 'vereinheitlicht', name: 'Vereinheitlicht' },
  { art: 'gelesen', name: 'Gelesen' },
];

/**
 * Page „Übernahme › Prüfprotokoll“: the check report of the taken-over stock, filtered by kind,
 * with a search and a count per kind. The member number is plain text (no navigation).
 */
export function Pruefprotokoll() {
  const { stand } = useBestand();
  const [art, setArt] = useState<Pruefeintrag['art'] | 'alle'>('alle');
  const [suche, setSuche] = useState('');
  const eintraege = useMemo(() => stand?.abbildung.pruefprotokoll ?? [], [stand]);
  const zaehler = useMemo(() => {
    const z = new Map<string, number>();
    for (const e of eintraege) z.set(e.art, (z.get(e.art) ?? 0) + 1);
    return z;
  }, [eintraege]);
  const funde = useMemo(() => (stand ? bestandPruefen(stand.abbildung.bestand) : []), [stand]);
  const q = suche.trim().toLowerCase();
  const treffer = eintraege.filter(
    (e) =>
      (art === 'alle' || e.art === art) &&
      (!q || e.text.toLowerCase().includes(q) || (e.mitglied ?? '').toLowerCase().includes(q)),
  );

  if (!stand) return <p>Der Bestand wird geladen …</p>;
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Prüfprotokoll</h2>
      <p style={{ margin: 0 }}>
        {stand.datei}: {eintraege.length.toLocaleString('de-DE')} Einträge. Nur Zählungen und
        Hinweise, keine Inhalte.
      </p>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          aria-pressed={art === 'alle'}
          onClick={() => setArt('alle')}
          style={chip(art === 'alle')}
        >
          Alle ({eintraege.length})
        </button>
        {ARTEN.map((a) => (
          <button
            key={a.art}
            type="button"
            aria-pressed={art === a.art}
            onClick={() => setArt(a.art)}
            style={chip(art === a.art)}
          >
            {a.name} ({zaehler.get(a.art) ?? 0})
          </button>
        ))}
      </div>
      <input
        type="search"
        aria-label="Prüfprotokoll durchsuchen"
        placeholder="Suchen (Text oder Mitgliedsnummer)"
        value={suche}
        onChange={(e) => setSuche(e.target.value)}
        style={{ padding: 8, borderRadius: 6, border: '1px solid #d0d7de', font: 'inherit' }}
      />
      <p role="status" style={{ margin: 0 }}>
        {treffer.length.toLocaleString('de-DE')} Treffer
      </p>
      {treffer.length === 0 ? (
        <p style={{ margin: 0 }}>Nichts gefunden.</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
          {treffer.slice(0, 500).map((e, i) => (
            <li key={i}>
              <em>{ARTEN.find((a) => a.art === e.art)?.name ?? e.art}</em>
              {': '}
              {e.mitglied && (
                <span style={{ textDecoration: 'underline' }}>Mitglied {e.mitglied}</span>
              )}
              {e.mitglied && ': '}
              {e.text}
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary style={{ fontWeight: 600 }}>
          Prüfung der Felder im Bestand ({funde.length.toLocaleString('de-DE')})
        </summary>
        <p style={{ margin: '6px 0', fontSize: 13 }}>
          IBAN, BIC, PLZ, E-Mail, Telefon, Datumsangaben und Pflichtfelder, wie sie heute im Bestand
          stehen (Prüfungen nach dem Projekt Fragebogen). Hinweise, keine Sperren.
        </p>
        {funde.length === 0 ? (
          <p style={{ margin: 0 }}>Keine Auffälligkeiten.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 14 }}>
            {ersteN(funde, 300).zeigen.map((f, i) => (
              <li key={i}>
                <em>{f.art === 'fehler' ? 'Fehler' : 'Hinweis'}</em>: {f.objektId} · {f.feld}:{' '}
                {f.meldung}
              </li>
            ))}
          </ul>
        )}
        {ersteN(funde, 300).mehr && (
          <p style={{ margin: 0, fontSize: 13, color: '#57606a' }}>{ersteN(funde, 300).mehr}</p>
        )}
      </details>
      {treffer.length > 500 && (
        <p style={{ margin: 0 }}>
          Die ersten 500 Treffer sind gezeigt – bitte die Suche eingrenzen.
        </p>
      )}
    </section>
  );
}

const chip = (an: boolean) =>
  ({
    padding: '6px 10px',
    borderRadius: 16,
    border: '1px solid #d0d7de',
    background: an ? '#ddf4ff' : '#f6f8fa',
    font: 'inherit',
  }) as const;
