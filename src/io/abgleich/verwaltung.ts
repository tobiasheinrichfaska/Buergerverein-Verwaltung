// What the pages „Geräte“ and „Benutzer“ do with the club (#20b): found it, couple a further device, enter
// it, block devices and users. Orchestrates the machine, the coupling and the server; the rules themselves
// are in `logic/rechte/geraeteVerwalten.ts` and `logic/abgleich/`. A change of users or devices is ONE
// transaction (all or nothing) with a uniqueness key per new user or device.
import { vorgangAusAktion } from '../../logic/abgleich/fachvorgang';
import type { Antwort } from '../../logic/abgleich/koppeln';
import { antwortLesen, pruefcodeBestaetigt } from '../../logic/abgleich/koppeln';
import { kennungNormal } from '../../logic/benutzer/regeln';
import type { Wer } from '../../logic/modell/bestand';
import type { Bestand, Tag } from '../../logic/modell/typen';
import {
  benutzerAnlegen,
  benutzerEntsperren,
  benutzerSperren,
  geraetSperren,
} from '../../logic/rechte/geraeteVerwalten';
import { geraetSchluessel, geraetStatus } from '../../logic/rechte/vertrauen';
import { heute } from '../../logic/zeit';
import { einzeln, type Gestellt, type Maschine } from './maschine';
import { kopplungAnnehmen, kopplungErstellen, type Einladungstext } from './koppeln';
import { ankerMerken } from './anker';
import { PLATZ_ANTWORT, type BeitrittsAntwort, type Betrieb } from './betrieb';

export class VerwaltungFehler extends Error {}

function maschineVon(b: Betrieb): Maschine {
  const m = b.maschine();
  if (!m)
    throw new VerwaltungFehler('Dieses Gerät ist noch nicht mit dem Vereinsserver verbunden.');
  return m;
}

// ---- founding and coupling -------------------------------------------------------------------------------

/** Founds the club from the stock on this device (once) and starts the rounds. */
export async function vereinGruenden(
  b: Betrieb,
  o: {
    readonly benutzer: { readonly kennung: string; readonly name: string };
    readonly geraetename?: string;
    /** No stock on this device: found an empty club. */
    readonly leer?: boolean;
  },
): Promise<{ verein: string }> {
  const m = maschineVon(b);
  const r = await m.gruenden({
    benutzer: o.benutzer,
    ...(o.geraetename !== undefined ? { geraetename: o.geraetename } : {}),
    ...(o.leer ? { leer: true } : {}),
  });
  await b.neuPruefen();
  return { verein: r.verein };
}

/** The signing keys of the devices of the club that are not blocked (what a new device checks with). */
export async function geraeteSchluessel(
  m: Maschine,
): Promise<{ kennung: string; signaturSchluessel: string }[]> {
  const sicht = (await m.sicht()).bestand;
  const aus: { kennung: string; signaturSchluessel: string }[] = [];
  for (const o of sicht.objekte.values()) {
    if (o.art !== 'geraet') continue;
    const kennung = o.id.slice('geraet:'.length);
    const key = geraetSchluessel(sicht, kennung);
    if (key !== undefined && geraetStatus(sicht, kennung) === 'aktiv')
      aus.push({ kennung, signaturSchluessel: key });
  }
  return aus.slice(0, 200);
}

/** The inviting side: the text to hand over and the one-time code (hand it over separately). */
export async function kopplungAnbieten(
  b: Betrieb,
  o: { readonly benutzer: string; readonly ersetzt?: string; readonly runden?: number },
): Promise<Einladungstext & { verein: string }> {
  const m = maschineVon(b);
  const server = b.server();
  const verein = await m.vereinsKennung();
  if (!server || verein === undefined)
    throw new VerwaltungFehler('Dieses Gerät gehört noch zu keinem Verein.');
  const t = await kopplungErstellen({
    kasten: m.kasten,
    client: server,
    verein,
    benutzer: kennungNormal(o.benutzer),
    ...(o.ersetzt !== undefined ? { ersetzt: o.ersetzt } : {}),
    geraete: await geraeteSchluessel(m),
    ...(o.runden !== undefined ? { runden: o.runden } : {}),
  });
  return { ...t, verein };
}

