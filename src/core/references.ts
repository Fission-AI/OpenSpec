/**
 * Referenced-store index assembly (slice 3.1).
 *
 * A root's `openspec/config.yaml` may declare `references:` — store ids
 * whose specs the root's work draws on. Instructions output carries an
 * INDEX of those stores' specs (id, one-line summary, fetch recipe via
 * `--store`), built live from the registered checkouts at assembly time.
 * Content is never inlined; root resolution is never affected; problems
 * degrade to `warning` diagnostics instead of failing generation.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { makeStoreDiagnostic, type StoreDiagnostic } from './store/errors.js';
import { describeCheckout } from './store/git.js';
import {
  isValidStoreId,
  listStoreRegistryEntries,
  readStoreRegistryState,
} from './store/foundation.js';
import { getStoreRootForBackend } from './store/registry.js';
import { inspectRegisteredStore, type ResolvedOpenSpecRoot } from './root-selection.js';
import { getSpecIds } from '../utils/item-discovery.js';
import { FileSystemUtils } from '../utils/file-system.js';
import { MAX_CONTEXT_SIZE, type DeclarationEntry } from './project-config.js';

export interface ReferenceSpecEntry {
  id: string;
  summary: string;
}

export interface ReferenceIndexEntry {
  store_id: string;
  root?: string;
  specs?: ReferenceSpecEntry[];
  fetch?: string;
  /** How a change proposes an update to one of this store's specs. */
  propose?: string;
  status: StoreDiagnostic[];
}

/**
 * Shares the project-context cap: the rendered index is prompt material.
 * Measured in UTF-8 bytes against the XML rendering (the larger of the
 * two), entries and diagnostics included; only the truncation warning
 * itself is exempt (no oscillation).
 */
const MAX_RENDERED_INDEX_SIZE = MAX_CONTEXT_SIZE;

function warning(code: string, message: string, fix: string): StoreDiagnostic {
  return makeStoreDiagnostic('warning', code, message, { target: 'references', fix });
}

/**
 * A remote is rendered into the pasteable clone command only when it is
 * shell-inert: no whitespace, quotes, or metacharacters, and not
 * flag-like (a config-supplied `--upload-pack=...` must never reach a
 * command agents execute verbatim). Anything else falls back to the
 * teammate-checkout wording.
 */
function isShellSafeRemote(remote: string): boolean {
  return /^[A-Za-z0-9@:/._~+-]+$/.test(remote) && !remote.startsWith('-');
}

function registerFix(id: string, remote?: string): string {
  if (remote && isShellSafeRemote(remote)) {
    // Verbatim-pasteable: absolute home path because tilde never
    // expands outside a shell and agent JSON consumers execute argv.
    // The checkout is quoted (homedirs may contain spaces); the remote
    // is unquoted but gated by isShellSafeRemote above.
    const checkout = path.join(os.homedir(), 'openspec', id);
    // The fix renders on the machine that will paste it: POSIX shells
    // get single quotes; cmd/PowerShell treat single quotes as literal
    // characters, so win32 gets double quotes (valid everywhere).
    const quoted = process.platform === 'win32' ? `"${checkout}"` : `'${checkout}'`;
    return `git clone -- ${remote} ${quoted} && openspec store register ${quoted} --id ${id}`;
  }
  return `Get a checkout from a teammate and run: openspec store register <path> --id ${id}`;
}

const WHITESPACE = /\s/;

/**
 * Drop a CommonMark closing sequence (`## Purpose ##`). The closing run only
 * counts when whitespace precedes it, so `Purpose###` keeps its hashes.
 * Scans from the end so the cost stays linear in the title length.
 */
function stripClosingSequence(title: string): string {
  let end = title.length;
  while (end > 0 && WHITESPACE.test(title[end - 1])) {
    end--;
  }

  const hashEnd = end;
  while (end > 0 && title[end - 1] === '#') {
    end--;
  }

  const noClosingRun = end === hashEnd;
  const missingLeadingSpace = end === 0 || !WHITESPACE.test(title[end - 1]);
  if (noClosingRun || missingLeadingSpace) {
    return title.trim();
  }

  return title.slice(0, end).trim();
}

