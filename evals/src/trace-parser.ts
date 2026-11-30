import * as path from 'node:path';
import type {
  AgentName,
  NormalizedEvent,
  ParsedShellSegment,
  ParsedTrace,
  ShellConnector,
  UsageMetrics,
} from './types.ts';

function toPosixRelative(rawPath: string, cwd?: string | null): string {
  let normalized = rawPath.replace(/\\/g, '/').trim();
  if (cwd) {
    const cleanCwd = cwd.replace(/\\/g, '/').replace(/\/+$/, '');
    const stripped = normalized.replace(/\/+$/, '');
    if (stripped === cleanCwd || stripped === `/private${cleanCwd}`) {
      return '';
    }
    if (cleanCwd.startsWith('/private') && stripped === cleanCwd.slice('/private'.length)) {
      return '';
    }
    if (normalized.startsWith(`${cleanCwd}/`)) {
      normalized = normalized.slice(cleanCwd.length + 1);
    } else if (normalized.startsWith(`/private${cleanCwd}/`)) {
      normalized = normalized.slice(`/private${cleanCwd}/`.length);
    } else if (
      cleanCwd.startsWith('/private') &&
      normalized.startsWith(`${cleanCwd.slice('/private'.length)}/`)
    ) {
      normalized = normalized.slice(`${cleanCwd.slice('/private'.length)}/`.length);
    }
  }
  if (!normalized.startsWith('/') && !/^[A-Za-z]:\//.test(normalized)) {
    normalized = path.posix.normalize(normalized);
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

interface ExtractedHeredoc {
  headerLine: string;
  body: string;
}

function matchUnquotedHeredoc(line: string): { stripTabs: boolean; delimiter: string } | null {
  let quote: "'" | '"' | null = null;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '#') {
      // Shell comment for rest of line
      break;
    }
    if (ch === '<' && line[i + 1] === '<' && line[i + 2] === '<') {
      // Here-string `<<<`: skip all three `<` so the second `<` is never misread as `<<`
      i += 2;
      continue;
    }
    if (ch === '<' && line[i + 1] === '<') {
      const rest = line.slice(i);
      const m = rest.match(/^<<(-?)\s*(?:'([^']+)'|"([^"]+)"|\\?([^\s;|&<>()]+))/);
      if (m) {
        const delimiter = m[2] ?? m[3] ?? m[4] ?? '';
        if (delimiter) {
          return { stripTabs: m[1] === '-', delimiter };
        }
      }
    }
  }
  return null;
}

function stripHeredocsWithBodies(command: string): {
  shellOnly: string;
  heredocs: ExtractedHeredoc[];
} {
  const unwrapped = unwrapShellWrapper(command);
  const lines = unwrapped.split(/\r?\n/);
  const out: string[] = [];
  const heredocs: ExtractedHeredoc[] = [];
  let activeDelimiter: string | null = null;
  let stripTabs = false;
  let activeHeader = '';
  let activeBodyLines: string[] = [];

  for (const line of lines) {
    if (activeDelimiter !== null) {
      const candidate = stripTabs ? line.replace(/^\t+/, '') : line;
      if (candidate === activeDelimiter) {
        heredocs.push({ headerLine: activeHeader, body: activeBodyLines.join('\n') });
        activeDelimiter = null;
        stripTabs = false;
        activeHeader = '';
        activeBodyLines = [];
      } else {
        activeBodyLines.push(line);
      }
      continue;
    }
    out.push(line);
    const heredoc = matchUnquotedHeredoc(line);
    if (heredoc) {
      stripTabs = heredoc.stripTabs;
      activeDelimiter = heredoc.delimiter;
      activeHeader = line;
      activeBodyLines = [];
    }
  }
  if (activeDelimiter !== null) {
    heredocs.push({ headerLine: activeHeader, body: activeBodyLines.join('\n') });
  }
  return { shellOnly: out.join('\n'), heredocs };
}

/**
 * Strip heredoc bodies (`<<'EOF' ... EOF`, `<<'END-JS' ... END-JS`, `<<-EOF ... EOF`)
 * from a shell command while preserving header lines.
 * Matches delimiter lines strictly without trimming spaces (stripping leading tabs only for `<<-`).
 */
