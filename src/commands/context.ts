/**
 * `openspec context` (slice 4.1): the working set a root's declarations
 * describe, as an agent brief (JSON), a human listing, or an editor
 * view (`--code-workspace`). Assembly is presentation over the Phase 3
 * relationship data; doctor is the health surface. The only write this
 * command can perform is the explicitly requested workspace file.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  resolveRootForCommand,
  type ResolvedOpenSpecRoot,
} from '../core/root-selection.js';
import { inspectRelationships } from '../core/relationship-health.js';
import {
  assembleWorkingSet,
  buildCodeWorkspaceJson,
  isAvailableMember,
  type WorkingSet,
  type WorkingSetMember,
} from '../core/working-set.js';
import {
  discoverPlanningContext,
  type PlanningContextDiscovery,
} from '../core/discovery.js';
import { StoreError } from '../core/store/errors.js';
import { emitFailure, printJson } from './shared-output.js';
import { gatherRelationshipData } from './shared-gather.js';

const FAILURE_PAYLOAD = { root: null, members: [] };

async function gatherWorkingSet(
  root: ResolvedOpenSpecRoot
): Promise<{ workingSet: WorkingSet; declaredReferenceCount: number }> {
  const data = await gatherRelationshipData(root);

  // Reuse the 3.6 composition for member classification; the
  // doctor-only wrong-turn detections and store facts are deliberately
  // absent — doctor is the health surface.
  const health = inspectRelationships({
    root,
    rootHealthy: data.rootInspection.healthy,
    rootStatus: data.rootInspection.diagnostics,
    referenceEntries: data.referenceEntries,
    registryUnreadable: data.registrySnapshot.unreadable,
  });

  return {
    workingSet: assembleWorkingSet({
      root,
      referenceEntries: data.referenceEntries,
      topLevelStatus: health.status,
    }),
    declaredReferenceCount: data.projectConfig?.references?.length ?? 0,
  };
}

function memberLine(member: WorkingSetMember): string {
  return `  ${member.id}  ${member.path}`;
}

function printHumanWorkingSet(workingSet: WorkingSet, declaredReferenceCount: number): void {
  const rootLabel = workingSet.root.store_id ?? path.basename(workingSet.root.path);
  console.log(`Working context for ${rootLabel} (${workingSet.root.path})`);
  console.log('');
  console.log('OpenSpec root');
  console.log(`  ${rootLabel}  ${workingSet.root.path}`);

  const availableStores = workingSet.members.filter(
    (member) => member.role === 'referenced_store' && isAvailableMember(member)
  );
  const unavailable = workingSet.members.filter((member) => !isAvailableMember(member));

  if (availableStores.length > 0) {
    console.log('');
    console.log('Referenced stores');
    for (const member of availableStores) {
      console.log(memberLine(member));
      if (member.fetch) {
        console.log(`    Fetch: ${member.fetch}`);
      }
    }
  }

  if (workingSet.members.length === 0) {
    console.log('');
    // Self-references are silently omitted from the index; an
    // emptied-by-omission set must not claim nothing was declared.
    console.log(
      declaredReferenceCount > 0
        ? 'Declared references all resolve to this root; the working set is this root alone.'
        : 'No references declared; the working set is this root alone.'
    );
  }

  if (unavailable.length > 0 || workingSet.status.length > 0) {
    console.log('');
    console.log('Not available on this machine');
    for (const member of unavailable) {
      if (member.status.length === 0) {
        console.log(`  - ${member.id}`);
        continue;
      }
      for (const diagnostic of member.status) {
        console.log(`  - ${member.id}: ${diagnostic.message}`);
        if (diagnostic.fix) {
          console.log(`    Fix: ${diagnostic.fix}`);
        }
      }
    }
    for (const diagnostic of workingSet.status) {
      console.log(`  Note: ${diagnostic.message}`);
      if (diagnostic.fix) {
        console.log(`  Fix: ${diagnostic.fix}`);
      }
    }
  }
}

function writeCodeWorkspace(
  workingSet: WorkingSet,
  outputPath: string,
  force: boolean
): void {
  const resolved = path.resolve(outputPath);
  if (fs.existsSync(resolved) && !force) {
    throw new StoreError(
      `Refusing to overwrite ${resolved}.`,
      'context_file_exists',
      {
        target: 'context.output',
        fix: `Pass --force to overwrite, or choose a different path.`,
      }
    );
  }
  const parent = path.dirname(resolved);
  if (!fs.existsSync(parent)) {
    throw new StoreError(
      `Output directory does not exist: ${parent}.`,
      'context_output_dir_missing',
      { target: 'context.output', fix: 'Create the directory first, or choose another path.' }
    );
  }

  const rootName = workingSet.root.store_id ?? path.basename(workingSet.root.path);
  fs.writeFileSync(resolved, buildCodeWorkspaceJson(workingSet, rootName));

  const available = workingSet.members.filter(isAvailableMember).length;
  const skipped = workingSet.members
    .filter((member) => !isAvailableMember(member))
    .map((member) => member.id);
  const summary =
    skipped.length > 0
      ? `Wrote ${resolved} (${available + 1} folders; not available: ${skipped.join(', ')})`
      : `Wrote ${resolved} (${available + 1} folders)`;
  // stderr keeps JSON stdout pure; for humans it reads inline.
  console.error(summary);
}

function printHumanDiscovery(discovery: PlanningContextDiscovery): void {
  console.log(`Available planning context from ${discovery.cwd}`);
  if (discovery.gitRoot) {
    const wtLabel = discovery.isGitWorktree ? ' (worktree)' : '';
    const branchLabel = discovery.gitBranch ? ` [${discovery.gitBranch}]` : '';
    console.log(`Workspace repo: ${discovery.gitRoot}${wtLabel}${branchLabel}`);
  }
  if (discovery.defaultLocation) {
    console.log(
      `Default location: ${discovery.defaultLocation.id} (${discovery.defaultLocation.reason})`
    );
  }

  if (discovery.locations.length === 0) {
    console.log('');
    console.log('No planning locations available. Run `openspec init` or register a store with `openspec store register <path>`.');
  } else {
    for (const loc of discovery.locations) {
      console.log('');
      const flags: string[] = [loc.kind];
      if (loc.isCurrentRepo) flags.push('current repo');
      if (loc.isDeclaredByCurrentRepo) flags.push('declared');
      if (loc.isReferenced) flags.push('referenced');
      if (loc.originMatch) flags.push('origin match');
      if (!loc.accessible) flags.push('inaccessible');
      else if (!loc.writable) flags.push('read-only');
      if (!loc.healthy && loc.accessible) flags.push('unhealthy');
      console.log(`${loc.id} (${flags.join(', ')})  ${loc.path}`);

      if (loc.changes.length > 0) {
        console.log('  Active changes:');
        for (const change of loc.changes) {
          const branchInfo = change.isolated && change.branch ? ` [${change.branch}]` : '';
          const ambig = change.ambiguous ? ' [AMBIGUOUS]' : '';
          console.log(`    - ${change.name} (${change.status})${branchInfo}${ambig}`);
        }
      }

      if (loc.specs.length > 0) {
        console.log(`  Specs (${loc.specs.length}${loc.specsTruncated ? '+' : ''}):`);
        for (const spec of loc.specs) {
          console.log(`    - ${spec.id}${spec.summary ? `: ${spec.summary}` : ''}`);
        }
      }

      if (loc.inactiveWorktrees.length > 0) {
        console.log('  Other workspaces:');
        for (const wt of loc.inactiveWorktrees) {
          const stateNotes: string[] = [wt.state];
          if (wt.isDirty) stateNotes.push('uncommitted');
          if (wt.mergedIntoPrimary === false) stateNotes.push('unmerged');
          else if (wt.mergedIntoPrimary === true && wt.isDirty === false) stateNotes.push('merged');
          console.log(`    - ${wt.name} (${stateNotes.join(', ')})${wt.branch ? ` [${wt.branch}]` : ''}`);
        }
      }

      for (const diag of loc.diagnostics) {
        console.log(`  ${diag.severity === 'error' ? 'Error' : diag.severity === 'warning' ? 'Warning' : 'Note'}: ${diag.message}`);
        if (diag.fix) {
          console.log(`    Fix: ${diag.fix}`);
        }
      }
    }
  }

  if (discovery.diagnostics.length > 0) {
    console.log('');
    for (const diag of discovery.diagnostics) {
      console.log(`${diag.severity === 'error' ? 'Error' : 'Warning'}: ${diag.message}`);
      if (diag.fix) {
        console.log(`  Fix: ${diag.fix}`);
      }
    }
  }
}

export interface ContextOptions {
  all?: boolean;
  store?: string;
  storePath?: string;
  json?: boolean;
  codeWorkspace?: string;
  force?: boolean;
}

export async function contextCommand(options: ContextOptions): Promise<void> {
  try {
    if (options.all) {
      if (options.codeWorkspace) {
        throw new StoreError(
          '--all cannot be combined with --code-workspace.',
          'context_invalid_options',
          {
            target: 'context.options',
            fix: 'Run `openspec context --all` to discover available locations, or `openspec context --code-workspace <path>` for a specific root.',
          }
        );
      }

      const discovery = await discoverPlanningContext();
      if (options.json) {
        printJson(discovery);
      } else {
        printHumanDiscovery(discovery);
      }
      return;
    }

    const root = await resolveRootForCommand(
      { store: options.store, storePath: options.storePath },
      { json: options.json, failurePayload: FAILURE_PAYLOAD, allowImplicitRoot: false }
    );
    if (!root) {
      return;
    }

    const { workingSet, declaredReferenceCount } = await gatherWorkingSet(root);

    if (options.json) {
      // The write runs FIRST: a write failure must leave stdout
      // holding exactly one JSON document (the failure payload).
      if (options.codeWorkspace) {
        writeCodeWorkspace(workingSet, options.codeWorkspace, options.force === true);
      }
      printJson(workingSet);
    } else {
      printHumanWorkingSet(workingSet, declaredReferenceCount);
      if (options.codeWorkspace) {
        writeCodeWorkspace(workingSet, options.codeWorkspace, options.force === true);
      }
    }
  } catch (error) {
    emitFailure(options.json, FAILURE_PAYLOAD, error, 'context_failed');
  }
}
