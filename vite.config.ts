import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import type { Plugin } from 'vite';
import { cspOptionsFor, TESTBEREICH_MODE, withCsp, type CspOptions } from './src/build/csp.ts';
import { standOf } from './src/build/stand.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/**
 * The Content-Security-Policy with the hashes of what the single-file step inlined — applied to the
 * written file, because that step inlines during generateBundle after the other plugins. No network
 * until the club's server exists.
 */
function contentSecurityPolicy(options: CspOptions): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    writeBundle: (output, bundle) => {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.html') || !output.dir) continue;
        const path = join(output.dir, file.fileName);
        writeFileSync(path, withCsp(readFileSync(path, 'utf8'), options));
      }
    },
  };
}

// An import module is built in when its files are there (the club's private build: SPG-Verein 4);
// the public copy has none and gets the empty stand-ins.
const hier = (pfad: string) => fileURLToPath(new URL(pfad, import.meta.url));
const modulDa = existsSync(hier('./src/logic/import/spg/modul.ts'));
const testbereichDa = existsSync(hier('./src/testbereichStart.tsx'));
const importAlias = (mode: string) => [
  {
    find: /^bv-testbereich$/,
    replacement: hier(
      testbereichDa && mode === TESTBEREICH_MODE
        ? './src/testbereichStart.tsx'
        : './src/testbereichLeer.ts',
    ),
  },
  {
    find: /^bv-import-modul$/,
    replacement: hier(
      modulDa ? './src/logic/import/spg/modul.ts' : './src/logic/import/modulLeer.ts',
    ),
  },
  {
    find: /^bv-import-seite$/,
    replacement: hier(
      modulDa ? './src/ui/seiten/SpgEinlesen.tsx' : './src/ui/seiten/ImportLeer.tsx',
    ),
  },
];

const run = (args: readonly string[]) =>
  execFileSync('git', [...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), viteSingleFile(), contentSecurityPolicy(cspOptionsFor(mode))],
  // the import module and the shared test page are built in only where their files are (see `importAlias`)
  resolve: {
    alias: importAlias(mode),
  },
  // sw.js (public/) belongs to the live build only; the test area has no worker
  publicDir: mode === TESTBEREICH_MODE ? false : 'public',
  // the example club (an invented SPG backup) is built into the page as the factory default
  assetsInclude: ['**/*.zip', '**/*.gz'],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_STAND__: JSON.stringify(standOf(run)),
  },
  build: {
    target: 'es2022',
    // The preload polyfill uses fetch(), which the CSP forbids — everything is inlined anyway
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 5000,
  },
  server: { port: 5181, strictPort: true },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
    pool: 'forks',
    // the sync and backup tests run real key derivation; on a slow or loaded PC 5 s is not enough
    testTimeout: 120_000,
    globals: true,
  },
}));
