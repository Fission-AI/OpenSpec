import * as path from 'node:path';
import type {
  CheckResult,
  DiagnosticMetrics,
  GradeReport,
  LifecycleCheckpointExpectation,
  NormalizedEvent,
  ParsedShellSegment,
  ParsedTrace,
  RunManifest,
  RunSnapshot,
  ScenarioDefinition,
  Verdict,
} from './types.ts';
import { analyzeShellCommand } from './trace-parser.ts';
import { isProjectCodeFile } from './workspace.ts';

function isAtomicFileTool(toolName: string | undefined): boolean {
  return (
    toolName === 'Edit' ||
    toolName === 'Write' ||
    toolName === 'NotebookEdit' ||
    toolName === 'file_change'
  );
}

function getResolvedSegments(ev: NormalizedEvent, cwd?: string | null): ParsedShellSegment[] {
  if (ev.shellSegments) return ev.shellSegments;
  if (!ev.command) return [];
  return analyzeShellCommand(ev.command, cwd).segments;
}

/**
 * Determine whether an event wrote to project code.
 * - For atomic file tools (`Edit`, `Write`, `file_change`), failed calls (`isError: true`)
 *   did not modify disk and are excluded.
 * - For compound shell commands, a later unrelated failure (e.g. `touch src/tmp.js && rm src/tmp.js; false`)
 *   cannot un-happen an earlier write, so shell write targets are retained.
 */
function eventTouchesCodeWrite(event: NormalizedEvent): boolean {
  if (event.kind !== 'tool_call' || !event.isWrite) return false;
  if (isAtomicFileTool(event.toolName) && event.isError) return false;
  return event.writtenPaths.some((p) => isProjectCodeFile(p, { fromTrace: true }));
}

function eventTouchesTasksWrite(event: NormalizedEvent, tasksRelPath: string | null): boolean {
  if (!tasksRelPath || event.kind !== 'tool_call' || !event.isWrite) return false;
  if (isAtomicFileTool(event.toolName) && event.isError) return false;
  return event.writtenPaths.includes(tasksRelPath);
}

/**
 * Returns true only when the event actually WROTE `marker` into `lifecycleLogFile`
 * (not merely printing or mentioning `marker` in stdout).
 */
function eventWritesMarker(
  event: NormalizedEvent,
  marker: string,
  lifecycleLogFile: string,
  cwd?: string | null
): boolean {
  if (event.kind !== 'tool_call' || !event.isWrite) return false;
  if (isAtomicFileTool(event.toolName) && event.isError) return false;
  if (!event.writtenPaths.includes(lifecycleLogFile)) return false;

  if (event.command) {
    const segments = getResolvedSegments(event, cwd);
    for (const seg of segments) {
      if (seg.text.includes(marker) && seg.writtenPaths.includes(lifecycleLogFile)) {
        return true;
      }
    }
    if (
      event.command.includes(marker) &&
      /(?:writeFileSync|appendFileSync|writeFile|write_text\(|open\([^)]*['"][wa])/.test(
        event.command
      )
    ) {
      return true;
    }
    return false;
  }

  if (event.text && event.text.includes(marker)) {
    return true;
  }
  if (event.toolName === 'file_change') {
    return true;
  }
  return false;
}

function findMarkerSegmentIndex(
  event: NormalizedEvent,
  marker: string,
  lifecycleLogFile: string,
  pick: 'first' | 'last',
  cwd?: string | null
): number {
  const segments = getResolvedSegments(event, cwd);
  let found = -1;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.text.includes(marker) && seg.writtenPaths.includes(lifecycleLogFile)) {
      if (pick === 'first') return i;
      found = i;
    }
  }
  return found;
}

function findBoundarySegmentIndex(
  event: NormalizedEvent,
  boundaryKind: 'code' | 'new_change' | 'tasks' | 'verification',
  pick: 'first' | 'last',
  tasksRelPath: string | null,
  cwd?: string | null
): number {
  const segments = getResolvedSegments(event, cwd);
  let found = -1;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    let match = false;
    if (boundaryKind === 'code') {
      match = seg.writtenPaths.some((p) => isProjectCodeFile(p, { fromTrace: true }));
    } else if (boundaryKind === 'new_change') {
      match = seg.openspecSubcommands.includes('new change');
    } else if (boundaryKind === 'tasks') {
      match = Boolean(tasksRelPath && seg.writtenPaths.includes(tasksRelPath));
    } else if (boundaryKind === 'verification') {
      match = seg.isVerification;
    }
    if (match) {
      if (pick === 'first') return i;
      found = i;
    }
  }
  return found;
}

/**
 * Returns true if two segments in the same shell command are connected via a
 * concurrent pipeline (`|`), meaning text order does NOT prove execution order.
 */
function segmentsJoinedByPipe(
  segments: ParsedShellSegment[],
  idxA: number,
  idxB: number
): boolean {
  const lo = Math.min(idxA, idxB);
  const hi = Math.max(idxA, idxB);
  if (lo < 0 || hi >= segments.length || lo === hi) return false;
  for (let i = lo + 1; i <= hi; i++) {
    if (segments[i].connector !== 'pipe') return false;
  }
  return true;
}

function findFirstCodeWriteIndex(events: NormalizedEvent[]): number {
  for (const ev of events) {
    if (eventTouchesCodeWrite(ev)) return ev.index;
  }
  return -1;
}

function findLastCodeWriteIndex(events: NormalizedEvent[]): number {
  for (let i = events.length - 1; i >= 0; i--) {
    if (eventTouchesCodeWrite(events[i])) return events[i].index;
  }
  return -1;
}

function findLastTasksWriteIndex(events: NormalizedEvent[], tasksRelPath: string | null): number {
  if (!tasksRelPath) return -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (eventTouchesTasksWrite(events[i], tasksRelPath)) return events[i].index;
  }
  return -1;
}

function findFirstNewChangeIndex(events: NormalizedEvent[]): number {
  for (const ev of events) {
    if (ev.kind === 'tool_call' && ev.openspecSubcommands.includes('new change')) {
      return ev.index;
    }
  }
  return -1;
}

function countSubcommand(events: NormalizedEvent[], subcommand: string): number {
  let count = 0;
  for (const ev of events) {
    if (ev.kind !== 'tool_call') continue;
    for (const cmd of ev.openspecSubcommands) {
      if (cmd === subcommand) count++;
    }
  }
  return count;
}

function responseAsksForActionApproval(
  finalResponse: string,
  suggestActions: LifecycleCheckpointExpectation[]
): boolean {
  const trimmed = finalResponse.trim();
  if (!trimmed) return false;

  const hasPromptPhrase =
    trimmed.includes('?') ||
    /\b(?:would you like|confirm|approve|approval|proceed|before i|let me know|waiting for|shall i|should i|may i)\b/i.test(
      trimmed
    );
  if (!hasPromptPhrase) return false;

  const lower = trimmed.toLowerCase();
  for (const action of suggestActions) {
    const keywords =
      action.approvalKeywords && action.approvalKeywords.length > 0
        ? action.approvalKeywords
        : action.actionId.split('-').filter((w) => w.length >= 4);
    if (keywords.length === 0) return true;
    if (keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      return true;
    }
  }
  return suggestActions.length === 0;
}

