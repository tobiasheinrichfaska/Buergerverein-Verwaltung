// Which page's write right a change needs: `seiteVon(objektart, feld, objektId)`.
// Derived from the table of actions the pages already use (`rechte/aktionen.ts`, `AKTION_SEITE`), so the
// right that lets a user change something in the app is the right the applying step asks for. The result
// is a list: the right of ANY of the pages is enough (as in `AKTION_SEITE`). `'rechte-verwalten'` is the
// special right „manage users and rights“.
import type { Objektart } from '../modell/typen';
import { AKTION_SEITE } from '../rechte/aktionen';
import type { RechteSeitenId } from '../rechte/seiten';

export type SeitenAnforderung = readonly RechteSeitenId[] | 'rechte-verwalten';

const aktion = (name: string): RechteSeitenId[] => [...(AKTION_SEITE[name] ?? [])];
const vereinige = (...l: RechteSeitenId[][]): RechteSeitenId[] => [...new Set(l.flat())];

/**
 * The pages whose write right allows changing `feld` of an object of kind `art` (or creating it:
 * `feld` undefined). Differences from the draft's table, kept on purpose: bank accounts and mandates
 * also accept the right of „mitglieder“ (the member detail page edits them today), fee assignments
 * also accept „mitglieder“ (action `beitrag-zuordnen`), consents belong to „datenschutz“ (action
 * `einwilligung.erteilen`).
 */
export function seiteVon(art: Objektart, feld?: string, objektId?: string): SeitenAnforderung {
  switch (art) {
    case 'rechte':
    case 'benutzer':
      return 'rechte-verwalten';
    case 'geraet':
      // creating a device and assigning it to a user lets that user act from it: special right; the
      // status (block) and the name are the device page's business
      return feld === 'status' || feld === 'name' ? aktion('geraet-sperren') : 'rechte-verwalten';
    case 'schluessel':
      // a key change after a block (the page „Geräte“, like blocking itself); never changed afterwards
      return aktion('geraet-sperren');
    case 'person':
      if (feld === 'zusammengefuehrtMit' || feld === 'keineDublette') return ['dubletten'];
      if (feld === 'anonymisiertAm') return aktion('person.anonymisieren');
      if (feld === 'geschwaerztAm') return aktion('person.schwaerzen');
      return aktion('feld-aendern');
    case 'anschrift':
    case 'kontakt':
    case 'teilnahme':
    case 'ehrung':
    case 'abteilung':
      return aktion('feld-aendern');
    case 'mitgliedschaft':
      // the right „Ohne Zahlart“ is for the Zahlart only, never for entry, exit or kind; the write right of
      // „Mitglieder“ may change the Zahlart too (owner decision 1)
      if (feld === 'zahlart')
        return vereinige(aktion('zahlart-nachtragen'), aktion('feld-aendern'));
      if (feld === 'zahlerPersonId') return vereinige(['mandate'], aktion('feld-aendern'));
      return aktion('feld-aendern');
    case 'bankverbindung':
      return vereinige(['mandate'], aktion('feld-aendern'));
    case 'mandat':
      // the mark of a returned debit is set by „Rückstände“ when the return is booked (decision 9)
      if (feld === 'ruecklastschriftAm')
        return vereinige(['mandate'], aktion('feld-aendern'), aktion('ruecklastschrift-buchen'));
      return vereinige(['mandate'], aktion('feld-aendern'));
    case 'beitragsart':
    case 'beitragssatz':
      return aktion('beitrag-aendern');
    case 'beitragszuordnung':
      return vereinige(['beitraege'], aktion('beitrag-zuordnen'));
    case 'kontobuchung':
      return ['beitraege', 'rueckstaende'];
    case 'mahnung':
      return ['laeufe'];
    case 'einzug':
      // a returned debit ends its noted item (`zurueck_<n>`), booked on „Rückstände“
      if (feld !== undefined && /^zurueck_\d+$/.test(feld))
        return vereinige(aktion('einzug-vermerken'), aktion('ruecklastschrift-buchen'));
      return aktion('einzug-vermerken');
    case 'dokument':
      return vereinige(aktion('dokument-aendern'), aktion('dokument-ablegen'));
    case 'einwilligung':
      return aktion('einwilligung.erteilen');
    case 'verein':
      return feld === 'dokumentarten' ? aktion('dokumentart-aendern') : ['vereinsdaten'];
    case 'auswertung':
      if (objektId === 'einstellungen') return aktion('einstellung-aendern');
      if (objektId === 'auswertung:geburtstage') return ['geburtstage'];
      if (objektId === 'auswertung:mahnwesen') return ['laeufe'];
      return aktion('auswertung.definieren');
  }
}
