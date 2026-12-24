import { useHilfeOrt } from '../hilfe/hilfeKontext';
import { Schreibschutz } from '../Schreibschutz';
import { ersteN, SUCHE_EINGRENZEN } from '../abgeschnitten';
import { useRef, useState, type ComponentProps } from 'react';
import {
  istDatumsfeld,
  wertText,
  type FeldAnsicht,
  type MitgliedschaftAnsicht,
  type ObjektAnsicht,
} from '../../logic/ansichten/mitgliedDetail';
import { neuerWertAb, eintragErsetzen, ueberschneidungen } from '../../logic/modell/bearbeiten';
import { aendern, darf } from '../../logic/modell/bestand';
import { zahlfeldLesen } from '../../logic/modell/betrag';
import { wertAm } from '../../logic/modell/eintraege';
import type { Eintrag, Feld, Wert } from '../../logic/modell/typen';
import {
  abtrennen,
  angehoerigenAufnehmen,
  angehoerigenEntfernen,
  zahlerwechselAbfrage,
  hauptmitgliedAustreten,
  hauptmitgliedWechseln,
  teilnahmenAm,
  umhaengen,
} from '../../logic/modell/familie';
import type { ZahlerwechselVermerk } from '../../logic/modell/kontoinhaber';
import { austrittNachziehen, eintrittNachziehen } from '../../logic/modell/mitglied';
import { familienTreffer, mitgliederliste, suchen } from '../../logic/ansichten/mitgliederliste';
import type { Bestand } from '../../logic/modell/typen';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { BeitragZuordnen } from './BeitragZuordnen';
import { heute, jetzt } from '../../logic/zeit';
import { AnschriftKontaktNeu } from './AnschriftKontaktNeu';
import { AustrittErfassen } from './AustrittErfassen';
import { abgleichMaschine, aktionAusfuehren } from '../../io/abgleich/aktion';
import { pruefHinweis } from '../pruefung';
import { benutzerName } from '../benutzerName';
import { MITGLIED_SEITE, mitgliedOeffnen } from '../../logic/rechte/mitgliedOeffnen';
import { SeiteKontext } from '../rechteKontext';

const datum = (t: string | undefined) =>
  t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '';
const zeigen = (w: Wert) =>
  w === null ? '–' : typeof w === 'boolean' ? (w ? 'ja' : 'nein') : String(w);
const gilt = (e: Eintrag) =>
  e.gueltigAb || e.gueltigBis
    ? `gilt ${e.gueltigAb ? `ab ${datum(e.gueltigAb)}` : ''}${e.gueltigAb && e.gueltigBis ? ' ' : ''}${e.gueltigBis ? `bis ${datum(e.gueltigBis)}` : ''}`
    : 'Gültigkeit unbekannt';
