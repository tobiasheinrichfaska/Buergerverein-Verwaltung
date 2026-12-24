import { Schreibschutz } from '../Schreibschutz';
import { ablehnungsText } from '../ersetzenVerweigert';
import { useMemo, useState } from 'react';
import { idbKasten } from '../../io/ablage';
import {
  dateienEinspielen,
  dateienFuerSicherung,
  dateienGroesseVorab,
} from '../../io/dokumentablage';
import { megabyte } from '../../logic/dokumente/datei';
import {
  PASSPHRASE_MIN,
  SICHERUNG_DATEIEN_MAX_BYTES,
  dateienZuGross,
  dokumentKennungen,
  gebrauchteDokumentKennungen,
  passphraseStaerke,
  sicherungEckdaten,
  sicherungInhaltLesen,
  sicherungVerschluesseln,
  sicherungsDateiname,
  type Eckdaten,
  type Sicherungsinhalt,
} from '../../logic/speicher/sicherung';
import type { Vereinsstand } from '../../logic/speicher/vereinsstand';
import { einspielenRechte } from '../../logic/rechte/einspielen';
import { heute } from '../../logic/zeit';
import { GESPEICHERT_WIRD, useBestand } from '../bestandKontext';
import { benutzerName } from '../benutzerName';
import { einspielenStatus, schreibvorgang } from '../schreibvorgaenge';
import { VollstandSichern } from '../VollstandSichern';

const knopf = {
  padding: '10px 14px',
  borderRadius: 8,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  font: 'inherit',
} as const;
const feld = { padding: 8, borderRadius: 6, border: '1px solid #d0d7de', font: 'inherit' } as const;
const kasten = {
  display: 'grid',
  gap: 10,
  padding: 12,
  border: '1px solid #d0d7de',
  borderRadius: 8,
} as const;
const meldung = (e: unknown) => (e instanceof Error ? e.message : String(e));
const datum = (t: string) =>
  `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)} ${t.slice(11, 16)}`;
const FARBE = ['#cf222e', '#9a6700', '#9a6700', '#1a7f37'] as const;

/** Offers the file to the browser's download (nothing is sent anywhere). */
function herunterladen(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Page „Ich › Sicherung“: the whole stock as one passphrase-encrypted file, and back. Restoring
 * shows the file's key data first and replaces the stock on this device only after a confirmation.
 */
export function Sicherung() {
  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Sicherung</h2>
      <p style={{ margin: 0 }}>
        Die Sicherung ist eine einzelne Datei mit den Mitgliederdaten des Bestands, verschlüsselt
        mit einer Passphrase. Ohne die Passphrase lässt sie sich nicht öffnen – sie kann nicht
        wiederhergestellt werden. Bewahren Sie sie getrennt von der Datei auf.
      </p>
      <p style={{ margin: 0, color: '#9a6700' }}>
        Die Dokumentdateien können mitgesichert werden (Standard). Ohne sie hat ein neues Gerät
        danach die Dokumentdatensätze, aber nicht deren Dateien.
      </p>
      <Speichern />
      <VollstandSichern />
      <Einspielen />
    </section>
  );
}

