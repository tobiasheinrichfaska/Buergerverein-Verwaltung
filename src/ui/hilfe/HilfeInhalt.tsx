import { useEffect, useMemo, useRef } from 'react';
import {
  hilfeThemenSuchen,
  inhaltsverzeichnis,
  themaMitId,
  verwandteThemen,
  verweisendeThemen,
  type Hilfethema,
} from '../../logic/hilfe/hilfe';
import { wegeZu } from '../../logic/hilfe/orte';
import { HILFE_BEREICHE, HILFE_THEMEN } from '../../daten/hilfe';

const verweis = {
  padding: '4px 0',
  font: 'inherit',
  color: '#0969da',
  background: 'none',
  border: 'none',
  textAlign: 'left',
  textDecoration: 'underline',
  cursor: 'pointer',
} as const;
const klein = { margin: 0, fontSize: 13, color: '#57606a' } as const;

function Verweis({ t, onThema }: { t: Hilfethema; onThema: (id: string) => void }) {
  return (
    <button type="button" style={verweis} onClick={() => onThema(t.id)}>
      {t.titel}
    </button>
  );
}

function Liste({ titel, punkte }: { titel: string; punkte: readonly string[] | undefined }) {
  if (!punkte || punkte.length === 0) return null;
  return (
    <>
      <h4 style={{ margin: '12px 0 4px', fontSize: 15 }}>{titel}</h4>
      <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 4 }}>
        {punkte.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </>
  );
}

function Thema({ t, onThema }: { t: Hilfethema; onThema: (id: string) => void }) {
  const kopf = useRef<HTMLHeadingElement>(null);
  // a newly chosen topic takes the focus, so a screen reader reads it and Tab goes on from there
  useEffect(() => kopf.current?.focus(), [t.id]);
  const bereich = HILFE_BEREICHE.find((b) => b.id === t.bereich);
  const wege = (t.orte ?? []).slice(0, 1).flatMap((o) => wegeZu(o));
  const siehe = [...verwandteThemen(HILFE_THEMEN, t), ...verweisendeThemen(HILFE_THEMEN, t)];
  return (
    <article style={{ display: 'grid', gap: 6 }}>
      <p style={klein}>{bereich?.titel}</p>
      <h3 ref={kopf} tabIndex={-1} style={{ margin: 0, fontSize: 18, outline: 'none' }}>
        {t.titel}
      </h3>
      {wege.length > 0 && <p style={klein}>Zu finden: {wege.join(' · ')}</p>}
      <p style={{ margin: 0 }}>{t.wozu}</p>
      {(t.aufgaben ?? []).map((a) => (
        <section key={a.titel}>
          <h4 style={{ margin: '12px 0 4px', fontSize: 15 }}>{a.titel}</h4>
          <ol style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 4 }}>
            {a.schritte.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
      ))}
      <Liste titel="Gut zu wissen" punkte={t.gutZuWissen} />
      <Liste titel="Was die App hier noch nicht kann" punkte={t.nochNicht} />
      {siehe.length > 0 && (
        <nav aria-label="Siehe auch">
          <h4 style={{ margin: '12px 0 4px', fontSize: 15 }}>Siehe auch</h4>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {siehe.map((v) => (
              <li key={v.id}>
                <Verweis t={v} onThema={onThema} />
              </li>
            ))}
          </ul>
        </nav>
      )}
    </article>
  );
}

function Inhaltsverzeichnis({ onThema }: { onThema: (id: string) => void }) {
  return (
    <nav aria-label="Inhaltsverzeichnis der Hilfe" style={{ display: 'grid', gap: 10 }}>
      {inhaltsverzeichnis(HILFE_BEREICHE, HILFE_THEMEN).map((g) => (
        <section key={g.bereich.id}>
          <h3 style={{ margin: 0, fontSize: 16 }}>{g.bereich.titel}</h3>
          <p style={klein}>{g.bereich.beschreibung}</p>
          <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
            {g.themen.map((t) => (
              <li key={t.id}>
                <Verweis t={t} onThema={onThema} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

/**
 * The help itself, for the help window and the page „Hilfe“: the search on top, below it the hits, the
 * chosen topic or the table of contents (no topic chosen).
 */
export function HilfeInhalt({
  themaId,
  onThema,
  suche,
  onSuche,
}: {
  themaId: string | undefined;
  onThema: (id: string) => void;
  suche: string;
  onSuche: (s: string) => void;
}) {
  const treffer = useMemo(() => hilfeThemenSuchen(HILFE_THEMEN, HILFE_BEREICHE, suche), [suche]);
  const thema = themaId === undefined ? undefined : themaMitId(HILFE_THEMEN, themaId);
  const sucht = suche.trim() !== '';
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <input
        type="search"
        aria-label="Hilfe durchsuchen"
        placeholder="Hilfe durchsuchen: zum Beispiel Passphrase, Familie, Lastschrift"
        value={suche}
        onChange={(e) => onSuche(e.target.value)}
        style={{ padding: 10, font: 'inherit', borderRadius: 8, border: '1px solid #d0d7de' }}
      />
      {sucht ? (
        <section aria-label="Suchergebnis">
          <p role="status" style={klein}>
            {treffer.length === 1 ? '1 Thema gefunden' : `${treffer.length} Themen gefunden`}
          </p>
          {treffer.length === 0 ? (
            <p>Dazu steht nichts in der Hilfe. Probieren Sie ein anderes Wort.</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {treffer.map((t) => (
                <li key={t.id}>
                  <Verweis
                    t={t}
                    onThema={(id) => {
                      onSuche('');
                      onThema(id);
                    }}
                  />{' '}
                  <span style={klein}>{HILFE_BEREICHE.find((b) => b.id === t.bereich)?.titel}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : thema ? (
        <Thema t={thema} onThema={onThema} />
      ) : (
        <Inhaltsverzeichnis onThema={onThema} />
      )}
    </div>
  );
}