export function stripHeredocs(command: string): string {
  return stripHeredocsWithBodies(command).shellOnly;
}

export interface RawShellSegment {
  text: string;
  connector: ShellConnector;
}

/**
 * Split a heredoc-stripped shell string into executable command segments on
 * unquoted `\n`, `;`, `&&`, `||`, and `|`, preserving the connector preceding each segment.
 */
export function splitShellSegmentsWithConnectors(shellScript: string): RawShellSegment[] {
  const segments: RawShellSegment[] = [];
  let current = '';
  let pendingConnector: ShellConnector = 'start';
  let quote: "'" | '"' | null = null;
  let escaped = false;
  let substDepth = 0;

  const flush = (nextConn: ShellConnector): void => {
    const trimmed = current.trim();
    if (trimmed) {
      segments.push({ text: trimmed, connector: pendingConnector });
      pendingConnector = nextConn;
    } else if (segments.length > 0 && nextConn !== 'seq') {
      pendingConnector = nextConn;
    }
    current = '';
  };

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
    if (ch === '$' && next === '(') {
      substDepth++;
      current += '$(';
      i++;
      continue;
    }
    if (ch === ')' && substDepth > 0) {
      substDepth--;
      current += ')';
      continue;
    }
    if (substDepth > 0) {
      current += ch;
      continue;
    }

    if (ch === '\n' || ch === '\r' || ch === ';') {
      flush('seq');
      continue;
    }
    if (ch === '>' && next === '|') {
      // Noclobber redirection `>|`, NOT a pipeline separator
      current += '>|';
      i++;
      continue;
    }
    if (ch === '&' && next === '&') {
      flush('and');
      i++;
      continue;
    }
    if (ch === '|' && next === '|') {
      flush('or');
      i++;
      continue;
    }
    if (ch === '|') {
      flush('pipe');
      continue;
    }
    current += ch;
  }

  flush('seq');
  return segments;
}

export function splitShellSegments(shellScript: string): string[] {
  return splitShellSegmentsWithConnectors(shellScript).map((s) => s.text);
}

/**
 * Extract top-level `$(...)` command substitutions outside single quotes so
 * commands like `out=$(openspec instructions apply --change foo --json)` are parsed.
 */
function extractCommandSubstitutions(segment: string): string[] {
  const subs: string[] = [];
  let inSingle = false;
  let escaped = false;

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && !inSingle) {
      escaped = true;
      continue;
    }
    if (ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === '$' && segment[i + 1] === '(') {
      let depth = 1;
      let j = i + 2;
      let innerSingle = false;
      let innerEsc = false;
      while (j < segment.length && depth > 0) {
        const c = segment[j];
        if (innerEsc) {
          innerEsc = false;
        } else if (c === '\\' && !innerSingle) {
          innerEsc = true;
        } else if (c === "'") {
          innerSingle = !innerSingle;
        } else if (!innerSingle && c === '$' && segment[j + 1] === '(') {
          depth++;
          j++;
        } else if (!innerSingle && c === ')') {
          depth--;
        }
        j++;
      }
      if (depth === 0) {
        subs.push(segment.slice(i + 2, j - 1));
        i = j - 1;
      }
    }
  }
  return subs;
}

function matchLeadingOpenspecSubcommand(seg: string): string | null {
  const normalized = seg
    .replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"[^"]*"|\$\([^)]*\)|\S+)\s+)*/g, '')
    .replace(/^(?:env|command|exec)\s+/, '')
    .trim();

  const match = normalized.match(
    /^(?:openspec|(?:node\s+\S*openspec\.js))\s+([a-z][a-z-]*)(?:\s+([a-z][a-z-]*))?/i
  );
  if (!match) return null;

  const first = match[1].toLowerCase();
  const second = match[2]?.toLowerCase();
  if (
    second &&
    ['instructions', 'lifecycle', 'new', 'store', 'config', 'schema'].includes(first)
  ) {
    return `${first} ${second}`;
  }
  return first;
}

