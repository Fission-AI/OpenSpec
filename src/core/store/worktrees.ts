import * as nodeFs from 'node:fs';
import * as path from 'node:path';

import { FileSystemUtils } from '../../utils/file-system.js';
import { getActiveChangeIds, getArchivedChangeIds } from '../../utils/item-discovery.js';
import { StoreError, makeStoreDiagnostic, type StoreDiagnostic } from './errors.js';
import { STORE_METADATA_DIR_NAME } from './foundation.js';
import {
  gitBranchExists,
  gitCommonDir,
  gitDeleteBranch,
  gitHasCommits,
  gitHasUncommittedChanges,
  gitHeadCommit,
  gitIsAncestor,
  gitIsLinkedWorktree,
  gitPathDiffersFromRef,
  gitRevListCounts,
  gitTopLevel,
  gitWorktreeAdd,
  gitWorktreeListPorcelain,
  gitWorktreePrune,
  gitWorktreeRemove,
  isGitRepositoryAtRoot,
} from './git.js';

const fs = nodeFs.promises;

export const STORE_WORKTREES_DIR_NAME = 'worktrees';
export const CHANGE_BRANCH_PREFIX = 'openspec/';
const GIT_EXCLUDE_PATTERN = `${STORE_METADATA_DIR_NAME}/${STORE_WORKTREES_DIR_NAME}/`;

export interface StoreWorktreeEntry {
  path: string;
  head: string | null;
  branch: string | null;
  bare: boolean;
  prunable: boolean;
  locked: boolean;
  exists: boolean;
  isPrimary: boolean;
  managedChangeId: string | null;
}

export interface ChangeWorkspaceCandidate {
  workspacePath: string;
  branch: string | null;
  isolated: boolean;
  managed: boolean;
  isDirty: boolean | null;
  ahead: number | null;
  behind: number | null;
  mergedIntoPrimary: boolean | null;
}

export interface DiscoveredStoreChange extends ChangeWorkspaceCandidate {
  name: string;
  ambiguous: boolean;
  conflictingWorkspaces: ChangeWorkspaceCandidate[];
}

export interface InactiveStoreWorktree {
  name: string;
  path: string;
  branch: string | null;
  state: 'archived' | 'empty' | 'stale' | 'stale_merged';
  archivedNames: string[];
  isDirty: boolean | null;
  mergedIntoPrimary: boolean | null;
}

export interface StoreWorktreeDiscoveryResult {
  primaryRoot: string;
  primaryHead: string | null;
  hasLinkedWorktrees: boolean;
  activeChanges: Map<string, DiscoveredStoreChange>;
  inactiveWorktrees: InactiveStoreWorktree[];
  diagnostics: StoreDiagnostic[];
}

export interface CreatedChangeWorktree {
  worktreePath: string;
  branch: string;
  primaryRoot: string;
  rollback: () => Promise<void>;
}

export interface PrunedWorktreeEntry {
  change: string;
  path: string;
  branch: string | null;
  branchDeleted: boolean;
}

export interface KeptWorktreeEntry {
  change: string;
  path: string;
  branch: string | null;
  reason: 'dirty' | 'unmerged' | 'active_change' | 'unknown_git_state' | 'locked';
}

export interface PruneStoreWorktreesResult {
  primaryRoot: string;
  dryRun: boolean;
  removed: PrunedWorktreeEntry[];
  kept: KeptWorktreeEntry[];
  prunedStaleAdminEntries: boolean;
}

export function getStoreWorktreesDir(primaryRoot: string): string {
  return path.join(primaryRoot, STORE_METADATA_DIR_NAME, STORE_WORKTREES_DIR_NAME);
}

export function getChangeWorktreePath(primaryRoot: string, changeId: string): string {
  return path.join(getStoreWorktreesDir(primaryRoot), changeId);
}

export function getChangeBranchName(changeId: string): string {
  return `${CHANGE_BRANCH_PREFIX}${changeId}`;
}

