// Z6 „Schwärzen (Art. 17)“ on the page „Datenschutz“: only while this device belongs to the club (the
// machine is active). Preview of what goes, a confirmation with the warning, then the redaction as a
// transaction; below, the deletion orders on the server with their state („wartet auf zweites Gerät“,
// „ausgeführt“) and the buttons of the first and the second device.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Maschine } from '../../io/abgleich/maschine';
import {
  schwaerzungsTeile,
  schwaerzungsVorschau,
  type Loeschauftrag,
  type Schwaerzungseintrag,
} from '../../logic/abgleich/schwaerzen';
import { personName } from '../../logic/mahnwesen/kandidaten';
import { darf } from '../../logic/modell/bestand';
import type { Bestand } from '../../logic/modell/typen';
import type { SchwaerzungAuftrag } from '../../logic/server/protokoll';
import { heute } from '../../logic/zeit';
import { useAbgleich } from '../abgleichKontext';
import { benutzerName } from '../benutzerName';
import { erfolg, farbe, fehlerAus, rolle, type Meldung } from '../meldung';

const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;
const warnung = { margin: 0, padding: 8, background: '#ffebe9', borderRadius: 6 } as const;
const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };

const ARTEN: Readonly<Record<string, string>> = {
  person: 'Person',
  anschrift: 'Anschriften',
  kontakt: 'Kontakte',
  bankverbindung: 'Bankverbindungen',
  dokument: 'Dokumentnamen',
  einwilligung: 'Einwilligungsvermerke',
};

const zeit = (s: number) =>
  new Date(s * 1000).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
const fehlerText = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Auftraege {
  readonly liste: readonly Schwaerzungseintrag[];
  readonly server: readonly { auftrag: Loeschauftrag; server: SchwaerzungAuftrag }[];
  readonly geraet: string | undefined;
}

