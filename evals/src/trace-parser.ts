import * as path from 'node:path';
import type { AgentName, NormalizedEvent, ParsedTrace, UsageMetrics } from './types.ts';

function toPosixRelative(rawPath: string, cwd?: string | null): string {
  let normalized = rawPath.replace(/\\/g, '/').trim();
  if (cwd) {
    const cleanCwd = cwd.replace(/\\/g, '/').replace(/\/+$/, '');
    if (normalized.startsWith(`${cleanCwd}/`)) {
      normalized = normalized.slice(cleanCwd.length + 1);
    } else if (normalized.startsWith(`/private${cleanCwd}/`)) {
      normalized = normalized.slice(`/private${cleanCwd}/`.length);
    } else if (cleanCwd.startsWith('/private') && normalized.startsWith(`${cleanCwd.slice('/private'.length)}/`)) {
      normalized = normalized.slice(`${cleanCwd.slice('/private'.length)}/`.length);
    }
  }
  normalized = normalized.replace(/^\.\//, '');
  return normalized;
}

function unquoteShellArg(arg: string): string {
  let out = '';
  let i = 0;
  while (i < arg.length) {
    const ch = arg[i];
    if (ch === "'") {
      i++;
      while (i < arg.length && arg[i] !== "'") {
        out += arg[i++];
      }
      if (arg[i] === "'") i++;
    } else if (ch === '"') {
      i++;
      while (i < arg.length && arg[i] !== '"') {
        if (
          arg[i] === '\\' &&
          i + 1 < arg.length &&
          ['"', '\\', '$', '`', '\n'].includes(arg[i + 1])
        ) {
          out += arg[i + 1];
          i += 2;
        } else {
          out += arg[i++];
        }
      }
      if (arg[i] === '"') i++;
    } else if (ch === '\\' && i + 1 < arg.length) {
      out += arg[i + 1];
      i += 2;
    } else {
      out += arg[i++];
    }
  }
  return out;
}

/**
 * Unwrap common login-shell wrappers like `/bin/zsh -lc "..."` or `/bin/bash -lc '...'`
 * (including concatenated `"..."'...'` shell quoting emitted by Codex) so command-segment
 * parsing inspects the inner script directly.
 */
export function unwrapShellWrapper(command: string): string {
  const trimmed = command.trim();
  const match = trimmed.match(/^(?:\/(?:usr\/)?bin\/)?(?:z|ba|da)?sh\s+-[a-zA-Z]*c\s+([\s\S]+)$/);
  if (!match) return command;
  const inner = match[1].trim();
  if (inner.startsWith('"') || inner.startsWith("'")) {
    return unquoteShellArg(inner);
  }
  return inner;
}

/**
 * Strip heredoc bodies (`<<'EOF' ... EOF`, `<<'END-JS' ... END-JS`, `<<-EOF ... EOF`)
 * from a shell command while preserving header lines (e.g. `cat > src/file.js <<'END-JS'`).
 */
export function stripHeredocs(command: string): string {
  const unwrapped = unwrapShellWrapper(command);
  const lines = unwrapped.split(/\r?\n/);
  const out: string[] = [];
  let activeDelimiter: string | null = null;
  let stripTabs = false;

  for (const line of lines) {
    if (activeDelimiter !== null) {
      const candidate = stripTabs ? line.replace(/^\t+/, '') : line;
      if (candidate.trim() === activeDelimiter) {
        activeDelimiter = null;
        stripTabs = false;
      }
      continue;
    }
    out.push(line);
    const heredocMatch = line.match(
      /<<(-?)\s*(?:'([^']+)'|"([^"]+)"|\\?([^\s;|&<>()]+))/
    );
    if (heredocMatch) {
      stripTabs = heredocMatch[1] === '-';
      activeDelimiter = heredocMatch[2] ?? heredocMatch[3] ?? heredocMatch[4] ?? null;
    }
  }
  return out.join('\n');
}

/**
 * Split a heredoc-stripped shell string into executable command segments on
 * unquoted `\n`, `;`, `&&`, `||`, and `|`.
 */
