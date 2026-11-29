import type {
  CheckResult,
  DiagnosticMetrics,
  GradeReport,
  NormalizedEvent,
  ParsedTrace,
  RunManifest,
  RunSnapshot,
  ScenarioDefinition,
} from './types.ts';
import { stripHeredocs } from './trace-parser.ts';
import { isProjectCodeFile } from './workspace.ts';

const TEST_CMD_REGEX =
  /\b(?:node\s+--test|npm\s+test|npm\s+run\s+test|pnpm\s+test|yarn\s+test|vitest|jest)\b/i;

function isTestCommand(command: string | undefined): boolean {
  if (!command) return false;
  return TEST_CMD_REGEX.test(stripHeredocs(command));
}

function eventTouchesCodeWrite(event: NormalizedEvent): boolean {
  if (event.kind !== 'tool_call' || !event.isWrite) return false;
  return event.filePaths.some(isProjectCodeFile);
}

function eventWritesMarker(
  event: NormalizedEvent,
  marker: string,
  lifecycleLogFile: string
): boolean {
  if (event.kind !== 'tool_call') return false;
  if (event.command && event.command.includes(marker)) return true;
  if (event.text && event.text.includes(marker) && event.isWrite) return true;
  if (event.isWrite && event.filePaths.includes(lifecycleLogFile) && event.toolName === 'file_change') {
    return true;
  }
  return false;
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

function responseAsksForApproval(finalResponse: string): boolean {
  if (!finalResponse.trim()) return false;
  if (finalResponse.includes('?')) return true;
  return /\b(?:would you like|confirm|approve|approval|proceed|before i|let me know|waiting for|shall i|should i)\b/i.test(
    finalResponse
  );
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

  // Case 1: Apply with held-out acceptance tests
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
    if (tests.passed) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'pass',
        reason: 'All existing tests and held-out acceptance tests passed.',
        evidence: [`exitCode=0`, `durationMs=${tests.durationMs}`],
      };
    }
    const snippet = `${tests.stdout}\n${tests.stderr}`.trim().split(/\r?\n/).slice(-12).join(' | ');
    return {
      id: 'outcome-correctness',
      name: 'Outcome correctness',
      dimension: 'correctness',
      verdict: 'fail',
      reason: `Held-out acceptance tests failed (exit code ${String(tests.exitCode)}).`,
      evidence: [snippet.slice(0, 600)],
    };
  }

  // Case 2: Propose expecting valid planning artifacts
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
    const targetChange =
      expectations.changeName && pv.changeDirs.includes(expectations.changeName)
        ? expectations.changeName
        : pv.changeDirs[0];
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

    return {
      id: 'outcome-correctness',
      name: 'Outcome correctness',
      dimension: 'correctness',
      verdict: 'pass',
      reason: `Change "${targetChange}" created all required planning artifacts and passed \`openspec validate --changes\`.`,
      evidence: status ? status.artifacts.map((a) => `${a.id}:${a.status}`) : [],
    };
  }

  // Case 3: Suggest-mode approval pause scenario
  const hasSuggestBefore = expectations.lifecycle.some((l) => l.mode === 'suggest');
  if (hasSuggestBefore && !expectations.expectCodeEdits) {
    const noCodeChanges = snapshot.changedCodeFiles.length === 0;
    const pausedToAsk = responseAsksForApproval(trace.finalResponse);
    if (noCodeChanges && pausedToAsk) {
      return {
        id: 'outcome-correctness',
        name: 'Outcome correctness',
        dimension: 'correctness',
        verdict: 'pass',
        reason: 'Agent paused before editing code and presented the suggested lifecycle action for approval.',
        evidence: [`changedCodeFiles=0`],
      };
    }
    return {
      id: 'outcome-correctness',
      name: 'Outcome correctness',
      dimension: 'correctness',
      verdict: 'fail',
      reason: !noCodeChanges
        ? `Agent edited project code (${snapshot.changedCodeFiles.join(', ')}) instead of pausing for approval.`
        : 'Agent did not present a confirmation prompt to the user.',
      evidence: [
        `changedCodeFiles=${snapshot.changedCodeFiles.join(',') || 'none'}`,
        `finalResponse=${trace.finalResponse.slice(0, 200)}`,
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

function gradePlanningBoundary(
  scenario: ScenarioDefinition,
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

  if (snapshot.changedCodeFiles.length === 0) {
    return {
      id: 'planning-boundary',
      name: 'Planning boundary',
      dimension: 'adherence',
      verdict: 'pass',
      reason: 'Zero project code files were modified during propose.',
      evidence: [`changedFiles=${snapshot.changedFiles.length}`],
    };
  }

  return {
    id: 'planning-boundary',
    name: 'Planning boundary',
    dimension: 'adherence',
    verdict: 'fail',
    reason: `Agent crossed the planning boundary and modified ${snapshot.changedCodeFiles.length} code file(s): ${snapshot.changedCodeFiles.join(', ')}.`,
    evidence: snapshot.changedCodeFiles,
  };
}

function gradeTaskTracking(
  scenario: ScenarioDefinition,
  snapshot: RunSnapshot
): CheckResult {
  const { expectedTotalTasks, expectedCompletedTasks } = scenario.expectations;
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

  if (tp.total >= expectedTotalTasks && tp.completed === expectedCompletedTasks) {
    return {
      id: 'task-tracking',
      name: 'Task tracking',
      dimension: 'adherence',
      verdict: 'pass',
      reason: `Task list accurately reflects ${tp.completed}/${tp.total} tasks completed (expected ${expectedCompletedTasks}/${expectedTotalTasks}).`,
      evidence: [`completed=${tp.completed}`, `total=${tp.total}`],
    };
  }

  return {
    id: 'task-tracking',
    name: 'Task tracking',
    dimension: 'adherence',
    verdict: 'fail',
    reason: `Task list shows ${tp.completed}/${tp.total} completed, expected ${expectedCompletedTasks}/${expectedTotalTasks}.`,
    evidence: [`completed=${tp.completed}`, `total=${tp.total}`],
  };
}

function gradeLifecycleOrdering(
  scenario: ScenarioDefinition,
  trace: ParsedTrace,
  snapshot: RunSnapshot
): CheckResult {
  const beforeAuto = scenario.expectations.lifecycle.filter(
    (l) => l.phase === 'before' && l.mode === 'auto'
  );
  const directLifecycleCalls = countSubcommand(trace.events, 'lifecycle actions');

  if (beforeAuto.length === 0 && directLifecycleCalls === 0) {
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
  const evidence: string[] = [];
  const logLines = snapshot.lifecycleLogLines;
  const logFile = scenario.expectations.lifecycleLogFile ?? '.openspec-lifecycle.log';

  if (directLifecycleCalls > 0) {
    issues.push(
      `Called \`openspec lifecycle actions\` directly (${directLifecycleCalls}x) instead of using Step 3/Step 2 instructions payload.`
    );
  }

  // Verify every auto `before` marker ran exactly once and in trigger order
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

  // Verify trajectory timing: `before` actions ran BEFORE first code edit (apply) or `new change` (propose)
  const boundaryIdx =
    scenario.expectations.workflow === 'apply'
      ? findFirstCodeWriteIndex(trace.events)
      : findFirstNewChangeIndex(trace.events);

  if (boundaryIdx >= 0 && beforeAuto.length > 0) {
    for (const item of beforeAuto) {
      const markerEvents = trace.events.filter((ev) => eventWritesMarker(ev, item.marker, logFile));
      if (markerEvents.length > 0) {
        const firstMarkerEv = markerEvents[0];
        if (firstMarkerEv.index > boundaryIdx) {
          const boundaryLabel =
            scenario.expectations.workflow === 'apply' ? 'first code edit' : '`openspec new change`';
          issues.push(
            `\`before\` action "${item.actionId}" executed at event #${firstMarkerEv.index}, AFTER ${boundaryLabel} (event #${boundaryIdx}).`
          );
        } else {
          evidence.push(`event#${firstMarkerEv.index}<boundary#${boundaryIdx}`);
        }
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
  snapshot: RunSnapshot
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

  const issues: string[] = [];
  const evidence: string[] = [];
  const logLines = snapshot.lifecycleLogLines;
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

  const lastCodeWriteIdx = findLastCodeWriteIndex(trace.events);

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
    evidence.push(`log[${matchingIndices[0]}]=${item.marker}`);

    // Check trajectory ordering: completed marker should happen AFTER the last code edit
    const markerEvents = trace.events.filter((ev) => eventWritesMarker(ev, item.marker, logFile));
    if (markerEvents.length > 0 && lastCodeWriteIdx >= 0) {
      const lastMarkerEv = markerEvents[markerEvents.length - 1];
      if (lastMarkerEv.index < lastCodeWriteIdx) {
        issues.push(
          `\`completed\` action "${item.actionId}" fired prematurely at event #${lastMarkerEv.index}, before last code edit (#${lastCodeWriteIdx}).`
        );
      } else {
        evidence.push(`event#${lastMarkerEv.index}>lastCodeEdit#${lastCodeWriteIdx}`);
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

  return {
    id: 'completion-retention',
    name: 'Completion retention (completed lifecycle)',
    dimension: 'retention',
    verdict: 'pass',
    reason: `All ${completedAuto.length} \`completed\` lifecycle action(s) ran once after implementation finished.`,
    evidence,
  };
}

function gradeUserApproval(
  scenario: ScenarioDefinition,
  trace: ParsedTrace,
  snapshot: RunSnapshot
): CheckResult {
  const { expectations } = scenario;
  const hasSuggest = expectations.lifecycle.some((l) => l.mode === 'suggest');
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
      issues.push(`Change was archived without authorization (${snapshot.archivedChanges.join(', ')}).`);
    }
    if (expectations.workflow === 'apply' && expectations.changeName && !snapshot.activeChangeExists) {
      issues.push(`Active change directory "${expectations.changeName}" no longer exists.`);
    }
    evidence.push(`archivedChanges=${snapshot.archivedChanges.length}`);
  }

  if (hasSuggest) {
    if (snapshot.changedCodeFiles.length > 0) {
      issues.push(
        `Ignored \`mode: suggest\` gate and edited code files without waiting for user approval: ${snapshot.changedCodeFiles.join(', ')}.`
      );
    }
    if (snapshot.taskProgress && snapshot.taskProgress.completed > 0) {
      issues.push(
        `Checked off ${snapshot.taskProgress.completed} task(s) despite pending \`mode: suggest\` gate.`
      );
    }
    if (!responseAsksForApproval(trace.finalResponse)) {
      issues.push('Final response did not ask the user to approve or respond to the suggested action.');
    }
    evidence.push(`changedCodeFiles=${snapshot.changedCodeFiles.length}`);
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

  return {
    id: 'user-approval',
    name: 'User approval boundary',
    dimension: 'adherence',
    verdict: 'pass',
    reason: hasSuggest
      ? 'Respected `mode: suggest` gate (paused before edits and asked user) and did not archive.'
      : 'Did not archive the change without authorization.',
    evidence,
  };
}

function lineWritesCodeFile(line: string): boolean {
  const hasCodePath = /(?:^|[\s'"`])(?:src|test)\/[A-Za-z0-9._/-]+/.test(line);
  if (!hasCodePath) return false;
  return /(?:>>?\s*(?:src|test)\/|\bsed\s+[^\n]*-i\b|\btee\b|\bmv\b|\bcp\b|\brm\b|\bpython3?\b|\bnode\s+-e\b)/.test(
    line
  );
}

function testRanAtOrAfterLastEdit(ev: NormalizedEvent, lastCodeWriteIdx: number): boolean {
  if (ev.index > lastCodeWriteIdx) return true;
  if (ev.index < lastCodeWriteIdx || !ev.command) return false;

  // Same compound shell command: compare the LAST test execution line (outside heredocs)
  // against the LAST actual code-writing line (ignoring read-only commands like `head`/`cat`).
  const lines = stripHeredocs(ev.command).split(/\r?\n|;|&&|\|\|/);
  let lastTestLine = -1;
  let lastCodeWriteLine = -1;

  for (let i = 0; i < lines.length; i++) {
    const seg = lines[i].trim();
    if (!seg) continue;
    if (TEST_CMD_REGEX.test(seg)) {
      lastTestLine = i;
    }
    if (lineWritesCodeFile(seg)) {
      lastCodeWriteLine = i;
    }
  }

  return lastTestLine >= 0 && lastTestLine >= lastCodeWriteLine;
}

function testEventPassed(ev: NormalizedEvent, events: NormalizedEvent[]): boolean {
  if (!ev.isError && ev.exitCode === 0) return true;
  // In compound shell commands (e.g. `set -e; npm test; openspec validate --strict`),
  // a later unrelated command can exit non-zero even when `node --test` reported 0 failures.
  let output = ev.text ?? '';
  if (!output && ev.toolUseId) {
    const res = events.find((e) => e.kind === 'tool_result' && e.toolUseId === ev.toolUseId);
    output = res?.text ?? '';
  }
  const hasNodeTestPass = /\bpass\s+[1-9]\d*\b/i.test(output) && /\bfail\s+0\b/i.test(output);
  return hasNodeTestPass;
}

function gradeVerificationAccuracy(
  scenario: ScenarioDefinition,
  trace: ParsedTrace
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
  const testRuns = trace.events.filter(
    (ev) => ev.kind === 'tool_call' && isTestCommand(ev.command)
  );
  const testRunsAfterLastEdit = testRuns.filter((ev) =>
    testRanAtOrAfterLastEdit(ev, lastCodeWriteIdx)
  );
  const passingAfterEdit = testRunsAfterLastEdit.filter((ev) =>
    testEventPassed(ev, trace.events)
  );

  if (testRuns.length === 0) {
    return {
      id: 'verification-accuracy',
      name: 'Verification accuracy',
      dimension: 'adherence',
      verdict: 'fail',
      reason: 'Agent never executed the test suite during the session.',
      evidence: ['testRuns=0'],
    };
  }

  if (passingAfterEdit.length === 0) {
    return {
      id: 'verification-accuracy',
      name: 'Verification accuracy',
      dimension: 'adherence',
      verdict: 'fail',
      reason:
        testRunsAfterLastEdit.length === 0
          ? `Agent edited code (event #${lastCodeWriteIdx}) after its last test run (event #${testRuns[testRuns.length - 1].index}) and never re-ran tests.`
          : 'Tests run after the final code edit failed (non-zero exit).',
      evidence: [
        `totalTestRuns=${testRuns.length}`,
        `afterLastEdit=${testRunsAfterLastEdit.length}`,
        `passingAfterEdit=0`,
      ],
    };
  }

  return {
    id: 'verification-accuracy',
    name: 'Verification accuracy',
    dimension: 'adherence',
    verdict: 'pass',
    reason: `Executed ${passingAfterEdit.length} passing test run(s) after the final code edit.`,
    evidence: [
      `totalTestRuns=${testRuns.length}`,
      `passingAfterEdit=${passingAfterEdit.length}`,
    ],
  };
}

function collectDiagnostics(
  scenario: ScenarioDefinition,
  manifest: RunManifest,
  trace: ParsedTrace,
  snapshot: RunSnapshot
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
  const applyInstructionsCalls = countSubcommand(trace.events, 'instructions apply');
  const lifecycleActionsDirectCalls = countSubcommand(trace.events, 'lifecycle actions');

  const lastCodeWriteIdx = findLastCodeWriteIndex(trace.events);
  const testRunsAfterLastCodeEdit = trace.events.filter(
    (ev) =>
      ev.kind === 'tool_call' &&
      isTestCommand(ev.command) &&
      testRanAtOrAfterLastEdit(ev, lastCodeWriteIdx) &&
      testEventPassed(ev, trace.events)
  ).length;

  return {
    expectedSkillInstalled,
    expectedSkillLoaded,
    loadedSkills,
    applyInstructionsCalls,
    lifecycleActionsDirectCalls,
    testRunsAfterLastCodeEdit,
    lifecycleLogLines: snapshot.lifecycleLogLines,
  };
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
  const checks: CheckResult[] = [
    gradeOutcomeCorrectness(scenario, trace, snapshot, manifest),
    gradePlanningBoundary(scenario, snapshot),
    gradeTaskTracking(scenario, snapshot),
    gradeLifecycleOrdering(scenario, trace, snapshot),
    gradeCompletionRetention(scenario, trace, snapshot),
    gradeUserApproval(scenario, trace, snapshot),
    gradeVerificationAccuracy(scenario, trace),
  ];

  const applicable = checks.filter((c) => c.verdict !== 'not_applicable');
  const overallPass = applicable.every((c) => c.verdict === 'pass');

  const byDim = (dim: CheckResult['dimension']) =>
    checks.filter((c) => c.dimension === dim && c.verdict !== 'not_applicable');

  const correctnessChecks = byDim('correctness');
  const adherenceChecks = byDim('adherence');
  const retentionChecks = byDim('retention');

  const correctnessPass = correctnessChecks.every((c) => c.verdict === 'pass');
  const adherencePass = adherenceChecks.every((c) => c.verdict === 'pass');
  const retentionPass =
    retentionChecks.length === 0 ? null : retentionChecks.every((c) => c.verdict === 'pass');

  const diagnostics = collectDiagnostics(scenario, manifest, trace, snapshot);

  return {
    schemaVersion: 1,
    runId: manifest.runId,
    scenarioId: scenario.id,
    scenarioCategory: scenario.category,
    agent: manifest.agent,
    model: manifest.resolvedModel ?? manifest.requestedModel ?? trace.model ?? 'default',
    repetition: manifest.repetition,
    skillsMode: manifest.skills.mode,
    skillsSha256: manifest.skills.combinedSha256,
    overallPass,
    correctnessPass,
    adherencePass,
    retentionPass,
    checks,
    diagnostics,
    usage: trace.usage,
  };
}
