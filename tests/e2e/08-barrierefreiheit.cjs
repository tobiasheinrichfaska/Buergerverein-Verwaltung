'use strict';
const h = require('./hilfen.cjs');
h.bauVorhanden();

/** Runs inside the page: accessible-name basics, duplicate ids, colour pairs of the visible text. */
const pruefung = () => {
  const sichtbar = (e) =>
    e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const name = (e) => {
    const al = e.getAttribute('aria-label');
    if (al && al.trim()) return al.trim();
    const lb = e.getAttribute('aria-labelledby');
    if (lb) {
      const t = lb
        .split(/\s+/)
        .map((i) => (document.getElementById(i) || {}).textContent || '')
        .join(' ')
        .trim();
      if (t) return t;
    }
    if (e.labels && e.labels.length) {
      const t = [...e.labels]
        .map((l) => l.textContent || '')
        .join(' ')
        .trim();
      if (t) return t;
    }
    if (e.title && e.title.trim()) return e.title.trim();
    if (
      e.tagName === 'BUTTON' ||
      e.tagName === 'SUMMARY' ||
      e.tagName === 'A' ||
      e.getAttribute('role') === 'button'
    )
      return (e.textContent || '').trim();
    return '';
  };
  const ohne = [];
  for (const e of document.querySelectorAll(
    'input:not([type=hidden]), select, textarea, button, summary, a[href], [role=button], g[tabindex]',
  )) {
    if (e.tagName !== 'G' && !sichtbar(e) && e.type !== 'file') continue;
    // the disabled edge button of the neighbour bar (no neighbour on that side) is empty by design
    if (e.tagName === 'BUTTON' && e.disabled && !(e.textContent || '').trim()) continue;
    if (!name(e))
      ohne.push(
        `${e.tagName.toLowerCase()}${e.type ? '[' + e.type + ']' : ''} "${(e.parentElement ? e.parentElement.outerHTML : '').replace(/ style="[^"]*"/g, '').slice(0, 160)}"`,
      );
  }
  const ids = {};
  for (const e of document.querySelectorAll('[id]')) ids[e.id] = (ids[e.id] || 0) + 1;
  const doppelt = Object.entries(ids)
    .filter(([, n]) => n > 1)
    .map(([i]) => i);
  const lum = (c) => {
    const v = c.map((x) => {
      x /= 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const rgba = (s) => {
    const m = s.match(/[\d.]+/g).map(Number);
    return { c: m.slice(0, 3), a: m.length > 3 ? m[3] : 1 };
  };
  const grund = (e) => {
    for (let x = e; x; x = x.parentElement) {
      const b = rgba(getComputedStyle(x).backgroundColor);
      if (b.a > 0.99) return b.c;
    }
    return [255, 255, 255];
  };
  const paare = {};
  for (const e of document.querySelectorAll('body *')) {
    if (!sichtbar(e) || e.closest('svg')) continue;
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const f = rgba(getComputedStyle(e).color).c;
    const b = grund(e);
    const l1 = lum(f),
      l2 = lum(b);
    const r = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const k = `${f.join(',')} auf ${b.join(',')}`;
    paare[k] = paare[k] || {
      verhaeltnis: Math.round(r * 100) / 100,
      n: 0,
      beispiel: (e.textContent || '').trim().slice(0, 30),
    };
    paare[k].n++;
  }
  return { ohne, doppelt, paare };
};

h.szenario('8 Barrierefreiheit-Grundprüfung', async ({ p, t }) => {
  const kontrast = {};
  const seite = async (titel) => {
    const r = await p.evaluate(pruefung);
    t.pruefe(
      r.ohne.length === 0,
      `${titel}: alle Felder/Knöpfe/Links haben einen Namen`,
      r.ohne.join(' || '),
    );
    t.pruefe(r.doppelt.length === 0, `${titel}: keine doppelten IDs`, r.doppelt.join(','));
    Object.assign(kontrast, r.paare);
  };
  await h.oeffnen(p);
  await seite('Einrichtung');
  await h.einrichten(p);
  await seite('Start (Räder)');
  await h.zuMitglieder(p);
  await seite('Mitgliederliste');
  await p.getByLabel('Mitglieder suchen').fill('Dieter');
  await p.locator('li[role=button]').first().click();
  await p.getByRole('button', { name: 'Ändern / Verlauf' }).first().click();
  await p.locator('fieldset').first().waitFor();
  await seite('Mitglieddetail (Editor offen)');
  await p.getByRole('button', { name: 'Austritt erfassen …' }).click();
  await p.getByRole('button', { name: /Person aufnehmen/ }).click();
  await seite('Mitglieddetail (Austritt und Familie offen)');
  for (const [label, titel] of [
    ['Neu · Mitglieder', 'Neues Mitglied'],
    ['Dubletten · Mitglieder', 'Dubletten'],
    ['Beitragsarten · Beiträge', 'Beitragsarten'],
    ['Rechnung · Dokumente', 'Rechnung'],
    ['Geburtstage · Auswertung', 'Geburtstage'],
    // the page title of a build without an import module (`ImportLeer.tsx`)
    ['Import · Übernahme', 'Import'],
    ['Prüfprotokoll · Übernahme', 'Prüfprotokoll'],
    ['Vergleich · Übernahme', 'Vergleich'],
    ['Abgleich · Geräte', 'Abgleich'],
    ['Geräte · Geräte', 'Geräte'],
    ['Vorschläge · Geräte', 'Vorschläge'],
    ['Benutzer · Verein', 'Benutzer'],
    ['Sicherung · Ich', 'Sicherung'],
  ]) {
    await h.geheZu(p, label, titel);
    await p.waitForTimeout(300);
    await seite(titel);
  }
  // colour contrast: documented only (WCAG AA: 4.5 for normal text)
  const liste = Object.entries(kontrast).sort((a, b) => a[1].verhaeltnis - b[1].verhaeltnis);
  console.log('  Kontrast (nur Dokumentation, nicht erzwungen; WCAG AA Fließtext ≥ 4,5):');
  for (const [k, v] of liste)
    console.log(
      `    ${v.verhaeltnis.toFixed(2).padStart(5)}  ${v.verhaeltnis < 4.5 ? 'unter 4,5' : '         '}  rgb(${k.replace(' auf ', ') auf rgb(')})  ×${v.n}  „${v.beispiel}“`,
    );
  const schwach = liste.filter(([, v]) => v.verhaeltnis < 4.5).length;
  console.log(`  -> ${schwach} von ${liste.length} Farbpaaren unter 4,5:1`);
});
