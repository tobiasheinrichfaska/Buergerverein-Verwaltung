// Signing and checking an exchange file (after the the original app's `krypto/unterschrift.ts`: ECDSA
// P-256 with SHA-256, IEEE-P1363 signatures). The signature covers everything of the package except
// itself (see `signaturBytes`), so the sender, the checksum and every change are bound to the key.
import {
  signaturBytes,
  type Absender,
  type Austauschpaket,
  type Signierer,
} from '../abgleich/austausch';
import { base64url, fromBase64url } from './base64url';
import { fingerabdruck, oeffentlichImportieren, SIGNATUR_ALGO } from './geraetecode';
import type { Geraetecode } from './geraetecode';
import type { VertrautesGeraet } from './vertraute';

const ECDSA = { name: SIGNATUR_ALGO.name, hash: 'SHA-256' } as const;

/** A signer from a device's code and its (non-extractable) secret signing key. */
export function signiererAus(code: Geraetecode, privat: CryptoKey): Signierer {
  const absender: Absender = {
    kennung: code.kennung,
    name: code.name,
    signaturSchluessel: code.signaturSchluessel,
    tauschSchluessel: code.tauschSchluessel,
  };
  return {
    absender,
    signieren: async (bytes) =>
      base64url(new Uint8Array(await crypto.subtle.sign(ECDSA, privat, bytes as BufferSource))),
  };
}

export type EchtheitArt = 'bestaetigt' | 'unbekannt' | 'unsigniert' | 'gefaelscht';

export interface Echtheit {
  readonly art: EchtheitArt;
  /** The sender as the file names it (not for `unsigniert`). */
  readonly absender?: Absender;
  /** Fingerprint of the sender's key (for `bestaetigt`, `unbekannt`). */
  readonly fingerabdruck?: string;
  /** The name to show: the trusted entry's own name when known, else the file's claim. */
  readonly name?: string;
  /** In words, for `gefaelscht`: why. */
  readonly grund?: string;
}

const gefaelscht = (grund: string): Echtheit => ({ art: 'gefaelscht', grund });

/**
 * Judges a package that `austauschLesen` has already read (so its checksum is right):
 * - `unsigniert`: no sender, no signature (older files);
 * - `gefaelscht`: signature invalid, or the sender's id and key contradict a trusted device;
 * - `bestaetigt`: valid signature by a trusted device;
 * - `unbekannt`: valid signature by a key not trusted yet — compare the fingerprint first.
 */
export async function echtheitPruefen(
  paket: Austauschpaket,
  vertraute: readonly VertrautesGeraet[],
): Promise<Echtheit> {
  const { absender, signatur, ...rest } = paket;
  if (absender === undefined && signatur === undefined) {
    // once devices are trusted, an unsigned file is a downgrade (a forger just leaves the signature out)
    if (vertraute.length > 0)
      return gefaelscht(
        'Die Datei trägt keine Signatur, obwohl vertraute Geräte eingerichtet sind. Sie wird nicht angenommen.',
      );
    return { art: 'unsigniert' };
  }
  if (absender === undefined || signatur === undefined)
    return gefaelscht('Absender und Signatur gehören zusammen.');
  const key = await oeffentlichImportieren(absender.signaturSchluessel, 'signatur');
  if (!key) return gefaelscht('Der Schlüssel des Absenders ist ungültig.');
  const gueltig = await crypto.subtle
    .verify(
      ECDSA,
      key,
      fromBase64url(signatur),
      signaturBytes({ ...rest, absender }) as BufferSource,
    )
    .catch(() => false);
  if (!gueltig)
    return gefaelscht('Die Signatur stimmt nicht – die Datei wurde verändert oder gefälscht.');
  // the device name the proposals will carry must be the signer's own
  if (paket.geraet !== absender.name)
    return gefaelscht('Das Gerät im Paket passt nicht zum unterschriebenen Absender.');
  if (!(await oeffentlichImportieren(absender.tauschSchluessel, 'tausch')))
    return gefaelscht('Der Tauschschlüssel des Absenders ist ungültig.');
  const alsKennung = vertraute.find((g) => g.kennung === absender.kennung);
  const alsSchluessel = vertraute.find((g) => g.signaturSchluessel === absender.signaturSchluessel);
  const fp = await fingerabdruck(absender);
  if (alsKennung || alsSchluessel) {
    const v = alsKennung ?? alsSchluessel;
    if (
      !v ||
      alsKennung?.signaturSchluessel !== absender.signaturSchluessel ||
      alsSchluessel?.kennung !== absender.kennung
    )
      return gefaelscht(
        'Die Absenderangabe passt nicht zum Schlüssel (Kennung und Schlüssel eines vertrauten Geräts stimmen nicht überein).',
      );
    // the trusted entry also fixes the key-agreement key: a file may not announce another one
    if (v.tauschSchluessel !== absender.tauschSchluessel)
      return gefaelscht(
        'Der Tauschschlüssel des Absenders weicht von dem des vertrauten Geräts ab.',
      );
    return { art: 'bestaetigt', absender, fingerabdruck: await fingerabdruck(v), name: v.name };
  }
  return { art: 'unbekannt', absender, fingerabdruck: fp, name: absender.name };
}

/** The reason note for each proposal taken in from a file (`grund`). */
export function echtheitHinweis(e: Echtheit): string {
  switch (e.art) {
    case 'bestaetigt':
      return `Echtheit: Gerät bestätigt: ${e.name ?? '?'} (${e.fingerabdruck ?? ''}) – Inhalt bitte prüfen`;
    case 'unbekannt':
      return `Echtheit: nicht geprüft – laut Datei von ${e.name ?? '?'}, Prüfcode ${e.fingerabdruck ?? ''}`;
    case 'unsigniert':
      return 'Echtheit: nicht prüfbar (Datei ohne Signatur)';
    case 'gefaelscht':
      return 'Echtheit: Fälschung';
  }
}
