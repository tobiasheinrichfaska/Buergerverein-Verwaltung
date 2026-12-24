import { useEffect, useMemo, useRef, useState } from 'react';
import {
  centAlsEuro,
  rueckstaende,
  rueckstaendeAlsCsv,
  type Rueckstand,
} from '../../logic/beitraege/rueckstaende';
import {
  auszugLesen,
  auszugText,
  rueckgabeText,
  ruecklaeufer,
  ruecklastschriftText,
  type Auszug,
  type AuszugZeile,
} from '../../logic/beitraege/kontoauszug';
import {
  eingabeFuer,
  eingabeSetzen,
  zeilenKennung,
  type Eingaben,
  type Zeileneingabe,
} from '../../logic/beitraege/auszugseingaben';
import {
  mitgliedschaftZuNummer,
  NEUESTE,
  stornierbareZahlungen,
} from '../../logic/beitraege/stornierbar';
import { betragEingabeLesen } from '../../logic/modell/betrag';
import {
  ruecklastschriftBuchen,
  ruecklastschriftZeile,
  type RueckAnsicht,
} from '../../logic/lastschrift/ruecklastschrift';
import {
  datumParsen,
  zahlungenZuordnen,
  zahlungErfassen,
  zahlungStornieren,
  type Zuordnung,
} from '../../logic/beitraege/zahlungen';
import { wertAm } from '../../logic/modell/eintraege';
import type { Bestand } from '../../logic/modell/typen';
import { heute, jetzt } from '../../logic/zeit';
import { useBestand } from '../bestandKontext';
import { darf } from '../../logic/modell/bestand';
import { benutzerName } from '../benutzerName';
import { abgleichMaschine, aktionAusfuehren } from '../../io/abgleich/aktion';
import { Schreibschutz } from '../Schreibschutz';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { eingabe, knopf } from '../stile';

const GERAET = 'dieses-geraet';
const euro = (cent: number) => `${centAlsEuro(cent).replace(/\B(?=(\d{3})+(?!\d),)/g, '.')} €`;
const datum = (t: string | null) =>
  t ? `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}` : '–';
const wer = () => ({ am: jetzt(), von: benutzerName(), geraet: GERAET });
/** Visible to screen readers only. */
const nurFuerSchirmleser = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;

/** A payment the user asked to reverse; the question is answered first. */
type StornoAnfrage = { readonly id: string; readonly betragCent: number; readonly datum: string };

/** Rückfrage vor dem Stornieren: alertdialog, Fokus auf „Ja“, Escape und „Abbrechen“ schließen. */
function StornoRueckfrage({
  anfrage,
  onBestaetigen,
  onAbbrechen,
}: {
  anfrage: StornoAnfrage;
  onBestaetigen: () => void;
  onAbbrechen: () => void;
}) {
  const jaRef = useRef<HTMLButtonElement>(null);
  const neinRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    jaRef.current?.focus();
  }, []);
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.35)',
        display: 'grid',
        placeItems: 'center',
        padding: 16,
        zIndex: 10,
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="storno-titel"
        aria-describedby="storno-text"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onAbbrechen();
          } else if (e.key === 'Tab') {
            // only two buttons: Tab moves between them and stays inside the dialog
            e.preventDefault();
            (document.activeElement === jaRef.current ? neinRef : jaRef).current?.focus();
          }
        }}
        style={{
          background: '#ffffff',
          color: '#1f2328',
          borderRadius: 10,
          padding: 16,
          maxWidth: 420,
          display: 'grid',
          gap: 12,
        }}
      >
        <h4 id="storno-titel" style={{ margin: 0, fontSize: 17 }}>
          Zahlung stornieren
        </h4>
        <p id="storno-text" style={{ margin: 0 }}>
          Zahlung von {euro(anfrage.betragCent)} vom {datum(anfrage.datum)} wirklich stornieren? Es
          wird eine Gegenbuchung angelegt, nichts wird gelöscht.
        </p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button ref={jaRef} type="button" style={knopf} onClick={onBestaetigen}>
            Ja, stornieren
          </button>
          <button ref={neinRef} type="button" style={knopf} onClick={onAbbrechen}>
            Abbrechen
          </button>
        </div>
      </div>
    </div>
  );
}

