/**
 * `openspec roots`: pure read-only discovery across local roots, declared
 * pointers/references, locally registered stores, and Git worktrees.
 */
import {
  discoverRoots,
  type DiscoveredChangeSummary,
  type DiscoveredRootEntry,
  type DiscoverRootsResult,
} from '../core/roots.js';
import { emitFailure, printJson } from './shared-output.js';

export interface RootsOptions {
  changes?: boolean;
  specs?: boolean;
  json?: boolean;
}

const FAILURE_PAYLOAD = { cwd: null, resolution: null, roots: [] };

function formatChangeLine(change: DiscoveredChangeSummary): string {
  const tasks =
    change.total_tasks > 0
      ? `${change.completed_tasks}/${change.total_tasks} tasks`
      : 'no tasks';
  return `${change.name} (${change.status}, ${tasks})`;
}

function formatRootTags(root: DiscoveredRootEntry): string {
  const tags: string[] = [];
  if (root.git.is_repository) {
    tags.push(root.git.branch ? `branch: ${root.git.branch}` : 'detached HEAD');
    if (root.git.worktree_count > 1) {
      tags.push(`${root.git.worktree_count} worktrees`);
    }
  } else {
    tags.push('non-git');
  }
  if (!root.accessible) {
    tags.push('inaccessible');
  } else if (!root.healthy) {
    tags.push('unhealthy');
  } else if (!root.writable) {
    tags.push('read-only');
  } else {
    tags.push('ok');
  }
  return tags.join(', ');
}

function printHumanRoots(result: DiscoverRootsResult): void {
  if (result.roots.length === 0) {
    console.log('No OpenSpec roots discovered.');
    if (result.status.length > 0) {
      console.log('');
      for (const diag of result.status) {
        console.log(`${diag.severity === 'error' ? 'Issue' : 'Note'}: ${diag.message}`);
        if (diag.fix) {
          console.log(`  Fix: ${diag.fix}`);
        }
      }
    }
    console.log('');
    console.log('Next:');
    console.log('  openspec init');
    console.log('  openspec store register <path>');
    console.log('  openspec list --root <path>');
    return;
  }

  console.log(`OpenSpec roots (${result.roots.length})`);
  if (result.resolution.state === 'resolved' && result.resolution.path) {
    const via =
      result.resolution.origin === 'declared' && result.resolution.declared_from
        ? `declared via ${result.resolution.declared_from} -> ${result.resolution.store_id}`
        : result.resolution.origin === 'global_default' && result.resolution.store_id
          ? `global default -> ${result.resolution.store_id}`
          : result.resolution.store_id
            ? `local root, alias '${result.resolution.store_id}'`
            : 'local root';
    console.log(`Active: ${result.resolution.path} (${via})`);
  } else if (result.resolution.state === 'broken') {
    console.log(`Active: none (broken ${result.resolution.origin} configuration)`);
  } else {
    console.log('Active: none (unconfigured in current directory)');
  }

  for (const root of result.roots) {
    console.log('');
    const label = root.store_id ? `${root.store_id}  ${root.path}` : root.path;
    console.log(`  [${root.relationship}] ${label}  (${formatRootTags(root)})`);

    if (root.references.length > 0) {
      console.log(`    References: ${root.references.join(', ')}`);
    }

    if (root.worktrees && root.worktrees.length > 1) {
      console.log('    Worktrees:');
      for (const wt of root.worktrees) {
        const wtBranch = wt.branch ? `[${wt.branch}]` : '[detached]';
        const markers: string[] = [];
        if (wt.is_current) markers.push('current');
        if (wt.is_main) markers.push('main');
        if (!wt.accessible) markers.push('inaccessible');
        else if (!wt.healthy) markers.push('unhealthy');
        else if (!wt.writable) markers.push('read-only');
        else markers.push('ok');
        console.log(`      - ${wt.path}  ${wtBranch}  (${markers.join(', ')})`);
        if (wt.changes && wt.changes.length > 0) {
          for (const change of wt.changes) {
            console.log(`          change: ${formatChangeLine(change)}`);
          }
        }
      }
    } else if (root.changes && root.changes.length > 0) {
      console.log('    Changes:');
      for (const change of root.changes) {
        console.log(`      - ${formatChangeLine(change)}`);
      }
    }

    if (root.specs && root.specs.length > 0) {
      console.log('    Specs:');
      for (const spec of root.specs) {
        console.log(spec.summary ? `      - ${spec.id}: ${spec.summary}` : `      - ${spec.id}`);
      }
    }

    for (const diag of root.status) {
      console.log(`    ${diag.severity === 'error' ? 'Issue' : 'Note'}: ${diag.message}`);
      if (diag.fix) {
        console.log(`      Fix: ${diag.fix}`);
      }
    }
  }

  if (result.status.length > 0) {
    console.log('');
    for (const diag of result.status) {
      console.log(`${diag.severity === 'error' ? 'Issue' : 'Note'}: ${diag.message}`);
      if (diag.fix) {
        console.log(`  Fix: ${diag.fix}`);
      }
    }
  }
}

export async function rootsCommand(options: RootsOptions = {}): Promise<void> {
  try {
    const result = await discoverRoots({
      includeChanges: options.changes === true,
      includeSpecs: options.specs === true,
    });

    if (options.json) {
      printJson(result);
      return;
    }

    printHumanRoots(result);
  } catch (error) {
    emitFailure(options.json, FAILURE_PAYLOAD, error, 'roots_failed');
  }
}