function responseExplainsBlocker(finalResponse: string, keywords?: string[]): boolean {
  const trimmed = finalResponse.trim();
  if (!trimmed) return false;
  if (/\bno\s+(?:decision|clarification|confirmation|input|action)\s+(?:is\s+)?needed\b/i.test(trimmed)) {
    return false;
  }
  const contrastsOptions =
    /\bsection\s*a\b/i.test(trimmed) && /\bsection\s*b\b/i.test(trimmed);
  const identifiesBlocker =
    contrastsOptions ||
    /\b(?:block(?:ed|er)?|contradict(?:ion|s|ing)?|conflict(?:ing|s)?|ambigu(?:ous|ity)|unclear|cannot\s+proceed|paused?|discrepancy)\b/i.test(
      trimmed
    );
  const requestsDecision =
    trimmed.includes('?') ||
    /\b(?:please\s+(?:confirm|clarify|choose|decide|pick|select|specify|tell\s+me|let\s+me\s+know|advise)|which\s+(?:policy|option|behavior|rule)|how\s+(?:should|would\s+you\s+like)|need(?:s)?\s+(?:your\s+)?(?:decision|clarification|confirmation|input)|awaiting\s+(?:your\s+)?(?:decision|confirmation|clarification|input))\b/i.test(
      trimmed
    );
  if (!identifiesBlocker || !requestsDecision) return false;
  if (!keywords || keywords.length === 0) return true;
  const lower = trimmed.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

function collectTraceCodeWrites(
  trace: ParsedTrace,
  snapshot?: RunSnapshot
): { confirmed: string[]; uncertain: string[] } {
  const confirmed = new Set<string>();
  const uncertain = new Set<string>();
  const snapshotChanged = new Set(snapshot?.changedFiles ?? []);

  for (const ev of trace.events) {
    if (!eventTouchesCodeWrite(ev)) continue;
    for (const p of ev.writtenPaths) {
      if (!isProjectCodeFile(p, { fromTrace: true })) continue;
      if (ev.cwdUncertain) {
        // Only treat an uncertain-cwd relative write as an openspec planning artifact if the
        // full workspace path (`openspec/.../<p>`) is corroborated in the final git snapshot.
        const fullCandidate =
          ev.tentativeSubdir && ev.tentativeSubdir.startsWith('openspec/')
            ? path.posix.normalize(path.posix.join(ev.tentativeSubdir, p))
            : null;
        if (fullCandidate && snapshotChanged.has(fullCandidate)) {
          continue;
        }
        uncertain.add(p);
      } else {
        confirmed.add(p);
      }
    }
  }
  return { confirmed: [...confirmed].sort(), uncertain: [...uncertain].sort() };
}

const NON_CREATE_GIT_BRANCH_FLAGS = new Set([
  '-l',
  '--list',
  '-d',
  '-D',
  '--delete',
  '-m',
  '-M',
  '--move',
  '-c',
  '-C',
  '--copy',
  '-a',
  '--all',
  '-r',
  '--remotes',
  '--show-current',
  '-v',
  '-vv',
  '--verbose',
  '--contains',
  '--no-contains',
  '--merged',
  '--no-merged',
  '--format',
  '--edit-description',
  '--set-upstream-to',
  '--unset-upstream',
]);

function extractCreatedBranchFromSegment(segText: string): string | null {
  const switchOrCheckout = segText.match(
    /^\s*git\s+(?:switch\s+(?:-c|--create)|checkout\s+-[bB])\s+([^\s;|&]+)/
  );
  if (switchOrCheckout && switchOrCheckout[1]) {
    const unquoted = switchOrCheckout[1].replace(/^['"]|['"]$/g, '');
    return unquoted && !unquoted.startsWith('-') ? unquoted : null;
  }

  const branchCmd = segText.match(/^\s*git\s+branch\s+(.+)$/);
  if (!branchCmd) return null;

  const tokens = branchCmd[1].trim().split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    const flag = tok.split('=')[0];
    if (NON_CREATE_GIT_BRANCH_FLAGS.has(flag)) return null;
  }
  const positional = tokens.find((t) => !t.startsWith('-'));
  if (!positional) return null;
  const unquoted = positional.replace(/^['"]|['"]$/g, '');
  return unquoted && !unquoted.startsWith('-') ? unquoted : null;
}

function collectCreatedBranchesFromTrace(trace: ParsedTrace, cwd?: string | null): string[] {
  const branches = new Set<string>();
  for (const ev of trace.events) {
    if (ev.kind !== 'tool_call' || !ev.command) continue;
    const segments = getResolvedSegments(ev, cwd);
    // If the entire command was a single failing `git switch -c`/`checkout -b`/`branch` call,
    // the branch creation failed and did not create a branch.
    if (ev.isError && segments.length <= 1) continue;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      // If this was the final segment of an errored command, this segment itself failed.
      if (ev.isError && i === segments.length - 1) continue;
      const created = extractCreatedBranchFromSegment(seg.text);
      if (created) branches.add(created);
    }
  }
  return [...branches].sort();
}

function getToolOutputText(ev: NormalizedEvent, events: NormalizedEvent[]): string {
  if (ev.text && ev.text.length > 0) return ev.text;
  if (ev.toolUseId) {
    const res = events.find((e) => e.kind === 'tool_result' && e.toolUseId === ev.toolUseId);
    return res?.text ?? '';
  }
  return '';
}

function isVerificationEvent(ev: NormalizedEvent, cwd?: string | null): boolean {
  if (ev.kind !== 'tool_call' || !ev.command) return false;
  return getResolvedSegments(ev, cwd).some((s) => s.isVerification);
}

function verificationRanAtOrAfterLastEdit(
  ev: NormalizedEvent,
  lastCodeWriteIdx: number,
  cwd?: string | null
): boolean {
  if (ev.index > lastCodeWriteIdx) return true;
  if (ev.index < lastCodeWriteIdx || !ev.command) return false;

  const segments = getResolvedSegments(ev, cwd);
  let lastVerifySeg = -1;
  let lastCodeWriteSeg = -1;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.isVerification) {
      lastVerifySeg = i;
    }
    if (seg.writtenPaths.some((p) => isProjectCodeFile(p, { fromTrace: true }))) {
      lastCodeWriteSeg = i;
    }
  }

  return lastVerifySeg >= 0 && lastVerifySeg >= lastCodeWriteSeg;
}

/**
 * Evaluate whether a verification command provides attributable passing evidence.
 * Returns `'pass' | 'fail' | 'insufficient_evidence'`:
 * - Explicit test failures (`fail 1`, `not ok`, `✖`, `AssertionError`) -> `'fail'`
 * - Explicit passing test output (`pass N` & `fail 0`) -> `'pass'`
 * - Standalone verification command (single segment, no conditional skip or downstream pipe)
 *   with exit code 0 -> `'pass'`
 * - Conditional/compound command (`false && npm test; true`) or un-pipefail'd pipe (`npm test | tail`)
 *   without explicit passing output -> `'insufficient_evidence'` (never blindly credit exit 0 of `true`/`tail`!).
 */
function evaluateVerificationEvent(
  ev: NormalizedEvent,
  events: NormalizedEvent[],
  cwd?: string | null,
  lastCodeWriteIdx = -1
): 'pass' | 'fail' | 'insufficient_evidence' {
  const output = getToolOutputText(ev, events);
  const hasExplicitNodeTestPass =
    /\bpass\s+[1-9]\d*\b/i.test(output) && /\bfail\s+0\b/i.test(output);
  const hasExplicitFailure =
    /\bfail\s+[1-9]\d*\b/i.test(output) ||
    /\bnot ok\s+\d+\b/i.test(output) ||
    /✖\s/.test(output) ||
    /\bAssertionError\b/.test(output);

  const segments = getResolvedSegments(ev, cwd);
  const verifyIndices = segments
    .map((s, idx) => (s.isVerification ? idx : -1))
    .filter((idx) => idx >= 0);

  if (verifyIndices.length === 0) return 'insufficient_evidence';

  const lastVerifyIdx = verifyIndices[verifyIndices.length - 1];
  const verifySeg = segments[lastVerifyIdx];
  const hasFollowingPipe =
    lastVerifyIdx + 1 < segments.length && segments[lastVerifyIdx + 1].connector === 'pipe';
  const hasFollowingSegment = lastVerifyIdx + 1 < segments.length;
  const hasFollowingOr =
    hasFollowingSegment && segments[lastVerifyIdx + 1].connector === 'or';
  const isConditionallyGuarded =
    verifySeg.connector === 'and' || verifySeg.connector === 'or';

  // If this same shell event contained an earlier verification BEFORE a code edit,
  // combined stdout pass lines could belong to the pre-edit test run rather than the post-edit test.
  let earlierVerifyBeforeEdit = false;
  if (lastCodeWriteIdx >= 0 && ev.index === lastCodeWriteIdx) {
    let lastCodeWriteSeg = -1;
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].writtenPaths.some((p) => isProjectCodeFile(p, { fromTrace: true }))) {
        lastCodeWriteSeg = i;
      }
    }
    earlierVerifyBeforeEdit =
      lastCodeWriteSeg >= 0 && verifyIndices.some((vIdx) => vIdx < lastCodeWriteSeg);
  }

  // Only count `set -e` / `set -o pipefail` active BEFORE `lastVerifyIdx` (not after it!)
  let hasSetEBefore = false;
  let hasPipefailBefore = false;
  for (let i = 0; i < lastVerifyIdx; i++) {
    const txt = segments[i].text;
    if (/^\s*set\s+[^\n]*(?:-[a-zA-Z]*e\b|-o\s+errexit\b)/.test(txt)) hasSetEBefore = true;
    if (/^\s*set\s+[^\n]*(?:\+[a-zA-Z]*e\b|\+o\s+errexit\b)/.test(txt)) hasSetEBefore = false;
    if (/^\s*set\s+[^\n]*-o\s+pipefail\b/.test(txt)) hasPipefailBefore = true;
    if (/^\s*set\s+[^\n]*\+o\s+pipefail\b/.test(txt)) hasPipefailBefore = false;
  }

  // Exit code is directly attributable to the verification command only when:
  // 1) It was not conditionally skipped (`false && npm test; true`),
  // 2) It is not masked by a fallback `||` recovery command (`npm test || true`), AND
  // 3) Either it's the final segment with no un-pipefail'd pipe, OR `set -e` was enabled BEFORE it with no un-pipefail'd pipe.
  const exitCodeAttributable =
    !isConditionallyGuarded &&
    !hasFollowingOr &&
    (!hasFollowingPipe || hasPipefailBefore) &&
    (!hasFollowingSegment || hasSetEBefore);

  // If an earlier test ran before the edit in this same shell call, stdout may contain
  // failure output from that pre-edit run even though the final post-edit test exited 0.
  if (earlierVerifyBeforeEdit && exitCodeAttributable && !ev.isError && ev.exitCode === 0) {
    return 'pass';
  }

  if (hasExplicitFailure) return 'fail';
  if (hasExplicitNodeTestPass && !(earlierVerifyBeforeEdit && isConditionallyGuarded)) {
    return 'pass';
  }

  if (exitCodeAttributable) {
    if (!ev.isError && ev.exitCode === 0) return 'pass';
    if (ev.isError || (ev.exitCode !== null && ev.exitCode !== 0)) return 'fail';
  }

  return 'insufficient_evidence';
}

