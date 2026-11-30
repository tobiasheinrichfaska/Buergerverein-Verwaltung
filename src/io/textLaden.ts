/** Offers a text as a file download (UTF-8, with a BOM when asked so that Excel reads umlauts). */
export function textLaden(
  dateiname: string,
  inhalt: string,
  mime = 'text/plain',
  bom = false,
): void {
  const blob = new Blob([bom ? '﻿' : '', inhalt], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = dateiname;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
