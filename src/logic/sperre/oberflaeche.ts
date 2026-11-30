// What the surface makes of the lock state (decision F′): may the user write, the notice for the bar, which
// buttons are offered. German texts; pure.
import { eigeneOfflineMeldung, fremdeOfflineMeldung, zeitText, type OfflineStufe } from './offline';
import { schreibenErlaubt, type SperreZustand } from './zustand';

export type Stufe = 'ok' | 'hinweis' | 'warnung' | 'fehler';

export interface Oberflaeche {
  /** The lock regime is on: bar and buttons show. */
  readonly aktiv: boolean;
  readonly schreibenErlaubt: boolean;
  /** Read-only mode: every field and button that changes the stock is disabled. */
  readonly nurLesen: boolean;
  readonly stufe: Stufe;
  /** The sentence for the bar. */
  readonly text: string;
  /** The short form for the top line of the wheels. */
  readonly kurz: string;
  readonly knoepfe: {
    /** „Schreiben“: take the online lock. */
    readonly schreiben: boolean;
    /** „Fertig“: hand the online lock back. */
    readonly fertig: boolean;
    /** „Sperre aufheben“ (somebody else's lock; needs write right on the server). */
    readonly aufheben: boolean;
    /** „Verstanden“: dismiss the notice about a lost or lifted lock. */
    readonly verstanden: boolean;
  };
}

const KEINE = { schreiben: false, fertig: false, aufheben: false, verstanden: false } as const;

const STUFE_VON: Record<OfflineStufe, Stufe> = {
  geplant: 'hinweis',
  laenger: 'hinweis',
  problem: 'warnung',
  loeschung: 'fehler',
  verloren: 'fehler',
};

/**
 * `jetzt`: the server's seconds now (for the offline reminders and the „überfällig“ of others);
 * `zone`: time zone for the clock times (tests).
 */
export function oberflaeche(z: SperreZustand, jetzt: number, zone?: string): Oberflaeche {
  const erlaubt = schreibenErlaubt(z);
  const basis = { aktiv: z.art !== 'inaktiv', schreibenErlaubt: erlaubt, nurLesen: !erlaubt };
  switch (z.art) {
    case 'inaktiv':
      return { ...basis, stufe: 'ok', text: '', kurz: '', knoepfe: KEINE };
    case 'unbekannt': {
      const text =
        z.grund === 'laedt'
          ? 'Lesemodus – die Schreibsperre wird geprüft …'
          : z.grund === 'netz'
            ? 'Lesemodus – keine Verbindung zum Vereinsserver. Zum Arbeiten ohne Verbindung vorher eine Offline-Sperre nehmen (Seite „Geräte“).'
            : 'Lesemodus – die Anmeldung am Vereinsserver ist abgelaufen. Bitte neu anmelden.';
      return {
        ...basis,
        stufe: z.grund === 'laedt' ? 'hinweis' : 'warnung',
        text,
        kurz: 'Lesemodus',
        knoepfe: KEINE,
      };
    }
    case 'frei':
      return {
        ...basis,
        stufe: 'hinweis',
        text: 'Lesemodus – gerade schreibt niemand. Mit „Schreiben“ kannst Du Änderungen vornehmen.',
        kurz: 'Lesemodus',
        knoepfe: { ...KEINE, schreiben: true },
      };
    case 'fremd-online':
      return {
        ...basis,
        stufe: 'hinweis',
        text: `Lesemodus – ${z.benutzer} schreibt gerade seit ${zeitText(z.seit, jetzt, zone)}.`,
        kurz: `Lesemodus · ${z.benutzer} schreibt`,
        knoepfe: { ...KEINE, aufheben: true },
      };
    case 'fremd-offline': {
      const m = fremdeOfflineMeldung(z.benutzer, z.seit, z.bis, jetzt, zone);
      return {
        ...basis,
        stufe: m.ueberfaellig ? 'warnung' : 'hinweis',
        text: `Lesemodus – ${m.text}`,
        kurz: `Lesemodus · ${z.benutzer} offline${m.ueberfaellig ? ' (überfällig)' : ''}`,
        knoepfe: { ...KEINE, aufheben: true },
      };
    }
    case 'meine-online':
      return {
        ...basis,
        stufe: z.ohneKontaktS >= 120 ? 'warnung' : 'ok',
        text:
          z.ohneKontaktS >= 120
            ? `Du schreibst seit ${zeitText(z.seit, jetzt, zone)} – aber der Server antwortet nicht. Deine Änderungen bleiben auf diesem Gerät und gehen hoch, sobald die Verbindung wieder da ist.`
            : `Du schreibst seit ${zeitText(z.seit, jetzt, zone)}. Wenn Du fertig bist: „Fertig“.`,
        kurz: 'Schreibsperre: Du',
        knoepfe: { ...KEINE, fertig: true },
      };
    case 'meine-offline': {
      const m = eigeneOfflineMeldung(z.seit, z.bis, jetzt, zone);
      return {
        ...basis,
        stufe: STUFE_VON[m.stufe],
        text: m.text,
        kurz: m.stufe === 'geplant' ? 'Offline-Sperre: Du' : 'Offline-Sperre: Du (zurückgeben!)',
        knoepfe: KEINE,
      };
    }
    case 'verloren':
      return {
        ...basis,
        stufe: 'fehler',
        text:
          (z.grund === 'andere'
            ? `Die Schreibsperre ist verloren: ${z.durch ?? 'jemand anderes'} schreibt jetzt.`
            : 'Die Schreibsperre ist abgelaufen.') +
          ' Deine Eingaben sind nicht verloren: sie bleiben als Entwurf auf diesem Gerät und gehen hoch, sobald Du wieder schreiben darfst.',
        kurz: 'Lesemodus · Sperre verloren',
        knoepfe: { ...KEINE, schreiben: true, verstanden: true },
      };
    case 'aufgehoben':
      return {
        ...basis,
        stufe: 'fehler',
        text: `${z.durch ?? 'Jemand'} hat Deine Offline-Sperre aufgehoben. Deine Änderungen sind nicht verloren: sie bleiben als Entwurf auf diesem Gerät. Sie werden nicht ohne Weiteres übernommen: ein Benutzer mit Schreibrecht entscheidet darüber.`,
        kurz: 'Lesemodus · Offline-Sperre aufgehoben',
        knoepfe: { ...KEINE, schreiben: true, verstanden: true },
      };
  }
}

