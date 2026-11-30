import { useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  EINHEITEN,
  centDeutsch,
  ciiXmlErzeugen,
  kaeuferUebernehmen,
  leeresFormular,
  leerePosition,
  rechnungAusFormular,
  rechnungPdfErzeugen,
  satzText,
  summenBerechnen,
} from 'e-rechnung-schreiber';
import type { Formular, PositionFormular } from 'e-rechnung-schreiber';
import {
  kaeufervorschlag,
  personenZurAuswahl,
  vereinsdaten,
} from '../../logic/erechnung/vorbelegung';
import { heute } from '../../logic/zeit';
import { useBestand } from '../bestandKontext';
import { SpeicherHinweis } from '../SpeicherHinweis';

const eingabe: CSSProperties = {
  padding: 8,
  font: 'inherit',
  borderRadius: 6,
  border: '1px solid #d0d7de',
  minWidth: 0,
};
const gruppe: CSSProperties = {
  border: '1px solid #d0d7de',
  borderRadius: 8,
  padding: 10,
  display: 'grid',
  gap: 8,
};
const raster: CSSProperties = {
  display: 'grid',
  gap: 8,
  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
};

function Feld(props: {
  name: string;
  wert: string;
  onAendern: (neu: string) => void;
  typ?: string | undefined;
  fehler?: string | undefined;
  hinweis?: string | undefined;
}) {
  return (
    <label style={{ display: 'grid', gap: 2 }}>
      <span style={{ fontSize: 13, color: '#57606a' }}>{props.name}</span>
      <input
        type={props.typ ?? 'text'}
        value={props.wert}
        onChange={(e) => props.onAendern(e.target.value)}
        aria-invalid={props.fehler ? true : undefined}
        style={{ ...eingabe, borderColor: props.fehler ? '#cf222e' : '#d0d7de' }}
      />
      {props.hinweis && <span style={{ fontSize: 12, color: '#57606a' }}>{props.hinweis}</span>}
      {props.fehler && (
        <span role="alert" style={{ fontSize: 12, color: '#cf222e' }}>
          {props.fehler}
        </span>
      )}
    </label>
  );
}

function Gruppe(props: { titel: string; children: ReactNode }) {
  return (
    <fieldset style={gruppe}>
      <legend style={{ fontWeight: 600, padding: '0 6px' }}>{props.titel}</legend>
      {props.children}
    </fieldset>
  );
}

