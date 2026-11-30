import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { entwurfGeaendert, leererEntwurf } from '../../src/logic/auswertung/entwurf';
import { RUECKFRAGE, bestaetigt } from '../../src/ui/rueckfragen';
import { einzeln, einzelLauf } from '../../src/ui/einzelLauf';
import { datenOrt, uebernahmeText, unlesbarText } from '../../src/ui/zustandsTexte';
import { KeinBestand } from '../../src/io/abgleich/maschine';
import { ladefehler } from '../../src/ui/meldung';
import { ersteN, SUCHE_EINGRENZEN } from '../../src/ui/abgeschnitten';
import { fakeServer, geraetBauen } from '../io/abgleich/hilfen';

// Round 4 of the audit (2026-11-27), part „Oberfläche“: the pages have no rendering test environment, so the
// wiring is checked in the source and the decisions sit in pure helpers that are tested on their own.
const lesen = (seite: string) => readFileSync(seite, 'utf8');

describe('UI-9: a passphrase that is set is typed twice', () => {
  it('the first user (setup) and the start passphrase ask for a repetition', () => {
    const s = lesen('src/ui/seiten/Anmeldung.tsx');
    expect(s).toContain('Passphrase wiederholen');
    expect(s).toContain('passphraseWiederholtPruefen(pass, wiederholt)');
    expect(s).toContain('passphraseWiederholtPruefen(neu, wiederholt)');
  });
  it('changing the own passphrase on „Benutzer“ asks for a repetition', () => {
    const s = lesen('src/ui/seiten/Benutzer.tsx');
    expect(s).toContain('Neue Passphrase wiederholen');
    expect(s).toMatch(
      /const aendern = [\s\S]{0,120}passphraseWiederholtPruefen\(neu, wiederholt\)[\s\S]{0,120}return/,
    );
  });
});

