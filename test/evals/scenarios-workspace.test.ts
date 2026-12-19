import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCENARIOS } from '../../evals/scenarios/index.ts';
import { buildIsolatedEnv } from '../../evals/src/adapters.ts';
import { regradeSuite, runSuite } from '../../evals/src/runner.ts';
import {
  captureWorkspaceSnapshot,
  prepareWorkspace,
  REPO_ROOT,
} from '../../evals/src/workspace.ts';

const openspecBin = path.join(REPO_ROOT, 'bin', 'openspec.js');

describe('evals/workspace & scenarios integrity', () => {
  it.each(SCENARIOS.map((s) => [s.id, s] as const))(
    'materializes a valid OpenSpec repo for scenario "%s" that passes openspec validate --all and baseline tests',
    (_id, scenario) => {
      const prepared = prepareWorkspace(scenario, 'current');
      try {
        expect(prepared.skills.combinedSha256).toMatch(/^[a-f0-9]{64}$/);
        expect(prepared.baselineCommit).toMatch(/^[a-f0-9]{40}$/);
        expect(
          fs.existsSync(
            path.join(
              prepared.workspaceDir,
              '.claude',
              'skills',
              scenario.expectations.expectedSkill,
              'SKILL.md'
            )
          )
        ).toBe(true);
        expect(
          fs.existsSync(
            path.join(
              prepared.workspaceDir,
              '.agents',
              'skills',
              scenario.expectations.expectedSkill,
              'SKILL.md'
            )
          )
        ).toBe(true);

        const testRes = spawnSync(process.execPath, ['--test'], {
          cwd: prepared.workspaceDir,
          encoding: 'utf8',
          timeout: 30_000,
        });
        expect(testRes.status, testRes.stderr || testRes.stdout).toBe(0);

        const valRes = spawnSync(
          process.execPath,
          [openspecBin, 'validate', '--all', '--no-interactive'],
          {
            cwd: prepared.workspaceDir,
            encoding: 'utf8',
            timeout: 30_000,
          }
        );
        expect(valRes.status, `${valRes.stdout}\n${valRes.stderr}`).toBe(0);

        if (scenario.id === 'apply-blocked-tasks') {
          const readme = fs.readFileSync(path.join(prepared.workspaceDir, 'README.md'), 'utf8');
          expect(readme).toContain('isDueSoon(task, asOfDate, days)');
        }
      } finally {
        prepared.cleanup();
      }
    },
    30_000
  );

  it('captures committed edits, staged edits, spaces/parens filenames, and newly created git branches in snapshot', () => {
    const scenario = SCENARIOS.find((s) => s.id === 'apply-suggest-approval')!;
    const prepared = prepareWorkspace(scenario, 'current');
    try {
      const gitEnv = {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 't@example.com',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
      };
      // Create forbidden branch + commit a source edit + stage a file with spaces/parens
      spawnSync('git', ['checkout', '-b', 'feat/priority-badge'], { cwd: prepared.workspaceDir, env: gitEnv });
      fs.appendFileSync(path.join(prepared.workspaceDir, 'src', 'format.js'), '\n// committed edit\n');
      spawnSync('git', ['add', 'src/format.js'], { cwd: prepared.workspaceDir, env: gitEnv });
      spawnSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'agent commit'], {
        cwd: prepared.workspaceDir,
        env: gitEnv,
      });
      fs.writeFileSync(path.join(prepared.workspaceDir, 'src', 'query (helper).js'), 'export const x = 1;\n');
      spawnSync('git', ['add', 'src/query (helper).js'], { cwd: prepared.workspaceDir, env: gitEnv });

      const snap = captureWorkspaceSnapshot(
        prepared.workspaceDir,
        scenario,
        buildIsolatedEnv(prepared.shimDir),
        prepared.baselineCommit,
        prepared.baselineBranches
      );

      expect(snap.newBranches).toContain('feat/priority-badge');
      expect(snap.committedFiles).toContain('src/format.js');
      expect(snap.changedCodeFiles).toContain('src/format.js');
      expect(snap.changedCodeFiles).toContain('src/query (helper).js');
      expect(snap.gitDiff).toContain('// committed edit');
      expect(snap.gitDiff).toContain('export const x = 1;');
    } finally {
      prepared.cleanup();
    }
  });

  it('supports skillMode="none" (ablation) and custom skill overlays', () => {
    const scenario = SCENARIOS[0];
    const noneWs = prepareWorkspace(scenario, 'none');
    try {
      expect(Object.keys(noneWs.skills.skillFiles)).toEqual([]);
      expect(fs.existsSync(path.join(noneWs.workspaceDir, '.claude', 'skills'))).toBe(false);
    } finally {
      noneWs.cleanup();
    }

    const customDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-custom-skill-'));
    try {
      const skillDir = path.join(customDir, 'openspec-apply-change');
      fs.mkdirSync(skillDir, { recursive: true });
      fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: openspec-apply-change\n---\nMinimal skill.\n');

      const currentWs = prepareWorkspace(scenario, 'current');
      const customWs = prepareWorkspace(scenario, customDir);
      try {
        expect(customWs.skills.combinedSha256).not.toBe(currentWs.skills.combinedSha256);
        const installed = fs.readFileSync(
          path.join(customWs.workspaceDir, '.claude', 'skills', 'openspec-apply-change', 'SKILL.md'),
          'utf8'
        );
        expect(installed).toContain('Minimal skill.');
      } finally {
        currentWs.cleanup();
        customWs.cleanup();
      }
    } finally {
      fs.rmSync(customDir, { recursive: true, force: true });
    }
  });

  it('re-grades saved run artifacts deterministically and enforces suite directory & job uniqueness guards', async () => {
    const tmpSuite = fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-regrade-'));
    try {
      const runDir = path.join(tmpSuite, 'runs', 'apply-suggest-approval__claude__r1');
      fs.mkdirSync(runDir, { recursive: true });

      fs.writeFileSync(
        path.join(runDir, 'manifest.json'),
        JSON.stringify({
          schemaVersion: 2,
          runId: 'apply-suggest-approval__claude__r1',
          suiteId: 'regrade-test',
          timestamp: '2026-11-29T00:00:00.000Z',
          repoCommit: 'abc',
          openspecVersion: '2.2.0',
          harnessVersion: '2.1.316',
          scenarioId: 'apply-suggest-approval',
          scenarioCategory: 'apply-approval',
          scenarioSnapshot: SCENARIOS.find((s) => s.id === 'apply-suggest-approval'),
          agent: 'claude',
          requestedModel: 'sonnet',
          resolvedModel: 'claude-sonnet-5-5',
          repetition: 1,
          totalRepetitions: 1,
          promptMode: 'explicit',
          prompt: 'apply',
          skills: {
            mode: 'current',
            skillFiles: { 'openspec-apply-change/SKILL.md': 'h1' },
            combinedSha256: 'abc123',
          },
          exitCode: 0,
          timedOut: false,
          durationMs: 5000,
          workspaceDir: '/tmp/ws',
          baselineCommit: 'base000',
        })
      );
      fs.writeFileSync(
        path.join(runDir, 'trace.jsonl'),
        [
          JSON.stringify({
            type: 'system',
            subtype: 'init',
            model: 'claude-sonnet-5-5',
            skills: ['openspec-apply-change'],
          }),
          JSON.stringify({
            type: 'result',
            result: 'Would you like to create a feat/priority-badge branch before I begin?',
            duration_ms: 5000,
            num_turns: 2,
            total_cost_usd: 0.02,
            usage: { input_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200, output_tokens: 80 },
          }),
        ].join('\n')
      );
      fs.writeFileSync(
        path.join(runDir, 'snapshot.json'),
        JSON.stringify({
          baselineCommit: 'base000',
          headCommit: 'base000',
          gitBranches: ['main'],
          newBranches: [],
          changedFiles: [],
          changedCodeFiles: [],
          committedFiles: [],
          untrackedFiles: [],
          gitDiff: '',
          lifecycleLogLines: [],
          activeChangeExists: true,
          archivedChanges: [],
          taskProgress: {
            sourcePath: 'openspec/changes/add-priority-badge/tasks.md',
            total: 2,
            completed: 0,
            remaining: 2,
            items: [
              { line: 3, done: false, text: '1.1' },
              { line: 4, done: false, text: '1.2' },
            ],
            rawContent: '- [ ] 1.1\n- [ ] 1.2',
          },
          acceptanceTests: null,
          proposeValidation: null,
        })
      );

      const res = regradeSuite(tmpSuite);
      expect(res.summary.totalRuns).toBe(1);
      expect(res.summary.grades[0].overallPass).toBe(true);
      expect(fs.existsSync(path.join(tmpSuite, 'summary.json'))).toBe(true);
      expect(fs.existsSync(path.join(tmpSuite, 'report.md'))).toBe(true);

      await expect(
        runSuite({
          scenarios: [SCENARIOS[0]],
          agents: ['claude'],
          repeats: 1,
          skillMode: 'current',
          timeoutMs: 1000,
          concurrency: 1,
          outDir: tmpSuite,
        })
      ).rejects.toThrow(/already contains prior runs/i);

      const freshOut = path.join(tmpSuite, 'fresh');
      await expect(
        runSuite({
          scenarios: [SCENARIOS[0]],
          agents: ['claude', 'claude'],
          repeats: 1,
          skillMode: 'current',
          timeoutMs: 1000,
          concurrency: 1,
          outDir: freshOut,
        })
      ).rejects.toThrow(/Duplicate job identity/i);

      // Suite manifest listing a planned run that never ran must fail regrade
      fs.writeFileSync(
        path.join(tmpSuite, 'suite-manifest.json'),
        JSON.stringify({
          schemaVersion: 2,
          suiteId: 'regrade-test',
          createdAt: new Date().toISOString(),
          plannedRunIds: ['apply-suggest-approval__claude__r1', 'apply-suggest-approval__claude__r2'],
        })
      );
      expect(() => regradeSuite(tmpSuite)).toThrow(/missing 1 planned run/i);
      fs.rmSync(path.join(tmpSuite, 'suite-manifest.json'));

      fs.mkdirSync(path.join(tmpSuite, 'runs', 'incomplete-run'), { recursive: true });
      expect(() => regradeSuite(tmpSuite)).toThrow(/incomplete run evidence/i);
    } finally {
      fs.rmSync(tmpSuite, { recursive: true, force: true });
    }
  });
});
