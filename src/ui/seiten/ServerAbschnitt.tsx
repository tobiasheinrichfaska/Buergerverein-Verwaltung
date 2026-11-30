import { useEffect, useMemo, useState } from 'react';
import { idbKasten, type Kasten } from '../../io/ablage';
import { letzterKontakt, kontaktVermerken } from '../../io/geraet';
import { keineQuelle, quelleSetzen, serverQuelle } from '../../io/dokumentquelle';
import { ServerClient, ServerFehler } from '../../io/server/client';
import {
  STANDARD_ADRESSE,
  serverAdresse,
  serverAdresseSetzen,
  serverAnmeldung,
  serverAnmeldungVergessen,
  type ServerAnmeldung,
} from '../../io/server/zugang';
import { useAbgleich } from '../abgleichKontext';

const input = { padding: 8, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };

const zeit = (ms: number | undefined) =>
  ms === undefined ? 'noch nie' : new Date(ms).toLocaleString('de-DE');

/** Section „Server“ on the page „Geräte“: address, enrolment by code, last contact. No business data travels here. */
export function ServerAbschnitt({ kasten: gegeben }: { kasten?: Kasten }) {
  const kasten = useMemo(() => gegeben ?? idbKasten(), [gegeben]);
  const { betrieb, zustand } = useAbgleich();
  const imVerein = zustand?.phase === 'aktiv';
  const [adresse, setAdresse] = useState(STANDARD_ADRESSE);
  const [code, setCode] = useState('');
  const [anmeldung, setAnmeldung] = useState<ServerAnmeldung>();
  const [kontakt, setKontakt] = useState<number>();
  const [pruefcode, setPruefcode] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<{ art: 'ok' | 'fehler'; text: string }>();

  useEffect(() => {
    let weg = false;
    void (async () => {
      try {
        const a = await serverAdresse(kasten);
        const an = await serverAnmeldung(kasten);
        const k = await letzterKontakt(kasten);
        if (weg) return;
        setAdresse(a);
        setAnmeldung(an);
        setKontakt(k);
        // the check code is a convenience; the section works without it
        const code = await new ServerClient({ adresse: a, kasten }).pruefcode().catch(() => '');
        if (!weg) setPruefcode(code);
      } catch (e) {
        if (!weg) setMeldung({ art: 'fehler', text: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      weg = true;
    };
  }, [kasten]);

  const fehlerText = (e: unknown) =>
    e instanceof ServerFehler || e instanceof Error ? e.message : String(e);

  const verbinden = async () => {
    setLaeuft(true);
    setMeldung(undefined);
    try {
      const a = await serverAdresseSetzen(kasten, adresse);
      setAdresse(a);
      const client = new ServerClient({ adresse: a, kasten });
      const neu = await client.einladungAnnehmen(code, 'Dieses Gerät');
      setCode('');
      setAnmeldung(neu);
      quelleSetzen(serverQuelle(client));
      try {
        const z = await client.lebenszeichen();
        await kontaktVermerken(kasten, z.serverzeit, Date.now());
        setKontakt(await letzterKontakt(kasten));
      } catch {
        /* enrolled; the first sign of life follows with the lock's next check */
      }
      // the sync looks again: a device that is enrolled can found a club or join one
      const verbunden = neu.verwalter
        ? 'Mit dem Server verbunden (Verwalter-Gerät).'
        : 'Mit dem Server verbunden.';
      try {
        await betrieb?.neuPruefen();
        setMeldung({ art: 'ok', text: verbunden });
      } catch (e) {
        setMeldung({
          art: 'fehler',
          text: `${verbunden} Der Abgleich ließ sich aber nicht neu einstellen: ${fehlerText(e)} Bitte die Seite neu laden.`,
        });
      }
    } catch (e) {
      setMeldung({ art: 'fehler', text: fehlerText(e) });
    } finally {
      setLaeuft(false);
    }
  };

  const lebenszeichen = async () => {
    setLaeuft(true);
    setMeldung(undefined);
    try {
      const z = await new ServerClient({
        adresse: await serverAdresse(kasten),
        kasten,
      }).lebenszeichen();
      await kontaktVermerken(kasten, z.serverzeit, Date.now());
      setKontakt(await letzterKontakt(kasten));
      setMeldung({ art: 'ok', text: 'Der Server hat geantwortet.' });
    } catch (e) {
      setMeldung({ art: 'fehler', text: fehlerText(e) });
    } finally {
      setLaeuft(false);
    }
  };

  const trennen = async () => {
    if (!window.confirm('Dieses Gerät vom Server trennen? Die Daten auf dem Gerät bleiben.'))
      return;
    try {
      await serverAnmeldungVergessen(kasten);
    } catch (e) {
      setMeldung({ art: 'fehler', text: `Nicht getrennt: ${fehlerText(e)}` });
      return;
    }
    quelleSetzen(keineQuelle);
    setAnmeldung(undefined);
    try {
      await betrieb?.neuPruefen();
      setMeldung({ art: 'ok', text: 'Vom Server getrennt.' });
    } catch (e) {
      setMeldung({
        art: 'fehler',
        text: `Vom Server getrennt, aber der Abgleich ließ sich nicht neu einstellen: ${fehlerText(e)} Bitte die Seite neu laden.`,
      });
    }
  };

  return (
    <section aria-labelledby="server-titel" style={{ display: 'grid', gap: 8 }}>
      <h3 id="server-titel" style={{ margin: '8px 0 0', fontSize: 16 }}>
        Server
      </h3>
      {meldung && (
        <p
          role={meldung.art === 'fehler' ? 'alert' : 'status'}
          style={{
            margin: 0,
            padding: 8,
            borderRadius: 6,
            background: meldung.art === 'fehler' ? '#ffebe9' : '#dafbe1',
          }}
        >
          {meldung.text}
        </p>
      )}
      {anmeldung ? (
        <>
          <p style={{ margin: 0 }}>
            Verbunden mit {anmeldung.adresse}
            {anmeldung.verwalter ? ' (Verwalter-Gerät)' : ''}. Letzter Kontakt: {zeit(kontakt)}.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" disabled={laeuft} onClick={() => void lebenszeichen()}>
              Jetzt Kontakt aufnehmen
            </button>
            {imVerein ? (
              <small style={{ color: '#57606a' }}>
                Dieses Gerät gehört zum Verein: getrennt wird es nur durch Sperren oder
                Zurücksetzen.
              </small>
            ) : (
              <button type="button" disabled={laeuft} onClick={() => void trennen()}>
                Vom Server trennen
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p style={{ margin: 0 }}>
            Dieses Gerät ist noch nicht mit dem Vereinsserver verbunden. Den Einladungs- oder
            Einrichtungscode gibt der Verein.
          </p>
          <label style={{ display: 'grid', gap: 4 }}>
            Adresse des Servers
            <input
              style={input}
              value={adresse}
              onChange={(e) => setAdresse(e.target.value)}
              placeholder={STANDARD_ADRESSE}
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
          <label style={{ display: 'grid', gap: 4 }}>
            Einladungs- oder Einrichtungscode
            <input
              style={input}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <div>
            <button
              type="button"
              disabled={laeuft || code.trim() === ''}
              onClick={() => void verbinden()}
            >
              Mit dem Server verbinden
            </button>
          </div>
          {pruefcode && (
            <small style={{ color: '#57606a' }}>
              Prüfcode dieses Geräts (der Verwalter vergleicht ihn in der Geräteliste des Servers):{' '}
              {pruefcode.replace(/(.{4})(?=.)/g, '$1 ')}
            </small>
          )}
        </>
      )}
    </section>
  );
}
