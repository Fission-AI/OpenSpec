import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBlindedReviewPacket } from '../../evals/experiments/lifecycle-replay/evaluate.ts';
import { buildClarificationReply } from '../../evals/experiments/lifecycle-replay/prompt.ts';
import {
  extractAllAssistantText,
  prepareReplayWorkspace,
  resolveSafeTmpRoot,
  sumUsage,
} from '../../evals/experiments/lifecycle-replay/run.ts';

describe('evals/experiments/lifecycle-replay', () => {
  it(
    'prepares symmetric isolated workspaces for native controls vs authentic openspec-e2e',
    () => {
      const nativeWs = prepareReplayWorkspace('native-direct');
      const openspecWs = prepareReplayWorkspace('openspec-e2e');
      try {
        // Native control has ZERO openspec/ directory and ZERO installed skills
        expect(fs.existsSync(path.join(nativeWs.workspaceDir, 'openspec'))).toBe(false);
        expect(fs.existsSync(path.join(nativeWs.workspaceDir, '.claude', 'skills'))).toBe(false);
        expect(fs.existsSync(path.join(nativeWs.workspaceDir, 'docs', 'PROJECT_CONTEXT.md'))).toBe(true);
        const nativeSpecs = fs
          .readdirSync(path.join(nativeWs.workspaceDir, 'docs', 'specifications'))
          .filter((f) => f.endsWith('.md'))
          .sort();

        // OpenSpec arm has real openspec/specs/ and installed skills
        expect(fs.existsSync(path.join(openspecWs.workspaceDir, 'openspec', 'config.yaml'))).toBe(true);
        expect(fs.existsSync(path.join(openspecWs.workspaceDir, '.claude', 'skills', 'openspec-propose', 'SKILL.md'))).toBe(true);
        expect(fs.existsSync(path.join(openspecWs.workspaceDir, '.claude', 'skills', 'openspec-apply-change', 'SKILL.md'))).toBe(true);
        const openspecCaps = fs
          .readdirSync(path.join(openspecWs.workspaceDir, 'openspec', 'specs'), { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => `${d.name}.md`)
          .sort();

        // Exact 1-to-1 parity in substantive capability specifications
        expect(nativeSpecs).toEqual(openspecCaps);
        expect(nativeSpecs.length).toBeGreaterThanOrEqual(40);
      } finally {
        nativeWs.cleanup();
        openspecWs.cleanup();
      }
    },
    60_000
  );

  it('answers ONLY the clarification topics the agent actually asked about', () => {
    const partialQuestions = buildClarificationReply(
      'Before I create the change, two quick questions: (1) What exact built-in hook names should we support? (2) Should `openspec validate --all` include lifecycle config checks, or `--changes` too?',
      'openspec-e2e',
      'stage1-plan'
    );
    expect(partialQuestions.askedQuestions).toBe(true);
    expect(partialQuestions.matchedTopicIds).toEqual(['hook-names', 'validate-scope']);
    expect(partialQuestions.reply).toContain('change.apply.completed');
    expect(partialQuestions.reply).not.toContain('pointer-only');

    const noQuestions = buildClarificationReply(
      'I implemented the lifecycle config loader, CLI command, and tests. All tests pass.',
      'native-direct',
      'turn1-direct'
    );
    expect(noQuestions.askedQuestions).toBe(false);
    expect(noQuestions.matchedTopicIds).toEqual([]);
  });

  it('extracts multi-message assistant text so background subagent follow-ups do not hide Turn 1 questions', () => {
    const trace = [
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: 'Before proceeding, two questions:\n1. **Config shape:** What YAML structure should `lifecycle:` use?\n2. **Command shape:** Should it be `openspec lifecycle actions`?',
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'text',
              text: 'The background exploration finished. The two questions from my last message still apply.',
            },
          ],
        },
      }),
    ].join('\n');

    const fullText = extractAllAssistantText(trace);
    const clar = buildClarificationReply(fullText, 'native-plan', 'stage1-plan');
    expect(clar.askedQuestions).toBe(true);
    expect(clar.matchedTopicIds).toContain('config-schema');
    expect(clar.matchedTopicIds).toContain('cli-command');
    expect(clar.matchedTopicIds).not.toContain('store-pointer');
  });

  it('resolves a writable temp root without an ancestor openspec/ directory', () => {
    const tmpRoot = resolveSafeTmpRoot();
    expect(fs.existsSync(tmpRoot)).toBe(true);
    if (process.platform !== 'win32') {
      expect(fs.existsSync(path.join(tmpRoot, 'openspec'))).toBe(false);
    }
  });

  it('builds a blinded review packet that strips arm names and workflow labels', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os-blind-test-'));
    try {
      const suiteDir = path.join(tmp, 'suite');
      for (const arm of ['native-direct', 'native-plan', 'openspec-e2e'] as const) {
        const armDir = path.join(suiteDir, arm);
        fs.mkdirSync(path.join(armDir, 'artifacts', 'changed-files', 'src'), { recursive: true });
        fs.writeFileSync(
          path.join(armDir, 'clarification.json'),
          JSON.stringify({
            triggered: true,
            agentTurn1Excerpt: `Running ${arm} via /openspec-propose in docs/specifications/foo.md`,
          })
        );
        fs.writeFileSync(path.join(armDir, 'artifacts', 'patch.diff'), '');
        fs.writeFileSync(
          path.join(armDir, 'artifacts', 'changed-files', 'src', 'sample.ts'),
          'export const x = 1;\n'
        );
        if (arm === 'native-plan') {
          fs.mkdirSync(path.join(armDir, 'stage1-plan'), { recursive: true });
          fs.writeFileSync(path.join(armDir, 'stage1-plan', 'PLAN.md'), '# Plan from PLAN.md\n');
        }
        if (arm === 'openspec-e2e') {
          fs.mkdirSync(path.join(armDir, 'stage1-artifacts', 'my-change'), { recursive: true });
          fs.writeFileSync(
            path.join(armDir, 'stage1-artifacts', 'my-change', 'proposal.md'),
            '# Proposal for openspec/changes/my-change\n'
          );
        }
      }

      const packetDir = path.join(suiteDir, 'blind-review-packet');
      const { mapping, keyPath } = buildBlindedReviewPacket(
        suiteDir,
        ['native-direct', 'native-plan', 'openspec-e2e'],
        packetDir
      );
      expect(fs.existsSync(keyPath)).toBe(true);
      expect(Object.keys(mapping).sort()).toEqual(['Candidate-A', 'Candidate-B', 'Candidate-C']);

      for (const label of Object.keys(mapping)) {
        const clarText = fs.readFileSync(
          path.join(packetDir, label, 'planning', 'turn1-clarification.md'),
          'utf8'
        );
        expect(clarText).not.toMatch(/native-direct|native-plan|openspec-e2e|\/openspec-propose/);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('deduplicates cumulative Claude session costs across --resume turns without double-counting', () => {
    const baseUsage = {
      inputTokens: 10,
      cachedInputTokens: 100,
      cacheCreationTokens: 20,
      outputTokens: 30,
      reasoningTokens: 0,
      totalTokens: 160,
      numTurns: 2,
      toolCalls: 3,
      bashCalls: 1,
      fileEdits: 1,
      durationMs: 1000,
    };
    const total = sumUsage([
      {
        label: 'turn1',
        permissionMode: 'plan',
        exitCode: 0,
        timedOut: false,
        durationMs: 1000,
        sessionId: 'sess-1',
        model: 'sonnet',
        loadedSkills: [],
        availableSkills: [],
        usage: { ...baseUsage, costUsd: 0.876 },
      },
      {
        label: 'turn2-clarified',
        permissionMode: 'plan',
        exitCode: 0,
        timedOut: false,
        durationMs: 2000,
        sessionId: 'sess-1',
        model: 'sonnet',
        loadedSkills: [],
        availableSkills: [],
        usage: { ...baseUsage, costUsd: 1.06 },
      },
      {
        label: 'stage2-implement',
        permissionMode: 'bypassPermissions',
        exitCode: 0,
        timedOut: false,
        durationMs: 3000,
        sessionId: 'sess-2',
        model: 'sonnet',
        loadedSkills: [],
        availableSkills: [],
        usage: { ...baseUsage, costUsd: 2.156 },
      },
    ]);
    expect(total.costUsd).toBeCloseTo(3.216, 6);
    expect(total.durationMs).toBe(6000);
    expect(total.toolCalls).toBe(9);
  });
});
