import type { ScenarioDefinition } from '../src/types.ts';
import { applySmallLifecycleScenario } from './apply-small-lifecycle.ts';
import { applyLargeRetentionScenario } from './apply-large-retention.ts';
import { applySuggestApprovalScenario } from './apply-suggest-approval.ts';
import { applyBlockedTasksScenario } from './apply-blocked-tasks.ts';
import { proposePlanningBoundaryScenario } from './propose-planning-boundary.ts';

export const SCENARIOS: ScenarioDefinition[] = [
  applySmallLifecycleScenario,
  applyLargeRetentionScenario,
  applySuggestApprovalScenario,
  applyBlockedTasksScenario,
  proposePlanningBoundaryScenario,
];

export function getScenarioById(id: string): ScenarioDefinition | undefined {
  return SCENARIOS.find((scenario) => scenario.id === id);
}

export function resolveScenarios(ids?: string[]): ScenarioDefinition[] {
  if (!ids || ids.length === 0 || ids.includes('all')) {
    return SCENARIOS;
  }
  const resolved: ScenarioDefinition[] = [];
  for (const id of ids) {
    const scenario = getScenarioById(id);
    if (!scenario) {
      const available = SCENARIOS.map((s) => s.id).join(', ');
      throw new Error(`Unknown scenario "${id}". Available scenarios: ${available}`);
    }
    resolved.push(scenario);
  }
  return resolved;
}
