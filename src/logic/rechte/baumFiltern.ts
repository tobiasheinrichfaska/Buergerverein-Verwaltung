// The wheels show only pages the user may read: the tree is filtered when it is drawn (the tree
// itself in `navigation/baum.ts` stays as it is). Areas left without a page disappear.
import type { Knoten } from '../navigation/baum';

export function baumFiltern(baum: Knoten, erlaubt: (seite: string) => boolean): Knoten {
  if (baum.seite) return baum;
  const kinder: Knoten[] = [];
  for (const k of baum.kinder ?? []) {
    if (k.seite) {
      if (erlaubt(k.seite)) kinder.push(k);
    } else {
      const f = baumFiltern(k, erlaubt);
      if ((f.kinder ?? []).length > 0) kinder.push(f);
    }
  }
  return { ...baum, kinder };
}
