// SHA-256, synchronous and pure. The applying step (`anwenden.ts`) must be a plain function without
// promises (the same input always gives the same output on every device), but the browser's
// `crypto.subtle.digest` is asynchronous. A test compares this with `crypto.subtle`.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

// Typed arrays read as plain numbers (no `undefined` branch in the hot loop; every index used is in range).
type Zahlen = { [i: number]: number };
const KZ = K as unknown as Zahlen;

/** SHA-256 of bytes. Full blocks are read straight from the input; only the padded tail is copied. */
export function sha256Bytes(daten: Uint8Array): Uint8Array {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]) as unknown as Zahlen;
  const laenge = daten.length;
  const voll = laenge - (laenge % 64);
  const restLaenge = laenge - voll;
  const endLaenge = restLaenge + 9 > 64 ? 128 : 64;
  const ende = new Uint8Array(endLaenge);
  ende.set(daten.subarray(voll));
  ende[restLaenge] = 0x80;
  const endAnsicht = new DataView(ende.buffer);
  endAnsicht.setUint32(endLaenge - 8, Math.floor(laenge / 0x20000000), false);
  endAnsicht.setUint32(endLaenge - 4, (laenge << 3) >>> 0, false);
  const eingabe = new DataView(daten.buffer, daten.byteOffset, daten.byteLength);
  const w = new Int32Array(64) as unknown as Zahlen;
  for (let off = 0; off < voll + endLaenge; off += 64) {
    const quelle = off < voll ? eingabe : endAnsicht;
    const q = off < voll ? off : off - voll;
    for (let i = 0; i < 16; i++) w[i] = quelle.getUint32(q + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15] as number;
      const w2 = w[i - 2] as number;
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) | 0;
    }
    let a = h[0] as number;
    let b = h[1] as number;
    let c = h[2] as number;
    let d = h[3] as number;
    let e = h[4] as number;
    let f = h[5] as number;
    let g = h[6] as number;
    let hh = h[7] as number;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + (KZ[i] as number) + (w[i] as number)) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] = ((h[0] as number) + a) | 0;
    h[1] = ((h[1] as number) + b) | 0;
    h[2] = ((h[2] as number) + c) | 0;
    h[3] = ((h[3] as number) + d) | 0;
    h[4] = ((h[4] as number) + e) | 0;
    h[5] = ((h[5] as number) + f) | 0;
    h[6] = ((h[6] as number) + g) | 0;
    h[7] = ((h[7] as number) + hh) | 0;
  }
  const aus = new Uint8Array(32);
  const o = new DataView(aus.buffer);
  for (let i = 0; i < 8; i++) o.setUint32(i * 4, h[i] as number, false);
  return aus;
}

/** SHA-256 of the UTF-8 bytes of a text, as lower-case hex. */
export function sha256Hex(text: string): string {
  return [...sha256Bytes(new TextEncoder().encode(text))]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
}
