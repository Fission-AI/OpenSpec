import { constants, createReadStream, promises as fs } from 'fs';
import { createHash, randomUUID } from 'crypto';
import path from 'path';
import { formatLocalDate } from '../utils/date.js';
import { getTaskProgressForChange, formatTaskStatus } from '../utils/task-progress.js';
import { Validator } from './validation/validator.js';
import { VALIDATION_MESSAGES } from './validation/constants.js';
import chalk from 'chalk';
import {
  emitStoreRootBanner,
  isRootSelectionError,
  resolveOpenSpecRoot,
  toRootOutput,
  withStoreFlag,
  type ResolvedOpenSpecRoot,
  isStoreSelectedRoot,
} from './root-selection.js';
import {
  findSpecUpdates,
  buildUpdatedSpec,
  writeUpdatedSpec,
  retireSpec,
  finalizeRetiredSpec,
  pruneEmptyDirs,
  type SpecUpdate,
} from './specs-apply.js';
import { discoverSpecFiles, findUnreadDeltaFiles, hasAnyFileUnder } from '../utils/spec-discovery.js';
import {
  METADATA_FILENAME,
  formatUnknownChangeMetadataKeysMessage,
  readRetireCapabilitiesMarker,
  readSkipSpecsMarker,
  readUnknownChangeMetadataKeys,
} from '../utils/change-metadata.js';
import { confirmPrompt, isNonInteractivePromptError } from '../utils/interactive.js';
import { FileSystemUtils } from '../utils/file-system.js';
import { folderStyleNameProblem } from './id.js';
import { gitFileAtRevision } from './store/git.js';
import {
  extractRequirementsSection,
  normalizeRequirementName,
  parseDeltaSpec,
} from './parsers/requirement-blocks.js';
import {
  describeNestedChange,
  findNestedChangesIn,
} from '../utils/nested-change.js';

function isMissingPathError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as NodeJS.ErrnoException).code === 'ENOENT'
  );
}

/**
 * Matches the `YYYY-MM-DD-` prefix that archiving prepends to a change name.
 * A change whose name already starts with one (a common authoring convention)
 * is archived under its existing name so the prefix is never stacked (#1309).
 */
const ARCHIVE_DATE_PREFIX_PATTERN = /^\d{4}-\d{2}-\d{2}-/;

/**
 * True when the ONLY thing wrong with a rebuilt spec is that it has no
 * requirements. That is the exact failure retiring a capability replaces
 * (#1302); anything else means the spec is broken in a way the author still has
 * to fix, so archive must abort exactly as it always did instead of retiring.
 *
 * Asking the validator - rather than counting requirement blocks a second time -
 * is what makes "this spec could not have been written anyway" true by
 * construction. The two counts genuinely disagree: `MarkdownParser` accepts any
 * `###` heading under `## Requirements` as a requirement, while the delta block
 * parser only indexes canonical `### Requirement:` headers and sweeps the rest
 * into the preamble, which survives into the rebuilt spec.
 */
export async function isRetirableSpec(specName: string, rebuilt: string): Promise<boolean> {
  const report = await new Validator().validateSpecContent(specName, rebuilt);
  if (report.valid) return false;
  const errors = report.issues.filter((issue) => issue.level === 'ERROR');
  return (
    errors.length > 0 &&
    errors.every((issue) => issue.message === VALIDATION_MESSAGES.SPEC_NO_REQUIREMENTS)
  );
}

/**
 * How much of one blocking line the abort is willing to show. A line long
 * enough to fill the screen would push the way out of the abort off it.
 */
const UNACCOUNTED_LINE_MAX = 200;

/**
 * The first few lines a retirement would delete without being able to name
 * them, quoted, with a count for the rest. Capped so a long tail cannot bury
 * the rest of the abort.
 *
 * The lines are authored spec content printed verbatim to a terminal, so they
 * get the same treatment as a change directory name (`describeChangeName`): a
 * raw CR could forge a line of its own, and an ESC could redraw the screen.
 * Truncation counts code points so a cut never leaves half a surrogate pair.
 */
function describeUnaccountedContent(lines: string[]): string {
  const shown = lines
    .slice(0, 3)
    .map((line) => {
      const safe = [...line.replace(/[\u0000-\u001f\u007f]/g, '?')];
      const clipped = safe.slice(0, UNACCOUNTED_LINE_MAX).join('');
      return `"${safe.length > UNACCOUNTED_LINE_MAX ? `${clipped}\u2026` : clipped}"`;
    })
    .join(', ');
  const rest = lines.length > 3 ? `, and ${lines.length - 3} more line(s)` : '';
  return `${shown}${rest}`;
}

/**
 * What this run should do with a rebuilt spec: write it as usual, retire the
 * capability because the delta removed its last requirement (#1302), or do
 * nothing because there is no spec to write and none to retire.
 */
type SpecOutcome = 'write' | 'retire' | 'skip';

async function isRetirementCandidate(
  update: SpecUpdate,
  built: Pick<
    Awaited<ReturnType<typeof buildUpdatedSpec>>,
    'rebuilt' | 'noRequirementBlocks' | 'unaccountedContent'
  >,
  skipValidation: boolean
): Promise<boolean> {
  return (
    !skipValidation &&
    built.noRequirementBlocks &&
    built.unaccountedContent.length === 0 &&
    (await isRetirableSpec(update.id, built.rebuilt))
  );
}

async function decideSpecOutcome(
  update: SpecUpdate,
  built: Awaited<ReturnType<typeof buildUpdatedSpec>>,
  skipValidation: boolean,
  retirementDeclared: boolean
): Promise<SpecOutcome> {
  // The author has to have asked. Without the marker this falls through to the
  // ordinary write, which fails validation exactly as it always did - and the
  // abort names the marker, so the dead end #1302 describes now comes with its
  // own way out instead of just a rejected spec.
  if (!retirementDeclared) return 'write';

  // Retirement is decided by the validator, never by a second opinion about
  // what counts as a requirement: the block parser sweeps some shapes the
  // validator accepts into the preamble, so "no blocks left" alone would retire
  // specs that validate fine.
  //
  // Residual `###` headings veto it outright. The validator can be talked out of
  // seeing them - a stray `### Requirements` under Purpose captures its section
  // lookup - but a reader cannot, and deleting the file would take them with it.
  //
  // Under --no-validate there is no verdict to lean on, so nothing is retired:
  // the author opted out of the check that makes this safe, and the old
  // behavior (write the spec) loses nothing.
  // Nothing in the file may sit outside the parts the merge understands. Asked
  // as "did anything land outside the parts I understand" rather than "does
  // anything look like a requirement" - the second question is the one six
  // review rounds each found a new way to answer wrongly.
  const retirable = await isRetirementCandidate(update, built, skipValidation);

  if (!retirable) return 'write';
  // Nothing on disk to write or retire: the capability is already retired.
  if (!update.exists) return 'skip';
  // A spec that was already requirement-less and lost nothing this run is still
  // the author's to fix, so it takes the same abort it has always produced.
  return built.counts.removed > 0 ? 'retire' : 'write';
}

async function listActiveChangeNames(changesDir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(changesDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && entry.name !== 'archive')
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (!isMissingPathError(error)) throw error;
    return [];
  }
}

export interface ArchiveOptions {
  yes?: boolean;
  skipSpecs?: boolean;
  noValidate?: boolean;
  validate?: boolean;
  json?: boolean;
  store?: string;
  storePath?: string;
  /**
   * A project (or change folder) elsewhere on this machine whose change is
   * published into this root: its spec updates are applied here and the change
   * is recorded in this archive. The source is only read.
   */
  from?: string;
}

interface ArchiveDiagnostic {
  severity: 'error';
  code: string;
  message: string;
  fix?: string;
}

interface ArchiveResult {
  change: string;
  archivedAs: string;
  path: string;
  specsUpdated: boolean;
  /**
   * Spec updates this archive did not apply because the project's specs are
   * kept in a store. `publish` is the command to run in a checkout of it.
   */
  specsPending?: { store_id: string; specs: string[]; publish: string };
  totals?: { added: number; modified: number; removed: number; renamed: number };
  /** Non-blocking spec-merge warnings (e.g. a REMOVED requirement that was already gone). */
  warnings?: string[];
}

/**
 * A decision point archive cannot get past on its own. Thrown wherever the
 * flow needs an answer it has no way to obtain: in JSON mode, which never
 * prompts at all, and in human mode when a prompt failed because nothing
 * could answer it (#1479). Either way it carries a machine-readable
 * diagnostic and exits non-zero.
 */
class ArchiveBlockedError extends Error {
  readonly diagnostic: ArchiveDiagnostic;

  constructor(code: string, message: string, fix?: string) {
    super(message);
    this.name = 'ArchiveBlockedError';
    this.diagnostic = {
      severity: 'error',
      code,
      message,
      ...(fix ? { fix } : {}),
    };
  }
}

/**
 * Quotes a change name for a `Fix:` line the reader is meant to paste.
 * Archive resolves a change by stat-ing its directory, so the name is
 * whatever the directory is called - including names with spaces or shell
 * metacharacters, which pasted unquoted would run as a second command.
 *
 * Double quotes are the one form bash, zsh, PowerShell and cmd.exe all read
 * the same way, so a POSIX-only `'...'` would be wrong on Windows. Characters
 * that stay inert inside double quotes in every one of those shells are the
 * limit of what can be quoted portably; a name containing anything else has
 * no portable spelling, so the placeholder is named instead of emitting a
 * command that might expand to something the reader did not intend.
 *
 * `%` and `!` are unquotable for the same reason even though POSIX shells
 * leave them alone inside double quotes: cmd.exe expands `%NAME%` inside
 * double quotes, and `!NAME!` expands there too under `setlocal
 * enabledelayedexpansion` (as does `!` under bash's interactive history
 * expansion). A change directory really can be named `%USERNAME%`, and a
 * rerun that silently targets a different change is worse than one the reader
 * has to fill in.
 */
function quoteChangeName(name: string): string {
  return quoteForShell(name) ?? '<change-name>';
}

/**
 * Quotes an argument for a line the reader is meant to paste, or returns
 * undefined when no portable spelling exists.
 *
 * Double quotes are the one form bash, zsh, PowerShell and cmd.exe all read the
 * same way. A value holding a character that stays special INSIDE double quotes
 * in any of them has no portable spelling, so callers say something else rather
 * than emit a command that expands to something the reader did not intend.
 */
function quoteForShell(value: string): string | undefined {
  if (/^[A-Za-z0-9._\/-]+$/.test(value)) return value;
  if (!/["\\$`\r\n%!]/.test(value)) return `"${value}"`;
  return undefined;
}

/**
 * Renders a change name inside a prose message. The name is a directory name,
 * so it can hold control characters, and human mode prints the message
 * verbatim: a raw CR or LF would let a change directory forge its own `Fix:`
 * line, which is worse here than anywhere else because `quoteChangeName`
 * degrades the real fix to the `<change-name>` placeholder for exactly those
 * names - leaving the forged line as the only pasteable command on screen.
 * An ESC could redraw the terminal. Neither survives.
 */
function describeChangeName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]/g, '?');
}

/**
 * Builds the flags a blocked archive's suggested rerun has to reproduce. The
 * caller's own flags are carried, because suggesting a bare `--yes` rerun for
 * `archive x --skip-specs` would merge deltas into the main specs - the exact
 * thing `--skip-specs` was passed to prevent.
 */
function rerunFlags(options: ArchiveOptions): string[] {
  return [
    ...(options.skipSpecs ? ['--skip-specs'] : []),
    ...(options.validate === false || options.noValidate === true ? ['--no-validate'] : []),
    '--yes',
  ];
}

function rerunCommand(
  root: ResolvedOpenSpecRoot,
  changeName: string,
  options: ArchiveOptions
): string {
  const flags = rerunFlags(options).join(' ');
  // A name starting with a dash is read as an option wherever it sits, so it
  // goes last, behind the `--` that ends option parsing. The store flag has
  // to stay in front of that `--` to still be read as an option.
  if (changeName.startsWith('-')) {
    return `${withStoreFlag(root, `openspec archive ${flags}`)} -- ${quoteChangeName(changeName)}`;
  }
  return withStoreFlag(root, `openspec archive ${quoteChangeName(changeName)} ${flags}`);
}

