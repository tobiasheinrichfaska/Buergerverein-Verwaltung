// Makes the browser's worker from the inlined bundle (`?worker&inline`: a blob URL, no extra file, so the
// page stays ONE html file; the policy allows `worker-src blob:`).
import Einstieg from './einstieg?worker&inline';
import type { AnArbeiter, ArbeiterKanal, VonArbeiter } from './protokoll';

export function browserArbeiter(): ArbeiterKanal {
  const w = new Einstieg();
  return {
    post: (m: AnArbeiter) => w.postMessage(m),
    hoeren: (f: (m: VonArbeiter) => void) => w.addEventListener('message', (e) => f(e.data)),
    beiFehler: (f) =>
      w.addEventListener('error', (e) => f(e.message || 'Der Arbeiter ist ausgefallen.')),
    beenden: () => w.terminate(),
  };
}
