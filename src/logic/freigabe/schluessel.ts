// The public key of the signed releases of the live build.
//
// PLACEHOLDER: this is NOT a real key. Nobody holds its private part, so nothing can be signed with
// it, and signing is refused while `FREIGABE_PLATZHALTER` is true.
// On the admin PC: create an ECDSA P-256 key pair (the private part stays on that PC, never in the repo),
// put the public part here AND into public/sw.js, set `FREIGABE_PLATZHALTER` to false.
// tests/build/sw.test.ts keeps both keys equal and checks the flag against the key.
// A new key means every installed app needs the new one before the next release.
export const FREIGABE_PLATZHALTER = true;

/** The public x coordinate of the placeholder, to tell it from a real key. */
export const PLATZHALTER_X = 'AMnq9xxey8rxMytSnJjYQOOJ94yw5e5yBsEJbYzP15Y';

export const FREIGABE_SCHLUESSEL = {
  kty: 'EC',
  crv: 'P-256',
  x: 'AMnq9xxey8rxMytSnJjYQOOJ94yw5e5yBsEJbYzP15Y',
  y: '4VVkSO8K0kFkqEAma-Tx46ikfnww7HMcxaUFSyz0EpM',
} as const;
