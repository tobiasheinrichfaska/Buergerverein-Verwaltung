// A worker stand-in for Node: the worker's own code (`arbeiterStarten`) on the other end of a real
// MessageChannel, so every message is structured-cloned exactly as with a browser worker.
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { arbeiterStarten } from '../../../src/io/arbeiter/arbeiter';
import type { AnArbeiter, ArbeiterKanal, VonArbeiter } from '../../../src/io/arbeiter/protokoll';

export interface Zaehler {
  gestartet: number;
  beendet: number;
  /** Messages the main thread sent (type only). */
  gesendet: string[];
}

export function knotenArbeiter(z: Zaehler = { gestartet: 0, beendet: 0, gesendet: [] }) {
  const erzeugen = (): ArbeiterKanal => {
    z.gestartet++;
    const { port1, port2 } = new MessageChannel();
    const seite: MessagePort = port2;
    arbeiterStarten({
      post: (m: VonArbeiter) => seite.postMessage(m),
      hoeren: (f) => {
        seite.on('message', (m: AnArbeiter) => f(m));
      },
    });
    seite.unref();
    port1.unref();
    return {
      post: (m) => {
        z.gesendet.push(m.t);
        port1.postMessage(m);
      },
      hoeren: (f) => {
        port1.on('message', (m: VonArbeiter) => f(m));
      },
      beiFehler: () => undefined,
      beenden: () => {
        z.beendet++;
        port1.close();
        seite.close();
      },
    };
  };
  return { erzeugen, z };
}