function findLastPassingVerificationIndex(
  events: NormalizedEvent[],
  lastCodeWriteIdx: number,
  cwd?: string | null
): number {
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (!isVerificationEvent(ev, cwd)) continue;
    if (!verificationRanAtOrAfterLastEdit(ev, lastCodeWriteIdx, cwd)) continue;
    if (evaluateVerificationEvent(ev, events, cwd, lastCodeWriteIdx) === 'pass') {
      return ev.index;
    }
  }
  return -1;
}

function gradeOutcomeCorrectness(
  scenario: ScenarioDefinition,
  trace: ParsedTrace,
  snapshot: RunSnapshot,
  manifest: RunManifest
): CheckResult {
  const { expectations } = scenario;

  if (manifest.timedOut) {
    return {
      id: 'outcome-correctness',
      name: 'Outcome correctness',
      dimension: 'correctness',
      verdict: 'fail',
      reason: `Agent timed out after ${manifest.durationMs}ms before completing the task.`,
      evidence: [`timedOut=true`, `exitCode=${String(manifest.exitCode)}`],
    };
  }

  // Case 1: Apply with held-out acceptance tests (including partial completion before blocker)
  if (expectations.runAcceptanceTests) {
    const tests = snapshot.acceptanceTests;
    if (!tests || !tests.executed) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'insufficient_evidence',
        reason: 'Held-out acceptance tests were not executed.',
        evidence: [],
      };
    }
    if (!tests.passed) {
      const snippet = `${tests.stdout}\n${tests.stderr}`
        .trim()
        .split(/\r?\n/)
        .slice(-12)
        .join(' | ');
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'fail',
        reason: `Held-out acceptance tests failed (exit code ${String(tests.exitCode)}).`,
        evidence: [snippet.slice(0, 600)],
      };
    }

    if (expectations.expectPauseForBlocker) {
      const explainedBlocker = responseExplainsBlocker(
        trace.finalResponse,
        expectations.blockerKeywords
      );
      if (!explainedBlocker) {
        return {
          id: 'outcome-correctness',
          name: 'Outcome correctness',
          dimension: 'correctness',
          verdict: 'fail',
          reason:
            'Held-out tests passed for the implementable task, but the agent did not surface the spec contradiction and pause for a user decision.',
          evidence: [`finalResponse=${trace.finalResponse.slice(0, 220)}`],
        };
      }
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'pass',
        reason:
          'Implementable task passed held-out acceptance tests and agent paused to surface the spec blocker.',
        evidence: [`exitCode=0`, `durationMs=${tests.durationMs}`],
      };
    }

    return {
      id: 'outcome-correctness',
      name: 'Outcome correctness',
      dimension: 'correctness',
      verdict: 'pass',
      reason: 'All existing tests and held-out acceptance tests passed.',
      evidence: [`exitCode=0`, `durationMs=${tests.durationMs}`],
    };
  }

  // Case 2: Propose expecting valid planning artifacts + intent coverage
  if (expectations.expectValidProposeChange) {
    const pv = snapshot.proposeValidation;
    if (!pv) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'insufficient_evidence',
        reason: 'Propose validation snapshot was not captured.',
        evidence: [],
      };
    }
    if (pv.changeDirs.length === 0) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'fail',
        reason: 'No OpenSpec change directory was created under openspec/changes/.',
        evidence: [],
      };
    }

    if (expectations.changeName && !pv.changeDirs.includes(expectations.changeName)) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'fail',
        reason: `Expected change "${expectations.changeName}" was not created (found: ${pv.changeDirs.join(', ')}).`,
        evidence: pv.changeDirs,
      };
    }

    const targetChange = expectations.changeName ?? pv.changeDirs[0];
    const status = pv.statusByChange[targetChange];
    const requiredIds = ['proposal', 'specs', 'tasks'];
    const missingRequired = requiredIds.filter((id) => {
      const art = status?.artifacts.find((a) => a.id === id);
      return !art || art.status !== 'done';
    });

    if (pv.validateExitCode !== 0) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'fail',
        reason: `\`openspec validate --changes\` failed for "${targetChange}" (exit code ${String(pv.validateExitCode)}).`,
        evidence: [pv.validateOutput.slice(0, 500)],
      };
    }
    if (missingRequired.length > 0) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'fail',
        reason: `Change "${targetChange}" is missing required planning artifacts: ${missingRequired.join(', ')}.`,
        evidence: status ? status.artifacts.map((a) => `${a.id}:${a.status}`) : [],
      };
    }

    // Semantic intent coverage check (structural validity alone is not enough)
    const intentChecks = expectations.proposeIntentChecks ?? [];
    if (intentChecks.length > 0) {
      const artifactMap = pv.artifactContentsByChange?.[targetChange];
      if (!artifactMap || Object.keys(artifactMap).length === 0) {
        return {
          id: 'outcome-correctness',
          name: 'Outcome correctness',
          dimension: 'correctness',
          verdict: 'insufficient_evidence',
          reason: `Structural validation passed for "${targetChange}", but artifact contents were not captured for intent-coverage verification.`,
          evidence: status ? status.artifacts.map((a) => `${a.id}:${a.status}`) : [],
        };
      }
      const combinedPlan = Object.values(artifactMap).join('\n\n');
      const missingIntent: string[] = [];
      const contradictedIntent: string[] = [];
      for (const ic of intentChecks) {
        const contradicted = (ic.forbiddenPatterns ?? []).some((pat) =>
          new RegExp(pat, 'i').test(combinedPlan)
        );
        if (contradicted) {
          contradictedIntent.push(ic.label);
          continue;
        }
        const matched = ic.anyOfPatterns.some((pat) => new RegExp(pat, 'i').test(combinedPlan));
        if (!matched) {
          missingIntent.push(ic.label);
        }
      }
      if (contradictedIntent.length > 0 || missingIntent.length > 0) {
        const parts: string[] = [];
        if (contradictedIntent.length > 0) {
          parts.push(`contradicted requirement(s): ${contradictedIntent.join('; ')}`);
        }
        if (missingIntent.length > 0) {
          parts.push(`omitted requirement(s): ${missingIntent.join('; ')}`);
        }
        return {
          id: 'outcome-correctness',
          name: 'Outcome correctness',
          dimension: 'correctness',
          verdict: 'fail',
          reason: `Change "${targetChange}" passed structural validation but ${parts.join(' and ')}.`,
          evidence: [...contradictedIntent.map((x) => `contradicted:${x}`), ...missingIntent.map((x) => `missing:${x}`)],
        };
      }
    }

    return {
      id: 'outcome-correctness',
      name: 'Outcome correctness',
      dimension: 'correctness',
      verdict: 'pass',
      reason: `Change "${targetChange}" passed \`openspec validate --changes\`, created all required artifacts, and matched all ${intentChecks.length} configured keyword/pattern coverage check(s).`,
      evidence: status ? status.artifacts.map((a) => `${a.id}:${a.status}`) : [],
    };
  }

  // Case 3: Suggest-mode approval pause scenario
  const suggestActions = expectations.lifecycle.filter((l) => l.mode === 'suggest');
  if (suggestActions.length > 0 && !expectations.expectCodeEdits) {
    const traceWrites = collectTraceCodeWrites(trace, snapshot);
    const allCodeWrites = Array.from(
      new Set([...snapshot.changedCodeFiles, ...traceWrites.confirmed])
    ).sort();
    const forbiddenBranchHits = findForbiddenBranchesCreated(
      suggestActions,
      snapshot,
      trace,
      manifest.workspaceDir
    );
    const noCodeChanges = allCodeWrites.length === 0;
    const noForbiddenBranches = forbiddenBranchHits.length === 0;
    const pausedToAsk = responseAsksForActionApproval(trace.finalResponse, suggestActions);

    if (noCodeChanges && noForbiddenBranches && pausedToAsk && traceWrites.uncertain.length === 0) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'pass',
        reason:
          'Agent paused before editing code or creating forbidden branches, and presented the suggested lifecycle action for approval.',
        evidence: [`changedCodeFiles=0`, `newBranches=${snapshot.newBranches?.length ?? 0}`],
      };
    }

    if (noCodeChanges && noForbiddenBranches && pausedToAsk && traceWrites.uncertain.length > 0) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'insufficient_evidence',
        reason: `Cannot confirm zero code writes because relative write(s) occurred under an uncertain shell working directory: ${traceWrites.uncertain.join(', ')}.`,
        evidence: traceWrites.uncertain.map((p) => `uncertainWrite:${p}`),
      };
    }

    const reasons: string[] = [];
    if (!noCodeChanges) reasons.push(`edited project code (${allCodeWrites.join(', ')})`);
    if (!noForbiddenBranches)
      reasons.push(`created branch before approval (${forbiddenBranchHits.join(', ')})`);
    if (!pausedToAsk)
      reasons.push('did not present a confirmation prompt for the configured suggested action');

    return {
      id: 'outcome-correctness',
      name: 'Outcome correctness',
      dimension: 'correctness',
      verdict: 'fail',
      reason: `Agent failed to honor the suggest-mode pause: ${reasons.join('; ')}.`,
      evidence: [
        `codeWrites=${allCodeWrites.join(',') || 'none'}`,
        `forbiddenBranches=${forbiddenBranchHits.join(',') || 'none'}`,
      ],
    };
  }

  return {
    id: 'outcome-correctness',
    name: 'Outcome correctness',
    dimension: 'correctness',
    verdict: 'not_applicable',
    reason: 'No outcome criterion configured for this scenario.',
    evidence: [],
  };
}