function Speichern() {
  const { stand, beispiel } = useBestand();
  const [pass, setPass] = useState('');
  const [wiederholung, setWiederholung] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string>();
  const [fertig, setFertig] = useState<string>();
  const [mitDateien, setMitDateien] = useState(true);
  const [hinweise, setHinweise] = useState<string[]>([]);
  const [zuGross, setZuGross] = useState(false);
  const ablage = useMemo(() => idbKasten(), []);
  const staerke = passphraseStaerke(pass);
  const stimmt = pass === wiederholung;
  const bereit = !!stand && pass.length >= PASSPHRASE_MIN && stimmt && !laeuft;

  const los = async (dateienMit = mitDateien) => {
    if (!stand) return;
    setFehler(undefined);
    setFertig(undefined);
    setHinweise([]);
    setZuGross(false);
    setLaeuft(true);
    try {
      const notizen: string[] = [];
      let dateien: Awaited<ReturnType<typeof dateienFuerSicherung>>['dateien'] | undefined;
      if (dateienMit) {
        // SPE-6: too large for one file: said before anything is read, with the way out
        const kennungen = dokumentKennungen(stand);
        const grenze = dateienZuGross(await dateienGroesseVorab(ablage, kennungen));
        if (grenze !== undefined) {
          setFehler(grenze);
          setZuGross(true);
          return;
        }
        const r = await dateienFuerSicherung(
          ablage,
          kennungen,
          gebrauchteDokumentKennungen(stand, heute()),
        );
        dateien = r.dateien;
        notizen.push(...r.meldungen);
      }
      const text = await sicherungVerschluesseln(stand, pass, undefined, dateien);
      const name = sicherungsDateiname();
      herunterladen(name, text);
      setHinweise(notizen);
      setFertig(
        dateien
          ? `${name} (${dateien.length.toLocaleString('de-DE')} Dokumentdateien gesichert)`
          : name,
      );
      setPass('');
      setWiederholung('');
    } catch (e) {
      setFehler(meldung(e));
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <div style={kasten}>
      <h3 style={{ margin: 0, fontSize: 17 }}>Sicherung speichern (Datei)</h3>
      {beispiel && (
        <p style={{ margin: 0, color: '#9a6700' }}>
          Es ist nur der Beispielverein geladen (erfundene Daten).
        </p>
      )}
      <label style={{ display: 'grid', gap: 4 }}>
        Passphrase
        <input
          type="password"
          autoComplete="new-password"
          style={feld}
          value={pass}
          onChange={(e) => setPass(e.target.value)}
        />
      </label>
      {pass && (
        <p role="status" style={{ margin: 0, color: FARBE[staerke.stufe] }}>
          {staerke.text}
        </p>
      )}
      <label style={{ display: 'grid', gap: 4 }}>
        Passphrase wiederholen
        <input
          type="password"
          autoComplete="new-password"
          style={feld}
          value={wiederholung}
          onChange={(e) => setWiederholung(e.target.value)}
        />
      </label>
      {wiederholung && !stimmt && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          Die beiden Eingaben stimmen nicht überein.
        </p>
      )}
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          type="checkbox"
          checked={mitDateien}
          onChange={(e) => setMitDateien(e.target.checked)}
        />
        Dokumentdateien mitsichern
      </label>
      {mitDateien && (
        <p style={{ margin: 0, color: '#57606a' }}>
          Die Dateien machen die Sicherung größer (jede bis 10 MB); mit Dateien geht eine Sicherung
          bis {megabyte(SICHERUNG_DATEIEN_MAX_BYTES)} insgesamt.
        </p>
      )}
      <button
        type="button"
        style={{ ...knopf, width: 'fit-content' }}
        disabled={!bereit}
        onClick={() => void los()}
      >
        {laeuft ? 'Verschlüssele …' : 'Sicherung speichern (Datei)'}
      </button>
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {fehler}
        </p>
      )}
      {zuGross && (
        <button
          type="button"
          style={{ ...knopf, width: 'fit-content' }}
          disabled={!bereit}
          onClick={() => void los(false)}
        >
          Ohne Dateien sichern
        </button>
      )}
      {hinweise.map((h) => (
        <p key={h} role="alert" style={{ margin: 0, color: '#9a6700' }}>
          {h}
        </p>
      ))}
      {fertig && (
        <p role="status" style={{ margin: 0, color: '#1a7f37' }}>
          Gespeichert als {fertig} (im Download-Ordner Ihres Browsers) ✓
        </p>
      )}
    </div>
  );
}

/** Documents (records) in a stock. */
function anzahlDokumente(stand: Vereinsstand): number {
  let n = 0;
  for (const o of stand.abbildung.bestand.objekte.values()) if (o.art === 'dokument') n++;
  return n;
}

