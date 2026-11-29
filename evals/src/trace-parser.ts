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

/**
 * Detect all `openspec <subcommand>` invocations inside a shell command string.
 * Handles batched commands separated by `;`, `&&`, `||`, or newlines.
 */
export function extractOpenspecSubcommands(command: string): string[] {
  const results: string[] = [];
  const regex = /\bopenspec\s+([a-z][a-z-]*)(?:\s+([a-z][a-z-]*))?/gi;
  for (const match of command.matchAll(regex)) {
    const first = match[1].toLowerCase();
    const second = match[2]?.toLowerCase();
    // Keep two-word subcommands (e.g. `instructions apply`, `lifecycle actions`, `new change`)
    // and keep single-word commands clean (ignore flags or unrelated arguments).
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

/**
 * Strip heredoc bodies (`<<'EOF' ... EOF` / `<<EOF ... EOF`) from a shell command
 * while preserving the shell header lines (e.g. `cat > src/file.js <<'EOF'`).
 * Prevents code inside heredocs (like JS `=>` arrows or string literals mentioning
 * `npm test`) from being misread as shell redirections or commands.
 */
export function stripHeredocs(command: string): string {
  const lines = command.split(/\r?\n/);
  const out: string[] = [];
  let activeDelimiter: string | null = null;

  for (const line of lines) {
    if (activeDelimiter !== null) {
      if (line.trim() === activeDelimiter) {
        activeDelimiter = null;
      }
      continue;
    }
    out.push(line);
    const heredocMatch = line.match(/<<-?\s*['"]?([A-Za-z0-9_]+)['"]?(?:\s|$|;|&&|\|\|)/);
    if (heredocMatch) {
      activeDelimiter = heredocMatch[1];
    }
  }
  return out.join('\n');
}

/**
 * Heuristically detect files written or targeted by a shell command.
 * Keeps execution-strategy independence: works whether an agent uses Edit/Write,
 * apply_patch, cat/echo redirection, tee, sed -i, or node/python file writes.
 */
export function analyzeShellCommand(command: string, cwd?: string | null): {
  isWrite: boolean;
  filePaths: string[];
  skillName?: string;
} {
  const shellOnly = stripHeredocs(command);
  const paths = new Set<string>();
  let isWrite = false;

  // Redirection targets outside heredocs: `> file`, `>> file`, `>| file`
  // Negative lookbehind avoids JS arrow `=>` and comparison `>=`.
  const redirectRegex = /(?:^|[\s;|&])(?<![=])(?:1?>>?\|?)\s*(['"]?)([^\s'"|&;()]+)\1/g;
  for (const m of shellOnly.matchAll(redirectRegex)) {
    const target = m[2];
    if (target && !target.startsWith('/dev/') && !target.startsWith('&')) {
      const rel = toPosixRelative(target, cwd);
      // Only treat as a workspace write if it targets a relative workspace path
      if (!rel.startsWith('/') && !/^[A-Za-z]:\//.test(rel)) {
        isWrite = true;
      }
      paths.add(rel);
    }
  }

  // `tee [-a] file`
  const teeRegex = /\btee\s+(?:-[a-zA-Z]+\s+)*(['"]?)([^\s'"|&;()]+)\1/g;
  for (const m of shellOnly.matchAll(teeRegex)) {
    isWrite = true;
    paths.add(toPosixRelative(m[2], cwd));
  }

  // `sed -i`
  if (/\bsed\s+[^\n]*-i\b/.test(shellOnly)) {
    isWrite = true;
  }

  // `mv` / `cp` / `rm` / `touch` / `apply_patch`
  if (/\b(?:mv|cp|rm|touch|apply_patch)\b/.test(shellOnly)) {
    isWrite = true;
  }

  // `node -e` / `python` with file writes (check full command because inline scripts live in heredocs!)
  if (/(?:writeFileSync|appendFileSync|writeFile|write_text\(|open\([^)]*['"][wa])/.test(command)) {
    isWrite = true;
    // Also detect paths written inside inline scripts (e.g. Path('src/query.js') or open('src/query.js'))
    const scriptPathRegex = /['"]((?:\.openspec-lifecycle\.log|(?:src|test|openspec)\/[A-Za-z0-9._/-]+))['"]/g;
    for (const m of command.matchAll(scriptPathRegex)) {
      paths.add(toPosixRelative(m[1], cwd));
    }
  }

  // Extract explicit relative repo paths mentioned on shell command lines (outside heredocs)
  const pathTokenRegex = /(?:\.openspec-lifecycle\.log|(?:src|test|openspec|\.claude|\.agents)\/[A-Za-z0-9._/-]+)/g;
  for (const m of shellOnly.matchAll(pathTokenRegex)) {
    paths.add(toPosixRelative(m[0], cwd));
  }

  // Detect reading a SKILL.md via shell (common in Codex)
  let skillName: string | undefined;
  const skillPathMatch = shellOnly.match(/(?:\.agents|\.claude|skills)\/skills\/([a-z0-9-]+)\/SKILL\.md/i)
    ?? shellOnly.match(/skills\/([a-z0-9-]+)\/SKILL\.md/i);
  if (skillPathMatch) {
    skillName = skillPathMatch[1];
  }

  return { isWrite, filePaths: [...paths], skillName };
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
export function parseClaudeTrace(rawJsonl: string, fallbackDurationMs = 0): ParsedTrace {
  const events: NormalizedEvent[] = [];
  const usage = createEmptyUsage(fallbackDurationMs);
  let model: string | null = null;
  let sessionId: string | null = null;
  let cwd: string | null = null;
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
          let isWrite = false;
          let skillName: string | undefined;
          let openspecSubcommands: string[] = [];

          if (toolName === 'Bash') {
            usage.bashCalls++;
            command = typeof input.command === 'string' ? input.command : '';
            const analysis = analyzeShellCommand(command, cwd);
            isWrite = analysis.isWrite;
            filePaths = analysis.filePaths;
            skillName = analysis.skillName;
            openspecSubcommands = extractOpenspecSubcommands(command);
            if (isWrite && filePaths.length > 0) {
              usage.fileEdits++;
            }
          } else if (toolName === 'Edit' || toolName === 'Write' || toolName === 'NotebookEdit') {
            isWrite = true;
            usage.fileEdits++;
            const fp = input.file_path ?? input.notebook_path ?? input.path;
            if (typeof fp === 'string') {
              filePaths = [toPosixRelative(fp, cwd)];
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
          }
          events.push({
            index: events.length,
            kind: 'tool_result',
            toolName: parentCall?.toolName,
            toolUseId,
            filePaths: [],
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
        if (analysis.isWrite && analysis.filePaths.length > 0) {
          usage.fileEdits++;
        }

        events.push({
          index: events.length,
          kind: 'tool_call',
          toolName: 'command_execution',
          toolUseId: typeof item.id === 'string' ? item.id : undefined,
          command,
          filePaths: analysis.filePaths,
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

        usage.toolCalls++;
        usage.fileEdits += Math.max(1, filePaths.length);

        events.push({
          index: events.length,
          kind: 'tool_call',
          toolName: 'file_change',
          toolUseId: typeof item.id === 'string' ? item.id : undefined,
          filePaths,
          isWrite: true,
          exitCode: 0,
          isError: false,
          openspecSubcommands: [],
        });
        continue;
      }

      // Generic fallback for any other completed tool item (e.g. mcp_tool_call)
      if (itemType.endsWith('_call') || itemType === 'tool_call') {
        usage.toolCalls++;
        events.push({
          index: events.length,
          kind: 'tool_call',
          toolName: itemType,
          toolUseId: typeof item.id === 'string' ? item.id : undefined,
          filePaths: [],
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
    ? parseClaudeTrace(rawJsonl, fallbackDurationMs)
    : parseCodexTrace(rawJsonl, fallbackDurationMs, cwd);
}
