import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// No React testing library in the repo: guard the wiring of the sync into the pages by their source (the
// behaviour itself is tested in `tests/io/abgleich/` and by the browser scenario 14).
const lies = (p: string) => readFileSync(p, 'utf8');
const main = lies('src/main.tsx');
const app = lies('src/ui/App.tsx');
const aktion = lies('src/io/abgleich/aktion.ts');
const seiten = readdirSync('src/ui/seiten').filter((f) => f.endsWith('.tsx'));

describe('the sync in the app', () => {
  it('the runner sits inside the login and around the app (it ends with the login)', () => {
    expect(main).toMatch(
      /<NurAngemeldet>\s*<AbgleichAnbieter>\s*<App \/>\s*<\/AbgleichAnbieter>\s*<\/NurAngemeldet>/,
    );
  });

  it('the pages start only once it is known whether they work through the machine', () => {
    const k = lies('src/ui/abgleichKontext.tsx');
    expect(k).toContain('if (!bereit) return');
    expect(k).toContain('neuPruefen()');
    expect(k).toContain('betrieb.beenden()');
    // another user's device: only a notice
    expect(k).toContain('FremdesGeraet');
    // a tab that takes over writing first runs one round (the second tab only reads)
    expect(k).toContain('abgleichVorSchreibenSetzen(async');
    expect(k).toContain('betrieb.vorSchreiben()');
  });

  it('the top bar carries the status line of the sync', () => {
    expect(app).toContain('statusKurz(zustand)');
  });

  it('every action name the pages run through the machine exists in the table of actions', () => {
    const tabelle = new Set([...aktion.matchAll(/^\s+'?([a-z-]+)'?: \(/gm)].map((m) => m[1]));
    const benutzt = new Set<string>();
    for (const f of seiten)
      for (const m of lies(join('src/ui/seiten', f)).matchAll(
        /aktionAusfuehren\(\s*\w+,\s*'([a-z-]+)'/g,
      ))
        benutzt.add(m[1] ?? '');
    expect(benutzt.size).toBeGreaterThanOrEqual(11);
    for (const n of benutzt) expect(tabelle.has(n), n).toBe(true);
  });

  it('the pages with uniqueness keys or preconditions go through the helpers when a machine is registered', () => {
    const erwartet: Record<string, string[]> = {
      'MitgliedNeu.tsx': ['mitglied-anlegen'],
      'Beitraege.tsx': ['beitragslauf', 'lauf-rueckgaengig'],
      'Rueckstaende.tsx': ['zahlung-erfassen', 'zahlung-stornieren'],
      'AustrittErfassen.tsx': ['austritt-erfassen', 'austritt-zuruecknehmen'],
      'MitgliedDetail.tsx': [
        'umhaengen',
        'familie-aufnehmen',
        'familie-entfernen',
        'familie-abtrennen',
        'familie-hauptmitglied',
      ],
      'Einzug.tsx': ['einzug-vermerken'],
      'Dubletten.tsx': ['personen-zusammenfuehren'],
      'Vorschlaege.tsx': ['vorschlag-bestaetigen', 'vorschlag-verwerfen'],
      'Mahnlauf.tsx': ['mahnlauf-buchen', 'mahnlauf-rueckgaengig'],
    };
    for (const [datei, arten] of Object.entries(erwartet)) {
      const s = lies(join('src/ui/seiten', datei));
      expect(s, datei).toContain('abgleichMaschine()');
      for (const a of arten) expect(s, `${datei} ${a}`).toContain(`'${a}'`);
    }
  });

  it("the page „Geräte“ shows the club's device list once the device is part of the club; the server section tells the runner", () => {
    const g = lies('src/ui/seiten/Geraete.tsx');
    expect(g).toContain("zustand?.phase === 'aktiv'");
    expect(g).toContain('VereinGeraete');
    expect(g).toContain('VereinGruenden');
    const s = lies('src/ui/seiten/ServerAbschnitt.tsx');
    expect(s.match(/neuPruefen\(\)/g)?.length).toBe(2);
    // a device of the club is not simply disconnected from the server
    expect(s).toContain('imVerein');
  });

  it('with a machine the whole stock cannot be replaced, taken over or discarded', () => {
    const b = lies('src/ui/bestand.tsx');
    // reload, takeover, discard; replacing asks `ersetzenVerweigert`, editing goes through `aenderungStarten`
    expect(b.match(/if \(maschine\)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(b).toContain('mitAbgleich: maschine !== undefined');
    expect(b).toContain('MIT_ABGLEICH');
    expect(lies('src/ui/aenderung.ts')).toContain('aenderungAusfuehren(maschine');
  });

  it('„Meine Änderungen“ and the check mark are part of the page „Vorschläge“; the full state is sealed with the club key', () => {
    expect(lies('src/ui/seiten/Vorschlaege.tsx')).toContain('<MeineAenderungen />');
    expect(lies('src/ui/VollstandSichern.tsx')).toContain('m.vollstandSichern()');
    expect(lies('src/io/abgleich/maschine.ts')).toContain('schluessel: zugang.schluessel.aes');
  });

  it('a wipe by the club is also shown with the time lock off', () => {
    const s = lies('src/io/serverKontakt.ts');
    expect(s.indexOf('loeschMarke(k)')).toBeLessThan(s.indexOf('if (!aktiv)'));
  });
});
