export function pruefeSchluesselText(text: string): string[];
export function pruefeRelease(dateien: Record<string, string>): {
  ok: boolean;
  meldungen: string[];
};
