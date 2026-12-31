import { describe, expect, it } from 'vitest';
import {
  analyzeShellCommand,
  extractOpenspecSubcommands,
  parseClaudeTrace,
  parseCodexTrace,
  stripHeredocs,
} from '../../evals/src/trace-parser.ts';

describe('evals/trace-parser', () => {
  it('extracts openspec subcommands from executable positions and command substitutions, ignoring quoted literals', () => {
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
    // Command substitutions execute OpenSpec and must be captured
    expect(
      extractOpenspecSubcommands('out=$(openspec instructions apply --change foo --json)')
    ).toEqual(['instructions apply']);
    expect(
      extractOpenspecSubcommands('res=$(openspec lifecycle actions --at change.apply.before)')
    ).toEqual(['lifecycle actions']);
    // Quoted mentions in printf/echo must NOT count as invocations
    expect(extractOpenspecSubcommands("printf '%s\\n' 'openspec archive add-tag-filtering'")).toEqual(
      []
    );
    expect(extractOpenspecSubcommands('npm test')).toEqual([]);
  });

  it('matches heredoc delimiters strictly without trimming leading spaces and handles hyphenated delimiters', () => {
    // Leading space before EOF is body text, NOT delimiter end
    const spaceIndented = [
      "cat > openspec/notes.md <<'EOF'",
      ' EOF',
      'openspec archive add-tag-filtering',
      'EOF',
    ].join('\n');
    expect(extractOpenspecSubcommands(spaceIndented)).toEqual([]);

    // Hyphenated quoted delimiter strips body cleanly
    const heredocCmd = "cat > src/query.js <<'END-JS'\nconst fn = (a, b) => b;\n// npm test\nEND-JS\n";
    expect(stripHeredocs(heredocCmd)).not.toContain('npm test');
    const heredocAnalysis = analyzeShellCommand(heredocCmd);
    expect(heredocAnalysis.isWrite).toBe(true);
    expect(heredocAnalysis.writtenPaths).toEqual(['src/query.js']);
  });

  it('keeps read paths, quoted redirects, and parent traversals cleanly classified in writtenPaths', () => {
    const append = analyzeShellCommand('echo "before:foo" >> .openspec-lifecycle.log');
    expect(append.isWrite).toBe(true);
    expect(append.writtenPaths).toContain('.openspec-lifecycle.log');

    const skillRead = analyzeShellCommand('cat .agents/skills/openspec-apply-change/SKILL.md');
    expect(skillRead.isWrite).toBe(false);
    expect(skillRead.writtenPaths).toEqual([]);
    expect(skillRead.skillName).toBe('openspec-apply-change');

    // Read source copied into a planning file must NOT appear in writtenPaths
    const copyRead = analyzeShellCommand('cat src/query.js > openspec/query-copy.txt');
    expect(copyRead.isWrite).toBe(true);
    expect(copyRead.writtenPaths).toEqual(['openspec/query-copy.txt']);
    expect(copyRead.writtenPaths).not.toContain('src/query.js');
    expect(copyRead.filePaths).toContain('src/query.js');

    // Quoted `>` inside printf must NOT count as a write redirect
    const quotedGt = analyzeShellCommand("printf '%s\\n' 'note > src/query.js'");
    expect(quotedGt.isWrite).toBe(false);
    expect(quotedGt.writtenPaths).toEqual([]);

    // Parent traversal normalized even without preceding `cd`
    expect(analyzeShellCommand('touch openspec/../src/query.js').writtenPaths).toEqual([
      'src/query.js',
    ]);
    expect(analyzeShellCommand('touch src/../openspec/note.md').writtenPaths).toEqual([
      'openspec/note.md',
    ]);

    // `/tmp` redirects must not count as workspace writes
    const tmpRedirect = analyzeShellCommand(
      'openspec instructions apply --change foo --json > /tmp/out.json\ncat /tmp/out.json'
    );
    expect(tmpRedirect.isWrite).toBe(false);
    expect(tmpRedirect.writtenPaths).toEqual([]);

    // In-command `cd` resolves planning-artifact writes under `openspec/`
    const cdWrite = analyzeShellCommand(
      "cd openspec/changes/add-overdue-filter\ncat > proposal.md <<'EOF'\n# Proposal\nEOF\n"
    );
    expect(cdWrite.writtenPaths).toEqual(['openspec/changes/add-overdue-filter/proposal.md']);
  });

  it('normalizes Claude stream-json traces and excludes failed Edit calls from usage.fileEdits', () => {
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
              input: { file_path: '/private/tmp/ws/src/query.js', new_string: 'export function filterByTags() {}' },
            },
            {
              type: 'tool_use',
              id: 't4',
              name: 'Edit',
              input: { file_path: '/tmp/ws/src/broken.js', new_string: 'nope' },
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 't3', content: 'ok', is_error: false },
            { type: 'tool_result', tool_use_id: 't4', content: 'file not found', is_error: true },
          ],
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
    expect(parsed.usage.toolCalls).toBe(4);
    expect(parsed.usage.bashCalls).toBe(1);
    // Only the successful Edit counts (failed Edit t4 undone)
    expect(parsed.usage.fileEdits).toBe(1);
    expect(parsed.usage.totalTokens).toBe(2900);
    expect(parsed.usage.costUsd).toBe(0.045);

    const okEdit = parsed.events.find((e) => e.toolUseId === 't3');
    // `/private/tmp/ws/...` alias normalized to `src/query.js`
    expect(okEdit?.writtenPaths).toEqual(['src/query.js']);
    const failedEdit = parsed.events.find((e) => e.toolUseId === 't4');
    expect(failedEdit?.isWrite).toBe(false);
    expect(failedEdit?.writtenPaths).toEqual([]);
  });

  it('normalizes Codex traces with Windows backslash paths, /private alias paths, and failed patches', () => {
    const posixRaw = [
      JSON.stringify({ type: 'thread.started', thread_id: 'th-1' }),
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
          status: 'completed',
          changes: [{ path: '/private/tmp/ws/src/query.js', kind: 'update' }],
        },
      }),
      JSON.stringify({
        type: 'item.completed',
        item: {
          id: 'i3',
          type: 'file_change',
          status: 'failed',
          changes: [{ path: '/tmp/ws/src/unapplied.js', kind: 'update' }],
        },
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

    const parsedPosix = parseCodexTrace(posixRaw, 3100, '/tmp/ws');
    expect(parsedPosix.events[0].skillName).toBe('openspec-apply-change');
    expect(parsedPosix.events[1].isWrite).toBe(true);
    expect(parsedPosix.events[1].writtenPaths).toEqual(['src/query.js']);
    expect(parsedPosix.events[2].isWrite).toBe(false);
    expect(parsedPosix.events[2].writtenPaths).toEqual([]);
    expect(parsedPosix.usage.fileEdits).toBe(1);

    // Windows path separator regression
    const winRaw = JSON.stringify({
      type: 'item.completed',
      item: {
        id: 'w1',
        type: 'file_change',
        status: 'completed',
        changes: [{ path: 'C:\\Users\\dev\\ws\\src\\query.js', kind: 'update' }],
      },
    });
    const parsedWin = parseCodexTrace(winRaw, 500, 'C:\\Users\\dev\\ws');
    expect(parsedWin.events[0].writtenPaths).toEqual(['src/query.js']);
  });

  it('persists Claude Bash cwd across consecutive Bash calls and scopes script heredoc writes', () => {
    const raw = [
      JSON.stringify({
        type: 'system',
        subtype: 'init',
        session_id: 's-cwd',
        model: 'claude-sonnet-5-5',
        cwd: '/tmp/ws',
        skills: ['openspec-propose'],
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'b1',
              name: 'Bash',
              input: { command: 'cd openspec/changes/add-overdue-filter && ls' },
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: 'b1', is_error: false, content: '' }],
        },
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'b2',
              name: 'Bash',
              input: {
                command: "cat > proposal.md <<'EOF'\n## Why\nAdd overdue filter\nEOF",
              },
            },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: 'b2', is_error: false, content: '' }],
        },
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'b3',
              name: 'Bash',
              input: {
                command: [
                  'cd /tmp/ws',
                  "python3 - <<'EOF'",
                  "p='README.md'",
                  "open(p,'w').write('ok')",
                  'EOF',
                  "cat > test/query.test.js <<'EOF'",
                  "const open = (d) => ({ dueDate: d });",
                  "open('2026-11-17');",
                  'EOF',
                ].join('\n'),
              },
            },
          ],
        },
      }),
    ].join('\n');

    const parsed = parseClaudeTrace(raw, 1000, '/tmp/ws');
    const b2 = parsed.events.find((e) => e.toolUseId === 'b2');
    expect(b2?.writtenPaths).toEqual(['openspec/changes/add-overdue-filter/proposal.md']);

    const b3 = parsed.events.find((e) => e.toolUseId === 'b3');
    expect(b3?.writtenPaths).toContain('README.md');
    expect(b3?.writtenPaths).toContain('test/query.test.js');
    expect(b3?.writtenPaths).not.toContain('2026-11-17');
  });

  it('handles quoted heredocs, >| noclobber redirects, absolute paths after cd, null JSON lines, and unconfirmed cd', () => {
    // 1. Quoted `<<EOF` and here-string `<<<EOF` must not swallow the next line's `openspec new change`
    const quotedHeredocCmd = "printf '%s\\n' '<<EOF'\nopenspec new change add-overdue-filter";
    expect(extractOpenspecSubcommands(quotedHeredocCmd)).toEqual(['new change']);
    const hereStringCmd = 'cat <<<EOF\nopenspec new change add-overdue-filter';
    expect(extractOpenspecSubcommands(hereStringCmd)).toEqual(['new change']);

    // 2. `>|` noclobber redirect is kept in one segment and records write target
    const noclobber = analyzeShellCommand('printf x >| src/query.js', '/tmp/ws');
    expect(noclobber.writtenPaths).toEqual(['src/query.js']);
    expect(noclobber.segments).toHaveLength(1);

    // 3. Absolute workspace path after `cd openspec` is NOT rebased under `openspec/`,
    //    and absolute `cd` target replaces currentSubdir rather than joining onto it
    const absAfterCd = analyzeShellCommand('cd openspec; touch /tmp/ws/src/query.js', '/tmp/ws');
    expect(absAfterCd.writtenPaths).toEqual(['src/query.js']);
    const absCdReplace = analyzeShellCommand(
      'cd openspec/changes && cd /tmp/ws/openspec && cd .. && touch note.md',
      '/tmp/ws'
    );
    expect(absCdReplace.writtenPaths).toEqual(['note.md']);

    // 4. Null JSON lines increment parseErrors without throwing; unconfirmed `cd missing; touch note.md`
    //    does NOT persist `openspec/missing` onto later `cd ..; touch query.js`.
    const raw = [
      'null',
      '123',
      JSON.stringify({
        type: 'system',
        subtype: 'init',
        session_id: 's-unc',
        model: 'claude-sonnet-5-5',
        cwd: '/tmp/ws',
        skills: [],
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'cd openspec' } }],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'c1', is_error: false, content: '' }] },
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', id: 'c2', name: 'Bash', input: { command: 'cd missing; touch note.md' } },
          ],
        },
      }),
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'c2', is_error: false, content: '' }] },
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', id: 'c3', name: 'Bash', input: { command: 'cd ..; touch query.js' } },
          ],
        },
      }),
    ].join('\n');

    const parsedClaude = parseClaudeTrace(raw, 500, '/tmp/ws');
    expect(parsedClaude.parseErrors).toBe(2);
    expect(parsedClaude.skillInventoryReported).toBe(true);
    const c3 = parsedClaude.events.find((e) => e.toolUseId === 'c3');
    expect(c3?.cwdUncertain).toBe(true);
    expect(c3?.writtenPaths).toEqual(['query.js']);

    const parsedCodex = parseCodexTrace('null\n[]\n', 100, '/tmp/ws');
    expect(parsedCodex.parseErrors).toBe(2);
    expect(parsedCodex.skillInventoryReported).toBe(false);

    // 5. Shell variable expansion respects single quotes, expands at assignment time, and ignores skipped `&&` assignments
    const singleQuotedVar = analyzeShellCommand("p=openspec/note.md; touch '$p'; rm '$p'", '/tmp/ws');
    expect(singleQuotedVar.writtenPaths).toEqual(['$p']);

    const assignTimeExpand = analyzeShellCommand(
      'base=openspec/note.md; target=$base; base=src/query.js; touch "$target"',
      '/tmp/ws'
    );
    expect(assignTimeExpand.writtenPaths).toEqual(['openspec/note.md']);

    const skippedAssign = analyzeShellCommand(
      'p=src/query.js; false && p=openspec/note.md; touch "$p"',
      '/tmp/ws'
    );
    expect(skippedAssign.writtenPaths).toEqual(['src/query.js']);

    // 6. Relative `cd ..` cannot recover an uncertain cwd; only an absolute `cd /tmp/ws` restores certainty
    const recoveryRaw = [
      JSON.stringify({ type: 'system', subtype: 'init', cwd: '/tmp/ws', skills: [] }),
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'r1', name: 'Bash', input: { command: 'cd missing; true' } }] },
      }),
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'r1', is_error: false, content: '' }] },
      }),
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'r2', name: 'Bash', input: { command: 'cd ..' } }] },
      }),
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'r2', is_error: false, content: '' }] },
      }),
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'r3', name: 'Bash', input: { command: 'touch note.md' } }] },
      }),
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'r3', is_error: false, content: '' }] },
      }),
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'r4', name: 'Bash', input: { command: 'cd /tmp/ws' } }] },
      }),
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'r4', is_error: false, content: '' }] },
      }),
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'r5', name: 'Bash', input: { command: 'touch src/real.js' } }] },
      }),
    ].join('\n');
    const recovery = parseClaudeTrace(recoveryRaw, 100, '/tmp/ws');
    expect(recovery.events.find((e) => e.toolUseId === 'r3')?.cwdUncertain).toBe(true);
    expect(recovery.events.find((e) => e.toolUseId === 'r5')?.cwdUncertain).toBeUndefined();
  });
});