describe('UI-10: what the server did with the new start passphrase stays visible', () => {
  it('the hint goes up to the frame that outlives the form, with „Verstanden“', () => {
    const s = lesen('src/ui/seiten/Anmeldung.tsx');
    expect(s).toContain('if (r.ok && r.hinweis) beiHinweis(r.hinweis);');
    expect(s).toContain(
      '<StartPassphraseAendern beiHinweis={(text) => setGemerkt({ kennung, text })} />',
    );
    expect(s).toMatch(/\{hinweis && \([\s\S]{0,700}Verstanden[\s\S]{0,160}\{children\}/);
  });
});

describe('UI-20: a failed load or action is said, not swallowed', () => {
  it('a device without stock is told apart from a real failure', async () => {
    const g = await geraetBauen(fakeServer(), 1);
    await expect(g.maschine.pruefmarke()).rejects.toBeInstanceOf(KeinBestand);
    expect(ladefehler('Die Liste', new Error('Speicher gesperrt'))).toBe(
      'Die Liste ließ sich nicht lesen: Speicher gesperrt',
    );
  });
  it('no handler of these places throws a failure away any more', () => {
    const ohne = (datei: string) => lesen(datei).replace(/\s+/g, ' ');
    for (const datei of [
      'src/ui/MeineAenderungen.tsx',
      'src/ui/seiten/VereinAbschnitt.tsx',
      'src/ui/seiten/ServerAbschnitt.tsx',
      'src/ui/seiten/Datenschutz.tsx',
    ]) {
      expect(ohne(datei), datei).not.toContain('() => undefined');
    }
    expect(ohne('src/ui/MeineAenderungen.tsx')).not.toMatch(/catch \{/);
    expect(ohne('src/ui/MeineAenderungen.tsx')).toContain('!(e instanceof KeinBestand)');
    expect(ohne('src/ui/seiten/Dokumente.tsx')).toMatch(
      /await cacheAnheften\(kasten, kennung, fest\); \} catch \(e\) \{ setMeldung\(fehlerText\(e\)\);/,
    );
    expect(ohne('src/ui/seiten/GeraeteCode.tsx')).toContain(
      '(x: unknown) => setFehler(meldungen(x))',
    );
    // R5B-1: freeing the files reports a failure on both ways (at once, or after the club accepted)
    const ds = ohne('src/ui/seiten/Datenschutz.tsx');
    expect(ds).toContain('.then((f) => f && melden(f))');
    expect(ds).toContain('nachAnnahmeFreigeben(m, k, heute, dateienLoeschen, melden)');
    expect(ds).toContain('(f) => setMeldung(fehlerAus(f))');
  });
});

describe('UI-24: the write lock leaves reading usable', () => {
  /** The source up to the first `<Schreibschutz>`: what is there stays usable without the write right. */
  const vorDemSchutz = (datei: string) =>
    lesen(datei).split('<Schreibschutz>')[1] === undefined
      ? lesen(datei)
      : lesen(datei).slice(0, lesen(datei).indexOf('<Schreibschutz>'));
  it('„Beitragsarten“: the day and the rate history are outside, changes inside', () => {
    const s = lesen('src/ui/seiten/Beitragsarten.tsx');
    expect(s).toMatch(/export function Beitragsarten\(\) \{\s*return <BeitragsartenInnen \/>;/);
    expect(vorDemSchutz('src/ui/seiten/Beitragsarten.tsx')).toContain('Stichtag');
    expect(vorDemSchutz('src/ui/seiten/Beitragsarten.tsx')).toContain("'Satzverlauf'");
    expect(s).toMatch(/<Schreibschutz>\s*<div[\s\S]{0,200}Neuer Satz ab/);
  });
  it('„Beiträge“: year, period and preview outside, booking and undo inside', () => {
    const s = lesen('src/ui/seiten/Beitraege.tsx');
    expect(s).toMatch(/export function Beitraege\(\) \{\s*return <BeitraegeInnen \/>;/);
    expect(vorDemSchutz('src/ui/seiten/Beitraege.tsx')).toContain('Vorschau');
    expect(s).toMatch(/<Schreibschutz>\s*\{frage\?\.art === 'buchen'/);
    expect(s).toMatch(/<Schreibschutz>\s*\{!l\.rueckgaengig &&/);
  });
  it('„Geräte“ in the club: list and sync outside, key change, block, coupling and server inside', () => {
    const g = lesen('src/ui/seiten/Geraete.tsx');
    expect(g).toMatch(/\? \(\s*<GeraeteImVerein kasten=\{kasten\} \/>\s*\) : \(\s*<Schreibschutz>/);
    expect(g).toMatch(/<Schreibschutz>\s*<ServerAbschnitt/);
    const v = lesen('src/ui/seiten/VereinAbschnitt.tsx');
    expect(v).toMatch(/<Schreibschutz>\s*<Vereinsschluessel \/>/);
    expect(v).toMatch(/<Schreibschutz>\s*<Koppeln \/>/);
    expect(v).toMatch(/<Schreibschutz>\s*<button[\s\S]{0,300}Sperren/);
  });
});

describe('UI-22: a family action starts from nothing', () => {
  const s = lesen('src/ui/seiten/MitgliedDetail.tsx');
  it('choosing an action resets the last one first (person, choice, payer note)', () => {
    expect(s).toMatch(/const aktionWaehlen = [\s\S]{0,40}=> \{\s*zuruecksetzen\(\);/);
    for (const a of ['aufnehmen', 'entfernen', 'abtrennen', 'umhaengen', 'wechseln', 'austreten'])
      expect(s).toContain(`onClick={() => aktionWaehlen('${a}')}`);
    expect(s).not.toMatch(/onClick=\{\(\) => setArt\('/);
  });
  it('„Abbrechen“ resets everything, not only the action', () => {
    expect(s).toMatch(/onClick=\{zuruecksetzen\}>\s*Abbrechen/);
    expect(s).toMatch(/const zuruecksetzen = \(\) => \{[\s\S]{0,200}setVermerk\(undefined\);/);
  });
});

describe('UI-21: a cut list says how many are not shown', () => {
  it('the first n, and a line only when more are left', () => {
    const liste = Array.from({ length: 23 }, (_, i) => i);
    const a = ersteN(liste, 20, SUCHE_EINGRENZEN);
    expect(a.zeigen).toHaveLength(20);
    expect(a.mehr).toBe(
      '3 weitere nicht gezeigt (die ersten 20 von 23). Bitte die Suche eingrenzen.',
    );
    expect(ersteN(liste, 23).mehr).toBeUndefined();
    expect(ersteN(liste, 30).zeigen).toHaveLength(23);
  });
  it.each([
    ['src/ui/seiten/Dokumente.tsx', 'ersteN(zeilen, 300'],
    ['src/ui/MeineAenderungen.tsx', 'ersteN(zeilen, 50'],
    ['src/ui/seiten/Pruefprotokoll.tsx', 'ersteN(funde, 300).mehr'],
    ['src/ui/seiten/Datenschutz.tsx', 'gezeigt.mehr'],
    ['src/ui/seiten/Ablegen.tsx', 'gefunden.mehr'],
    ['src/ui/seiten/MitgliedDetail.tsx', 'gefunden.mehr'],
    ['src/ui/seiten/MitgliedDetail.tsx', 'ersteN(d.verlauf, 100).mehr'],
  ])('%s shows the line (%s)', (datei, stelle) => {
    expect(lesen(datei)).toContain(stelle);
  });
});

describe('UI-19: texts follow the state instead of an old one', () => {
  it('where the data are: with and without the club server', () => {
    expect(datenOrt(true)).toContain('gleicht sich mit dem Vereinsserver ab');
    expect(datenOrt(true)).not.toContain('keinen Vereinsserver');
    expect(datenOrt(false)).toContain('benutzt keinen Vereinsserver');
  });
  it('where a backup of the earlier program is read: only with an import module', () => {
    expect(uebernahmeText(true)).toContain('„Übernahme › Import“');
    expect(uebernahmeText(false)).toContain('kein Importmodul');
    expect(unlesbarText('kaputt')).toMatch(/\(kaputt\).*unverändert/);
  });
  it('no page or help text says there is no server or names the gone page „SPG einlesen“', () => {
    for (const datei of [
      'src/ui/seiten/MeineDaten.tsx',
      'src/ui/seiten/Mitglieder.tsx',
      'src/ui/seiten/VereinAbschnitt.tsx',
      'src/daten/hilfe/allgemein.ts',
      'src/daten/hilfe/geraete.ts',
    ]) {
      const s = lesen(datei).replace(/\s+/g, ' ');
      expect(s, datei).not.toMatch(/noch keinen (Vereins)?server/i);
      expect(s, datei).not.toContain('SPG einlesen');
      expect(s, datei).not.toContain('Berechtigungskonzept kommt später');
      expect(s, datei).not.toContain('„Bestand verwerfen …“');
    }
  });
});

describe('UI-15: a double click on „Mitglied anlegen“ creates one member', () => {
  it('a second start while the first runs is refused, and the latch is free again afterwards', async () => {
    const lauf = einzelLauf();
    let laeufe = 0;
    let fertig: () => void = () => undefined;
    const tun = () =>
      new Promise<void>((r) => {
        laeufe++;
        fertig = r;
      });
    const erster = einzeln(lauf, tun);
    await einzeln(lauf, tun);
    expect(laeufe).toBe(1);
    fertig();
    await erster;
    await einzeln(lauf, async () => {
      laeufe++;
    });
    expect(laeufe).toBe(2);
  });
  it('a failed run frees the latch too', async () => {
    const lauf = einzelLauf();
    await expect(einzeln(lauf, () => Promise.reject(new Error('voll')))).rejects.toThrow('voll');
    expect(lauf.starten()).toBe(true);
  });
  it('the page goes through the latch and disables the button', () => {
    const s = lesen('src/ui/seiten/MitgliedNeu.tsx');
    expect(s).toContain('einzeln(lauf, async () => {');
    expect(s).toContain('onClick={() => void anlegen()}');
    expect(s).toContain('disabled={laeuft}');
    expect(s).not.toContain('onClick={() => void speichern()}');
  });
});

describe('UI-14: the page „Abgleich“ checks the rights', () => {
  const s = lesen('src/ui/seiten/Abgleich.tsx');
  it('reading in needs the write right, also when the button is reached', () => {
    expect(s).toContain("const darfEinlesen = darf(benutzerName(), 'abgleich-einlesen');");
    expect(s).toContain('disabled={beschaeftigt || nurLesen || !darfEinlesen}');
    expect(s).toMatch(/const einlesen = async[\s\S]{0,60}if \(!darfEinlesen\) return/);
  });
  it('trusting a sender, there and in the device list, needs the right', () => {
    expect(s).toMatch(
      /if \(!darf\(benutzerName\(\), 'geraet-vertrauen'\)\)\s*throw[\s\S]{0,80}vertrauenHinzufuegen/,
    );
    expect(lesen('src/ui/seiten/GeraeteCode.tsx')).toMatch(
      /const tun = async[\s\S]{0,300}if \(!darf\(benutzerName\(\), 'geraet-vertrauen'\)\)/,
    );
  });
  it('an export without passphrase asks first', () => {
    expect(s).toMatch(
      /const exportieren = async \(\) => \{\s*if \(!passExport && !bestaetigt\(RUECKFRAGE\.klartextExport\(\)\)\) return;/,
    );
  });
});

describe('UI-12, UI-13, UI-26: ending, taking back, removing and discarding ask first', () => {
  it('the question decides, and the texts name what is affected and the day', () => {
    expect(bestaetigt('x', () => false)).toBe(false);
    expect(bestaetigt('x', () => true)).toBe(true);
    const r = RUECKFRAGE;
    expect(r.beitragsartBeenden('E1', 'Einzel', '2026-12-31')).toMatch(/E1.*Einzel.*31\.12\.2026/);
    expect(r.zuordnungBeenden('E1', '2026-12-31')).toMatch(/E1.*31\.12\.2026/);
    expect(r.austrittZuruecknehmen('Nora Neumann', '2026-12-31')).toMatch(
      /Nora Neumann.*31\.12\.2026/,
    );
    expect(r.vorgangVerwerfen('v-7')).toContain('v-7');
    expect(r.vorschlagVerwerfen('Nora Neumann', 'Ort')).toMatch(/Nora Neumann, Ort/);
    expect(r.benutzerSperren('Berta Beispiel', 'berta')).toMatch(/Berta Beispiel \(berta\)/);
    expect(r.dokumentartBeenden('Satzung', '2026-11-27')).toMatch(/Satzung.*27\.11\.2026/);
    expect(r.vertrauenEntziehen('Laptop')).toContain('Laptop');
    expect(r.einwilligungWiderrufen('Fotos', '2026-11-28')).toMatch(/Fotos.*28\.11\.2026/);
    expect(r.zuordnungZuruecknehmen('E', '2027-01-01')).toMatch(/E ab 01\.01\.2027/);
  });

  it.each([
    ['Beitragsarten', 'RUECKFRAGE.beitragsartBeenden('],
    ['BeitragZuordnen', 'RUECKFRAGE.zuordnungBeenden('],
    ['BeitragZuordnen', 'RUECKFRAGE.zuordnungZuruecknehmen('],
    ['AustrittErfassen', 'RUECKFRAGE.austrittZuruecknehmen('],
    ['Vorschlaege', 'RUECKFRAGE.vorgangVerwerfen('],
    ['Vorschlaege', 'RUECKFRAGE.vorschlagVerwerfen('],
    ['Benutzer', 'RUECKFRAGE.benutzerSperren('],
    ['Dokumente', 'RUECKFRAGE.dokumentartBeenden('],
    ['GeraeteCode', 'RUECKFRAGE.vertrauenEntziehen('],
    ['Datenschutz', 'RUECKFRAGE.einwilligungWiderrufen('],
    ['Konfigurator', 'RUECKFRAGE.entwurfVerwerfen('],
  ])('%s asks with %s', (seite, frage) => {
    expect(lesen(`src/ui/seiten/${seite}.tsx`).replace(/\s+/g, '')).toContain(
      `bestaetigt(${frage}`,
    );
  });

  it('the configurator asks only when the draft differs from what was loaded or saved', () => {
    const leer = leererEntwurf('mitglieder');
    expect(entwurfGeaendert(leererEntwurf('mitglieder'), leer)).toBe(false);
    expect(entwurfGeaendert({ ...leer, name: 'Versand' }, leer)).toBe(true);
    const s = lesen('src/ui/seiten/Konfigurator.tsx');
    expect(s).toMatch(
      /const laden = \(wahl: string\) => \{\s*if \(!verwerfenErlaubt\(\)\) return;/,
    );
    expect(s).toMatch(
      /const quelleWechseln = \(q: Quelle\) => \{\s*if \(!verwerfenErlaubt\(\)\) return;/,
    );
    expect(s).toMatch(/await bestandSchreiben\(neu\);\s*setBasis\(entwurf\);/);
  });
});
