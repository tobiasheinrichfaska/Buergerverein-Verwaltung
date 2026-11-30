import { useState } from 'react';
import { vereinsBenutzer } from '../../logic/abgleich/betrieb';
import { heute, jetzt } from '../../logic/zeit';
import { istTag } from '../../logic/modell/eintraege';
import {
  alleRechte,
  darfRechteVerwalten,
  rechteAktiv,
  rechteNormalisieren,
  rechteSetzen,
  rechteVon,
  seitenRechtUmschalten,
  type Rechte as RechteDaten,
  type SeitenRecht,
} from '../../logic/rechte/rechte';
import { RECHTE_SEITEN, seitenName } from '../../logic/rechte/seiten';
import { VORLAGEN, vorlageAlsRechte, vorlageVon } from '../../logic/rechte/vorlagen';
import { benutzerName } from '../benutzerName';
import { useBenutzer } from '../benutzerKontext';
import { useBestand } from '../bestandKontext';
import { schreibMeldung } from '../aenderung';
import { eingabe, knopf } from '../stile';

const GERAET = 'dieses-geraet';

/**
 * Section „Rechte“ of the page „Benutzer“: read and write right per page for every user, templates,
 * the special right „Benutzer und Rechte verwalten“. Reading is only a rule of the app (no
 * encryption): who holds the device data can read all of it.
 */
