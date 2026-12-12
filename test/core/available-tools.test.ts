import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { getAvailableTools } from '../../src/core/available-tools.js';

// What release 1.9.0 wrote to `.agents/skills`, for Codex and for the plain target.
const RELEASED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/released-output');
const CODEX_SKILL = readFileSync(path.join(RELEASED, 'v1.9.0-codex-agents-skills/openspec-propose/SKILL.md'), 'utf8');
const AGENTS_SKILL = readFileSync(path.join(RELEASED, 'v1.9.0-agents-skills/openspec-propose/SKILL.md'), 'utf8');

describe('available-tools', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-test-'));
    vi.stubEnv('HOME', path.join(testDir, 'home'));
    vi.stubEnv('USERPROFILE', path.join(testDir, 'home'));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('getAvailableTools', () => {
    it('should return empty array when no tool directories exist', () => {
      const tools = getAvailableTools(testDir);
      expect(tools).toEqual([]);
    });

    it('should detect a single tool directory', async () => {
      await fs.mkdir(path.join(testDir, '.claude'), { recursive: true });

      const tools = getAvailableTools(testDir);
      expect(tools).toHaveLength(1);
      expect(tools[0]).toMatchObject({
        name: 'Claude Code',
        value: 'claude',
        available: true,
        skillsDir: '.claude',
      });
    });

    it('should detect multiple tool directories', async () => {
      await fs.mkdir(path.join(testDir, '.claude'), { recursive: true });
      await fs.mkdir(path.join(testDir, '.cursor'), { recursive: true });
      await fs.mkdir(path.join(testDir, '.windsurf'), { recursive: true });

      const tools = getAvailableTools(testDir);
      const toolValues = tools.map((t) => t.value);
      expect(toolValues).toContain('claude');
      expect(toolValues).toContain('cursor');
      // Windsurf was rebranded to Devin Desktop, so .windsurf detects as devin
      expect(toolValues).toContain('devin');
      expect(tools).toHaveLength(3);
    });

    it('should detect Devin Desktop from the legacy .windsurf directory', async () => {
      // The rebrand moved the config dir; a project set up before it still has
      // only .windsurf/, and that user must still be recognized.
      await fs.mkdir(path.join(testDir, '.windsurf'), { recursive: true });

      const tools = getAvailableTools(testDir);
      expect(tools.map((t) => t.value)).toContain('devin');
      expect(tools.find((t) => t.value === 'devin')?.skillsDir).toBe('.devin');
    });

    it('should ignore files that are not directories', async () => {
      // Create a file named .claude instead of a directory
      await fs.writeFile(path.join(testDir, '.claude'), 'not a directory');

      const tools = getAvailableTools(testDir);
      expect(tools).toEqual([]);
    });

    it('should not detect any tool from .agents/skills alone, where every tool keeps its skills', async () => {
      await fs.mkdir(path.join(testDir, '.agents', 'skills'), { recursive: true });

      expect(getAvailableTools(testDir)).toEqual([]);
    });

    it('should detect the tools listed as set up in .agents/skills', async () => {
      await fs.mkdir(path.join(testDir, '.agents', 'skills'), { recursive: true });
      await fs.writeFile(path.join(testDir, '.agents', 'skills', '.openspec-target'), 'agents\ncursor\n');

      expect(getAvailableTools(testDir).map((t) => t.value).sort()).toEqual(['agents', 'cursor']);
    });

    it('should detect Antigravity from its legacy .agent directory', async () => {
      await fs.mkdir(path.join(testDir, '.agent'), { recursive: true });

      const tools = getAvailableTools(testDir);
      expect(tools.map((tool) => tool.value)).toEqual(['antigravity']);
      expect(tools[0].skillsDir).toBe('.agents');
    });

    it('should detect Antigravity from .agents/workflows', async () => {
      await fs.mkdir(path.join(testDir, '.agents', 'workflows'), { recursive: true });

      expect(getAvailableTools(testDir).map((tool) => tool.value)).toEqual(['antigravity']);
    });

    it('should retain Antigravity when another tool owns the shared skills root', async () => {
      await fs.mkdir(path.join(testDir, '.agents', 'skills'), { recursive: true });
      await fs.mkdir(path.join(testDir, '.agents', 'workflows'), { recursive: true });
      await fs.writeFile(
        path.join(testDir, '.agents', 'skills', '.openspec-target'),
        'codex\n'
      );

      expect(getAvailableTools(testDir).map((tool) => tool.value)).toEqual([
        'antigravity',
        'codex',
      ]);
    });

    it('should not detect the shared agents target from a bare .agents directory', async () => {
      // Frameworks use `.agents/` for more than skills (rules, subagent definitions).
      // The bare root therefore says nothing about whether this project keeps agent
      // skills in the shared location, so it must not select the target.
      await fs.mkdir(path.join(testDir, '.agents', 'some-other-framework'), { recursive: true });

      const tools = getAvailableTools(testDir);
      expect(tools.map((t) => t.value)).not.toContain('agents');
      expect(tools.map((t) => t.value)).not.toContain('codex');
    });

    it('should detect Codex from its legacy skill directory', async () => {
      await fs.mkdir(path.join(testDir, '.codex', 'skills'), { recursive: true });

      const tools = getAvailableTools(testDir);
      expect(tools.map((tool) => tool.value)).toEqual(['codex']);
      expect(tools[0].skillsDir).toBe('.agents');
    });

    it('should use the shared-root marker to distinguish Codex from agents', async () => {
      await fs.mkdir(path.join(testDir, '.agents', 'skills'), { recursive: true });
      await fs.writeFile(path.join(testDir, '.agents', 'skills', '.openspec-target'), 'codex\n');

      const tools = getAvailableTools(testDir);
      expect(tools.map((tool) => tool.value)).toContain('codex');
      expect(tools.map((tool) => tool.value)).not.toContain('agents');
      expect(tools.map((tool) => tool.value)).not.toContain('zed');
    });

    it('should infer an unmarked canonical Codex tree from its invocation syntax', async () => {
      const skillFile = path.join(
        testDir,
        '.agents',
        'skills',
        'openspec-propose',
        'SKILL.md'
      );
      await fs.mkdir(path.dirname(skillFile), { recursive: true });
      await fs.writeFile(skillFile, CODEX_SKILL);

      const tools = getAvailableTools(testDir);
      expect(tools.map((tool) => tool.value)).toEqual(['codex']);
    });

    it.each(['', 'unknown'])(
      'should preserve generic content when the shared marker is %j',
      async (marker) => {
        const skillsDir = path.join(testDir, '.agents', 'skills');
        const skillFile = path.join(skillsDir, 'openspec-propose', 'SKILL.md');
        await fs.mkdir(path.dirname(skillFile), { recursive: true });
        await fs.writeFile(skillFile, AGENTS_SKILL);
        await fs.writeFile(path.join(skillsDir, '.openspec-target'), `${marker}\n`);

        const tools = getAvailableTools(testDir);
        expect(tools.map((tool) => tool.value)).toEqual(['agents']);
      }
    );

    it('should consolidate an unmarked generic tree when legacy Codex skills also exist', async () => {
      const agentsSkill = path.join(
        testDir,
        '.agents',
        'skills',
        'openspec-propose',
        'SKILL.md'
      );
      const codexSkill = path.join(
        testDir,
        '.codex',
        'skills',
        'openspec-propose',
        'SKILL.md'
      );
      await fs.mkdir(path.dirname(agentsSkill), { recursive: true });
      await fs.mkdir(path.dirname(codexSkill), { recursive: true });
      await fs.writeFile(agentsSkill, AGENTS_SKILL);
      await fs.writeFile(codexSkill, CODEX_SKILL);

      // Releases that wrote both trees did so because both targets were
      // chosen; they now share one copy, so both stay.
      const tools = getAvailableTools(testDir);
      expect(tools.map((tool) => tool.value)).toEqual(['codex', 'agents']);
    });

    it('should detect valid legacy Codex skills beside an escaped managed link', async () => {
      const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openspec-legacy-outside-'));
      try {
        const legacySkills = path.join(testDir, '.codex', 'skills');
        await fs.mkdir(path.join(legacySkills, 'openspec-propose'), { recursive: true });
        await fs.writeFile(
          path.join(legacySkills, 'openspec-propose', 'SKILL.md'),
          'Next: $openspec-apply-change'
        );
        await fs.mkdir(outsideDir, { recursive: true });
        await fs.symlink(
          outsideDir,
          path.join(legacySkills, 'openspec-explore'),
          process.platform === 'win32' ? 'junction' : 'dir'
        );

        const tools = getAvailableTools(testDir);
        expect(tools.map((tool) => tool.value)).toEqual(['codex']);
      } finally {
        await fs.rm(outsideDir, { recursive: true, force: true });
      }
    });

    it('should not let an unknown legacy skill supersede the shared agents target', async () => {
      await fs.mkdir(path.join(testDir, '.agents', 'skills'), { recursive: true });
      await fs.writeFile(path.join(testDir, '.agents', 'skills', '.openspec-target'), 'agents\n');
      const customSkill = path.join(
        testDir,
        '.codex',
        'skills',
        'openspec-personal',
        'SKILL.md'
      );
      await fs.mkdir(path.dirname(customSkill), { recursive: true });
      await fs.writeFile(customSkill, 'user skill');

      const tools = getAvailableTools(testDir);
      expect(tools.map((tool) => tool.value)).toContain('agents');
      expect(tools.map((tool) => tool.value)).not.toContain('codex');
    });

    it('should handle paths with spaces', async () => {
      const spacedDir = path.join(testDir, 'path with spaces');
      await fs.mkdir(spacedDir, { recursive: true });
      await fs.mkdir(path.join(spacedDir, '.claude'), { recursive: true });

      const tools = getAvailableTools(spacedDir);
      expect(tools).toHaveLength(1);
      expect(tools[0].value).toBe('claude');
    });

    it('should not detect GitHub Copilot from bare .github directory', async () => {
      // .github/ exists in virtually every GitHub repo (for workflows, issue templates, etc.)
      // A bare .github/ directory should NOT trigger Copilot detection
      await fs.mkdir(path.join(testDir, '.github'), { recursive: true });

      const tools = getAvailableTools(testDir);
      const toolValues = tools.map((t) => t.value);
      expect(toolValues).not.toContain('github-copilot');
    });

    it('should detect GitHub Copilot when copilot-instructions.md exists', async () => {
      await fs.mkdir(path.join(testDir, '.github'), { recursive: true });
      await fs.writeFile(path.join(testDir, '.github', 'copilot-instructions.md'), '');

      const tools = getAvailableTools(testDir);
      const toolValues = tools.map((t) => t.value);
      expect(toolValues).toContain('github-copilot');
    });

  });
});