/** The section „Schwärzen (Art. 17)“ for the chosen person (or, without one, the orders alone). */
export function SchwaerzenAbschnitt({ b, personId }: { b: Bestand; personId?: string }) {
  const { betrieb, zustand } = useAbgleich();
  const m = zustand?.phase === 'aktiv' ? betrieb?.maschine() : undefined;
  const [grund, setGrund] = useState('');
  const [verstanden, setVerstanden] = useState(false);
  const [frage, setFrage] = useState(false);
  const [meldung, setMeldung] = useState<Meldung>();
  const [laeuft, setLaeuft] = useState(false);
  const [daten, setDaten] = useState<Auftraege>();

  const holen = useCallback(async (): Promise<Auftraege | string | undefined> => {
    if (!m) return undefined;
    try {
      const [liste, server, geraet] = await Promise.all([
        m.schwaerzungsliste(),
        m.schwaerzungsauftraege(),
        m.geraetKennung(),
      ]);
      // the ordering device follows up once its order was carried out (block copies, check mark)
      for (const s of server)
        if (s.server.ausgefuehrt !== null && s.server.vonGeraet === geraet)
          await m.schwaerzungNachbereiten(s.server.id);
      return { liste, server, geraet };
    } catch (e) {
      return `Löschaufträge nicht lesbar: ${fehlerText(e)}`;
    }
  }, [m]);
  const zeigen = (d: Auftraege | string | undefined) => {
    if (typeof d === 'string') setMeldung(fehlerAus(d));
    else if (d) setDaten(d);
  };
  const eingang = zustand?.eingang;
  useEffect(() => {
    let aus = false;
    void holen().then((d) => {
      if (!aus) zeigen(d);
    });
    return () => {
      aus = true;
    };
  }, [holen, eingang]);

  const vorschau = useMemo(() => {
    if (!personId) return undefined;
    try {
      const teile = schwaerzungsTeile(b, personId);
      return { teile, v: schwaerzungsVorschau(b, teile) };
    } catch {
      return undefined;
    }
  }, [b, personId]);

  const tun = async (f: (m: Maschine) => Promise<string>) => {
    if (!m) return;
    setLaeuft(true);
    try {
      setMeldung(erfolg(await f(m)));
      await betrieb?.anstossen();
      zeigen(await holen());
    } catch (e) {
      setMeldung(fehlerAus(fehlerText(e)));
    } finally {
      setLaeuft(false);
    }
  };

  if (!m)
    return (
      <>
        <h3 style={{ margin: '12px 0 0', fontSize: 16 }}>Schwärzen (Art. 17)</h3>
        <p style={{ margin: 0, color: '#57606a' }}>
          Schwärzen entfernt die Daten einer Person auch aus dem Protokoll, den früheren Änderungen
          und den Sicherungen auf dem Server. Das gibt es nur, wenn dieses Gerät zum Verein gehört
          (Seite „Geräte“). Ohne Verein bleibt „Anonymisieren“ unter Löschkandidaten.
        </p>
      </>
    );

  const erlaubt = personId !== undefined && darf(benutzerName(), 'person.schwaerzen', personId);
  const geschwaerzt =
    personId !== undefined && (b.objekte.get(personId)?.felder.geschwaerztAm ?? []).length > 0;
  const name = personId === undefined ? '' : personName(b, personId, heute());

  return (
    <>
      <h3 style={{ margin: '12px 0 0', fontSize: 16 }}>Schwärzen (Art. 17)</h3>
      {meldung && (
        <p role={rolle(meldung)} style={{ margin: 0, color: farbe(meldung) }}>
          {meldung.text}
        </p>
      )}
      {personId && vorschau && !geschwaerzt && (
        <div style={{ display: 'grid', gap: 6 }}>
          <p style={{ margin: 0 }}>
            Entfernt werden die Werte von {vorschau.v.felder} Feldern in {vorschau.v.objekte}{' '}
            Objekten ({vorschau.v.eintraege} Einträge, {vorschau.v.protokollzeilen} Zeilen im
            Protokoll
            {vorschau.v.vorschlaege > 0
              ? `, ${vorschau.v.vorschlaege} offene Vorschläge`
              : ''}):{' '}
            {Object.entries(vorschau.v.arten)
              .map(([a, n]) => `${ARTEN[a] ?? a} ${n}`)
              .join(', ')}
            . Mitgliedschaft, Beitragskonto, Mandate und Ehrungen bleiben (Aufbewahrung).
          </p>
          <input
            aria-label="Grund der Schwärzung"
            placeholder="Grund (z. B. Antrag nach Art. 17 vom …)"
            style={eingabe}
            value={grund}
            onChange={(e) => setGrund(e.target.value)}
          />
          {!frage ? (
            <button
              type="button"
              style={{ ...knopf, justifySelf: 'start' }}
              disabled={!erlaubt || laeuft || grund.trim() === ''}
              onClick={() => setFrage(true)}
            >
              Schwärzen …
            </button>
          ) : (
            <div style={{ display: 'grid', gap: 6 }}>
              <p role="alert" style={warnung}>
                <strong>Unumkehrbar.</strong> Die Werte von {name} verschwinden auf allen Geräten,
                aus dem Protokoll und aus den früheren Änderungen. Auf dem Server löscht der Verein
                sie erst, wenn ein zweites Gerät eines anderen Benutzers mit dem Recht „Datenschutz“
                den Löschauftrag bestätigt. Alte Austausch- und Sicherungsdateien außerhalb der App
                (z. B. auf einem USB-Stick) bleiben unberührt – sie bitte selbst löschen.
              </p>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={verstanden}
                  onChange={(e) => setVerstanden(e.target.checked)}
                />
                Verstanden: Das lässt sich nicht rückgängig machen.
              </label>
              <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  style={knopf}
                  disabled={!verstanden || laeuft}
                  onClick={() =>
                    void tun(async (mm) => {
                      const r = await mm.schwaerzen(personId, grund);
                      setFrage(false);
                      setVerstanden(false);
                      setGrund('');
                      return `Geschwärzt (${r.ergebnis.teile} Objekte). Nach dem Abgleich: Löschauftrag an den Server senden.`;
                    })
                  }
                >
                  Ja, endgültig schwärzen: {name}
                </button>
                <button
                  type="button"
                  style={knopf}
                  onClick={() => {
                    setFrage(false);
                    setVerstanden(false);
                  }}
                >
                  Abbrechen
                </button>
              </span>
            </div>
          )}
          {!erlaubt && <p style={{ margin: 0 }}>Ohne Schreibrecht für „Datenschutz“.</p>}
        </div>
      )}
      {personId && geschwaerzt && <p style={{ margin: 0 }}>Diese Person ist geschwärzt.</p>}

      <h4 style={{ margin: '6px 0 0', fontSize: 15 }}>Löschaufträge auf dem Server</h4>
      {!daten || daten.liste.length === 0 ? (
        <p style={{ margin: 0, color: '#57606a' }}>Keine Schwärzung bekannt.</p>
      ) : (
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <tbody>
            {daten.liste.map((e) => {
              // the server lists the newest order first; a straggler order follows an executed one
              const s = daten.server.find((x) => x.auftrag.schwaerzung === e.kennung);
              const ich = daten.geraet;
              const unterschrieben = s?.server.signaturen.some((x) => x.geraet === ich) === true;
              return (
                <tr key={e.kennung} style={{ borderTop: '1px solid #d0d7de' }}>
                  <td>
                    Schwärzung {e.kennung.slice(0, 8)}… (Eingang {e.eingang}, {Maschine.person(e)})
                  </td>
                  <td>
                    {!s
                      ? 'noch kein Löschauftrag'
                      : s.server.ausgefuehrt !== null
                        ? `ausgeführt am ${zeit(s.server.ausgefuehrt)} (${s.server.ergebnis?.pakete ?? 0} Pakete, ${s.server.ergebnis?.dokumente ?? 0} Dokumente, ${s.server.ergebnis?.vollstaende ?? 0} Vollstände)`
                        : unterschrieben
                          ? 'wartet auf zweites Gerät'
                          : 'wartet auf Bestätigung'}
                  </td>
                  <td>
                    {!s && (
                      <button
                        type="button"
                        style={knopf}
                        disabled={laeuft}
                        onClick={() =>
                          void tun(async (mm) => {
                            const r = await mm.schwaerzungAuftragSenden(e.kennung);
                            return r.ausgefuehrt === null
                              ? 'Löschauftrag gesendet – wartet auf zweites Gerät.'
                              : 'Löschauftrag ausgeführt.';
                          })
                        }
                      >
                        Löschauftrag senden
                      </button>
                    )}
                    {s && s.server.ausgefuehrt !== null && (
                      <button
                        type="button"
                        style={knopf}
                        disabled={laeuft}
                        title="Prüft, ob nach dem Auftrag noch Pakete mit dem alten Inhalt auf dem Server liegen"
                        onClick={() =>
                          void tun(async (mm) => {
                            const r = await mm.schwaerzungAuftragSenden(e.kennung, {
                              nurWennNoetig: true,
                            });
                            if (r === undefined)
                              return 'Nichts nachzutragen: kein Paket mit altem Inhalt.';
                            return r.ausgefuehrt === null
                              ? 'Weiterer Löschauftrag gesendet – wartet auf zweites Gerät.'
                              : 'Weiterer Löschauftrag ausgeführt.';
                          })
                        }
                      >
                        Nachzügler prüfen
                      </button>
                    )}
                    {s && s.server.ausgefuehrt === null && !unterschrieben && (
                      <button
                        type="button"
                        style={knopf}
                        disabled={laeuft}
                        onClick={() =>
                          void tun(async (mm) => {
                            const r = await mm.schwaerzungBestaetigen(s.server.id);
                            return r.ausgefuehrt === null
                              ? 'Bestätigt – der Server wartet noch auf ein Gerät eines anderen Benutzers.'
                              : 'Bestätigt und auf dem Server gelöscht; ein neuer Vollstand liegt dort.';
                          })
                        }
                      >
                        Prüfen und bestätigen
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