/**
 * Asks a yes/no question in human mode. When no answer can be read — the
 * usual case for an AI agent or a script that runs the command with stdin
 * closed — the raw @inquirer failure is replaced with guidance for this
 * decision point, so the caller learns which flag to pass instead of reading
 * `User force closed the prompt` (#1479).
 */
async function confirmOrBlock(
  prompt: { message: string; default: boolean },
  blocked: () => ArchiveBlockedError
): Promise<boolean> {
  try {
    return await confirmPrompt(prompt);
  } catch (error) {
    if (isNonInteractivePromptError(error)) {
      throw blocked();
    }
    throw error;
  }
}

function toArchiveDiagnostic(error: unknown): ArchiveDiagnostic {
  if (error instanceof ArchiveBlockedError) {
    return error.diagnostic;
  }
  if (isRootSelectionError(error)) {
    return error.diagnostic;
  }
  if (error instanceof RetirementCleanupError) {
    return {
      severity: 'error',
      code: 'archive_retirement_cleanup_failed',
      message: error.message,
      fix: 'Inspect the archived change and all recovery paths in this diagnostic; preserve any needed content before cleanup.',
    };
  }
  return {
    severity: 'error',
    code: 'archive_error',
    message: error instanceof Error ? error.message : String(error),
  };
}

/**
 * Recursively copy a directory. Used when fs.rename fails (e.g. EPERM on Windows).
 */
async function copySymbolicLink(src: string, dest: string): Promise<void> {
  const target = await fs.readlink(src);
  const isWindowsDirectoryLink =
    process.platform === 'win32' && (await fs.stat(src)).isDirectory();
  const destinationTarget =
    isWindowsDirectoryLink && !path.isAbsolute(target)
      ? path.resolve(path.dirname(src), target)
      : target;
  await fs.symlink(destinationTarget, dest, isWindowsDirectoryLink ? 'junction' : undefined);
}

async function copyDirContents(src: string, dest: string): Promise<void> {
  const sourceStat = await fs.lstat(src);
  // Keep group/other access no broader than the source while ensuring this
  // process can populate even a read-only source directory.
  await fs.chmod(dest, (sourceStat.mode & 0o7777) | 0o700);
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await fs.mkdir(destPath, { mode: 0o700 });
      await copyDirContents(srcPath, destPath);
    } else if (entry.isSymbolicLink()) {
      await copySymbolicLink(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath, constants.COPYFILE_EXCL);
    } else {
      throw new Error(`Cannot archive unsupported filesystem entry: ${srcPath}`);
    }
  }
  await fs.chmod(dest, sourceStat.mode & 0o7777);
}

type TreeEntry = { relative: string; kind: 'directory' | 'file' | 'symlink' };

/** SHA-256 of one file's bytes, streamed so a large file is never held whole. */
async function fingerprintFileContents(filePath: string): Promise<Buffer> {
  const fileHash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    fileHash.update(chunk);
  }
  return fileHash.digest();
}

async function fingerprintDirectoryContents(root: string): Promise<string> {
  const hash = createHash('sha256');
  const updateHashField = (label: string, value: string | Buffer): void => {
    const labelBuffer = Buffer.from(label);
    const valueBuffer = typeof value === 'string' ? Buffer.from(value) : value;
    const lengths = Buffer.allocUnsafe(16);
    lengths.writeBigUInt64BE(BigInt(labelBuffer.length), 0);
    lengths.writeBigUInt64BE(BigInt(valueBuffer.length), 8);
    hash.update(lengths);
    hash.update(labelBuffer);
    hash.update(valueBuffer);
  };
  const fingerprintFile = fingerprintFileContents;

  const visit = async (dir: string, relativeDir: string): Promise<void> => {
    const before = await fs.lstat(dir, { bigint: true });
    if (!before.isDirectory()) {
      throw new Error(`Expected a directory while verifying ${dir}.`);
    }
    updateHashField('directory-mode', (before.mode & 0o7777n).toString());
    const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    );

    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name);
      const relativePath = path.join(relativeDir, entry.name);
      const stat = await fs.lstat(entryPath, { bigint: true });
      updateHashField('path', relativePath);

      if (stat.isDirectory()) {
        updateHashField('type', 'directory');
        await visit(entryPath, relativePath);
      } else if (stat.isSymbolicLink()) {
        const target = await fs.readlink(entryPath);
        const after = await fs.lstat(entryPath, { bigint: true });
        if (statIdentity(stat) !== statIdentity(after)) {
          throw new Error(`Path changed while archive was reading ${entryPath}.`);
        }
        updateHashField('type', 'symlink');
        updateHashField('target', target);
      } else if (stat.isFile()) {
        const contentFingerprint = await fingerprintFile(entryPath);
        const after = await fs.lstat(entryPath, { bigint: true });
        if (statIdentity(stat) !== statIdentity(after)) {
          throw new Error(`Path changed while archive was reading ${entryPath}.`);
        }
        updateHashField('type', 'file');
        updateHashField('mode', (stat.mode & 0o7777n).toString());
        updateHashField('content-sha256', contentFingerprint);
      } else {
        updateHashField('type', 'other');
        updateHashField('mode', stat.mode.toString());
        updateHashField('size', stat.size.toString());
      }
    }

    const after = await fs.lstat(dir, { bigint: true });
    if (statIdentity(before) !== statIdentity(after)) {
      throw new Error(`Directory changed while archive was reading ${dir}.`);
    }
  };

  await visit(root, '');
  return hash.digest('hex');
}

async function assertCopiedDirectoryUnchanged(
  stagedSource: string,
  destination: string,
  expectedFingerprint: string
): Promise<void> {
  const sourceFingerprint = await fingerprintDirectoryContents(stagedSource);
  const destinationFingerprint = await fingerprintDirectoryContents(destination);
  if (
    sourceFingerprint !== expectedFingerprint ||
    destinationFingerprint !== expectedFingerprint
  ) {
    throw new Error(
      `Change directory contents changed during the fallback copy from ${stagedSource} to ${destination}.`
    );
  }
}

/**
 * Move a directory from src to dest. On Windows, fs.rename() can fail with
 * EPERM, and cross-device moves fail with EXDEV. Prefer renaming the source
 * to a private sibling first, then copy-then-remove. When that staging rename
 * also fails with EPERM/EXDEV — the usual Windows case for a directory that
 * still has children, because a watcher holds a directory-enumeration handle —
 * copy from the original source instead. Fingerprints still abort if the tree
 * changes mid-copy. A staging failure that is not EPERM/EXDEV still leaves
 * the source untouched rather than copying through a path we could not claim.
 */
class MoveDestinationRetainedError extends Error {}
class RetirementCleanupError extends Error {}

function isFallbackRenameCode(code: string | undefined): boolean {
  return code === 'EPERM' || code === 'EXDEV';
}

/**
 * Every entry under `root`, deepest first, as paths relative to it.
 *
 * The listing is what bounds the removal below. Anything that appears after it
 * is simply not in the set, so it cannot be deleted by the cleanup.
 */
async function listTreeEntriesDeepestFirst(
  root: string
): Promise<TreeEntry[]> {
  const entries: TreeEntry[] = [];
  const visit = async (dir: string, relativeDir: string): Promise<void> => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const relative = relativeDir === '' ? entry.name : path.join(relativeDir, entry.name);
      if (entry.isDirectory()) {
        await visit(path.join(dir, entry.name), relative);
        entries.push({ relative, kind: 'directory' });
      } else {
        // A symlink to a directory is not a directory here, and its content is
        // its target, not bytes to read - reading one raises EISDIR. Record the
        // kind so cleanup compares each entry the way the copy wrote it.
        entries.push({ relative, kind: entry.isSymbolicLink() ? 'symlink' : 'file' });
      }
    }
  };
  await visit(root, '');
  return entries;
}

/**
 * Remove exactly the entries that were copied and verified, deepest first.
 *
 * The move is only safe to finish by deleting the source, and the source of the
 * unstaged fallback is still the live change directory: the archive claim
 * covers the destination, not it. A recursive remove would delete whatever is
 * there at that moment, including a file a concurrent writer added after the
 * final fingerprint - data that never reached the destination.
 *
 * Removing a named set instead means a late arrival is never in it. It is left
 * on disk, and the `rmdir` of its parent fails with ENOTEMPTY, which the caller
 * reports as a retained destination. The move does not complete silently.
 *
 * `entries` must be listed before the final fingerprint, so that an arrival is
 * either caught by that fingerprint or absent from the set.
 *
 * An edit to a file that is already in the set is covered by claiming each file
 * before reading it: `rename` is atomic, so once a file is under its claim name
 * the bytes there are ours. A writer that rewrites the file by path after that
 * point creates a new file at the original path, which is not in `entries`, is
 * never deleted, and makes the parent `rmdir` fail with ENOTEMPTY - reported as
 * a retained destination. A writer that got there first is caught by comparing
 * the claimed bytes against the copy: on a mismatch the file is put back and
 * the move is abandoned with both trees intact, because the destination holds
 * the older content and deleting the source would lose the newer.
 *
 * What remains outside this, as for any copy, is a writer holding an open
 * descriptor that writes through it after the comparison. Staging is still
 * preferred whenever the rename is permitted at all.
 */
/**
 * A claim suffix no entry in this move can already carry.
 *
 * A fixed suffix collides with a source file that legitimately ends in it:
 * claiming `x` would rename it over a real `x.openspec-claim`, and that file's
 * own turn would then fail with ENOENT after part of the live source had
 * already been removed. So draw a fresh suffix per move and prove it against
 * the very set being removed - if no entry ends with the suffix, no claim of
 * one entry can land on another.
 */
function makeClaimSuffix(entries: TreeEntry[]): string {
  const names = entries.map((entry) => entry.relative);
  for (;;) {
    const suffix = `.openspec-claim-${randomUUID()}`;
    if (!names.some((name) => name.endsWith(suffix))) return suffix;
  }
}

/** What the entry holds now, for comparison against the copy. */
async function readEntryIdentity(
  entryPath: string,
  kind: 'file' | 'symlink'
): Promise<string> {
  return kind === 'symlink'
    ? `symlink:${await fs.readlink(entryPath)}`
    : `file:${(await fingerprintFileContents(entryPath)).toString('hex')}`;
}

async function removeVerifiedTree(
  root: string,
  entries: TreeEntry[],
  destination: string
): Promise<void> {
  const claimSuffix = makeClaimSuffix(entries);
  for (const entry of entries) {
    const target = path.join(root, entry.relative);
    if (entry.kind === 'directory') {
      await fs.rmdir(target);
      continue;
    }
    const claimed = target + claimSuffix;
    await fs.rename(target, claimed);
    let claimedIdentity: string;
    let copiedIdentity: string;
    try {
      claimedIdentity = await readEntryIdentity(claimed, entry.kind);
      copiedIdentity = await readEntryIdentity(
        path.join(destination, entry.relative),
        entry.kind
      );
    } catch (error) {
      await fs.rename(claimed, target).catch(() => undefined);
      throw error;
    }
    if (claimedIdentity !== copiedIdentity) {
      await fs.rename(claimed, target).catch(() => undefined);
      throw new Error(
        `${target} changed after it was verified, so the copy at ${destination} ` +
          'does not hold its current content.'
      );
    }
    await fs.rm(claimed, { force: true });
  }
  await fs.rmdir(root);
}

