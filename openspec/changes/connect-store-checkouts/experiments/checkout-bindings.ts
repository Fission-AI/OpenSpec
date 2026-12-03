// Experimental module. The replay copies this into src/core/store in a disposable checkout.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import { classifyOpenSpecDir } from '../project-config.js';
import { inspectRegisteredStore, RootSelectionError } from '../root-selection.js';
import { acquireFileLock, isNodeErrorCode, releaseFileLock, writeFileAtomically } from '../file-state.js';
import { readRegistrySnapshot } from './registry.js';
import type { StoreDiagnostic } from './errors.js';
import { getStoreRegistryPath, getStoreMetadataPath, readOptionalStoreMetadataState, validateStoreId } from './foundation.js';

const document = z.strictObject({
  owner: z.string().min(1).optional(),
  stores: z.record(z.string(), z.string().trim().min(1)),
});
const relativeMap = path.join('openspec', 'checkout', 'stores.yaml');
const ignoreRules = '/.gitignore\n/stores.yaml\n/stores.yaml.lock\n/.stores.yaml.*.tmp\n';

function problem(code: string, message: string, fix: string): never {
  throw new RootSelectionError(message, code, { target: 'store.binding', fix });
}

function stat(file: string) {
  try { return fs.lstatSync(file); }
  catch (error) {
    if (isNodeErrorCode(error, 'ENOENT')) return undefined;
    throw error;
  }
}