export function Rechte() {
  const { stand, bestandSchreiben } = useBestand();
  const { benutzerliste: lokal } = useBenutzer();
  const [ziel, setZiel] = useState('');
  const [entwurf, setEntwurf] = useState<RechteDaten>();
  const [vorlage, setVorlage] = useState(VORLAGEN[0]?.id ?? '');
  const [ab, setAb] = useState(heute());
  const [meldung, setMeldung] = useState<{ ok: boolean; text: string }>();
  if (!stand) return <p>Lade …</p>;
  const b = stand.abbildung.bestand;
  const tag = heute();
  const aktiv = rechteAktiv(b);
  const verwalter = darfRechteVerwalten(b, benutzerName(), tag);
  // in a club the users made on other devices count too (they have no local login here)
  const benutzerliste = [
    ...lokal,
    ...vereinsBenutzer(b, tag)
      .filter((u) => !lokal.some((x) => x.kennung === u.kennung))
      .map((u) => ({ kennung: u.kennung, anzeigename: u.name })),
  ];

  const waehlen = (k: string) => {
    setZiel(k);
    setMeldung(undefined);
    setEntwurf(k === '' ? undefined : aktiv ? rechteVon(b, k, tag) : alleRechte());
  };
  const umschalten = (
    s: (typeof RECHTE_SEITEN)[number],
    alt: SeitenRecht | undefined,
    spalte: 'lesen' | 'schreiben',
    an: boolean,
  ) => {
    const neu = seitenRechtUmschalten(alt, spalte, an);
    setzeSeite(s, neu.lesen, neu.schreiben);
  };
  const setzeSeite = (s: (typeof RECHTE_SEITEN)[number], lesen: boolean, schreiben: boolean) => {
    if (!entwurf) return;
    const ohne = Object.entries(entwurf.seiten).filter(([k]) => k !== s);
    const seiten = Object.fromEntries(
      lesen || schreiben ? [...ohne, [s, { lesen: lesen || schreiben, schreiben }]] : ohne,
    ) as RechteDaten['seiten'];
    setEntwurf({ ...entwurf, seiten });
  };
  const speichern = () => {
    if (!entwurf || ziel === '') return;
    if (!istTag(ab)) {
      setMeldung({ ok: false, text: 'Bitte ein Datum „gültig ab“ angeben.' });
      return;
    }
    setMeldung(undefined);
    // in a club the rules run inside the transaction: success is only known once it is through
    void schreibMeldung(
      bestandSchreiben((alt) =>
        rechteSetzen(
          alt,
          `app-${crypto.randomUUID()}`,
          benutzerName(),
          ziel,
          entwurf,
          ab,
          {
            am: jetzt(),
            von: benutzerName(),
            geraet: GERAET,
          },
          heute(),
        ),
      ),
      `Rechte von „${ziel}“ gespeichert (gelten ab ${ab}).`,
      'Die Rechte wurden nicht gespeichert',
    ).then(setMeldung);
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h3 style={{ margin: 0, fontSize: 16 }}>Rechte</h3>
      <p style={{ margin: 0 }}>
        Je Seite gibt es ein Leserecht und ein Schreibrecht. Wer schreiben darf, darf auch lesen.
        Hinweis: Das Leserecht ist eine Regel der App und keine Verschlüsselung – wer die Daten
        dieses Geräts in der Hand hat, kann alles lesen.
      </p>
      {!aktiv && (
        <p role="note" style={{ margin: 0 }}>
          Noch keine Rechte vergeben: jeder angemeldete Benutzer darf alles. Mit dem ersten
          Speichern bekommst du alle Rechte; alle anderen nur, was du ihnen gibst.
        </p>
      )}
      {!verwalter && (
        <p role="note" style={{ margin: 0 }}>
          Du darfst Benutzer und Rechte nicht verwalten; die Auswahl ist gesperrt.
        </p>
      )}
      <fieldset disabled={!verwalter} style={{ border: 'none', margin: 0, padding: 0 }}>
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={{ display: 'grid', gap: 4 }}>
            Benutzer
            <select value={ziel} onChange={(e) => waehlen(e.target.value)} style={eingabe}>
              <option value="">– bitte wählen –</option>
              {benutzerliste.map((u) => (
                <option key={u.kennung} value={u.kennung}>
                  {u.anzeigename} ({u.kennung})
                </option>
              ))}
            </select>
          </label>
          {entwurf && (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  Vorlage
                  <select
                    value={vorlage}
                    onChange={(e) => setVorlage(e.target.value)}
                    style={eingabe}
                  >
                    {VORLAGEN.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  style={knopf}
                  onClick={() => {
                    const v = vorlageVon(vorlage);
                    if (v) setEntwurf(vorlageAlsRechte(v));
                  }}
                >
                  Vorlage anwenden
                </button>
              </div>
              <p style={{ margin: 0 }}>{vorlageVon(vorlage)?.beschreibung}</p>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', padding: 4 }}>Seite</th>
                      <th style={{ padding: 4 }}>Lesen</th>
                      <th style={{ padding: 4 }}>Schreiben</th>
                    </tr>
                  </thead>
                  <tbody>
                    {RECHTE_SEITEN.map((s) => {
                      const r = rechteNormalisieren(entwurf).seiten[s];
                      return (
                        <tr key={s}>
                          <td style={{ padding: 4 }}>{seitenName(s)}</td>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              aria-label={`${seitenName(s)} lesen`}
                              checked={r?.lesen === true}
                              onChange={(e) => umschalten(s, r, 'lesen', e.target.checked)}
                            />
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              aria-label={`${seitenName(s)} schreiben`}
                              checked={r?.schreiben === true}
                              onChange={(e) => umschalten(s, r, 'schreiben', e.target.checked)}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={entwurf.rechteVerwalten}
                  onChange={(e) => setEntwurf({ ...entwurf, rechteVerwalten: e.target.checked })}
                />
                Benutzer und Rechte verwalten
              </label>
              <label style={{ display: 'grid', gap: 4, maxWidth: 200 }}>
                Gültig ab
                <input
                  type="date"
                  value={ab}
                  onChange={(e) => setAb(e.target.value)}
                  style={eingabe}
                />
              </label>
              <button type="button" style={{ ...knopf, justifySelf: 'start' }} onClick={speichern}>
                Speichern
              </button>
            </>
          )}
        </div>
      </fieldset>
      {meldung && (
        <p role={meldung.ok ? 'status' : 'alert'} style={{ margin: 0 }}>
          {meldung.text}
        </p>
      )}
    </section>
  );
}
