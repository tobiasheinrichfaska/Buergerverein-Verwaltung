// A user's key ring entry as text (what the club's server stores for him, opaque to it, ≤ 4 KB) and back. The
// reader is strict: anything but exactly this shape throws.
import { base64url, fromBase64url } from '../echtheit/base64url';
import { BUND_BYTES } from '../server/protokoll';
import { BundFehler, eintragPruefen, type BundEintrag } from './zugangseintrag';

const FORMAT = 'bv-bund-eintrag:1';

export function bundEintragAlsText(e: BundEintrag): string {
  const text = JSON.stringify({
    f: FORMAT,
    kennung: e.kennung,
    runden: e.runden,
    salt: base64url(e.salt),
    iv: base64url(e.iv),
    ct: base64url(e.ct),
  });
  if (text.length > BUND_BYTES)
    throw new BundFehler('Der Schlüsseleintrag ist für den Server zu groß.');
  return text;
}

export function bundEintragAusText(text: string, minRunden?: number): BundEintrag {
  let o: Record<string, unknown>;
  try {
    const v: unknown = JSON.parse(text);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error();
    o = v as Record<string, unknown>;
  } catch {
    throw new BundFehler('Der Schlüsseleintrag vom Server ist nicht lesbar.');
  }
  if (
    o.f !== FORMAT ||
    typeof o.salt !== 'string' ||
    typeof o.iv !== 'string' ||
    typeof o.ct !== 'string'
  )
    throw new BundFehler('Der Schlüsseleintrag vom Server ist nicht lesbar.');
  try {
    // checks every field (lengths, rounds, identifier)
    return eintragPruefen(
      {
        kennung: o.kennung,
        runden: o.runden,
        salt: fromBase64url(o.salt),
        iv: fromBase64url(o.iv),
        ct: fromBase64url(o.ct),
      },
      minRunden,
    );
  } catch {
    throw new BundFehler('Der Schlüsseleintrag vom Server ist nicht lesbar.');
  }
}
