import { useMemo, useState } from 'react';
import { normalisieren } from '../../logic/ansichten/dubletten';
import {
  familien,
  familienHinweise,
  HINWEIS_ARTEN,
  type HinweisArt,
} from '../../logic/ansichten/familien';
import { heute } from '../../logic/zeit';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';

const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const euro = (cent: number) =>
  `${(cent / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/**
 * Page „Mitglieder › Familien“: the family memberships with their people, fee, payer and mandate,
 * and a list of notes (coming of age, missing head, …). `onOeffnen(personId)` opens a member; the
 * page that hosts this one decides how.
 */
export function Familien({ onOeffnen }: { onOeffnen?: (personId: string) => void }) {
  const { stand, beispiel, fehler } = useBestand();
  const [suche, setSuche] = useState('');
  const [filter, setFilter] = useState<HinweisArt | ''>('');
  const [offen, setOffen] = useState<ReadonlySet<string>>(new Set());
  const b = stand?.abbildung.bestand;
  const tag = heute();
  const liste = useMemo(() => (b ? familien(b, tag) : []), [b, tag]);
  const hinweise = useMemo(() => (b ? familienHinweise(b, tag) : []), [b, tag]);
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!b) return <p>Lade …</p>;

  const q = normalisieren(suche);
  const gezeigt = liste.filter(
    (f) =>
      q === '' ||
      normalisieren([f.nummer, ...f.teilnehmer.map((p) => p.name)].join(' ')).includes(q),
  );
  const gefiltert = filter === '' ? hinweise : hinweise.filter((h) => h.art === filter);
  const zaehler = new Map<HinweisArt, number>();
  for (const h of hinweise) zaehler.set(h.art, (zaehler.get(h.art) ?? 0) + 1);
  const umschalten = (id: string) =>
    setOffen((alt) => {
      const neu = new Set(alt);
      if (!neu.delete(id)) neu.add(id);
      return neu;
    });
  const datum = (t: string) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '–');

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Familien</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – erfundene Daten.
        </p>
      )}

      <div style={{ display: 'grid', gap: 6 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Hinweise ({hinweise.length})</h3>
        <label>
          Art:{' '}
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as HinweisArt | '')}
            style={{ font: 'inherit' }}
          >
            <option value="">Alle ({hinweise.length})</option>
            {(Object.keys(HINWEIS_ARTEN) as HinweisArt[])
              .filter((a) => zaehler.has(a))
              .map((a) => (
                <option key={a} value={a}>
                  {HINWEIS_ARTEN[a]} ({zaehler.get(a)})
                </option>
              ))}
          </select>
        </label>
        {gefiltert.length === 0 ? (
          <p style={{ margin: 0, color: '#57606a' }}>Keine Hinweise.</p>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
            {gefiltert.map((h) => (
              <li
                key={`${h.art}|${h.mitgliedschaftIds.join(',')}|${h.personId ?? ''}`}
                style={{
                  border: '1px solid #d0d7de',
                  borderRadius: 8,
                  padding: 8,
                  display: 'flex',
                  gap: 8,
                  flexWrap: 'wrap',
                  alignItems: 'center',
                }}
              >
                <span style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <strong>{HINWEIS_ARTEN[h.art]}:</strong> {h.text}
                </span>
                {h.personId !== undefined && onOeffnen && (
                  <button type="button" style={knopf} onClick={() => onOeffnen(h.personId ?? '')}>
                    Mitglied öffnen
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <h3 style={{ margin: 0, fontSize: 16 }}>Familienmitgliedschaften ({liste.length})</h3>
      <label>
        Suche:{' '}
        <input
          type="search"
          value={suche}
          onChange={(e) => setSuche(e.target.value)}
          placeholder="Nummer oder Name"
          style={{ font: 'inherit' }}
        />
      </label>
      {gezeigt.length === 0 && <p style={{ margin: 0, color: '#57606a' }}>Keine Familien.</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
        {gezeigt.map((f) => {
          const auf = offen.has(f.mitgliedschaftId);
          return (
            <li
              key={f.mitgliedschaftId}
              style={{ border: '1px solid #d0d7de', borderRadius: 8, padding: 8 }}
            >
              <button
                type="button"
                aria-expanded={auf}
                onClick={() => umschalten(f.mitgliedschaftId)}
                style={{ ...knopf, width: '100%', textAlign: 'left' }}
              >
                {auf ? '▾' : '▸'} {f.nummer} · {f.hauptName || '(ohne Hauptmitglied)'} ·{' '}
                {f.teilnehmer.length} {f.teilnehmer.length === 1 ? 'Person' : 'Personen'} ·{' '}
                {euro(f.jahressummeCent)}/Jahr · Mandat: {f.mandat ? 'ja' : 'nein'}
                {f.hinweise.length > 0 && ` · ${f.hinweise.length} Hinweis(e)`}
              </button>
              {auf && (
                <div style={{ display: 'grid', gap: 6, paddingTop: 8 }}>
                  <div style={{ fontSize: 13 }}>
                    Zahler: {f.zahlerName || '–'} · Beitrag:{' '}
                    {f.beitraege.length === 0
                      ? 'keiner zugeordnet'
                      : f.beitraege
                          .map(
                            (x) =>
                              `${x.bezeichnung}${x.betrag === null ? '' : ` ${x.betrag.toFixed(2)} €`}`,
                          )
                          .join(', ')}
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {f.teilnehmer.map((p) => (
                      <li key={p.personId}>
                        {p.name} · {p.rolle || 'ohne Rolle'} · Alter{' '}
                        {p.alter === null ? 'unbekannt' : p.alter} (geboren {datum(p.geburtsdatum)})
                        {onOeffnen && (
                          <>
                            {' '}
                            <button
                              type="button"
                              style={knopf}
                              onClick={() => onOeffnen(p.personId)}
                            >
                              Mitglied öffnen
                            </button>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                  {f.hinweise.map((h, i) => (
                    <div key={i} style={{ fontSize: 13, color: '#9a6700' }}>
                      {HINWEIS_ARTEN[h.art]}: {h.text}
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
