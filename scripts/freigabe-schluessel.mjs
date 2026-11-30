// Key tool for the release-signing key (ECDSA P-256). Node only, no dependencies.
//   npm run freigabe:schluessel -- neu <datei> [--auch-im-repo]
//   npm run freigabe:schluessel -- oeffentlich <datei>
//   npm run freigabe:schluessel -- pruefen <datei>
// The private key is stored only encrypted (PBKDF2-SHA-256, AES-256-GCM); see docs/veroeffentlichung.md.
import { execFileSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const { subtle } = webcrypto;

export const FORMAT = 'bv-freigabeschluessel:1';
export const MIN_RUNDEN = 600000;
const MAX_RUNDEN = 20000000;
export const MIN_PASSPHRASE = 16;
const ENC = new TextEncoder();

const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const unb64 = (text) => new Uint8Array(Buffer.from(String(text), 'base64'));

const aad = (format, runden) => ENC.encode(`${format}|${runden}`);

async function schluesselAus(passphrase, salt, runden) {
  const roh = await subtle.importKey('raw', ENC.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: runden },
    roh,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function pruefePassphrase(passphrase) {
  if (typeof passphrase !== 'string' || [...passphrase].length < MIN_PASSPHRASE)
    throw new Error(`Die Passphrase braucht mindestens ${MIN_PASSPHRASE} Zeichen.`);
}

function nurOeffentlich(jwk) {
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
}

/** Generates a new ECDSA P-256 key pair as JWKs (private includes `d`). */
export async function generiere() {
  const paar = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const privat = await subtle.exportKey('jwk', paar.privateKey);
  const oeffentlich = nurOeffentlich(await subtle.exportKey('jwk', paar.publicKey));
  return {
    privat: { kty: privat.kty, crv: privat.crv, x: privat.x, y: privat.y, d: privat.d },
    oeffentlich,
  };
}

/** Encrypts the private JWK; returns the file object (public key in clear). */
export async function verschluessele(privat, oeffentlich, passphrase, runden = MIN_RUNDEN) {
  pruefePassphrase(passphrase);
  if (!Number.isInteger(runden) || runden < MIN_RUNDEN)
    throw new Error(`Mindestens ${MIN_RUNDEN} Runden.`);
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const key = await schluesselAus(passphrase, salt, runden);
  const chiffrat = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(FORMAT, runden) },
    key,
    ENC.encode(JSON.stringify(privat)),
  );
  return {
    format: FORMAT,
    kdf: 'PBKDF2-SHA-256',
    runden,
    salt: b64(salt),
    cipher: 'AES-256-GCM',
    iv: b64(iv),
    chiffrat: b64(new Uint8Array(chiffrat)),
    oeffentlich: nurOeffentlich(oeffentlich),
  };
}

/** Checks the shape of a file object without any secret; throws on a bad file. */
export function pruefeDatei(datei) {
  if (!datei || typeof datei !== 'object') throw new Error('Keine Schlüsseldatei.');
  if (datei.format !== FORMAT) throw new Error('Unbekanntes Format der Schlüsseldatei.');
  if (!Number.isInteger(datei.runden) || datei.runden < MIN_RUNDEN)
    throw new Error(`Zu wenige Runden (mindestens ${MIN_RUNDEN}).`);
  if (datei.runden > MAX_RUNDEN) throw new Error('Unplausibel viele Runden.');
  if (unb64(datei.salt).length !== 16) throw new Error('Salt hat nicht 16 Byte.');
  if (unb64(datei.iv).length !== 12) throw new Error('IV hat nicht 12 Byte.');
  const o = datei.oeffentlich;
  if (
    !o ||
    o.kty !== 'EC' ||
    o.crv !== 'P-256' ||
    typeof o.x !== 'string' ||
    typeof o.y !== 'string'
  )
    throw new Error('Öffentlicher Schlüssel fehlt oder ist kein ECDSA P-256.');
  if (typeof datei.chiffrat !== 'string') throw new Error('Chiffrat fehlt.');
}

/** Returns the public JWK of a file object (no passphrase needed). */
export function oeffentlichAus(datei) {
  pruefeDatei(datei);
  return nurOeffentlich(datei.oeffentlich);
}

/** Decrypts the file object; throws when passphrase is wrong or anything was changed. */
export async function entschluessele(datei, passphrase) {
  pruefeDatei(datei);
  const key = await schluesselAus(passphrase, unb64(datei.salt), datei.runden);
  let klar;
  try {
    klar = await subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(datei.iv), additionalData: aad(datei.format, datei.runden) },
      key,
      unb64(datei.chiffrat),
    );
  } catch {
    throw new Error('Entschlüsseln fehlgeschlagen: falsche Passphrase oder veränderte Datei.');
  }
  const privat = JSON.parse(new TextDecoder().decode(klar));
  return { privat, oeffentlich: nurOeffentlich(datei.oeffentlich) };
}

