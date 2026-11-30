import { useMemo, useState } from 'react';
import {
  aenderungenExportieren,
  austauschLesen,
  austauschText,
  markeNach,
  paketAlsVorschlaegeEinspielen,
  type Austauschpaket,
  type EinspielErgebnis,
  type Marke,
} from '../../logic/abgleich/austausch';
import {
  austauschEntschluesseln,
  austauschVerschluesseln,
  istVerschluesselt,
} from '../../logic/abgleich/verschluesselung';
import { echtheitHinweis, echtheitPruefen, type Echtheit } from '../../logic/echtheit';
import { idbKasten } from '../../io/ablage';
import { eigenerSignierer } from '../../io/geraeteschluessel';
import { vertrauenHinzufuegen, vertrauteLaden } from '../../io/vertraute';
import { GeraeteCode } from './GeraeteCode';
import { textLesen, textSpeichern } from '../../io/austauschdatei';
import { heute, jetzt } from '../../logic/zeit';
import { useBestand } from '../bestandKontext';
import { schreibenMit } from '../aenderung';
import { SpeicherHinweis } from '../SpeicherHinweis';
import { benutzerName } from '../benutzerName';
import { erfolg, farbe, fehlerAus, rolle, type Meldung } from '../meldung';
import { darf } from '../../logic/modell/bestand';
import { RUECKFRAGE, bestaetigt } from '../rueckfragen';
import { NICHT_EINLESEN, NICHT_VERTRAUEN } from '../abgleichRechte';

const SCHLUESSEL_MARKE = 'bv-abgleich-marke';
const SCHLUESSEL_GERAET = 'bv-abgleich-geraet';
const eingabe = { padding: 8, font: 'inherit', borderRadius: 6, border: '1px solid #d0d7de' };
const knopf = {
  padding: '8px 14px',
  font: 'inherit',
  borderRadius: 8,
  border: '1px solid #d0d7de',
  background: '#f6f8fa',
  cursor: 'pointer',
} as const;

function gelesen(schluessel: string): string | undefined {
  try {
    return localStorage.getItem(schluessel) ?? undefined;
  } catch {
    return undefined;
  }
}
function merken(schluessel: string, wert: string) {
  try {
    localStorage.setItem(schluessel, wert);
  } catch {
    /* a convenience only */
  }
}
function vergessen(schluessel: string) {
  try {
    localStorage.removeItem(schluessel);
  } catch {
    /* a convenience only */
  }
}
function markeLesen(): Marke | undefined {
  const t = gelesen(SCHLUESSEL_MARKE);
  if (!t) return undefined;
  try {
    const m = JSON.parse(t) as Partial<Marke>;
    return typeof m.erfasstAm === 'string' && typeof m.id === 'string'
      ? { erfasstAm: m.erfasstAm, id: m.id }
      : undefined;
  } catch {
    return undefined;
  }
}