function extractSegmentOpenspecSubcommands(seg: string): string[] {
  const results: string[] = [];
  const direct = matchLeadingOpenspecSubcommand(seg);
  if (direct) results.push(direct);

  for (const sub of extractCommandSubstitutions(seg)) {
    for (const innerSeg of splitShellSegments(sub)) {
      const innerCmd = matchLeadingOpenspecSubcommand(innerSeg);
      if (innerCmd) results.push(innerCmd);
    }
  }
  return results;
}

/**
 * Detect actual `openspec <subcommand>` invocations at executable command positions
 * (including inside `$(...)` command substitutions, while ignoring heredocs and quoted literals).
 */
export function extractOpenspecSubcommands(command: string): string[] {
  const results: string[] = [];
  for (const seg of splitShellSegments(stripHeredocs(command))) {
    results.push(...extractSegmentOpenspecSubcommands(seg));
  }
  return results;
}

/**
 * Extract shell redirection targets (`> file`, `>> file`, `1> file`, `>| file`)
 * strictly OUTSIDE single/double quotes (while still allowing a quoted destination filename).
 */
function extractUnquotedRedirectTargets(seg: string): string[] {
  const targets: string[] = [];
  let quote: "'" | '"' | null = null;
  let escaped = false;

  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }

    if (ch === '>') {
      // Skip `=>`, `>=`, `2>&1`, `>&`
      const prev = i > 0 ? seg[i - 1] : ' ';
      if (prev === '=') continue;
      let j = i + 1;
      if (seg[j] === '>' || seg[j] === '|') j++;
      if (seg[j] === '&') {
        i = j;
        continue;
      }
      while (j < seg.length && /\s/.test(seg[j])) j++;
      if (j >= seg.length) break;

      let target = '';
      if (seg[j] === "'" || seg[j] === '"') {
        const q = seg[j++];
        while (j < seg.length && seg[j] !== q) {
          if (q === '"' && seg[j] === '\\' && j + 1 < seg.length) {
            target += seg[j + 1];
            j += 2;
          } else {
            target += seg[j++];
          }
        }
        if (seg[j] === q) j++;
      } else {
        while (j < seg.length && !/[\s;|&<>()]/.test(seg[j])) {
          target += seg[j++];
        }
      }

      if (target && !target.startsWith('/dev/') && !target.startsWith('&')) {
        targets.push(target);
      }
      i = j - 1;
    }
  }

  return targets;
}

const VERIFICATION_SEGMENT_REGEX =
  /^\s*(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*)(?:node\s+--test|npm\s+test|npm\s+run\s+test|pnpm\s+test|yarn\s+test|vitest|jest|node\s+--input-type=module|node\s+-e\b|node\s+test\/)/i;

