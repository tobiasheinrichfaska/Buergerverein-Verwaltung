import { useMemo, useState } from 'react';
import { importModul } from 'bv-import-modul';
import { uebernahmeText, unlesbarText } from '../zustandsTexte';
import { mitgliederliste, suchen } from '../../logic/ansichten/mitgliederliste';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { heute } from '../../logic/zeit';
import { MitgliedDetailSeite } from './MitgliedDetail';

const datum = (t: string) => (t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '');

/** Page „Mitglieder › Mitglieder“: every person in a membership, searchable. */
export function Mitglieder({
  offen: offenVon,
  onOffen,
}: {
  offen?: string | undefined;
  onOffen?: (personId: string | undefined) => void;
} = {}) {
  const { stand, beispiel, fehler, unlesbar } = useBestand();
  const [suche, setSuche] = useState('');
  const [alle, setAlle] = useState(false);
  const [offenInnen, setOffenInnen] = useState<string>();
  // the page can be driven from outside (the tab wrapper shares the open person with „Familien“)
  const offen = onOffen ? offenVon : offenInnen;
  const setOffen = onOffen ?? setOffenInnen;
  const liste = useMemo(
    () => (stand ? mitgliederliste(stand.abbildung.bestand, heute()) : []),
    [stand],
  );
  const gezeigt = suchen(alle ? liste : liste.filter((z) => z.aktiv), suche);
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand) return <p>Lade …</p>;
  if (offen)
    return (
      <MitgliedDetailSeite
        key={offen}
        personId={offen}
        onZurueck={() => setOffen(undefined)}
        onOeffnen={setOffen}
      />
    );
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Mitglieder</h2>
      <SpeicherHinweis />
      {unlesbar && (
        <p role="alert" style={{ margin: 0, padding: 8, background: '#ffebe9', borderRadius: 6 }}>
          {unlesbarText(unlesbar)}
        </p>
      )}
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – erfundene Daten. {uebernahmeText(importModul !== undefined)}
        </p>
      )}
      <input
        type="search"
        placeholder="Suchen: Name, Nummer, Ort"
        aria-label="Mitglieder suchen"
        value={suche}
        onChange={(e) => setSuche(e.target.value)}
        style={{ padding: 10, font: 'inherit', borderRadius: 8, border: '1px solid #d0d7de' }}
      />
      <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input type="checkbox" checked={alle} onChange={(e) => setAlle(e.target.checked)} />
        auch ausgetretene und gelöschte
      </label>
      <p style={{ margin: 0, color: '#57606a' }}>
        {gezeigt.length} von {alle ? liste.length : liste.filter((z) => z.aktiv).length}
      </p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 4 }}>
        {gezeigt.map((z) => (
          <li
            key={`${z.mitgliedschaftId}|${z.personId}`}
            role="button"
            tabIndex={0}
            onClick={() => setOffen(z.personId)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setOffen(z.personId)}
            style={{
              cursor: 'pointer',
              padding: '8px 10px',
              border: '1px solid #d0d7de',
              borderRadius: 8,
              opacity: z.aktiv ? 1 : 0.6,
            }}
          >
            <div style={{ fontWeight: 600 }}>
              {z.nachname}
              {z.vorname ? `, ${z.vorname}` : ''}
            </div>
            <div style={{ fontSize: 13, color: '#57606a' }}>
              Nr. {z.nummer}
              {z.ort ? ` · ${z.ort}` : ''}
              {z.art === 'familie'
                ? z.rolle === 'haupt'
                  ? ' · Familie'
                  : ' · Familie (Angehörige/r)'
                : ''}
              {z.eintritt ? ` · seit ${datum(z.eintritt)}` : ''}
              {z.austritt ? ` · ausgetreten ${datum(z.austritt)}` : ''}
              {z.geloescht
                ? ` · in SPG gelöscht${z.geloescht === 'unbekannt' ? '' : ` am ${datum(z.geloescht)}`}`
                : ''}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