const QUELLE: Record<string, string> = {
  app: 'App',
  'spg-stand': 'SPG-Stand',
  'spg-protokoll': 'SPG-Protokoll',
  werkseinstellung: 'Werkseinstellung',
};
const GERAET = 'dieses-geraet';
const eingabe = { padding: 6, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '6px 12px',
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;

function eintragText(e: Eintrag) {
  return `${gilt(e)} · eingetragen ${datum(e.erfasstAm.slice(0, 10))}${e.erfasstVon ? ` von ${e.erfasstVon}` : ''} · ${QUELLE[e.quelle] ?? e.quelle}`;
}

/** One field: the value today, the entries with validity, and an editor for a new value / a correction. */
function FeldZeile({
  f,
  onSpeichern,
}: {
  f: FeldAnsicht;
  onSpeichern: (feld: Feld, grund: string) => Promise<void>;
}) {
  const { nurLesen } = useBestand();
  const [offen, setOffen] = useState(false);
  const umschalter = useRef<HTMLButtonElement>(null);
  const [wert, setWert] = useState('');
  const [ab, setAb] = useState(heute());
  const [grund, setGrund] = useState('');
  const [fehler, setFehler] = useState<string>();
  const [korrektur, setKorrektur] = useState<{
    i: number;
    wert: string;
    ab: string;
    bis: string;
  }>();
  const urheber = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  // the editor closes only once the change is stored (NEU-E)
  const versuch = async (bau: () => Feld) => {
    try {
      await onSpeichern(bau(), grund.trim());
      setOffen(false);
      setKorrektur(undefined);
      setWert('');
      setGrund('');
      setFehler(undefined);
      // the editor (with the focused button) is gone: keyboard focus goes back to its toggle
      requestAnimationFrame(() => umschalter.current?.focus());
    } catch (e) {
      setFehler(e instanceof Error ? e.message : String(e));
    }
  };
  const zahl = typeof f.eintraege.at(-1)?.wert === 'number';
  const datumsfeld = istDatumsfeld(f.feld);
  const nachTyp = (s: string): Wert => {
    if (datumsfeld && s !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(s))
      throw new Error('Bitte ein Datum (Tag.Monat.Jahr) wählen');
    return zahl ? zahlfeldLesen(f.feld, s) : s;
  };
  const konflikte = ueberschneidungen(f.eintraege);
  // a note about the typed value (never blocks saving)
  const hinweis = (s: string) =>
    s === ''
      ? undefined
      : pruefHinweis(
          f.objektart,
          f.feld,
          s,
          f.kontaktart !== undefined ? { kontaktart: f.kontaktart } : {},
        );
  return (
    <div style={{ padding: '6px 0', borderTop: '1px solid #eaeef2' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span style={{ color: '#57606a', minWidth: 130 }}>{f.bezeichnung}</span>
        <span style={{ fontWeight: 600, whiteSpace: 'pre-wrap' }}>{f.text}</span>
        {darf(benutzerName(), 'feld-aendern', f.objektId) && (
          <button
            ref={umschalter}
            type="button"
            style={{ ...knopf, marginLeft: 'auto' }}
            onClick={() => setOffen(!offen)}
            aria-expanded={offen}
          >
            {offen ? 'Schließen' : 'Ändern / Verlauf'}
          </button>
        )}
      </div>
      {offen && (
        <div style={{ display: 'grid', gap: 8, padding: '8px 0 4px 12px' }}>
          <ul style={{ margin: 0, paddingLeft: 16 }}>
            {f.eintraege.map((e, i) => (
              <li key={i} style={{ marginBottom: 4 }}>
                <strong>{wertText(f.objektart, f.feld, e.wert)}</strong>
                <div style={{ fontSize: 12, color: '#57606a' }}>
                  {eintragText(e)}{' '}
                  <Schreibschutz>
                    <button
                      type="button"
                      style={{ ...knopf, padding: '1px 6px', fontSize: 12 }}
                      onClick={() =>
                        setKorrektur({
                          i,
                          wert: e.wert === null ? '' : String(e.wert),
                          ab: e.gueltigAb ?? '',
                          bis: e.gueltigBis ?? '',
                        })
                      }
                    >
                      korrigieren
                    </button>
                  </Schreibschutz>
                </div>
              </li>
            ))}
          </ul>
          {konflikte.length > 0 && (
            <p style={{ margin: 0, color: '#9a6700' }}>
              Hinweis: {konflikte.length} Einträge überschneiden sich in der Gültigkeit.
            </p>
          )}
          {nurLesen && (
            <p style={{ margin: 0, color: '#57606a' }}>
              Nur lesen – Änderungen sind in diesem Tab nicht möglich.
            </p>
          )}
          {korrektur ? (
            <Schreibschutz>
              <fieldset
                style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}
              >
                <legend>Eintrag {korrektur.i + 1} korrigieren</legend>
                <label>
                  Wert{' '}
                  <input
                    type={datumsfeld ? 'date' : 'text'}
                    style={eingabe}
                    value={korrektur.wert}
                    onChange={(e) => setKorrektur({ ...korrektur, wert: e.target.value })}
                  />
                </label>
                <label>
                  gilt ab{' '}
                  <input
                    type="date"
                    style={eingabe}
                    value={korrektur.ab}
                    onChange={(e) => setKorrektur({ ...korrektur, ab: e.target.value })}
                  />
                </label>
                <label>
                  gilt bis{' '}
                  <input
                    type="date"
                    style={eingabe}
                    value={korrektur.bis}
                    onChange={(e) => setKorrektur({ ...korrektur, bis: e.target.value })}
                  />
                </label>
                <label>
                  Grund (optional){' '}
                  <input style={eingabe} value={grund} onChange={(e) => setGrund(e.target.value)} />
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    style={knopf}
                    onClick={() =>
                      versuch(() =>
                        eintragErsetzen(
                          f.eintraege,
                          korrektur.i,
                          {
                            wert: nachTyp(korrektur.wert),
                            gueltigAb: korrektur.ab || null,
                            gueltigBis: korrektur.bis || null,
                          },
                          urheber(),
                        ),
                      )
                    }
                  >
                    Korrektur speichern
                  </button>
                  <button type="button" style={knopf} onClick={() => setKorrektur(undefined)}>
                    Abbrechen
                  </button>
                </div>
              </fieldset>
            </Schreibschutz>
          ) : (
            <Schreibschutz>
              <fieldset
                style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}
              >
                <legend>Neuer Wert</legend>
                <label>
                  Wert{' '}
                  <input
                    type={datumsfeld ? 'date' : 'text'}
                    style={eingabe}
                    value={wert}
                    onChange={(e) => setWert(e.target.value)}
                  />
                  {hinweis(wert) && (
                    <span
                      role="status"
                      style={{ display: 'block', color: '#9a6700', fontSize: 13 }}
                    >
                      Hinweis: {hinweis(wert)}
                    </span>
                  )}
                </label>
                <label>
                  gilt ab{' '}
                  <input
                    type="date"
                    style={eingabe}
                    value={ab}
                    onChange={(e) => setAb(e.target.value)}
                  />
                </label>
                <label>
                  Grund (optional){' '}
                  <input style={eingabe} value={grund} onChange={(e) => setGrund(e.target.value)} />
                </label>
                <div>
                  <button
                    type="button"
                    style={knopf}
                    disabled={ab === ''}
                    onClick={() =>
                      versuch(() => neuerWertAb(f.eintraege, nachTyp(wert), ab, urheber()))
                    }
                  >
                    Speichern
                  </button>
                </div>
              </fieldset>
            </Schreibschutz>
          )}
          {fehler && (
            <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
              {fehler}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Objekt({
  o,
  onSpeichern,
}: {
  o: ObjektAnsicht;
  onSpeichern: (id: string, feld: string, nachher: Feld, grund: string) => Promise<void>;
}) {
  return (
    <div style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8 }}>
      <div style={{ fontWeight: 600 }}>{o.titel}</div>
      {o.felder.map((f) => (
        <FeldZeile
          key={f.feld}
          f={f}
          onSpeichern={(nachher, grund) => onSpeichern(o.id, f.feld, nachher, grund)}
        />
      ))}
    </div>
  );
}

/** Words for the kind of a booking of the fee account (`art`); unknown kinds show nothing. */
const BUCHUNGSART: Readonly<Record<string, string>> = {
  soll: 'Soll',
  gebuehr: 'Gebühr',
  vortrag: 'Vortrag',
  spende: 'Spende',
  zahlung: 'Zahlung',
  zahlungGebuehr: 'Zahlung (Gebühr)',
  stornoSoll: 'Storno',
};

const euro = (cent: number) => `${(cent / 100).toFixed(2).replace('.', ',')} €`;

/** Detail of one member: all fields with validity and history, family, bank, fee account, honours, documents. */
export function MitgliedDetailSeite({
  personId,
  onZurueck,
  onOeffnen,
}: {
  personId: string;
  onZurueck: () => void;
  onOeffnen: (personId: string) => void;
}) {
  const { stand, bestandSchreiben, beispiel } = useBestand();
  useHilfeOrt('mitglied');
  if (!stand) return <p>Lade …</p>;
  const b = stand.abbildung.bestand;
  // UI-2: the one check for every way into the detail (lists, links to family members, remembered state)
  const geoeffnet = mitgliedOeffnen(b, benutzerName(), personId, heute());
  if (geoeffnet.art === 'kein-recht') {
    return (
      <section style={{ display: 'grid', gap: 10 }}>
        <button type="button" style={{ ...knopf, justifySelf: 'start' }} onClick={onZurueck}>
          ← Zurück
        </button>
        <p role="alert" style={{ margin: 0, padding: 8, background: '#ffebe9', borderRadius: 6 }}>
          Du darfst die Seite „Mitglieder“ nicht lesen, deshalb lässt sich das Mitglied hier nicht
          öffnen.
        </p>
      </section>
    );
  }
  const d = geoeffnet.art === 'ok' ? geoeffnet.detail : undefined;
  const speichern = (objektId: string, feld: string, nachher: Feld, grund: string) => {
    if (!darf(benutzerName(), 'feld-aendern', objektId)) throw new Error('Nicht erlaubt');
    const id = `app-${crypto.randomUUID()}`;
    const wer = {
      am: jetzt(),
      von: benutzerName(),
      geraet: GERAET,
      ...(grund ? { grund } : {}),
    };
    const r = aendern(b, id, objektId, feld, nachher, wer);
    const neu = () => crypto.randomUUID();
    // an earlier entry day takes along what began on the old one, a changed leaving day the family's
    // participations (same change)
    const mit = feld === 'eintritt' ? eintrittNachziehen(b, r, neu, objektId, wer) : r;
    return bestandSchreiben(
      feld === 'austritt' ? austrittNachziehen(b, r, neu, objektId, wer) : mit,
    );
  };
  const uebernehmen = (bau: (neu: () => string) => Bestand) =>
    bestandSchreiben(bau(() => crypto.randomUUID()));
  if (!d) {
    return (
      <section>
        <button type="button" style={knopf} onClick={onZurueck}>
          ← Zurück
        </button>
        <p role="alert">Person nicht gefunden.</p>
      </section>
    );
  }
  return (
    // the detail is part of „Mitglieder“: its write right decides, not the page it was opened from
    <SeiteKontext.Provider value={MITGLIED_SEITE}>
      <section style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button type="button" style={knopf} onClick={onZurueck}>
            ← Zurück
          </button>
          <h2 style={{ margin: 0, fontSize: 20 }}>{d.name}</h2>
        </div>
        <SpeicherHinweis />
        {beispiel && (
          <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
            Beispielverein – Änderungen gelten nur, bis die Seite neu geladen wird.
          </p>
        )}
        <Objekt o={d.person} onSpeichern={speichern} />
        <AnschriftKontaktNeu
          b={b}
          personId={personId}
          benutzer={benutzerName()}
          geraet={GERAET}
          onAendern={uebernehmen}
        />
        {[...d.anschriften, ...d.kontakte, ...d.banken].map((o) => (
          <Objekt key={o.id} o={o} onSpeichern={speichern} />
        ))}
        {d.ruhendeMandate.map((o) => (
          <Objekt key={o.id} o={o} onSpeichern={speichern} />
        ))}
        {d.mitgliedschaften.map((m) => (
          <div key={m.objekt.id} style={{ display: 'grid', gap: 8 }}>
            <Objekt o={m.objekt} onSpeichern={speichern} />
            <AustrittErfassen
              b={b}
              m={m}
              benutzer={benutzerName()}
              geraet={GERAET}
              onAendern={uebernehmen}
            />
            <Familienaktionen b={b} personId={personId} m={m} onAendern={uebernehmen} />
            <div style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8 }}>
              <div style={{ fontWeight: 600 }}>
                Teilnehmer (diese Person: {m.rolle || '–'}
                {m.gilt ? '' : ', beendet'})
              </div>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {m.teilnehmer.map((t) => (
                  <li key={t.personId}>
                    {t.ich ? (
                      <strong>{t.name}</strong>
                    ) : (
                      <a
                        href="#"
                        onClick={(e) => {
                          e.preventDefault();
                          onOeffnen(t.personId);
                        }}
                      >
                        {t.name}
                      </a>
                    )}{' '}
                    · {t.rolle}
                    {t.gilt ? '' : ' (beendet)'}
                  </li>
                ))}
              </ul>
            </div>
            {m.zuordnungen.map((z) => (
              <div key={z.id}>
                <div style={{ fontSize: 13, color: '#57606a' }}>{z.beitrag}</div>
                <Objekt o={z} onSpeichern={speichern} />
              </div>
            ))}
            <BeitragZuordnen mitgliedschaftId={m.objekt.id} />
            {m.mandate.map((o) => (
              <Objekt key={o.id} o={o} onSpeichern={speichern} />
            ))}
            <div style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8 }}>
              <div style={{ fontWeight: 600 }}>
                Beitragskonto:{' '}
                {m.saldoCent > 0
                  ? `offen ${euro(m.saldoCent)}`
                  : m.saldoCent < 0
                    ? `Guthaben ${euro(-m.saldoCent)}`
                    : 'ausgeglichen'}
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                {m.buchungen.slice(0, 20).map((bu) => (
                  <li key={bu.id}>
                    {bu.felder
                      .map((f) =>
                        f.feld === 'betragCent'
                          ? euro(Number(f.wert))
                          : f.feld === 'datum'
                            ? datum(String(f.wert ?? ''))
                            : f.feld === 'art'
                              ? (BUCHUNGSART[String(f.wert)] ?? '')
                              : f.feld === 'text'
                                ? String(f.wert ?? '')
                                : '',
                      )
                      .filter(Boolean)
                      .join(' · ')}
                  </li>
                ))}
              </ul>
              {m.buchungen.length > 20 && (
                <div style={{ fontSize: 12 }}>… und {m.buchungen.length - 20} weitere</div>
              )}
            </div>
          </div>
        ))}
        {d.ehrungen.length > 0 && (
          <div style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8 }}>
            <div style={{ fontWeight: 600 }}>Ehrungen</div>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {d.ehrungen.map((o) => (
                <li key={o.id}>
                  {o.titel} {datum(String(o.felder.find((f) => f.feld === 'datum')?.wert ?? ''))}
                </li>
              ))}
            </ul>
          </div>
        )}
        {d.dokumente.length > 0 && (
          <div style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8 }}>
            <div style={{ fontWeight: 600 }}>Dokumente (nur Namen, Ablage folgt)</div>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {d.dokumente.map((o) => (
                <li key={o.id}>{o.titel}</li>
              ))}
            </ul>
          </div>
        )}
        <details style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8 }}>
          <summary style={{ fontWeight: 600 }}>Verlauf ({d.verlauf.length})</summary>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {ersteN(d.verlauf, 100).zeigen.map((a) => (
              <li key={a.id}>
                {datum(a.erfasstAm.slice(0, 10))} · {a.feld}:{' '}
                {a.vorher.length ? a.vorher.map((e) => zeigen(e.wert)).join(' | ') : '–'} →{' '}
                {a.nachher.map((e) => zeigen(e.wert)).join(' | ')} ({QUELLE[a.quelle] ?? a.quelle}
                {a.erfasstVon ? `, ${a.erfasstVon}` : ''}
                {a.grund ? `, ${a.grund}` : ''})
              </li>
            ))}
          </ul>
          {ersteN(d.verlauf, 100).mehr && (
            <p style={{ margin: 0, fontSize: 12 }}>{ersteN(d.verlauf, 100).mehr}</p>
          )}
        </details>
      </section>
    </SeiteKontext.Provider>
  );
}

