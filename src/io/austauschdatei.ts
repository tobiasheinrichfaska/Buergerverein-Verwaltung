// The browser side of the exchange file: save a text as a download, read a picked file as text.

/** Offers a text as a file download. */
export function textSpeichern(name: string, inhalt: string): void {
  const url = URL.createObjectURL(new Blob([inhalt], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const textLesen = (datei: Blob): Promise<string> => datei.text();
