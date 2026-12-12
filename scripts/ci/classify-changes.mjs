#!/usr/bin/env node
// Decides how much of CI a set of changed files needs. ci.yml and binaries.yml
// both ask this script, so the two workflows cannot disagree.
//
//   node scripts/ci/classify-changes.mjs <base-sha>
//
// Compares <base-sha> with HEAD and appends `kind` and `nix` to $GITHUB_OUTPUT
// (or prints them). `kind` is one of:
//
//   docs     only documentation changed: run the tests that read the docs
//   version  only what `changeset version` writes changed: run the tests once
//   code     anything else: run everything
//
// Anything the script does not recognize is `code`, so a mistake here runs
// more of CI, never less.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DOCS_DIRECTORIES = ['docs/', 'docs-lab/', 'website/', 'assets/'];

// The Nix build depends on these. It runs `openspec completion generate`, so a
// change to the generator can break packaging without touching flake.nix.
const NIX_FILES = new Set([
  'flake.nix',
  'flake.lock',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'scripts/update-flake.sh',
  '.github/workflows/ci.yml',
  'src/commands/completion.ts',
]);
const NIX_DIRECTORIES = ['src/core/completions/'];

function isDocs(path) {
  if (DOCS_DIRECTORIES.some((directory) => path.startsWith(directory))) return true;
  return !path.includes('/') && path.endsWith('.md');
}

function isConsumedChangeset({ status, path }) {
  return status === 'D' && /^\.changeset\/[^/]+\.md$/.test(path) && path !== '.changeset/README.md';
}

// Stable releases only. The classifier runs before dependency installation.
function stableVersion(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return;
  const parts = value.split('.').map(Number);
  if (parts.every(Number.isSafeInteger)) return parts;
}

function onlyVersionDiffers(basePackageJson, headPackageJson) {
  try {
    const { version: baseVersion, ...base } = JSON.parse(basePackageJson);
    const { version: headVersion, ...head } = JSON.parse(headPackageJson);
    const before = stableVersion(baseVersion);
    const after = stableVersion(headVersion);
    if (!before || !after || JSON.stringify(base) !== JSON.stringify(head)) return false;
    const firstChange = after.findIndex((part, i) => part !== before[i]);
    return firstChange !== -1 && after[firstChange] > before[firstChange];
  } catch {
    return false;
  }
}

/**
 * @param {{ status: string, path: string }[]} files changed files, with the
 *   one-letter status `git diff --name-status` gives
 * @param {string | undefined} basePackageJson package.json before the change
 * @param {string | undefined} headPackageJson package.json after the change
 * @returns {{ kind: 'docs' | 'version' | 'code', nix: boolean }}
 */
export function classifyChanges(files, basePackageJson, headPackageJson) {
  const nix = files.some(
    ({ path }) => NIX_FILES.has(path) || NIX_DIRECTORIES.some((directory) => path.startsWith(directory))
  );
  if (files.length === 0) return { kind: 'code', nix };
  if (files.every(({ path }) => isDocs(path))) return { kind: 'docs', nix };

  // What `changeset version` writes: the new version in package.json, the
  // changelog, and the changesets it consumed.
  const isVersionOnly =
    files.some(({ path }) => path === 'package.json') &&
    files.some(({ path }) => path === 'CHANGELOG.md') &&
    files.some(isConsumedChangeset) &&
    files.every(
      (file) =>
        (file.status === 'M' && (file.path === 'package.json' || file.path === 'CHANGELOG.md')) ||
        isConsumedChangeset(file)
    ) &&
    onlyVersionDiffers(basePackageJson ?? '', headPackageJson ?? '');
  return { kind: isVersionOnly ? 'version' : 'code', nix };
}

// A revert can produce a tree previously tested only as a docs change.
// Reuse results only for the exact same checks, including optional Nix validation.
export function recordName(tree, { kind, nix }) {
  return `ci-passed-${tree}-${kind}-nix-${nix}`;
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function main() {
  const base = process.argv[2];
  if (!base) {
    console.error('usage: classify-changes.mjs <base-sha>');
    process.exit(2);
  }
  // --no-renames: a rename shows as a delete and an add, so both paths count.
  const files = git('diff', '--name-status', '--no-renames', '-z', base, 'HEAD')
    .split('\0')
    .filter(Boolean)
    .reduce((list, value, index, all) => {
      if (index % 2 === 0) list.push({ status: value, path: all[index + 1] });
      return list;
    }, []);
  const show = (rev) => {
    try {
      return git('show', `${rev}:package.json`);
    } catch {
      return undefined;
    }
  };
  const { kind, nix } = classifyChanges(files, show(base), show('HEAD'));
  const record = recordName(git('rev-parse', 'HEAD^{tree}').trim(), { kind, nix });
  const output = `kind=${kind}\nnix=${nix}\nrecord=${record}\n`;
  console.log(`${files.length} changed files\n${output}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
