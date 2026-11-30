import { Schreibschutz } from '../Schreibschutz';
import { useState } from 'react';
import { einzeln, einzelLauf } from '../einzelLauf';
import { KONTAKTART } from '../../logic/ansichten/mitgliedDetail';
import { BestandFehler } from '../../logic/modell/bestand';
import {
  KONTAKTARTEN,
  kontakteMitOffenem,
  mitgliedAnlegen,
  naechsteMitgliedsnummer,
  type Kontaktart,
  type NeuesMitglied,
} from '../../logic/modell/mitglied';
import { heute, jetzt } from '../../logic/zeit';
import { abgleichMaschine, aktionAusfuehren } from '../../io/abgleich/aktion';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { benutzerName } from '../benutzerName';

const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const GERAET = 'dieses-geraet';

/** Page „Neues Mitglied“: person, address, contacts and an individual membership. */
function MitgliedNeuInnen() {
  const { stand, bestandSchreiben, beispiel } = useBestand();
  const [art, setArt] = useState<'natuerlich' | 'organisation'>('natuerlich');
  const [f, setF] = useState<Record<string, string>>({ eintritt: heute() });
  const [kontaktart, setKontaktart] = useState<Kontaktart>('email');
  const [kontakte, setKontakte] = useState<{ art: Kontaktart; wert: string }[]>([]);
  const [fehler, setFehler] = useState<string>();
  const [erfolg, setErfolg] = useState<{ nummer: string; name: string }>();
  // UI-15: one member per click, also on a double click while the first write is under way
  const [lauf] = useState(einzelLauf);
  const [laeuft, setLaeuft] = useState(false);
  if (!stand) return <p>Lade …</p>;
  const b = stand.abbildung.bestand;
  const feld = (name: string, bezeichnung: string, typ = 'text') => (
    <label key={name}>
      {bezeichnung}{' '}
      <input
        type={typ}
        style={eingabe}
        value={f[name] ?? ''}
        onChange={(e) => setF({ ...f, [name]: e.target.value })}
      />
    </label>
  );
  const speichern = async () => {
    // browser finding 6: an old success must not stand next to the error of this attempt
    setErfolg(undefined);
    setFehler(undefined);
    try {
      const daten: NeuesMitglied = {
        art,
        anrede: f.anrede,
        titel: f.titel,
        vorname: art === 'organisation' ? undefined : f.vorname,
        nachname: f.nachname ?? '',
        geburtsdatum: art === 'organisation' ? undefined : f.geburtsdatum,
        geschlecht: art === 'organisation' ? undefined : f.geschlecht,
        anschrift: {
          ...(f.zusatz ? { zusatz: f.zusatz } : {}),
          ...(f.strasse ? { strasse: f.strasse } : {}),
          ...(f.hausnummer ? { hausnummer: f.hausnummer } : {}),
          ...(f.plz ? { plz: f.plz } : {}),
          ...(f.ort ? { ort: f.ort } : {}),
          ...(f.land ? { land: f.land } : {}),
        },
        kontakte: kontakteMitOffenem(kontakte, kontaktart, f.kontaktwert),
        eintritt: f.eintritt ?? '',
        ...(f.mitgliedsnummer ? { mitgliedsnummer: f.mitgliedsnummer } : {}),
      };
      // with the sync a new member is a transaction (the member number is a uniqueness key: two devices
      // that give the same number at once get the next free one); without it the stock is changed directly
      const m = abgleichMaschine();
      let r: { mitgliedsnummer: string };
      if (m) r = (await aktionAusfuehren(m, 'mitglied-anlegen', daten)).ergebnis;
      else {
        const x = mitgliedAnlegen(b, () => crypto.randomUUID(), daten, {
          am: jetzt(),
          von: benutzerName(),
          geraet: GERAET,
        });
        // success only once the member is stored (a full storage rejects here)
        await bestandSchreiben(x.bestand).catch((e: unknown) => {
          throw new BestandFehler(
            `Mitglied nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`,
          );
        });
        r = x;
      }
      setErfolg({
        nummer: r.mitgliedsnummer,
        name: [f.vorname, f.nachname].filter(Boolean).join(' '),
      });
      setF({ eintritt: heute() });
      setKontakte([]);
      setFehler(undefined);
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  };
  const anlegen = () =>
    einzeln(lauf, async () => {
      setLaeuft(true);
      try {
        await speichern();
      } finally {
        setLaeuft(false);
      }
    });
  return (
    <section style={{ display: 'grid', gap: 10, maxWidth: 520 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Neues Mitglied</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – Änderungen gelten nur, bis die Seite neu geladen wird.
        </p>
      )}
      {erfolg && (
        <p role="status" style={{ margin: 0, padding: 8, background: '#dafbe1', borderRadius: 6 }}>
          Mitglied {erfolg.name} angelegt, Mitgliedsnummer {erfolg.nummer}.
        </p>
      )}
      <label>
        Art{' '}
        <select
          style={eingabe}
          value={art}
          onChange={(e) =>
            setArt(e.target.value === 'organisation' ? 'organisation' : 'natuerlich')
          }
        >
          <option value="natuerlich">Person</option>
          <option value="organisation">Firma / Verein</option>
        </select>
      </label>
      {feld('anrede', 'Anrede')}
      {art === 'natuerlich' && feld('titel', 'Titel')}
      {art === 'natuerlich' && feld('vorname', 'Vorname')}
      {feld('nachname', art === 'organisation' ? 'Name (Pflicht)' : 'Nachname (Pflicht)')}
      {art === 'natuerlich' && feld('geburtsdatum', 'Geburtsdatum', 'date')}
      {art === 'natuerlich' && feld('geschlecht', 'Geschlecht')}
      <fieldset style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}>
        <legend>Anschrift (optional)</legend>
        {feld('zusatz', 'Zusatz')}
        {feld('strasse', 'Straße')}
        {feld('hausnummer', 'Hausnummer')}
        {feld('plz', 'PLZ')}
        {feld('ort', 'Ort')}
        {feld('land', 'Land')}
      </fieldset>
      <fieldset style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}>
        <legend>Kontakte (optional)</legend>
        <ul style={{ margin: 0, paddingLeft: 16 }}>
          {kontakte.map((k, i) => (
            <li key={i}>
              {KONTAKTART[k.art] ?? k.art}: {k.wert}
            </li>
          ))}
        </ul>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <select
            aria-label="Kontaktart"
            style={eingabe}
            value={kontaktart}
            onChange={(e) => setKontaktart(e.target.value as Kontaktart)}
          >
            {KONTAKTARTEN.map((k) => (
              <option key={k} value={k}>
                {KONTAKTART[k] ?? k}
              </option>
            ))}
          </select>
          <input
            aria-label="Kontaktwert"
            style={eingabe}
            value={f.kontaktwert ?? ''}
            onChange={(e) => setF({ ...f, kontaktwert: e.target.value })}
          />
          <button
            type="button"
            style={knopf}
            disabled={!(f.kontaktwert ?? '').trim()}
            onClick={() => {
              setKontakte([...kontakte, { art: kontaktart, wert: (f.kontaktwert ?? '').trim() }]);
              setF({ ...f, kontaktwert: '' });
            }}
          >
            Kontakt übernehmen
          </button>
        </div>
      </fieldset>
      {feld('eintritt', 'Eintritt (Pflicht)', 'date')}
      <label>
        Mitgliedsnummer{' '}
        <input
          style={eingabe}
          value={f.mitgliedsnummer ?? ''}
          placeholder={naechsteMitgliedsnummer(b)}
          onChange={(e) => setF({ ...f, mitgliedsnummer: e.target.value })}
        />
      </label>
      <div style={{ fontSize: 13, color: '#57606a' }}>
        Leer lassen: die nächste freie Nummer ({naechsteMitgliedsnummer(b)}) wird vergeben.
      </div>
      <div>
        <button
          type="button"
          style={knopf}
          disabled={laeuft}
          aria-busy={laeuft}
          onClick={() => void anlegen()}
        >
          {laeuft ? 'Wird angelegt …' : 'Mitglied anlegen'}
        </button>
      </div>
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {fehler}
        </p>
      )}
    </section>
  );
}

export function MitgliedNeu() {
  return (
    <Schreibschutz>
      <MitgliedNeuInnen />
    </Schreibschutz>
  );
}
