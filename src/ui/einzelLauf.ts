// UI-15: an action that must not run twice at once (a double click on „Mitglied anlegen“ created two members
// while the first write was still under way). The latch is taken synchronously, before any await, so a
// second click is refused even before React has re-rendered the disabled button.

export interface EinzelLauf {
  /** `false` when a run is already under way; else takes the latch. */
  starten(): boolean;
  ende(): void;
}

export function einzelLauf(): EinzelLauf {
  let laeuft = false;
  return {
    starten: () => {
      if (laeuft) return false;
      laeuft = true;
      return true;
    },
    ende: () => {
      laeuft = false;
    },
  };
}

/** Runs `tun` unless a run of the same latch is under way; the latch is freed however `tun` ends. */
export async function einzeln(lauf: EinzelLauf, tun: () => Promise<void>): Promise<void> {
  if (!lauf.starten()) return;
  try {
    await tun();
  } finally {
    lauf.ende();
  }
}