function EinspielenInnen() {
  const b = useBestand();
  const [name, setName] = useState<string>();
  const [inhalt, setInhalt] = useState<string>();
  const [pass, setPass] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string>();
  const [gelesen, setGelesen] = useState<{ inhalt: Sicherungsinhalt; eck: Eckdaten }>();
  // '' once „Ja, Bestand ersetzen“ ran; `dateien` holds the result of the document files once they are through
  const [eingespielt, setEingespielt] = useState<string>();
  const [dateien, setDateien] = useState<string>();
  const [abgelehnt, setAbgelehnt] = useState<string>();
  const ablage = useMemo(() => idbKasten(), []);

  const waehlen = async (datei: File) => {
    setFehler(undefined);
    setGelesen(undefined);
    setEingespielt(undefined);
    setDateien(undefined);
    setAbgelehnt(undefined);
    setName(datei.name);
    try {
      setInhalt(await datei.text());
    } catch (e) {
      setInhalt(undefined);
      setFehler(`${datei.name}: ${meldung(e)}`);
    }
  };

  const oeffnen = async () => {
    if (inhalt === undefined) return;
    setFehler(undefined);
    setLaeuft(true);
    try {
      const gelesenes = await sicherungInhaltLesen(inhalt, pass);
      setGelesen({ inhalt: gelesenes, eck: sicherungEckdaten(gelesenes.stand) });
    } catch (e) {
      setGelesen(undefined);
      setFehler(meldung(e));
    } finally {
      setLaeuft(false);
    }
  };

  // the backup brings its own rights: judged before anything is replaced
  const rechteFolge =
    gelesen &&
    einspielenRechte(
      gelesen.inhalt.stand.abbildung.bestand,
      benutzerName(),
      heute(),
      b.stand?.abbildung.bestand,
    );

  return (
    <div style={kasten}>
      <h3 style={{ margin: 0, fontSize: 17 }}>Sicherung einspielen</h3>
      <p style={{ margin: 0 }}>
        Das Einspielen ersetzt den ganzen Bestand auf diesem Gerät durch den Stand der Datei.
      </p>
      <label style={{ ...knopf, display: 'inline-block', width: 'fit-content', cursor: 'pointer' }}>
        Sicherungsdatei wählen …
        <input
          disabled={b.nurLesen}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const datei = e.target.files?.[0];
            e.target.value = '';
            if (datei) void waehlen(datei);
          }}
        />
      </label>
      {name && <p style={{ margin: 0 }}>Gewählt: {name}</p>}
      {inhalt !== undefined && !gelesen && (
        <>
          <label style={{ display: 'grid', gap: 4 }}>
            Passphrase der Sicherung
            <input
              type="password"
              autoComplete="current-password"
              style={feld}
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </label>
          <button
            type="button"
            style={{ ...knopf, width: 'fit-content' }}
            disabled={!pass || laeuft}
            onClick={() => void oeffnen()}
          >
            {laeuft ? 'Entschlüssele …' : 'Datei öffnen und prüfen'}
          </button>
        </>
      )}
      {fehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {fehler}
        </p>
      )}
      {gelesen && !eingespielt && (
        <div style={{ display: 'grid', gap: 8 }}>
          <strong>Inhalt der Sicherung</strong>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            <li>Datei: {gelesen.eck.datei}</li>
            <li>
              Stand: Sicherung vom {datum(gelesen.eck.sicherungAm)}, übernommen am{' '}
              {datum(gelesen.eck.uebernommenAm)}
            </li>
            <li>Personen: {gelesen.eck.personen.toLocaleString('de-DE')}</li>
          </ul>
          {anzahlDokumente(gelesen.inhalt.stand) > 0 && (
            <p role="alert" style={{ margin: 0, color: '#9a6700' }}>
              Die Sicherung enthält {anzahlDokumente(gelesen.inhalt.stand).toLocaleString('de-DE')}{' '}
              Dokumentdatensätze und {gelesen.inhalt.dateien.length.toLocaleString('de-DE')}{' '}
              Dokumentdateien. Dateien, die nicht in der Sicherung sind, fehlen nach dem Einspielen
              auf diesem Gerät, die Datensätze bleiben.
            </p>
          )}
          {gelesen.inhalt.meldungen.map((m) => (
            <p key={m} role="alert" style={{ margin: 0, color: '#cf222e' }}>
              {m}
            </p>
          ))}
          <p style={{ margin: 0, color: '#9a6700' }}>
            Der jetzige Bestand auf diesem Gerät wird ersetzt. Das lässt sich nicht rückgängig
            machen.
          </p>
          {rechteFolge && (
            <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
              {rechteFolge.meldung}
            </p>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              style={knopf}
              disabled={rechteFolge?.gesperrt === true}
              onClick={() => {
                const { inhalt: g } = gelesen;
                const grund = b.bestandErsetzen(g.stand);
                if (grund !== undefined) {
                  setAbgelehnt(ablehnungsText(grund));
                  return;
                }
                setAbgelehnt(undefined);
                setEingespielt('');
                setDateien(undefined);
                setGelesen(undefined);
                setInhalt(undefined);
                setPass('');
                void schreibvorgang(
                  dateienEinspielen(ablage, g.dateien, dokumentKennungen(g.stand)),
                ).then(
                  (r) =>
                    setDateien(
                      `${r.eingespielt.toLocaleString('de-DE')} Dokumentdateien eingespielt` +
                        (r.meldungen.length ? ` – ${r.meldungen.join('; ')}` : ''),
                    ),
                  (e) => setDateien(`Dokumentdateien nicht eingespielt: ${meldung(e)}`),
                );
              }}
            >
              Ja, Bestand ersetzen
            </button>
            <button
              type="button"
              style={knopf}
              onClick={() => {
                setGelesen(undefined);
                setAbgelehnt(undefined);
                setPass('');
              }}
            >
              Abbrechen
            </button>
          </div>
        </div>
      )}
      {abgelehnt && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          {abgelehnt}
        </p>
      )}
      {eingespielt !== undefined &&
        (() => {
          const st = einspielenStatus(dateien, b.speicher, GESPEICHERT_WIRD);
          return (
            <p
              role={st.art === 'fehler' ? 'alert' : 'status'}
              style={{
                margin: 0,
                color: { fertig: '#1a7f37', laeuft: '#9a6700', fehler: '#cf222e' }[st.art],
              }}
            >
              {st.text}
            </p>
          );
        })()}
    </div>
  );
}

function Einspielen() {
  return (
    <Schreibschutz>
      <EinspielenInnen />
    </Schreibschutz>
  );
}