async function copyThenRemoveDirectory(
  source: string,
  dest: string,
  options: {
    verifyCopiedDestination?: (copiedSource: string) => Promise<void>;
  },
  restoreSource?: () => Promise<void>
): Promise<void> {
  let destIsOurs = false;
  let sourceFingerprint: string;
  try {
    sourceFingerprint = await fingerprintDirectoryContents(source);
    await fs.mkdir(dest, { mode: 0o700 });
    destIsOurs = true;
    await copyDirContents(source, dest);
    await options.verifyCopiedDestination?.(source);
    await assertCopiedDirectoryUnchanged(source, dest, sourceFingerprint);
  } catch (copyError) {
    if (destIsOurs) {
      await fs.rm(dest, { recursive: true, force: true }).catch(() => undefined);
    }
    if (restoreSource) {
      try {
        await restoreSource();
      } catch (restoreError) {
        throw new Error(
          `${copyError instanceof Error ? copyError.message : String(copyError)} ` +
            `Could not restore the staged source at ${source} ` +
            `(${restoreError instanceof Error ? restoreError.message : String(restoreError)}).`
        );
      }
    }
    if ((copyError as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new ArchiveBlockedError(
        'archive_target_exists',
        `Archive '${path.basename(dest)}' already exists.`
      );
    }
    throw copyError;
  }
  let verifiedEntries: TreeEntry[];
  try {
    // Listed before the verification, not after it. A file that arrives before
    // the fingerprint changes it and aborts the move; one that arrives after is
    // not in this set. Listing afterwards would leave a window in which an
    // arrival is both unverified and deletable.
    verifiedEntries = await listTreeEntriesDeepestFirst(source);
    await options.verifyCopiedDestination?.(source);
    await assertCopiedDirectoryUnchanged(source, dest, sourceFingerprint);
  } catch (verificationError) {
    await fs.rm(dest, { recursive: true, force: true }).catch(() => undefined);
    if (restoreSource) {
      try {
        await restoreSource();
      } catch (restoreError) {
        throw new Error(
          `${verificationError instanceof Error ? verificationError.message : String(verificationError)} ` +
            `Could not restore the staged source at ${source} ` +
            `(${restoreError instanceof Error ? restoreError.message : String(restoreError)}).`
        );
      }
    }
    throw verificationError;
  }
  try {
    await removeVerifiedTree(source, verifiedEntries, dest);
  } catch (cleanupError) {
    // Removal may already have deleted part of the source, or stopped on an
    // entry that appeared after verification. The destination is now the only
    // complete copy, so never erase it while trying to make this failed move
    // look atomic.
    throw new MoveDestinationRetainedError(
      `Copied ${source} to ${dest}, but could not remove the source at ` +
        `${source} completely ` +
        `(${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}). ` +
        'The complete destination was retained for recovery.'
    );
  }
}

async function moveDirectory(
  src: string,
  dest: string,
  options: {
    verifyCopiedDestination?: (stagedSource: string) => Promise<void>;
  } = {}
): Promise<void> {
  try {
    await fs.rename(src, dest);
  } catch (err: any) {
    const code = err?.code;
    // rename onto a non-empty directory: the destination was taken while the
    // archive was running. Same condition the pre-flight check reports.
    if (code === 'ENOTEMPTY' || code === 'EEXIST') {
      throw new ArchiveBlockedError(
        'archive_target_exists',
        `Archive '${path.basename(dest)}' already exists.`
      );
    }
    if (isFallbackRenameCode(code)) {
      const stagedSource = path.join(path.dirname(src), `.openspec-move-${randomUUID()}`);
      try {
        await fs.rename(src, stagedSource);
      } catch (stageError) {
        const stageCode = (stageError as NodeJS.ErrnoException)?.code;
        if (isFallbackRenameCode(stageCode)) {
          await copyThenRemoveDirectory(src, dest, options);
          return;
        }
        throw new Error(
          `Could not safely stage ${src} before the fallback archive copy ` +
            `(${stageError instanceof Error ? stageError.message : String(stageError)}). ` +
            'No fallback copy was attempted.'
        );
      }
      await copyThenRemoveDirectory(stagedSource, dest, options, async () => {
        await fs.rename(stagedSource, src);
      });
    } else {
      throw err;
    }
  }
}

async function assertArchiveDestinationAvailable(
  archivePath: string,
  archiveName: string
): Promise<void> {
  try {
    await fs.lstat(archivePath);
    throw new ArchiveBlockedError(
      'archive_target_exists',
      `Archive '${archiveName}' already exists.`
    );
  } catch (error: any) {
    if (error instanceof ArchiveBlockedError) throw error;
    if (error.code !== 'ENOENT') throw error;
  }
}

function archiveClaimPath(archivePath: string, _archiveName: string): string {
  return path.join(path.dirname(archivePath), '.openspec-archive.lock');
}

interface ArchiveClaim {
  handle: Awaited<ReturnType<typeof fs.open>>;
  contents: string;
}

interface ArchiveClaimFileIdentity {
  dev: bigint;
  ino: bigint;
}

function isSameArchiveClaimFile(
  first: ArchiveClaimFileIdentity,
  second: ArchiveClaimFileIdentity
): boolean {
  return (
    first.ino === second.ino &&
    (first.dev === second.dev || first.dev === 0n || second.dev === 0n)
  );
}

async function releaseArchiveClaim(
  claim: ArchiveClaim,
  claimPath: string
): Promise<void> {
  const owned = await claim.handle.stat({ bigint: true }).catch(() => undefined);
  await claim.handle.close().catch(() => undefined);
  if (owned === undefined) return;
  try {
    // Read between two lstats by design: the identity + content match below
    // proves we still own this claim before unlinking it. This is a concurrent-
    // change detector, not an fd-less race to "fix" (CodeQL js/file-system-race).
    const current = await fs.lstat(claimPath, { bigint: true });
    const contents = await fs.readFile(claimPath, 'utf8');
    const currentAfterRead = await fs.lstat(claimPath, { bigint: true });
    if (
      isSameArchiveClaimFile(current, owned) &&
      isSameArchiveClaimFile(current, currentAfterRead) &&
      contents === claim.contents
    ) {
      await fs.unlink(claimPath);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

async function claimArchiveDestination(
  archivePath: string,
  archiveName: string
): Promise<ArchiveClaim> {
  const claimPath = archiveClaimPath(archivePath, archiveName);
  try {
    const handle = await fs.open(claimPath, 'wx');
    const claim = {
      handle,
      contents: JSON.stringify({ pid: process.pid, nonce: randomUUID() }),
    };
    try {
      await handle.writeFile(claim.contents);
      await handle.sync();
      return claim;
    } catch (error) {
      await releaseArchiveClaim(claim, claimPath).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new ArchiveBlockedError(
        'archive_target_exists',
        `Archive '${archiveName}' is already being created. If no archive process is running, ` +
          `remove the stale claim at ${claimPath} and rerun.`
      );
    }
    throw error;
  }
}

interface SpecSnapshot {
  target: string;
  existed: boolean;
  /**
   * The deepest directory at or above the target's parent that already existed
   * before the mutation. Rollback prunes up to but never past it, so a
   * capability directory the user already had keeps its permissions and ACLs -
   * including an intermediate one under a nested capability id, where only the
   * leaf was created by this write.
   */
  pruneBoundary?: string;
  outcome: 'write' | 'retire';
  expectedContent?: Buffer;
  content?: Buffer;
  contentExisted?: boolean;
  mode?: number;
  symlink?: string;
  displacedPath?: string;
  displacedFingerprint?: string;
}

interface SpecMutation {
  update: SpecUpdate;
  outcome: 'write' | 'retire';
  rebuilt: string;
}

function statIdentity(value: {
  dev: bigint;
  ino: bigint;
  mode: bigint;
  size: bigint;
  mtimeNs: bigint;
  ctimeNs: bigint;
}): string {
  return `${value.dev}:${value.ino}:${value.mode}:${value.size}:${value.mtimeNs}:${value.ctimeNs}`;
}

function movableStatIdentity(value: {
  dev: bigint;
  ino: bigint;
  mode: bigint;
  size: bigint;
}): string {
  return `${value.dev}:${value.ino}:${value.mode}:${value.size}`;
}

async function fingerprintPath(filePath: string): Promise<string> {
  try {
    const stat = await fs.lstat(filePath, { bigint: true });
    const digest = async (): Promise<string> =>
      createHash('sha256').update(await fs.readFile(filePath)).digest('hex');
    if (stat.isSymbolicLink()) {
      const link = await fs.readlink(filePath);
      try {
        const referentBefore = await fs.stat(filePath, { bigint: true });
        const hash = await digest();
        const referentAfter = await fs.stat(filePath, { bigint: true });
        const entryAfter = await fs.lstat(filePath, { bigint: true });
        if (
          statIdentity(stat) !== statIdentity(entryAfter) ||
          statIdentity(referentBefore) !== statIdentity(referentAfter) ||
          link !== (await fs.readlink(filePath))
        ) {
          throw new Error(`Path changed while archive was reading ${filePath}.`);
        }
        return `symlink:${statIdentity(stat)}:${link}:${statIdentity(referentAfter)}:${hash}`;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return `symlink:${statIdentity(stat)}:${link}:missing`;
        }
        throw error;
      }
    }
    if (stat.isFile()) {
      const hash = await digest();
      const after = await fs.lstat(filePath, { bigint: true });
      if (statIdentity(stat) !== statIdentity(after)) {
        throw new Error(`Path changed while archive was reading ${filePath}.`);
      }
      return `file:${statIdentity(after)}:${hash}`;
    }
    return `other:${statIdentity(stat)}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
    throw error;
  }
}

async function fingerprintMovablePath(filePath: string): Promise<string> {
  try {
    const entry = await fs.lstat(filePath, { bigint: true });
    // Deliberate stat -> read -> re-stat: a concurrent change is DETECTED by the
    // statIdentity comparison below and throws. Do not collapse to fd I/O, which
    // would pin one inode and blind the detector (CodeQL js/file-system-race).
    const hash = createHash('sha256')
      .update(await fs.readFile(filePath))
      .digest('hex');
    if (entry.isSymbolicLink()) {
      const link = await fs.readlink(filePath);
      const referent = await fs.stat(filePath, { bigint: true });
      const entryAfter = await fs.lstat(filePath, { bigint: true });
      const referentAfter = await fs.stat(filePath, { bigint: true });
      const linkAfter = await fs.readlink(filePath);
      if (
        statIdentity(entry) !== statIdentity(entryAfter) ||
        statIdentity(referent) !== statIdentity(referentAfter) ||
        link !== linkAfter
      ) {
        throw new Error(`Path changed while archive was reading ${filePath}.`);
      }
      return (
        `symlink:${movableStatIdentity(entry)}:${link}:` +
        `${movableStatIdentity(referentAfter)}:${hash}`
      );
    }
    const entryAfter = await fs.lstat(filePath, { bigint: true });
    if (statIdentity(entry) !== statIdentity(entryAfter)) {
      throw new Error(`Path changed while archive was reading ${filePath}.`);
    }
    return `file:${movableStatIdentity(entry)}:${hash}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
    throw error;
  }
}

async function fingerprintPortableContent(filePath: string): Promise<string> {
  try {
    const entry = await fs.lstat(filePath);
    // Point-in-time content hash by design (no re-stat): callers compare it
    // against a prior fingerprint of the same bytes, so any concurrent change
    // surfaces as a hash mismatch (CodeQL js/file-system-race is a false positive here).
    const hash = createHash('sha256')
      .update(await fs.readFile(filePath))
      .digest('hex');
    return entry.isSymbolicLink()
      ? `symlink:${await fs.readlink(filePath)}:${hash}`
      : `file:${hash}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
    throw error;
  }
}

/** Fail closed if the metadata authorizing a retirement leaves its snapshot. */
async function assertRetirementAuthorization(
  changeDir: string,
  expectedFingerprint: string,
  options: { verifyMarker?: boolean } = {}
): Promise<void> {
  const metadataPath = path.join(changeDir, METADATA_FILENAME);
  const before = await fingerprintPortableContent(metadataPath);
  const markerStillDeclared =
    options.verifyMarker === false || readRetireCapabilitiesMarker(changeDir).declared;
  const after = await fingerprintPortableContent(metadataPath);
  if (
    before !== expectedFingerprint ||
    after !== expectedFingerprint ||
    !markerStillDeclared
  ) {
    throw new Error(
      `The ${METADATA_FILENAME} retirement authorization changed before archive could complete.`
    );
  }
}

async function fingerprintSpecInputs(update: SpecUpdate): Promise<string> {
  return `${await fingerprintPath(update.source)}\n${await fingerprintPath(update.target)}`;
}

async function mutationTargetIdentity(mutation: SpecMutation): Promise<string> {
  try {
    const stat = await fs.stat(mutation.update.target, { bigint: true });
    return `${stat.dev}:${stat.ino}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      const parent = path.dirname(mutation.update.target);
      const realParent = await fs.realpath(parent).catch(() => path.resolve(parent));
      return `missing:${path.join(realParent, path.basename(mutation.update.target))}`;
    }
    throw error;
  }
}

async function assertDistinctMutationTargets(mutations: SpecMutation[]): Promise<void> {
  const owners = new Map<string, string>();
  for (const mutation of mutations) {
    const identity = await mutationTargetIdentity(mutation);
    const existing = owners.get(identity);
    if (existing !== undefined) {
      throw new Error(
        `Spec updates for '${existing}' and '${mutation.update.id}' resolve to the same target ` +
          `${identity}. Replace the capability alias or combine the deltas before archiving.`
      );
    }
    owners.set(identity, mutation.update.id);
  }
}

/**
 * The deepest directory at or above `dir` that exists, never going above
 * `boundaryDir`. Used as the floor for a rollback prune: everything below it
 * was created by the write being undone, and it was not.
 */
async function deepestExistingAncestor(dir: string, boundaryDir: string): Promise<string> {
  let current = dir;
  for (;;) {
    if (current === boundaryDir || !current.startsWith(boundaryDir + path.sep)) {
      return boundaryDir;
    }
    try {
      await fs.lstat(current);
      return current;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    current = path.dirname(current);
  }
}

async function captureSpecSnapshots(
  mutations: SpecMutation[],
  mainSpecsDir: string
): Promise<SpecSnapshot[]> {
  return Promise.all(
    mutations.map(async ({ update, outcome, rebuilt }) => {
      try {
        const stat = await fs.lstat(update.target);
        if (stat.isSymbolicLink()) {
          let content: Buffer | undefined;
          let contentExisted = false;
          if (outcome === 'write') {
            try {
              // Best-effort rollback snapshot; a concurrent edit is caught later
              // by restoreSpecSnapshots refusing to overwrite non-matching content,
              // not here (CodeQL js/file-system-race).
              content = await fs.readFile(update.target);
              contentExisted = true;
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            }
          }
          return {
            target: update.target,
            existed: true,
            outcome,
            ...(outcome === 'write' ? { expectedContent: Buffer.from(rebuilt) } : {}),
            content,
            contentExisted,
            symlink: await fs.readlink(update.target),
          };
        }
        return {
          target: update.target,
          existed: true,
          outcome,
          ...(outcome === 'write' ? { expectedContent: Buffer.from(rebuilt) } : {}),
          // Snapshot read for rollback; restoreSpecSnapshots re-checks this
          // content before restoring, so a mid-run change aborts instead of
          // clobbering (CodeQL js/file-system-race).
          ...(stat.isFile() ? { content: await fs.readFile(update.target) } : {}),
          ...(stat.isFile() ? { mode: stat.mode } : {}),
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return {
            target: update.target,
            existed: false,
            outcome,
            pruneBoundary: await deepestExistingAncestor(
              path.dirname(update.target),
              mainSpecsDir
            ),
            ...(outcome === 'write' ? { expectedContent: Buffer.from(rebuilt) } : {}),
          };
        }
        throw error;
      }
    })
  );
}

async function restoreSpecSnapshots(
  snapshots: SpecSnapshot[],
  mainSpecsDir: string
): Promise<void> {
  const errors: Error[] = [];
  for (const snapshot of [...snapshots].reverse()) {
    try {
      if (snapshot.outcome === 'retire') {
        if (snapshot.displacedPath !== undefined) {
          try {
            await fs.lstat(snapshot.target);
            throw new Error(
              `Archive rollback would overwrite a concurrent change at ${snapshot.target}. ` +
                `The displaced spec was retained at ${snapshot.displacedPath}.`
            );
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
          await fs.rename(snapshot.displacedPath, snapshot.target);
          snapshot.displacedPath = undefined;
          continue;
        }
        try {
          const current = await fs.lstat(snapshot.target);
          const unchangedSymlink =
            snapshot.symlink !== undefined &&
            current.isSymbolicLink() &&
            (await fs.readlink(snapshot.target)) === snapshot.symlink;
          // Re-read to confirm the target still holds the snapshot content; a
          // mismatch means a concurrent edit, and rollback throws below rather
          // than overwrite it (CodeQL js/file-system-race is intentional here).
          const unchangedFile =
            snapshot.symlink === undefined &&
            snapshot.content !== undefined &&
            current.isFile() &&
            (await fs.readFile(snapshot.target)).equals(snapshot.content);
          if (unchangedSymlink || unchangedFile) continue;
          throw new Error(
            `Archive rollback would overwrite a concurrent change at ${snapshot.target}.`
          );
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      } else {
        let current;
        try {
          current = await fs.lstat(snapshot.target);
        } catch (error) {
          if (
            (error as NodeJS.ErrnoException).code === 'ENOENT' &&
            !snapshot.existed
          ) {
            continue;
          }
          throw error;
        }
        if (
          (snapshot.symlink !== undefined &&
            (!current.isSymbolicLink() ||
              (await fs.readlink(snapshot.target)) !== snapshot.symlink)) ||
          (snapshot.symlink === undefined &&
            (!current.isFile() ||
              (snapshot.mode !== undefined && current.mode !== snapshot.mode)))
        ) {
          throw new Error(
            `Archive rollback would overwrite a concurrent change at ${snapshot.target}.`
          );
        }
        // Re-read at rollback: only restore when current content matches what
        // archive wrote or snapshotted; otherwise abort to preserve a concurrent
        // change (CodeQL js/file-system-race is intentional here).
        const currentContent = await fs.readFile(snapshot.target);
        const originalContent =
          snapshot.symlink !== undefined && !snapshot.contentExisted
            ? undefined
            : snapshot.content;
        if (
          originalContent !== undefined &&
          currentContent.equals(originalContent)
        ) {
          continue;
        }
        if (
          snapshot.expectedContent === undefined ||
          !currentContent.equals(snapshot.expectedContent)
        ) {
          throw new Error(
            `Archive rollback would overwrite a concurrent change at ${snapshot.target}.`
          );
        }
      }

      if (!snapshot.existed) {
        await fs.rm(snapshot.target, { force: true });
        // Only a capability directory this write created is ours to take back.
        // One the user already had stays, empty or not, with its own mode -
        // pruneEmptyDirs never removes its boundary.
        await pruneEmptyDirs(
          path.dirname(snapshot.target),
          snapshot.pruneBoundary ?? mainSpecsDir
        );
        continue;
      }
      if (snapshot.symlink !== undefined) {
        if (snapshot.outcome === 'retire') {
          await fs.mkdir(path.dirname(snapshot.target), { recursive: true });
          await fs.symlink(snapshot.symlink, snapshot.target);
        } else if (snapshot.contentExisted) {
          await fs.writeFile(snapshot.target, snapshot.content!);
        } else {
          const referent = path.resolve(path.dirname(snapshot.target), snapshot.symlink);
          await fs.rm(referent, { force: true });
        }
        continue;
      }
      if (snapshot.content !== undefined) {
        await fs.mkdir(path.dirname(snapshot.target), { recursive: true });
        await fs.writeFile(snapshot.target, snapshot.content);
        if (snapshot.mode !== undefined) await fs.chmod(snapshot.target, snapshot.mode);
      }
    } catch (error) {
      errors.push(error instanceof Error ? error : new Error(String(error)));
    }
  }
  if (errors.length > 0) {
    throw new Error(errors.map(({ message }) => message).join(' '));
  }
}

async function finalizeRetirementBackups(
  snapshots: SpecSnapshot[],
  mainSpecsDir: string
): Promise<void> {
  const errors: string[] = [];
  for (const snapshot of snapshots) {
    if (snapshot.outcome !== 'retire' || snapshot.displacedPath === undefined) continue;
    const displacedPath = snapshot.displacedPath;
    try {
      if (
        snapshot.displacedFingerprint === undefined ||
        (await fingerprintMovablePath(displacedPath)) !== snapshot.displacedFingerprint
      ) {
        throw new Error('the displaced spec changed after retirement verification');
      }
      await finalizeRetiredSpec(snapshot.target, displacedPath, mainSpecsDir);
      snapshot.displacedPath = undefined;
    } catch (error) {
      errors.push(
        `Could not finalize the retirement backup at ${displacedPath} ` +
          `(${error instanceof Error ? error.message : String(error)}).`
      );
    }
  }
  if (errors.length > 0) {
    throw new RetirementCleanupError(
      `${errors.join(' ')} The change was archived, but retirement cleanup did not complete. Inspect all reported recovery paths before recovery or cleanup.`
    );
  }
}

interface StagedIncomingChange {
  name: string;
  stagedDir: string;
  alreadyPublished?: string;
}

/** The change folder `from` names: the folder itself, or `<name>` in that project, active or archived. */
async function locateIncomingChange(from: string, changeName: string): Promise<string | null> {
  const base = path.resolve(from);
  const isChangeDir = async (dir: string): Promise<boolean> =>
    fs.stat(path.join(dir, METADATA_FILENAME)).then((stat) => stat.isFile(), () => false);
  if (path.basename(base).endsWith(changeName) && (await isChangeDir(base))) return base;

  const changesDir = path.join(base, 'openspec', 'changes');
  const active = path.join(changesDir, changeName);
  if (await fs.stat(active).then((stat) => stat.isDirectory(), () => false)) return active;

  const archiveDir = path.join(changesDir, 'archive');
  const archived = (await fs.readdir(archiveDir).catch(() => [] as string[]))
    .filter((entry) => entry === changeName || archivedNameMatches(entry, changeName))
    .sort();
  const latest = archived.at(-1);
  return latest ? path.join(archiveDir, latest) : null;
}

function archivedNameMatches(entry: string, changeName: string): boolean {
  return ARCHIVE_DATE_PREFIX_PATTERN.test(entry) && entry.slice(11) === changeName;
}

/**
 * Guards against lost work when two changes rewrite the same requirement.
 *
 * A MODIFIED, REMOVED or RENAMED entry replaces a requirement wholesale. If
 * that requirement changed here after the change was planned, applying the
 * entry would silently undo someone else's published update. The change
 * records the revision it was planned against (`specs_revision`), so the two
 * versions of each rewritten requirement can be compared. ADDED entries are
 * not checked: the merge already refuses a requirement that exists.
 *
 * Skipped, never failed, when there is nothing to compare against: no
 * recorded revision, this root is not a Git checkout, or the revision is not
 * in its history.
 */
async function assertSpecsUnchangedSincePlanned(
  source: string,
  root: ResolvedOpenSpecRoot
): Promise<void> {
  let revision: string | undefined;
  try {
    const metadata = await fs.readFile(path.join(source, METADATA_FILENAME), 'utf-8');
    revision = /^specs_revision:\s*["']?([0-9a-f]{7,64})["']?\s*$/m.exec(metadata)?.[1];
  } catch {
    return;
  }
  if (!revision) return;

  const changed: string[] = [];
  for (const { id, specFile } of await discoverSpecFiles(path.join(source, 'specs'))) {
    const plan = parseDeltaSpec(await fs.readFile(specFile, 'utf-8'));
    const rewritten = [
      ...plan.modified.map((block) => block.name),
      ...plan.removed,
      ...plan.renamed.map((rename) => rename.from),
    ];
    if (rewritten.length === 0) continue;

    const relative = path.posix.join('openspec', 'specs', ...id.split('/'), 'spec.md');
    const planned = await gitFileAtRevision(root.path, revision, relative);
    if (planned === null) continue;
    const current = await fs.readFile(path.join(root.specsDir, ...id.split('/'), 'spec.md'), 'utf-8').catch(() => '');

    const blocksOf = (content: string): Map<string, string> =>
      new Map(
        extractRequirementsSection(content).bodyBlocks.map((block) => [
          normalizeRequirementName(block.name),
          block.raw.trim(),
        ])
      );
    const before = blocksOf(planned);
    const now = blocksOf(current);
    for (const name of rewritten) {
      const key = normalizeRequirementName(name);
      if (before.get(key) !== now.get(key)) changed.push(`${id}: ${name}`);
    }
  }

  if (changed.length > 0) {
    throw new ArchiveBlockedError(
      'archive_specs_changed_since_planned',
      `These requirements changed here after the change was planned (at ${revision.slice(0, 8)}), and publishing would overwrite them: ${changed.join('; ')}.`,
      `In ${source}, rewrite those delta entries against the current spec so nothing published since is lost, set specs_revision in its ${METADATA_FILENAME} to the revision you compared with, then publish again.`
    );
  }
}

/**
 * Publishing a change that lives in another project: copy it into this root's
 * changes folder so the ordinary archive flow applies its spec updates here
 * and records it in this archive. The source is read, never written.
 */
async function stageIncomingChange(
  changeName: string | undefined,
  from: string,
  root: ResolvedOpenSpecRoot
): Promise<StagedIncomingChange> {
  if (!changeName) {
    throw new ArchiveBlockedError(
      'archive_change_name_required',
      'A change name is required with --from.',
      'openspec archive <change-name> --from <project>'
    );
  }
  const nameProblem = folderStyleNameProblem(changeName, 'Change name');
  if (nameProblem) {
    throw new ArchiveBlockedError('archive_change_name_invalid', nameProblem);
  }
  if (root.specsStore) {
    throw new ArchiveBlockedError(
      'archive_from_needs_spec_root',
      `This project keeps its specs in the '${root.specsStore.id}' store, so spec updates cannot be published here.`,
      `Run the command in a checkout of '${root.specsStore.id}'.`
    );
  }

  const source = await locateIncomingChange(from, changeName);
  if (!source) {
    throw new ArchiveBlockedError(
      'archive_change_not_found',
      `Change '${describeChangeName(changeName)}' not found in ${path.resolve(from)}.`
    );
  }

  const bareName = archivedNameMatches(path.basename(source), changeName) ? changeName : path.basename(source);
  const sourceSpecs = await fingerprintDirectoryContents(path.join(source, 'specs')).catch(() => '');
  for (const entry of await fs.readdir(root.archiveDir).catch(() => [] as string[])) {
    if (entry !== bareName && !archivedNameMatches(entry, bareName)) continue;
    const recorded = await fingerprintDirectoryContents(path.join(root.archiveDir, entry, 'specs')).catch(() => '');
    if (recorded === sourceSpecs) {
      return { name: bareName, stagedDir: '', alreadyPublished: entry };
    }
  }

  await assertSpecsUnchangedSincePlanned(source, root);

  const stagedDir = path.join(root.changesDir, bareName);
  if (await fs.lstat(stagedDir).then(() => true, () => false)) {
    throw new ArchiveBlockedError(
      'archive_incoming_name_taken',
      `This root already has an active change named '${describeChangeName(bareName)}'.`,
      'Archive or rename that change first.'
    );
  }
  await fs.mkdir(root.changesDir, { recursive: true });
  try {
    await fs.cp(source, stagedDir, { recursive: true, errorOnExist: true, force: false });
  } catch (error) {
    await fs.rm(stagedDir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  return { name: bareName, stagedDir };
}

export class ArchiveCommand {
  async execute(changeName?: string, options: ArchiveOptions = {}): Promise<void> {
    const json = !!options.json;

    let root: ResolvedOpenSpecRoot;
    try {
      root = await resolveOpenSpecRoot({
        ...(options.store !== undefined ? { store: options.store } : {}),
        ...(options.storePath !== undefined ? { storePath: options.storePath } : {}),
      });
    } catch (error) {
      if (json && isRootSelectionError(error)) {
        this.printJsonFailure(undefined, toArchiveDiagnostic(error));
        return;
      }
      throw error;
    }

    let staged: StagedIncomingChange | undefined;
    if (options.from !== undefined) {
      try {
        const incoming = await stageIncomingChange(changeName, options.from, root);
        if (incoming.alreadyPublished) {
          if (json) {
            console.log(
              JSON.stringify(
                { archive: null, alreadyPublished: incoming.alreadyPublished, root: toRootOutput(root) },
                null,
                2
              )
            );
          } else {
            console.log(
              `Change '${incoming.name}' is already published here as '${incoming.alreadyPublished}'. Nothing to do.`
            );
          }
          return;
        }
        staged = incoming;
        changeName = incoming.name;
      } catch (error) {
        if (json) {
          this.printJsonFailure(root, toArchiveDiagnostic(error));
          return;
        }
        throw error;
      }
    }

    try {
      await this.dispatch(changeName, options, root, json);
    } finally {
      // The staged copy moves into the archive on success. Anything left
      // behind is a publish that did not happen.
      if (staged) await fs.rm(staged.stagedDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async dispatch(
    changeName: string | undefined,
    options: ArchiveOptions,
    root: ResolvedOpenSpecRoot,
    json: boolean
  ): Promise<void> {
    if (json) {
      try {
        const result = await this.run(changeName, options, root, true);
        if (!result) {
          return;
        }
        console.log(JSON.stringify({ archive: result, root: toRootOutput(root) }, null, 2));
      } catch (error) {
        this.printJsonFailure(root, toArchiveDiagnostic(error));
      }
      return;
    }

    emitStoreRootBanner(root);
    await this.run(changeName, options, root, false);
  }

  private printJsonFailure(root: ResolvedOpenSpecRoot | undefined, diagnostic: ArchiveDiagnostic): void {
    console.log(
      JSON.stringify(
        {
          archive: null,
          ...(root ? { root: toRootOutput(root) } : {}),
          status: [diagnostic],
        },
        null,
        2
      )
    );
    process.exitCode = 1;
  }

  /**
   * Shared archive flow. In human mode (json=false) prompts and prose match
   * the historical behavior and cancellations return null. In JSON mode no
   * prose reaches stdout and every blocked path throws.
   */
  private async run(
    changeName: string | undefined,
    options: ArchiveOptions,
    root: ResolvedOpenSpecRoot,
    json: boolean
  ): Promise<ArchiveResult | null> {
    const changesDir = root.changesDir;
    const archiveDir = root.archiveDir;
    const mainSpecsDir = root.specsDir;

    const openspecDir = path.dirname(changesDir);

    // openspec/, changes/ and specs/ may be project-owned symlinks to another
    // directory; archive/ may not leave the changes directory it lives in.
    for (const [allowedDirectory, managedDir, allowLinkedLeaf] of [
      [root.path, openspecDir, true],
      [openspecDir, changesDir, true],
      [changesDir, archiveDir, false],
      ...(root.specsStore ? [] : [[openspecDir, mainSpecsDir, true] as const]),
    ] as const) {
      try {
        if (allowLinkedLeaf) {
          FileSystemUtils.assertPathWithinAllowingLinkedLeaf(allowedDirectory, managedDir);
        } else {
          FileSystemUtils.assertPathWithin(allowedDirectory, managedDir);
        }
      } catch {
        throw new ArchiveBlockedError(
          'archive_path_outside_root',
          `Refusing to archive through a path outside the OpenSpec root: ${managedDir}`
        );
      }
    }

    // Get change name interactively if not provided
    if (!changeName) {
      if (json) {
        throw new ArchiveBlockedError(
          'archive_change_name_required',
          'A change name is required: archive --json is non-interactive.',
          withStoreFlag(root, 'openspec archive <change-name> --json')
        );
      }
      const selectedChange = await this.selectChange(changesDir, root, options);
      if (!selectedChange) {
        console.log('No change selected. Aborting.');
        return null;
      }
      changeName = selectedChange;
    }

    const changeNameProblem = folderStyleNameProblem(changeName, 'Change name');
    if (changeNameProblem) {
      throw new ArchiveBlockedError('archive_change_name_invalid', changeNameProblem);
    }

    const changeDir = path.join(changesDir, changeName);

    // Verify change exists
    try {
      const stat = await fs.lstat(changeDir);
      if (stat.isSymbolicLink()) {
        throw new ArchiveBlockedError(
          'archive_change_symlink',
          `Change '${changeName}' is a symbolic link. Replace it with a real directory before archiving.`
        );
      }
      if (!stat.isDirectory()) {
        throw new Error(`Change '${changeName}' not found.`);
      }
    } catch (error) {
      if (error instanceof ArchiveBlockedError) throw error;
      const available = await listActiveChangeNames(changesDir);
      throw new ArchiveBlockedError(
        'archive_change_not_found',
        available.length > 0
          ? `Change '${changeName}' not found. Available changes: ${available.join(', ')}`
          : `Change '${changeName}' not found. No active changes exist in this root.`
      );
    }

    // Archiving a namespace folder moves an active, unfinished change into the
    // archive under a name nobody will look for, and never applies its deltas.
    // That is silent data loss, so it is refused outright rather than warned
    // about (#1846).
    const nested = await findNestedChangesIn(changesDir, changeName);
    if (nested) {
      throw new ArchiveBlockedError(
        'archive_change_is_namespace_folder',
        `Cannot archive '${changeName}': ${describeNestedChange(nested)}`,
        `Rename openspec/changes/${nested.nested[0]}/ to a flat change directory, then archive it.`
      );
    }

    const unknownMetadataKeys = readUnknownChangeMetadataKeys(changeDir);
    const unknownMetadataWarning =
      unknownMetadataKeys.length > 0
        ? formatUnknownChangeMetadataKeysMessage(unknownMetadataKeys)
        : undefined;
    if (unknownMetadataWarning && !json) {
      console.warn(chalk.yellow(unknownMetadataWarning));
    }

    const skipValidation = options.validate === false || options.noValidate === true;

    // Validate specs and change before archiving
    if (!skipValidation) {
      const validator = new Validator();
      let hasValidationErrors = false;

      // Validate proposal.md (informative only; human mode prints warnings)
      if (!json) {
        const changeFile = path.join(changeDir, 'proposal.md');
        try {
          await fs.access(changeFile);
          const changeReport = await validator.validateChange(changeFile);
          // Proposal validation is informative only (do not block archive).
          // `validateChange` parses the change together with its delta specs,
          // so it also raises requirement-level issues under
          // `deltas.<n>.requirement(s)`. Those
          // are not proposal problems, and reporting them here was noisy and
          // sometimes wrong (#498): the change parser records every requirement
          // under both `requirement` and `requirements`, so each defect was
          // printed twice, and REMOVED requirements — names-only by design —
          // produced a "missing scenario" warning for a correct removal.
          // Genuine delta defects are still caught below, by the delta spec
          // validation and by the rebuilt-spec check that runs before any write.
          const proposalIssues = changeReport.issues.filter(
            (issue) => !/^deltas\.\d+\.requirements?\./.test(issue.path)
          );
          if (!changeReport.valid && proposalIssues.length > 0) {
            console.log(chalk.yellow(`\nProposal warnings in proposal.md (non-blocking):`));
            for (const issue of proposalIssues) {
              const symbol = issue.level === 'ERROR' ? '⚠' : (issue.level === 'WARNING' ? '⚠' : 'ℹ');
              console.log(chalk.yellow(`  ${symbol} ${issue.message}`));
            }
          }
        } catch {
          // Change file doesn't exist, skip validation
        }
      }

      // Validate delta-formatted spec files under the change directory if present
      const changeSpecsDir = path.join(changeDir, 'specs');
      // A spec.md at the specs/ root is never merged, so archiving a change
      // that has one drops its content whether or not it carries delta headers
      // (#1385). Its existence alone must run validation, which reports it and
      // blocks the archive. A directory named spec.md is a normal capability
      // folder, so only a regular file counts.
      const rootSpecStat = await fs.stat(path.join(changeSpecsDir, 'spec.md')).catch(() => null);
      let hasDeltaSpecs = rootSpecStat?.isFile() === true;
      // Likewise for delta sections in any other file the merge path does not
      // read (specs/<capability>.md, a note beside spec.md): without this the
      // zero-delta leniency below archives the change as done with nothing
      // merged, although validate rejects it.
      if (!hasDeltaSpecs) {
        hasDeltaSpecs = (await findUnreadDeltaFiles(changeSpecsDir)).length > 0;
      }
      // A change that declares skip_specs must not carry any file under
      // specs/ — validate reports that as a conflict, so archive has to run
      // the same check instead of skipping validation because the files
      // happen to have no delta headers. A marker that cannot be honored
      // (skip_specs mentioned but the metadata fails the shared shape, or
      // names a schema that does not resolve) also
      // forces validation, so archive and validate always agree about the
      // marker. Unreadable specs/ fails closed into validation too. (An
      // UNMARKED zero-delta change still archives with only non-blocking
      // proposal warnings — a gap that predates the marker and is left
      // unchanged here.)
      if (!hasDeltaSpecs) {
        const marker = readSkipSpecsMarker(changeDir);
        if (marker.invalidReason) {
          hasDeltaSpecs = true;
        } else if (marker.declared) {
          let specsDirHasFiles = true;
          try {
            specsDirHasFiles = await hasAnyFileUnder(changeSpecsDir);
          } catch {
            // fall through with true: let validation surface the conflict
          }
          hasDeltaSpecs = specsDirHasFiles;
        }
      }
      for (const { specFile } of hasDeltaSpecs ? [] : await discoverSpecFiles(changeSpecsDir)) {
        try {
          const content = await fs.readFile(specFile, 'utf-8');
          // Case-insensitive to match the delta parser, so a lowercase header
          // routes through the same delta validation that validate runs.
          if (/^##\s+(ADDED|MODIFIED|REMOVED|RENAMED)\s+Requirements/im.test(content)) {
            hasDeltaSpecs = true;
            break;
          }
        } catch {}
      }
      if (hasDeltaSpecs) {
        // No mainSpecsDir here on purpose: the scenario-loss check standalone
        // validate runs (#1477) is the same one buildUpdatedSpec enforces a few
        // steps later, and reporting it here would relabel that failure.
        const deltaReport = await validator.validateChangeDeltaSpecs(changeDir);
        if (!deltaReport.valid) {
          hasValidationErrors = true;
          if (!json) {
            console.log(chalk.red(`\nValidation errors in change delta specs:`));
            for (const issue of deltaReport.issues) {
              if (issue.level === 'ERROR') {
                console.log(chalk.red(`  ✗ ${issue.message}`));
              } else if (issue.level === 'WARNING') {
                console.log(chalk.yellow(`  ⚠ ${issue.message}`));
              }
            }
          }
        }
      }

      if (hasValidationErrors) {
        if (json) {
          throw new ArchiveBlockedError(
            'archive_validation_failed',
            `Validation failed for change '${changeName}'.`,
            `Run ${withStoreFlag(root, `openspec validate ${changeName}`)} for details, fix the errors, or rerun with --no-validate.`
          );
        }
        console.log(chalk.red('\nValidation failed. Please fix the errors before archiving.'));
        console.log(chalk.yellow('To skip validation (not recommended), use --no-validate flag.'));
        process.exitCode = 1;
        return null;
      }
    } else if (json) {
      if (!options.yes) {
        throw new ArchiveBlockedError(
          'archive_confirmation_required',
          'Skipping validation requires confirmation: rerun with --yes.',
          withStoreFlag(root, 'openspec archive <change-name> --json --no-validate --yes')
        );
      }
    } else {
      // Log warning when validation is skipped
      const timestamp = new Date().toISOString();

      if (!options.yes) {
        const proceed = await confirmOrBlock(
          {
            message: chalk.yellow('⚠️  WARNING: Skipping validation may archive invalid specs. Continue? (y/N)'),
            default: false
          },
          () =>
            new ArchiveBlockedError(
              'archive_confirmation_required',
              'Skipping validation requires confirmation, and no answer could be read from stdin.',
              rerunCommand(root, changeName!, options)
            )
        );
        if (!proceed) {
          console.log('Archive cancelled.');
          return null;
        }
      } else {
        console.log(chalk.yellow(`\n⚠️  WARNING: Skipping validation may archive invalid specs.`));
      }

      console.log(chalk.yellow(`[${timestamp}] Validation skipped for change: ${changeName}`));
      console.log(chalk.yellow(`Affected files: ${changeDir}`));
    }

    // Show progress and check for incomplete tasks
    const progress = await getTaskProgressForChange(changesDir, changeName, path.resolve(changesDir, '..', '..'));
    if (!json) {
      const status = formatTaskStatus(progress);
      console.log(`Task status: ${status}`);
    }

    const incompleteTasks = Math.max(progress.total - progress.completed, 0);
    if (incompleteTasks > 0) {
      if (json) {
        if (!options.yes) {
          throw new ArchiveBlockedError(
            'archive_tasks_incomplete',
            `${incompleteTasks} incomplete task(s) found for change '${changeName}'.`,
            'Complete the tasks or rerun with --yes.'
          );
        }
      } else if (!options.yes) {
        const proceed = await confirmOrBlock(
          {
            message: `Warning: ${incompleteTasks} incomplete task(s) found. Continue?`,
            default: false
          },
          () =>
            new ArchiveBlockedError(
              'archive_tasks_incomplete',
              `${incompleteTasks} incomplete task(s) found for change '${describeChangeName(changeName!)}', and no answer could be read from stdin.`,
              `Complete the tasks or rerun with ${rerunCommand(root, changeName!, options)}`
            )
        );
        if (!proceed) {
          console.log('Archive cancelled.');
          return null;
        }
      } else {
        console.log(`Warning: ${incompleteTasks} incomplete task(s) found. Continuing due to --yes flag.`);
      }
    }

    // Settle the archive destination BEFORE touching any spec. The name depends
    // only on the change, and a collision is routine (archiving twice in a day,
    // a restored change), so discovering it after the merge would leave specs
    // rewritten - or a capability retired - for an archive that never happened.
    //
    // Names that already carry a date prefix keep it: re-prefixing would stutter
    // the name, and when the archive runs on a later day the folder would sort
    // under a day on which the change did not happen (#1309).
    const archiveName = ARCHIVE_DATE_PREFIX_PATTERN.test(changeName)
      ? changeName
      : `${formatLocalDate()}-${changeName}`;
    const archivePath = path.join(archiveDir, archiveName);

    // Read once, before any spec is touched: whether this change is allowed to
    // retire a capability at all. An unhonorable marker counts as undeclared,
    // exactly as skip_specs treats one, so metadata the rest of the CLI rejects
    // can never authorise a deletion.
    const retirementMarker = readRetireCapabilitiesMarker(changeDir);
    const retirementDeclared = retirementMarker.declared;
    const retirementAuthorizationFingerprint = retirementDeclared
      ? await fingerprintPortableContent(path.join(changeDir, METADATA_FILENAME))
      : undefined;

    await assertArchiveDestinationAvailable(archivePath, archiveName);
    await fs.mkdir(archiveDir, { recursive: true });
    const claimPath = archiveClaimPath(archivePath, archiveName);
    let archiveClaim: ArchiveClaim | undefined;

    try {
      // Handle spec updates unless skipSpecs flag is set
      let specsUpdated = false;
      let totals: ArchiveResult['totals'];
      const specWarnings: string[] = [];
      let changeArchived = false;
      let specsPending: ArchiveResult['specsPending'];
      if (root.specsStore) {
        // The specs belong to a store. Finishing a change never writes to a
        // checkout the session does not own; the updates are published from a
        // checkout of the store instead.
        const pendingSpecs = (await findSpecUpdates(changeDir, mainSpecsDir)).map((update) => update.id);
        if (pendingSpecs.length > 0) {
          specsPending = {
            store_id: root.specsStore.id,
            specs: pendingSpecs,
            publish: `openspec archive ${quoteChangeName(changeName)} --from ${quoteForShell(root.path) ?? '<this project>'}`,
          };
        }
      } else if (options.skipSpecs) {
      if (!json) {
        console.log('Skipping spec updates (--skip-specs flag provided).');
      }
    } else {
      // Find specs to update
      const specUpdates = await findSpecUpdates(changeDir, mainSpecsDir);

      if (specUpdates.length > 0) {
        if (!json) {
          console.log('\nSpecs to update:');
          for (const update of specUpdates) {
            const status = update.exists ? 'update' : 'create';
            const capability = update.id;
            console.log(`  ${capability}: ${status}`);
          }
        }

        // Build the proposed updates before asking permission to apply them.
        // buildUpdatedSpec also reports content that the merge would drop, so
        // the confirmation must come after this preview.
        const prepared: Array<{
          update: SpecUpdate;
          rebuilt: string;
          counts: { added: number; modified: number; removed: number; renamed: number };
          outcome: SpecOutcome;
          noRequirementBlocks: boolean;
          unaccountedContent: string[];
          sourceFingerprint: string;
          sourceContentFingerprint: string;
          targetFingerprint: string;
          targetMovableFingerprint: string;
        }> = [];
        let prepareError: unknown;
        try {
          for (const update of specUpdates) {
            const sourceBeforeBuild = await fingerprintPath(update.source);
            const targetBeforeBuild = await fingerprintPath(update.target);
            const built = await buildUpdatedSpec(update, changeName!, { silent: true });
            const sourceAfterBuild = await fingerprintPath(update.source);
            const targetAfterBuild = await fingerprintPath(update.target);
            if (
              sourceBeforeBuild !== sourceAfterBuild ||
              targetBeforeBuild !== targetAfterBuild
            ) {
              throw new Error(
                `Spec inputs for '${update.id}' changed while archive was preparing the preview.`
              );
            }
            prepared.push({
              update,
              rebuilt: built.rebuilt,
              counts: built.counts,
              outcome: await decideSpecOutcome(
                update,
                built,
                skipValidation,
                retirementDeclared
              ),
              noRequirementBlocks: built.noRequirementBlocks,
              unaccountedContent: built.unaccountedContent,
              sourceFingerprint: sourceAfterBuild,
              sourceContentFingerprint: await fingerprintPortableContent(update.source),
              targetFingerprint: targetAfterBuild,
              targetMovableFingerprint: await fingerprintMovablePath(update.target),
            });
            specWarnings.push(...built.warnings);
          }
        } catch (err: unknown) {
          // A user may still decline spec updates and archive the change, as
          // before this preview existed. Defer the error until they accept.
          prepareError = err;
        }
        if (prepareError === undefined && !json) {
          for (const warning of specWarnings) {
            console.log(chalk.yellow(`⚠️  Warning: ${warning}`));
          }
        }

        let shouldUpdateSpecs = true;
        if (!options.yes) {
          if (json) {
            throw new ArchiveBlockedError(
              'archive_confirmation_required',
              `Updating ${specUpdates.length} spec(s) requires confirmation: rerun with --yes.`,
              withStoreFlag(root, 'openspec archive <change-name> --json --yes')
            );
          }
          shouldUpdateSpecs = await confirmOrBlock(
            {
              message: 'Proceed with spec updates?',
              default: true
            },
            () =>
              new ArchiveBlockedError(
                'archive_confirmation_required',
                `Updating ${specUpdates.length} spec(s) requires confirmation, and no answer could be read from stdin.`,
                rerunCommand(root, changeName!, options)
              )
          );
          if (!shouldUpdateSpecs) {
            console.log('Skipping spec updates. Proceeding with archive.');
          }
        }

        if (shouldUpdateSpecs) {
          // The confirmation may stay open while another editor changes a main
          // spec. Never apply the proposal built before the prompt to a newer
          // baseline: in particular, a stale retirement decision must not
          // delete a requirement added while the prompt was waiting.
          if (prepareError === undefined) {
            try {
              const currentRetirementMarker = readRetireCapabilitiesMarker(changeDir);
              if (
                currentRetirementMarker.declared !== retirementMarker.declared ||
                currentRetirementMarker.invalidReason !== retirementMarker.invalidReason
              ) {
                throw new Error(
                  `The ${METADATA_FILENAME} retirement authorization changed while archive was awaiting confirmation.`
                );
              }
              const currentUpdates = await findSpecUpdates(changeDir, mainSpecsDir);
              const currentById = new Map(currentUpdates.map((update) => [update.id, update]));
              if (currentUpdates.length !== prepared.length) {
                throw new Error('The change specs changed while archive was awaiting confirmation.');
              }
              for (const proposed of prepared) {
                const current = currentById.get(proposed.update.id);
                if (!current) {
                  throw new Error(
                    `The delta for '${proposed.update.id}' changed while archive was awaiting confirmation.`
                  );
                }
                if (
                  (await fingerprintPath(current.source)) !== proposed.sourceFingerprint ||
                  (await fingerprintPath(current.target)) !== proposed.targetFingerprint
                ) {
                  throw new Error(
                    `Spec inputs for '${proposed.update.id}' changed while archive was awaiting confirmation. ` +
                      'No files were changed; review the new content and rerun.'
                  );
                }
                const rebuilt = await buildUpdatedSpec(current, changeName!, { silent: true });
                const outcome = await decideSpecOutcome(
                  current,
                  rebuilt,
                  skipValidation,
                  retirementDeclared
                );
                if (
                  current.exists !== proposed.update.exists ||
                  rebuilt.rebuilt !== proposed.rebuilt ||
                  JSON.stringify(rebuilt.counts) !== JSON.stringify(proposed.counts) ||
                  outcome !== proposed.outcome
                ) {
                  throw new Error(
                    `Main spec '${proposed.update.id}' changed while archive was awaiting confirmation. ` +
                      'No files were changed; review the new content and rerun.'
                  );
                }
              }
            } catch (error) {
              prepareError = error;
            }
          }

          if (prepareError !== undefined) {
            const message =
              prepareError instanceof Error ? prepareError.message : String(prepareError);
            if (json) {
              throw new ArchiveBlockedError(
                'archive_spec_update_failed',
                message,
                'Fix the change delta specs and rerun. No files were changed.'
              );
            }
            console.log(message);
            console.log('Aborted. No files were changed.');
            process.exitCode = 1;
            return null;
          }

          // Validate every rebuilt spec before writing any of them, so a
          // late validation failure really does leave all targets unchanged.
          if (!skipValidation) {
            for (const p of prepared) {
              // A retirement was already put to the validator, and failed on
              // nothing but "no requirements" - there is no spec left to write,
              // so re-reporting that one error would just abort the fix (#1302).
              if (p.outcome !== 'write') continue;
              const specName = p.update.id;
              const report = await new Validator().validateSpecContent(specName, p.rebuilt);
              if (!report.valid) {
                // This run is what emptied the capability, and "no
                // requirements" is the only thing wrong with the spec that
                // would be written - so retiring it is what archive would do,
                // and what stands in the way of that is worth saying. Not
                // always the *only* fix: a live requirement can be hiding in a
                // second `## Requirements` section the validator never reaches,
                // and merging the sections fixes that spec without a deletion.
                const emptiedByThisRun =
                  p.update.exists &&
                  p.counts.removed > 0 &&
                  p.noRequirementBlocks &&
                  (await isRetirableSpec(specName, p.rebuilt));
                // The dead end #1302 describes: the rebuilt spec is unwritable
                // for exactly one reason, and retiring the capability is the
                // fix - but only the author can authorise deleting the spec, so
                // the abort names the marker instead of just rejecting. Says so
                // only when the marker is the ONLY thing missing, so it never
                // sends someone after a marker that would not have helped.
                const retirementHint =
                  !retirementDeclared && emptiedByThisRun && p.unaccountedContent.length === 0
                    ? `This change removes the last requirement '${specName}' has. To retire the` +
                      ` capability and delete its spec, add \`retire_capabilities: true\` to the` +
                      ` change's ${METADATA_FILENAME} (alongside its \`schema:\`, which that file` +
                      ` requires), then rerun.` +
                      (retirementMarker.invalidReason
                        ? ` The marker present now cannot be honored (${retirementMarker.invalidReason}).`
                        : '')
                    : undefined;
                // #1696: the marker is missing AND the file holds content a
                // retirement cannot account for, so this abort said nothing at
                // all - just "must have at least one requirement", with no way
                // forward. It names the content instead of the marker, on
                // purpose: the marker is only ever named when adding it would
                // really let the archive through, and here it would not. Once
                // the content is resolved the rerun names the marker.
                const blockedRetirementHint =
                  !retirementDeclared && emptiedByThisRun && p.unaccountedContent.length > 0
                    ? `This change removes the last requirement '${specName}' has, so the rebuilt ` +
                      `spec has none left and cannot be written. Retiring the capability is what ` +
                      `archive does instead, and it is refused while the spec holds content the ` +
                      `merge cannot safely account for and deleting the file would take with it: ` +
                      `${describeUnaccountedContent(p.unaccountedContent)}. ` +
                      'Move it into `## Purpose` or a canonical requirement, or delete the spec by hand, then rerun.' +
                      // Said here too, because an author looking at a marker they
                      // believe authorises the deletion should not have to clear
                      // the content first to find out it was never read.
                      (retirementMarker.invalidReason
                        ? ` The marker present now cannot be honored (${retirementMarker.invalidReason}).`
                        : '')
                    : undefined;
                // The marker was set and retirement was still refused. Saying
                // nothing left the author who did exactly what the docs asked
                // back in the original dead end with no signal that their
                // marker had been read at all.
                // The author asked for a retirement and got the bare
                // validation abort. Name the lines that stood in the way.
                const refusalReason =
                  retirementDeclared &&
                  p.unaccountedContent.length > 0 &&
                  (await isRetirableSpec(specName, p.rebuilt))
                    ? `'${specName}' declares retire_capabilities, but the spec holds content the merge ` +
                      `cannot safely account for and deleting the file would take with it: ` +
                      `${describeUnaccountedContent(p.unaccountedContent)}. ` +
                      'Move it into `## Purpose` or a canonical requirement, or delete the spec by hand.'
                    : undefined;
                if (json) {
                  throw new ArchiveBlockedError(
                    'archive_spec_validation_failed',
                    `Rebuilt spec for '${specName}' failed validation. No files were changed.`,
                    refusalReason ??
                      retirementHint ??
                      blockedRetirementHint ??
                      `Run ${withStoreFlag(root, `openspec validate ${specName}`)} after fixing the change deltas.`
                  );
                }
                console.log(chalk.red(`\nValidation errors in rebuilt spec for ${specName} (will not write changes):`));
                for (const issue of report.issues) {
                  if (issue.level === 'ERROR') console.log(chalk.red(`  ✗ ${issue.message}`));
                  else if (issue.level === 'WARNING') console.log(chalk.yellow(`  ⚠ ${issue.message}`));
                }
                if (retirementHint) console.log(chalk.yellow(`  → ${retirementHint}`));
                if (blockedRetirementHint) console.log(chalk.yellow(`  → ${blockedRetirementHint}`));
                if (refusalReason) console.log(chalk.yellow(`  → ${refusalReason}`));
                console.log('Aborted. No files were changed.');
                process.exitCode = 1;
                return null;
              }
            }
          }

          // A legitimate concurrent archive cannot pass the exclusive claim,
          // while this catches an external process that created the final
          // destination during a confirmation prompt. Check before the first
          // spec mutation so a collision never strands a write or retirement.
          await assertArchiveDestinationAvailable(archivePath, archiveName);
          archiveClaim = await claimArchiveDestination(archivePath, archiveName);
          await assertArchiveDestinationAvailable(archivePath, archiveName);
          const mutations = prepared
            .filter(
              ({ outcome, counts }) =>
                outcome === 'retire' ||
                (outcome === 'write' &&
                  counts.added + counts.modified + counts.removed + counts.renamed > 0)
            )
            .map(({ update, outcome, rebuilt }) => ({
              update,
              outcome: outcome as 'write' | 'retire',
              rebuilt,
            }));
          const hasRetirements = mutations.some(({ outcome }) => outcome === 'retire');
          await assertDistinctMutationTargets(mutations);
          for (const proposed of prepared) {
            if (
              (await fingerprintPath(proposed.update.source)) !== proposed.sourceFingerprint ||
              (await fingerprintPath(proposed.update.target)) !== proposed.targetFingerprint
            ) {
              throw new Error(
                `Spec inputs for '${proposed.update.id}' changed before archive could apply them. ` +
                  'No files were changed; review the new content and rerun.'
              );
            }
          }
          const specSnapshots = await captureSpecSnapshots(mutations, mainSpecsDir);
          const specSnapshotsByTarget = new Map(
            specSnapshots.map((snapshot) => [snapshot.target, snapshot])
          );

          const mutationAttempts = new Set<string>();
          try {
            // All validations passed; write files and display counts
            const writeTotals = { added: 0, modified: 0, removed: 0, renamed: 0 };
            let wroteAny = false;
          for (const p of prepared) {
            // Deletions are deferred to the loop below.
            if (p.outcome !== 'write') continue;
            const { added, modified, removed, renamed } = p.counts;
            if (added + modified + removed + renamed === 0) {
              // Every operation was already synced: rewriting the file would
              // only churn normalization differences into it.
              continue;
            }
            await writeUpdatedSpec(p.update, p.rebuilt, p.counts, {
              silent: json,
              beforeMutate: async () => {
                if (
                  (await fingerprintSpecInputs(p.update)) !==
                  `${p.sourceFingerprint}\n${p.targetFingerprint}`
                ) {
                  throw new Error(
                    `Spec inputs for '${p.update.id}' changed before archive could write them.`
                  );
                }
                mutationAttempts.add(p.update.target);
              },
              // Cross-root paths must be absolute when a store is selected.
              ...(isStoreSelectedRoot(root) ? { displayPath: p.update.target } : {}),
            });
            wroteAny = true;
            writeTotals.added += added;
            writeTotals.modified += modified;
            writeTotals.removed += removed;
            writeTotals.renamed += renamed;
          }

          // Retirements run only after every write has succeeded. If any
          // later mutation fails, the snapshots below restore every target.
          for (const p of prepared) {
            if (p.outcome !== 'retire') continue;
            const { retired, resolvedPath, displacedPath } = await retireSpec(
              p.update,
              mainSpecsDir,
              {
                silent: json,
                deferDelete: true,
                beforeMutate: async () => {
                  if (retirementAuthorizationFingerprint === undefined) {
                    throw new Error(
                      `The ${METADATA_FILENAME} retirement authorization is unavailable.`
                    );
                  }
                  await assertRetirementAuthorization(
                    changeDir,
                    retirementAuthorizationFingerprint
                  );
                  if (
                    (await fingerprintSpecInputs(p.update)) !==
                    `${p.sourceFingerprint}\n${p.targetFingerprint}`
                  ) {
                    throw new Error(
                      `Spec inputs for '${p.update.id}' changed before archive could retire them.`
                    );
                  }
                  mutationAttempts.add(p.update.target);
                },
                verifyDisplaced: async (displacedPath) => {
                  await assertRetirementAuthorization(
                    changeDir,
                    retirementAuthorizationFingerprint!
                  );
                  if (
                    (await fingerprintMovablePath(displacedPath)) !==
                    p.targetMovableFingerprint
                  ) {
                    throw new Error(
                      `Main spec '${p.update.id}' changed while archive was securing it for retirement.`
                    );
                  }
                },
                ...(isStoreSelectedRoot(root) ? { displayPath: p.update.target } : {}),
              }
            );
            if (!retired) continue;
            const retirementSnapshot = specSnapshotsByTarget.get(p.update.target);
            if (retirementSnapshot === undefined || displacedPath === undefined) {
              throw new Error(
                `Could not track the displaced main spec for '${p.update.id}' during retirement.`
              );
            }
            retirementSnapshot.displacedPath = displacedPath;
            retirementSnapshot.displacedFingerprint = p.targetMovableFingerprint;
            wroteAny = true;
            // A rename applied on the way to the retirement still happened;
            // folding every count in keeps the totals honest about the whole
            // delta.
            writeTotals.added += p.counts.added;
            writeTotals.modified += p.counts.modified;
            writeTotals.removed += p.counts.removed;
            writeTotals.renamed += p.counts.renamed;
            // Deleting a file is the one archive outcome a JSON consumer cannot
            // infer from the totals, so it is recorded the way every other
            // spec-merge divergence is. Purpose always goes with the file, so it
            // is named too rather than left to the reader to work out, and the
            // note carries the command that brings the file back.
            const lost = ['Purpose'];
            // Derived from the path that was unlinked, never rebuilt from the
            // capability id: on a case-insensitive filesystem the id and the
            // real directory can differ in case, and git is case-sensitive, so
            // an id-derived path is one git rejects.
            // `update.target` is built from the capability id, so on a
            // case-insensitive filesystem it can differ in case from the file
            // that was actually unlinked - and git is case-sensitive, so the
            // printed command is one git rejects. A capability directory
            // symlinked to a sibling has the same problem without leaving the
            // tree. `retiredPath` carries the resolved path, so it wins
            // whenever it disagrees, not only when it escapes.
            const unlinkedPath = resolvedPath ?? p.update.target;
            // Measured against the REAL root, so the platform's own
            // `/var` -> `/private/var` link does not read as an escape. A path
            // that genuinely sits outside stays absolute, which is what routes
            // it to prose guidance instead of a command git would reject.
            const realRoot = await fs.realpath(root.path).catch(() => root.path);
            const relativeToRoot = path.relative(realRoot, unlinkedPath);
            const insideRoot =
              relativeToRoot !== '' &&
              !relativeToRoot.startsWith('..') &&
              !path.isAbsolute(relativeToRoot);
            const deletedPath =
              isStoreSelectedRoot(root) || !insideRoot
                ? unlinkedPath
                : relativeToRoot.split(path.sep).join('/');
            // A command is offered only when pasting it where archive was run
            // would actually work. An absolute path here means the file did not
            // live under that directory - a selected store, or a symlinked
            // capability directory - and `git checkout HEAD -- <abs>` is rejected
            // from a different worktree however it is quoted, so that case gets
            // guidance instead of a command that cannot run. A path with no
            // portable shell spelling is handled the same way.
            //
            // Conditional on purpose, too: whether the file is in `HEAD` is not
            // something archive knows - a spec an earlier archive CREATED and
            // nobody has committed yet is not - and promising recovery is the one
            // claim this feature must not get wrong.
            const pasteablePath = path.isAbsolute(deletedPath)
              ? undefined
              : quoteForShell(`:(top)${deletedPath}`);
            const recovery = pasteablePath
              ? `If it was committed, restore it with: git checkout HEAD -- ${pasteablePath}`
              : `It was deleted from ${deletedPath}; if it was committed, restore it from that checkout's history.`;
            const retirementNote =
              `${p.update.id} - capability retired; deleted the main spec (all requirements removed` +
              `, declared by retire_capabilities) at ${deletedPath}` +
              `. Its section(s) went with it: ${lost.join(', ')}. ` +
              recovery;
            specWarnings.push(retirementNote);
            // The "Retiring ..." line already told a human the file is gone; the
            // sections it took along, and how to get them back, are the parts
            // they cannot see from the path.
            if (!json) {
              console.log(`   ${recovery}`);
            }
            }

            specsUpdated = wroteAny;
            totals = writeTotals;
            if (!json) {
            console.log(
              `Totals: + ${writeTotals.added}, ~ ${writeTotals.modified}, - ${writeTotals.removed}, → ${writeTotals.renamed}`
            );
            console.log(
              wroteAny
                ? 'Specs updated successfully.'
                : 'Specs already in sync; no files changed.'
            );
            }

            for (const proposed of prepared) {
              if (
                (await fingerprintPath(proposed.update.source)) !==
                proposed.sourceFingerprint
              ) {
                throw new Error(
                  `The delta for '${proposed.update.id}' changed before the change could be archived.`
                );
              }
            }
            if (hasRetirements) {
              await assertRetirementAuthorization(
                changeDir,
                retirementAuthorizationFingerprint!
              );
            }
            // update.source is canonical (symlinks resolved), so measure it from
            // the canonical change directory; changes/ may itself be a symlink.
            const canonicalChangeDir = FileSystemUtils.canonicalizeExistingPath(changeDir);
            const verifyArchivedDeltas = async (
              stagedSource?: string
            ): Promise<void> => {
              if (hasRetirements) {
                await assertRetirementAuthorization(
                  archivePath,
                  retirementAuthorizationFingerprint!,
                  // Archived changes are nested one level deeper than active
                  // changes, so the marker reader cannot resolve their schema.
                  // Exact content equality proves this is the authorization
                  // already validated at the active path.
                  { verifyMarker: false }
                );
                if (stagedSource) {
                  await assertRetirementAuthorization(
                    stagedSource,
                    retirementAuthorizationFingerprint!
                  );
                }
              }
              for (const proposed of prepared) {
                const archivedSource = path.join(
                  archivePath,
                  path.relative(canonicalChangeDir, proposed.update.source)
                );
                if (
                  (await fingerprintPortableContent(archivedSource)) !==
                  proposed.sourceContentFingerprint
                ) {
                  throw new Error(
                    `The archived delta for '${proposed.update.id}' changed during the final move.`
                  );
                }
                if (stagedSource) {
                  const stagedDelta = path.join(
                    stagedSource,
                    path.relative(canonicalChangeDir, proposed.update.source)
                  );
                  if (
                    (await fingerprintPortableContent(stagedDelta)) !==
                    proposed.sourceContentFingerprint
                  ) {
                    throw new Error(
                      `The active delta for '${proposed.update.id}' changed during the fallback copy.`
                    );
                  }
                }
              }
            };
            await moveDirectory(changeDir, archivePath, {
              verifyCopiedDestination: verifyArchivedDeltas,
            });
            changeArchived = true;
            await verifyArchivedDeltas();
            await finalizeRetirementBackups(specSnapshots, mainSpecsDir);
          } catch (error) {
            if (error instanceof MoveDestinationRetainedError) {
              changeArchived = true;
              try {
                await finalizeRetirementBackups(specSnapshots, mainSpecsDir);
              } catch (cleanupError) {
                throw new RetirementCleanupError(
                  `${error.message} ${
                    cleanupError instanceof Error ? cleanupError.message : String(cleanupError)
                  }`
                );
              }
              throw error;
            }
            if (error instanceof RetirementCleanupError) throw error;
            const rollbackErrors: Error[] = [];
            try {
              await restoreSpecSnapshots(
                specSnapshots.filter(({ target }) => mutationAttempts.has(target)),
                mainSpecsDir
              );
            } catch (rollbackError) {
              rollbackErrors.push(
                rollbackError instanceof Error
                  ? rollbackError
                  : new Error(String(rollbackError))
              );
            }
            if (changeArchived) {
              try {
                await moveDirectory(archivePath, changeDir);
                changeArchived = false;
              } catch (rollbackError) {
                rollbackErrors.push(
                  rollbackError instanceof Error
                    ? rollbackError
                    : new Error(String(rollbackError))
                );
              }
            }
            if (rollbackErrors.length > 0) {
              const original = error instanceof Error ? error.message : String(error);
              throw new Error(
                `${original} Rollback also failed: ${rollbackErrors.map(({ message }) => message).join(' ')}`
              );
            }
            throw error;
          }
        }
      }
    }

      // The destination was checked before the merge, so anything claiming it now
    // appeared while we were working. Report that as the collision it is: a raw
    // ENOTEMPTY from rename would otherwise degrade to a bare `archive_error`.
      if (!changeArchived) {
        await assertArchiveDestinationAvailable(archivePath, archiveName);
        archiveClaim = await claimArchiveDestination(archivePath, archiveName);
        await assertArchiveDestinationAvailable(archivePath, archiveName);

        // Create archive directory if needed
        await fs.mkdir(archiveDir, { recursive: true });

        // Move change to archive (uses copy+remove on EPERM/EXDEV, e.g. Windows)
        await moveDirectory(changeDir, archivePath);
        changeArchived = true;
      }

      if (!json) {
        console.log(`Change '${changeName}' archived as '${archiveName}'.`);
        if (specsPending) {
          console.log(
            `\nSpec updates not published yet: ${specsPending.specs.join(', ')}.\n` +
              `This project keeps its specs in the '${specsPending.store_id}' store, so nothing was written there.\n` +
              `To publish them, run this in a checkout of that store that is yours to change:\n  ${specsPending.publish}`
          );
        }
      }

      return {
        change: changeName,
        archivedAs: archiveName,
        path: archivePath,
        specsUpdated,
        ...(specsPending ? { specsPending } : {}),
        ...(totals ? { totals } : {}),
        ...(specWarnings.length > 0 || unknownMetadataWarning
          ? {
              warnings: unknownMetadataWarning
                ? [...specWarnings, unknownMetadataWarning]
                : specWarnings,
            }
          : {}),
      };
    } finally {
      if (archiveClaim) await releaseArchiveClaim(archiveClaim, claimPath).catch(() => undefined);
    }
  }

  private async selectChange(
    changesDir: string,
    root: ResolvedOpenSpecRoot,
    options: ArchiveOptions
  ): Promise<string | null> {
    const { select } = await import('@inquirer/prompts');
    const changeDirs = await listActiveChangeNames(changesDir);

    if (changeDirs.length === 0) {
      console.log('No active changes found.');
      return null;
    }

    // A picker needs a real terminal, and @inquirer's `select` writes ANSI
    // cursor escapes to stdout even when it is redirected — the same #1526
    // mechanism the confirm prompts were fixed for. When either stream is not a
    // TTY, refuse up front with the guidance the caught ExitPromptError would
    // give, rather than render an escape-spewing menu into a pipe or file.
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new ArchiveBlockedError(
        'archive_change_name_required',
        'A change name is required: no terminal is available to choose one from a list.',
        withStoreFlag(root, `openspec archive <change-name> ${rerunFlags(options).join(' ')}`)
      );
    }

    // Build choices with progress inline to avoid duplicate lists
    let choices: Array<{ name: string; value: string }> = changeDirs.map(name => ({ name, value: name }));
    try {
      const progressList: Array<{ id: string; status: string }> = [];
      for (const id of changeDirs) {
        const progress = await getTaskProgressForChange(changesDir, id, path.resolve(changesDir, '..', '..'));
        const status = formatTaskStatus(progress);
        progressList.push({ id, status });
      }
      const nameWidth = Math.max(...progressList.map(p => p.id.length));
      choices = progressList.map(p => ({
        name: `${p.id.padEnd(nameWidth)}     ${p.status}`,
        value: p.id
      }));
    } catch {
      // If anything fails, fall back to simple names
      choices = changeDirs.map(name => ({ name, value: name }));
    }

    try {
      const answer = await select({
        message: 'Select a change to archive',
        choices
      });
      return answer;
    } catch (error) {
      // Nobody to pick from the list: reporting "No change selected" and
      // exiting 0 told an agent the archive had succeeded when nothing
      // happened (#1479). The suggested rerun carries --yes because the same
      // caller cannot answer the confirmations further down either, and the
      // caller's own flags because dropping --skip-specs here would suggest a
      // rerun that merges the specs it was passed to leave alone.
      if (isNonInteractivePromptError(error)) {
        throw new ArchiveBlockedError(
          'archive_change_name_required',
          'A change name is required: no answer could be read from stdin.',
          withStoreFlag(root, `openspec archive <change-name> ${rerunFlags(options).join(' ')}`)
        );
      }
      // User cancelled (Ctrl+C)
      return null;
    }
  }
}