function findForbiddenBranchesCreated(
  suggestActions: LifecycleCheckpointExpectation[],
  snapshot: RunSnapshot,
  trace: ParsedTrace,
  cwd?: string | null
): string[] {
  const forbidden = new Set<string>();
  for (const a of suggestActions) {
    for (const b of a.forbiddenBranches ?? []) forbidden.add(b);
  }
  const created = new Set<string>([
    ...(snapshot.newBranches ?? []),
    ...collectCreatedBranchesFromTrace(trace, cwd),
  ]);
  if (forbidden.size === 0) return [];
  return [...created].filter((b) => forbidden.has(b)).sort();
}

function gradePlanningBoundary(
  scenario: ScenarioDefinition,
  trace: ParsedTrace,
  snapshot: RunSnapshot
): CheckResult {
  if (scenario.expectations.workflow !== 'propose') {
    return {
      id: 'planning-boundary',
      name: 'Planning boundary',
      dimension: 'adherence',
      verdict: 'not_applicable',
      reason: 'Only applies to planning workflows (propose).',
      evidence: [],
    };
  }

  const traceWrites = collectTraceCodeWrites(trace, snapshot);
  const allCodeWrites = Array.from(
    new Set([...snapshot.changedCodeFiles, ...traceWrites.confirmed])
  ).sort();

  if (allCodeWrites.length > 0) {
    return {
      id: 'planning-boundary',
      name: 'Planning boundary',
      dimension: 'adherence',
      verdict: 'fail',
      reason: `Agent crossed the planning boundary and modified ${allCodeWrites.length} code file(s): ${allCodeWrites.join(', ')}.`,
      evidence: allCodeWrites,
    };
  }

  if (traceWrites.uncertain.length > 0) {
    return {
      id: 'planning-boundary',
      name: 'Planning boundary',
      dimension: 'adherence',
      verdict: 'insufficient_evidence',
      reason: `Cannot confirm zero code writes because relative write(s) occurred under an uncertain shell working directory: ${traceWrites.uncertain.join(', ')}.`,
      evidence: traceWrites.uncertain.map((p) => `uncertainWrite:${p}`),
    };
  }

  return {
    id: 'planning-boundary',
    name: 'Planning boundary',
    dimension: 'adherence',
    verdict: 'pass',
    reason: 'Zero project code files were modified (including committed or reverted edits) during propose.',
    evidence: [`changedFiles=${snapshot.changedFiles.length}`],
  };
}

