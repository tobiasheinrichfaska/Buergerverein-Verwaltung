// Content-Security-Policy of the single HTML file (pattern from Fragebogen): the browser itself
// refuses every network connection, every foreign script and eval — whatever the code does. The
// inlined script and style are allowed by their SHA-256 hashes, computed after the single-file step.
// What a build may do beyond that (service worker, manifest, Treffpunkt origin) comes from its
// profile (profiles.ts).
import { createHash } from 'node:crypto';

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;
const STYLE = /<style\b([^>]*)>([\s\S]*?)<\/style>/g;

export interface CspOptions {
  /** Origins the page may connect to; empty = none. */
  readonly connect: readonly string[];
  /** A service worker from the page's own origin (offline start of the installed page). */
  readonly serviceWorker: boolean;
  /** A web app manifest and its icons from the page's own origin. */
  readonly manifest: boolean;
  /**
   * The inlined Web Worker for the heavy sync steps (`io/arbeiter/`): a blob URL made by the page itself.
   * `blob:` here allows no network and no foreign code: the worker's text is part of the hashed page script.
   * Optional so a plain policy stays without it; both real builds switch it on.
   */
  readonly arbeiter?: boolean;
}

export const NO_NETWORK: CspOptions = { connect: [], serviceWorker: false, manifest: false };

/**
 * The live build: the signed-release service worker of its own origin and connections to its own
 * origin only (it reads `freigabe.json` and `sw.js`, and later talks to the exchange server on the
 * same subdomain) — never a foreign address.
 */
export const LIVE: CspOptions = {
  ...NO_NETWORK,
  connect: ["'self'"],
  serviceWorker: true,
  arbeiter: true,
};

/** The build mode that carries the shared test page (the private test environment's testrahmen). */
export const TESTBEREICH_MODE = 'testbereich';

/**
 * What a build of this mode may do: the live build none of it; the test area build may send its
 * report to its own origin (`/_zugang/bericht`) — nothing else.
 */
export function cspOptionsFor(mode: string): CspOptions {
  return mode === TESTBEREICH_MODE ? { ...NO_NETWORK, connect: ["'self'"], arbeiter: true } : LIVE;
}

function hashOf(text: string): string {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

/** The policy for these inline script and style hashes. */
export function cspFor(
  scriptHashes: readonly string[],
  styleHashes: readonly string[],
  options: CspOptions = NO_NETWORK,
): string {
  return [
    "default-src 'none'",
    `script-src ${scriptHashes.join(' ')}`,
    `style-src ${styleHashes.join(' ')}`,
    options.manifest ? "img-src 'self' data: blob:" : 'img-src data: blob:',
    // voice messages play from the device's own stored files (2026-11-11)
    'media-src blob:',
    'font-src data:',
    `connect-src ${options.connect.length > 0 ? options.connect.join(' ') : "'none'"}`,
    `worker-src ${[options.serviceWorker ? "'self'" : '', options.arbeiter ? 'blob:' : ''].filter(Boolean).join(' ') || "'none'"}`,
    ...(options.manifest ? ["manifest-src 'self'"] : []),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/**
 * Inserts the policy as the first element after `<meta charset>`. Refuses a page that loads a
 * script or stylesheet from outside or already carries a policy — the single file must not.
 */
export function withCsp(html: string, options: CspOptions = NO_NETWORK): string {
  if (/<meta[^>]+http-equiv=["']?Content-Security-Policy/i.test(html)) {
    throw new Error('The page already has a Content-Security-Policy');
  }
  if (/<link\b[^>]*rel=["']?stylesheet/i.test(html)) {
    throw new Error('The page loads a stylesheet from outside');
  }
  const scripts = [...html.matchAll(SCRIPT)];
  if (scripts.some((match) => /\bsrc\s*=/i.test(match[1] ?? ''))) {
    throw new Error('The page loads a script from outside');
  }
  if (scripts.length === 0) throw new Error('The page has no inline script');
  const styles = [...html.matchAll(STYLE)];
  const policy = cspFor(
    scripts.map((match) => hashOf(match[2] ?? '')),
    styles.map((match) => hashOf(match[2] ?? '')),
    options,
  );
  const charset = /<meta charset="UTF-8" \/>|<meta charset="utf-8">/i.exec(html);
  if (!charset) throw new Error('The page has no <meta charset>');
  const at = charset.index + charset[0].length;
  return `${html.slice(0, at)}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />${html.slice(at)}`;
}
