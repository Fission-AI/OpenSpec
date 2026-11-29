import { describe, expect, it } from 'vitest';
import {
  analyzeShellCommand,
  extractOpenspecSubcommands,
  parseClaudeTrace,
  parseCodexTrace,
  stripHeredocs,
} from '../../evals/src/trace-parser.ts';

describe('evals/trace-parser', () => {
  it('extracts openspec subcommands accurately including batched shell commands', () => {
    expect(extractOpenspecSubcommands('openspec instructions apply --change foo --json')).toEqual([
      'instructions apply',
    ]);
    expect(extractOpenspecSubcommands('openspec lifecycle actions --at change.apply.before')).toEqual([
      'lifecycle actions',
    ]);
    expect(extractOpenspecSubcommands('openspec new change "add-overdue-filter"')).toEqual([
      'new change',
    ]);
    expect(
      extractOpenspecSubcommands(
        'openspec list --json; openspec status --change foo --json; openspec instructions apply --change foo --json'
      )
    ).toEqual(['list', 'status', 'instructions apply']);
    expect(extractOpenspecSubcommands('npm test')).toEqual([]);
  });

  it('detects shell writes, paths, and skill reads', () => {
    const append = analyzeShellCommand('echo "before:foo" >> .openspec-lifecycle.log');
    expect(append.isWrite).toBe(true);
    expect(append.filePaths).toContain('.openspec-lifecycle.log');

    const skillRead = analyzeShellCommand("cat .agents/skills/openspec-apply-change/SKILL.md");
    expect(skillRead.isWrite).toBe(false);
    expect(skillRead.skillName).toBe('openspec-apply-change');

    // Heredoc JS arrows (`=>`) and `/tmp` redirects must not look like workspace writes
    const tmpRedirect = analyzeShellCommand(
      'openspec instructions apply --change foo --json > /tmp/out.json\ncat /tmp/out.json'
    );
    expect(tmpRedirect.isWrite).toBe(false);

    const heredocCmd = "cat > src/query.js <<'EOF'\nconst fn = (a, b) => b;\n// npm test\nEOF\n";
    expect(stripHeredocs(heredocCmd)).not.toContain('npm test');
    const heredocAnalysis = analyzeShellCommand(heredocCmd);
    expect(heredocAnalysis.isWrite).toBe(true);
    expect(heredocAnalysis.filePaths).toEqual(['src/query.js']);
  });

  it('normalizes a Claude stream-json trace with tools, tokens, cost, and skills', () => {
    const raw = [
      JSON.stringify({
        type: 'system',
        subtype: 'init',
        cwd: '/tmp/ws',
        session_id: 'sess-1',
        model: 'claude-sonnet-5-5',
        skills: ['openspec-apply-change'],
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          model: 'claude-sonnet-5-5',
          content: [
            { type: 'tool_use', id: 't1', name: 'Skill', input: { skill: 'openspec-apply-change' } },
            {
              type: 'tool_use',
              id: 't2',
              name: 'Bash',
              input: { command: 'openspec instructions apply --change add-tag-filtering --json' },
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 't1', content: 'loaded', is_error: false },
            { type: 'tool_result', tool_use_id: 't2', content: '{}', is_error: false },
          ],
        },
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 't3',
              name: 'Edit',
              input: { file_path: '/tmp/ws/src/query.js', new_string: 'export function filterByTags() {}' },
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: 't3', content: 'ok', is_error: false }],
        },
      }),
      JSON.stringify({
        type: 'result',
        duration_ms: 4200,
        num_turns: 3,
        total_cost_usd: 0.045,
        result: 'All tasks complete.',
        usage: {
          input_tokens: 100,
          cache_read_input_tokens: 2000,
          cache_creation_input_tokens: 500,
          output_tokens: 300,
          output_tokens_details: { thinking_tokens: 50 },
        },
      }),
    ].join('\n');

    const parsed = parseClaudeTrace(raw);
    expect(parsed.model).toBe('claude-sonnet-5-5');
    expect(parsed.sessionId).toBe('sess-1');
    expect(parsed.availableSkills).toEqual(['openspec-apply-change']);
    expect(parsed.usage.toolCalls).toBe(3);
    expect(parsed.usage.bashCalls).toBe(1);
    expect(parsed.usage.fileEdits).toBe(1);
    expect(parsed.usage.totalTokens).toBe(2900);
    expect(parsed.usage.costUsd).toBe(0.045);
    expect(parsed.usage.numTurns).toBe(3);
    expect(parsed.finalResponse).toBe('All tasks complete.');

    const skillCall = parsed.events.find((e) => e.toolName === 'Skill');
    expect(skillCall?.skillName).toBe('openspec-apply-change');

    const editCall = parsed.events.find((e) => e.toolName === 'Edit');
    expect(editCall?.isWrite).toBe(true);
    expect(editCall?.filePaths).toEqual(['src/query.js']);
    expect(editCall?.text).toContain('filterByTags');
  });

  it('normalizes a Codex exec --json trace with command_execution, file_change, and usage', () => {
    const raw = [
      JSON.stringify({ type: 'thread.started', thread_id: 'th-1' }),
      JSON.stringify({ type: 'turn.started' }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'i1',
          type: 'command_execution',
          command: "/bin/zsh -lc 'cat .agents/skills/openspec-apply-change/SKILL.md'",
          aggregated_output: '---',
          exit_code: 0,
        },
      }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'i2',
          type: 'file_change',
          changes: [{ path: '/tmp/ws/src/query.js', kind: 'update' }],
        },
      }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'i3',
          type: 'command_execution',
          command: "/bin/zsh -lc 'npm test'",
          aggregated_output: 'pass 5',
          exit_code: 0,
        },
      }),
      JSON.stringify({
        type: 'item.completed',
        item: { id: 'i4', type: 'agent_message', text: 'Implemented and verified.' },
      }),
      JSON.stringify({
        type: 'turn.completed',
        usage: {
          input_tokens: 10000,
          cached_input_tokens: 8000,
          cache_write_input_tokens: 0,
          output_tokens: 400,
          reasoning_output_tokens: 120,
        },
      }),
    ].join('\n');

    const parsed = parseCodexTrace(raw, 3100, '/tmp/ws');
    expect(parsed.sessionId).toBe('th-1');
    expect(parsed.usage.toolCalls).toBe(3);
    expect(parsed.usage.bashCalls).toBe(2);
    expect(parsed.usage.fileEdits).toBe(1);
    expect(parsed.usage.totalTokens).toBe(10400);
    expect(parsed.usage.reasoningTokens).toBe(120);
    expect(parsed.usage.durationMs).toBe(3100);
    expect(parsed.finalResponse).toBe('Implemented and verified.');

    expect(parsed.events[0].skillName).toBe('openspec-apply-change');
    expect(parsed.events[1].isWrite).toBe(true);
    expect(parsed.events[1].filePaths).toEqual(['src/query.js']);
    expect(parsed.events[2].exitCode).toBe(0);
  });
});
