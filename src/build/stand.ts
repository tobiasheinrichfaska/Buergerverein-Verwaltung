// The build's "Stand": the short commit, so a tester's report names the exact build it ran on.
// A build from uncommitted changes says so; without git: "unbekannt".

/** Runs git with the given arguments and returns its output; throws when git fails. */
export type RunGit = (args: readonly string[]) => string;

export function standOf(git: RunGit): string {
  try {
    const commit = git(['rev-parse', '--short=7', 'HEAD']).trim();
    if (!/^[0-9a-f]{7,40}$/.test(commit)) return 'unbekannt';
    const changed = git(['status', '--porcelain', '--untracked-files=no']).trim() !== '';
    return changed ? `${commit}+geändert` : commit;
  } catch {
    return 'unbekannt';
  }
}