function csvLaden(inhalt: string, tag: string) {
  const blob = new Blob(['﻿', inhalt], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rueckstaende-${tag}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Sortierung = 'betrag' | 'alter' | 'nummer' | 'name';

type Art = 'fehler' | 'erfolg';
type MeldungText = { readonly text: string; readonly art: Art };
const fehler = (text: string): MeldungText => ({ text, art: 'fehler' });
const erfolg = (text: string): MeldungText => ({ text, art: 'erfolg' });

/** The membership number (as shown) of a membership id; empty if unknown. */
function nummerVon(b: Bestand, mitgliedschaftId: string | undefined, tag: string): string {
  const m = mitgliedschaftId ? b.objekte.get(mitgliedschaftId) : undefined;
  return m ? String(wertAm(m.felder.mitgliedsnummer, tag) ?? '') : '';
}

/** Errors (validation, refusals) are alerts in red; confirmations are status messages. */
function Meldung({ text, art }: { text: string | undefined; art: Art }) {
  if (!text) return null;
  return art === 'fehler' ? (
    <p
      role="alert"
      style={{ margin: 0, padding: 8, background: '#ffebe9', color: '#82071e', borderRadius: 6 }}
    >
      {text}
    </p>
  ) : (
    <p role="status" style={{ margin: 0, padding: 8, background: '#ddf4ff', borderRadius: 6 }}>
      {text}
    </p>
  );
}

function ZahlungErfassen({ b, tag }: { b: Bestand; tag: string }) {
  const { bestandSchreiben } = useBestand();
  const [nummer, setNummer] = useState('');
  const [tagText, setTagText] = useState(datum(tag));
  const [betrag, setBetrag] = useState('');
  const [zweck, setZweck] = useState('');
  const [meldung, setMeldung] = useState<MeldungText>();
  // true while a booking or a reversal runs: its button stays locked until it has ended
  const [beschaeftigt, setBeschaeftigt] = useState(false);

  const sperren = async (aktion: () => void | Promise<void>) => {
    if (beschaeftigt) return;
    setBeschaeftigt(true);
    try {
      await aktion();
    } finally {
      setBeschaeftigt(false);
    }
  };

  const buchen = async () => {
    if (!darf(benutzerName(), 'zahlung-buchen')) return setMeldung(fehler('Nicht erlaubt'));
    const mid = mitgliedschaftZuNummer(b, nummer, tag);
    const d = datumParsen(tagText);
    const gelesen = betragEingabeLesen(betrag, 'positiv');
    if (!mid)
      return setMeldung(fehler('Die Mitgliedsnummer gibt es nicht (oder nicht eindeutig).'));
    if (!d) return setMeldung(fehler('Das Datum ist kein echter Tag (TT.MM.JJJJ).'));
    if ('fehler' in gelesen) return setMeldung(fehler(gelesen.fehler));
    const { cent } = gelesen;
    try {
      const m = abgleichMaschine();
      if (m) {
        // with the sync: a transaction of its own (signed, shown at once, sent with the next round)
        await aktionAusfuehren(m, 'zahlung-erfassen', {
          mitgliedschaftId: mid,
          datum: d,
          betragCent: cent,
          text: zweck,
        });
      } else {
        const r = zahlungErfassen(
          b,
          () => crypto.randomUUID(),
          { mitgliedschaftId: mid, datum: d, betragCent: cent, text: zweck },
          wer(),
        );
        await bestandSchreiben(r.bestand);
      }
      setMeldung(erfolg(`Zahlung von ${euro(cent)} am ${datum(d)} gebucht.`));
      setBetrag('');
      setZweck('');
    } catch (e) {
      setMeldung(fehler(e instanceof Error ? e.message : String(e)));
    }
  };

  const [stornoNummer, setStornoNummer] = useState('');
  const letzte = stornierbareZahlungen(b, tag, stornoNummer);

  const stornieren = async (id: string) => {
    try {
      if (!darf(benutzerName(), 'zahlung-stornieren')) throw new Error('Nicht erlaubt');
      const m = abgleichMaschine();
      if (m) {
        // with the sync: a transaction with the key `storno:<booking>` — once per booking, on every device
        await aktionAusfuehren(m, 'zahlung-stornieren', { buchungId: id, datum: heute() });
      } else {
        const r = zahlungStornieren(b, () => crypto.randomUUID(), id, heute(), wer());
        await bestandSchreiben(r.bestand);
      }
      setMeldung(erfolg('Zahlung storniert (Gegenbuchung angelegt).'));
    } catch (e) {
      setMeldung(fehler(e instanceof Error ? e.message : String(e)));
    }
  };

  // the question's open state; the button that opened it gets the focus back when it closes
  const [storno, setStorno] = useState<StornoAnfrage>();
  const ausloeser = useRef<HTMLButtonElement | null>(null);
  const stornoAbbrechen = () => {
    setStorno(undefined);
    ausloeser.current?.focus();
    ausloeser.current = null;
  };
  const stornoBestaetigen = () => {
    const id = storno?.id;
    setStorno(undefined);
    ausloeser.current = null;
    if (id) void sperren(() => stornieren(id));
  };

  return (
    <section style={{ display: 'grid', gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 17 }}>Zahlung erfassen</h3>
      <Meldung text={meldung?.text} art={meldung?.art ?? 'erfolg'} />
      <Schreibschutz>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
          <label style={{ display: 'grid', gap: 2 }}>
            Mitgliedsnummer
            <input
              style={{ ...eingabe, width: 110 }}
              value={nummer}
              onChange={(e) => setNummer(e.target.value)}
            />
          </label>
          <label style={{ display: 'grid', gap: 2 }}>
            Datum
            <input
              style={{ ...eingabe, width: 110 }}
              value={tagText}
              onChange={(e) => setTagText(e.target.value)}
            />
          </label>
          <label style={{ display: 'grid', gap: 2 }}>
            Betrag (€)
            <input
              style={{ ...eingabe, width: 100 }}
              value={betrag}
              inputMode="decimal"
              onChange={(e) => setBetrag(e.target.value)}
            />
          </label>
          <label style={{ display: 'grid', gap: 2, flex: '1 1 160px' }}>
            Text
            <input style={eingabe} value={zweck} onChange={(e) => setZweck(e.target.value)} />
          </label>
          <button
            type="button"
            style={knopf}
            disabled={beschaeftigt}
            onClick={() => sperren(buchen)}
          >
            Buchen
          </button>
        </div>
        <div style={{ display: 'grid', gap: 4 }}>
          <label style={{ display: 'grid', gap: 2, justifySelf: 'start' }}>
            Zahlungen zur Mitgliedsnummer
            <input
              style={{ ...eingabe, width: 110 }}
              value={stornoNummer}
              onChange={(e) => setStornoNummer(e.target.value)}
            />
          </label>
          <div style={{ fontSize: 13, color: '#57606a' }}>
            {stornoNummer.trim() === ''
              ? `Die ${NEUESTE} neuesten in der App erfassten Zahlungen. Für ältere oder importierte Zahlungen die Mitgliedsnummer eingeben.`
              : letzte.length > 0
                ? 'Alle stornierbaren Zahlungen dieser Mitgliedschaft (neueste zuerst)'
                : 'Zu dieser Nummer gibt es keine stornierbare Zahlung.'}
          </div>
          {letzte.map((o) => {
            const nr = nummerVon(b, o.bezug.mitgliedschaftId, tag);
            return (
              <div
                key={o.id}
                style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}
              >
                <span>
                  {datum(String(wertAm(o.felder.datum, tag)))} ·{' '}
                  {euro(Number(wertAm(o.felder.betragCent, tag)))} ·{' '}
                  {String(wertAm(o.felder.text, tag) ?? '')}
                </span>
                <button
                  type="button"
                  style={knopf}
                  disabled={beschaeftigt}
                  aria-label={`Zahlung von Mitgliedsnummer ${nr} stornieren`}
                  onClick={(e) => {
                    ausloeser.current = e.currentTarget;
                    setStorno({
                      id: o.id,
                      betragCent: Number(wertAm(o.felder.betragCent, tag)),
                      datum: String(wertAm(o.felder.datum, tag)),
                    });
                  }}
                >
                  Stornieren
                </button>
              </div>
            );
          })}
        </div>
      </Schreibschutz>
      {storno && (
        <StornoRueckfrage
          anfrage={storno}
          onBestaetigen={stornoBestaetigen}
          onAbbrechen={stornoAbbrechen}
        />
      )}
    </section>
  );
}

const SICHER: Record<Zuordnung['sicherheit'], string> = {
  hoch: 'sicher',
  mittel: 'unsicher',
  keine: 'kein Treffer',
};
const GRUND: Record<string, string> = {
  lastschrift: 'Lastschrift-Referenz',
  mitgliedsnummer: 'Mitgliedsnummer',
  mandatsreferenz: 'Mandatsreferenz',
  iban: 'IBAN',
  name: 'Name',
};

/**
 * An outgoing row that is a returned debit of ours: what booking it does, the bank fee (from the statement
 * when it states one, else typed; never guessed) and the button. Without a sure match only the reason.
 */
function RuecklastschriftZeile({
  ansicht,
  n,
  gebuehr,
  onGebuehr,
  beschaeftigt,
  onBuchen,
}: {
  ansicht: RueckAnsicht;
  n: number;
  gebuehr: string | undefined;
  onGebuehr: (text: string) => void;
  beschaeftigt: boolean;
  onBuchen: (gebuehrCent: number) => void;
}) {
  const [fehlerText, setFehlerText] = useState<string>();
  if (!ansicht.suche.ok)
    return (
      <div style={{ fontSize: 13, color: '#9a6700' }}>
        Keine sichere Zuordnung: {ansicht.text} Es wird nichts gebucht.
      </div>
    );
  const text =
    gebuehr ?? (ansicht.gebuehrCent !== undefined ? centAlsEuro(ansicht.gebuehrCent) : '');
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <div style={{ fontSize: 13 }}>
        Sicher zugeordnet über die End-to-End-Referenz {ansicht.endeZuEndeId}. {ansicht.text}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'grid', gap: 2 }}>
          Bankgebühr (€)
          <input
            style={{ ...eingabe, width: 100 }}
            value={text}
            inputMode="decimal"
            aria-label={`Bankgebühr der Rücklastschrift in Zeile ${n}`}
            aria-invalid={fehlerText !== undefined}
            onChange={(e) => {
              setFehlerText(undefined);
              onGebuehr(e.target.value);
            }}
          />
        </label>
        <button
          type="button"
          style={knopf}
          disabled={beschaeftigt}
          onClick={() => {
            const gelesen = betragEingabeLesen(text, 'nichtNegativ');
            if ('fehler' in gelesen)
              return setFehlerText(
                text.trim() === ''
                  ? 'Bitte die Bankgebühr eintragen (0, wenn keine berechnet wurde).'
                  : gelesen.fehler,
              );
            onBuchen(gelesen.cent);
          }}
        >
          Rücklastschrift buchen
        </button>
      </div>
      {ansicht.gebuehrCent === undefined && (
        <div style={{ fontSize: 13, color: '#57606a' }}>
          Der Auszug nennt keine Gebühr: bitte den Betrag von der Bank eintragen.
        </div>
      )}
      {fehlerText && (
        <div role="alert" style={{ fontSize: 13, color: '#82071e' }}>
          {fehlerText}
        </div>
      )}
    </div>
  );
}

