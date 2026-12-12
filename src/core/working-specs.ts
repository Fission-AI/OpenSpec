import * as fs from 'node:fs';
import path from 'node:path';
import { buildCodeFenceMask } from './parsers/code-fence.js';
import { maskHtmlComments } from './parsers/requirement-blocks.js';
import { getPackageSchemasDir, getSchemaDir, loadSchemaFromDir } from './artifact-graph/resolver.js';
import type { SchemaYaml } from './artifact-graph/types.js';
import { resolveChangeSchema } from '../utils/change-metadata.js';
import { FileSystemUtils } from '../utils/file-system.js';
import { readActiveChangeIds } from '../utils/item-discovery.js';
import { discoverSpecFiles, hasAnyFileUnder } from '../utils/spec-discovery.js';

// Use the existing schema reference as the version pin, including on each
// change. An override with the same name owns its own behavior.
export const CURRENT_SPEC_DRIVEN = 'spec-driven@2';

export function isBuiltInSchema(dir: string | null, name: string): boolean {
  return dir !== null && path.resolve(dir) === path.resolve(getPackageSchemasDir(), name);
}

export function newProjectSchema(projectRoot: string): string {
  return isBuiltInSchema(getSchemaDir('spec-driven', projectRoot), 'spec-driven') &&
    isBuiltInSchema(getSchemaDir(CURRENT_SPEC_DRIVEN, projectRoot), CURRENT_SPEC_DRIVEN)
    ? CURRENT_SPEC_DRIVEN
    : 'spec-driven';
}

export interface WorkingSpecs {
  root: string;
  paths: string[];
  missingPaths?: string[];
  issues: string[];
  rules?: string[];
  pendingDeltas?: { change: string; id: string }[];
}

/**
 * The proposal names capabilities, never arbitrary files or glob patterns.
 * Use the same IDs after moving the proposal into history. Do not scan prose,
 * quoted examples or code fences for paths to hand to an agent.
 */
function specIds(markdown: string): string[] {
  const ids = new Set<string>();
  let inSpecs = false;
  let found = false;
  let none = false;
  const lines = markdown.split(/\r?\n/u);
  const fenced = buildCodeFenceMask(lines);
  for (const [index, line] of maskHtmlComments(lines, fenced).entries()) {
    if (fenced[index]) continue;
    if (/^#{1,2}\s/u.test(line)) {
      inSpecs = line.trim() === '## Specs';
      if (inSpecs && found) throw new Error('Keep a single ## Specs section in proposal.md.');
      found ||= inSpecs;
      continue;
    }
    if (!inSpecs || !line.trim()) continue;
    if (/^None\.?$/iu.test(line.trim())) {
      none = true;
      continue;
    }
    const id = /^[-*] `([^`]+)`(?:\s|:|$)/u.exec(line)?.[1];
    if (!id || id.split('/').some(part => !part || part.startsWith('.') || /[\\:*?"<>|\p{Cc}]/u.test(part))) {
      throw new Error('Use one capability ID per bullet under ## Specs, e.g. "- `identity/login` — Expiry".');
    }
    ids.add(id);
  }
  if (none && ids.size) throw new Error('Remove "None." when listing capabilities under ## Specs.');
  if (!none && !ids.size) {
    throw new Error('List the affected capability IDs under ## Specs in proposal.md, or write "None." for no behavior change.');
  }
  return [...ids];
}

/** Working specs are inputs to a change. Generated outputs stay in the change directory. */
export function readWorkingSpecs(
  projectRoot: string,
  changeDir: string,
  schema?: SchemaYaml
): WorkingSpecs | undefined {
  if (!schema) {
    try {
      schema = loadSchemaFromDir(resolveChangeSchema(changeDir, undefined, projectRoot).dir);
    } catch {
      // A legacy change with missing or invalid metadata keeps its existing
      // diagnostics, including the unresolvable skip_specs marker check.
      return undefined;
    }
  }
  if (!schema.workingSpecs) return undefined;

  const root = path.join(projectRoot, 'openspec', 'specs');
  const proposal = path.join(changeDir, 'proposal.md');
  const paths: string[] = [];
  const missingPaths: string[] = [];
  const issues: string[] = [];
  FileSystemUtils.assertPathWithin(projectRoot, root);
  FileSystemUtils.assertPathWithin(changeDir, proposal);
  if (fs.existsSync(proposal)) {
    try {
      for (const id of specIds(fs.readFileSync(proposal, 'utf8'))) {
        const file = path.join(root, ...id.split('/'), 'spec.md');
        FileSystemUtils.assertPathWithin(root, file);
        if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
          paths.push(file);
        } else {
          missingPaths.push(file);
          issues.push(`Missing spec for "${id}". Check its ID in proposal.md or create ${file}.`);
        }
      }
    } catch (error) {
      issues.push(error instanceof Error ? error.message : String(error));
    }
  }
  return { root, paths, ...(missingPaths.length ? { missingPaths } : {}), issues };
}

export const STRAY_DELTA = 'This proposal edits specs directly. Reconcile the files under the change’s specs/ with the working specs and remove those local copies before continuing.';

export async function pendingDeltas(projectRoot: string, changeDir: string): Promise<{ change: string; id: string }[]> {
  const pending: { change: string; id: string }[] = [];
  for (const change of await readActiveChangeIds(projectRoot)) {
    if (change === path.basename(changeDir)) continue;
    const dir = path.join(projectRoot, 'openspec', 'changes', change, 'specs');
    FileSystemUtils.assertPathWithin(projectRoot, dir);
    for (const { id } of await discoverSpecFiles(dir)) pending.push({ change, id });
  }
  return pending;
}

export async function workingSpecIssues(
  projectRoot: string, changeDir: string, specs: WorkingSpecs
): Promise<string[]> {
  const issues = [...specs.issues];
  if (!fs.existsSync(path.join(changeDir, 'proposal.md'))) issues.push('Write proposal.md before continuing.');
  const localSpecs = path.join(changeDir, 'specs');
  FileSystemUtils.assertPathWithin(changeDir, localSpecs);
  if (await hasAnyFileUnder(localSpecs)) issues.push(STRAY_DELTA);
  const files = new Set(specs.paths.map(file => FileSystemUtils.canonicalizeExistingPath(file)));
  for (const { change, id } of await pendingDeltas(projectRoot, changeDir)) {
    const target = path.join(specs.root, ...id.split('/'), 'spec.md');
    if (files.has(FileSystemUtils.canonicalizeExistingPath(target))) {
      issues.push(`"${change}" has a pending delta for "${id}". Reconcile the two edits before continuing.`);
    }
  }
  return issues;
}

/** An old unattended archive must not replace a rule under active review. */
export async function findWorkingSpecConflict(
  projectRoot: string, changeDir: string, targets: { id: string; target: string }[]
): Promise<string | undefined> {
  const files = new Map(targets.map(({ id, target }) => [FileSystemUtils.canonicalizeExistingPath(target), id]));
  for (const change of await readActiveChangeIds(projectRoot)) {
    if (change === path.basename(changeDir)) continue;
    const dir = path.join(projectRoot, 'openspec', 'changes', change);
    const specs = readWorkingSpecs(projectRoot, dir);
    if (!specs) continue;
    for (const file of [...specs.paths, ...(specs.missingPaths ?? [])]) {
      const id = files.get(FileSystemUtils.canonicalizeExistingPath(file));
      if (id) return `"${change}" edits "${id}" directly. Reconcile the two edits before merging this delta.`;
    }
  }
}
