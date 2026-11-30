// The club's tree and texts for the shared wheels (`rad-navi`): the conversion keeps every node and
// page, and the wheels render the club's areas.
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { DEFAULT_TEXTS, WheelNav, pagesIn, pathTo } from 'rad-navi';
import { describe, expect, it } from 'vitest';
import { BAUM, seitenIn, wegZu } from '../../src/logic/navigation/baum';
import { alsNavNode, RAD_TEXTE } from '../../src/ui/radBaum';

describe('club tree for the wheels', () => {
  it('keeps every page in order, once per area it stands in', () => {
    expect(pagesIn(alsNavNode(BAUM))).toEqual(seitenIn(BAUM));
  });

  it('keeps the node ids (the way to a page is the same)', () => {
    const tree = alsNavNode(BAUM);
    for (const seite of seitenIn(BAUM)) {
      const bereich = BAUM.kinder?.find((b) => b.kinder?.some((k) => k.seite === seite));
      const id = `${bereich?.id}/${seite}`;
      expect(pathTo(tree, id).map((n) => n.id)).toEqual(wegZu(BAUM, id).map((n) => n.id));
    }
  });

  it('passes the planned mark on and adds nothing', () => {
    const geplant = { id: 'x', name: 'X', seite: 'hilfe' as const, geplant: true as const };
    expect(alsNavNode(geplant)).toEqual({ id: 'x', name: 'X', page: 'hilfe', planned: true });
    expect(alsNavNode({ id: 'y', name: 'Y' })).toEqual({ id: 'y', name: 'Y' });
  });

  it('has a German text for every text of the wheels', () => {
    expect(Object.keys(RAD_TEXTE).sort()).toEqual(Object.keys(DEFAULT_TEXTS).sort());
    expect(RAD_TEXTE.placeholder('Mitglieder')).toBe('Hier kommt die Seite „Mitglieder“ hin.');
  });

  it('renders the wheels with the club areas', () => {
    const html = renderToString(
      createElement(WheelNav, {
        tree: alsNavNode(BAUM),
        startArea: 'mitglieder',
        texts: RAD_TEXTE,
      }),
    );
    expect(html).toContain('Mitglieder');
    expect(html).toContain('Beiträge');
  });
});
