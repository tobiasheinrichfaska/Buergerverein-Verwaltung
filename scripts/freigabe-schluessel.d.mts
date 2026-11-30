export type Jwk = { kty: string; crv: string; x: string; y: string; d?: string };
export type SchluesselDatei = {
  format: string;
  kdf: string;
  runden: number;
  salt: string;
  cipher: string;
  iv: string;
  chiffrat: string;
  oeffentlich: Jwk;
};
export const FORMAT: string;
export const MIN_RUNDEN: number;
export const MIN_PASSPHRASE: number;
export function generiere(): Promise<{ privat: Jwk; oeffentlich: Jwk }>;
export function verschluessele(
  privat: Jwk,
  oeffentlich: Jwk,
  passphrase: string,
  runden?: number,
): Promise<SchluesselDatei>;
export function entschluessele(
  datei: SchluesselDatei,
  passphrase: string,
): Promise<{ privat: Jwk; oeffentlich: Jwk }>;
export function oeffentlichAus(datei: SchluesselDatei): Jwk;
export function pruefeDatei(datei: unknown): void;
export function paarPasst(privat: Jwk, oeffentlich: Jwk): Promise<boolean>;
export function imRepo(pfad: string): boolean;
export function gitWurzel(ordner: string): string | null;
export function main(argv: string[]): Promise<void>;
