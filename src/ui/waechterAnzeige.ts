/**
 * What the lock guard shows. A store that cannot be read gives no judgement; the page must then say so
 * instead of staying empty. Once judged, a later failed check keeps the last judgement.
 */
export function waechterAnzeige(
  geurteilt: boolean,
  fehler: string | undefined,
): 'urteil' | 'warten' | 'speicherfehler' {
  if (geurteilt) return 'urteil';
  return fehler === undefined ? 'warten' : 'speicherfehler';
}
