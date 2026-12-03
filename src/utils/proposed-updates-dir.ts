import * as fs from 'node:fs';
import * as path from 'node:path';

/** Folder of a change that holds its proposed updates to specs other roots own. */
export const PROPOSED_UPDATES_DIR = 'spec-updates';

/**
 * The files of a change that propose an update to a spec another root owns:
 * `spec-updates/<reference>/<capability>/spec.md`, sorted.
 */
export function listProposedUpdateFiles(changeDir: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, depth: number): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.')) walk(path.join(dir, entry.name), depth + 1);
      } else if (depth >= 2 && entry.name === 'spec.md') {
        found.push(path.join(dir, entry.name));
      }
    }
  };
  walk(path.join(changeDir, PROPOSED_UPDATES_DIR), 0);
  return found.sort();
}

/**
 * True when a change proposes at least one update to a spec another root
 * owns. Such a change says what it changes in a spec, so it does not also
 * need a delta for its own root.
 */
export function hasProposedUpdates(changeDir: string): boolean {
  return listProposedUpdateFiles(changeDir).length > 0;
}
