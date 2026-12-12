import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
// @ts-expect-error standalone script that runs before dependencies are installed
import { recordName } from '../scripts/ci/classify-changes.mjs';
// @ts-expect-error standalone script that runs before dependencies are installed
import { passingRun } from '../scripts/ci/tree-already-passed.mjs';

const repo = 'Fission-AI/OpenSpec';
const tree = 'a'.repeat(40);
const record = recordName(tree, { kind: 'code', nix: true });
const artifact = { name: record, expired: false, workflow_run: { id: 123 } };
const run = {
  head_repository: { full_name: repo },
  event: 'pull_request',
  path: '.github/workflows/ci.yml',
  status: 'completed',
  conclusion: 'success',
  html_url: 'https://github.com/Fission-AI/OpenSpec/actions/runs/123',
};

describe('merge queue reuse', () => {
  it('looks up the exact record and verifies its originating run', () => {
    const request = vi.fn().mockReturnValueOnce({ artifacts: [artifact] }).mockReturnValueOnce(run);
    expect(passingRun(repo, record, request)).toBe(run.html_url);
    expect(request.mock.calls).toEqual([
      [`repos/${repo}/actions/artifacts?name=${record}&per_page=30`],
      [`repos/${repo}/actions/runs/123`],
    ]);
  });

  it.each([
    { name: recordName(tree, { kind: 'docs', nix: false }) },
    { name: recordName(tree, { kind: 'version', nix: true }) },
    { name: recordName(tree, { kind: 'code', nix: false }) },
    { name: recordName('b'.repeat(40), { kind: 'code', nix: true }) },
    { name: `ci-passed-${tree}` },
    { expired: true },
  ])('rejects a mismatched or expired record %j', (override) => {
    const request = vi.fn().mockReturnValueOnce({ artifacts: [{ ...artifact, ...override }] }).mockReturnValueOnce(run);
    expect(passingRun(repo, record, request)).toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    { head_repository: { full_name: 'fork/OpenSpec' } },
    { head_repository: null },
    { event: 'push' },
    { path: '.github/workflows/binaries.yml' },
    { status: 'in_progress' },
    { conclusion: 'failure' },
  ])('rejects an ineligible run %j', (override) => {
    const request = vi.fn().mockReturnValueOnce({ artifacts: [artifact] }).mockReturnValueOnce({ ...run, ...override });
    expect(passingRun(repo, record, request)).toBeUndefined();
  });

  it('keeps the selected checks on an API error', () => {
    const request = vi.fn().mockReturnValueOnce({ artifacts: [artifact] }).mockImplementation(() => {
      throw new Error('API unavailable');
    });
    expect(passingRun(repo, record, request)).toBeUndefined();
  });
});

// The aggregate check runs on Ubuntu. Exercise its actual shell conditions.
describe.runIf(process.platform === 'linux' || process.platform === 'darwin')('All checks passed', () => {
  const jobs = parse(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  const gate = jobs['required-checks'];
  const check = (overrides: Record<string, string>) => spawnSync('bash', ['-e', '-c', gate.steps[0].run], {
    env: {
      GITHUB_EVENT_NAME: 'pull_request', RUN: 'full', CHANGES: 'success', TRACKING: 'success',
      NIX_REQUIRED: 'true', NIX: 'success', UPGRADES: 'success', TESTS: 'success', LINT: 'success',
      ...overrides,
    },
  }).status;

  it('requires selected upgrades, Nix and release tracking before recording success', () => {
    expect(gate.needs).toEqual(expect.arrayContaining(['release-upgrades', 'validate-changesets', 'nix-flake-validate']));
    expect(check({})).toBe(0);
    expect(check({ UPGRADES: 'failure' })).toBe(1);
    expect(check({ NIX: 'skipped' })).toBe(1);
    expect(check({ NIX: 'skipped', NIX_REQUIRED: 'false' })).toBe(0);
    expect(check({ TRACKING: 'failure' })).toBe(1);
    expect(check({ GITHUB_EVENT_NAME: 'schedule', TRACKING: 'skipped' })).toBe(0);
  });

  it('still requires release tracking when the queue reuses checks', () => {
    const reuse = { GITHUB_EVENT_NAME: 'merge_group', RUN: 'none', NIX: 'skipped', UPGRADES: 'skipped' };
    expect(check(reuse)).toBe(0);
    expect(check({ ...reuse, TRACKING: 'failure' })).toBe(1);
  });
});
