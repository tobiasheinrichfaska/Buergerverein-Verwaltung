// Section „Verein“ on the page „Geräte“ (#20b): found the club from the stock on this device, join a club
import { Schreibschutz } from '../Schreibschutz';
import { ladefehler } from '../meldung';
import { importModul } from 'bv-import-modul';
import { uebernahmeText } from '../zustandsTexte';
// with a coupling text and its one-time code (new device), and — once the device is part of the club — the
// device list from the club's stock, blocking, coupling a further device (inviting side) and the status of
// the sync. Everything is a transaction through the machine; the texts are German and say what happens.
import { useEffect, useState } from 'react';
import { textSpeichern } from '../../io/austauschdatei';
import {
  antwortPruefen,
  geraetAufnehmen,
  geraetSperrenAktion,
  geraetSperrenMeldung,
  kopplungAnbieten,
  vereinBeitreten,
  vereinGruenden,
} from '../../io/abgleich/verwaltung';
import {
  vorZeit,
  vereinsBenutzer,
  vereinsGeraete,
  gruendungsUebersicht,
  statusZeile,
} from '../../logic/abgleich/betrieb';
import { arbeitText } from '../../logic/abgleich/betrieb';
import { pruefcodeAnzeige } from '../../logic/abgleich/koppeln';
import { darf } from '../../logic/modell/bestand';
import { heute } from '../../logic/zeit';
import { abgleichBeobachten } from '../../io/abgleich/aktion';
import type { SchluesselStand } from '../../io/abgleich/maschine';
import { useAbgleich } from '../abgleichKontext';
import { useBenutzer } from '../benutzerKontext';
import { benutzerName } from '../benutzerName';
import { useBestand } from '../bestandKontext';
import { eingabe, knopf } from '../stile';

