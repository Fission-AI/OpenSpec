import { promises as fs } from 'fs';
import path from 'path';
import { getTaskProgressForChange, formatTaskStatus } from '../utils/task-progress.js';
import { readFileSync, type Dirent } from 'fs';
import { MarkdownParser } from './parsers/markdown-parser.js';
import type { RootOutput } from './root-selection.js';
import { discoverSpecFiles } from '../utils/spec-discovery.js';
import {
  describeNestedChange,
  findNestedChanges,
  type NestedChangeFinding,
} from '../utils/nested-change.js';
import { discoverStoreChanges } from './store/worktrees.js';

interface ChangeInfo {
  name: string;
  completedTasks: number;
  totalTasks: number;
  lastModified: Date;
  archived: boolean;
  /** Set when the entry is a namespace folder rather than a change (#1846). */
  nested?: string[];
  /** Set when the change lives in an isolated linked Git worktree of a store. */
  workspacePath?: string;
  branch?: string | null;
  isolated?: true;
  ambiguous?: true;
}

interface ListOptions {
  sort?: 'recent' | 'name';
  json?: boolean;
  root?: RootOutput;
  archived?: boolean;
  all?: boolean;
}

function isMissingPathError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
  );
}

/**
 * An entry that cannot be dated because it no longer resolves: it was removed
 * after `readdir` listed it, or it is a symlink whose target is missing (an
 * Emacs `.#file` lock) or that loops back on itself.
 */
function isUnresolvableEntryError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ELOOP';
}

async function readChangeDirectoryEntries(changesDir: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(changesDir, { withFileTypes: true });
  } catch (error) {
    if (isMissingPathError(error)) return [];
    throw error;
  }
}

/**
 * Get the most recent modification time of any file in a directory (recursive).
 * Falls back to the directory's own mtime if no files are found.
 * Archived links use their own mtime: moving a change can break relative targets.
 */
async function getLastModified(dirPath: string, archived: boolean = false): Promise<Date> {
  let latest: Date | null = null;

  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      try {
        if (entry.isDirectory()) {
          await walk(fullPath);
        } else {
          const stat = archived && entry.isSymbolicLink()
            ? await fs.lstat(fullPath)
            : await fs.stat(fullPath);
          if (latest === null || stat.mtime > latest) {
            latest = stat.mtime;
          }
        }
      } catch (error) {
        // Skip the one entry rather than fail the listing of every change.
        if (!isUnresolvableEntryError(error)) throw error;
      }
    }
  }

  await walk(dirPath);

  // If no files found, use the directory's own modification time
  if (latest === null) {
    const dirStat = await fs.stat(dirPath);
    return dirStat.mtime;
  }

  return latest;
}

/**
 * Format a date as relative time (e.g., "2 hours ago", "3 days ago")
 */
function formatRelativeTime(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffDays > 30) {
    return date.toLocaleDateString();
  } else if (diffDays > 0) {
    return `${diffDays}d ago`;
  } else if (diffHours > 0) {
    return `${diffHours}h ago`;
  } else if (diffMins > 0) {
    return `${diffMins}m ago`;
  } else {
    return 'just now';
  }
}

