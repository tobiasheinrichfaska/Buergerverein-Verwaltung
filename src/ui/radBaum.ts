// The club's tree and texts for the shared wheel navigation (package `rad-navi`). The package takes
// its tree as input (`NavNode`: `children`, `page`); the club's own tree (`Knoten`) keeps its names
// because the rights layer works on it (`baumFiltern`, `darfSeiteLesen`).
import type { NavNode, WheelTexts } from 'rad-navi';
import type { Knoten } from '../logic/navigation/baum';

/** The club's tree in the shape the wheels take. */
export function alsNavNode(k: Knoten): NavNode {
  return {
    id: k.id,
    name: k.name,
    ...(k.kinder ? { children: k.kinder.map(alsNavNode) } : {}),
    ...(k.seite ? { page: k.seite } : {}),
    ...(k.geplant ? { planned: true as const } : {}),
  };
}

/** The wheels' texts in German (the package's defaults are English). */
export const RAD_TEXTE: WheelTexts = {
  navigation: 'Navigation',
  path: 'Weg',
  jumpToTarget: 'Sprung zur vorgeschlagenen Seite',
  planned: ' (geplant)',
  neighbour: (name) => `Nebenan: ${name}`,
  backTo: (name) => `Zurück zu ${name}`,
  placeholderPlanned: 'Diese Seite ist geplant und kommt noch.',
  placeholder: (name) => `Hier kommt die Seite „${name}“ hin.`,
  backButton: (name) => `↩ Zurück zu ${name}`,
};
