import { useEffect, useMemo, type ReactNode } from 'react';
import { BAUM, type SeitenId } from '../logic/navigation/baum';
import { darfPrueferSetzen } from '../logic/modell/bestand';
import { darfAktion } from '../logic/rechte/aktionen';
import { baumFiltern } from '../logic/rechte/baumFiltern';
import { darfSeiteLesen } from '../logic/rechte/rechte';
import { heute } from '../logic/zeit';
import { benutzerName } from './benutzerName';
import { statusKurz, useAbgleich } from './abgleichKontext';
import { SperrLeiste } from './SperrLeiste';
import { SperreAnbieter, useSperre } from './sperreKontext';
import { SeiteKontext, useSeitenRecht } from './rechteKontext';
import { useBestand } from './bestandKontext';
import { WheelNav } from 'rad-navi';
import { alsNavNode, RAD_TEXTE } from './radBaum';
import { BestandAnbieter } from './bestand';
import { Fehlerfang } from './Fehlerfang';
import { HilfeLeiste } from './hilfe/HilfeKnopf';
import { useHilfe, useHilfeOrt } from './hilfe/hilfeKontext';
import { FreigabeWarnung } from './FreigabeWarnung';
import { standText, useFreigabeAnzeige } from './freigabeStatus';
import { MitgliederReiter } from './seiten/MitgliederReiter';
import { Abgleich } from './seiten/Abgleich';
import { Ablegen } from './seiten/Ablegen';
import { Auswertungen } from './seiten/Auswertungen';
import { Dokumente } from './seiten/Dokumente';
import { EinstellungenReiter } from './seiten/EinstellungenReiter';
import { Hilfe } from './seiten/Hilfe';
import { Konfigurator } from './seiten/Konfigurator';
import { MahnReiter } from './seiten/MahnReiter';
import { MeineDaten } from './seiten/MeineDaten';
import { Vereinsdaten } from './seiten/Vereinsdaten';

import { Benutzer } from './seiten/Benutzer';
import { Beitraege } from './seiten/Beitraege';
import { Beitragsarten } from './seiten/Beitragsarten';
import { Dubletten } from './seiten/Dubletten';
import { Einzug } from './seiten/Einzug';
import { Mandate } from './seiten/Mandate';
import { Geburtstage } from './seiten/Geburtstage';
import { Geraete } from './seiten/Geraete';
import { MitgliedNeu } from './seiten/MitgliedNeu';
import { Pruefprotokoll } from './seiten/Pruefprotokoll';
import { Rechnung } from './seiten/Rechnung';
import { MitgliedOeffnenHuelle } from './seiten/MitgliedOeffnenHuelle';
import { RueckstaendeReiter } from './seiten/RueckstaendeReiter';
import { Sicherung } from './seiten/Sicherung';
import { ImportSeite } from 'bv-import-seite';
import { Vergleich } from './seiten/Vergleich';
import { Vorschlaege } from './seiten/Vorschlaege';

/** The pages built so far; every other page of the tree shows its placeholder. */
const SEITEN: Partial<Record<SeitenId, () => ReactNode>> = {
  import: () => <ImportSeite />,
  mitglieder: () => <MitgliederReiter />,
  laeufe: () => <MahnReiter />,
  personen: () => <MitgliedNeu />,
  dubletten: () => <Dubletten />,
  beitragsarten: () => <Beitragsarten />,
  beitraege: () => <Beitraege />,
  rechnung: () => <Rechnung />,
  rueckstaende: () => <RueckstaendeReiter />,
  // UI-18: both open members through the shell (only for users who may read „Mitglieder“)
  mandate: () => <MitgliedOeffnenHuelle liste={(o) => <Mandate onOeffnen={o} />} />,
  einzug: () => <MitgliedOeffnenHuelle liste={(o) => <Einzug onOeffnen={o} />} />,
  geburtstage: () => <Geburtstage />,
  pruefprotokoll: () => <Pruefprotokoll />,
  vergleich: () => <Vergleich />,
  abgleich: () => <Abgleich />,
  vorschlaege: () => <Vorschlaege />,
  geraete: () => <Geraete />,
  benutzer: () => <Benutzer />,
  ablegen: () => <Ablegen />,
  dokumente: () => <Dokumente />,
  auswertungen: () => <Auswertungen />,
  konfigurator: () => <Konfigurator />,
  vereinsdaten: () => <Vereinsdaten />,
  einstellungen: () => <EinstellungenReiter />,
  'meine-daten': () => <MeineDaten />,
  hilfe: () => <Hilfe />,
  sicherung: () => <Sicherung />,
};