/** Starts a browser download of the bytes (no network). */
function laden(name: string, bytes: Uint8Array | string, mime: string): void {
  const blob = new Blob([typeof bytes === 'string' ? bytes : new Uint8Array(bytes)], {
    type: mime,
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const dateiname = (nummer: string, endung: string) =>
  `Rechnung_${nummer.replace(/[^A-Za-z0-9._-]+/g, '_')}.${endung}`;

/** Page „Rechnung“: writes a ZUGFeRD / Factur-X invoice (profile EN 16931) as XML and as PDF. */
export function Rechnung() {
  const { stand, fehler, beispiel } = useBestand();
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand) return <p>Lade …</p>;
  return <RechnungFormular key={beispiel ? 'beispiel' : 'bestand'} />;
}

function RechnungFormular() {
  const { stand } = useBestand();
  const bestand = stand?.abbildung.bestand;
  const tag = heute();
  const personen = useMemo(() => (bestand ? personenZurAuswahl(bestand, tag) : []), [bestand, tag]);
  const [f, setF] = useState<Formular>(() =>
    leeresFormular(tag, bestand ? vereinsdaten(bestand, tag) : undefined),
  );
  const [personId, setPersonId] = useState('');
  const [suche, setSuche] = useState('');
  const [meldung, setMeldung] = useState<string>();

  const setze = <K extends keyof Formular>(k: K, wert: Formular[K]) =>
    setF((alt) => ({ ...alt, [k]: wert }));
  const textFeld = (k: keyof Formular) => (neu: string) => setze(k, neu as never);
  const setzePosition = (i: number, teil: Partial<PositionFormular>) =>
    setF((alt) => ({
      ...alt,
      positionen: alt.positionen.map((p, n) => (n === i ? { ...p, ...teil } : p)),
    }));

  const umwandlung = useMemo(() => rechnungAusFormular(f), [f]);
  const summen = useMemo(
    () => (umwandlung.rechnung ? summenBerechnen(umwandlung.rechnung.positionen) : undefined),
    [umwandlung],
  );
  const fehlerZu = (feld: string) => umwandlung.fehler.find((x) => x.feld === feld)?.meldung;
  const sichtbar = personen.filter((p) =>
    p.anzeige.toLowerCase().includes(suche.trim().toLowerCase()),
  );

  const person = (id: string) => {
    setPersonId(id);
    const k = bestand && id ? kaeufervorschlag(bestand, id, tag) : undefined;
    if (k) setF((alt) => kaeuferUebernehmen(alt, k));
  };

  const erzeugen = (art: 'xml' | 'pdf') => {
    setMeldung(undefined);
    const r = umwandlung.rechnung;
    if (!r) return;
    try {
      if (art === 'xml') laden(dateiname(r.nummer, 'xml'), ciiXmlErzeugen(r), 'text/xml');
      else {
        const pdf = rechnungPdfErzeugen(r);
        laden(dateiname(r.nummer, 'pdf'), pdf.bytes, 'application/pdf');
        if (pdf.ersetzteZeichen.length > 0)
          setMeldung(
            `Im PDF erscheinen diese Zeichen als „?“ (die Standardschrift kennt sie nicht): ${pdf.ersetzteZeichen.join(' ')}. Die XML-Daten enthalten sie richtig.`,
          );
      }
    } catch (e) {
      setMeldung(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Rechnung schreiben</h2>
      <SpeicherHinweis />
      <p style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
        Technische Erzeugung, keine steuerliche Beratung. Ob eine Rechnung steuerlich richtig ist
        (Steuersatz, Befreiung, Pflichtangaben im Einzelfall), müssen Sie selbst oder Ihre
        Steuerberatung entscheiden. Erzeugt wird das Profil EN 16931 („COMFORT“) von ZUGFeRD /
        Factur-X; das ist eine E-Rechnung im Sinne des § 14 UStG.
      </p>

      <Gruppe titel="Rechnung">
        <div style={raster}>
          <Feld
            name="Rechnungsnummer"
            wert={f.nummer}
            onAendern={textFeld('nummer')}
            fehler={fehlerZu('nummer')}
          />
          <Feld
            name="Rechnungsdatum"
            typ="date"
            wert={f.datum}
            onAendern={textFeld('datum')}
            fehler={fehlerZu('datum')}
          />
          <Feld
            name="Fällig am"
            typ="date"
            wert={f.faelligAm}
            onAendern={textFeld('faelligAm')}
            fehler={fehlerZu('faelligAm')}
          />
        </div>
        <div style={raster}>
          <label style={{ display: 'grid', gap: 2 }}>
            <span style={{ fontSize: 13, color: '#57606a' }}>Leistung</span>
            <select
              value={f.leistungArt}
              onChange={(e) => setze('leistungArt', e.target.value as Formular['leistungArt'])}
              style={eingabe}
            >
              <option value="tag">an einem Tag</option>
              <option value="zeitraum">in einem Zeitraum</option>
            </select>
          </label>
          {f.leistungArt === 'tag' ? (
            <Feld
              name="Leistungsdatum"
              typ="date"
              wert={f.leistungTag}
              onAendern={textFeld('leistungTag')}
              fehler={fehlerZu('leistung.datum')}
            />
          ) : (
            <>
              <Feld
                name="Leistung von"
                typ="date"
                wert={f.leistungVon}
                onAendern={textFeld('leistungVon')}
                fehler={fehlerZu('leistung.von')}
              />
              <Feld
                name="Leistung bis"
                typ="date"
                wert={f.leistungBis}
                onAendern={textFeld('leistungBis')}
                fehler={fehlerZu('leistung.bis')}
              />
            </>
          )}
        </div>
      </Gruppe>

      <Gruppe titel="Verkäufer (der Verein)">
        <div style={raster}>
          <Feld
            name="Name"
            wert={f.vName}
            onAendern={textFeld('vName')}
            fehler={fehlerZu('verkaeufer.name')}
          />
          <Feld
            name="Straße und Hausnummer"
            wert={f.vStrasse}
            onAendern={textFeld('vStrasse')}
            fehler={fehlerZu('verkaeufer.anschrift.strasse')}
          />
          <Feld
            name="PLZ"
            wert={f.vPlz}
            onAendern={textFeld('vPlz')}
            fehler={fehlerZu('verkaeufer.anschrift.plz')}
          />
          <Feld
            name="Ort"
            wert={f.vOrt}
            onAendern={textFeld('vOrt')}
            fehler={fehlerZu('verkaeufer.anschrift.ort')}
          />
          <Feld
            name="Land (Kürzel)"
            wert={f.vLand}
            onAendern={textFeld('vLand')}
            fehler={fehlerZu('verkaeufer.anschrift.land')}
          />
          <Feld
            name="USt-IdNr."
            wert={f.vUstIdNr}
            onAendern={textFeld('vUstIdNr')}
            fehler={fehlerZu('verkaeufer.ustIdNr')}
            hinweis="USt-IdNr. oder Steuernummer ist Pflicht."
          />
          <Feld
            name="Steuernummer"
            wert={f.vSteuernummer}
            onAendern={textFeld('vSteuernummer')}
            fehler={fehlerZu('verkaeufer.steuernummer')}
          />
          <Feld
            name="Vereinsregisternummer"
            wert={f.vRegisternummer}
            onAendern={textFeld('vRegisternummer')}
          />
          <Feld name="E-Mail" wert={f.vEmail} onAendern={textFeld('vEmail')} />
          <Feld name="Telefon" wert={f.vTelefon} onAendern={textFeld('vTelefon')} />
          <Feld
            name="Ansprechpartner"
            wert={f.vAnsprechpartner}
            onAendern={textFeld('vAnsprechpartner')}
          />
        </div>
      </Gruppe>

      <Gruppe titel="Käufer">
        <div style={{ display: 'grid', gap: 6 }}>
          <input
            type="search"
            aria-label="Person suchen"
            placeholder="Person suchen: Name oder Nummer"
            value={suche}
            onChange={(e) => setSuche(e.target.value)}
            style={eingabe}
          />
          <select
            aria-label="Käufer aus einer Person wählen"
            value={personId}
            onChange={(e) => person(e.target.value)}
            style={eingabe}
          >
            <option value="">– Person wählen (füllt die Felder vor) –</option>
            {sichtbar.slice(0, 300).map((p) => (
              <option key={p.personId} value={p.personId}>
                {p.anzeige}
              </option>
            ))}
          </select>
          {sichtbar.length > 300 && (
            <span style={{ fontSize: 12, color: '#57606a' }}>
              Es werden die ersten 300 Treffer gezeigt – bitte weiter eingrenzen.
            </span>
          )}
        </div>
        <div style={raster}>
          <Feld
            name="Name"
            wert={f.kName}
            onAendern={textFeld('kName')}
            fehler={fehlerZu('kaeufer.name')}
          />
          <Feld
            name="Straße und Hausnummer"
            wert={f.kStrasse}
            onAendern={textFeld('kStrasse')}
            fehler={fehlerZu('kaeufer.anschrift.strasse')}
          />
          <Feld
            name="PLZ"
            wert={f.kPlz}
            onAendern={textFeld('kPlz')}
            fehler={fehlerZu('kaeufer.anschrift.plz')}
          />
          <Feld
            name="Ort"
            wert={f.kOrt}
            onAendern={textFeld('kOrt')}
            fehler={fehlerZu('kaeufer.anschrift.ort')}
          />
          <Feld
            name="Land (Kürzel)"
            wert={f.kLand}
            onAendern={textFeld('kLand')}
            fehler={fehlerZu('kaeufer.anschrift.land')}
          />
          <Feld
            name="USt-IdNr. (falls vorhanden)"
            wert={f.kUstIdNr}
            onAendern={textFeld('kUstIdNr')}
            fehler={fehlerZu('kaeufer.ustIdNr')}
          />
          <Feld name="E-Mail" wert={f.kEmail} onAendern={textFeld('kEmail')} />
          <Feld
            name="Ihre Referenz / Leitweg-ID"
            wert={f.kReferenz}
            onAendern={textFeld('kReferenz')}
          />
        </div>
      </Gruppe>

      <Gruppe titel="Positionen">
        {f.positionen.map((p, i) => (
          <div key={i} style={{ ...gruppe, background: '#f6f8fa' }}>
            <div style={raster}>
              <Feld
                name={`Position ${i + 1}: Bezeichnung`}
                wert={p.bezeichnung}
                onAendern={(v) => setzePosition(i, { bezeichnung: v })}
                fehler={fehlerZu(`positionen[${i}].bezeichnung`)}
              />
              <Feld
                name="Menge"
                wert={p.menge}
                onAendern={(v) => setzePosition(i, { menge: v })}
                fehler={fehlerZu(`positionen[${i}].menge`)}
              />
              <label style={{ display: 'grid', gap: 2 }}>
                <span style={{ fontSize: 13, color: '#57606a' }}>Einheit</span>
                <select
                  value={p.einheit}
                  onChange={(e) => setzePosition(i, { einheit: e.target.value })}
                  style={eingabe}
                >
                  {EINHEITEN.map((e) => (
                    <option key={e.code} value={e.code}>
                      {e.name} ({e.code})
                    </option>
                  ))}
                </select>
              </label>
              <Feld
                name="Einzelpreis netto (EUR)"
                wert={p.einzelpreis}
                onAendern={(v) => setzePosition(i, { einzelpreis: v })}
                fehler={fehlerZu(`positionen[${i}].einzelpreis`)}
              />
              <label style={{ display: 'grid', gap: 2 }}>
                <span style={{ fontSize: 13, color: '#57606a' }}>Umsatzsteuer</span>
                <select
                  value={p.kategorie}
                  onChange={(e) =>
                    setzePosition(i, { kategorie: e.target.value as PositionFormular['kategorie'] })
                  }
                  style={eingabe}
                >
                  <option value="S">steuerpflichtig (S)</option>
                  <option value="Z">Nullsatz (Z)</option>
                  <option value="E">steuerfrei / befreit (E)</option>
                  <option value="AE">Steuerschuld beim Empfänger (AE)</option>
                </select>
              </label>
              {p.kategorie === 'S' && (
                <Feld
                  name="Steuersatz in %"
                  wert={p.satz}
                  onAendern={(v) => setzePosition(i, { satz: v })}
                  fehler={fehlerZu(`positionen[${i}].steuersatz`)}
                />
              )}
            </div>
            {(p.kategorie === 'E' || p.kategorie === 'AE') && (
              <div style={raster}>
                <Feld
                  name="Befreiungsgrund (Pflicht, Text auf der Rechnung)"
                  wert={p.befreiungsgrund}
                  onAendern={(v) => setzePosition(i, { befreiungsgrund: v })}
                  fehler={fehlerZu(`positionen[${i}].befreiungsgrund`)}
                  hinweis="z. B. „Kein Umsatzsteuerausweis wegen Kleinunternehmerregelung (§ 19 UStG)“"
                />
                <Feld
                  name="Befreiungscode (optional, vatex-…)"
                  wert={p.befreiungscode}
                  onAendern={(v) => setzePosition(i, { befreiungscode: v })}
                  fehler={fehlerZu(`positionen[${i}].befreiungscode`)}
                />
              </div>
            )}
            {f.positionen.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setF((alt) => ({ ...alt, positionen: alt.positionen.filter((_, n) => n !== i) }))
                }
                style={{ justifySelf: 'start', padding: '6px 10px' }}
              >
                Diese Position aus dem Entwurf entfernen
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setF((alt) => ({ ...alt, positionen: [...alt.positionen, leerePosition()] }))
          }
          style={{ justifySelf: 'start', padding: '8px 12px' }}
        >
          + Position hinzufügen
        </button>
        {fehlerZu('positionen') && (
          <span role="alert" style={{ color: '#cf222e' }}>
            {fehlerZu('positionen')}
          </span>
        )}
      </Gruppe>

      <Gruppe titel="Zahlung">
        <label style={{ display: 'grid', gap: 2 }}>
          <span style={{ fontSize: 13, color: '#57606a' }}>Zahlungsart</span>
          <select
            value={f.zahlungsart}
            onChange={(e) => setze('zahlungsart', e.target.value as Formular['zahlungsart'])}
            style={eingabe}
          >
            <option value="ueberweisung">SEPA-Überweisung auf das Vereinskonto</option>
            <option value="lastschrift">SEPA-Lastschrift vom Konto des Käufers</option>
          </select>
        </label>
        {f.zahlungsart === 'ueberweisung' ? (
          <div style={raster}>
            <Feld
              name="IBAN des Vereins"
              wert={f.iban}
              onAendern={textFeld('iban')}
              fehler={fehlerZu('zahlung.konto.iban')}
            />
            <Feld
              name="BIC (optional)"
              wert={f.bic}
              onAendern={textFeld('bic')}
              fehler={fehlerZu('zahlung.konto.bic')}
            />
          </div>
        ) : (
          <div style={raster}>
            <Feld
              name="Gläubiger-ID des Vereins"
              wert={f.glaeubigerId}
              onAendern={textFeld('glaeubigerId')}
              fehler={fehlerZu('zahlung.glaeubigerId')}
            />
            <Feld
              name="Mandatsreferenz"
              wert={f.mandatsreferenz}
              onAendern={textFeld('mandatsreferenz')}
              fehler={fehlerZu('zahlung.mandatsreferenz')}
            />
            <Feld
              name="IBAN des Käufers"
              wert={f.kaeuferIban}
              onAendern={textFeld('kaeuferIban')}
              fehler={fehlerZu('zahlung.kaeuferIban')}
            />
          </div>
        )}
        <Feld
          name="Zahlungsbedingungen (leer = wird erzeugt)"
          wert={f.zahlungsbedingungen}
          onAendern={textFeld('zahlungsbedingungen')}
        />
        <label style={{ display: 'grid', gap: 2 }}>
          <span style={{ fontSize: 13, color: '#57606a' }}>
            Hinweis auf der Rechnung (optional)
          </span>
          <textarea
            value={f.hinweis}
            onChange={(e) => setze('hinweis', e.target.value)}
            rows={2}
            style={eingabe}
          />
        </label>
      </Gruppe>

      <Gruppe titel="Summen">
        {summen ? (
          <div style={{ display: 'grid', gap: 2 }} aria-label="Summen der Rechnung">
            <div>Summe netto: {centDeutsch(summen.nettoCent)} EUR</div>
            {summen.aufschluesselung.map((z) => (
              <div key={`${z.kategorie}${z.satzHundertstel}`}>
                Umsatzsteuer {satzText(z.satzHundertstel).replace('.', ',')} % ({z.kategorie}) auf{' '}
                {centDeutsch(z.grundCent)}: {centDeutsch(z.steuerCent)} EUR
              </div>
            ))}
            <div style={{ fontWeight: 600 }}>
              Rechnungsbetrag brutto: {centDeutsch(summen.bruttoCent)} EUR
            </div>
            <div style={{ fontWeight: 600 }}>
              Zahlbetrag: {centDeutsch(summen.zahlbetragCent)} EUR
            </div>
          </div>
        ) : (
          <span style={{ color: '#57606a' }}>
            Die Summen erscheinen, sobald alle Angaben vollständig sind.
          </span>
        )}
      </Gruppe>

      {umwandlung.fehler.length > 0 && (
        <div role="alert" style={{ padding: 8, background: '#ffebe9', borderRadius: 6 }}>
          <strong>Noch nicht vollständig ({umwandlung.fehler.length}):</strong>
          <ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>
            {umwandlung.fehler.map((x, i) => (
              <li key={i}>{x.meldung}</li>
            ))}
          </ul>
        </div>
      )}
      {meldung && (
        <p role="status" style={{ margin: 0, padding: 8, background: '#fff8c5', borderRadius: 6 }}>
          {meldung}
        </p>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          disabled={!umwandlung.rechnung}
          onClick={() => erzeugen('xml')}
          style={{ padding: '10px 14px' }}
        >
          XML laden
        </button>
        <button
          type="button"
          disabled={!umwandlung.rechnung}
          onClick={() => erzeugen('pdf')}
          style={{ padding: '10px 14px' }}
        >
          PDF laden
        </button>
      </div>
      <p style={{ margin: 0, color: '#57606a', fontSize: 13 }}>
        Das PDF ist ein gewöhnliches PDF mit der angehängten Datei „factur-x.xml“ (ZUGFeRD-Hybrid).
        Es ist <strong>nicht</strong> als PDF/A-3 erzeugt oder geprüft: Standardschrift, keine
        eingebetteten Schriften, kein Ausgabeprofil. Das Lesen der Rechnungsdaten aus dem Anhang
        geht trotzdem; eine PDF/A-Archivierung ist damit nicht belegt. Die automatischen Tests der
        App prüfen die erzeugte XML bei jeder Änderung gegen das Factur-X-Schema (1.09.2, EN 16931);
        diese Prüfung läuft nicht bei jedem Aufruf der App. Eine Prüfung auf alle Geschäftsregeln
        der Norm (Schematron) und die steuerliche Richtigkeit bleiben bei Ihnen.
      </p>
    </section>
  );
}
