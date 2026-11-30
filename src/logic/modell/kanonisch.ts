/**
 * JSON with sorted keys (undefined values left out): the same content always gives the same text,
 * whatever the key order. Shared by the exchange file, the signed transactions and the comparison of
 * entry lists (`gleich`).
 */
export function kanonisch(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(kanonisch).join(',')}]`;
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${kanonisch(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}
