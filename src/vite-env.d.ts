/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __APP_STAND__: string;

interface ImportMetaEnv {
  /** Device lock: `an` (real server), `fake` (development), anything else = off. */
  readonly VITE_SPERRE?: string;
}