/**
 * The inviting side, step 3a: the new device's answer is read and its check code computed from the keys and
 * ids it holds (R7B-1). Nothing is entered yet: the page shows the code and the person compares it with the
 * new device's screen.
 */
export async function antwortPruefen(b: Betrieb, antwortText: string): Promise<Antwort> {
  const m = maschineVon(b);
  const a = await antwortLesen(antwortText);
  const verein = await m.vereinsKennung();
  if (a.verein !== verein)
    throw new VerwaltungFehler('Die Antwort gehört zu einem anderen Verein.');
  return a;
}

/**
 * Step 3b: the device is entered into the club — only with the check code the person confirmed, and only when
 * it is the one computed from this answer (a changed answer has another code).
 */
export async function geraetAufnehmen(
  b: Betrieb,
  antwortText: string,
  o: { readonly benutzer: string; readonly ersetzt?: string; readonly bestaetigt: string },
): Promise<Antwort> {
  const m = maschineVon(b);
  const a = await antwortPruefen(b, antwortText);
  if (!pruefcodeBestaetigt(a, o.bestaetigt))
    throw new VerwaltungFehler(
      'Der bestätigte Prüfcode passt nicht zu dieser Antwort. Das Gerät wird nicht aufgenommen.',
    );
  await m.geraetAufnehmen(a, kennungNormal(o.benutzer), o.ersetzt);
  void b.anstossen();
  return a;
}

/**
 * The new device: opens the coupling text with the code, enrols at the server, keeps the club key, starts from
 * a full state when a confirmed one exists (else the rounds replay the protocol) and returns the answer text
 * for the inviting device and the check code both people compare.
 */
export async function vereinBeitreten(
  b: Betrieb,
  o: {
    readonly text: string;
    readonly code: string;
    readonly geraetename: string;
    readonly angemeldet: string;
    readonly holer?: Parameters<typeof kopplungAnnehmen>[0]['holer'];
    /** Tests only: fewest key-derivation rounds accepted from the text. */
    readonly minRunden?: number;
  },
): Promise<{
  antwort: string;
  pruefcode: string;
  verein: string;
  start: 'vollstand' | 'protokoll';
}> {
  const r = await kopplungAnnehmen({
    kasten: b.kasten,
    text: o.text,
    code: o.code,
    geraetename: o.geraetename,
    angemeldet: o.angemeldet,
    ...(o.holer ? { holer: o.holer } : {}),
    ...(o.minRunden !== undefined ? { minRunden: o.minRunden } : {}),
  });
  await ankerMerken(b.kasten, r.geraete).catch(() => undefined);
  // kept for the page: once this device is part of the club the page shows the club's view, and the answer
  // for the inviting device must stay readable there until that device has entered this one
  const gespeichert: BeitrittsAntwort = { antwort: r.antwort, pruefcode: r.pruefcode };
  await b.kasten.put(PLATZ_ANTWORT, gespeichert);
  await b.neuPruefen();
  const m = maschineVon(b);
  let start: 'vollstand' | 'protokoll' = 'protokoll';
  try {
    start = (await m.beitreten(r.geraete)).art;
  } catch {
    /* the shortcut failed: the rounds replay the protocol */
  }
  await b.kasten.put(PLATZ_ANTWORT, { ...gespeichert, start });
  await b.neuPruefen();
  void b.anstossen();
  return { antwort: r.antwort, pruefcode: r.pruefcode, verein: r.verein, start };
}

// ---- users and devices ------------------------------------------------------------------------------------------

type Aenderer = (b: Bestand, wer: Wer, neu: () => string, akteur: string, tag: Tag) => Bestand;

/** One change of users or devices as ONE transaction (all or nothing). */
function verwalten(
  m: Maschine,
  beschreibung: string,
  aenderer: Aenderer,
  eindeutig: readonly string[] = [],
): Promise<Gestellt<unknown>> {
  return m.stellen(async (ctx, ansicht, neu) => {
    const f = await vorgangAusAktion(
      ctx,
      ansicht,
      (b, wer) => aenderer(b, wer, neu, ctx.benutzer, heute()),
      { seite: 'benutzer', atomar: true, eindeutig: () => eindeutig },
    );
    return einzeln(f);
  }, beschreibung);
}

