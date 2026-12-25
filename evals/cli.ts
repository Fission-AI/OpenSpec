#!/usr/bin/env node

import * as process from 'node:process';
import type { AgentName, PromptMode } from './src/types.ts';
import { SCENARIOS, resolveScenarios } from './scenarios/index.ts';
import { renderComparisonReport, renderMarkdownReport } from './src/report.ts';
import { loadSuiteSummary, regradeSuite, runSuite } from './src/runner.ts';

function printHelp(): void {
  console.log(`OpenSpec Skill Eval Benchmark

Usage:
  pnpm eval:list
  pnpm eval:run [options]
  pnpm eval:grade <suite-dir>
  pnpm eval:report <suite-dir> [--baseline <baseline-dir>]

Run options:
  --agents <list>        Comma-separated agents: claude, codex (default: claude,codex)
  --scenarios <list>     Comma-separated scenario ids or "all" (default: all)
  --repeats <n>          Repetitions per scenario × agent (default: 1)
  --skills <mode|dir>    "current" (default), "none", or path to custom skills overlay dir
  --prompt-mode <mode>   "explicit" (default, /skill or $skill) or "natural" (identical prompt across variants)
  --claude-model <name>  Model passed to Claude Code (e.g. sonnet, opus, haiku)
  --codex-model <name>   Model passed to Codex CLI
  --concurrency <n>      Max concurrent agent runs (default: 2)
  --timeout-sec <n>      Per-run timeout in seconds (default: 300)
  --out <dir>            Custom output directory for suite results
`);
}

function parseFlags(argv: string[]): { positional: string[]; flags: Record<string, string> } {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        flags[key] = 'true';
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function parseAgents(raw?: string): AgentName[] {
  const list = (raw ?? 'claude,codex')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const agents: AgentName[] = [];
  for (const item of list) {
    if (item !== 'claude' && item !== 'codex') {
      throw new Error(`Unsupported agent "${item}". Supported agents: claude, codex`);
    }
    agents.push(item);
  }
  if (agents.length === 0) {
    throw new Error('At least one agent must be specified.');
  }
  return agents;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);

  if (!command || command === '-h' || command === '--help' || command === 'help') {
    printHelp();
    return;
  }

  if (command === 'list') {
    console.log('Available OpenSpec eval scenarios:\n');
    for (const s of SCENARIOS) {
      console.log(`  ${s.id}`);
      console.log(`    Title:    ${s.title}`);
      console.log(`    Category: ${s.category}`);
      console.log(`    Skill:    ${s.expectations.expectedSkill}`);
      console.log(`    About:    ${s.description}\n`);
    }
    return;
  }

  const { positional, flags } = parseFlags(rest);

  if (command === 'run') {
    const agents = parseAgents(flags.agents);
    const scenarioIds = flags.scenarios
      ? flags.scenarios.split(',').map((s) => s.trim()).filter(Boolean)
      : undefined;
    const scenarios = resolveScenarios(scenarioIds);
    const repeats = Number(flags.repeats ?? '1');
    const concurrency = Number(flags.concurrency ?? '2');
    const timeoutSec = Number(flags['timeout-sec'] ?? '300');
    const skillMode = flags.skills ?? 'current';
    const rawPromptMode = (flags['prompt-mode'] ?? 'explicit').toLowerCase();
    if (rawPromptMode !== 'explicit' && rawPromptMode !== 'natural') {
      throw new Error(`Invalid --prompt-mode value: "${flags['prompt-mode']}". Use "explicit" or "natural".`);
    }
    const promptMode: PromptMode = rawPromptMode;

    if (!Number.isInteger(repeats) || repeats < 1) {
      throw new Error(`Invalid --repeats value: ${flags.repeats}`);
    }
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new Error(`Invalid --concurrency value: ${flags.concurrency}`);
    }
    if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
      throw new Error(`Invalid --timeout-sec value: ${flags['timeout-sec']}`);
    }

    const totalRuns = scenarios.length * agents.length * repeats;
    console.error(
      `Running ${totalRuns} eval(s): ${scenarios.length} scenario(s) × ${agents.join(', ')} × ${repeats} repeat(s) [skills=${skillMode}, prompt=${promptMode}, concurrency=${concurrency}]`
    );

    const result = await runSuite({
      scenarios,
      agents,
      repeats,
      skillMode,
      promptMode,
      claudeModel: flags['claude-model'],
      codexModel: flags['codex-model'],
      concurrency,
      timeoutMs: timeoutSec * 1000,
      outDir: flags.out,
      onProgress: (msg) => console.error(msg),
    });

    console.log(result.markdownReport);
    console.error(`Saved artifacts to: ${result.suiteDir}`);
    return;
  }

  if (command === 'grade') {
    const suiteDir = positional[0];
    if (!suiteDir) {
      throw new Error('Usage: pnpm eval:grade <suite-dir>');
    }
    const result = regradeSuite(suiteDir);
    console.log(result.markdownReport);
    console.error(`Re-graded ${result.summary.totalRuns} run(s) in: ${result.suiteDir}`);
    return;
  }

  if (command === 'report') {
    const suiteDir = positional[0];
    if (!suiteDir) {
      throw new Error('Usage: pnpm eval:report <suite-dir> [--baseline <baseline-dir>]');
    }
    const candidate = loadSuiteSummary(suiteDir);
    if (flags.baseline) {
      const baseline = loadSuiteSummary(flags.baseline);
      console.log(renderComparisonReport(baseline, candidate));
    } else {
      console.log(renderMarkdownReport(candidate));
    }
    return;
  }

  throw new Error(`Unknown command "${command}". Run with --help for usage.`);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Error: ${message}`);
  process.exit(1);
});
