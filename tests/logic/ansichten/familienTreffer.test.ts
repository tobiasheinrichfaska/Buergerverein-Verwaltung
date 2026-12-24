import { describe, expect, it } from 'vitest';
import { familienTreffer, type Mitgliedszeile } from '../../../src/logic/ansichten/mitgliederliste';

const zeile = (
  personId: string,
  mitgliedschaftId: string,
  rolle: string,
  aktiv = true,
): Mitgliedszeile => ({
  personId,
  mitgliedschaftId,
  nummer: mitgliedschaftId,
  nachname: personId,
  vorname: '',
  ort: '',
  art: 'familie',
  rolle,
  eintritt: '',
  austritt: '',
  geloescht: '',
  aktiv,
});

describe('hits of the family search', () => {
  const liste = [
    // an old membership of the person comes first in the list
    zeile('anna', 'alt', 'haupt', false),
    zeile('anna', 'neu', 'partner'),
    zeile('berta', 'neu', 'haupt'),
    zeile('carl', 'eigen', 'kind'),
    zeile('dora', 'x', 'haupt'),
  ];
  const eigen = { personId: 'dora', mitgliedschaftId: 'eigen' };

  it('as a target for re-hanging: each running membership once, its head named, never the own one', () => {
    expect(
      familienTreffer(liste, 'umhaengen', eigen).map((z) => [z.mitgliedschaftId, z.personId]),
    ).toEqual([
      ['neu', 'berta'],
      ['x', 'dora'],
    ]);
  });

  it('for taking somebody in: each other person once', () => {
    expect(familienTreffer(liste, 'aufnehmen', eigen).map((z) => z.personId)).toEqual([
      'anna',
      'berta',
      'carl',
    ]);
  });
});