/** The live build checks its release; the test area has no worker and no release duty. */
const LIVE = import.meta.env.MODE !== 'testbereich';

/** Says why a page cannot be changed when the user has only the read right for it. */
function RechteHinweis() {
  const r = useSeitenRecht();
  if (r.schreiben) return null;
  return (
    <p
      role="note"
      style={{ margin: '0 0 8px', padding: 8, background: '#fff8c5', borderRadius: 6 }}
    >
      Schreibgeschützt wegen Rechten: Du darfst diese Seite nur lesen.
    </p>
  );
}

/** Reports the page as the help's place and shows „Hilfe zu dieser Seite“ on top of it. */
function SeitenHilfe({ seite }: { seite: SeitenId }) {
  useHilfeOrt(seite, 0);
  return <HilfeLeiste />;
}

/** The wheels with only the pages the user may read; installs the rights rule behind `darf`. */
function AppInnen({ status: stand0 }: { status: string }) {
  const { stand } = useBestand();
  const { zustand } = useAbgleich();
  const { ansicht: sperre } = useSperre();
  const { oeffnen } = useHilfe();
  const status = [stand0, statusKurz(zustand), sperre.oberflaeche.kurz]
    .filter((x) => x !== '')
    .join(' · ');
  const b = stand?.abbildung.bestand;
  useEffect(() => {
    darfPrueferSetzen(
      b ? (u, aktion, objekt) => darfAktion(b, u, aktion, heute(), objekt) : undefined,
    );
    return () => darfPrueferSetzen(undefined);
  }, [b]);
  const baum = useMemo(
    () => (b ? baumFiltern(BAUM, (s) => darfSeiteLesen(b, benutzerName(), s, heute())) : BAUM),
    [b],
  );
  const bereiche = (baum.kinder ?? []).map((k) => k.id);
  // the wheels are rebuilt when the set of pages changes
  const schluessel =
    bereiche.join('|') + ':' + JSON.stringify(baum.kinder?.map((k) => k.kinder?.length));
  const start = bereiche.includes('mitglieder') ? 'mitglieder' : (bereiche[0] ?? 'mitglieder');
  return (
    <>
      <SperrLeiste />
      <WheelNav
        key={schluessel}
        tree={alsNavNode(baum)}
        startArea={start}
        pageFor={(seite) => {
          const seiteInhalt = SEITEN[seite as SeitenId]?.();
          if (seiteInhalt === undefined) return undefined;
          return (
            <SeiteKontext.Provider value={seite as SeitenId}>
              <SeitenHilfe seite={seite as SeitenId} />
              <RechteHinweis />
              <Fehlerfang>{seiteInhalt}</Fehlerfang>
            </SeiteKontext.Provider>
          );
        }}
        status={status}
        extraAction={{ label: 'Hilfe', onActivate: () => oeffnen({ art: 'inhalt' }) }}
        texts={RAD_TEXTE}
      />
    </>
  );
}

function Rad({ status }: { status: string }) {
  return (
    <BestandAnbieter>
      <AppInnen status={status} />
    </BestandAnbieter>
  );
}

/** The wheels with the red bar „nicht freigegebene Fassung“ and the line „Stand … · aktuell“. */
function RadMitFreigabe() {
  const { warnung, aktuell } = useFreigabeAnzeige(__APP_STAND__);
  return (
    <>
      <FreigabeWarnung warnung={warnung} />
      <Rad status={standText(__APP_STAND__, aktuell)} />
    </>
  );
}

export function App() {
  // the write lock service sits inside the sync (`AbgleichAnbieter` wraps `App` in `main.tsx`)
  return (
    <SperreAnbieter>
      {LIVE ? <RadMitFreigabe /> : <Rad status={`Version ${__APP_VERSION__}`} />}
    </SperreAnbieter>
  );
}
