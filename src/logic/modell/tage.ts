// Day arithmetic on `JJJJ-MM-TT` (UTC, so no daylight saving shifts). Pure.
import type { Tag } from './typen';

/** Whole days from `von` to `bis` (both `JJJJ-MM-TT`). */
export function tageZwischen(von: Tag, bis: Tag): number {
  return Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / 86_400_000);
}

export function tagPlus(tag: Tag, tage: number): Tag {
  const d = new Date(`${tag}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}