function KontoauszugEinlesen({ b, tag }: { b: Bestand; tag: string }) {
  const { bestandSchreiben } = useBestand();
  const [auszug, setAuszug] = useState<Auszug>();
  const [dateiname, setDateiname] = useState('');
  const [meldung, setMeldung] = useState<MeldungText>();
  // per row, by its statement key; a row whose payment looks booked already needs „trotzdem“
  const [eingaben, setEingaben] = useState<Eingaben>(new Map());
  // true while a booking runs: its button stays locked until it has ended
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const zuordnungen = useMemo(
    () => (auszug && auszug.fehler.length === 0 ? zahlungenZuordnen(b, auszug, tag) : []),
    [b, auszug, tag],
  );

  const sperren = async (aktion: () => void | Promise<void>) => {
    if (beschaeftigt) return;
    setBeschaeftigt(true);
    try {
      await aktion();
    } finally {
      setBeschaeftigt(false);
    }
  };

  const einlesen = async (datei: File | undefined) => {
    if (!datei) return;
    setEingaben(new Map());
    setMeldung(undefined);
    setDateiname(datei.name);
    try {
      // banks still deliver Windows-1252 CSV: decode strictly as UTF-8 first, then fall back
      setAuszug(auszugLesen(datei.name, auszugText(new Uint8Array(await datei.arrayBuffer()))));
    } catch {
      setAuszug(undefined);
      setMeldung(fehler('Die Datei ließ sich nicht lesen.'));
    }
  };

  const buchen = async (z: Zuordnung) => {
    if (!darf(benutzerName(), 'zahlung-buchen')) return setMeldung(fehler('Nicht erlaubt'));
    if (z.bereitsGebucht) return setMeldung(fehler(z.bereitsGebucht));
    const { nummer: eigene, gewaehlt } = eingabeFuer(eingaben, z);
    const mid =
      eigene.trim() !== ''
        ? mitgliedschaftZuNummer(b, eigene, tag)
        : (gewaehlt ?? z.vorschlag?.mitgliedschaftId);
    if (!mid)
      return setMeldung(
        fehler(`Zeile ${z.zeile.zeile}: keine Mitgliedschaft gewählt (oder Nummer unbekannt).`),
      );
    try {
      const neu = {
        mitgliedschaftId: mid,
        datum: z.zeile.datum,
        betragCent: z.zeile.betragCent,
        text: z.zeile.verwendungszweck,
        referenz: `${dateiname} Zeile ${z.zeile.zeile}`,
        auszug: z.schluessel,
        // the end-to-end id settles exactly the noted collection it belongs to
        ...(z.zeile.endToEndId ? { endeZuEndeId: z.zeile.endToEndId } : {}),
      };
      const m = abgleichMaschine();
      if (m) await aktionAusfuehren(m, 'zahlung-erfassen', neu);
      else {
        const r = zahlungErfassen(b, () => crypto.randomUUID(), neu, wer());
        await bestandSchreiben(r.bestand);
      }
      setEingaben((alt) => eingabeSetzen(alt, z, { gebucht: true }));
      setMeldung(erfolg(`Zeile ${z.zeile.zeile} gebucht.`));
    } catch (e) {
      setMeldung(fehler(e instanceof Error ? e.message : String(e)));
    }
  };

  const ruecklastschrift = async (z: Zuordnung, gebuehrCent: number) => {
    if (!darf(benutzerName(), 'ruecklastschrift-buchen'))
      return setMeldung(fehler('Nicht erlaubt'));
    const zeile: AuszugZeile = z.zeile;
    const r = {
      endeZuEndeId: zeile.endToEndId ?? '',
      datum: zeile.datum,
      gebuehrCent,
      ...(zeile.rueckgrund ? { grund: zeile.rueckgrund } : {}),
    };
    try {
      const m = abgleichMaschine();
      if (m) await aktionAusfuehren(m, 'ruecklastschrift-buchen', r);
      else {
        const x = ruecklastschriftBuchen(b, () => crypto.randomUUID(), r, wer());
        await bestandSchreiben(x.bestand);
      }
      setEingaben((alt) => eingabeSetzen(alt, z, { gebucht: true }));
      setMeldung(erfolg(`Zeile ${z.zeile.zeile}: Rücklastschrift gebucht.`));
    } catch (e) {
      setMeldung(fehler(e instanceof Error ? e.message : String(e)));
    }
  };

  return (
    <section style={{ display: 'grid', gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 17 }}>Kontoauszug einlesen</h3>
      <p style={{ margin: 0, color: '#57606a', fontSize: 13 }}>
        CSV-Datei der Bank (Spalten Buchungstag, Betrag, Verwendungszweck, Name, IBAN) oder
        Kontoauszug im Format camt.053 (XML). Es wird nichts automatisch gebucht: jede Zeile
        bestätigen Sie einzeln.
      </p>
      <input
        type="file"
        accept=".csv,.txt,.xml,text/csv,text/xml,application/xml"
        aria-label="Kontoauszug-Datei (CSV oder camt.053)"
        onChange={(e) => void einlesen(e.target.files?.[0])}
      />
      <Meldung text={meldung?.text} art={meldung?.art ?? 'erfolg'} />
      {auszug && auszug.fehler.length > 0 && (
        <div role="alert" style={{ padding: 8, background: '#ffebe9', borderRadius: 6 }}>
          Der Kontoauszug wurde nicht übernommen. Bitte die Datei prüfen:
          <ul style={{ margin: '4px 0 0' }}>
            {auszug.fehler.slice(0, 50).map((f) => (
              <li key={`${f.zeile}-${f.text}`}>
                Zeile {f.zeile}: {f.text}
              </li>
            ))}
          </ul>
          {auszug.fehler.length > 50 && <div>… und {auszug.fehler.length - 50} weitere.</div>}
        </div>
      )}
      {auszug && auszug.fehler.length === 0 && ruecklaeufer(auszug) > 0 && (
        <div role="status" style={{ padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Der Auszug enthält {ruecklaeufer(auszug)} Rücklastschrift(en). Sie sind unten markiert und
          werden nicht automatisch gebucht.
        </div>
      )}
      {zuordnungen.length > 0 && (
        <Schreibschutz>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
            {zuordnungen.map((z) => {
              const n = z.zeile.zeile;
              const eingabeZeile = eingabeFuer(eingaben, z);
              const fertig = eingabeZeile.gebucht;
              const setzen = (teil: Partial<Zeileneingabe>) =>
                setEingaben((alt) => eingabeSetzen(alt, z, teil));
              const eingang = z.zeile.betragCent > 0;
              const rueck = ruecklastschriftText(z.zeile);
              const rueckgabe = rueckgabeText(z.zeile);
              const rueckAnsicht = eingang ? undefined : ruecklastschriftZeile(b, z.zeile);
              return (
                <li
                  key={zeilenKennung(z)}
                  style={{
                    border: '1px solid #d0d7de',
                    borderRadius: 8,
                    padding: 10,
                    display: 'grid',
                    gap: 6,
                    opacity: fertig ? 0.6 : 1,
                  }}
                >
                  <div>
                    <strong>{euro(z.zeile.betragCent)}</strong> · {datum(z.zeile.datum)} · Zeile {n}
                  </div>
                  {rueck && (
                    <div
                      style={{
                        padding: '4px 8px',
                        background: '#ffebe9',
                        color: '#82071e',
                        borderRadius: 6,
                        fontWeight: 600,
                      }}
                    >
                      {rueck}: Die Lastschrift kam zurück. Bitte nicht als Zahlung buchen.
                    </div>
                  )}
                  {rueckgabe && (
                    <div style={{ fontSize: 13, color: '#9a6700', fontWeight: 600 }}>
                      {rueckgabe}: Eine Zahlung des Vereins kam zurück. Bitte vor dem Buchen prüfen.
                    </div>
                  )}
                  <div style={{ fontSize: 13 }}>
                    {z.zeile.name || '(ohne Name)'} ·{' '}
                    {z.zeile.verwendungszweck || '(ohne Verwendungszweck)'}
                  </div>
                  {eingang && (
                    <div style={{ fontSize: 13, color: '#57606a' }}>
                      {SICHER[z.sicherheit]}
                      {z.vorschlag &&
                        ` – Treffer: ${z.vorschlag.gruende.map((g) => GRUND[g]).join(', ')}`}
                      {z.hinweis && ` – ${z.hinweis}`}
                    </div>
                  )}
                  {rueckgabe && (
                    <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                      <input
                        type="checkbox"
                        checked={eingabeZeile.trotzdem}
                        onChange={(e) => setzen({ trotzdem: e.target.checked })}
                      />
                      Trotzdem als Zahlung buchen
                    </label>
                  )}
                  {z.bereitsGebucht && !fertig && (
                    <div role="alert" style={{ fontSize: 13, color: '#82071e', fontWeight: 600 }}>
                      {z.bereitsGebucht} Sie lässt sich nicht noch einmal buchen (erst die Zahlung
                      stornieren).
                    </div>
                  )}
                  {z.zaehlerHinweis && (
                    <div style={{ fontSize: 13, color: '#9a6700' }}>{z.zaehlerHinweis}</div>
                  )}
                  {!z.bereitsGebucht && z.schonGebucht && (
                    <div style={{ fontSize: 13, color: '#9a6700' }}>
                      Achtung:{' '}
                      {z.schonText ??
                        'eine gleiche Zahlung (Mitgliedschaft, Tag, Betrag) ist schon gebucht.'}
                      <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input
                          type="checkbox"
                          checked={eingabeZeile.trotzdem}
                          onChange={(e) => setzen({ trotzdem: e.target.checked })}
                        />
                        Trotzdem noch einmal buchen
                      </label>
                    </div>
                  )}
                  {!eingang && !rueckAnsicht && <div style={{ fontSize: 13 }}>{z.hinweis}</div>}
                  {rueckAnsicht && !fertig && (
                    <RuecklastschriftZeile
                      ansicht={rueckAnsicht}
                      n={n}
                      gebuehr={eingabeZeile.gebuehr}
                      onGebuehr={(t) => setzen({ gebuehr: t })}
                      beschaeftigt={beschaeftigt}
                      onBuchen={(cent) => sperren(() => ruecklastschrift(z, cent))}
                    />
                  )}
                  {eingang && !fertig && (
                    <div
                      style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}
                    >
                      {z.kandidaten.length > 0 && (
                        <select
                          style={eingabe}
                          aria-label={`Mitgliedschaft für Zeile ${n}`}
                          value={eingabeZeile.gewaehlt ?? z.vorschlag?.mitgliedschaftId ?? ''}
                          onChange={(e) => setzen({ gewaehlt: e.target.value })}
                        >
                          {z.kandidaten.map((k) => (
                            <option key={k.mitgliedschaftId} value={k.mitgliedschaftId}>
                              {k.nummer} {k.name} ({k.gruende.map((g) => GRUND[g]).join(', ')})
                            </option>
                          ))}
                        </select>
                      )}
                      <input
                        style={{ ...eingabe, width: 150 }}
                        placeholder="andere Mitgliedsnr."
                        aria-label={`Andere Mitgliedsnummer für Zeile ${n}`}
                        value={eingabeZeile.nummer}
                        onChange={(e) => setzen({ nummer: e.target.value })}
                      />
                      <button
                        type="button"
                        style={knopf}
                        disabled={
                          beschaeftigt ||
                          z.bereitsGebucht !== undefined ||
                          ((z.schonGebucht || rueckgabe !== undefined) && !eingabeZeile.trotzdem)
                        }
                        onClick={() => sperren(() => buchen(z))}
                      >
                        Als Zahlung buchen
                      </button>
                    </div>
                  )}
                  {fertig && <div style={{ fontSize: 13 }}>Gebucht.</div>}
                </li>
              );
            })}
          </ul>
        </Schreibschutz>
      )}
    </section>
  );
}

/**
 * Page „Beiträge › Rückstände“: who owes what (list, filters, sorting, CSV), booking a payment and
 * reading a bank statement. `onOeffnen(personId)` opens a member; the hosting page decides how.
 */
function RueckstaendeInnen({
  onOeffnen,
}: {
  onOeffnen?: ((personId: string) => void) | undefined;
}) {
  const { stand, beispiel, fehler: bestandFehler } = useBestand();
  const [nurAktive, setNurAktive] = useState(false);
  const [abBetrag, setAbBetrag] = useState('');
  const [aelter, setAelter] = useState('');
  const [sortierung, setSortierung] = useState<Sortierung>('betrag');
  const b = stand?.abbildung.bestand;
  const tag = heute();
  // an unclear „ab Betrag“ is shown, not silently ignored (R12-1)
  const abGelesen =
    abBetrag.trim() === '' ? undefined : betragEingabeLesen(abBetrag, 'nichtNegativ');
  const cent = abGelesen && 'cent' in abGelesen ? abGelesen.cent : undefined;
  const abFehler = abGelesen && 'fehler' in abGelesen ? abGelesen.fehler : undefined;
  const tage = /^\d+$/.test(aelter.trim()) ? Number(aelter) : undefined;
  const r = useMemo(
    () =>
      b
        ? rueckstaende(b, tag, {
            nurAktive,
            ...(cent !== undefined && cent > 0 ? { abBetragCent: cent } : {}),
            ...(tage !== undefined ? { aelterAlsTage: tage } : {}),
          })
        : undefined,
    [b, tag, nurAktive, cent, tage],
  );
  if (bestandFehler) return <p role="alert">Bestand nicht lesbar: {bestandFehler}</p>;
  if (!b || !r) return <p>Lade …</p>;

  const zeilen: Rueckstand[] = [...r.zeilen].sort((x, y) => {
    switch (sortierung) {
      case 'alter':
        return (y.alterTage ?? -1) - (x.alterTage ?? -1);
      case 'nummer':
        return x.nummer.localeCompare(y.nummer, 'de', { numeric: true });
      case 'name':
        return x.ansprechName.localeCompare(y.ansprechName, 'de');
      default:
        return y.offenCent - x.offenCent;
    }
  });

  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Rückstände</h2>
      <SpeicherHinweis />
      {beispiel && (
        <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          Beispielverein – Änderungen gelten nur, bis die Seite neu geladen wird.
        </p>
      )}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={nurAktive}
            onChange={(e) => setNurAktive(e.target.checked)}
          />
          nur aktive Mitglieder
        </label>
        <label style={{ display: 'grid', gap: 2 }}>
          ab Betrag (€)
          <input
            style={{ ...eingabe, width: 90 }}
            value={abBetrag}
            aria-invalid={abFehler !== undefined}
            onChange={(e) => setAbBetrag(e.target.value)}
          />
        </label>
        <label style={{ display: 'grid', gap: 2 }}>
          älter als (Tage)
          <input
            style={{ ...eingabe, width: 90 }}
            value={aelter}
            onChange={(e) => setAelter(e.target.value)}
          />
        </label>
        <label style={{ display: 'grid', gap: 2 }}>
          Sortierung
          <select
            style={eingabe}
            value={sortierung}
            onChange={(e) => setSortierung(e.target.value as Sortierung)}
          >
            <option value="betrag">Betrag</option>
            <option value="alter">Alter</option>
            <option value="nummer">Nummer</option>
            <option value="name">Name</option>
          </select>
        </label>
        <button
          type="button"
          style={knopf}
          onClick={() => csvLaden(rueckstaendeAlsCsv({ ...r, zeilen }), tag)}
        >
          CSV laden
        </button>
      </div>
      {abFehler && (
        <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
          „ab Betrag“ wird nicht angewandt: {abFehler}
        </p>
      )}
      <p style={{ margin: 0 }}>
        {zeilen.length} Mitgliedschaften mit offenem Betrag, zusammen{' '}
        <strong>{euro(r.summeCent)}</strong> (Stand {datum(tag)}).
      </p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <caption style={nurFuerSchirmleser}>Rückstände je Mitgliedschaft</caption>
          <thead>
            <tr style={{ textAlign: 'left' }}>
              <th scope="col">Nr.</th>
              <th scope="col">Ansprechperson</th>
              <th scope="col">Status</th>
              <th scope="col" style={{ textAlign: 'right' }}>
                Offen
              </th>
              <th scope="col">Älteste Forderung</th>
              <th scope="col" style={{ textAlign: 'right' }}>
                Alter
              </th>
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {zeilen.map((z) => (
              <tr key={z.mitgliedschaftId} style={{ borderTop: '1px solid #d0d7de' }}>
                <td>{z.nummer}</td>
                <td>{z.ansprechName || '–'}</td>
                <td>
                  {z.status === 'aktiv'
                    ? 'aktiv'
                    : `ausgetreten${z.austritt ? ` ${datum(z.austritt)}` : ''}`}
                </td>
                <td style={{ textAlign: 'right' }}>{euro(z.offenCent)}</td>
                <td>{datum(z.aeltesteForderung)}</td>
                <td style={{ textAlign: 'right' }}>
                  {z.alterTage === null ? '–' : `${z.alterTage} Tage`}
                </td>
                <td>
                  {onOeffnen && z.ansprechPersonId !== '' && (
                    <button
                      type="button"
                      style={knopf}
                      aria-label={`Mitglied ${z.nummer} öffnen`}
                      onClick={() => onOeffnen(z.ansprechPersonId)}
                    >
                      Mitglied öffnen
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ZahlungErfassen b={b} tag={tag} />
      <KontoauszugEinlesen b={b} tag={tag} />
    </section>
  );
}

export function Rueckstaende(props: { onOeffnen?: ((personId: string) => void) | undefined }) {
  return <RueckstaendeInnen {...props} />;
}
