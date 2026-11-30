// Local day and time (the club and its SPG timestamps are in German local time, not UTC).
const z = (n: number) => String(n).padStart(2, '0');

/** Today as `JJJJ-MM-TT` in local time. */
export function heute(d = new Date()): string {
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

/** Now as `JJJJ-MM-TTTHH:MM:SS` in local time (like SPG's timestamps). */
export function jetzt(d = new Date()): string {
  return `${heute(d)}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}