function canonicalOrResolved(targetPath: string): string {
  try {
    return FileSystemUtils.canonicalizeExistingPath(targetPath);
  } catch {
    return path.resolve(targetPath);
  }
}

function extractManagedChangeId(worktreePath: string, worktreesDir: string): string | null {
  const rel = path.relative(worktreesDir, worktreePath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  const segments = rel.split(path.sep);
  if (segments.length !== 1) {
    return null;
  }
  const id = segments[0];
  return id && id !== '.' && id !== '..' ? id : null;
}

export async function ensureWorktreesExcludedInGit(primaryRoot: string): Promise<void> {
  const commonDir = await gitCommonDir(primaryRoot);
  if (!commonDir) {
    return;
  }

  const infoDir = path.join(commonDir, 'info');
  const excludePath = path.join(infoDir, 'exclude');
  await fs.mkdir(infoDir, { recursive: true });

  let existing = '';
  try {
    existing = await fs.readFile(excludePath, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }

  const lines = existing.split(/\r?\n/).map((line) => line.trim());
  if (lines.includes(GIT_EXCLUDE_PATTERN)) {
    return;
  }

  const prefix = existing.length === 0 || existing.endsWith('\n') ? '' : '\n';
  await fs.writeFile(
    excludePath,
    `${existing}${prefix}# OpenSpec isolated store worktrees\n${GIT_EXCLUDE_PATTERN}\n`,
    'utf-8'
  );
}

export async function listStoreWorktrees(primaryRoot: string): Promise<StoreWorktreeEntry[]> {
  if (!(await isGitRepositoryAtRoot(primaryRoot))) {
    return [];
  }

  const raw = await gitWorktreeListPorcelain(primaryRoot);
  if (!raw) {
    return [];
  }

  const canonicalPrimary = canonicalOrResolved(primaryRoot);
  const worktreesDir = getStoreWorktreesDir(canonicalPrimary);

  return raw.map((entry) => {
    const exists = nodeFs.existsSync(entry.path);
    const resolvedPath = exists ? canonicalOrResolved(entry.path) : path.resolve(entry.path);
    const isPrimary = resolvedPath === canonicalPrimary;
    const managedChangeId = isPrimary ? null : extractManagedChangeId(resolvedPath, worktreesDir);

    return {
      path: resolvedPath,
      head: entry.head ?? null,
      branch: entry.branch,
      bare: entry.bare,
      prunable: entry.prunable,
      locked: entry.locked,
      exists,
      isPrimary,
      managedChangeId,
    };
  });
}

async function computeWorktreeMetrics(
  primaryRoot: string,
  primaryHead: string | null,
  wt: StoreWorktreeEntry
): Promise<{
  isDirty: boolean | null;
  ahead: number | null;
  behind: number | null;
  mergedIntoPrimary: boolean | null;
}> {
  if (!wt.exists) {
    return { isDirty: null, ahead: null, behind: null, mergedIntoPrimary: null };
  }

  const isDirty = await gitHasUncommittedChanges(wt.path);
  let ahead: number | null = null;
  let behind: number | null = null;
  let mergedIntoPrimary: boolean | null = null;

  if (primaryHead && wt.head) {
    const counts = await gitRevListCounts(primaryRoot, primaryHead, wt.head);
    if (counts) {
      ahead = counts.ahead;
      behind = counts.behind;
    }
    mergedIntoPrimary = await gitIsAncestor(primaryRoot, wt.head, primaryHead);
  }

  return { isDirty, ahead, behind, mergedIntoPrimary };
}

function findMatchingArchivedChanges(archivedIds: string[], changeId: string): string[] {
  const datedSuffix = `-${changeId}`;
  return archivedIds.filter(
    (entry) => entry === changeId || /^\d{4}-\d{2}-\d{2}-/.test(entry) && entry.endsWith(datedSuffix)
  );
}

/**
 * Discovers all active changes and inactive/stale managed worktrees across a
 * store's primary checkout and any linked Git worktrees.
 *
 * When called on a non-Git root or a linked worktree itself, discovery stays
 * scoped to that checkout alone without scanning siblings.
 */
export async function discoverStoreChanges(
  rootPath: string
): Promise<StoreWorktreeDiscoveryResult> {
  const canonicalPrimary = canonicalOrResolved(rootPath);
  const activeChanges = new Map<string, DiscoveredStoreChange>();
  const inactiveWorktrees: InactiveStoreWorktree[] = [];
  const diagnostics: StoreDiagnostic[] = [];

  const primaryChangeIds = await getActiveChangeIds(canonicalPrimary);
  const isGit = await isGitRepositoryAtRoot(canonicalPrimary);
  const isLinked = isGit ? await gitIsLinkedWorktree(canonicalPrimary) : false;

  // If this root is not a git repo, or the caller is already scoped inside a
  // linked worktree, report only this checkout's own active changes.
  if (!isGit || isLinked) {
    const branch = isGit ? await gitCurrentBranchSafe(canonicalPrimary) : null;
    for (const changeName of primaryChangeIds) {
      activeChanges.set(changeName, {
        name: changeName,
        workspacePath: canonicalPrimary,
        branch,
        isolated: isLinked,
        managed: false,
        isDirty: null,
        ahead: null,
        behind: null,
        mergedIntoPrimary: null,
        ambiguous: false,
        conflictingWorkspaces: [],
      });
    }
    return {
      primaryRoot: canonicalPrimary,
      primaryHead: null,
      hasLinkedWorktrees: false,
      activeChanges,
      inactiveWorktrees,
      diagnostics,
    };
  }

  const worktrees = await listStoreWorktrees(canonicalPrimary);
  const primaryEntry = worktrees.find((wt) => wt.isPrimary);
  const linkedWorktrees = worktrees.filter((wt) => !wt.isPrimary && !wt.bare);
  const primaryHead = primaryEntry?.head ?? (await gitHeadCommit(canonicalPrimary));
  const primaryBranch = primaryEntry?.branch ?? null;
  const primaryIsDirty = linkedWorktrees.length > 0 ? await gitHasUncommittedChanges(canonicalPrimary) : null;

  const primarySet = new Set(primaryChangeIds);
  for (const changeName of primaryChangeIds) {
    activeChanges.set(changeName, {
      name: changeName,
      workspacePath: canonicalPrimary,
      branch: primaryBranch,
      isolated: false,
      managed: false,
      isDirty: primaryIsDirty,
      ahead: 0,
      behind: 0,
      mergedIntoPrimary: true,
      ambiguous: false,
      conflictingWorkspaces: [],
    });
  }

  if (linkedWorktrees.length === 0) {
    return {
      primaryRoot: canonicalPrimary,
      primaryHead,
      hasLinkedWorktrees: false,
      activeChanges,
      inactiveWorktrees,
      diagnostics,
    };
  }

  for (const wt of linkedWorktrees) {
    if (!wt.exists || wt.prunable) {
      const label = wt.managedChangeId ?? path.basename(wt.path);
      inactiveWorktrees.push({
        name: label,
        path: wt.path,
        branch: wt.branch,
        state: 'stale',
        archivedNames: [],
        isDirty: null,
        mergedIntoPrimary: null,
      });
      diagnostics.push(
        makeStoreDiagnostic(
          'warning',
          'store_worktree_stale',
          `Worktree for '${label}' at ${wt.path} is missing on disk.`,
          {
            target: wt.path,
            fix: 'Run openspec store prune (or git worktree prune) to clean up stale worktree metadata.',
          }
        )
      );
      continue;
    }

    const metrics = await computeWorktreeMetrics(canonicalPrimary, primaryHead, wt);

    // Case 1: OpenSpec-managed change worktree (.openspec-store/worktrees/<owner>)
    if (wt.managedChangeId) {
      const ownerId = wt.managedChangeId;
      const wtChangeDir = path.join(wt.path, 'openspec', 'changes', ownerId);
      const hasOwnerChange = nodeFs.existsSync(wtChangeDir);

      if (!hasOwnerChange) {
        const archivedIds = await getArchivedChangeIds(wt.path);
        const archivedNames = findMatchingArchivedChanges(archivedIds, ownerId);
        const state = archivedNames.length > 0 ? 'archived' : 'empty';
        inactiveWorktrees.push({
          name: ownerId,
          path: wt.path,
          branch: wt.branch,
          state,
          archivedNames,
          isDirty: metrics.isDirty,
          mergedIntoPrimary: metrics.mergedIntoPrimary,
        });

        if (metrics.isDirty === true || metrics.mergedIntoPrimary === false) {
          diagnostics.push(
            makeStoreDiagnostic(
              'info',
              'store_worktree_unpublished',
              `Isolated workspace for '${ownerId}' (${wt.branch ?? wt.path}) has ${state === 'archived' ? 'archived' : 'local'} changes not yet merged into the primary checkout.`,
              {
                target: wt.path,
                fix: `Review and push branch '${wt.branch ?? ownerId}' from ${wt.path}, then run openspec store prune after merging.`,
              }
            )
          );
        } else if (metrics.isDirty === false && metrics.mergedIntoPrimary === true) {
          diagnostics.push(
            makeStoreDiagnostic(
              'info',
              'store_worktree_prunable',
              `Isolated workspace for '${ownerId}' (${wt.branch ?? wt.path}) is clean and merged into the primary checkout.`,
              {
                target: wt.path,
                fix: 'Run openspec store prune to remove merged isolated workspaces.',
              }
            )
          );
        }
        continue;
      }

      const candidate: ChangeWorkspaceCandidate = {
        workspacePath: wt.path,
        branch: wt.branch,
        isolated: true,
        managed: true,
        ...metrics,
      };

      if (!primarySet.has(ownerId)) {
        attachCandidate(activeChanges, ownerId, candidate, diagnostics);
      } else {
        // Exists in BOTH primary checkout and managed worktree (e.g., proposal PR merged to main).
        const relChangePath = path.posix.join('openspec', 'changes', ownerId);
        const wtDiffers = primaryHead
          ? await gitPathDiffersFromRef(wt.path, primaryHead, relChangePath)
          : null;
        const primaryDiffers = wt.head
          ? await gitPathDiffersFromRef(canonicalPrimary, wt.head, relChangePath)
          : null;

        if (wtDiffers === true && primaryDiffers === false) {
          // Worktree has newer edits and primary did not diverge: worktree is authoritative.
          activeChanges.set(ownerId, {
            name: ownerId,
            ...candidate,
            ambiguous: false,
            conflictingWorkspaces: [],
          });
        } else if (wtDiffers === false && primaryDiffers === true) {
          // Primary moved ahead and worktree has no local edits on this change: primary wins, worktree is stale.
          inactiveWorktrees.push({
            name: ownerId,
            path: wt.path,
            branch: wt.branch,
            state: 'stale_merged',
            archivedNames: [],
            isDirty: metrics.isDirty,
            mergedIntoPrimary: metrics.mergedIntoPrimary,
          });
        } else if (
          wtDiffers === false &&
          primaryDiffers === false &&
          metrics.isDirty === false &&
          metrics.mergedIntoPrimary === true
        ) {
          // Identical & cleanly merged into primary: primary owns it, worktree is cleanable.
          inactiveWorktrees.push({
            name: ownerId,
            path: wt.path,
            branch: wt.branch,
            state: 'stale_merged',
            archivedNames: [],
            isDirty: metrics.isDirty,
            mergedIntoPrimary: metrics.mergedIntoPrimary,
          });
        } else {
          // Divergent edits in both primary and worktree, or unverifiable git state: fail closed as ambiguous.
          attachCandidate(activeChanges, ownerId, candidate, diagnostics);
        }
      }
      continue;
    }

    // Case 2: User-created (unmanaged) linked worktree of the store
    const wtChangeIds = await getActiveChangeIds(wt.path);
    for (const changeId of wtChangeIds) {
      const candidate: ChangeWorkspaceCandidate = {
        workspacePath: wt.path,
        branch: wt.branch,
        isolated: true,
        managed: false,
        ...metrics,
      };

      if (!primarySet.has(changeId)) {
        attachCandidate(activeChanges, changeId, candidate, diagnostics);
        continue;
      }

      // Skip changes that were merely inherited untouched from primary HEAD.
      const relChangePath = path.posix.join('openspec', 'changes', changeId);
      const wtDiffers = primaryHead
        ? await gitPathDiffersFromRef(wt.path, primaryHead, relChangePath)
        : null;

      if (wtDiffers === false) {
        continue;
      }

      const primaryDiffers = wt.head
        ? await gitPathDiffersFromRef(canonicalPrimary, wt.head, relChangePath)
        : null;

      if (wtDiffers === true && primaryDiffers === false) {
        activeChanges.set(changeId, {
          name: changeId,
          ...candidate,
          ambiguous: false,
          conflictingWorkspaces: [],
        });
      } else {
        attachCandidate(activeChanges, changeId, candidate, diagnostics);
      }
    }
  }

  return {
    primaryRoot: canonicalPrimary,
    primaryHead,
    hasLinkedWorktrees: true,
    activeChanges,
    inactiveWorktrees,
    diagnostics,
  };
}

function attachCandidate(
  activeChanges: Map<string, DiscoveredStoreChange>,
  changeId: string,
  candidate: ChangeWorkspaceCandidate,
  diagnostics: StoreDiagnostic[]
): void {
  const existing = activeChanges.get(changeId);
  if (!existing) {
    activeChanges.set(changeId, {
      name: changeId,
      ...candidate,
      ambiguous: false,
      conflictingWorkspaces: [],
    });
    return;
  }

  const allCandidates: ChangeWorkspaceCandidate[] =
    existing.conflictingWorkspaces.length > 0
      ? [...existing.conflictingWorkspaces, candidate]
      : [
          {
            workspacePath: existing.workspacePath,
            branch: existing.branch,
            isolated: existing.isolated,
            managed: existing.managed,
            isDirty: existing.isDirty,
            ahead: existing.ahead,
            behind: existing.behind,
            mergedIntoPrimary: existing.mergedIntoPrimary,
          },
          candidate,
        ];

  existing.ambiguous = true;
  existing.conflictingWorkspaces = allCandidates;

  const alreadyDiagnosed = diagnostics.some(
    (d) => d.code === 'store_change_ambiguous' && d.target === changeId
  );
  if (!alreadyDiagnosed) {
    const locations = allCandidates
      .map((c) => `${c.workspacePath}${c.branch ? ` (${c.branch})` : ''}`)
      .join(', ');
    diagnostics.push(
      makeStoreDiagnostic(
        'warning',
        'store_change_ambiguous',
        `Change '${changeId}' has divergent copies across multiple checkouts: ${locations}.`,
        {
          target: changeId,
          fix: 'Reconcile or remove the duplicate checkout before editing this change.',
        }
      )
    );
  }
}

async function gitCurrentBranchSafe(repoDir: string): Promise<string | null> {
  const raw = await gitWorktreeListPorcelain(repoDir);
  if (!raw) return null;
  const canonical = canonicalOrResolved(repoDir);
  const match = raw.find((entry) => canonicalOrResolved(entry.path) === canonical);
  return match?.branch ?? null;
}

/**
 * Checks whether a store checkout supports isolated Git worktree creation
 * (must be a Git repository with at least one commit).
 */
export async function supportsIsolatedChangeWorktrees(storeRoot: string): Promise<boolean> {
  if (!(await isGitRepositoryAtRoot(storeRoot))) {
    return false;
  }
  const hasCommits = await gitHasCommits(storeRoot);
  return hasCommits === true;
}

/**
 * Determines whether a new change targeting an external Git-backed store should
 * automatically run in an isolated change worktree:
 *
 * 1. The caller is inside a linked Git worktree (the standard isolation model
 *    of Claude Code, Codex, Cursor, VS Code Copilot, and manual worktrees).
 * 2. The store already has uncommitted changes, active changes, or existing
 *    linked worktrees, so isolating prevents interfering with concurrent work.
 *
 * A clean, idle store targeted from a single non-worktree checkout stays
 * in-place so existing sequential external-store workflows remain unchanged.
 */
export async function shouldAutoIsolateStoreChange(
  primaryStoreRoot: string,
  startPath: string = process.cwd()
): Promise<boolean> {
  if (!(await supportsIsolatedChangeWorktrees(primaryStoreRoot))) {
    return false;
  }

  const cwdGitRoot = await gitTopLevel(startPath);
  if (cwdGitRoot && (await gitIsLinkedWorktree(cwdGitRoot))) {
    return true;
  }

  if ((await gitHasUncommittedChanges(primaryStoreRoot)) === true) {
    return true;
  }

  const discovery = await discoverStoreChanges(primaryStoreRoot);
  return discovery.hasLinkedWorktrees || discovery.activeChanges.size > 0;
}

/**
 * Creates a dedicated Git worktree and branch `openspec/<changeId>` under
 * `<primaryRoot>/.openspec-store/worktrees/<changeId>`.
 *
 * Refuses to clobber existing active changes, existing worktree paths (e.g.,
 * unmerged archived worktrees), or existing branches of the same name.
 */
export async function createIsolatedChangeWorktree(
  primaryRoot: string,
  changeId: string
): Promise<CreatedChangeWorktree> {
  const canonicalPrimary = canonicalOrResolved(primaryRoot);

  if (!(await supportsIsolatedChangeWorktrees(canonicalPrimary))) {
    throw new StoreError(
      `Cannot create an isolated workspace in ${canonicalPrimary}: it must be a Git repository with at least one commit.`,
      'store_worktree_git_required',
      {
        target: 'store.git',
        fix: 'Initialize Git and make an initial commit in this store, or rerun with --in-place.',
      }
    );
  }

  const discovery = await discoverStoreChanges(canonicalPrimary);
  const existingChange = discovery.activeChanges.get(changeId);
  if (existingChange) {
    const branchNote = existingChange.branch ? ` on branch '${existingChange.branch}'` : '';
    throw new StoreError(
      `Change '${changeId}' already exists at ${existingChange.workspacePath}${branchNote}.`,
      'change_already_exists',
      {
        target: existingChange.workspacePath,
        fix: `Continue '${changeId}' or choose a different change name for independent work.`,
      }
    );
  }

  const worktreePath = getChangeWorktreePath(canonicalPrimary, changeId);
  if (nodeFs.existsSync(worktreePath)) {
    throw new StoreError(
      `An isolated workspace for '${changeId}' already exists at ${worktreePath} (it may contain unpublished or archived work).`,
      'store_worktree_exists',
      {
        target: worktreePath,
        fix: `Review or merge '${getChangeBranchName(changeId)}' and run openspec store prune, or choose a different change name.`,
      }
    );
  }

  const branch = getChangeBranchName(changeId);
  if (await gitBranchExists(canonicalPrimary, branch)) {
    throw new StoreError(
      `Branch '${branch}' already exists in ${canonicalPrimary}.`,
      'store_branch_exists',
      {
        target: branch,
        fix: `Review or delete branch '${branch}', or choose a different change name.`,
      }
    );
  }

  await ensureWorktreesExcludedInGit(canonicalPrimary);
  await fs.mkdir(getStoreWorktreesDir(canonicalPrimary), { recursive: true });

  try {
    await gitWorktreeAdd(canonicalPrimary, worktreePath, branch, 'HEAD');
  } catch (error) {
    throw new StoreError(
      `Failed to create isolated workspace for '${changeId}': ${error instanceof Error ? error.message : String(error)}`,
      'store_worktree_create_failed',
      {
        target: worktreePath,
        fix: 'Check that the store repository is writable and healthy, or rerun with --in-place.',
      }
    );
  }

  const canonicalWorktree = canonicalOrResolved(worktreePath);

  const rollback = async () => {
    await gitWorktreeRemove(canonicalPrimary, canonicalWorktree, { force: true }).catch(
      () => undefined
    );
    await gitDeleteBranch(canonicalPrimary, branch, { force: true }).catch(() => undefined);
  };

  return {
    worktreePath: canonicalWorktree,
    branch,
    primaryRoot: canonicalPrimary,
    rollback,
  };
}

/**
 * Safely prunes OpenSpec-managed store worktrees that are BOTH clean and merged
 * into the primary checkout's HEAD. Never deletes dirty or unmerged worktrees.
 */
export async function pruneStoreWorktrees(
  primaryRoot: string,
  options: { dryRun?: boolean } = {}
): Promise<PruneStoreWorktreesResult> {
  const canonicalPrimary = canonicalOrResolved(primaryRoot);
  const dryRun = options.dryRun === true;
  const removed: PrunedWorktreeEntry[] = [];
  const kept: KeptWorktreeEntry[] = [];
  let prunedStaleAdminEntries = false;

  if (!(await isGitRepositoryAtRoot(canonicalPrimary))) {
    return { primaryRoot: canonicalPrimary, dryRun, removed, kept, prunedStaleAdminEntries };
  }

  const worktrees = await listStoreWorktrees(canonicalPrimary);
  const primaryEntry = worktrees.find((wt) => wt.isPrimary);
  const primaryHead = primaryEntry?.head ?? (await gitHeadCommit(canonicalPrimary));
  const managed = worktrees.filter((wt) => wt.managedChangeId !== null);

  const hasStale = managed.some((wt) => !wt.exists || wt.prunable);
  if (hasStale) {
    prunedStaleAdminEntries = true;
    if (!dryRun) {
      await gitWorktreePrune(canonicalPrimary);
    }
  }

  const primaryChangeIds = new Set(await getActiveChangeIds(canonicalPrimary));

  for (const wt of managed) {
    const changeId = wt.managedChangeId!;
    if (!wt.exists || wt.prunable) {
      continue;
    }

    if (wt.locked) {
      kept.push({ change: changeId, path: wt.path, branch: wt.branch, reason: 'locked' });
      continue;
    }

    const metrics = await computeWorktreeMetrics(canonicalPrimary, primaryHead, wt);
    if (metrics.isDirty === null || metrics.mergedIntoPrimary === null) {
      kept.push({ change: changeId, path: wt.path, branch: wt.branch, reason: 'unknown_git_state' });
      continue;
    }

    if (metrics.isDirty) {
      kept.push({ change: changeId, path: wt.path, branch: wt.branch, reason: 'dirty' });
      continue;
    }

    if (!metrics.mergedIntoPrimary) {
      kept.push({ change: changeId, path: wt.path, branch: wt.branch, reason: 'unmerged' });
      continue;
    }

    const hasActiveUnmergedChange =
      nodeFs.existsSync(path.join(wt.path, 'openspec', 'changes', changeId)) &&
      !primaryChangeIds.has(changeId);
    if (hasActiveUnmergedChange) {
      kept.push({ change: changeId, path: wt.path, branch: wt.branch, reason: 'active_change' });
      continue;
    }

    let branchDeleted = false;
    if (!dryRun) {
      await gitWorktreeRemove(canonicalPrimary, wt.path);
      if (wt.branch && wt.branch.startsWith(CHANGE_BRANCH_PREFIX)) {
        try {
          // Always lowercase -d so Git itself enforces merged-only deletion.
          await gitDeleteBranch(canonicalPrimary, wt.branch, { force: false });
          branchDeleted = true;
        } catch {
          branchDeleted = false;
        }
      }
    } else if (wt.branch && wt.branch.startsWith(CHANGE_BRANCH_PREFIX)) {
      branchDeleted = true;
    }

    removed.push({
      change: changeId,
      path: wt.path,
      branch: wt.branch,
      branchDeleted,
    });
  }

  return { primaryRoot: canonicalPrimary, dryRun, removed, kept, prunedStaleAdminEntries };
}
