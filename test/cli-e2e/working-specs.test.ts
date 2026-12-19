import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runCLI } from '../helpers/run-cli.js';

const id = 'shorten-login-links';
const login = path.join('openspec', 'specs', 'identity', 'login', 'spec.md');
const change = path.join('openspec', 'changes', id);
const proposal = (specs = '- `identity/login` — Expiry') => `# Shorter login links

## Why

Limit how long an unused sign-in link stays active.

## What Changes

Shorten the deadline for new login links.

## Specs

${specs}
`;
const rule = (minutes: number) => `### Requirement: Expiry

A login link SHALL expire after ${minutes} minutes.

#### Scenario: Expired link

- **WHEN** the link has expired
- **THEN** the server rejects it
`;
const policy = (minutes: number) => `# Login links Specification

## Purpose

Specify when a passwordless sign-in link expires after a customer requests it.

## Requirements

${rule(minutes)}`;

describe('edit specs in the working copy', () => {
  let temp: string;
  let project: string;

  beforeEach(async () => {
    temp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-working-')));
    project = path.join(temp, 'nested project');
    await fs.mkdir(project);
  });
  afterEach(async () => fs.rm(temp, { recursive: true, force: true }));

  async function write(file: string, content: string) {
    const target = path.join(project, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }

  async function cli(...args: string[]) {
    return runCLI(args, { cwd: project, env: {
      HOME: temp, USERPROFILE: temp, XDG_CONFIG_HOME: path.join(temp, 'config'),
      XDG_DATA_HOME: path.join(temp, 'data'), CODEX_HOME: path.join(temp, 'codex'),
    } });
  }

  async function json(...args: string[]) {
    const result = await cli(...args, '--json');
    expect(result.exitCode, result.stderr + result.stdout).toBe(0);
    return JSON.parse(result.stdout);
  }

  async function plan(specs?: string) {
    await write(path.join(change, 'proposal.md'), proposal(specs));
    await write(path.join(change, 'tasks.md'), '## 1. Expiry\n\n- [ ] 1.1 Test the deadline\n');
  }

  it('follows a review correction in a fresh session and files without rewriting, with no Git', async () => {
    const init = await cli('init', '--tools', 'codex', '--scope', 'project');
    expect(init.exitCode, init.stderr).toBe(0);
    const skill = path.join(project, '.agents', 'skills', 'openspec-propose', 'SKILL.md');
    expect(await fs.readFile(skill, 'utf8')).toContain('workingSpecs');
    expect(Object.keys(await json('templates'))).toEqual(['proposal', 'design', 'tasks']);
    expect((await json('templates', '--schema', 'spec-driven')).specs).toBeDefined();
    await fs.appendFile(path.join(project, 'openspec', 'config.yaml'), '\nrules:\n  specs:\n    - Keep the exception\n');
    await write(login, policy(15));
    await json('new', 'change', id);
    const instructions = await json('instructions', 'proposal', '--change', id);
    expect(instructions.workingSpecs).toMatchObject({
      root: path.join(project, 'openspec', 'specs'), rules: ['Keep the exception'], paths: [],
    });
    expect(instructions.instruction).toContain('Edit the actual spec');
    expect(instructions.instruction).not.toContain('MODIFIED Requirements');
    await write(login, policy(5)); // Agent writes in place during Propose.
    await plan();
    const status = await json('status', '--change', id);
    expect(status.artifactPaths.specs).toBeUndefined();
    expect(status.workingSpecs.paths).toEqual([path.join(project, login)]);
    expect((await json('show', id, '--diff')).comparison.base).toBeNull();
    await write(login, policy(8)); // Reviewer revises the same rule.
    const apply = await json('instructions', 'apply', '--change', id);
    expect(apply.state).toBe('ready');
    expect(apply.contextFiles.specs).toEqual([path.join(project, login)]);
    expect(await fs.readFile(apply.contextFiles.specs[0], 'utf8')).toBe(policy(8));
    expect((await json('validate', id, '--strict')).items[0].valid).toBe(true);

    await fs.unlink(path.join(project, login));
    const blocked = await json('instructions', 'apply', '--change', id);
    expect(blocked.state).toBe('blocked');
    expect(blocked.instruction).toContain('identity/login');
    expect((await json('status', '--change', id)).artifacts[0].status).toBe('ready');
    const invalid = await cli('validate', id);
    expect(invalid.exitCode).toBe(1);
    expect(invalid.stderr).not.toContain('Ensure change has deltas');
    await write(login, 'Invalid spec');
    expect((await cli('validate', id)).exitCode).toBe(1);
    expect((await cli('archive', id, '--yes', '--json')).exitCode).toBe(1);

    const reviewed = policy(8) + '\nAn agent can issue a fresh link.\n';
    await write(login, reviewed);
    await write(path.join(change, 'tasks.md'), '- [x] 1.1 Test the deadline\n');
    const result = await json('archive', id);
    expect(result.archive.specsUpdated).toBe(false);
    expect(await fs.readFile(path.join(project, login), 'utf8')).toBe(reviewed);
    expect(await fs.readFile(path.join(result.archive.path, 'proposal.md'), 'utf8')).toBe(proposal());
    expect(await fs.readdir(result.archive.path)).not.toContain('specs');
    expect(await fs.readdir(project)).not.toContain('.git');
  }, 120_000);

  it('shows staged, unstaged and untracked specs on main and a branch without touching Git', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: temp, encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    await json('new', 'change', id);
    await write(login, policy(15));
    git('add', '.');
    git('-c', 'user.email=example@example.com', '-c', 'user.name=Test', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Original');
    const base = git('rev-parse', 'HEAD').trim();
    await plan();
    await write(login, policy(15).replace(/\n/g, '\r\n'));
    expect((await json('show', id, '--diff')).comparison.diff).toBe('');
    await plan('- `identity/login` — Expiry\n- `receipts` — Confirmation');
    await write(login, policy(5));
    git('add', path.join('nested project', login));
    await write(path.join('openspec', 'specs', 'receipts', 'spec.md'), 'New receipt spec\n');
    await write(path.join('openspec', 'specs', 'unrelated', 'spec.md'), 'Unrelated work\n');
    const status = git('status', '--porcelain');
    const staged = git('diff', '--cached');
    const main = await json('show', id, '--diff');
    expect(main.comparison.base).toBe(base);
    expect(main.comparison.diff).toContain('-A login link SHALL expire after 15 minutes.');
    expect(main.comparison.diff).toContain('+A login link SHALL expire after 5 minutes.');
    expect(main.comparison.diff).toContain('+New receipt spec');
    expect(main.comparison.diff).not.toContain('Unrelated work');
    expect(git('status', '--porcelain')).toBe(status);
    expect(git('branch', '--show-current').trim()).toBe('main');

    git('switch', '-q', '-c', 'feature');
    await write(login, policy(8));
    const feature = await cli('show', id, '--diff');
    expect(feature.stdout).toContain('+A login link SHALL expire after 8 minutes.');
    expect(git('branch', '--show-current').trim()).toBe('feature');
    expect(git('diff', '--cached')).toBe(staged);
    expect(git('rev-parse', 'HEAD').trim()).toBe(base);
  }, 60_000);

  it('keeps an old delta from overwriting a draft and rejects stray files even with validation disabled', async () => {
    await json('new', 'change', id);
    await write(login, policy(8));
    await plan();
    await json('new', 'change', 'old', '--schema', 'spec-driven');
    const old = path.join('openspec', 'changes', 'old');
    await write(path.join(old, 'proposal.md'), proposal());
    const delta = path.join('specs', 'identity', 'login', 'spec.md');
    await write(path.join(old, delta), '## MODIFIED Requirements\n\n' + rule(5));
    const instructions = await json('instructions', 'proposal', '--change', id);
    expect(instructions.workingSpecs.pendingDeltas).toContainEqual({ change: 'old', id: 'identity/login' });
    expect((await json('instructions', 'apply', '--change', id)).state).toBe('blocked');
    const blocked = await cli('archive', 'old', '--yes', '--json');
    expect(blocked.exitCode).toBe(1);
    expect(blocked.stdout).toContain(id);
    expect(await fs.readFile(path.join(project, login), 'utf8')).toBe(policy(8));
    await fs.unlink(path.join(project, login));
    await write(path.join(old, delta), '## ADDED Requirements\n\n' + rule(5));
    const missing = await cli('archive', 'old', '--yes', '--json');
    expect(missing.exitCode).toBe(1);
    expect(missing.stdout).toContain(id);
    await expect(fs.stat(path.join(project, login))).rejects.toMatchObject({ code: 'ENOENT' });
    await write(login, policy(8));
    await fs.unlink(path.join(project, old, delta));
    await write(path.join(old, 'specs', 'another', 'spec.md'), '## ADDED Requirements\n\n' + rule(5));
    expect((await json('archive', 'old', '--yes')).archive.specsUpdated).toBe(true);
    expect(await fs.readFile(path.join(project, 'openspec', 'specs', 'another', 'spec.md'), 'utf8')).toContain('5 minutes');
    expect(await fs.readFile(path.join(project, login), 'utf8')).toBe(policy(8));
    await write(path.join(change, delta), '## MODIFIED Requirements\n\n' + rule(3));
    expect((await cli('validate', id)).exitCode).toBe(1);
    const unsafe = await cli('archive', id, '--yes', '--no-validate', '--json');
    expect(unsafe.exitCode).toBe(1);
    expect(unsafe.stdout).toContain('edits specs directly');
    await write(path.join(change, '.openspec.yaml'), 'schema: broken\nskip_specs: true\n');
    const broken = await cli('archive', id, '--yes', '--no-validate', '--json');
    expect(broken.exitCode).toBe(1);
    expect(broken.stdout).toContain('skip_specs');
    expect(await fs.readFile(path.join(project, login), 'utf8')).toBe(policy(8));
    expect(await fs.readFile(path.join(project, change, 'proposal.md'), 'utf8')).toBe(proposal());
  }, 60_000);

  it('keeps working specs when a team forks the built-in workflow', async () => {
    await json('schema', 'fork', 'spec-driven@2');
    await json('new', 'change', id, '--schema', 'spec-driven-v2-custom');
    await write(login, policy(8));
    await plan();
    const apply = await json('instructions', 'apply', '--change', id);
    expect(apply.state).toBe('ready');
    expect(apply.contextFiles.specs).toEqual([path.join(project, login)]);
    expect((await json('validate', id, '--strict')).items[0].valid).toBe(true);
  }, 60_000);

  it('reads and archives only in the selected store when the code checkout has its own spec', async () => {
    const store = path.join(temp, 'team plans');
    const selected = ['--store', 'team-plans'];
    await json('new', 'change', id);
    await write(login, policy(15));
    await plan();
    await json('store', 'setup', 'team-plans', '--path', store, '--no-init-git');
    await fs.writeFile(path.join(store, 'openspec', 'config.yaml'), 'schema: spec-driven@2\n');
    await json('new', 'change', id, ...selected);
    const instructions = await json('instructions', 'proposal', '--change', id, ...selected);
    expect(instructions.workingSpecs.root).toBe(path.join(store, 'openspec', 'specs'));
    await fs.mkdir(path.dirname(path.join(store, login)), { recursive: true });
    await fs.writeFile(path.join(store, login), policy(8));
    await fs.writeFile(path.join(store, change, 'proposal.md'), proposal());
    await fs.writeFile(path.join(store, change, 'tasks.md'), '- [x] 1.1 Test expiry\n');
    expect((await json('show', id, '--diff', ...selected)).workingSpecs.paths).toEqual([path.join(store, login)]);
    const apply = await json('instructions', 'apply', '--change', id, ...selected);
    expect(apply.contextFiles.specs).toEqual([path.join(store, login)]);
    expect((await json('validate', id, '--strict', ...selected)).items[0].valid).toBe(true);
    const archived = await json('archive', id, '--yes', ...selected);
    expect(archived.archive.specsUpdated).toBe(false);
    expect(await fs.readFile(path.join(store, login), 'utf8')).toBe(policy(8));
    expect(await fs.readFile(path.join(project, login), 'utf8')).toBe(policy(15));
    expect(await fs.readFile(path.join(project, change, 'proposal.md'), 'utf8')).toBe(proposal());
  }, 60_000);

  it('requires an explicit no-behavior proposal and never follows a path outside specs', async () => {
    expect((await json('new', 'change', id)).change.schema).toBe('spec-driven@2');
    expect((await json('new', 'change', 'next')).change.schema).toBe('spec-driven@2');
    await plan('None.');
    expect((await json('validate', id, '--strict')).items[0].valid).toBe(true);
    await write(path.join(change, 'proposal.md'), '## Specs\n\nNone.\n');
    expect((await cli('validate', id)).exitCode).toBe(1);
    await plan('- `../../outside` — untrusted');
    const result = await json('instructions', 'apply', '--change', id);
    expect(result.state).toBe('blocked');
    expect(result.contextFiles.specs).toBeUndefined();
    expect((await cli('validate', id)).exitCode).toBe(1);
  }, 60_000);
});