/** Page „Abgleich“: export this device's changes as a file; read a file from another device as proposals. */
export function Abgleich() {
  const { stand, bestandSchreiben, fehler, nurLesen } = useBestand();
  const [geraet, setGeraet] = useState(() => gelesen(SCHLUESSEL_GERAET) ?? 'geraet-1');
  const [nurNeue, setNurNeue] = useState(true);
  const [passExport, setPassExport] = useState('');
  const [passImport, setPassImport] = useState('');
  const [exportMeldung, setExportMeldung] = useState<Meldung>();
  const [importFehler, setImportFehler] = useState<string>();
  const [ergebnis, setErgebnis] = useState<EinspielErgebnis>();
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [tippt, setTippt] = useState('');
  const [rueckfrage, setRueckfrage] = useState<{ paket: Austauschpaket; echtheit: Echtheit }>();
  const [marke, setMarke] = useState<Marke | undefined>(() => markeLesen());
  const kasten = useMemo(() => idbKasten(), []);
  if (fehler) return <p role="alert">Bestand nicht lesbar: {fehler}</p>;
  if (!stand) return <p>Lade …</p>;
  const b = stand.abbildung.bestand;
  // UI-14: reading in writes proposals into the stock and may add a trusted device
  const darfEinlesen = darf(benutzerName(), 'abgleich-einlesen');

  const exportieren = async () => {
    if (!passExport && !bestaetigt(RUECKFRAGE.klartextExport())) return;
    setExportMeldung(undefined);
    setBeschaeftigt(true);
    try {
      const paket = await aenderungenExportieren(
        b,
        nurNeue ? markeLesen() : undefined,
        geraet.trim(),
        new Date().toISOString(),
        // an export is always signed
        await eigenerSignierer(kasten, geraet.trim()),
      );
      if (paket.aenderungen.length === 0) {
        setExportMeldung(erfolg('Keine neuen Änderungen zu exportieren.'));
        return;
      }
      const klar = austauschText(paket);
      const inhalt = passExport ? await austauschVerschluesseln(klar, passExport) : klar;
      textSpeichern(
        `abgleich-${geraet.trim()}-${jetzt().replace(/[:T]/g, '-')}${passExport ? '.verschluesselt' : ''}.json`,
        inhalt,
      );
      const m = markeNach(paket);
      if (m) {
        merken(SCHLUESSEL_MARKE, JSON.stringify(m));
        setMarke(m);
      }
      merken(SCHLUESSEL_GERAET, geraet.trim());
      setExportMeldung(
        erfolg(
          `${paket.aenderungen.length} Änderungen in ${paket.objekte.length} Objekten exportiert${passExport ? ' (verschlüsselt)' : ' (unverschlüsselt!)'}.`,
        ),
      );
    } catch (e) {
      setExportMeldung(fehlerAus(`Fehler: ${e instanceof Error ? e.message : String(e)}`));
    } finally {
      setBeschaeftigt(false);
    }
  };

  const einspielen = async (paket: Austauschpaket, echtheit: Echtheit) => {
    // computed on the latest stock at the moment of writing (decrypting took a while); with the sync the
    // builder runs inside the transaction, so its result is read after the write (NEU-C)
    const e = await schreibenMit(bestandSchreiben, (alt) => {
      const x = paketAlsVorschlaegeEinspielen(
        alt,
        paket,
        { am: jetzt(), von: benutzerName() },
        echtheitHinweis(echtheit),
      );
      return x.neu > 0 || x.objekteAngelegt > 0 ? x : { ...x, bestand: alt };
    });
    setErgebnis(e);
  };

  const einlesen = async (datei: File) => {
    if (!darfEinlesen) return setImportFehler(NICHT_EINLESEN);
    setErgebnis(undefined);
    setImportFehler(undefined);
    setRueckfrage(undefined);
    setTippt('');
    setBeschaeftigt(true);
    try {
      let t = await textLesen(datei);
      if (istVerschluesselt(t)) t = await austauschEntschluesseln(t, passImport);
      const paket = await austauschLesen(t);
      const echtheit = await echtheitPruefen(paket, await vertrauteLaden(kasten));
      if (echtheit.art === 'gefaelscht')
        throw new Error(
          `Datei abgelehnt: Fälschung erkannt. ${echtheit.grund ?? ''} Nichts wurde eingespielt.`,
        );
      if (echtheit.art === 'bestaetigt') await einspielen(paket, echtheit);
      else setRueckfrage({ paket, echtheit });
    } catch (e) {
      setImportFehler(e instanceof Error ? e.message : String(e));
    } finally {
      setBeschaeftigt(false);
    }
  };

  return (
    <section style={{ display: 'grid', gap: 14 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>Abgleich</h2>
      <SpeicherHinweis />
      <div style={{ display: 'grid', gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Änderungen exportieren (Datei)</h3>
        <label>
          Name dieses Geräts{' '}
          <input style={eingabe} value={geraet} onChange={(e) => setGeraet(e.target.value)} />
        </label>
        <label>
          Passphrase (mindestens 10 Zeichen; leer = unverschlüsselt){' '}
          <input
            type="password"
            style={eingabe}
            value={passExport}
            onChange={(e) => setPassExport(e.target.value)}
          />
        </label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={nurNeue} onChange={(e) => setNurNeue(e.target.checked)} />
          nur Änderungen seit dem letzten Export
        </label>
        <p style={{ margin: 0, fontSize: 13, color: '#57606a' }}>
          Gilt für alle Empfänger gemeinsam: Wer die letzte Datei nicht bekommen hat, braucht einen
          Export ohne Häkchen.
        </p>
        <button
          type="button"
          style={{ ...knopf, width: 'fit-content' }}
          disabled={beschaeftigt || geraet.trim() === ''}
          onClick={() => void exportieren()}
        >
          Änderungen exportieren (Datei)
        </button>
        {exportMeldung && (
          <p role={rolle(exportMeldung)} style={{ margin: 0, color: farbe(exportMeldung) }}>
            {exportMeldung.text}
          </p>
        )}
        {marke && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 13 }}>
              Marke steht jetzt auf {new Date(marke.erfasstAm).toLocaleString('de-DE')}.
            </span>
            <button
              type="button"
              style={knopf}
              disabled={beschaeftigt}
              onClick={() => {
                vergessen(SCHLUESSEL_MARKE);
                setMarke(undefined);
                setExportMeldung(
                  erfolg('Marke zurückgesetzt: Der nächste Export mit Häkchen nimmt alles.'),
                );
              }}
            >
              Marke zurücksetzen
            </button>
          </div>
        )}
      </div>
      <div style={{ display: 'grid', gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Datei einlesen</h3>
        <p style={{ margin: 0 }}>
          Die Änderungen der Datei werden als Vorschläge eingetragen; sie gelten erst, wenn sie
          unter „Vorschläge“ einzeln übernommen sind.
        </p>
        {!darfEinlesen && (
          <p role="note" style={{ margin: 0 }}>
            {NICHT_EINLESEN}
          </p>
        )}
        <label>
          Passphrase (falls verschlüsselt){' '}
          <input
            type="password"
            style={eingabe}
            value={passImport}
            onChange={(e) => setPassImport(e.target.value)}
          />
        </label>
        <label style={{ ...knopf, display: 'inline-block', width: 'fit-content' }}>
          Datei einlesen …
          <input
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            disabled={beschaeftigt || nurLesen || !darfEinlesen}
            onChange={(e) => {
              const d = e.target.files?.[0];
              e.target.value = '';
              if (d) void einlesen(d);
            }}
          />
        </label>
        {rueckfrage && (
          <div
            role="alertdialog"
            aria-label="Absender prüfen"
            style={{
              border: '1px solid #d0a000',
              borderRadius: 8,
              padding: 10,
              display: 'grid',
              gap: 8,
            }}
          >
            {rueckfrage.echtheit.art === 'unbekannt' ? (
              <>
                <p style={{ margin: 0 }}>
                  Die Datei nennt <strong>{rueckfrage.echtheit.name}</strong> als Absender. Dieses
                  Gerät kennen Sie noch nicht; der Name in der Datei beweist nichts. Lesen Sie den
                  Prüfcode am anderen Gerät ab (Abschnitt „Dieses Gerät“) und tippen Sie ihn ein:
                </p>
                <input
                  style={{ ...eingabe, fontFamily: 'monospace' }}
                  aria-label="Prüfcode, wie ihn das andere Gerät zeigt"
                  placeholder="xxxx xxxx xxxx xxxx xxxx xxxx xxxx xxxx"
                  value={tippt}
                  onChange={(e) => setTippt(e.target.value)}
                />
              </>
            ) : (
              <p style={{ margin: 0 }}>
                <strong>Absender nicht prüfbar.</strong> Die Datei trägt keine Signatur (ältere
                Fassung). Sie kann von jedem stammen. Trotzdem einspielen? Die Änderungen werden nur
                als Vorschläge eingetragen und als „nicht geprüft“ vermerkt.
              </p>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                style={knopf}
                disabled={
                  !darfEinlesen || (rueckfrage.echtheit.art === 'unbekannt' && tippt.trim() === '')
                }
                onClick={() => {
                  const r = rueckfrage;
                  const eingetippt = tippt;
                  setRueckfrage(undefined);
                  void (async () => {
                    try {
                      if (r.echtheit.art === 'unbekannt' && r.echtheit.absender) {
                        if (!darf(benutzerName(), 'geraet-vertrauen'))
                          throw new Error(NICHT_VERTRAUEN);
                        await vertrauenHinzufuegen(
                          kasten,
                          r.echtheit.absender,
                          eingetippt,
                          heute(),
                        );
                        await einspielen(
                          r.paket,
                          await echtheitPruefen(r.paket, await vertrauteLaden(kasten)),
                        );
                      } else await einspielen(r.paket, r.echtheit);
                    } catch (e) {
                      setImportFehler(e instanceof Error ? e.message : String(e));
                    }
                  })();
                }}
              >
                {rueckfrage.echtheit.art === 'unbekannt'
                  ? 'Vertrauen und einspielen'
                  : 'Trotzdem einspielen'}
              </button>
              <button type="button" style={knopf} onClick={() => setRueckfrage(undefined)}>
                Abbrechen
              </button>
            </div>
          </div>
        )}
        {importFehler && (
          <p role="alert" style={{ margin: 0, color: '#cf222e' }}>
            {importFehler}
          </p>
        )}
        {ergebnis && (
          <div role="status">
            <p style={{ margin: 0 }}>
              {ergebnis.neu} neue Vorschläge, {ergebnis.bekannt} schon bekannt,{' '}
              {ergebnis.abgelehnt.length} abgelehnt
              {ergebnis.objekteAngelegt > 0
                ? `, ${ergebnis.objekteAngelegt} Objekte neu angelegt`
                : ''}
              .
            </p>
            {ergebnis.abgelehnt.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {ergebnis.abgelehnt.map((a) => (
                  <li key={a.id}>
                    {a.id}: {a.grund}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <GeraeteCode kasten={kasten} name={geraet.trim()} />
    </section>
  );
}