/**
 * Heading title, or null when the line is not an ATX heading. Hand-rolled
 * rather than a regex so a title padded with whitespace cannot backtrack.
 */
function parseHeadingTitle(line: string): string | null {
  let level = 0;
  while (level < 6 && level < line.length && line[level] === '#') {
    level++;
  }
  if (level === 0 || level >= line.length || !WHITESPACE.test(line[level])) {
    return null;
  }

  let start = level;
  while (start < line.length && WHITESPACE.test(line[start])) {
    start++;
  }

  return stripClosingSequence(line.slice(start));
}

/**
 * Tolerant first-Purpose-line extraction. parseSpec() throws on specs
 * without Purpose/Requirements sections; the index must never fail on an
 * imperfect upstream spec, so this scans for the heading directly —
 * fence-aware, so `## Purpose` inside a code block never matches, and
 * tolerant of CommonMark closing hashes (`## Purpose ##`).
 */
export function extractFirstPurposeLine(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  let inPurpose = false;
  let fenceMarker: string | null = null;

  for (const line of lines) {
    // CommonMark: a fence closes only with its own marker kind.
    const fence = line.match(/^\s*(```|~~~)/);
    if (fence) {
      if (fenceMarker === null) {
        fenceMarker = fence[1];
      } else if (fence[1] === fenceMarker) {
        fenceMarker = null;
      }
      continue;
    }
    if (fenceMarker !== null) {
      continue;
    }

    const title = parseHeadingTitle(line);
    if (title !== null) {
      if (inPurpose) {
        return '';
      }
      inPurpose = title.toLowerCase() === 'purpose';
      continue;
    }
    if (inPurpose && line.trim().length > 0) {
      return line.trim();
    }
  }

  return '';
}

async function collectSpecEntries(referencedRoot: string): Promise<ReferenceSpecEntry[]> {
  const specIds = await getSpecIds(referencedRoot);

  return Promise.all(
    specIds.map(async (specId) => {
      let summary = '';
      try {
        const content = await fs.readFile(
          path.join(referencedRoot, 'openspec', 'specs', specId, 'spec.md'),
          'utf-8'
        );
        summary = sanitizeInline(extractFirstPurposeLine(content));
      } catch {
        // Unreadable spec file: index the id with an empty summary.
      }
      return { id: specId, summary };
    })
  );
}

export function fetchRecipe(storeId: string): string {
  return `openspec show <spec-id> --type spec --store ${storeId}`;
}

/**
 * The first line of a proposed update to a spec another root owns. It tells a
 * reader who only has this file which document it is for, and names the
 * revision it was written against so anyone with the owning repo can see what
 * changed since.
 */
export function baseLine(reference: string, spec: string, revision: string): string {
  return `<!-- Proposed update to openspec/specs/${spec}/spec.md in ${reference}, written against revision ${revision} -->`;
}

/**
 * A change never edits a referenced root. It proposes: the update sits in the
 * change, in a folder that names the root, and says which revision of the
 * root it was written against. The read command is pinned to that same
 * revision, so the text the update was written from and the revision it
 * records cannot drift apart.
 */
export function proposeRecipe(id: string, root: string, revision?: string): string {
  const where =
    `keep the change in this repo and write the update as a delta inside the change's own folder, beside its proposal.md, at spec-updates/${id}/<spec-id>/spec.md ` +
    `(not under specs/, which is only for this repo's own specs)`;
  const base = revision
    ? `. Read the spec with \`git -C ${root} show ${revision}:./openspec/specs/<spec-id>/spec.md\` and start the file with the line \`${baseLine(id, '<spec-id>', revision)}\``
    : `. ${id} has no Git history here, so the file cannot say which revision it was written against`;
  return `${where}${base}. Do not create the change in ${id}, restate the spec locally, or edit files in ${id}.`;
}

function specLine(spec: ReferenceSpecEntry): string {
  // Ids are raw directory names from cloned content; summaries are
  // sanitized at index time (collectSpecEntries).
  const id = sanitizeInline(spec.id, 100);
  return spec.summary ? `  - ${id}: ${spec.summary}` : `  - ${id}`;
}

/**
 * Pure renderer for the artifact-instructions XML block. Also the byte
 * budget's measuring stick (it is the larger rendering).
 */
export function renderReferencedStoresBlock(entries: ReferenceIndexEntry[]): string {
  const lines: string[] = [
    '<referenced_stores>',
    '<!-- Read-only upstream context. Fetch what you need; cite what you use. -->',
  ];

  for (const entry of entries) {
    lines.push(...renderEntryLines(entry));
  }

  lines.push('</referenced_stores>');
  return lines.join('\n');
}

/** Pure renderer for the apply-instructions markdown section. */
export function renderReferencedStoresSection(entries: ReferenceIndexEntry[]): string {
  const lines: string[] = [
    '### Referenced Stores',
    '',
    'Read-only upstream context. Fetch what you need; cite what you use.',
    '',
  ];

  for (const entry of entries) {
    lines.push(...renderEntryLines(entry));
  }

  return lines.join('\n');
}

/**
 * Strings rendered into agent guidance can come from cloned content
 * (spec directory names, Purpose lines, config-declared remotes). One
 * line in, one line out: control characters and newlines must never
 * let hostile content forge instruction lines (slice 6.1 hardening).
 */
export function sanitizeInline(value: string, maxLength = 300): string {
  const flattened = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u206f]+/g, ' ')
    .trim();
  return flattened.length > maxLength ? `${flattened.slice(0, maxLength)}…` : flattened;
}

/**
 * The tags the instruction printer uses to frame its blocks. A block ends at
 * its own closing tag and nowhere else, so this is the entire breakout
 * surface: neutralize these and repo-supplied text cannot escape the element
 * that marks it as data.
 */
const ENVELOPE_TAGS = [
  'artifact',
  'dependencies',
  'dependency',
  'description',
  'instruction',
  'output',
  'path',
  'project_context',
  'rules',
  'success_criteria',
  'task',
  'template',
  'unlocks',
  'warning',
] as const;

// The attribute tail uses `[^<>]` rather than `[^>]` so a run of unterminated
// `<task ...` openers cannot make each start position scan to end of input,
// which is how the first version of this escape became quadratic. The separator
// is `\s`, not a space or tab: XML allows a line break before `>` or an
// attribute, so a multiline repo value could otherwise split a tag past this.
const ENVELOPE_TAG = new RegExp(
  `<(/?)(${ENVELOPE_TAGS.join('|')})(\\s[^<>]*)?>`,
  'gi'
);

/**
 * Neutralize the envelope's own tags - opening and closing - in repo-supplied
 * text, so it cannot close the block that frames it as data nor forge a new
 * block that carries authority.
 *
 * Deliberately narrow: only this fixed vocabulary is touched. Escaping every
 * angle bracket also works, but it mangles ordinary content for everyone.
 * OpenSpec's own spec-driven schema writes `### Requirement: <name>` and
 * `openspec show "<spec-id>"`; custom templates carry `<details>`; and
 * `context:` routinely holds `R&D`, `pnpm build && pnpm test` or
 * `Result<T, E>`. All of those would reach the agent entity-encoded - a real
 * cost paid by every user, against a threat only these tags can carry.
 */
export function escapeEnvelopeTags(value: string): string {
  return value.replace(
    ENVELOPE_TAG,
    (_match, slash: string, tag: string, attrs: string | undefined) =>
      `&lt;${slash}${tag}${attrs ?? ''}&gt;`
  );
}

/**
 * Attribute values are ids and directory names, never prose, so escaping every
 * metacharacter here costs nothing and stops a quote from closing the
 * attribute and forging siblings on the tag.
 */
export function escapeEnvelopeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderEntryLines(entry: ReferenceIndexEntry): string[] {
  const lines: string[] = [];

  if (entry.root !== undefined) {
    lines.push(`Store ${entry.store_id} (${entry.root}):`);
    for (const spec of entry.specs ?? []) {
      lines.push(specLine(spec));
    }
    if (entry.fetch) {
      lines.push(`  Fetch: ${entry.fetch}`);
    }
    if (entry.propose) {
      lines.push(`  To change behavior one of these specs describes: ${entry.propose}`);
    }
    // Diagnostics on a resolved entry (e.g. truncation) render message
    // AND fix — an orphan fix line would hide that the list is partial.
    for (const diagnostic of entry.status) {
      lines.push(`  Note: ${diagnostic.message}`);
      if (diagnostic.fix) {
        lines.push(`  Fix: ${diagnostic.fix}`);
      }
    }
  } else {
    for (const diagnostic of entry.status) {
      lines.push(`Store ${entry.store_id}: ${diagnostic.message}`);
      if (diagnostic.fix) {
        lines.push(`  Fix: ${diagnostic.fix}`);
      }
    }
  }

  return lines;
}

function renderedByteSize(entries: ReferenceIndexEntry[]): number {
  return Buffer.byteLength(renderReferencedStoresBlock(entries), 'utf-8');
}

export interface AssembleReferenceIndexInput {
  references: DeclarationEntry[];
  resolvedRoot: ResolvedOpenSpecRoot;
  globalDataDir?: string;
  /**
   * Health mode (3.6): false skips the spec-file reads AND the byte
   * budget — entries carry no `specs`/`fetch` keys at all, and the
   * content-only truncation diagnostic can never appear.
   */
  includeSpecs?: boolean;
  /**
   * Pre-read registry entries (3.6): `[]` = registry empty or absent,
   * `null` = unreadable, undefined = read internally as before.
   * (Mirrors the internal post-read variable — never inject a raw
   * read result: a healthy-absent registry reads as null.)
   */
  registryEntries?: ReturnType<typeof listStoreRegistryEntries> | null;
}

/**
 * Builds the referenced-store index. One registry read per call; one
 * level deep (a referenced store's own references are never followed);
 * self-references omitted; every failure degrades to a warning entry.
 */
export async function assembleReferenceIndex(
  input: AssembleReferenceIndexInput
): Promise<ReferenceIndexEntry[]> {
  const declarations = input.references;
  if (declarations.length === 0) {
    return [];
  }

  // null means the registry itself was unreadable (corrupt file).
  let registryEntries: ReturnType<typeof listStoreRegistryEntries> | null;
  if (input.registryEntries !== undefined) {
    registryEntries = input.registryEntries;
  } else {
    try {
      const registry = await readStoreRegistryState(
        input.globalDataDir ? { globalDataDir: input.globalDataDir } : {}
      );
      registryEntries = registry ? listStoreRegistryEntries(registry) : [];
    } catch {
      registryEntries = null;
    }
  }
  const includeSpecs = input.includeSpecs !== false;

  const resolvedRootPath = FileSystemUtils.canonicalizeExistingPath(input.resolvedRoot.path);
  const entries: ReferenceIndexEntry[] = [];

  for (const { id, remote, path: declaredPath } of declarations) {
    // Registry-independent checks come first: an invalid id is an
    // invalid id (and a self-reference is omittable) even when the
    // registry is corrupt. The declared remote is only consulted after
    // the id passes grammar.
    if (!isValidStoreId(id)) {
      entries.push({
        store_id: id,
        status: [
          warning(
            'reference_invalid_id',
            `Reference '${id}' is not a valid store id.`,
            'Use kebab-case store ids in the references list.'
          ),
        ],
      });
      continue;
    }

    if (input.resolvedRoot.storeId === id) {
      continue; // Self-reference: meaningless, silently omitted.
    }

    // A declared path names the root directly: another OpenSpec root in this
    // repository, or a checkout beside it. It needs no registry entry and no
    // store metadata, because the declaration itself says where the root is.
    let canonicalRoot: string | undefined;
    if (declaredPath !== undefined) {
      const candidate = path.resolve(input.resolvedRoot.path, declaredPath);
      if (!(await FileSystemUtils.directoryExists(path.join(candidate, 'openspec')))) {
        entries.push({
          store_id: id,
          status: [
            warning(
              'reference_path_missing',
              `Reference '${id}' points at ${declaredPath}, which has no openspec/ folder.`,
              `Check the path of '${id}' under references in openspec/config.yaml.`
            ),
          ],
        });
        continue;
      }
      canonicalRoot = FileSystemUtils.canonicalizeExistingPath(candidate);
    }

    if (canonicalRoot === undefined && registryEntries === null) {
      entries.push({
        store_id: id,
        status: [
          warning(
            'reference_registry_unreadable',
            `Referenced store '${id}' cannot be checked: the store registry is unreadable.`,
            'Run: openspec store doctor'
          ),
        ],
      });
      continue;
    }

    const registryEntry =
      canonicalRoot === undefined ? registryEntries?.find((candidate) => candidate.id === id) : undefined;
    if (canonicalRoot === undefined && !registryEntry) {
      entries.push({
        store_id: id,
        status: [
          warning(
            'reference_unresolved',
            `Referenced store '${id}' is not registered on this machine.`,
            registerFix(id, remote)
          ),
        ],
      });
      continue;
    }

    if (canonicalRoot === undefined) {
      let inspection;
      try {
        const storeRoot = getStoreRootForBackend(registryEntry!.backend);
        inspection = await inspectRegisteredStore(id, storeRoot);
      } catch (error) {
        inspection = { kind: 'inspection_error' as const, error };
      }

      if (inspection.kind !== 'ok') {
        entries.push({
          store_id: id,
          status: [
            warning(
              'reference_root_unhealthy',
              `Referenced store '${id}' is registered but not usable (${inspection.kind.replace(/_/g, ' ')}).`,
              `Run: openspec store doctor ${id}`
            ),
          ],
        });
        continue;
      }
      canonicalRoot = inspection.canonicalRoot;
    }

    if (canonicalRoot === resolvedRootPath) {
      continue; // Self-reference by path: silently omitted.
    }

    if (!includeSpecs) {
      // Health mode: resolution facts only — no content, no budget.
      entries.push({ store_id: id, root: canonicalRoot, status: [] });
      continue;
    }

    const specs = await collectSpecEntries(canonicalRoot);
    const entry: ReferenceIndexEntry = {
      store_id: id,
      root: canonicalRoot,
      specs,
      // `--store` only resolves registered stores; a root declared by path is read in place.
      fetch:
        declaredPath === undefined
          ? fetchRecipe(id)
          : `read ${path.join(canonicalRoot, 'openspec', 'specs', '<spec-id>', 'spec.md')}`,
      propose: proposeRecipe(id, canonicalRoot, (await describeCheckout(canonicalRoot)).revision),
      status: [],
    };

    // Budget the real rendering: keep the longest spec-list prefix whose
    // full rendered index stays under the cap. The truncation warning
    // itself is exempt (added after the size decision — no oscillation).
    entries.push(entry);
    if (renderedByteSize(entries) > MAX_RENDERED_INDEX_SIZE) {
      let low = 0;
      let high = specs.length;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        entry.specs = specs.slice(0, mid);
        if (renderedByteSize(entries) > MAX_RENDERED_INDEX_SIZE) {
          high = mid - 1;
        } else {
          low = mid;
        }
      }
      entry.specs = specs.slice(0, low);
      entry.status.push(
        warning(
          'reference_index_truncated',
          `Referenced store '${id}' index truncated at the 50KB budget (${low} of ${specs.length} specs listed).`,
          `List the rest directly: openspec list --specs --store ${id}`
        )
      );
    }
  }

  return entries;
}