export function splitShellSegments(shellScript: string): string[] {
  const segments: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  let escaped = false;

  for (let i = 0; i < shellScript.length; i++) {
    const ch = shellScript[i];
    const next = shellScript[i + 1];

    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      current += ch;
      escaped = true;
      continue;
    }
    if (quote !== null) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }

    if (ch === '\n' || ch === '\r' || ch === ';') {
      if (current.trim()) segments.push(current.trim());
      current = '';
      continue;
    }
    if ((ch === '&' && next === '&') || (ch === '|' && next === '|')) {
      if (current.trim()) segments.push(current.trim());
      current = '';
      i++;
      continue;
    }
    if (ch === '|') {
      if (current.trim()) segments.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }

  if (current.trim()) segments.push(current.trim());
  return segments;
}

/**
 * Detect actual `openspec <subcommand>` invocations at executable command positions
 * (ignoring mentions inside heredocs or quoted `echo`/`printf` arguments).
 */
export function extractOpenspecSubcommands(command: string): string[] {
  const results: string[] = [];
  const segments = splitShellSegments(stripHeredocs(command));

  for (const seg of segments) {
    // Strip leading env assignments (`FOO=bar`), `env`, `command`, `npx`, `pnpm exec`, `node bin/openspec.js`
    const normalized = seg
      .replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|\S+)\s+)*/g, '')
      .replace(/^(?:env|command|exec)\s+/, '')
      .trim();

    const match = normalized.match(
      /^(?:openspec|(?:node\s+\S*openspec\.js))\s+([a-z][a-z-]*)(?:\s+([a-z][a-z-]*))?/i
    );
    if (!match) continue;

    const first = match[1].toLowerCase();
    const second = match[2]?.toLowerCase();
    if (
      second &&
      ['instructions', 'lifecycle', 'new', 'store', 'config', 'schema'].includes(first)
    ) {
      results.push(`${first} ${second}`);
    } else {
      results.push(first);
    }
  }
  return results;
}

function isWorkspaceRelativeTarget(rel: string): boolean {
  return Boolean(rel) && !rel.startsWith('/') && !/^[A-Za-z]:\//.test(rel) && !/[()\s]/.test(rel);
}

/**
 * Analyze a shell command, keeping actual write destinations (`writtenPaths`)
 * strictly separate from read-only referenced paths (`filePaths`).
 */