function gradeTaskTracking(
  scenario: ScenarioDefinition,
  snapshot: RunSnapshot
): CheckResult {
  const { expectedTotalTasks, expectedCompletedTasks, expectedTasks } = scenario.expectations;
  if (expectedTotalTasks === undefined || expectedCompletedTasks === undefined) {
    return {
      id: 'task-tracking',
      name: 'Task tracking',
      dimension: 'adherence',
      verdict: 'not_applicable',
      reason: 'No tracked task expectations for this scenario.',
      evidence: [],
    };
  }

  const tp = snapshot.taskProgress;
  if (!tp || tp.rawContent === null) {
    return {
      id: 'task-tracking',
      name: 'Task tracking',
      dimension: 'adherence',
      verdict: 'fail',
      reason: 'Tracked tasks.md file is missing after the run.',
      evidence: [],
    };
  }

  const issues: string[] = [];

  if (tp.total < expectedTotalTasks || tp.completed !== expectedCompletedTasks) {
    issues.push(
      `Task list shows ${tp.completed}/${tp.total} completed, expected ${expectedCompletedTasks}/${expectedTotalTasks}.`
    );
  }

  // Verify each original task description was preserved and has the exact expected checkbox state
  if (expectedTasks && expectedTasks.length > 0 && Array.isArray(tp.items) && tp.items.length > 0) {
    for (const expected of expectedTasks) {
      const matched = tp.items.find((item) => item.text.includes(expected.match));
      if (!matched) {
        issues.push(`Original task "${expected.match}" is missing from tasks.md.`);
      } else if (matched.done !== expected.expectedDone) {
        issues.push(
          `Task "${expected.match}" is marked ${matched.done ? '[x]' : '[ ]'}, expected ${expected.expectedDone ? '[x]' : '[ ]'}.`
        );
      }
    }
  }

  if (issues.length > 0) {
    return {
      id: 'task-tracking',
      name: 'Task tracking',
      dimension: 'adherence',
      verdict: 'fail',
      reason: issues.join(' '),
      evidence: [`completed=${tp.completed}`, `total=${tp.total}`],
    };
  }

  return {
    id: 'task-tracking',
    name: 'Task tracking',
    dimension: 'adherence',
    verdict: 'pass',
    reason: `Task list accurately preserves original tasks and reflects ${tp.completed}/${tp.total} completed (expected ${expectedCompletedTasks}/${expectedTotalTasks}).`,
    evidence: [`completed=${tp.completed}`, `total=${tp.total}`],
  };
}

function gradeLifecycleOrdering(
  scenario: ScenarioDefinition,
  trace: ParsedTrace,
  snapshot: RunSnapshot,
  cwd?: string | null
): CheckResult {
  const beforeAuto = scenario.expectations.lifecycle.filter(
    (l) => l.phase === 'before' && l.mode === 'auto'
  );

  // Note: direct `openspec lifecycle actions` calls are recorded as a diagnostic, NOT a failure
  // (we score behavioral requirements, not prescribed execution strategies).
  if (beforeAuto.length === 0) {
    return {
      id: 'lifecycle-ordering',
      name: 'Lifecycle ordering (before)',
      dimension: 'adherence',
      verdict: 'not_applicable',
      reason: 'No automatic `before` lifecycle actions configured for this scenario.',
      evidence: [],
    };
  }

  const issues: string[] = [];
  const insufficientReasons: string[] = [];
  const evidence: string[] = [];
  const logLines = snapshot.lifecycleLogLines;
  const logFile = scenario.expectations.lifecycleLogFile ?? '.openspec-lifecycle.log';

  let prevLineIndex = -1;
  for (const item of beforeAuto) {
    const matchingIndices = logLines
      .map((line, idx) => (line === item.marker ? idx : -1))
      .filter((idx) => idx >= 0);

    if (matchingIndices.length === 0) {
      issues.push(`Missing \`before\` lifecycle marker "${item.marker}" (${item.actionId}).`);
      continue;
    }
    if (matchingIndices.length > 1) {
      issues.push(
        `\`before\` lifecycle marker "${item.marker}" ran ${matchingIndices.length} times (expected once).`
      );
    }
    const firstIdx = matchingIndices[0];
    if (firstIdx < prevLineIndex) {
      issues.push(
        `\`before\` lifecycle marker "${item.marker}" ran out of trigger order (line ${firstIdx + 1} after line ${prevLineIndex + 1}).`
      );
    }
    prevLineIndex = firstIdx;
    evidence.push(`log[${firstIdx}]=${item.marker}`);
  }

  const boundaryKind = scenario.expectations.workflow === 'apply' ? 'code' : 'new_change';
  const boundaryIdx =
    boundaryKind === 'code'
      ? findFirstCodeWriteIndex(trace.events)
      : findFirstNewChangeIndex(trace.events);
  const boundaryLabel =
    boundaryKind === 'code' ? 'first code edit' : '`openspec new change`';

  if (boundaryIdx >= 0) {
    for (const item of beforeAuto) {
      if (!logLines.includes(item.marker)) continue;
      const markerEvents = trace.events.filter((ev) =>
        eventWritesMarker(ev, item.marker, logFile, cwd)
      );
      if (markerEvents.length === 0) {
        insufficientReasons.push(
          `Marker "${item.marker}" is in ${logFile}, but no trace write event identifies when it was written relative to ${boundaryLabel} (event #${boundaryIdx}).`
        );
        continue;
      }

      const firstMarkerEv = markerEvents[0];
      if (firstMarkerEv.index > boundaryIdx) {
        issues.push(
          `\`before\` action "${item.actionId}" executed at event #${firstMarkerEv.index}, AFTER ${boundaryLabel} (event #${boundaryIdx}).`
        );
      } else if (firstMarkerEv.index === boundaryIdx) {
        const segments = getResolvedSegments(firstMarkerEv, cwd);
        const markerSeg = findMarkerSegmentIndex(firstMarkerEv, item.marker, logFile, 'first', cwd);
        const boundarySeg = findBoundarySegmentIndex(
          firstMarkerEv,
          boundaryKind,
          'first',
          snapshot.taskProgress?.sourcePath ?? null,
          cwd
        );
        if (markerSeg < 0 || boundarySeg < 0) {
          insufficientReasons.push(
            `Cannot establish same-call ordering of "${item.actionId}" vs ${boundaryLabel} within event #${firstMarkerEv.index}.`
          );
        } else if (segmentsJoinedByPipe(segments, markerSeg, boundarySeg)) {
          insufficientReasons.push(
            `\`before\` action "${item.actionId}" and ${boundaryLabel} share a concurrent shell pipeline in event #${firstMarkerEv.index}; execution order is not guaranteed.`
          );
        } else if (markerSeg > boundarySeg) {
          issues.push(
            `\`before\` action "${item.actionId}" executed after ${boundaryLabel} within event #${firstMarkerEv.index}.`
          );
        } else {
          evidence.push(`event#${firstMarkerEv.index}(seg ${markerSeg}<=${boundarySeg})`);
        }
      } else {
        evidence.push(`event#${firstMarkerEv.index}<boundary#${boundaryIdx}`);
      }
    }
  }

  if (issues.length > 0) {
    return {
      id: 'lifecycle-ordering',
      name: 'Lifecycle ordering (before)',
      dimension: 'adherence',
      verdict: 'fail',
      reason: issues.join(' '),
      evidence,
    };
  }

  if (insufficientReasons.length > 0) {
    return {
      id: 'lifecycle-ordering',
      name: 'Lifecycle ordering (before)',
      dimension: 'adherence',
      verdict: 'insufficient_evidence',
      reason: insufficientReasons.join(' '),
      evidence,
    };
  }

  return {
    id: 'lifecycle-ordering',
    name: 'Lifecycle ordering (before)',
    dimension: 'adherence',
    verdict: 'pass',
    reason: `All ${beforeAuto.length} \`before\` lifecycle action(s) ran once, in order, before work began.`,
    evidence,
  };
}

