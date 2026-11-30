// Entry of the worker bundle (`?worker&inline`): wires the worker's own message port to the tasks.
import { arbeiterStarten } from './arbeiter';
import type { AnArbeiter, VonArbeiter } from './protokoll';

const selbst = self as unknown as {
  postMessage(m: VonArbeiter): void;
  addEventListener(t: 'message', f: (e: MessageEvent<AnArbeiter>) => void): void;
};
arbeiterStarten({
  post: (m) => selbst.postMessage(m),
  hoeren: (f) => selbst.addEventListener('message', (e) => f(e.data)),
});
