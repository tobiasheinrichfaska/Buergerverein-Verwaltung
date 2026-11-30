'use strict';
// The summary of a run of the browser scenarios (`alle.cjs`). Exit codes of a scenario: 0 passed,
// 1 failed, 2 not runnable (no build, no Playwright, server not startable), 3 skipped (e.g. no php).
// A skipped scenario is reported as skipped, never counted as passed.

const UEBERSPRUNGEN = 3;

/** The word for a scenario's exit code. */
function ergebnisVon(status) {
  if (status === 0) return 'bestanden';
  if (status === 2) return 'nicht lauffähig';
  if (status === UEBERSPRUNGEN) return 'übersprungen';
  return 'FEHLGESCHLAGEN';
}

/** `[[datei, status], …]` → lines, the closing count line and the exit code of the whole run. */
function zusammenfassen(laeufe) {
  const zeilen = laeufe.map(([s, status]) => `  ${ergebnisVon(status).padEnd(16)} ${s}`);
  const zahl = (e) => laeufe.filter(([, status]) => ergebnisVon(status) === e).length;
  const bestanden = zahl('bestanden');
  const fehlgeschlagen = zahl('FEHLGESCHLAGEN');
  const nichtLauffaehig = zahl('nicht lauffähig');
  const uebersprungen = zahl('übersprungen');
  const summe =
    `${laeufe.length} Szenarien: ${bestanden} bestanden, ${fehlgeschlagen} fehlgeschlagen, ` +
    `${uebersprungen} übersprungen, ${nichtLauffaehig} nicht lauffähig`;
  return { zeilen, summe, exitCode: fehlgeschlagen + nichtLauffaehig === 0 ? 0 : 1 };
}

module.exports = { UEBERSPRUNGEN, ergebnisVon, zusammenfassen };