const meldungVon = (e: unknown) => (e instanceof Error ? e.message : String(e));
const kasten = {
  display: 'grid',
  gap: 8,
  padding: 12,
  border: '1px solid #d0d7de',
  borderRadius: 8,
} as const;
const zeitAnzeige = (t: string) =>
  t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)} ${t.slice(11, 16)}` : 'noch nie';

type Meldung = { art: 'ok' | 'fehler'; text: string } | undefined;
function MeldungZeile({ m }: { m: Meldung }) {
  if (!m) return null;
  return (
    <p
      role={m.art === 'fehler' ? 'alert' : 'status'}
      style={{
        margin: 0,
        padding: 8,
        borderRadius: 6,
        background: m.art === 'fehler' ? '#ffebe9' : '#dafbe1',
      }}
    >
      {m.text}
    </p>
  );
}

async function kopieren(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A text to hand over: shown, copyable and downloadable. */
function UebergabeText({ titel, text, datei }: { titel: string; text: string; datei: string }) {
  const [kopiert, setKopiert] = useState<boolean>();
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <label style={{ display: 'grid', gap: 4 }}>
        {titel}
        <textarea
          readOnly
          rows={4}
          value={text}
          style={{ ...eingabe, fontFamily: 'monospace', fontSize: 12 }}
        />
      </label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={knopf} onClick={() => void kopieren(text).then(setKopiert)}>
          Kopieren
        </button>
        <button type="button" style={knopf} onClick={() => textSpeichern(datei, text)}>
          Als Datei speichern
        </button>
        {kopiert !== undefined && (
          <span role="status">
            {kopiert ? 'Kopiert.' : 'Kopieren nicht möglich: bitte den Text markieren.'}
          </span>
        )}
      </div>
    </div>
  );
}

// ---- before the club: found it or join one ----------------------------------------------------------------

function Gruenden() {
  const { betrieb, zustand } = useAbgleich();
  const { stand, beispiel } = useBestand();
  const b = useBenutzer();
  const [ok, setOk] = useState(false);
  const [name, setName] = useState('Dieses Gerät');
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<Meldung>();
  const bestand = stand?.abbildung.bestand;
  const u = bestand && !beispiel ? gruendungsUebersicht(bestand) : undefined;

  const los = async () => {
    if (!betrieb || !b.benutzer) return;
    setLaeuft(true);
    setMeldung(undefined);
    try {
      await vereinGruenden(betrieb, {
        benutzer: { kennung: b.benutzer, name: b.anzeigename ?? b.benutzer },
        geraetename: name.trim() || 'Dieses Gerät',
        leer: beispiel,
      });
      setMeldung({
        art: 'ok',
        text: 'Der Verein ist gegründet. Dieses Gerät ist das erste Gerät des Vereins.',
      });
    } catch (e) {
      setMeldung({ art: 'fehler', text: meldungVon(e) });
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <section style={kasten} aria-labelledby="gruenden-titel">
      <h4 id="gruenden-titel" style={{ margin: 0 }}>
        Verein gründen
      </h4>
      <p style={{ margin: 0 }}>
        Das geht <strong>einmal</strong>: der Bestand dieses Geräts wird der gemeinsame Bestand des
        Vereins und geht verschlüsselt über den Vereinsserver an jedes weitere Gerät. Du wirst der
        erste Benutzer mit allen Rechten, dieses Gerät das erste Gerät.
      </p>
      {u ? (
        <p style={{ margin: 0 }}>
          Es gehen {u.objekte.toLocaleString('de-DE')} Objekte (
          {u.nachArt
            .slice(0, 4)
            .map((x) => `${x.anzahl.toLocaleString('de-DE')} ${x.art}`)
            .join(', ')}
          ) und {u.verlauf.toLocaleString('de-DE')} Verlaufszeilen mit, rund{' '}
          {u.kilobyte.toLocaleString('de-DE')} KB.
          {u.offeneVorschlaege > 0 &&
            ` ${u.offeneVorschlaege} offene Vorschläge gehen NICHT mit: bitte vorher entscheiden.`}
        </p>
      ) : (
        <p style={{ margin: 0, color: '#9a6700' }}>
          Auf diesem Gerät ist nur der Beispielverein geladen (er wird nie gespeichert).{' '}
          {uebernahmeText(importModul !== undefined)} Oder beginne mit einem leeren Verein.
        </p>
      )}
      <p style={{ margin: 0, color: '#57606a', fontSize: 13 }}>
        Bei einem großen Bestand dauern das Gründen und das erste Abgleichen etwa eine Minute. Die
        Rechenarbeit läuft im Hintergrund, die Seite bleibt bedienbar und zeigt den Fortschritt. (Wo
        der Browser das nicht kann, reagiert die Seite in dieser Zeit nicht.)
      </p>
      <label style={{ display: 'grid', gap: 4 }}>
        Name dieses Geräts
        <input
          style={eingabe}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={64}
        />
      </label>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        {u
          ? 'Ich habe verstanden: der Verein wird nur einmal gegründet.'
          : 'Ich beginne mit einem leeren Verein und habe verstanden: der Verein wird nur einmal gegründet.'}
      </label>
      <div>
        <button
          type="button"
          style={knopf}
          disabled={!ok || laeuft || !b.benutzer}
          onClick={() => void los()}
        >
          {laeuft ? 'Gründe …' : u ? 'Verein gründen' : 'Mit leerem Verein beginnen'}
        </button>
      </div>
      {laeuft && zustand?.arbeit && (
        <p role="status" style={{ margin: 0 }} data-testid="arbeit-fortschritt">
          {arbeitText(zustand.arbeit)}
          {zustand.arbeit.text !== undefined && ` – ${zustand.arbeit.text}`}
        </p>
      )}
      <MeldungZeile m={meldung} />
    </section>
  );
}

function Beitreten() {
  const { betrieb } = useAbgleich();
  const b = useBenutzer();
  const [text, setText] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('Dieses Gerät');
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<Meldung>();

  const los = async () => {
    if (!betrieb || !b.benutzer) return;
    setLaeuft(true);
    setMeldung(undefined);
    try {
      const r = await vereinBeitreten(betrieb, {
        text,
        code,
        geraetename: name.trim() || 'Dieses Gerät',
        angemeldet: b.benutzer,
      });
      // the page changes to the club's view, where the answer for the inviting device stays shown
      void r;
      setText('');
      setCode('');
    } catch (e) {
      setMeldung({ art: 'fehler', text: meldungVon(e) });
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <section style={kasten} aria-labelledby="beitreten-titel">
      <h4 id="beitreten-titel" style={{ margin: 0 }}>
        Mit Verein verbinden (neues Gerät)
      </h4>
      <p style={{ margin: 0 }}>
        Das einladende Gerät gibt Dir einen Kopplungstext und getrennt davon einen Einmalcode. Melde
        Dich auf diesem Gerät mit der Kennung an, für die die Einladung gedacht ist.
      </p>
      <label style={{ display: 'grid', gap: 4 }}>
        Kopplungstext
        <textarea
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ ...eingabe, fontFamily: 'monospace', fontSize: 12 }}
        />
      </label>
      <label style={{ display: 'grid', gap: 4 }}>
        Einmalcode
        <input
          style={eingabe}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
        />
      </label>
      <label style={{ display: 'grid', gap: 4 }}>
        Name dieses Geräts
        <input
          style={eingabe}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={64}
        />
      </label>
      <div>
        <button
          type="button"
          style={knopf}
          disabled={laeuft || text.trim() === '' || code.trim() === ''}
          onClick={() => void los()}
        >
          {laeuft ? 'Verbinde …' : 'Mit Verein verbinden'}
        </button>
      </div>
      <MeldungZeile m={meldung} />
    </section>
  );
}

/** Not part of a club yet: found one or join one (once the device is enrolled at the server). */
export function VereinGruenden() {
  const { zustand } = useAbgleich();
  if (!zustand || (zustand.phase !== 'kein-server' && zustand.phase !== 'kein-verein')) return null;
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {zustand.phase === 'kein-server' ? (
        <p style={{ margin: 0 }}>
          Um einen Verein zu gründen, verbinde dieses Gerät zuerst mit dem Server (Abschnitt
          „Server“, mit dem Einrichtungscode des Vereins). Ein neues Gerät eines bestehenden Vereins
          verbindet sich dagegen gleich hier, mit dem Kopplungstext und dem Einmalcode.
        </p>
      ) : (
        <Gruenden />
      )}
      <Beitreten />
    </div>
  );
}

// ---- the club's devices -------------------------------------------------------------------------------------

function Koppeln() {
  const { betrieb, zustand } = useAbgleich();
  const { stand } = useBestand();
  const bestand = stand?.abbildung.bestand;
  const benutzer = bestand
    ? vereinsBenutzer(bestand, heute()).filter((x) => x.status === 'aktiv')
    : [];
  const geraete = bestand ? vereinsGeraete(bestand, zustand?.geraet, heute()) : [];
  const [fuerGewaehlt, setFuer] = useState('');
  const [ersetzt, setErsetzt] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<Meldung>();
  const [einladung, setEinladung] = useState<{
    text: string;
    code: string;
    benutzer: string;
    ersetzt?: string;
  }>();
  const [antwortText, setAntwortText] = useState('');
  // R7B-1: the answer is checked first and its code shown; only „Stimmt“ enters the device
  const [geprueft, setGeprueft] = useState<{ text: string; name: string; pruefcode: string }>();
  const [aufgenommen, setAufgenommen] = useState<string>();

  const fuer = fuerGewaehlt !== '' ? fuerGewaehlt : (benutzer[0]?.kennung ?? '');
  const ersatzKandidaten = geraete.filter(
    (g) => g.status === 'gesperrt' && g.ersetztDurch === undefined && g.benutzer === fuer,
  );

  const anbieten = async () => {
    if (!betrieb) return;
    setLaeuft(true);
    setMeldung(undefined);
    setAufgenommen(undefined);
    try {
      const e = await kopplungAnbieten(betrieb, {
        benutzer: fuer,
        ...(ersetzt ? { ersetzt } : {}),
      });
      setEinladung({ text: e.text, code: e.code, benutzer: fuer, ...(ersetzt ? { ersetzt } : {}) });
    } catch (e) {
      setMeldung({ art: 'fehler', text: meldungVon(e) });
    } finally {
      setLaeuft(false);
    }
  };
  const pruefen = async () => {
    if (!betrieb || !einladung) return;
    setLaeuft(true);
    setMeldung(undefined);
    setGeprueft(undefined);
    try {
      const a = await antwortPruefen(betrieb, antwortText);
      setGeprueft({ text: antwortText, name: a.name, pruefcode: a.pruefcode });
    } catch (e) {
      setMeldung({ art: 'fehler', text: meldungVon(e) });
    } finally {
      setLaeuft(false);
    }
  };
  const aufnehmen = async () => {
    if (!betrieb || !einladung || !geprueft) return;
    setLaeuft(true);
    setMeldung(undefined);
    try {
      const a = await geraetAufnehmen(betrieb, geprueft.text, {
        benutzer: einladung.benutzer,
        ...(einladung.ersetzt ? { ersetzt: einladung.ersetzt } : {}),
        bestaetigt: geprueft.pruefcode,
      });
      setAufgenommen(a.name);
      setEinladung(undefined);
      setGeprueft(undefined);
      setAntwortText('');
    } catch (e) {
      setMeldung({ art: 'fehler', text: meldungVon(e) });
    } finally {
      setLaeuft(false);
    }
  };
  const darfKoppeln = darf(benutzerName(), 'geraet-anlegen');
  return (
    <section style={kasten} aria-labelledby="koppeln-titel">
      <h4 id="koppeln-titel" style={{ margin: 0 }}>
        Weiteres Gerät koppeln
      </h4>
      {!darfKoppeln && (
        <p role="note" style={{ margin: 0 }}>
          Dafür fehlt Dir das Recht „Benutzer und Rechte verwalten“.
        </p>
      )}
      {!einladung && (
        <>
          <label style={{ display: 'grid', gap: 4 }}>
            Für den Benutzer
            <select
              style={eingabe}
              value={fuer}
              onChange={(e) => {
                setFuer(e.target.value);
                setErsetzt('');
              }}
            >
              {benutzer.map((u) => (
                <option key={u.kennung} value={u.kennung}>
                  {u.name} ({u.kennung})
                </option>
              ))}
            </select>
          </label>
          {ersatzKandidaten.length > 0 && (
            <label style={{ display: 'grid', gap: 4 }}>
              Ersetzt das gesperrte Gerät (Entsperren = neues Gerät)
              <select style={eingabe} value={ersetzt} onChange={(e) => setErsetzt(e.target.value)}>
                <option value="">— ein weiteres Gerät, kein Ersatz —</option>
                {ersatzKandidaten.map((g) => (
                  <option key={g.kennung} value={g.kennung}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div>
            <button
              type="button"
              style={knopf}
              disabled={laeuft || fuer === '' || !darfKoppeln}
              onClick={() => void anbieten()}
            >
              Einladung erstellen
            </button>
          </div>
        </>
      )}
      {einladung && (
        <div style={{ display: 'grid', gap: 8 }}>
          <p style={{ margin: 0 }}>
            Gib dem neuen Gerät den Text und <strong>getrennt davon</strong> (mündlich, auf Papier)
            diesen Code. Die Einladung gilt 7 Tage und einmal.
          </p>
          <p style={{ margin: 0, fontFamily: 'monospace', fontSize: 20 }} aria-label="Einmalcode">
            {einladung.code}
          </p>
          <UebergabeText titel="Kopplungstext" text={einladung.text} datei="bv-kopplung.json" />
          <label style={{ display: 'grid', gap: 4 }}>
            Antwort des neuen Geräts
            <textarea
              rows={4}
              value={antwortText}
              onChange={(e) => {
                setAntwortText(e.target.value);
                setGeprueft(undefined);
              }}
              style={{ ...eingabe, fontFamily: 'monospace', fontSize: 12 }}
            />
          </label>
          {!geprueft ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                style={knopf}
                disabled={laeuft || antwortText.trim() === ''}
                onClick={() => void pruefen()}
              >
                Antwort prüfen
              </button>
              <button
                type="button"
                style={knopf}
                onClick={() => {
                  setEinladung(undefined);
                  setGeprueft(undefined);
                }}
              >
                Abbrechen
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              <p style={{ margin: 0 }}>
                Noch nicht aufgenommen. Vergleicht diesen Prüfcode mit dem, den das neue Gerät „
                {geprueft.name}“ zeigt. Nur wenn <strong>jede Gruppe gleich</strong> ist, auf
                „Stimmt, Gerät aufnehmen“.
              </p>
              <p
                style={{ margin: 0, fontFamily: 'monospace', fontSize: 18 }}
                aria-label="Prüfcode der Antwort"
              >
                {pruefcodeAnzeige(geprueft.pruefcode)}
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  style={knopf}
                  disabled={laeuft}
                  onClick={() => void aufnehmen()}
                >
                  Stimmt, Gerät aufnehmen
                </button>
                <button
                  type="button"
                  style={knopf}
                  disabled={laeuft}
                  onClick={() => {
                    setGeprueft(undefined);
                    setAntwortText('');
                    setEinladung(undefined);
                    setMeldung({
                      art: 'fehler',
                      text: 'Nicht aufgenommen: Der Prüfcode weicht ab, die Antwort stammt nicht von diesem Gerät oder wurde unterwegs verändert. Erstellt eine neue Einladung und gebt die Antwort auf einem anderen Weg weiter.',
                    });
                  }}
                >
                  Stimmt nicht
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {aufgenommen !== undefined && (
        <p role="status" style={{ margin: 0, padding: 8, borderRadius: 6, background: '#dafbe1' }}>
          „{aufgenommen}“ ist aufgenommen.
        </p>
      )}
      <MeldungZeile m={meldung} />
    </section>
  );
}

const STATUSTEXT = { aktiv: 'in Ordnung', gesperrt: 'gesperrt', unbekannt: 'unbekannt' } as const;

/** A freshly coupled device: the answer for the inviting device, until that device has entered this one. */
function BeitrittsAntwortKarte() {
  const { betrieb, zustand } = useAbgleich();
  const [a, setA] = useState<{ antwort: string; pruefcode: string; start?: string }>();
  const [ladeFehler, setLadeFehler] = useState<string>();
  const aufgenommen = zustand?.aufgenommen;
  useEffect(() => {
    if (!betrieb || aufgenommen) return;
    let weg = false;
    void betrieb.beitrittsAntwort().then(
      (x) => !weg && setA(x),
      (e: unknown) => !weg && setLadeFehler(ladefehler('Die Antwort für das einladende Gerät', e)),
    );
    return () => {
      weg = true;
    };
  }, [betrieb, aufgenommen]);
  if (aufgenommen) return null;
  if (!a) return <MeldungZeile m={ladeFehler ? { art: 'fehler', text: ladeFehler } : undefined} />;
  return (
    <section style={kasten} aria-labelledby="antwort-titel">
      <h4 id="antwort-titel" style={{ margin: 0 }}>
        Mit Verein verbunden
      </h4>
      <p style={{ margin: 0 }}>
        Gib diese Antwort an das einladende Gerät. Dort wird sie eingelesen und dieses Gerät in den
        Verein aufgenommen, aber erst, wenn ihr beide diesen Prüfcode verglichen habt: Das
        einladende Gerät zeigt nach „Antwort prüfen“ seinen. Weicht er ab, nicht aufnehmen lassen.
      </p>
      <p style={{ margin: 0, fontFamily: 'monospace', fontSize: 18 }} aria-label="Prüfcode">
        {pruefcodeAnzeige(a.pruefcode)}
      </p>
      <UebergabeText
        titel="Antwort für das einladende Gerät"
        text={a.antwort}
        datei="bv-antwort.json"
      />
      {a.start !== undefined && (
        <p style={{ margin: 0, color: '#57606a' }}>
          {a.start === 'vollstand'
            ? 'Der Bestand wurde von einem bestätigten Vollstand geladen; der Rest kommt beim Abgleich.'
            : 'Der Bestand kommt beim Abgleich (das ganze Protokoll wird nachgespielt; das kann einen Moment dauern).'}
        </p>
      )}
      <p style={{ margin: 0, color: '#57606a' }}>
        Sobald das einladende Gerät dieses aufgenommen hat und hier abgeglichen wurde, verschwindet
        diese Karte.
      </p>
    </section>
  );
}

/**
 * The club key's epochs (key change after a block, `abgleich-verdrahtung.md` § 19): which epoch this device
 * seals with, whether a blocked device may still know the newest key, and the key change by hand.
 */
function Vereinsschluessel() {
  const { betrieb, zustand } = useAbgleich();
  const [stand, setStand] = useState<SchluesselStand>();
  const [meldung, setMeldung] = useState<Meldung>();
  const [laeuft, setLaeuft] = useState(false);
  const [takt, setTakt] = useState(0);
  const [ladeFehler, setLadeFehler] = useState<string>();
  useEffect(() => {
    let weg = false;
    const m = betrieb?.maschine();
    void m?.schluesselStand().then(
      (s) => {
        if (weg) return;
        setStand(s);
        setLadeFehler(undefined);
      },
      (e: unknown) => !weg && setLadeFehler(ladefehler('Der Stand des Vereinsschlüssels', e)),
    );
    const ab = abgleichBeobachten(() => setTakt((x) => x + 1));
    return () => {
      weg = true;
      ab();
    };
  }, [betrieb, zustand?.letzterErfolg, takt]);
  const m = betrieb?.maschine();
  if (!m) return null;
  if (!stand)
    return <MeldungZeile m={ladeFehler ? { art: 'fehler', text: ladeFehler } : undefined} />;
  const wechseln = async () => {
    if (
      !window.confirm(
        'Den Vereinsschlüssel jetzt wechseln? Jedes zugelassene Gerät bekommt den neuen Schlüssel in einem eigenen Umschlag, gesperrte Geräte nicht.',
      )
    )
      return;
    setLaeuft(true);
    try {
      const n = await m.schluesselWechseln({ immer: true });
      void betrieb?.anstossen();
      setMeldung({
        art: 'ok',
        text: `Neuer Vereinsschlüssel (Epoche ${n ?? '?'}) angelegt; er gilt, sobald der Abgleich ihn bestätigt.`,
      });
    } catch (e) {
      setMeldung({ art: 'fehler', text: meldungVon(e) });
    } finally {
      setLaeuft(false);
    }
  };
  return (
    <section style={kasten} aria-labelledby="schluessel-titel" data-testid="vereinsschluessel">
      <h4 id="schluessel-titel" style={{ margin: 0 }}>
        Vereinsschlüssel
      </h4>
      <p style={{ margin: 0 }} data-testid="schluessel-epoche">
        {stand.neueste === 0
          ? 'Schlüssel der Gründung (Epoche 0), noch nie gewechselt.'
          : `Epoche ${stand.neueste}${stand.eigene === stand.neueste ? ' · dieses Gerät verschlüsselt damit' : ` · dieses Gerät hat erst Epoche ${stand.eigene}`}.`}
      </p>
      {stand.wechselNoetig && (
        <p role="alert" style={{ margin: 0 }} data-testid="schluessel-warnung">
          Ein gesperrtes Gerät kennt noch den neuesten Schlüssel. Der Wechsel geschieht beim
          nächsten Abgleich eines Geräts mit dem Recht „Geräte“
          {stand.darf ? ' (dieses Gerät)' : ''}.
        </p>
      )}
      {stand.ohneUmschlag > 0 && (
        <p role="status" style={{ margin: 0 }}>
          {stand.ohneUmschlag === 1
            ? 'Ein zugelassenes Gerät hat'
            : `${stand.ohneUmschlag} zugelassene Geräte haben`}{' '}
          den neuesten Schlüssel noch nicht; er wird beim nächsten Abgleich nachgereicht.
        </p>
      )}
      <small style={{ color: '#57606a' }}>
        Nach jeder Sperre eines Geräts oder Benutzers wird der Schlüssel gewechselt: neue Änderungen
        kann ein gesperrtes Gerät dann auch mit einer Kopie der Serverdaten nicht mehr lesen. Ältere
        bleiben für die zugelassenen Geräte lesbar.
      </small>
      <div>
        <button
          type="button"
          style={knopf}
          disabled={!stand.darf || laeuft}
          onClick={() => void wechseln()}
        >
          Vereinsschlüssel jetzt wechseln
        </button>
      </div>
      <MeldungZeile m={meldung} />
    </section>
  );
}

/** The device is part of the club: status, the device list from the stock, blocking, coupling. */
export function VereinGeraete() {
  const { betrieb, zustand } = useAbgleich();
  const { stand } = useBestand();
  const [meldung, setMeldung] = useState<Meldung>();
  const [kontakt, setKontakt] = useState<number>();
  const [kontakte, setKontakte] = useState<ReadonlyMap<string, number>>(new Map());
  const [, setTakt] = useState(0);
  const [jetztMs, setJetztMs] = useState(() => Date.now());
  useEffect(() => {
    let weg = false;
    const fehler = (was: string) => (e: unknown) =>
      !weg && setMeldung({ art: 'fehler', text: ladefehler(was, e) });
    void betrieb
      ?.kontakt()
      .then((k) => !weg && setKontakt(k), fehler('Der letzte Kontakt zum Server'));
    void betrieb
      ?.serverKontakte()
      .then((k) => !weg && setKontakte(k), fehler('Die Kontakte der Geräte am Server'));
    const ab = abgleichBeobachten(() => setTakt((x) => x + 1));
    const uhr = setInterval(() => setJetztMs(Date.now()), 30_000);
    return () => {
      weg = true;
      ab();
      clearInterval(uhr);
    };
  }, [betrieb, zustand?.letzterErfolg]);
  if (!betrieb || !zustand || !stand) return null;
  const bestand = stand.abbildung.bestand;
  const zeilen = vereinsGeraete(bestand, zustand.geraet, heute());
  const z = statusZeile(zustand, jetztMs);

  const sperren = async (kennung: string, name: string) => {
    if (
      !window.confirm(
        `Gerät „${name}“ sperren? Es löscht beim nächsten Kontakt zum Server seine Daten und kann nicht wieder freigeschaltet werden (nur durch ein neues Gerät).`,
      )
    )
      return;
    try {
      setMeldung(geraetSperrenMeldung(name, await geraetSperrenAktion(betrieb, kennung)));
    } catch (e) {
      setMeldung({ art: 'fehler', text: meldungVon(e) });
    }
  };
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <BeitrittsAntwortKarte />
      <section style={kasten} aria-labelledby="abgleich-titel">
        <h4 id="abgleich-titel" style={{ margin: 0 }}>
          Abgleich mit dem Verein
        </h4>
        <p style={{ margin: 0 }} data-testid="abgleich-status">
          {z.kurz}
        </p>
        {z.lang !== '' && (
          <p role={z.stufe === 'fehler' ? 'alert' : 'status'} style={{ margin: 0 }}>
            {z.lang}
          </p>
        )}
        <small style={{ color: '#57606a' }}>
          Dieses Gerät: {zeilen.find((g) => g.eigenes)?.name ?? '–'} · letzter Kontakt zum Server:{' '}
          {kontakt === undefined ? 'noch nie' : vorZeit(jetztMs, kontakt)}
        </small>
        <div>
          <button
            type="button"
            style={knopf}
            disabled={zustand.laeuft}
            onClick={() => void betrieb.anstossen()}
          >
            Jetzt abgleichen
          </button>
        </div>
      </section>
      <MeldungZeile m={meldung} />
      {/* UI-24: the list, the status, „Jetzt abgleichen“ and the answer to copy stay usable read-only */}
      <Schreibschutz>
        <Vereinsschluessel />
      </Schreibschutz>
      <div style={{ overflowX: 'auto' }}>
        <table
          style={{ borderCollapse: 'collapse', width: '100%' }}
          aria-label="Geräte des Vereins"
        >
          <thead>
            <tr style={{ textAlign: 'left' }}>
              {['Gerät', 'Benutzer', 'Letzte Änderung', 'Letzter Kontakt', 'Stand', ''].map((h) => (
                <th key={h} style={{ padding: 6 }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {zeilen.map((g) => (
              <tr
                key={g.kennung}
                style={{ background: g.status === 'gesperrt' ? '#ffebe9' : 'transparent' }}
              >
                <td style={{ padding: 6 }}>
                  {g.name}
                  {g.eigenes ? ' (dieses Gerät)' : ''}
                  <br />
                  <small style={{ color: '#57606a' }}>
                    {g.kennung.slice(0, 8)}
                    {g.ersetzt ? ' · ersetzt ein gesperrtes Gerät' : ''}
                    {g.ersetztDurch ? ' · ersetzt' : ''}
                  </small>
                </td>
                <td style={{ padding: 6 }}>{g.benutzerName || '–'}</td>
                <td style={{ padding: 6 }}>{zeitAnzeige(g.letzteAenderung)}</td>
                <td style={{ padding: 6 }}>
                  {g.eigenes
                    ? kontakt === undefined
                      ? 'noch nie'
                      : vorZeit(jetztMs, kontakt)
                    : kontakte.has(g.kennung)
                      ? vorZeit(jetztMs, kontakte.get(g.kennung) ?? 0)
                      : '–'}
                </td>
                <td style={{ padding: 6 }}>{STATUSTEXT[g.status]}</td>
                <td style={{ padding: 6 }}>
                  {g.status === 'aktiv' && !g.eigenes && (
                    <Schreibschutz>
                      <button
                        type="button"
                        style={knopf}
                        disabled={!darf(benutzerName(), 'geraet-sperren', g.kennung)}
                        onClick={() => void sperren(g.kennung, g.name)}
                      >
                        Sperren
                      </button>
                    </Schreibschutz>
                  )}
                  {g.status === 'gesperrt' && g.ersetztDurch === undefined && (
                    <small>Entsperren: unten ein Gerät koppeln, das dieses ersetzt.</small>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Schreibschutz>
        <Koppeln />
      </Schreibschutz>
    </div>
  );
}