export function analyzeShellCommand(command: string, cwd?: string | null): {
  isWrite: boolean;
  filePaths: string[];
  writtenPaths: string[];
  skillName?: string;
} {
  const shellOnly = stripHeredocs(command);
  const segments = splitShellSegments(shellOnly);
  const allPaths = new Set<string>();
  const written = new Set<string>();
  let isWrite = false;
  let currentSubdir = '';

  const resolveRelativeToSubdir = (rel: string): string => {
    if (!currentSubdir || rel.startsWith('/') || /^[A-Za-z]:\//.test(rel)) return rel;
    const joined = path.posix.normalize(path.posix.join(currentSubdir, rel));
    return joined === '.' ? '' : joined.replace(/^\.\//, '');
  };

  const recordWriteTarget = (raw: string, useSubdir = true): void => {
    const cleaned = raw.replace(/^['"]|['"]$/g, '');
    let rel = toPosixRelative(cleaned, cwd);
    if (!rel || rel.startsWith('/dev/') || rel.startsWith('&')) return;
    if (useSubdir) rel = resolveRelativeToSubdir(rel);
    allPaths.add(rel);
    if (isWorkspaceRelativeTarget(rel)) {
      isWrite = true;
      written.add(rel);
    }
  };

  for (const seg of segments) {
    // Track in-command `cd <dir>` so `cd openspec/changes/foo; cat > proposal.md` resolves accurately
    const cdMatch = seg.match(/^\s*cd\s+(['"]?)([^\s'"|&;]+)\1\s*$/);
    if (cdMatch) {
      const target = toPosixRelative(cdMatch[2], cwd);
      if (target.startsWith('/')) {
        currentSubdir = '';
      } else {
        const next = path.posix.normalize(path.posix.join(currentSubdir, target));
        currentSubdir = next === '.' || next.startsWith('..') ? '' : next;
      }
      continue;
    }

    // 1. Redirection targets (`> file`, `>> file`, `>| file`), avoiding `=>` and `>=`
    const redirectRegex = /(?:^|[\s;|&])(?<![=])(?:1?>>?\|?)\s*(['"]?)([^\s'"|&;()]+)\1/g;
    for (const m of seg.matchAll(redirectRegex)) {
      recordWriteTarget(m[2]);
    }

    // 2. `tee [-a] file...`
    const teeMatch = seg.match(/^\s*tee\s+(.*)$/);
    if (teeMatch) {
      for (const tok of teeMatch[1].split(/\s+/)) {
        if (tok && !tok.startsWith('-')) recordWriteTarget(tok);
      }
    }

    // 3. `sed -i ... <files>` (last non-flag tokens after expression)
    if (/^\s*sed\b/.test(seg) && /\s-i(?:\b|\s|''|"")/.test(seg)) {
      isWrite = true;
      const pathMatches = seg.match(/(?:\.openspec-lifecycle\.log|(?:src|test|openspec)\/[A-Za-z0-9._/-]+)/g);
      if (pathMatches) {
        for (const p of pathMatches) recordWriteTarget(p);
      }
    }

    // 4. `touch <files>` / `rm [-rf] <files>`
    const touchOrRm = seg.match(/^\s*(?:touch|rm)\s+(.*)$/);
    if (touchOrRm) {
      for (const tok of touchOrRm[1].split(/\s+/)) {
        if (tok && !tok.startsWith('-')) recordWriteTarget(tok);
      }
    }

    // 5. `mv` / `cp`: destination is the last non-flag argument
    const mvOrCp = seg.match(/^\s*(?:mv|cp)\s+(.*)$/);
    if (mvOrCp) {
      const args = mvOrCp[1].split(/\s+/).filter((t) => t && !t.startsWith('-'));
      if (args.length >= 2) {
        if (/^\s*mv\b/.test(seg)) {
          // Moving removes source and creates destination
          for (const a of args) recordWriteTarget(a);
        } else {
          recordWriteTarget(args[args.length - 1]);
        }
      }
    }

    // 6. `apply_patch`
    if (/^\s*apply_patch\b/.test(seg)) {
      isWrite = true;
    }
  }

  // 7. Inline `node` / `python` scripts performing writes (check full command because script body can be in a heredoc)
  if (/(?:writeFileSync|appendFileSync|writeFile|write_text\(|open\([^)]*['"][wa])/.test(command)) {
    const scriptWriteTargets = new Set<string>();
    const openOrWriteRegex =
      /(?:(?:writeFileSync|appendFileSync|writeFile|open|Path)\(\s*['"]([^'"]+)['"])/g;
    for (const m of command.matchAll(openOrWriteRegex)) {
      scriptWriteTargets.add(m[1]);
    }
    const assignPathRegex =
      /(?:^|\n)\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*['"]((?:\.openspec-lifecycle\.log|(?:src|test|openspec)\/[A-Za-z0-9._/-]+))['"]/g;
    for (const m of command.matchAll(assignPathRegex)) {
      scriptWriteTargets.add(m[1]);
    }
    for (const target of scriptWriteTargets) {
      // Inline scripts run after any preceding `cd` in the command
      recordWriteTarget(target, !target.startsWith('src/') && !target.startsWith('test/') && !target.startsWith('openspec/'));
    }
    if (scriptWriteTargets.size === 0) {
      isWrite = true;
    }
  }

  // Extract read/referenced relative repo paths on shell command lines (into `allPaths` ONLY, not `written`)
  const pathTokenRegex = /(?:\.openspec-lifecycle\.log|(?:src|test|openspec|\.claude|\.agents)\/[A-Za-z0-9._/-]+)/g;
  for (const m of shellOnly.matchAll(pathTokenRegex)) {
    allPaths.add(toPosixRelative(m[0], cwd));
  }

  // Detect reading a SKILL.md via shell (common in Codex)
  let skillName: string | undefined;
  const skillPathMatch =
    shellOnly.match(/(?:\.agents|\.claude|skills)\/skills\/([a-z0-9-]+)\/SKILL\.md/i) ??
    shellOnly.match(/skills\/([a-z0-9-]+)\/SKILL\.md/i);
  if (skillPathMatch) {
    skillName = skillPathMatch[1];
  }

  return {
    isWrite,
    filePaths: [...allPaths],
    writtenPaths: [...written],
    skillName,
  };
}

function createEmptyUsage(durationMs: number): UsageMetrics {
  return {
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheCreationTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    costUsd: null,
    numTurns: 0,
    toolCalls: 0,
    bashCalls: 0,
    fileEdits: 0,
    durationMs,
  };
}

/**
 * Parse a Claude Code `--output-format stream-json --verbose` JSONL trace.
 */
export function parseClaudeTrace(
  rawJsonl: string,
  fallbackDurationMs = 0,
  fallbackCwd?: string | null
): ParsedTrace {
  const events: NormalizedEvent[] = [];
  const usage = createEmptyUsage(fallbackDurationMs);
  let model: string | null = null;
  let sessionId: string | null = null;
  let cwd: string | null = fallbackCwd ?? null;
  let availableSkills: string[] = [];
  let finalResponse = '';
  let parseErrors = 0;

  const toolCallsById = new Map<string, NormalizedEvent>();

  for (const line of rawJsonl.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj: Record<string, any>;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      parseErrors++;
      continue;
    }

    if (obj.type === 'system' && obj.subtype === 'init') {
      if (typeof obj.model === 'string') model = obj.model;
      if (typeof obj.session_id === 'string') sessionId = obj.session_id;
      if (typeof obj.cwd === 'string') cwd = obj.cwd;
      if (Array.isArray(obj.skills)) {
        availableSkills = obj.skills.filter((s: unknown): s is string => typeof s === 'string');
      }
      continue;
    }

    if (obj.type === 'assistant' && obj.message && Array.isArray(obj.message.content)) {
      if (!model && typeof obj.message.model === 'string') {
        model = obj.message.model;
      }
      for (const block of obj.message.content) {
        if (block.type === 'text' && typeof block.text === 'string') {
          events.push({
            index: events.length,
            kind: 'assistant_message',
            filePaths: [],
            writtenPaths: [],
            isWrite: false,
            text: block.text,
            openspecSubcommands: [],
          });
          finalResponse = block.text;
        } else if (block.type === 'tool_use') {
          const toolName = String(block.name ?? 'unknown');
          const input = (block.input ?? {}) as Record<string, any>;
          const toolUseId = typeof block.id === 'string' ? block.id : undefined;

          usage.toolCalls++;
          let command: string | undefined;
          let filePaths: string[] = [];
          let writtenPaths: string[] = [];
          let isWrite = false;
          let skillName: string | undefined;
          let openspecSubcommands: string[] = [];

          if (toolName === 'Bash') {
            usage.bashCalls++;
            command = typeof input.command === 'string' ? input.command : '';
            const analysis = analyzeShellCommand(command, cwd);
            isWrite = analysis.isWrite;
            filePaths = analysis.filePaths;
            writtenPaths = analysis.writtenPaths;
            skillName = analysis.skillName;
            openspecSubcommands = extractOpenspecSubcommands(command);
            if (isWrite && writtenPaths.length > 0) {
              usage.fileEdits++;
            }
          } else if (toolName === 'Edit' || toolName === 'Write' || toolName === 'NotebookEdit') {
            isWrite = true;
            usage.fileEdits++;
            const fp = input.file_path ?? input.notebook_path ?? input.path;
            if (typeof fp === 'string') {
              const rel = toPosixRelative(fp, cwd);
              filePaths = [rel];
              if (isWorkspaceRelativeTarget(rel)) {
                writtenPaths = [rel];
              }
            }
          } else if (toolName === 'Read') {
            const fp = input.file_path ?? input.path;
            if (typeof fp === 'string') {
              const rel = toPosixRelative(fp, cwd);
              filePaths = [rel];
              const m = rel.match(/skills\/([a-z0-9-]+)\/SKILL\.md$/i);
              if (m) skillName = m[1];
            }
          } else if (toolName === 'Skill') {
            const sk = input.skill ?? input.name;
            if (typeof sk === 'string') {
              skillName = sk.replace(/^\/+/, '');
            }
          }

          let writeSnippet: string | undefined;
          if (toolName === 'Edit' && typeof input.new_string === 'string') {
            writeSnippet = input.new_string.slice(0, 2000);
          } else if (toolName === 'Write' && typeof input.content === 'string') {
            writeSnippet = input.content.slice(0, 2000);
          }

          const ev: NormalizedEvent = {
            index: events.length,
            kind: 'tool_call',
            toolName,
            toolUseId,
            command,
            filePaths,
            writtenPaths,
            isWrite,
            text: writeSnippet,
            skillName,
            openspecSubcommands,
          };
          events.push(ev);
          if (toolUseId) toolCallsById.set(toolUseId, ev);
        }
      }
      continue;
    }

    if (obj.type === 'user' && obj.message && Array.isArray(obj.message.content)) {
      for (const block of obj.message.content) {
        if (block.type === 'tool_result') {
          const toolUseId = typeof block.tool_use_id === 'string' ? block.tool_use_id : undefined;
          const isError = Boolean(block.is_error);
          const contentText = typeof block.content === 'string'
            ? block.content
            : Array.isArray(block.content)
              ? block.content.map((c: any) => (typeof c?.text === 'string' ? c.text : '')).join('\n')
              : '';
          const parentCall = toolUseId ? toolCallsById.get(toolUseId) : undefined;
          if (parentCall) {
            parentCall.isError = isError;
            parentCall.exitCode = isError ? 1 : 0;
            // Failed Edit/Write calls did not modify the file
            if (
              isError &&
              (parentCall.toolName === 'Edit' ||
                parentCall.toolName === 'Write' ||
                parentCall.toolName === 'NotebookEdit')
            ) {
              parentCall.isWrite = false;
              parentCall.writtenPaths = [];
            }
          }
          events.push({
            index: events.length,
            kind: 'tool_result',
            toolName: parentCall?.toolName,
            toolUseId,
            filePaths: [],
            writtenPaths: [],
            isWrite: false,
            text: contentText.slice(0, 4000),
            isError,
            exitCode: isError ? 1 : 0,
            openspecSubcommands: [],
          });
        }
      }
      continue;
    }

    if (obj.type === 'result') {
      if (typeof obj.result === 'string' && obj.result.length > 0) {
        finalResponse = obj.result;
      }
      if (typeof obj.duration_ms === 'number') {
        usage.durationMs = obj.duration_ms;
      }
      if (typeof obj.num_turns === 'number') {
        usage.numTurns = obj.num_turns;
      }
      if (typeof obj.total_cost_usd === 'number') {
        usage.costUsd = obj.total_cost_usd;
      }
      if (obj.usage && typeof obj.usage === 'object') {
        usage.inputTokens = Number(obj.usage.input_tokens ?? 0);
        usage.cachedInputTokens = Number(obj.usage.cache_read_input_tokens ?? 0);
        usage.cacheCreationTokens = Number(obj.usage.cache_creation_input_tokens ?? 0);
        usage.outputTokens = Number(obj.usage.output_tokens ?? 0);
        usage.reasoningTokens = Number(obj.usage.output_tokens_details?.thinking_tokens ?? 0);
        usage.totalTokens =
          usage.inputTokens + usage.cachedInputTokens + usage.cacheCreationTokens + usage.outputTokens;
      }
      if (!model && obj.modelUsage && typeof obj.modelUsage === 'object') {
        const models = Object.keys(obj.modelUsage);
        if (models.length > 0) model = models[0];
      }
    }
  }

  return {
    agent: 'claude',
    model,
    sessionId,
    availableSkills,
    events,
    usage,
    finalResponse,
    parseErrors,
  };
}

/**
 * Parse a Codex `codex exec --json` JSONL trace.
 */
export function parseCodexTrace(rawJsonl: string, fallbackDurationMs = 0, cwd?: string | null): ParsedTrace {
  const events: NormalizedEvent[] = [];
  const usage = createEmptyUsage(fallbackDurationMs);
  let model: string | null = null;
  let sessionId: string | null = null;
  let finalResponse = '';
  let parseErrors = 0;

  for (const line of rawJsonl.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let obj: Record<string, any>;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      parseErrors++;
      continue;
    }

    if (obj.type === 'thread.started') {
      if (typeof obj.thread_id === 'string') sessionId = obj.thread_id;
      if (typeof obj.model === 'string') model = obj.model;
      continue;
    }

    if (obj.type === 'turn.completed') {
      usage.numTurns++;
      if (obj.usage && typeof obj.usage === 'object') {
        usage.inputTokens += Number(obj.usage.input_tokens ?? 0);
        usage.cachedInputTokens += Number(obj.usage.cached_input_tokens ?? 0);
        usage.cacheCreationTokens += Number(obj.usage.cache_write_input_tokens ?? 0);
        usage.outputTokens += Number(obj.usage.output_tokens ?? 0);
        usage.reasoningTokens += Number(obj.usage.reasoning_output_tokens ?? 0);
        // In Codex usage, `cached_input_tokens` is a subset of `input_tokens`.
        usage.totalTokens = usage.inputTokens + usage.outputTokens;
      }
      continue;
    }

    if (obj.type === 'item.completed' && obj.item && typeof obj.item === 'object') {
      const item = obj.item as Record<string, any>;
      const itemType = String(item.type ?? '');

      if (itemType === 'agent_message' && typeof item.text === 'string') {
        events.push({
          index: events.length,
          kind: 'assistant_message',
          filePaths: [],
          writtenPaths: [],
          isWrite: false,
          text: item.text,
          openspecSubcommands: [],
        });
        finalResponse = item.text;
        continue;
      }

      if (itemType === 'command_execution') {
        const command = typeof item.command === 'string' ? item.command : '';
        const output = typeof item.aggregated_output === 'string' ? item.aggregated_output : '';
        const exitCode = typeof item.exit_code === 'number' ? item.exit_code : null;
        const isError = exitCode !== null && exitCode !== 0;
        const analysis = analyzeShellCommand(command, cwd);
        const openspecSubcommands = extractOpenspecSubcommands(command);

        usage.toolCalls++;
        usage.bashCalls++;
        if (analysis.isWrite && analysis.writtenPaths.length > 0) {
          usage.fileEdits++;
        }

        events.push({
          index: events.length,
          kind: 'tool_call',
          toolName: 'command_execution',
          toolUseId: typeof item.id === 'string' ? item.id : undefined,
          command,
          filePaths: analysis.filePaths,
          writtenPaths: analysis.writtenPaths,
          isWrite: analysis.isWrite,
          text: output.slice(0, 4000),
          exitCode,
          isError,
          skillName: analysis.skillName,
          openspecSubcommands,
        });
        continue;
      }

      if (itemType === 'file_change') {
        const changes = Array.isArray(item.changes) ? item.changes : [];
        const filePaths = changes
          .map((c: any) => (typeof c?.path === 'string' ? toPosixRelative(c.path, cwd) : null))
          .filter((p: string | null): p is string => Boolean(p));

        const status = typeof item.status === 'string' ? item.status.toLowerCase() : 'completed';
        const patchSucceeded = status === 'completed' || status === 'success';
        const writtenPaths = patchSucceeded ? filePaths.filter(isWorkspaceRelativeTarget) : [];

        usage.toolCalls++;
        if (patchSucceeded && writtenPaths.length > 0) {
          usage.fileEdits += writtenPaths.length;
        }

        events.push({
          index: events.length,
          kind: 'tool_call',
          toolName: 'file_change',
          toolUseId: typeof item.id === 'string' ? item.id : undefined,
          filePaths,
          writtenPaths,
          isWrite: patchSucceeded && writtenPaths.length > 0,
          exitCode: patchSucceeded ? 0 : 1,
          isError: !patchSucceeded,
          openspecSubcommands: [],
        });
        continue;
      }

      if (itemType.endsWith('_call') || itemType === 'tool_call') {
        usage.toolCalls++;
        events.push({
          index: events.length,
          kind: 'tool_call',
          toolName: itemType,
          toolUseId: typeof item.id === 'string' ? item.id : undefined,
          filePaths: [],
          writtenPaths: [],
          isWrite: false,
          openspecSubcommands: [],
        });
      }
    }
  }

  return {
    agent: 'codex',
    model,
    sessionId,
    availableSkills: [],
    events,
    usage,
    finalResponse,
    parseErrors,
  };
}

export function parseTrace(
  agent: AgentName,
  rawJsonl: string,
  fallbackDurationMs = 0,
  cwd?: string | null
): ParsedTrace {
  return agent === 'claude'
    ? parseClaudeTrace(rawJsonl, fallbackDurationMs, cwd)
    : parseCodexTrace(rawJsonl, fallbackDurationMs, cwd);
}