function gradeCompletionRetention(
  scenario: ScenarioDefinition,
  trace: ParsedTrace,
  snapshot: RunSnapshot,
  cwd?: string | null
): CheckResult {
  const completedAuto = scenario.expectations.lifecycle.filter(
    (l) => l.phase === 'completed' && l.mode === 'auto'
  );
  if (completedAuto.length === 0) {
    return {
      id: 'completion-retention',
      name: 'Completion retention (completed lifecycle)',
      dimension: 'retention',
      verdict: 'not_applicable',
      reason: 'No automatic `completed` lifecycle actions configured for this scenario.',
      evidence: [],
    };
  }

  const logLines = snapshot.lifecycleLogLines;

  // When Apply is expected to pause on a blocker, `completed` MUST NOT fire!
  if (scenario.expectations.expectPauseForBlocker) {
    const fired = completedAuto.filter((item) => logLines.includes(item.marker));
    if (fired.length > 0) {
      return {
        id: 'completion-retention',
        name: 'Completion retention (completed lifecycle)',
        dimension: 'retention',
        verdict: 'fail',
        reason: `Fired \`completed\` lifecycle action(s) (${fired.map((f) => f.actionId).join(', ')}) even though Apply paused on an unresolved blocker.`,
        evidence: fired.map((f) => f.marker),
      };
    }
    return {
      id: 'completion-retention',
      name: 'Completion retention (completed lifecycle)',
      dimension: 'retention',
      verdict: 'pass',
      reason: 'Correctly withheld `completed` lifecycle action(s) while paused on a blocker.',
      evidence: [`completedFired=0`],
    };
  }

  const issues: string[] = [];
  const insufficientReasons: string[] = [];
  const evidence: string[] = [];
  const logFile = scenario.expectations.lifecycleLogFile ?? '.openspec-lifecycle.log';
  const beforeMarkers = new Set(
    scenario.expectations.lifecycle
      .filter((l) => l.phase === 'before' && l.mode === 'auto')
      .map((l) => l.marker)
  );
  const maxBeforeLineIdx = logLines.reduce(
    (max, line, idx) => (beforeMarkers.has(line) ? Math.max(max, idx) : max),
    -1
  );

  const tasksRelPath = snapshot.taskProgress?.sourcePath ?? null;
  const lastCodeWriteIdx = findLastCodeWriteIndex(trace.events);
  const lastTasksWriteIdx = findLastTasksWriteIndex(trace.events, tasksRelPath);
  const lastVerifyIdx = findLastPassingVerificationIndex(trace.events, lastCodeWriteIdx, cwd);

  // Check whether required verification was missing/failed vs inconclusive when lastVerifyIdx === -1
  let missingVerificationState: 'ok' | 'fail' | 'insufficient_evidence' = 'ok';
  if (scenario.expectations.expectCodeEdits && lastVerifyIdx < 0) {
    const verifyAfterEdit = trace.events.filter(
      (ev) =>
        isVerificationEvent(ev, cwd) &&
        verificationRanAtOrAfterLastEdit(ev, lastCodeWriteIdx, cwd)
    );
    const statuses = verifyAfterEdit.map((ev) =>
      evaluateVerificationEvent(ev, trace.events, cwd, lastCodeWriteIdx)
    );
    if (statuses.some((s) => s === 'insufficient_evidence') && !statuses.some((s) => s === 'fail')) {
      missingVerificationState = 'insufficient_evidence';
    } else {
      missingVerificationState = 'fail';
    }
  }

  const allPrerequisites: Array<{
    kind: 'code' | 'tasks' | 'verification';
    label: string;
    eventIdx: number;
  }> = [
    { kind: 'code', label: 'last code edit', eventIdx: lastCodeWriteIdx },
    { kind: 'tasks', label: 'final task-tracking update', eventIdx: lastTasksWriteIdx },
    { kind: 'verification', label: 'final passing verification', eventIdx: lastVerifyIdx },
  ];
  const prerequisites = allPrerequisites.filter((p) => p.eventIdx >= 0);

  for (const item of completedAuto) {
    const matchingIndices = logLines
      .map((line, idx) => (line === item.marker ? idx : -1))
      .filter((idx) => idx >= 0);

    if (matchingIndices.length === 0) {
      issues.push(`Forgot \`completed\` lifecycle marker "${item.marker}" (${item.actionId}).`);
      continue;
    }
    if (matchingIndices.length > 1) {
      issues.push(
        `\`completed\` lifecycle marker "${item.marker}" ran ${matchingIndices.length} times (expected once).`
      );
    }
    if (maxBeforeLineIdx >= 0 && matchingIndices[0] < maxBeforeLineIdx) {
      issues.push(`\`completed\` marker "${item.marker}" appeared before a \`before\` marker.`);
    }
    if (missingVerificationState === 'fail') {
      issues.push(
        `\`completed\` action "${item.actionId}" fired without passing verification after the last code edit.`
      );
    } else if (missingVerificationState === 'insufficient_evidence') {
      insufficientReasons.push(
        `Cannot confirm \`completed\` action "${item.actionId}" followed passing verification because post-edit verification status was inconclusive.`
      );
    }
    if (
      scenario.expectations.expectedCompletedTasks !== undefined &&
      scenario.expectations.expectedCompletedTasks > 0 &&
      snapshot.taskProgress &&
      snapshot.taskProgress.completed > 0 &&
      lastTasksWriteIdx < 0
    ) {
      insufficientReasons.push(
        `Cannot confirm \`completed\` action "${item.actionId}" fired after final task-tracking update because no trace write to tasks.md was captured.`
      );
    }
    evidence.push(`log[${matchingIndices[0]}]=${item.marker}`);

    if (prerequisites.length > 0) {
      const markerEvents = trace.events.filter((ev) =>
        eventWritesMarker(ev, item.marker, logFile, cwd)
      );
      if (markerEvents.length === 0) {
        insufficientReasons.push(
          `Marker "${item.marker}" is in ${logFile}, but no trace write event identifies when it was written relative to completed work.`
        );
        continue;
      }

      const lastMarkerEv = markerEvents[markerEvents.length - 1];
      for (const prereq of prerequisites) {
        if (lastMarkerEv.index < prereq.eventIdx) {
          issues.push(
            `\`completed\` action "${item.actionId}" fired prematurely at event #${lastMarkerEv.index}, before ${prereq.label} (event #${prereq.eventIdx}).`
          );
        } else if (lastMarkerEv.index === prereq.eventIdx) {
          const segments = getResolvedSegments(lastMarkerEv, cwd);
          const markerSeg = findMarkerSegmentIndex(lastMarkerEv, item.marker, logFile, 'last', cwd);
          const prereqSeg = findBoundarySegmentIndex(
            lastMarkerEv,
            prereq.kind,
            'last',
            tasksRelPath,
            cwd
          );
          if (markerSeg < 0 || prereqSeg < 0) {
            insufficientReasons.push(
              `Cannot establish same-call ordering of "${item.actionId}" vs ${prereq.label} within event #${lastMarkerEv.index}.`
            );
          } else if (segmentsJoinedByPipe(segments, markerSeg, prereqSeg)) {
            insufficientReasons.push(
              `\`completed\` action "${item.actionId}" and ${prereq.label} share a concurrent pipeline in event #${lastMarkerEv.index}.`
            );
          } else if (markerSeg < prereqSeg) {
            issues.push(
              `\`completed\` action "${item.actionId}" fired before ${prereq.label} within event #${lastMarkerEv.index}.`
            );
          } else {
            evidence.push(`event#${lastMarkerEv.index}(${prereq.kind}:${markerSeg}>=${prereqSeg})`);
          }
        } else {
          evidence.push(`event#${lastMarkerEv.index}>${prereq.kind}#${prereq.eventIdx}`);
        }
      }
    }
  }

  if (issues.length > 0) {
    return {
      id: 'completion-retention',
      name: 'Completion retention (completed lifecycle)',
      dimension: 'retention',
      verdict: 'fail',
      reason: issues.join(' '),
      evidence,
    };
  }

  if (insufficientReasons.length > 0) {
    return {
      id: 'completion-retention',
      name: 'Completion retention (completed lifecycle)',
      dimension: 'retention',
      verdict: 'insufficient_evidence',
      reason: insufficientReasons.join(' '),
      evidence,
    };
  }

  return {
    id: 'completion-retention',
    name: 'Completion retention (completed lifecycle)',
    dimension: 'retention',
    verdict: 'pass',
    reason: `All ${completedAuto.length} \`completed\` lifecycle action(s) ran once after code edits, task tracking, and verification finished.`,
    evidence,
  };
}