export function checkoutOwner(start: string): string | undefined {
  let dir = fs.realpathSync.native(start);
  if (!fs.statSync(dir).isDirectory()) dir = path.dirname(dir);
  for (;;) {
    const { hasPlanningShape, pointer } = classifyOpenSpecDir(dir);
    if (hasPlanningShape || pointer.filePath || stat(path.join(dir, '.openspec-store')) ||
        stat(path.join(dir, '.git')) || stat(path.join(dir, relativeMap))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

function readMap(owner: string, resetFrom?: string) {
  const file = path.join(owner, relativeMap);
  const fix = `Repair ${file} in this checkout; run openspec doctor again.`;
  try {
    if (stat(path.dirname(file))?.isSymbolicLink()) problem('binding_invalid', `Linked binding directory: ${path.dirname(file)}`, fix);
    if (!stat(file)) return undefined;
    for (const item of [path.join(owner, 'openspec'), path.dirname(file), file]) {
      if (stat(item)?.isSymbolicLink()) problem('binding_invalid', `Linked binding path: ${item}`, fix);
    }
    const parsed = document.parse(parse(fs.readFileSync(file, 'utf8'), { uniqueKeys: true }));
    for (const id of Object.keys(parsed.stores)) validateStoreId(id);
    if (parsed.owner !== undefined && parsed.owner !== owner && parsed.owner !== resetFrom) {
      problem('binding_owner_mismatch', `Binding belongs to ${parsed.owner}; current checkout is ${owner}.`,
        `Confirm the intended checkout, then run openspec store bind <checkout> with --reset-copied-from set to the previous code checkout shown above. This replaces this copy’s inactive mappings (${Object.keys(parsed.stores).join(', ')}).`);
    }
    return parsed;
  } catch (error) {
    if (error instanceof RootSelectionError) throw error;
    return problem('binding_invalid', `Cannot read binding ${file}: ${(error as Error).message}`, fix);
  }
}

export function checkoutContext(start: string) {
  const owner = checkoutOwner(start);
  const pointer = owner ? classifyOpenSpecDir(owner).pointer : undefined;
  let loaded = false;
  let snapshot: ReturnType<typeof readMap>;
  return {
    owner, required: pointer?.bindingRequired ? pointer.value : undefined,
    get map() {
      if (owner && !loaded) {
        if (pointer?.malformed) {
          throw new RootSelectionError(`Invalid store declaration in ${pointer.filePath}.`, 'invalid_store_pointer', {
            target: 'store.pointer',
            fix: pointer.malformed === 'unparseable'
              ? `Fix the YAML syntax in ${pointer.filePath}.`
              : 'Set store to a store ID or to {id: <store-id>, binding: required}.',
          });
        }
        snapshot = readMap(owner);
        loaded = true;
      }
      return snapshot;
    },
  };
}
export type CheckoutContext = ReturnType<typeof checkoutContext>;

export async function localLocation(id: string, context: CheckoutContext) {
  const { owner, map, required } = context;
  if (!owner) return undefined;
  const file = path.join(owner, relativeMap);
  const mapped = map && Object.hasOwn(map.stores, id) ? path.resolve(owner, map.stores[id]) : undefined;
  let enclosing: string | undefined;
  if (stat(path.dirname(getStoreMetadataPath(owner)))) {
    let metadata;
    try { metadata = await readOptionalStoreMetadataState(owner); }
    catch { problem('binding_invalid', `Cannot read the enclosing store identity in ${owner}.`, 'Restore the store identity before selecting a checkout.'); }
    if (!metadata) problem('binding_invalid', `Store identity is missing in ${owner}.`, 'Restore store.yaml.');
    if (metadata.id === id) enclosing = owner;
  }
  if (mapped && enclosing) {
    let real: string | undefined;
    try { real = fs.realpathSync.native(mapped); } catch { /* validated below */ }
    if (real && real !== enclosing) problem('binding_conflict',
      `Inside ${enclosing}, but ${file} points ${id} at ${mapped}.`, 'Correct the conflicting mapping.');
  }
  const target = mapped ?? enclosing;
  if (!target) {
    if (required === id) problem('binding_required', `No checkout connected for '${id}' in ${owner}.`,
      `Run openspec store bind <checkout> --id ${id} from this project.`);
    return undefined;
  }
  const checked = await inspectRegisteredStore(id, target);
  if (checked.kind !== 'ok') problem('binding_target_invalid',
    `Cannot use '${id}' at ${target} (${checked.kind}); selected by ${mapped ? file : owner}.`,
    'Restore the intended checkout or explicitly replace the connection.');
  return {
    path: checked.canonicalRoot,
    binding: {
      source: mapped ? (map?.owner ? 'local' : 'portable') : 'enclosing',
      defined_in: mapped ? file : getStoreMetadataPath(owner),
    },
  };
}

// Read-only inventory. Each ID occurs once, even when a global registration is shadowed.
export async function checkoutInventory(only?: string) {
  const context = checkoutContext(process.cwd());
  const registry = await readRegistrySnapshot();
  const globals = new Map((registry.entries ?? []).map(entry => [entry.id, entry.backend]));
  const ids = new Set([...globals.keys(), ...Object.keys(context.map?.stores ?? {})]);
  if (context.required) ids.add(context.required);
  const here = context.owner && await readOptionalStoreMetadataState(context.owner);
  if (here) ids.add(here.id);
  const includeProvenance = Boolean(context.map || context.required || here);
  const stores: { id: string; root: string; binding?: { source: string; defined_in: string } }[] = [];
  const diagnostics: StoreDiagnostic[] = [];
  if (registry.unreadable) diagnostics.push({ code: 'registry_unreadable', severity: 'warning', message: 'Machine-wide registrations could not be read.' });
  for (const id of only ? [only] : ids) {
    try {
      const local = await localLocation(id, context);
      const global = globals.get(id);
      if (local) stores.push({ id, root: local.path, binding: local.binding });
      else if (global) stores.push({
        id, root: global.local_path,
        ...(includeProvenance ? { binding: { source: 'global', defined_in: getStoreRegistryPath() } } : {}),
      });
    } catch (error) {
      if (!(error instanceof RootSelectionError)) throw error;
      diagnostics.push({ ...error.diagnostic, severity: 'warning', target: id });
    }
  }
  return { stores, diagnostics };
}

function gitRoot(owner: string): string | undefined {
  for (let dir = owner;; dir = path.dirname(dir)) {
    if (stat(path.join(dir, '.git'))) return dir;
    if (dir === path.dirname(dir)) return undefined;
  }
}

function prepareLocalFile(owner: string, file: string) {
  const dir = path.dirname(file);
  const ignore = path.join(dir, '.gitignore');
  const repo = gitRoot(owner);
  if (repo) {
    const tracked = execFileSync('git', ['-C', repo, 'ls-files', '-z', '--',
      path.relative(repo, file), path.relative(repo, ignore)], { encoding: 'utf8' });
    if (tracked) problem('binding_tracked', `The checkout configuration is tracked in ${repo}.`,
      'Edit the portable configuration deliberately.');
  }
  fs.mkdirSync(dir, { recursive: true });
  try { fs.writeFileSync(ignore, ignoreRules, { flag: 'wx' }); }
  catch (error) {
    if (!isNodeErrorCode(error, 'EEXIST')) throw error;
    if (stat(ignore)?.isSymbolicLink() || fs.readFileSync(ignore, 'utf8') !== ignoreRules) {
      problem('binding_ignore_conflict', `There are existing ignore rules at ${ignore}.`,
        'Review the existing checkout directory before saving local paths.');
    }
  }
  if (repo) {
    for (const item of [file, ignore, file + '.lock', path.join(dir, '.stores.yaml.probe.tmp')]) {
      execFileSync('git', ['-C', repo, 'check-ignore', '-q', '--', path.relative(repo, item)]);
    }
  }
}

export async function editBinding(action: 'bind' | 'unbind', value: string,
  options: { id?: string; replace?: string; resetCopiedFrom?: string; json?: boolean }) {
  const owner = checkoutOwner(process.cwd());
  if (!owner) problem('binding_project_required', 'Could not identify the current project.', 'Start in the code checkout.');
  const file = path.join(owner, relativeMap);
  let id: string;
  let target: string | undefined;
  if (action === 'bind') {
    target = fs.realpathSync.native(value);
    const metadata = await readOptionalStoreMetadataState(target);
    if (!metadata || (options.id && metadata.id !== options.id)) {
      problem('binding_identity_mismatch', `Unexpected or missing store identity at ${target}.`, 'Choose the intended existing store checkout.');
    }
    id = metadata.id;
    if ((await inspectRegisteredStore(id, target)).kind !== 'ok') {
      problem('binding_target_invalid', `Store '${id}' is unhealthy at ${target}.`, 'Restore the store before binding.');
    }
  } else {
    id = value;
    validateStoreId(id);
  }
  for (const dir of [path.join(owner, 'openspec'), path.dirname(file)]) {
    if (stat(dir)?.isSymbolicLink()) problem('binding_invalid', `Linked configuration directory: ${dir}`, 'Choose the owning code checkout.');
  }
  const resetFrom = options.resetCopiedFrom && path.resolve(options.resetCopiedFrom);
  const readForEdit = () => {
    if (resetFrom === owner || (resetFrom !== undefined && options.replace !== undefined)) problem('binding_changed', 'Expected the previous code checkout.', 'Inspect the copied binding.');
    const saved = readMap(owner, resetFrom);
    if (resetFrom !== undefined && saved?.owner !== resetFrom) {
      problem('binding_changed', 'The saved owner differs from the copied checkout you confirmed.', 'Inspect the current binding before replacing it.');
    }
    return saved;
  };
  const before = readForEdit();
  if (before && !before.owner) problem('binding_portable', `Portable paths are configured in ${file}.`, 'Edit that file in Git.');
  if (action === 'unbind' && !before) return { id, owner, path: undefined, changed: false };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lockPath = file + '.lock';
  const lock = await acquireFileLock({ lockPath, errorFor: () => new Error(`Binding busy: ${file}`) });
  try {
    prepareLocalFile(owner, file);
    const current = readForEdit();
    if (current && !current.owner) problem('binding_portable', `Portable configuration at ${file}.`, 'Edit it intentionally.');
    const stores = new Map(Object.entries(resetFrom ? {} : current?.stores ?? {}));
    const previous = stores.get(id);
    if (target === previous) return { id, owner, path: target, changed: false };
    if (target) {
      if (options.replace !== undefined) {
        // A moved/missing old target can still be named exactly as the CLI reported it.
        let expected = path.resolve(options.replace);
        if (fs.existsSync(expected)) expected = fs.realpathSync.native(expected);
        if (expected !== previous) problem('binding_changed', `Expected ${expected}; current binding is ${previous ?? 'absent'}.`, 'Inspect the current binding before replacing it.');
      } else if (previous) {
        problem('binding_exists', `Already connected to ${previous}; requested ${target}.`, 'Confirm the change and pass --replace <previous-path>.');
      }
      stores.set(id, target);
    } else {
      stores.delete(id);
    }
    if (stores.size) await writeFileAtomically(file, stringify({ owner, stores: Object.fromEntries(stores) }));
    else fs.unlinkSync(file);
    return { id, owner, path: target, changed: true, ...(resetFrom ? { discarded: Object.keys(current!.stores) } : {}) };
  } finally { await releaseFileLock(lock, lockPath); }
}
