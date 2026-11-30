import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { BenutzerAnbieter } from './ui/benutzerKontext';
import { AbgleichAnbieter } from './ui/abgleichKontext';
import { NurAngemeldet } from './ui/seiten/Anmeldung';
import { SperrWaechter } from './ui/Sperre';
import { HilfeAnbieter } from './ui/hilfe/HilfeAnbieter';
// The test area build (shared test page) is only there where its module is (see vite.config.ts).
import { testbereichStarten } from 'bv-testbereich';
import { workerAnmelden } from './io/freigabe';
import { standardRechnerEinrichten } from './io/arbeiter/rechner';
import { browserArbeiter } from './io/arbeiter/erzeuger';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

const anwendung = (
  <StrictMode>
    {/* outermost: help works before login, on the lock pages, without rights and in read-only mode */}
    <HilfeAnbieter>
      <SperrWaechter>
        <BenutzerAnbieter>
          <NurAngemeldet>
            <AbgleichAnbieter>
              <App />
            </AbgleichAnbieter>
          </NurAngemeldet>
        </BenutzerAnbieter>
      </SperrWaechter>
    </HilfeAnbieter>
  </StrictMode>
);

// heavy sync steps run in a Web Worker (direct on the main thread where none can be had)
standardRechnerEinrichten(browserArbeiter);

if (import.meta.env.MODE === 'testbereich' && testbereichStarten) {
  testbereichStarten(root, anwendung);
} else {
  createRoot(root).render(anwendung);
  workerAnmelden(import.meta.env.MODE, import.meta.env.PROD);
}