/**
 * The question before somebody else's lock is lifted: it names the holder and how long the lock has stood
 * (for an offline lock also the planned end). `undefined` when there is nothing to lift.
 */
export function aufhebenFrage(z: SperreZustand, jetzt: number, zone?: string): string | undefined {
  if (z.art === 'fremd-online') {
    return `${z.benutzer} schreibt seit ${zeitText(z.seit, jetzt, zone)} (${dauerWorte(jetzt - z.seit)}). Die Sperre jetzt aufheben? Was ${z.benutzer} noch nicht gesendet hat, geht nicht verloren, kommt aber nur als Vorschlag an. Der Vorgang wird im Protokoll des Servers vermerkt.`;
  }
  if (z.art === 'fremd-offline') {
    const m = fremdeOfflineMeldung(z.benutzer, z.seit, z.bis, jetzt, zone);
    return `${m.text} Die Sperre besteht schon ${dauerWorte(jetzt - z.seit)}. Jetzt aufheben? Die Änderungen von ${z.benutzer} gehen nicht verloren, kommen aber nur als Vorschläge an, die ein Benutzer mit Schreibrecht einzeln bestätigt. Der Vorgang wird im Protokoll des Servers vermerkt.`;
  }
  return undefined;
}

/** „5 Minuten“, „3 Stunden“, „2 Tage“ for a span in seconds. */
export function dauerWorte(sekunden: number): string {
  const s = Math.max(0, sekunden);
  if (s < 90) return 'weniger als 2 Minuten';
  if (s < 3600) return `${Math.round(s / 60)} Minuten`;
  if (s < 86_400) {
    const h = Math.round(s / 3600);
    return h === 1 ? '1 Stunde' : `${h} Stunden`;
  }
  const t = Math.floor(s / 86_400);
  return t === 1 ? '1 Tag' : `${t} Tage`;
}