function isVerificationSegment(seg: string, heredocBody = ''): boolean {
  if (!VERIFICATION_SEGMENT_REGEX.test(seg)) return false;
  // Inline `node -e` or `node --input-type=module` only counts as verification if it both
  // asserts/checks AND exercises project code (imports/references src/ or test/), so
  // `node --input-type=module -e "console.log('done')"` or `assert.equal(1,1)` does not pass.
  if (/^\s*(?:(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*)node\s+(?:--input-type=module|-e\b)/i.test(seg)) {
    const code = heredocBody ? `${seg}\n${heredocBody}` : seg;
    const hasAssertion = /(?:assert|expect|throw\s+new\s+Error|\btest\()/i.test(code);
    const referencesProject = /(?:['"`]\.?\.?\/(?:src|test)\/|\b(?:src|test)\/[A-Za-z0-9._/-]+|\b(?:index|query|store|export|format|stats)\.js\b)/i.test(
      code
    );
    return hasAssertion && referencesProject;
  }
  return true;
}

function isWorkspaceRelativeTarget(rel: string): boolean {
  return (
    Boolean(rel) &&
    rel !== '.' &&
    !rel.startsWith('..') &&
    !rel.startsWith('/') &&
    !/^[A-Za-z]:\//.test(rel) &&
    !/[()\s]/.test(rel)
  );
}

/**
 * Analyze a shell command, preserving per-segment directory context (`cd`),
 * keeping actual write destinations (`writtenPaths`) strictly separate from
 * read-only referenced paths (`filePaths`), and ignoring quoted `>` operators.
 */
export function analyzeShellCommand(
  command: string,
  cwd?: string | null,
  initialSubdir = ''
): {
  isWrite: boolean;
  filePaths: string[];
  writtenPaths: string[];
  segments: ParsedShellSegment[];
  skillName?: string;
  finalSubdir: string;
  hasCd: boolean;
  cdConfirmed: boolean;
  hasAbsoluteCd: boolean;
} {
  const { shellOnly, heredocs } = stripHeredocsWithBodies(command);
  const rawSegments = splitShellSegmentsWithConnectors(shellOnly);
  const allPaths = new Set<string>();
  const written = new Set<string>();
  const parsedSegments: ParsedShellSegment[] = [];
  const shellVars = new Map<string, string>();
  let isWrite = false;
  let currentSubdir = initialSubdir;
  let heredocCursor = 0;
  let hasCd = false;
  let cdConfirmed = true;
  let hasAbsoluteCd = false;

  /**
   * Expand `$var` / `${var}` references while respecting POSIX single quotes:
   * single-quoted text stays literal; double-quoted and unquoted text expands known vars.
   */
  const expandShellVar = (raw: string): string => {
    let out = '';
    let quote: "'" | '"' | null = null;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '\\' && quote !== "'" && i + 1 < raw.length) {
        out += raw[i + 1];
        i++;
        continue;
      }
      if (quote === "'") {
        if (ch === "'") {
          quote = null;
        } else {
          out += ch;
        }
        continue;
      }
      if (quote === '"') {
        if (ch === '"') {
          quote = null;
          continue;
        }
      } else if (ch === "'" || ch === '"') {
        quote = ch;
        continue;
      }
      if (ch === '$') {
        const rest = raw.slice(i);
        const m = rest.match(/^\$\{([A-Za-z_][A-Za-z0-9_]*)\}|^\$([A-Za-z_][A-Za-z0-9_]*)/);
        if (m) {
          const name = m[1] ?? m[2];
          out += shellVars.get(name) ?? m[0];
          i += m[0].length - 1;
          continue;
        }
      }
      out += ch;
    }
    return out;
  };

  const resolveRelativeToSubdir = (rel: string): string => {
    if (!currentSubdir || rel.startsWith('/') || /^[A-Za-z]:\//.test(rel)) return rel;
    const joined = path.posix.normalize(path.posix.join(currentSubdir, rel));
    return joined === '.' ? '' : joined.replace(/^\.\//, '');
  };

  for (let segIdx = 0; segIdx < rawSegments.length; segIdx++) {
    const rawSeg = rawSegments[segIdx];
    const seg = rawSeg.text;
    const segWritten = new Set<string>();
    const segOpenspec = extractSegmentOpenspecSubcommands(seg);
    const segHasHeredoc = matchUnquotedHeredoc(seg) !== null;
    const segHeredocBody =
      segHasHeredoc && heredocCursor < heredocs.length
        ? heredocs[heredocCursor++].body
        : '';
    const segVerification = isVerificationSegment(seg, segHeredocBody);

    const recordWriteTarget = (raw: string, useSubdir = true): void => {
      const cleaned = expandShellVar(raw);
      const wasOriginallyAbsolute = cleaned.startsWith('/') || /^[A-Za-z]:[\\/]/.test(cleaned);
      let rel = toPosixRelative(cleaned, cwd);
      if (!rel || rel.startsWith('/dev/') || rel.startsWith('&')) return;
      if (useSubdir && !wasOriginallyAbsolute) rel = resolveRelativeToSubdir(rel);
      if (!rel.startsWith('/') && !/^[A-Za-z]:\//.test(rel)) {
        rel = path.posix.normalize(rel).replace(/^\.\//, '');
      }
      allPaths.add(rel);
      if (isWorkspaceRelativeTarget(rel)) {
        isWrite = true;
        written.add(rel);
        segWritten.add(rel);
      }
    };

    // Track simple unconditional shell path variable assignments (e.g. `tasks=openspec/changes/foo/tasks.md`)
    // Never apply assignments inside conditionally skipped (`&&`/`||`/`|`) segments.
    const varAssign = seg.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.+?)\s*$/);
    if (varAssign && !/\s/.test(varAssign[2].replace(/^['"]|['"]$/g, ''))) {
      if (rawSeg.connector === 'start' || rawSeg.connector === 'seq') {
        shellVars.set(varAssign[1], expandShellVar(varAssign[2]));
      }
      parsedSegments.push({
        text: seg,
        connector: rawSeg.connector,
        writtenPaths: [],
        openspecSubcommands: segOpenspec,
        isVerification: false,
      });
      continue;
    }

    const cdMatch = seg.match(/^\s*cd(?:\s+(['"]?)([^\s'"|&;]+)\1)?\s*$/);
    if (cdMatch) {
      hasCd = true;
      const nextSeg = rawSegments[segIdx + 1];
      // A `cd` is provably confirmed on exit-0 only if it is the final segment or
      // chained with `&&` (and not itself conditional via `||` or `|`).
      if (rawSeg.connector === 'or' || rawSeg.connector === 'pipe') {
        cdConfirmed = false;
      } else if (nextSeg && nextSeg.connector !== 'and') {
        cdConfirmed = false;
      }
      const rawTarget = cdMatch[2];
      if (!rawTarget) {
        hasAbsoluteCd = true;
        currentSubdir = '';
      } else {
        const wasOriginallyAbsolute =
          rawTarget.startsWith('/') || /^[A-Za-z]:[\\/]/.test(rawTarget);
        if (wasOriginallyAbsolute) hasAbsoluteCd = true;
        const target = toPosixRelative(rawTarget, cwd);
        if (target === '' || target.startsWith('/') || /^[A-Za-z]:\//.test(target)) {
          currentSubdir = '';
        } else if (wasOriginallyAbsolute) {
          const norm = path.posix.normalize(target);
          currentSubdir = norm === '.' || norm.startsWith('..') ? '' : norm;
        } else {
          const next = path.posix.normalize(path.posix.join(currentSubdir, target));
          currentSubdir = next === '.' || next.startsWith('..') ? '' : next;
        }
      }
      parsedSegments.push({
        text: seg,
        connector: rawSeg.connector,
        writtenPaths: [],
        openspecSubcommands: segOpenspec,
        isVerification: false,
      });
      continue;
    }

    // 1. Unquoted redirection targets
    for (const target of extractUnquotedRedirectTargets(seg)) {
      recordWriteTarget(target);
    }

    // 2. `tee [-a] file...`
    const teeMatch = seg.match(/^\s*tee\s+(.*)$/);
    if (teeMatch) {
      for (const tok of teeMatch[1].split(/\s+/)) {
        if (tok && !tok.startsWith('-')) recordWriteTarget(tok);
      }
    }

    // 3. `sed -i ... <files>`
    if (/^\s*sed\b/.test(seg) && /\s-i(?:\b|\s|''|"")/.test(seg)) {
      isWrite = true;
      const expandedSeg = expandShellVar(seg);
      const pathMatches = expandedSeg.match(
        /(?:\.openspec-lifecycle\.log|(?:src|test|openspec)\/[A-Za-z0-9._/-]+|\/[^\s'"]+)/g
      );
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

    // 5. `mv` / `cp`
    const mvOrCp = seg.match(/^\s*(?:mv|cp)\s+(.*)$/);
    if (mvOrCp) {
      const args = mvOrCp[1].split(/\s+/).filter((t) => t && !t.startsWith('-'));
      if (args.length >= 2) {
        if (/^\s*mv\b/.test(seg)) {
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

    // 7. Inline python/node script segment performing file writes (scoped strictly to this segment + its own heredoc)
    if (/^\s*(?:python3?|node)\b/.test(seg)) {
      const scriptSource = segHeredocBody ? `${seg}\n${segHeredocBody}` : seg;
      if (/(?:writeFileSync|appendFileSync|writeFile|write_text\(|open\([^)]*['"][wa])/.test(scriptSource)) {
        const scriptWriteTargets = new Set<string>();
        const directWriteRegex =
          /(?:(?:writeFileSync|appendFileSync|writeFile)\(\s*['"]([^'"]+)['"]|open\(\s*['"]([^'"]+)['"]\s*,\s*['"][wa][^'"]*['"]|Path\(\s*['"]([^'"]+)['"]\s*\)\.write_text\()/g;
        for (const m of scriptSource.matchAll(directWriteRegex)) {
          const matched = m[1] ?? m[2] ?? m[3];
          if (matched) scriptWriteTargets.add(matched);
        }
        const assignPathRegex =
          /(?:^|\n)\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*['"]((?:\.openspec-lifecycle\.log|README\.md|package\.json|(?:src|test|openspec)\/[A-Za-z0-9._/-]+))['"]/g;
        for (const m of scriptSource.matchAll(assignPathRegex)) {
          scriptWriteTargets.add(m[1]);
        }
        // Also capture repo paths passed as CLI arguments to `python3 -c '...' <path>` / `node -e '...' <path>`
        const expandedSeg = expandShellVar(seg);
        const cliArgPaths = expandedSeg.match(
          /(?:^|\s)['"]?((?:\.openspec-lifecycle\.log|(?:src|test|openspec)\/[A-Za-z0-9._/-]+))['"]?(?=\s|$)/g
        );
        if (cliArgPaths) {
          for (const rawArg of cliArgPaths) {
            scriptWriteTargets.add(rawArg.trim().replace(/^['"]|['"]$/g, ''));
          }
        }
        for (const target of scriptWriteTargets) {
          recordWriteTarget(
            target,
            !target.startsWith('src/') && !target.startsWith('test/') && !target.startsWith('openspec/')
          );
        }
        if (scriptWriteTargets.size === 0) {
          isWrite = true;
        }
      }
    }

    parsedSegments.push({
      text: seg,
      connector: rawSeg.connector,
      writtenPaths: [...segWritten],
      openspecSubcommands: segOpenspec,
      isVerification: segVerification,
    });
  }

  // Extract read/referenced relative repo paths (into `allPaths` ONLY, never `written`)
  const pathTokenRegex =
    /(?:\.openspec-lifecycle\.log|(?:src|test|openspec|\.claude|\.agents)\/[A-Za-z0-9._/-]+)/g;
  for (const m of shellOnly.matchAll(pathTokenRegex)) {
    allPaths.add(toPosixRelative(m[0], cwd));
  }

  // Detect reading a SKILL.md via shell (project or global)
  let skillName: string | undefined;
  const skillPathMatch =
    shellOnly.match(/(?:\.agents|\.claude|\.codex|skills)\/skills\/([a-z0-9-]+)\/SKILL\.md/i) ??
    shellOnly.match(/skills\/([a-z0-9-]+)\/SKILL\.md/i);
  if (skillPathMatch) {
    skillName = skillPathMatch[1];
  }

  return {
    isWrite,
    filePaths: [...allPaths],
    writtenPaths: [...written],
    segments: parsedSegments,
    skillName,
    finalSubdir: currentSubdir,
    hasCd,
    cdConfirmed,
    hasAbsoluteCd,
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
  let skillInventoryReported = false;
  let finalResponse = '';
  let parseErrors = 0;

  const toolCallsById = new Map<string, NormalizedEvent>();
  const countedEditIds = new Set<string>();
  // `null` means persistent shell cwd is uncertain (e.g. an earlier non-gated `cd`).
  let persistentBashSubdir: string | null = '';
  let lastTentativeSubdir = '';
  const pendingBashSubdir = new Map<
    string,
    {
      prev: string | null;
      next: string;
      hasCd: boolean;
      cdConfirmed: boolean;
      hasAbsoluteCd: boolean;
      onlyCd: boolean;
    }
  >();

  for (const line of rawJsonl.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      parseErrors++;
      continue;
    }
    if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
      parseErrors++;
      continue;
    }
    const obj = parsedJson as Record<string, any>;

    if (obj.type === 'system' && obj.subtype === 'init') {
      if (typeof obj.model === 'string') model = obj.model;
      if (typeof obj.session_id === 'string') sessionId = obj.session_id;
      if (typeof obj.cwd === 'string') cwd = obj.cwd;
      if (Array.isArray(obj.skills)) {
        skillInventoryReported = true;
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
          let shellSegments: ParsedShellSegment[] | undefined;
          let cwdUncertain = false;
          let tentativeSubdir: string | undefined;
          let isWrite = false;
          let skillName: string | undefined;
          let openspecSubcommands: string[] = [];

          if (toolName === 'Bash') {
            usage.bashCalls++;
            command = typeof input.command === 'string' ? input.command : '';
            const prevSubdir = persistentBashSubdir;
            cwdUncertain = prevSubdir === null;
            if (cwdUncertain && lastTentativeSubdir) {
              tentativeSubdir = lastTentativeSubdir;
            }
            const analysis = analyzeShellCommand(command, cwd, prevSubdir ?? '');
            if (analysis.hasCd && !analysis.cdConfirmed) {
              cwdUncertain = true;
            }
            if (toolUseId) {
              const onlyCd =
                analysis.segments.length === 1 && /^\s*cd(?:\s|$)/.test(analysis.segments[0].text);
              pendingBashSubdir.set(toolUseId, {
                prev: prevSubdir,
                next: analysis.finalSubdir,
                hasCd: analysis.hasCd,
                cdConfirmed: analysis.cdConfirmed,
                hasAbsoluteCd: analysis.hasAbsoluteCd,
                onlyCd,
              });
            }
            isWrite = analysis.isWrite;
            filePaths = analysis.filePaths;
            writtenPaths = analysis.writtenPaths;
            shellSegments = analysis.segments;
            skillName = analysis.skillName;
            openspecSubcommands = extractOpenspecSubcommands(command);
            if (isWrite && writtenPaths.length > 0) {
              usage.fileEdits++;
            }
          } else if (toolName === 'Edit' || toolName === 'Write' || toolName === 'NotebookEdit') {
            isWrite = true;
            usage.fileEdits++;
            if (toolUseId) countedEditIds.add(toolUseId);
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
            shellSegments,
            ...(cwdUncertain ? { cwdUncertain: true } : {}),
            ...(tentativeSubdir ? { tentativeSubdir } : {}),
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
            if (toolUseId && parentCall.toolName === 'Bash') {
              const transition = pendingBashSubdir.get(toolUseId);
              if (transition?.hasCd) {
                const cdErrorInOutput = /\bcd:\s.*(?:no such file|not a directory|permission denied|cannot)/i.test(
                  contentText
                );
                if (isError || cdErrorInOutput) {
                  // Only keep prev if this was purely a failed single `cd`; otherwise cwd is uncertain
                  persistentBashSubdir = transition.onlyCd ? transition.prev : null;
                  if (!transition.onlyCd) lastTentativeSubdir = '';
                } else if (
                  transition.cdConfirmed &&
                  (transition.prev !== null || transition.hasAbsoluteCd)
                ) {
                  // Confirmed `cd` from a known cwd, OR an independent absolute `cd` -> confirmed
                  persistentBashSubdir = transition.next;
                  lastTentativeSubdir = transition.next;
                } else {
                  // Non-gated `cd` or relative `cd` from an unknown cwd -> remains uncertain
                  persistentBashSubdir = null;
                  lastTentativeSubdir = transition.prev !== null ? transition.next : '';
                }
              }
            }
            if (
              isError &&
              (parentCall.toolName === 'Edit' ||
                parentCall.toolName === 'Write' ||
                parentCall.toolName === 'NotebookEdit')
            ) {
              parentCall.isWrite = false;
              parentCall.writtenPaths = [];
              if (toolUseId && countedEditIds.has(toolUseId)) {
                countedEditIds.delete(toolUseId);
                usage.fileEdits = Math.max(0, usage.fileEdits - 1);
              }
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
    skillInventoryReported,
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
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      parseErrors++;
      continue;
    }
    if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
      parseErrors++;
      continue;
    }
    const obj = parsedJson as Record<string, any>;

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
          shellSegments: analysis.segments,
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
    skillInventoryReported: false,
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
