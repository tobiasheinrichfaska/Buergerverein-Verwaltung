'use strict';
// Shared helpers of the end-to-end scenarios (Playwright against dist/index.html over file://).
// Playwright is installed globally and is NOT in package.json: run with NODE_PATH=$(npm root -g).

const path = require('node:path');
const fs = require('node:fs');

let playwright;
try {
  playwright = require('playwright');
} catch {
  console.error(
    'Playwright nicht gefunden. Aufruf mit: NODE_PATH=$(npm root -g) node tests/e2e/alle.cjs',
  );
  process.exit(2);
}

const SEITE = path.resolve(__dirname, '../../dist/index.html');
// BV_URL (e.g. the test area on a CDN or web space) runs the scenarios against a web address instead of the
// local build. A protected area needs BV_USER and BV_PASS; they are read from the environment only and
// never printed. Without BV_URL everything runs against dist/index.html as before.
const EXTERN = process.env.BV_URL;
const URL = EXTERN ? EXTERN : 'file://' + SEITE;
const ZUGANG =
  EXTERN && process.env.BV_USER
    ? { username: process.env.BV_USER, password: process.env.BV_PASS ?? '' }
    : undefined;
const VIEWPORT = { width: 420, height: 1200 };
const BENUTZER = { kennung: 'anna', name: 'Anna Beispiel', pass: 'geheim-passphrase-1' };

/**
 * The browser logs every 4xx answer of a request as a console error. One is expected by design: the sync asks
 * with HEAD whether the server holds a content block already (`/api/dokumente/<sha-256>`) and gets 404 when
 * it does not. Everything else stays a failure.
 */
function erwarteterNetzfehler(m) {
  const url = m.location().url ?? '';
  return /\/api\/dokumente\/[0-9a-f]{64}$/.test(url) && /status of 404/.test(m.text());
}

/** Collects checks of one scenario; every failed check makes the script exit with 1. */
class Pruefer {
  constructor(name) {
    this.name = name;
    this.fehlgeschlagen = 0;
    this.bestanden = 0;
    this.uebersprungen = 0;
    this.seitenFehler = [];
  }
  ok(text) {
    this.bestanden++;
    console.log(`  ok       ${text}`);
  }
  fehler(text, detail) {
    this.fehlgeschlagen++;
    console.log(`  FEHLER   ${text}${detail === undefined ? '' : ` — ${detail}`}`);
  }
  pruefe(bedingung, text, detail) {
    if (bedingung) this.ok(text);
    else this.fehler(text, detail);
  }
  gleich(ist, soll, text) {
    this.pruefe(
      JSON.stringify(ist) === JSON.stringify(soll),
      text,
      `ist ${JSON.stringify(ist)}, soll ${JSON.stringify(soll)}`,
    );
  }
  uebersprungenMelden(text, grund) {
    this.uebersprungen++;
    console.log(`  ÜBERSPR. ${text} — ${grund}`);
  }
}

/**
 * Runs one scenario in a fresh browser context (empty IndexedDB), counts console errors and
 * uncaught page errors as failures and sets the exit code.
 * `fn(t)` gets { p (page), ctx, browser, pruefer, ... } — see `t` below.
 */
async function szenario(name, fn) {
  const pruefer = new Pruefer(name);
  console.log(`\n== ${name}`);
  const browser = await playwright.chromium.launch();
  const ctx = await browser.newContext({
    viewport: VIEWPORT,
    acceptDownloads: true,
    ...(ZUGANG ? { httpCredentials: ZUGANG } : {}),
  });
  const melde = (seite, kennung) => {
    seite.on('pageerror', (e) => pruefer.seitenFehler.push(`${kennung} pageerror: ${e}`));
    seite.on('console', (m) => {
      if (m.type() === 'error' && !erwarteterNetzfehler(m))
        pruefer.seitenFehler.push(`${kennung} console.error: ${m.text()}`);
    });
  };
  ctx.on('page', (s) => melde(s, 'Tab'));
  const p = await ctx.newPage();
  const t = { p, ctx, browser, t: pruefer, pruefer, URL };
  try {
    await fn(t);
  } catch (e) {
    pruefer.fehler(
      'Szenario abgebrochen',
      e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e,
    );
  }
  pruefer.pruefe(
    pruefer.seitenFehler.length === 0,
    'keine Konsolenfehler und keine uncaught page errors',
    pruefer.seitenFehler.join(' || '),
  );
  await browser.close();
  console.log(
    `-- ${name}: ${pruefer.bestanden} bestanden, ${pruefer.fehlgeschlagen} fehlgeschlagen, ${pruefer.uebersprungen} übersprungen`,
  );
  process.exitCode = pruefer.fehlgeschlagen > 0 ? 1 : 0;
}

