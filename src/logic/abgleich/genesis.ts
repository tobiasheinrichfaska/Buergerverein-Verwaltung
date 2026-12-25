// The genesis transaction : the very first change of a club. It
// defines the club's id (field `vereinskennung` of the object `verein`), the first user with all rights
// and the first device (the device that signs it). Applying accepts it once (`anwenden.ts`: a second
// genesis is rejected). `genesisTeile` builds the parts for `vorgangErzeugen` (art `genesis`, `verein` =
// the same club id, `geraet`/`benutzer` = the first device and user); the signature key of the new device
// is in the parts, so a device that knows nothing yet can check the signature (`signaturSchluesselFuer`).
import type { Wer } from '../modell/bestand';
import type { Eintrag, Wert } from '../modell/typen';
import { alleRechte, rechteAlsText, rechteObjektId } from '../rechte/rechte';
import type { GeraeteDaten } from '../rechte/geraeteVerwalten';
import { kennungNormal } from '../benutzer/regeln';
import { KENNUNG_FELD, VEREIN_OBJEKT } from '../modell/verein';
import { STATUS_AKTIV, benutzerObjektId, geraetObjektId } from '../rechte/vertrauen';
import type { TeilInhalt } from './vorgang';

export interface GenesisEingabe {
  /** The club's id (random, chosen by the first device). */
  readonly vereinskennung: string;
  readonly benutzer: { readonly kennung: string; readonly name: string };
  /** The first device; `kennung` is the device id the transaction is signed with. */
  readonly geraet: GeraeteDaten;
  readonly wer: Wer;
  /** The object `verein` exists already (e.g. from an import): it is not created again. */
  readonly vereinVorhanden?: boolean;
}

/** The parts of the genesis transaction, in the order they are applied. */
export function genesisTeile(e: GenesisEingabe): TeilInhalt[] {
  const eintrag = (wert: Wert): Eintrag => ({
    wert,
    erfasstAm: e.wer.am,
    quelle: 'app',
    ...(e.wer.von !== undefined ? { erfasstVon: e.wer.von } : {}),
    ...(e.wer.geraet !== undefined ? { geraet: e.wer.geraet } : {}),
  });
  const feld = (objektId: string, f: string, wert: Wert): TeilInhalt => ({
    typ: 'feld',
    objektId,
    feld: f,
    vorher: [],
    nachher: [eintrag(wert)],
  });
  const benutzer = benutzerObjektId(e.benutzer.kennung);
  const geraet = geraetObjektId(e.geraet.kennung);
  const rechte = rechteObjektId(e.benutzer.kennung);
  return [
    ...(e.vereinVorhanden
      ? []
      : [{ typ: 'anlegen', objektId: VEREIN_OBJEKT, objektart: 'verein', bezug: {} } as const]),
    feld(VEREIN_OBJEKT, KENNUNG_FELD, e.vereinskennung),
    { typ: 'anlegen', objektId: benutzer, objektart: 'benutzer', bezug: {} },
    feld(benutzer, 'name', e.benutzer.name),
    feld(benutzer, 'status', STATUS_AKTIV),
    {
      typ: 'anlegen',
      objektId: geraet,
      objektart: 'geraet',
      bezug: {
        signaturSchluessel: e.geraet.signaturSchluessel,
        ...(e.geraet.tauschSchluessel !== undefined
          ? { tauschSchluessel: e.geraet.tauschSchluessel }
          : {}),
        ...(e.geraet.pruefcode !== undefined ? { pruefcode: e.geraet.pruefcode } : {}),
      },
    },
    feld(geraet, 'name', e.geraet.name),
    feld(geraet, 'benutzer', kennungNormal(e.benutzer.kennung)),
    feld(geraet, 'status', STATUS_AKTIV),
    { typ: 'anlegen', objektId: rechte, objektart: 'rechte', bezug: {} },
    feld(rechte, 'seiten', rechteAlsText(alleRechte())),
  ];
}
