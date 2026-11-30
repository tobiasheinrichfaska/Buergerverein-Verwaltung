import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const skript = fileURLToPath(new URL('../../scripts/zweigregel.mjs', import.meta.url));

function lauf(ziel: string, quelle: string, quellRepo = 'a/b'): number {
  try {
    execFileSync(process.execPath, [skript], {
      env: {
        ...process.env,
        PR_ZIEL: ziel,
        PR_QUELLE: quelle,
        REPO: 'a/b',
        PR_QUELL_REPO: quellRepo,
      },
      stdio: 'pipe',
    });
    return 0;
  } catch (e) {
    return (e as { status: number }).status;
  }
}

describe('Zweigregel', () => {
  it('lässt nur „test“ aus diesem Repo nach „main“', () => {
    expect(lauf('main', 'test')).toBe(0);
    expect(lauf('main', 'claude/neue-funktion')).toBe(1);
    expect(lauf('main', 'test', 'fremd/b')).toBe(1);
  });

  it('schränkt Pull Requests nach „test“ nicht ein', () => {
    expect(lauf('test', 'claude/neue-funktion')).toBe(0);
  });

  it('ist im Workflow verdrahtet, und „test“ wird bei jedem Push geprüft', () => {
    const workflow = readFileSync(
      new URL('../../.github/workflows/tests.yml', import.meta.url),
      'utf8',
    );
    expect(workflow).toContain('node scripts/zweigregel.mjs');
    expect(workflow).toContain('branches: [main, test]');
  });
});