function bauVorhanden() {
  if (EXTERN) return;
  if (!fs.existsSync(SEITE)) {
    console.error(`dist/index.html fehlt – zuerst "npm run build" ausführen (${SEITE}).`);
    process.exit(2);
  }
}

/** Opens the app and waits for the first screen (setup form, login form or the wheels). */
async function oeffnen(p) {
  await p.goto(URL);
  await p.locator('form, nav[aria-label="Weg"]').first().waitFor({ timeout: 15000 });
}

/** Setup of the first user on an empty device; leaves the app logged in on the start screen. */
async function einrichten(p, b = BENUTZER) {
  await oeffnen(p);
  await p.getByLabel('Kennung').fill(b.kennung);
  await p.getByLabel('Anzeigename').fill(b.name);
  // UI-9: the first passphrase is typed twice
  await p.getByLabel('Passphrase (mindestens 10 Zeichen)').fill(b.pass);
  await p.getByLabel('Passphrase wiederholen').fill(b.pass);
  await p.getByRole('button', { name: 'Anlegen und anmelden' }).click();
  await p.locator('nav[aria-label="Weg"]').waitFor({ timeout: 15000 });
}

/** Login screen (after logout or a reload). */
async function anmelden(p, b = BENUTZER, pass = b.pass) {
  await p.getByLabel('Kennung').fill(b.kennung);
  await p.getByLabel('Passphrase').fill(pass);
  await p.getByRole('button', { name: 'Anmelden', exact: true }).click();
}

const wegText = async (p) =>
  (await p.locator('nav[aria-label="Weg"]').innerText()).replace(/\s*\n\s*/g, ' ');

/**
 * Goes to a page of the tree by its wheel label ("Sicherung · Ich", "Mitglieder · Mitglieder"):
 * first back to the start via the breadcrumb, then the page's wheel entry is focused and
 * activated with Enter (the wheels are keyboard operable, which does not depend on the viewport).
 */
async function geheZu(p, wheelLabel, ueberschrift) {
  const name = wheelLabel.split(' · ')[0];
  // the wheels animate after a step: retry until the breadcrumb ends with the page
  for (let versuch = 0; versuch < 4; versuch++) {
    const start = p.locator('nav[aria-label="Weg"] button', { hasText: /^Start$/ });
    if (await start.count()) {
      await start.click();
      await p.waitForTimeout(600);
    }
    const g = p.locator(`g[aria-label="${wheelLabel}"]`).first();
    await g.waitFor({ state: 'attached', timeout: 10000 });
    await g.focus();
    await p.keyboard.press('Enter');
    await p.waitForTimeout(500);
    if ((await wegText(p)).includes(`› ${name} Version`)) break;
  }
  if (ueberschrift)
    await p.locator('h2', { hasText: ueberschrift }).first().waitFor({ timeout: 10000 });
}

const zuMitglieder = (p) => geheZu(p, 'Mitglieder · Mitglieder', 'Mitglieder');

/** Opens a member's detail from the list by (part of) the row text; returns the row text. */
async function mitgliedOeffnen(p, text) {
  await p.getByLabel('Mitglieder suchen').fill(text);
  const zeile = p.locator('li[role="button"]').first();
  await zeile.waitFor({ timeout: 10000 });
  const t = await zeile.innerText();
  await zeile.click();
  await p.locator('h2').first().waitFor();
  return t;
}

/** Texts of the member list rows (first line: name). */
async function listenNamen(p) {
  return p.locator('li[role="button"] > div:first-child').allInnerTexts();
}

module.exports = {
  szenario,
  erwarteterNetzfehler,
  bauVorhanden,
  oeffnen,
  einrichten,
  anmelden,
  geheZu,
  zuMitglieder,
  mitgliedOeffnen,
  listenNamen,
  wegText,
  URL,
  SEITE,
  VIEWPORT,
  BENUTZER,
};