/** Family actions of one membership: take a person in, leave the family, split off (own membership). */
function FamilienaktionenInnen({
  b,
  personId,
  m,
  onAendern,
}: {
  b: Bestand;
  personId: string;
  m: MitgliedschaftAnsicht;
  onAendern: (bau: (neu: () => string) => Bestand) => Promise<void>;
}) {
  const [art, setArt] = useState<
    'aufnehmen' | 'entfernen' | 'abtrennen' | 'umhaengen' | 'wechseln' | 'austreten'
  >();
  const [wer1, setWer1] = useState<string>();
  const [hinweise, setHinweise] = useState<string[]>([]);
  // hints of a change are shown only once the change was really taken
  const hinweiseNeu = useRef<string[]>([]);
  const [tag, setTag] = useState(heute());
  const [rolle, setRolle] = useState('partner');
  const [suche, setSuche] = useState('');
  const [gewaehlt, setGewaehlt] = useState<string>();
  const [fehler, setFehler] = useState<string>();
  const [vermerk, setVermerk] = useState<ZahlerwechselVermerk>();
  const wer = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
  const istHaupt = m.rolle === 'haupt' && m.gilt;
  const istAngehoerige =
    m.rolle !== 'haupt' &&
    m.gilt &&
    m.objekt.felder.some((f) => f.feld === 'art' && f.wert === 'familie');
  const gefunden = ersteN(
    suche.trim()
      ? familienTreffer(
          suchen(mitgliederliste(b, tag || heute()), suche),
          art === 'umhaengen' ? 'umhaengen' : 'aufnehmen',
          { personId, mitgliedschaftId: m.objekt.id },
        )
      : [],
    6,
    SUCHE_EINGRENZEN,
  );
  const treffer = gefunden.zeigen;
  if (!m.gilt || (!istHaupt && !istAngehoerige)) return null;
  // participants of this membership that count today (for re-hanging and the head change)
  const aktuelle = teilnahmenAm(b, m.objekt.id, tag || heute()).map((t) => ({
    teilnahmeId: t.id,
    personId: t.bezug.personId ?? '',
    name: m.teilnehmer.find((x) => x.personId === t.bezug.personId)?.name ?? t.bezug.personId ?? '',
    rolle: String(wertAm(t.felder.rolle, tag || heute()) ?? ''),
  }));
  const angehoerige = aktuelle.filter((t) => t.rolle !== 'haupt');
  // payer change: ask before, the answer is stored as a note on the membership
  const abfrage =
    (art === 'wechseln' || art === 'austreten') && wer1 && tag
      ? zahlerwechselAbfrage(b, m.objekt.id, wer1, tag)
      : undefined;
  const zuruecksetzen = () => {
    setArt(undefined);
    setWer1(undefined);
    setFehler(undefined);
    setGewaehlt(undefined);
    setSuche('');
    setVermerk(undefined);
  };
  // UI-22: a new action (or „Abbrechen“) starts from nothing: no person, choice or payer note of the last one
  const aktionWaehlen = (neu: NonNullable<typeof art>) => {
    zuruecksetzen();
    if (neu === 'aufnehmen') setRolle('partner');
    if (neu === 'umhaengen') setRolle('');
    setArt(neu);
  };
  // with the sync: an action with a helper (one transaction with its preconditions)
  const alsAktion = (
    tun: () => Promise<unknown>,
    hinweiseVon?: (ergebnis: unknown) => string[],
  ) => {
    setHinweise([]);
    tun().then(
      (g) => {
        zuruecksetzen();
        if (hinweiseVon) setHinweise(hinweiseVon((g as { ergebnis?: unknown }).ergebnis));
      },
      (e: unknown) => {
        setHinweise([]);
        setFehler(e instanceof Error ? e.message : String(e));
      },
    );
  };
  // the action is reset only once the change is stored (NEU-E)
  const ausfuehren = async (bau: (neu: () => string) => Bestand) => {
    try {
      hinweiseNeu.current = [];
      setHinweise([]);
      await onAendern(bau);
      setHinweise(hinweiseNeu.current);
      setArt(undefined);
      setWer1(undefined);
      setFehler(undefined);
      setGewaehlt(undefined);
      setSuche('');
      setVermerk(undefined);
    } catch (e) {
      setHinweise([]);
      setFehler(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div
      style={{ padding: 8, border: '1px solid #d0d7de', borderRadius: 8, display: 'grid', gap: 6 }}
    >
      <div style={{ fontWeight: 600 }}>Familie</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {istHaupt && (
          <button type="button" style={knopf} onClick={() => aktionWaehlen('aufnehmen')}>
            Person aufnehmen …
          </button>
        )}
        {istAngehoerige && (
          <>
            <button type="button" style={knopf} onClick={() => aktionWaehlen('entfernen')}>
              Aus der Familie entfernen …
            </button>
            <button type="button" style={knopf} onClick={() => aktionWaehlen('abtrennen')}>
              Eigene Mitgliedschaft abtrennen …
            </button>
          </>
        )}
        {angehoerige.length > 0 && (
          <button type="button" style={knopf} onClick={() => aktionWaehlen('umhaengen')}>
            Umhängen …
          </button>
        )}
        {angehoerige.length > 0 && (
          <button type="button" style={knopf} onClick={() => aktionWaehlen('wechseln')}>
            Hauptmitglied wechseln …
          </button>
        )}
        {istHaupt && angehoerige.length > 0 && (
          <button type="button" style={knopf} onClick={() => aktionWaehlen('austreten')}>
            Hauptmitglied tritt aus …
          </button>
        )}
      </div>
      {hinweise.map((h) => (
        <p key={h} role="status" style={{ margin: 0, fontSize: 13 }}>
          {h}
        </p>
      ))}
      {art && (
        <fieldset style={{ display: 'grid', gap: 6, border: '1px solid #d0d7de', borderRadius: 8 }}>
          <legend>
            {art === 'aufnehmen'
              ? 'Person aufnehmen'
              : art === 'entfernen'
                ? 'Aus der Familie entfernen'
                : art === 'umhaengen'
                  ? 'Umhängen'
                  : art === 'wechseln'
                    ? 'Hauptmitglied wechseln'
                    : art === 'austreten'
                      ? 'Hauptmitglied tritt aus'
                      : 'Abtrennen'}
          </legend>
          {(art === 'umhaengen' || art === 'wechseln' || art === 'austreten') && (
            <label>
              {art === 'umhaengen' ? 'Wer wird umgehängt' : 'Neues Hauptmitglied'}{' '}
              <select style={eingabe} value={wer1 ?? ''} onChange={(e) => setWer1(e.target.value)}>
                <option value="">– wählen –</option>
                {angehoerige.map((t) => (
                  <option key={t.personId} value={t.personId}>
                    {t.name} ({t.rolle})
                  </option>
                ))}
              </select>
            </label>
          )}
          {(art === 'aufnehmen' || art === 'umhaengen') && (
            <>
              <label>
                {art === 'umhaengen' ? 'Ziel-Mitgliedschaft (Person) suchen' : 'Person suchen'}{' '}
                <input style={eingabe} value={suche} onChange={(e) => setSuche(e.target.value)} />
              </label>
              <ul style={{ margin: 0, paddingLeft: 16 }}>
                {treffer.map((z) => (
                  <li key={art === 'umhaengen' ? z.mitgliedschaftId : z.personId}>
                    <label>
                      <input
                        type="radio"
                        name="person"
                        checked={
                          gewaehlt === (art === 'umhaengen' ? z.mitgliedschaftId : z.personId)
                        }
                        onChange={() =>
                          setGewaehlt(art === 'umhaengen' ? z.mitgliedschaftId : z.personId)
                        }
                      />{' '}
                      {z.nachname}, {z.vorname} (Nr. {z.nummer})
                    </label>
                  </li>
                ))}
                {gefunden.mehr && <li style={{ fontSize: 13 }}>{gefunden.mehr}</li>}
              </ul>
              <label>
                Rolle{' '}
                <select style={eingabe} value={rolle} onChange={(e) => setRolle(e.target.value)}>
                  {art === 'umhaengen' && <option value="">(bisherige behalten)</option>}
                  <option value="partner">Partner/in</option>
                  <option value="kind">Kind</option>
                </select>
              </label>
            </>
          )}
          <label>
            {art === 'entfernen' || art === 'austreten' ? 'Letzter Tag in der Familie' : 'Ab'}{' '}
            <input
              type="date"
              style={eingabe}
              value={tag}
              onChange={(e) => setTag(e.target.value)}
            />
          </label>
          {abfrage && (
            <div
              role="group"
              aria-label="Bestätigung Zahlerwechsel"
              style={{ display: 'grid', gap: 4 }}
            >
              <p style={{ margin: 0, fontSize: 13 }}>{abfrage.text}</p>
              {abfrage.optionen.map((o) => (
                <label key={o}>
                  <input
                    type="radio"
                    name="zahlerwechsel"
                    checked={vermerk === o}
                    onChange={() => setVermerk(o)}
                  />{' '}
                  {o}
                </label>
              ))}
            </div>
          )}
          {art === 'abtrennen' && (
            <p style={{ margin: 0, fontSize: 13 }}>
              Die Person bekommt ab diesem Tag eine eigene Mitgliedschaft (eigene Nummer, eigener
              Beitrag, Zahler sie selbst). Ihr eigenes SEPA-Mandat und ihre Bankverbindung werden
              übernommen.
            </p>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              style={knopf}
              disabled={
                tag === '' ||
                ((art === 'aufnehmen' || art === 'umhaengen') && !gewaehlt) ||
                ((art === 'umhaengen' || art === 'wechseln' || art === 'austreten') && !wer1) ||
                (abfrage !== undefined && vermerk === undefined)
              }
              onClick={() => {
                const maschine = abgleichMaschine();
                if (art === 'umhaengen' && maschine) {
                  const t = aktuelle.find((x) => x.personId === wer1);
                  return alsAktion(() =>
                    aktionAusfuehren(maschine, 'umhaengen', {
                      teilnahmeId: t?.teilnahmeId ?? '',
                      zielMitgliedschaftId: gewaehlt ?? '',
                      ab: tag,
                      ...(rolle ? { rolle } : {}),
                    }),
                  );
                }
                if (maschine) {
                  // with the sync every family action is one transaction with its keys and preconditions
                  if (art === 'aufnehmen')
                    return alsAktion(() =>
                      aktionAusfuehren(maschine, 'familie-aufnehmen', {
                        mitgliedschaftId: m.objekt.id,
                        personId: gewaehlt ?? '',
                        rolle,
                        ab: tag,
                      }),
                    );
                  if (art === 'entfernen')
                    return alsAktion(() =>
                      aktionAusfuehren(maschine, 'familie-entfernen', {
                        teilnahmeId: m.teilnahmeId,
                        bis: tag,
                      }),
                    );
                  if (art === 'abtrennen')
                    return alsAktion(() =>
                      aktionAusfuehren(maschine, 'familie-abtrennen', {
                        teilnahmeId: m.teilnahmeId,
                        ab: tag,
                      }),
                    );
                  if (art === 'wechseln' || art === 'austreten')
                    return alsAktion(
                      () =>
                        aktionAusfuehren(maschine, 'familie-hauptmitglied', {
                          mitgliedschaftId: m.objekt.id,
                          neuePersonId: wer1 ?? '',
                          ab: tag,
                          ...(art === 'austreten' ? { austreten: true } : {}),
                          ...(vermerk !== undefined ? { vermerk } : {}),
                        }),
                      (ergebnis) => (ergebnis as { hinweise?: string[] }).hinweise ?? [],
                    );
                }
                ausfuehren((neu) => {
                  if (art === 'umhaengen') {
                    const t = aktuelle.find((x) => x.personId === wer1);
                    return umhaengen(
                      b,
                      neu,
                      t?.teilnahmeId ?? '',
                      gewaehlt ?? '',
                      tag,
                      rolle || undefined,
                      wer(),
                    ).bestand;
                  }
                  if (art === 'wechseln' || art === 'austreten') {
                    const r =
                      art === 'wechseln'
                        ? hauptmitgliedWechseln(
                            b,
                            neu,
                            m.objekt.id,
                            wer1 ?? '',
                            tag,
                            wer(),
                            undefined,
                            vermerk,
                          )
                        : hauptmitgliedAustreten(
                            b,
                            neu,
                            m.objekt.id,
                            wer1 ?? '',
                            tag,
                            wer(),
                            vermerk,
                          );
                    hinweiseNeu.current = r.hinweise;
                    return r.bestand;
                  }
                  if (art === 'aufnehmen')
                    return angehoerigenAufnehmen(
                      b,
                      neu,
                      { mitgliedschaftId: m.objekt.id, personId: gewaehlt ?? '', rolle, ab: tag },
                      wer(),
                    );
                  if (art === 'entfernen')
                    return angehoerigenEntfernen(b, neu, m.teilnahmeId, tag, wer());
                  return abtrennen(b, neu, m.teilnahmeId, tag, wer()).bestand;
                });
              }}
            >
              Ausführen
            </button>
            <button type="button" style={knopf} onClick={zuruecksetzen}>
              Abbrechen
            </button>
          </div>
          {fehler && (
            <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
              {fehler}
            </p>
          )}
        </fieldset>
      )}
    </div>
  );
}

function Familienaktionen(props: ComponentProps<typeof FamilienaktionenInnen>) {
  return (
    <Schreibschutz>
      <FamilienaktionenInnen {...props} />
    </Schreibschutz>
  );
}
