// The offline lock in words and days (owner decision 2026-11-21): the notice before it is taken, the choice of the
// duration and the reminders while it is held. Pure; times are the server's seconds.

/** Shown when the offline lock is asked for and in its status display (the club's wording, kept as is). */
export const OFFLINE_HINWEIS =
  'Für eine Offline-Bearbeitung sind 2 Tage vorgesehen. Ab 7 Tagen wird es ein Problem (alle anderen können so lange nicht schreiben). Nach 10 Tagen ohne Verbindung löscht dieses Gerät seine Daten, und Ihre Änderungen sind verloren.';

export const OFFLINE_VORSCHLAG_TAGE = 2;
export const OFFLINE_HOECHSTENS_TAGE = 7;
const TAG_S = 86_400;

/** The durations offered (days); the first is the proposal. */
export const OFFLINE_DAUERN: readonly number[] = [2, 1, 3, 4, 5, 6, 7];

export const dauerGueltig = (tage: number): boolean =>
  Number.isInteger(tage) && tage >= 1 && tage <= OFFLINE_HOECHSTENS_TAGE;

export const dauerText = (tage: number): string => (tage === 1 ? '1 Tag' : `${tage} Tage`);

/** The planned end for a lock taken now (server seconds). */
export function offlineBis(serverJetztSek: number, tage: number): number {
  if (!dauerGueltig(tage))
    throw new RangeError(`Die Dauer muss 1 bis ${OFFLINE_HOECHSTENS_TAGE} Tage betragen.`);
  return serverJetztSek + tage * TAG_S;
}

/** Whole days since the lock was taken. */
export const offlineTage = (seit: number, jetzt: number): number =>
  Math.max(0, Math.floor((jetzt - seit) / TAG_S));

/** How serious the time is: planned / longer than planned (day 2) / a problem (day 7) / the device is about to wipe (day 8) / lost (day 10). */
export type OfflineStufe = 'geplant' | 'laenger' | 'problem' | 'loeschung' | 'verloren';

export function offlineStufe(seit: number, jetzt: number): OfflineStufe {
  const t = offlineTage(seit, jetzt);
  if (t >= 10) return 'verloren';
  if (t >= 8) return 'loeschung';
  if (t >= 7) return 'problem';
  if (t >= OFFLINE_VORSCHLAG_TAGE) return 'laenger';
  return 'geplant';
}

/** Date and time of a server second for people („Fr., 21.11., 14:05“; only the time on the same day). */
export function zeitText(sekunden: number, bezug?: number, zone?: string): string {
  const d = new Date(sekunden * 1000);
  const opt = zone === undefined ? {} : { timeZone: zone };
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', ...opt });
  if (bezug !== undefined) {
    const tag = (x: Date) => x.toLocaleDateString('de-DE', { ...opt });
    if (tag(d) === tag(new Date(bezug * 1000))) return uhr;
  }
  const datum = d.toLocaleDateString('de-DE', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    ...opt,
  });
  return `${datum}, ${uhr}`;
}

/** The status line of one's own offline lock, with the reminder that fits the day. */
export function eigeneOfflineMeldung(
  seit: number,
  bis: number | null,
  jetzt: number,
  zone?: string,
): { readonly stufe: OfflineStufe; readonly text: string } {
  const stufe = offlineStufe(seit, jetzt);
  const t = offlineTage(seit, jetzt);
  const von = zeitText(seit, undefined, zone);
  const bisText = bis === null ? '' : `, geplant bis ${zeitText(bis, undefined, zone)}`;
  switch (stufe) {
    case 'geplant':
      return {
        stufe,
        text: `Du arbeitest offline (Offline-Sperre seit ${von}${bisText}). Deine Änderungen gehen erst bei „Offline-Sperre zurückgeben“ an den Verein.`,
      };
    case 'laenger':
      return {
        stufe,
        text: `Deine Offline-Sperre dauert länger als vorgesehen (seit ${von}, vorgesehen sind ${OFFLINE_VORSCHLAG_TAGE} Tage). Bitte bald zurückgeben.`,
      };
    case 'problem':
      return {
        stufe,
        text: `Seit ${t} Tagen offline: Es wird ein Problem – alle anderen können so lange nicht schreiben. Bitte jetzt mit dem Server verbinden und die Sperre zurückgeben.`,
      };
    case 'loeschung': {
      const rest = 10 - t;
      return {
        stufe,
        text: `Achtung: In ${rest === 1 ? '1 Tag' : `${rest} Tagen`} löscht sich dieses Gerät, wenn es keine Verbindung zum Server bekommt – nicht übertragene Änderungen sind dann verloren. Bitte sofort verbinden.`,
      };
    }
    case 'verloren':
      return {
        stufe,
        text: 'Seit 10 Tagen ohne Verbindung: Dieses Gerät löscht seine Daten, nicht übertragene Änderungen sind verloren.',
      };
  }
}

/** What others see of somebody's offline lock; past the planned end it is marked „überfällig“. */
export function fremdeOfflineMeldung(
  benutzer: string,
  seit: number,
  bis: number | null,
  jetzt: number,
  zone?: string,
): { readonly ueberfaellig: boolean; readonly text: string } {
  const von = zeitText(seit, undefined, zone);
  const ueberfaellig = bis !== null && jetzt > bis;
  const bisText = bis === null ? '' : ` bis ${zeitText(bis, undefined, zone)}`;
  return {
    ueberfaellig,
    text: `${benutzer} arbeitet offline seit ${von}${bisText}${ueberfaellig ? ' – überfällig' : ''}.`,
  };
}
