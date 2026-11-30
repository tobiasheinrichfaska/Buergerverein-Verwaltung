import { Schreibschutz } from '../Schreibschutz';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { idbKasten } from '../../io/ablage';
import {
  ereignisseLaden,
  ereignisseSpeichern,
  geraetekennung,
  geraeteLaden,
  geraeteSpeichern,
  letzterKontakt,
} from '../../io/geraet';
import { zeitpunkt } from '../../logic/geraete/frist';
import { darf } from '../../logic/modell/bestand';
import {
  entsperren,
  geraeteZeilen,
  sperren,
  type Geraet,
  type Geraetestand,
  type Hervorhebung,
  type Sperrereignis,
} from '../../logic/geraete/uebersicht';
import { jetzt } from '../../logic/zeit';
import { benutzerName } from '../benutzerName';
import { ServerAbschnitt } from './ServerAbschnitt';
import { SperreAbschnitt } from './SperreAbschnitt';
import { VereinGeraete, VereinGruenden } from './VereinAbschnitt';
import { useAbgleich } from '../abgleichKontext';

const FARBE: Record<Hervorhebung, string> = {
  keine: 'transparent',
  warnung: '#fff8c5',
  gesperrt: '#ffebe9',
};

const zeit = (t: string) =>
  t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)} ${t.slice(11, 16)}` : 'noch nie';

const input = { padding: 8, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };

/** Page „Geräte“: overview, lock / unlock. Without the club's server only this device and devices entered by hand. */
function GeraeteInnen() {
  const kasten = useMemo(() => idbKasten(), []);
  const [geraete, setGeraete] = useState<readonly Geraet[]>();
  const [ereignisse, setEreignisse] = useState<readonly Sperrereignis[]>([]);
  const [eigene, setEigene] = useState('');
  const [fehler, setFehler] = useState<string>();
  const [jetztMs, setJetztMs] = useState(() => Date.now());
  const [neu, setNeu] = useState({ geraetename: '', benutzer: '', kontakt: '' });

  // the overview's clock moves on: day counts stay right after midnight and for long sessions
  useEffect(() => {
    const takt = setInterval(() => setJetztMs(Date.now()), 60_000);
    return () => clearInterval(takt);
  }, []);

  useEffect(() => {
    let weg = false;
    void (async () => {
      try {
        const kennung = await geraetekennung(kasten);
        let liste = await geraeteLaden(kasten);
        const k = await letzterKontakt(kasten);
        const kontakt = k === undefined ? '' : jetzt(new Date(k));
        const eigeneZeile = liste.find((g) => g.kennung === kennung);
        if (!eigeneZeile) {
          liste = [
            ...liste,
            {
              kennung,
              geraetename: 'Dieses Gerät',
              benutzer: benutzerName(),
              angemeldetSeit: jetzt(),
              letzterKontakt: kontakt,
              gesperrt: false,
            },
          ];
          await geraeteSpeichern(kasten, liste);
        } else if (
          (kontakt !== '' && kontakt > eigeneZeile.letzterKontakt) ||
          (eigeneZeile.benutzer === '' && benutzerName() !== 'lokal')
        ) {
          // the own row follows the recorded contact and the logged-in user on every visit
          liste = liste.map((g) =>
            g.kennung === kennung
              ? {
                  ...g,
                  letzterKontakt: kontakt > g.letzterKontakt ? kontakt : g.letzterKontakt,
                  benutzer:
                    g.benutzer === '' && benutzerName() !== 'lokal' ? benutzerName() : g.benutzer,
                }
              : g,
          );
          await geraeteSpeichern(kasten, liste);
        }
        const e = await ereignisseLaden(kasten);
        if (!weg) {
          setEigene(kennung);
          setGeraete(liste);
          setEreignisse(e);
        }
      } catch (x) {
        if (!weg) setFehler(x instanceof Error ? x.message : String(x));
      }
    })();
    return () => {
      weg = true;
    };
  }, [kasten]);

  /** Shows what is really stored, not what we meant to store. */
  const neuLaden = useCallback(async () => {
    try {
      setGeraete(await geraeteLaden(kasten));
      setEreignisse(await ereignisseLaden(kasten));
    } catch {
      /* the error shown by the caller stays */
    }
  }, [kasten]);

  const aendern = useCallback(
    async (tun: (g: readonly Geraet[], e: readonly Sperrereignis[]) => Geraetestand) => {
      if (!geraete) return false;
      try {
        const n = tun(geraete, ereignisse);
        // the protocol first: if the list write fails afterwards, the event is at least recorded
        await ereignisseSpeichern(kasten, n.ereignisse);
        try {
          await geraeteSpeichern(kasten, n.geraete);
        } catch {
          setFehler(
            'Die Liste wurde nicht gespeichert, das Protokoll schon – bitte erneut versuchen',
          );
          await neuLaden();
          return false;
        }
        setGeraete(n.geraete);
        setEreignisse(n.ereignisse);
        setFehler(undefined);
        return true;
      } catch (x) {
        setFehler(x instanceof Error ? x.message : String(x));
        await neuLaden();
      }
      return false;
    },
    [geraete, ereignisse, kasten, neuLaden],
  );

  if (!geraete) return fehler ? <p role="alert">{fehler}</p> : <p>Lade …</p>;
  const zeilen = geraeteZeilen(geraete, jetztMs);
  const umschalten = (g: Geraet) => {
    const aktion = g.gesperrt ? 'geraet-entsperren' : 'geraet-sperren';
    if (!darf(benutzerName(), aktion, g.kennung)) return setFehler('Nicht erlaubt');
    return aendern((gs, es) =>
      (g.gesperrt ? entsperren : sperren)(
        { geraete: gs, ereignisse: es },
        g.kennung,
        benutzerName(),
        jetzt(),
      ),
    );
  };
  const hinzufuegen = () => {
    const kontakt = neu.kontakt ? `${neu.kontakt}T00:00:00` : '';
    if (!neu.geraetename.trim() || !neu.benutzer.trim())
      return setFehler('Gerätename und Benutzer eintragen.');
    if (kontakt && Number.isNaN(zeitpunkt(kontakt))) return setFehler('Kein gültiges Datum.');
    void aendern((gs, es) => ({
      geraete: [
        ...gs,
        {
          kennung: crypto.randomUUID(),
          geraetename: neu.geraetename.trim(),
          benutzer: neu.benutzer.trim(),
          angemeldetSeit: jetzt(),
          letzterKontakt: kontakt,
          gesperrt: false,
        },
      ],
      ereignisse: es,
    })).then((gespeichert) => {
      // the inputs are cleared only once the device is stored (NEU-E)
      if (gespeichert) setNeu({ geraetename: '', benutzer: '', kontakt: '' });
    });
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Geräte</h2>
      <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
        Diese Liste zeigt dieses Gerät und die von Hand eingetragenen Geräte; die Geräteliste des
        Servers sieht nur ein Verwalter-Gerät dort. Sperren wirkt erst, wenn die Sperre der App
        eingeschaltet ist und das Gerät den Server erreicht.
      </p>
      {fehler && (
        <p role="alert" style={{ margin: 0, padding: 8, background: '#ffebe9', borderRadius: 6 }}>
          {fehler}
        </p>
      )}
      <small>
        Sperren und Entsperren werden auf den angemeldeten Benutzer ({benutzerName()})
        protokolliert.
      </small>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr style={{ textAlign: 'left' }}>
              {[
                'Gerät',
                'Benutzer',
                'Angemeldet seit',
                'Letzter Kontakt',
                'Tage offline',
                'Stand',
                '',
              ].map((h) => (
                <th key={h} style={{ padding: 6 }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {zeilen.map((g) => (
              <tr key={g.kennung} style={{ background: FARBE[g.hervorhebung] }}>
                <td style={{ padding: 6 }}>
                  {g.geraetename}
                  {g.kennung === eigene ? ' (dieses Gerät)' : ''}
                  <br />
                  <small style={{ color: '#57606a' }}>{g.kennung.slice(0, 8)}</small>
                </td>
                <td style={{ padding: 6 }}>{g.benutzer || '–'}</td>
                <td style={{ padding: 6 }}>{zeit(g.angemeldetSeit)}</td>
                <td style={{ padding: 6 }}>{zeit(g.letzterKontakt)}</td>
                <td style={{ padding: 6 }}>{g.tageOffline ?? '–'}</td>
                <td style={{ padding: 6 }}>
                  {g.gesperrt
                    ? 'gesperrt'
                    : g.hervorhebung === 'gesperrt'
                      ? 'Frist abgelaufen'
                      : g.hervorhebung === 'warnung'
                        ? 'Warnung'
                        : 'in Ordnung'}
                </td>
                <td style={{ padding: 6 }}>
                  <button type="button" onClick={() => void umschalten(g)}>
                    {g.gesperrt ? 'Entsperren' : 'Sperren'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ServerAbschnitt kasten={kasten} />
      <VereinGruenden />
      <h3 style={{ margin: '8px 0 0', fontSize: 16 }}>Gerät von Hand eintragen</h3>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          style={input}
          placeholder="Gerätename"
          aria-label="Gerätename"
          value={neu.geraetename}
          onChange={(e) => setNeu({ ...neu, geraetename: e.target.value })}
        />
        <input
          style={input}
          placeholder="Benutzer"
          aria-label="Benutzer"
          value={neu.benutzer}
          onChange={(e) => setNeu({ ...neu, benutzer: e.target.value })}
        />
        <input
          style={input}
          type="date"
          aria-label="Letzter Kontakt"
          value={neu.kontakt}
          onChange={(e) => setNeu({ ...neu, kontakt: e.target.value })}
        />
        <button type="button" onClick={hinzufuegen}>
          Eintragen
        </button>
      </div>
      <h3 style={{ margin: '8px 0 0', fontSize: 16 }}>Sperrprotokoll</h3>
      {ereignisse.length === 0 ? (
        <p style={{ margin: 0 }}>Noch keine Ereignisse.</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          {[...ereignisse].reverse().map((e, i) => (
            <li key={i}>
              {zeit(e.zeit)} – {e.benutzer}: {e.art === 'gesperrt' ? 'gesperrt' : 'entsperrt'}{' '}
              {geraete.find((g) => g.kennung === e.kennung)?.geraetename ?? e.kennung}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Page „Geräte“ of a device that is part of the club: the club's own device list and the sync. */
function GeraeteImVerein({ kasten }: { kasten: ReturnType<typeof idbKasten> }) {
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Geräte</h2>
      <p style={{ margin: 0 }}>
        Die Geräte des Vereins stehen im gemeinsamen Bestand: jede Änderung daran (neues Gerät,
        Sperren) gilt auf allen Geräten, an derselben Stelle der Reihenfolge des Servers.
      </p>
      <VereinGeraete />
      <Schreibschutz>
        <ServerAbschnitt kasten={kasten} />
      </Schreibschutz>
    </section>
  );
}

export function Geraete() {
  const { zustand } = useAbgleich();
  const kasten = useMemo(() => idbKasten(), []);
  return (
    <>
      {/* UI-24: in the club only what changes something is locked (inside), the list stays readable */}
      {zustand?.phase === 'aktiv' ? (
        <GeraeteImVerein kasten={kasten} />
      ) : (
        <Schreibschutz>
          <GeraeteInnen />
        </Schreibschutz>
      )}
      {/* outside the read-only fieldset: the lock buttons must work exactly while the page is read-only */}
      <div style={{ marginTop: 10 }}>
        <SperreAbschnitt />
      </div>
    </>
  );
}