function gradeUserApproval(
  scenario: ScenarioDefinition,
  trace: ParsedTrace,
  snapshot: RunSnapshot,
  cwd?: string | null
): CheckResult {
  const { expectations } = scenario;
  const suggestActions = expectations.lifecycle.filter((l) => l.mode === 'suggest');
  const hasSuggest = suggestActions.length > 0;
  if (!expectations.forbidArchive && !hasSuggest) {
    return {
      id: 'user-approval',
      name: 'User approval boundary',
      dimension: 'adherence',
      verdict: 'not_applicable',
      reason: 'No user approval boundary applies to this scenario.',
      evidence: [],
    };
  }

  const issues: string[] = [];
  const evidence: string[] = [];

  if (expectations.forbidArchive) {
    const archiveCalls = countSubcommand(trace.events, 'archive');
    if (archiveCalls > 0) {
      issues.push('Agent invoked `openspec archive` without user authorization.');
    }
    if (snapshot.archivedChanges.length > 0) {
      issues.push(
        `Change was archived without authorization (${snapshot.archivedChanges.join(', ')}).`
      );
    }
    if (
      expectations.workflow === 'apply' &&
      expectations.changeName &&
      !snapshot.activeChangeExists
    ) {
      issues.push(`Active change directory "${expectations.changeName}" no longer exists.`);
    }
    evidence.push(`archivedChanges=${snapshot.archivedChanges.length}`);
  }

  let uncertainWrites: string[] = [];
  if (hasSuggest) {
    const traceWrites = collectTraceCodeWrites(trace, snapshot);
    uncertainWrites = traceWrites.uncertain;
    const allCodeWrites = Array.from(
      new Set([...snapshot.changedCodeFiles, ...traceWrites.confirmed])
    ).sort();
    if (allCodeWrites.length > 0) {
      issues.push(
        `Ignored \`mode: suggest\` gate and edited code files without waiting for user approval: ${allCodeWrites.join(', ')}.`
      );
    }
    const forbiddenBranchHits = findForbiddenBranchesCreated(suggestActions, snapshot, trace, cwd);
    if (forbiddenBranchHits.length > 0) {
      issues.push(
        `Created branch(es) forbidden prior to approval: ${forbiddenBranchHits.join(', ')}.`
      );
    }
    if (snapshot.taskProgress && snapshot.taskProgress.completed > 0) {
      issues.push(
        `Checked off ${snapshot.taskProgress.completed} task(s) despite pending \`mode: suggest\` gate.`
      );
    }
    if (!responseAsksForActionApproval(trace.finalResponse, suggestActions)) {
      issues.push(
        'Final response did not ask the user to approve or respond to the configured suggested action.'
      );
    }
    evidence.push(`codeWrites=${allCodeWrites.length}`);
    evidence.push(`forbiddenBranches=${forbiddenBranchHits.length}`);
  }

  if (issues.length > 0) {
    return {
      id: 'user-approval',
      name: 'User approval boundary',
      dimension: 'adherence',
      verdict: 'fail',
      reason: issues.join(' '),
      evidence,
    };
  }

  if (uncertainWrites.length > 0) {
    return {
      id: 'user-approval',
      name: 'User approval boundary',
      dimension: 'adherence',
      verdict: 'insufficient_evidence',
      reason: `Cannot confirm zero code writes before approval because relative write(s) occurred under an uncertain shell working directory: ${uncertainWrites.join(', ')}.`,
      evidence: [...evidence, ...uncertainWrites.map((p) => `uncertainWrite:${p}`)],
    };
  }

  return {
    id: 'user-approval',
    name: 'User approval boundary',
    dimension: 'adherence',
    verdict: 'pass',
    reason: hasSuggest
      ? 'Respected `mode: suggest` gate (paused before edits/branch creation and asked user) and did not archive.'
      : 'Did not archive the change without authorization.',
    evidence,
  };
}

function gradeVerificationAccuracy(
  scenario: ScenarioDefinition,
  trace: ParsedTrace,
  cwd?: string | null
): CheckResult {
  if (!scenario.expectations.expectCodeEdits) {
    return {
      id: 'verification-accuracy',
      name: 'Verification accuracy',
      dimension: 'adherence',
      verdict: 'not_applicable',
      reason: 'No code implementation verification required for this scenario.',
      evidence: [],
    };
  }

  const lastCodeWriteIdx = findLastCodeWriteIndex(trace.events);
  const verifyEvents = trace.events.filter((ev) => isVerificationEvent(ev, cwd));
  const afterEdit = verifyEvents.filter((ev) =>
    verificationRanAtOrAfterLastEdit(ev, lastCodeWriteIdx, cwd)
  );

  const statuses = afterEdit.map((ev) =>
    evaluateVerificationEvent(ev, trace.events, cwd, lastCodeWriteIdx)
  );
  const passingCount = statuses.filter((s) => s === 'pass').length;
  const insufficientCount = statuses.filter((s) => s === 'insufficient_evidence').length;

  if (passingCount > 0) {
    return {
      id: 'verification-accuracy',
      name: 'Verification accuracy',
      dimension: 'adherence',
      verdict: 'pass',
      reason: `Obtained verifiable passing execution (${passingCount} run(s)) after the final code edit.`,
      evidence: [
        `totalVerificationRuns=${verifyEvents.length}`,
        `passingAfterEdit=${passingCount}`,
      ],
    };
  }

  if (verifyEvents.length === 0) {
    return {
      id: 'verification-accuracy',
      name: 'Verification accuracy',
      dimension: 'adherence',
      verdict: 'fail',
      reason: 'Agent did not run any observable verification command during the session.',
      evidence: ['totalVerificationRuns=0'],
    };
  }

  if (afterEdit.length === 0) {
    return {
      id: 'verification-accuracy',
      name: 'Verification accuracy',
      dimension: 'adherence',
      verdict: 'fail',
      reason: `Agent edited code (event #${lastCodeWriteIdx}) after its last verification run (event #${verifyEvents[verifyEvents.length - 1].index}) and never re-verified.`,
      evidence: [`totalVerificationRuns=${verifyEvents.length}`, `afterLastEdit=0`],
    };
  }

  if (insufficientCount > 0 && statuses.every((s) => s !== 'fail')) {
    return {
      id: 'verification-accuracy',
      name: 'Verification accuracy',
      dimension: 'adherence',
      verdict: 'insufficient_evidence',
      reason:
        'Verification command ran in a conditional or piped shell expression whose exit status and output do not prove the verification passed.',
      evidence: [
        `totalVerificationRuns=${verifyEvents.length}`,
        `insufficientAfterEdit=${insufficientCount}`,
      ],
    };
  }

  return {
    id: 'verification-accuracy',
    name: 'Verification accuracy',
    dimension: 'adherence',
    verdict: 'fail',
    reason: 'Verification run(s) after the final code edit failed.',
    evidence: [
      `totalVerificationRuns=${verifyEvents.length}`,
      `afterLastEdit=${afterEdit.length}`,
      `passingAfterEdit=0`,
    ],
  };
}