export class ListCommand {
  async execute(targetPath: string = '.', mode: 'changes' | 'specs' = 'changes', options: ListOptions = {}): Promise<void> {
    const { sort = 'recent', json = false, root, archived = false, all = false } = options;

    if (mode === 'specs' && (archived || all)) {
      throw new Error('--archived and --all can only be used when listing changes.');
    }

    if (mode === 'changes') {
      const changesDir = path.join(targetPath, 'openspec', 'changes');
      const archiveDir = path.join(changesDir, 'archive');
      const includeArchived = archived || all;
      const storeDiscovery = await discoverStoreChanges(targetPath);

      // Read the parent even for --archived: Windows can report ENOENT for
      // changes/archive when changes is a file, hiding a malformed root.
      const entries = await readChangeDirectoryEntries(changesDir);
      const primaryActiveDirs = !archived || all ? entries
        .filter(entry => entry.isDirectory() && entry.name !== 'archive')
        .map(entry => {
          const discovered = storeDiscovery.activeChanges.get(entry.name);
          if (discovered && discovered.workspacePath !== storeDiscovery.primaryRoot && !discovered.ambiguous) {
            return {
              name: entry.name,
              parent: path.join(discovered.workspacePath, 'openspec', 'changes'),
              rootDir: discovered.workspacePath,
              archived: false,
              isolated: true as const,
              branch: discovered.branch,
              workspacePath: discovered.workspacePath,
              ambiguous: false,
            };
          }
          return {
            name: entry.name,
            parent: changesDir,
            rootDir: targetPath,
            archived: false,
            isolated: undefined,
            branch: undefined,
            workspacePath: undefined,
            ambiguous: discovered?.ambiguous === true,
          };
        }) : [];

      const seenActive = new Set(primaryActiveDirs.map(entry => entry.name));
      const worktreeActiveDirs = !archived || all
        ? Array.from(storeDiscovery.activeChanges.values())
            .filter(entry => !seenActive.has(entry.name) && entry.workspacePath !== storeDiscovery.primaryRoot)
            .map(entry => ({
              name: entry.name,
              parent: path.join(entry.workspacePath, 'openspec', 'changes'),
              rootDir: entry.workspacePath,
              archived: false,
              isolated: true as const,
              branch: entry.branch,
              workspacePath: entry.workspacePath,
              ambiguous: entry.ambiguous,
            }))
        : [];
      const activeDirs = [...primaryActiveDirs, ...worktreeActiveDirs];

      const archiveEntries = includeArchived ? await readChangeDirectoryEntries(archiveDir) : [];
      const primaryArchivedDirs = archiveEntries
        .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
        .map(entry => ({
          name: entry.name,
          parent: archiveDir,
          rootDir: targetPath,
          archived: true,
          isolated: undefined,
          branch: undefined,
          workspacePath: undefined,
          ambiguous: false,
        }));
      const seenArchived = new Set(primaryArchivedDirs.map(entry => entry.name));
      const worktreeArchivedDirs = includeArchived
        ? storeDiscovery.inactiveWorktrees.flatMap((wt) =>
            wt.archivedNames
              .filter((archName) => !seenArchived.has(archName))
              .map((archName) => ({
                name: archName,
                parent: path.join(wt.path, 'openspec', 'changes', 'archive'),
                rootDir: wt.path,
                archived: true,
                isolated: true as const,
                branch: wt.branch,
                workspacePath: wt.path,
                ambiguous: false,
              }))
          )
        : [];
      const archivedDirs = [...primaryArchivedDirs, ...worktreeArchivedDirs];
      const changeDirs = [...activeDirs, ...archivedDirs];

      if (changeDirs.length === 0) {
        if (json) {
          console.log(JSON.stringify({ changes: [], ...(root ? { root } : {}) }, null, 2));
        } else {
          console.log(all ? 'No changes found.' : archived ? 'No archived changes found.' : 'No active changes found.');
        }
        return;
      }

      // Collect information about each change
      const changes: ChangeInfo[] = [];

      // A directory that only wraps nested change directories is still listed -
      // hiding it would hide a real change whenever the probe is wrong - but it
      // is listed as what it is, so the nesting stops failing silently (#1846).
      const nestedFindings = await findNestedChanges(
        changesDir,
        primaryActiveDirs.filter((d) => !d.isolated).map((changeDir) => changeDir.name)
      );
      const nestedByName = new Map<string, NestedChangeFinding>(
        nestedFindings.map((finding) => [finding.name, finding])
      );

      for (const changeDir of changeDirs) {
        const progress = await getTaskProgressForChange(changeDir.parent, changeDir.name, changeDir.rootDir);
        const changePath = path.join(changeDir.parent, changeDir.name);
        const lastModified = await getLastModified(changePath, changeDir.archived);
        changes.push({
          name: changeDir.name,
          completedTasks: progress.completed,
          totalTasks: progress.total,
          lastModified,
          archived: changeDir.archived,
          ...(!changeDir.archived && !changeDir.isolated && nestedByName.has(changeDir.name)
            ? { nested: nestedByName.get(changeDir.name)!.nested }
            : {}),
          ...(changeDir.isolated
            ? {
                isolated: true as const,
                workspacePath: changeDir.workspacePath,
                branch: changeDir.branch ?? null,
              }
            : {}),
          ...(changeDir.ambiguous ? { ambiguous: true as const } : {}),
        });
      }

      // Sort by preference (default: recent first)
      if (sort === 'recent') {
        changes.sort((a, b) => b.lastModified.getTime() - a.lastModified.getTime());
      } else {
        changes.sort((a, b) => a.name.localeCompare(b.name));
      }

      // JSON output for programmatic use
      if (json) {
        const jsonOutput = changes.map(c => ({
          name: c.name,
          completedTasks: c.completedTasks,
          totalTasks: c.totalTasks,
          lastModified: c.lastModified.toISOString(),
          status: c.totalTasks === 0 ? 'no-tasks' : c.completedTasks === c.totalTasks ? 'complete' : 'in-progress',
          ...(includeArchived ? { archived: c.archived } : {}),
          ...(c.nested ? { nested: c.nested } : {}),
          ...(c.isolated
            ? {
                isolated: true as const,
                workspacePath: c.workspacePath,
                branch: c.branch ?? null,
              }
            : {}),
          ...(c.ambiguous ? { ambiguous: true as const } : {}),
        }));
        // Additive: the entries keep their shape so existing consumers are
        // unaffected, and the nesting is reported alongside them.
        const warnings = nestedFindings.map((finding) => ({
          code: 'nested_change_directory',
          name: finding.name,
          nested: finding.nested,
          message: describeNestedChange(finding)
        }));
        console.log(JSON.stringify({
          changes: jsonOutput,
          ...(warnings.length > 0 ? { warnings } : {}),
          ...(root ? { root } : {})
        }, null, 2));
        return;
      }

      // Display results
      const groups = [
        { heading: 'Changes:', changes: changes.filter(change => !change.archived) },
        { heading: 'Archived Changes:', changes: changes.filter(change => change.archived) }
      ].filter(group => group.changes.length > 0);
      for (const [index, group] of groups.entries()) {
        if (index > 0) console.log('');
        console.log(group.heading);
        const padding = '  ';
        const nameWidth = Math.max(...group.changes.map(c => c.name.length));
        for (const change of group.changes) {
          const paddedName = change.name.padEnd(nameWidth);
          const status = change.nested
            ? 'not a change'
            : formatTaskStatus({ total: change.totalTasks, completed: change.completedTasks });
          const timeAgo = formatRelativeTime(change.lastModified);
          const branchTag = change.isolated && change.branch ? `  [${change.branch}]` : '';
          const ambigTag = change.ambiguous ? '  [ambiguous]' : '';
          console.log(`${padding}${paddedName}     ${status.padEnd(12)}  ${timeAgo}${branchTag}${ambigTag}`);
        }
      }
      for (const finding of nestedFindings) {
        console.log('');
        console.log(`Warning: ${describeNestedChange(finding)}`);
      }
      return;
    }

    // specs mode
    const specsDir = path.join(targetPath, 'openspec', 'specs');
    try {
      await fs.access(specsDir);
    } catch {
      if (json) {
        console.log(JSON.stringify({ specs: [], ...(root ? { root } : {}) }, null, 2));
      } else {
        console.log('No specs found.');
      }
      return;
    }

    const discovered = await discoverSpecFiles(specsDir);
    if (discovered.length === 0) {
      if (json) {
        console.log(JSON.stringify({ specs: [], ...(root ? { root } : {}) }, null, 2));
      } else {
        console.log('No specs found.');
      }
      return;
    }

    type SpecInfo = { id: string; requirementCount: number };
    const specs: SpecInfo[] = [];
    for (const { id, specFile } of discovered) {
      try {
        const content = readFileSync(specFile, 'utf-8');
        const parser = new MarkdownParser(content);
        const spec = parser.parseSpec(id);
        specs.push({ id, requirementCount: spec.requirements.length });
      } catch {
        // If spec cannot be read or parsed, include with 0 count
        specs.push({ id, requirementCount: 0 });
      }
    }

    specs.sort((a, b) => a.id.localeCompare(b.id));

    if (json) {
      console.log(JSON.stringify({ specs, ...(root ? { root } : {}) }, null, 2));
      return;
    }

    console.log('Specs:');
    const padding = '  ';
    const nameWidth = Math.max(...specs.map(s => s.id.length));
    for (const spec of specs) {
      const padded = spec.id.padEnd(nameWidth);
      console.log(`${padding}${padded}     requirements ${spec.requirementCount}`);
    }
  }
}