export function benutzerAnlegenAktion(
  b: Betrieb,
  kennung: string,
  name: string,
): Promise<Gestellt<unknown>> {
  return verwalten(
    maschineVon(b),
    `Benutzer „${kennung.trim().toLowerCase()}“ angelegt`,
    (x, wer, neu, akteur, tag) => benutzerAnlegen(x, neu(), akteur, kennung, name.trim(), tag, wer),
    [`benutzer:${kennungNormal(kennung)}`],
  );
}

export async function benutzerSperrenAktion(
  b: Betrieb,
  kennung: string,
  sperren: boolean,
): Promise<Gestellt<unknown> & { readonly schluesselFehler?: string }> {
  const m = maschineVon(b);
  const r = await verwalten(
    m,
    sperren ? `Benutzer „${kennung}“ gesperrt` : `Benutzer „${kennung}“ entsperrt`,
    (x, wer, neu, akteur, tag) =>
      (sperren ? benutzerSperren : benutzerEntsperren)(x, neu(), akteur, kennung, tag, wer),
  );
  // the devices of a blocked user must not get the next key: change it now when this user may (else a
  // device with the right of the page „Geräte“ does it in its next round)
  // NEU-F: a failed change does not undo the block (the next round tries again), but it is said
  if (sperren)
    try {
      await m.schluesselWechseln();
    } catch (e) {
      return { ...r, schluesselFehler: e instanceof Error ? e.message : String(e) };
    }
  return r;
}

/** The line after blocking or unblocking a user on the page „Benutzer“. */
export function benutzerSperrenMeldung(
  kennung: string,
  sperren: boolean,
  r: { readonly schluesselFehler?: string },
): string {
  if (!sperren) return `„${kennung}“ ist entsperrt.`;
  return r.schluesselFehler === undefined
    ? `„${kennung}“ ist gesperrt.`
    : `„${kennung}“ ist gesperrt. Der Vereinsschlüssel ließ sich noch nicht wechseln (${r.schluesselFehler}); das holt die nächste Runde nach. Bis dahin können die Geräte dieses Benutzers den bisherigen Schlüssel noch lesen.`;
}

/**
 * NEU-F: the line after blocking a device. Without the server block the device keeps its data: that is a
 * failure of the action, not a success.
 */
export function geraetSperrenMeldung(
  name: string,
  r: { readonly serverGesperrt: boolean; readonly serverFehler?: string },
): { readonly art: 'ok' | 'fehler'; readonly text: string } {
  return r.serverGesperrt
    ? {
        art: 'ok',
        text: `„${name}“ ist gesperrt, auch am Server: beim nächsten Kontakt löscht es seine Daten. Der Vereinsschlüssel wird gewechselt; das gesperrte Gerät bekommt den neuen nicht.`,
      }
    : {
        art: 'fehler',
        text: `„${name}“ ist im Bestand des Vereins gesperrt. Am Server ließ es sich nicht sperren${r.serverFehler ? ` (${r.serverFehler})` : ''}: solange der Server es nicht sperrt, löscht es seine Daten nicht von selbst.`,
      };
}

/**
 * Blocks a device: in the club's stock (signed, applies at its place for everyone) and at the server (its
 * next call is answered „gesperrt“, which wipes its data). The server step needs a verwalter device; when it
 * fails the block in the stock stands and the text says so.
 */
export async function geraetSperrenAktion(
  b: Betrieb,
  kennung: string,
): Promise<{ serverGesperrt: boolean; serverFehler?: string }> {
  const m = maschineVon(b);
  await verwalten(m, `Gerät ${kennung.slice(0, 8)} gesperrt`, (x, wer, neu, akteur, tag) =>
    geraetSperren(x, neu(), akteur, kennung, tag, wer),
  );
  // the key change right after the block (in the server order behind it): the blocked device never gets
  // the new key; the round sends both (`abgleich-verdrahtung.md` § 19). A failure here does not stop the
  // server block: the next round makes the change (`schluesselPflegen`)
  await m.schluesselWechseln().catch(() => undefined);
  const server = b.server();
  try {
    await server?.geraetSperren(kennung, true);
    void b.anstossen();
    return { serverGesperrt: server !== undefined };
  } catch (e) {
    void b.anstossen();
    return { serverGesperrt: false, serverFehler: e instanceof Error ? e.message : String(e) };
  }
}