/** Signs and verifies a test message; true only if private and public key belong together. */
export async function paarPasst(privat, oeffentlich) {
  try {
    const algo = { name: 'ECDSA', namedCurve: 'P-256' };
    const sk = await subtle.importKey('jwk', privat, algo, false, ['sign']);
    const pk = await subtle.importKey('jwk', nurOeffentlich(oeffentlich), algo, false, ['verify']);
    const nachricht = ENC.encode('bv-freigabeschluessel-test');
    const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, sk, nachricht);
    return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pk, sig, nachricht);
  } catch {
    return false;
  }
}

/** Top level of the git work tree that contains `ordner`, or null if it is in none. */
export function gitWurzel(ordner) {
  try {
    const out = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: ordner,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return realpathSync(out.toString().trim());
  } catch {
    return null;
  }
}

/** True if `pfad` lies inside the git work tree around it. */
export function imRepo(pfad) {
  const abs = resolve(pfad);
  const ordner = realpathSync(dirname(abs));
  const wurzel = gitWurzel(ordner);
  if (!wurzel) return false;
  const ziel = join(ordner, basename(abs));
  return ziel === wurzel || ziel.startsWith(wurzel + sep);
}

function frageVerdeckt(frage) {
  return new Promise((ok, fehler) => {
    if (!process.stdin.isTTY)
      return fehler(new Error('Keine Passphrase: FREIGABE_PASSPHRASE setzen.'));
    process.stderr.write(frage);
    let text = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    const ende = () => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.off('data', ein);
      process.stderr.write('\n');
    };
    const ein = (chunk) => {
      for (const z of chunk) {
        if (z === '\r' || z === '\n') {
          ende();
          return ok(text);
        }
        if (z === '\u0003') {
          ende();
          return fehler(new Error('Abgebrochen.'));
        }
        if (z === '\u007f' || z === '\b') text = text.slice(0, -1);
        else text += z;
      }
    };
    process.stdin.on('data', ein);
  });
}

async function passphraseHolen(zweimal) {
  const env = process.env.FREIGABE_PASSPHRASE;
  if (env) return env;
  const p = await frageVerdeckt('Passphrase: ');
  if (zweimal) {
    pruefePassphrase(p);
    if (p !== (await frageVerdeckt('Passphrase noch einmal: ')))
      throw new Error('Die beiden Eingaben sind verschieden.');
  }
  return p;
}

function dateiLesen(pfad) {
  if (!existsSync(pfad)) throw new Error(`Datei nicht gefunden: ${pfad}`);
  return JSON.parse(readFileSync(pfad, 'utf8'));
}

async function neu(pfad, imRepoErlaubt) {
  if (existsSync(pfad)) throw new Error('Die Datei gibt es schon; nichts wird überschrieben.');
  if (!existsSync(dirname(resolve(pfad)))) throw new Error('Der Ordner der Datei fehlt.');
  if (!imRepoErlaubt && imRepo(pfad))
    throw new Error(
      'Die Datei läge im Git-Arbeitsverzeichnis. Anderen Ort wählen (oder --auch-im-repo).',
    );
  const passphrase = await passphraseHolen(true);
  pruefePassphrase(passphrase);
  const { privat, oeffentlich } = await generiere();
  const datei = await verschluessele(privat, oeffentlich, passphrase);
  writeFileSync(pfad, JSON.stringify(datei, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(`Öffentlicher Schlüssel (x, y):\n  x: ${oeffentlich.x}\n  y: ${oeffentlich.y}`);
  console.log('Eintragen an genau zwei Stellen (kty EC, crv P-256, dieselben x und y):');
  console.log('  1. public/sw.js');
  console.log(
    '  2. src/logic/freigabe/schluessel.ts (FREIGABE_SCHLUESSEL) und dort FREIGABE_PLATZHALTER = false setzen',
  );
  console.log(`Der verschlüsselte private Schlüssel liegt in ${pfad}.`);
}

export async function main(argv) {
  const [befehl, pfad, ...rest] = argv;
  if (!pfad || !['neu', 'oeffentlich', 'pruefen'].includes(befehl))
    throw new Error(
      'Aufruf: freigabe-schluessel.mjs neu|oeffentlich|pruefen <datei> [--auch-im-repo]',
    );
  if (befehl === 'neu') return neu(pfad, rest.includes('--auch-im-repo'));
  const datei = dateiLesen(pfad);
  if (befehl === 'oeffentlich') {
    const o = oeffentlichAus(datei);
    console.log(JSON.stringify(o, null, 2));
    return;
  }
  const { privat, oeffentlich } = await entschluessele(datei, await passphraseHolen(false));
  if (!(await paarPasst(privat, oeffentlich)))
    throw new Error('Privater und öffentlicher Schlüssel passen nicht zusammen.');
  console.log('ok');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : 'Fehler.');
    process.exit(1);
  });
}
