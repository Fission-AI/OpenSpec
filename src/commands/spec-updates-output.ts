/**
 * Human-readable rendering of a change's proposed spec updates, shared by
 * `status`, `sync` and `rebase` so the three always describe a delta the same way.
 */
import path from 'path';

import chalk from 'chalk';

import {
  describeSpecOwner,
  type RequirementOperation,
  type RequirementUpdateState,
  type SpecUpdateState,
  type SpecUpdateStatus,
} from '../core/spec-updates.js';

const OPERATION_MARK: Record<RequirementOperation, string> = {
  added: '+',
  modified: '~',
  removed: '-',
  renamed: '→',
};

function short(revision: string): string {
  return revision.slice(0, 7);
}

function colorState(state: SpecUpdateState): string {
  switch (state) {
    case 'accepted':
      return chalk.green(state);
    case 'pending':
      return chalk.cyan(state);
    default:
      return chalk.yellow(state);
  }
}

export function printSpecUpdates(updates: SpecUpdateStatus[]): void {
  console.log('Spec updates:');
  for (const update of updates) {
    const planned = update.plannedAgainst ? `, planned against ${short(update.plannedAgainst)}` : '';
    const moved = update.ownerRevision ? `, ${update.owner} is now at ${short(update.ownerRevision)}` : '';
    console.log(`  ${describeSpecOwner(update)}: ${colorState(update.state)}${planned}${moved}`);
    if (update.detail) {
      console.log(`    ${update.detail}`);
    }
    for (const requirement of update.requirements) {
      const detail = requirement.detail ? `, ${requirement.detail}` : '';
      console.log(
        `    ${OPERATION_MARK[requirement.operation]} ${requirement.name}: ${colorState(requirement.state)}${detail}`
      );
    }
  }
}

function has(updates: SpecUpdateStatus[], state: RequirementUpdateState, referenced: boolean): SpecUpdateStatus[] {
  return updates.filter(
    (update) => (update.owner !== null) === referenced && update.requirements.some((r) => r.state === state)
  );
}

/**
 * What to do about the updates that need someone: reconcile the ones that
 * moved, and hand the pending ones to the root that owns the spec.
 */
export function specUpdateNextSteps(
  updates: SpecUpdateStatus[],
  change: { name: string; dir: string }
): string[] {
  const steps: string[] = [];
  const unsettled = updates.filter((update) => update.state === 'stale' || update.state === 'conflict');
  if (unsettled.length > 0) {
    steps.push(
      `Reconcile ${unsettled.map((update) => update.delta).join(', ')}: read the current spec, ` +
        `update the delta so it keeps what was accepted since, then run: openspec rebase ${change.name}`
    );
  }
  for (const update of updates) {
    // The owning repo moved since planning. The per-requirement states only
    // cover requirements this change touches, so point at the rest of the spec.
    if (!update.ownerRevision || !update.plannedAgainst || !update.ownerPath || !update.specPath) continue;
    if (update.state === 'accepted') continue;
    steps.push(
      `${update.owner} changed since ${update.delta} was planned. Check the rest of the spec still agrees with this change: ` +
        `git -C ${update.ownerPath} diff ${short(update.plannedAgainst)} -- ${path.relative(update.ownerPath, update.specPath)}`
    );
  }
  // `openspec sync` refuses a change with unsettled updates, so only owners with nothing to reconcile get the hand-off.
  const blocked = new Set(unsettled.map((update) => update.owner));
  const owners = [...new Set(has(updates, 'pending', true).map((update) => update.owner))].filter(
    (owner) => !blocked.has(owner)
  );
  for (const owner of owners) {
    steps.push(
      `Propose the pending updates to ${owner}: in a ${owner} checkout on its own branch, run: openspec sync ${change.dir}`
    );
  }
  return steps;
}