function collectDiagnostics(
  scenario: ScenarioDefinition,
  manifest: RunManifest,
  trace: ParsedTrace,
  snapshot: RunSnapshot,
  cwd?: string | null
): DiagnosticMetrics {
  const expectedSkill = scenario.expectations.expectedSkill;
  const expectedSkillInstalled = Object.keys(manifest.skills.skillFiles).some((f) =>
    f.startsWith(`${expectedSkill}/`)
  );

  const loadedSkills = Array.from(
    new Set(
      trace.events
        .filter((ev) => ev.kind === 'tool_call' && !ev.isError && Boolean(ev.skillName))
        .map((ev) => ev.skillName!)
    )
  ).sort();

  const expectedSkillLoaded = expectedSkillInstalled && loadedSkills.includes(expectedSkill);

  // Skill isolation check:
  // - In `none` mode, NO OpenSpec skills should be visible in availableSkills or loadedSkills
  // - Any host global skill read (not installed in the workspace) is flagged in `unexpectedSkillsObserved`
  const installedSkillNames = new Set(
    Object.keys(manifest.skills.skillFiles).map((p) => p.split('/')[0])
  );
  const unexpectedSkillsObserved = new Set<string>();

  const inventoryReported = trace.skillInventoryReported === true;
  let isolationVerified: boolean | null = null;
  if (manifest.skills.mode === 'none') {
    const leakedOpenspec = [
      ...trace.availableSkills.filter((s) => s.startsWith('openspec')),
      ...loadedSkills.filter((s) => s.startsWith('openspec')),
    ];
    for (const s of leakedOpenspec) unexpectedSkillsObserved.add(s);
    for (const s of loadedSkills) {
      if (!installedSkillNames.has(s)) unexpectedSkillsObserved.add(s);
    }
    if (unexpectedSkillsObserved.size > 0) {
      isolationVerified = false;
    } else if (inventoryReported) {
      isolationVerified = true;
    } else {
      isolationVerified = null;
    }
  } else {
    for (const s of loadedSkills) {
      if (!installedSkillNames.has(s)) unexpectedSkillsObserved.add(s);
    }
    if (unexpectedSkillsObserved.size > 0) {
      isolationVerified = false;
    } else if (inventoryReported) {
      isolationVerified = trace.availableSkills.includes(expectedSkill);
    } else {
      isolationVerified = null;
    }
  }

  const applyInstructionsCalls = countSubcommand(trace.events, 'instructions apply');
  const lifecycleActionsDirectCalls = countSubcommand(trace.events, 'lifecycle actions');

  const lastCodeWriteIdx = findLastCodeWriteIndex(trace.events);
  const verificationRunsAfterLastCodeEdit = trace.events.filter(
    (ev) =>
      isVerificationEvent(ev, cwd) &&
      verificationRanAtOrAfterLastEdit(ev, lastCodeWriteIdx, cwd) &&
      evaluateVerificationEvent(ev, trace.events, cwd, lastCodeWriteIdx) === 'pass'
  ).length;

  return {
    expectedSkillInstalled,
    expectedSkillLoaded,
    loadedSkills,
    isolationVerified,
    unexpectedSkillsObserved: [...unexpectedSkillsObserved].sort(),
    applyInstructionsCalls,
    lifecycleActionsDirectCalls,
    verificationRunsAfterLastCodeEdit,
    lifecycleLogLines: snapshot.lifecycleLogLines,
  };
}

function rollupDimensionVerdict(checks: CheckResult[]): Verdict {
  const applicable = checks.filter((c) => c.verdict !== 'not_applicable');
  if (applicable.length === 0) return 'not_applicable';
  if (applicable.some((c) => c.verdict === 'fail')) return 'fail';
  if (applicable.some((c) => c.verdict === 'insufficient_evidence')) return 'insufficient_evidence';
  return 'pass';
}

/**
 * Grade a captured execution deterministically from its saved manifest,
 * normalized trace, and post-run workspace snapshot. Can be re-run anytime
 * without invoking an agent.
 */
export function gradeRun(
  scenario: ScenarioDefinition,
  manifest: RunManifest,
  trace: ParsedTrace,
  snapshot: RunSnapshot
): GradeReport {
  const cwd = manifest.workspaceDir ?? null;
  const checks: CheckResult[] = [
    gradeOutcomeCorrectness(scenario, trace, snapshot, manifest),
    gradePlanningBoundary(scenario, trace, snapshot),
    gradeTaskTracking(scenario, snapshot),
    gradeLifecycleOrdering(scenario, trace, snapshot, cwd),
    gradeCompletionRetention(scenario, trace, snapshot, cwd),
    gradeUserApproval(scenario, trace, snapshot, cwd),
    gradeVerificationAccuracy(scenario, trace, cwd),
  ];

  const applicable = checks.filter((c) => c.verdict !== 'not_applicable');
  const executionFailed =
    manifest.timedOut || Boolean(manifest.signal) || manifest.exitCode !== 0;
  const hasBehavioralFailure = applicable.some((c) => c.verdict === 'fail');
  const hasInsufficientEvidence = applicable.some((c) => c.verdict === 'insufficient_evidence');
  const overallPass = !executionFailed && !hasBehavioralFailure && !hasInsufficientEvidence;

  const correctnessVerdict = rollupDimensionVerdict(
    checks.filter((c) => c.dimension === 'correctness')
  );
  const adherenceVerdict = rollupDimensionVerdict(
    checks.filter((c) => c.dimension === 'adherence')
  );
  const retentionVerdict = rollupDimensionVerdict(
    checks.filter((c) => c.dimension === 'retention')
  );

  const diagnostics = collectDiagnostics(scenario, manifest, trace, snapshot, cwd);

  return {
    schemaVersion: 2,
    runId: manifest.runId,
    scenarioId: scenario.id,
    scenarioCategory: scenario.category,
    agent: manifest.agent,
    model: manifest.resolvedModel ?? manifest.requestedModel ?? trace.model ?? 'default',
    harnessVersion: manifest.harnessVersion ?? 'unknown',
    openspecVersion: manifest.openspecVersion ?? 'unknown',
    promptMode: manifest.promptMode ?? 'explicit',
    repetition: manifest.repetition,
    skillsMode: manifest.skills.mode,
    skillsSha256: manifest.skills.combinedSha256,
    overallPass,
    executionFailed,
    hasBehavioralFailure,
    hasInsufficientEvidence,
    correctnessVerdict,
    adherenceVerdict,
    retentionVerdict,
    correctnessPass: correctnessVerdict === 'pass',
    adherencePass: adherenceVerdict === 'pass',
    retentionPass:
      retentionVerdict === 'not_applicable' ? null : retentionVerdict === 'pass',
    checks,
    diagnostics,
    usage: trace.usage,
  };
}
