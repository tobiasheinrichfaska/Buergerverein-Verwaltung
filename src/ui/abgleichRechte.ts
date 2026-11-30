// UI-14: the page „Abgleich“ writes proposals into the stock and keeps the trusted devices; both need its
// write right (actions `abgleich-einlesen`, `geraet-vertrauen`). These are the lines shown without it.

export const NICHT_EINLESEN =
  'Du darfst auf der Seite „Abgleich“ nur lesen: Dateien einlesen geht nur mit dem Schreibrecht.';
export const NICHT_VERTRAUEN =
  'Du darfst keinem Gerät vertrauen: Das geht nur mit dem Schreibrecht der Seite „Abgleich“.';
