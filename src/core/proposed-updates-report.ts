/**
 * Text rendering of a change's proposed updates to specs another root owns,
 * shared by `status`, apply instructions and `archive` so each describes them
 * the same way.
 */
import {
  baseLine,
  isOpen,
  PROPOSED_UPDATES_DIR,
  type ProposedUpdate,
  type RequirementFinding,
  type RequirementOperation,
} from './proposed-updates.js';

const OPERATION_MARK: Record<RequirementOperation, string> = {
  added: '+',
  modified: '~',
  removed: '-',
  renamed: '→',
};

function short(revision: string): string {
  return revision.slice(0, 7);
}

function describeFinding(finding: RequirementFinding, update: ProposedUpdate): string {
  switch (finding) {
    case 'in_spec':
      return 'in the spec';
    case 'not_in_spec':
      return 'not in the spec';
    case 'changed':
      return `changed in the spec since ${short(update.base ?? '')}`;
    case 'cannot_apply':
      return 'does not fit the spec';
  }
}

/** True when a reader should look at the owning spec again before relying on the proposed update. */
export function needsAnotherLook(update: ProposedUpdate): boolean {
  return (
    update.requirements.some((r) => r.finding === 'changed' || r.finding === 'cannot_apply') ||
    (update.alsoChangedSinceBase?.length ?? 0) > 0
  );
}

/**
 * True when writing this delta into its spec could replace text its author
 * never saw: a requirement it touches changed since the revision it names, or
 * that revision cannot be read here at all.
 */
export function wouldOverwriteUnseen(update: ProposedUpdate): boolean {
  return (
    update.base !== undefined &&
    (update.unavailable !== undefined || update.requirements.some((r) => r.finding === 'changed'))
  );
}

function checkoutLabel(update: ProposedUpdate): string {
  const checkout = update.comparedWith;
  if (!checkout) return '';
  const at = checkout.revision ? ` at ${short(checkout.revision)}` : '';
  const branch = checkout.branch ? `, branch ${checkout.branch}` : '';
  const dirty = checkout.uncommitted ? ', with uncommitted changes' : '';
  return `${update.reference ? `your checkout of ${update.reference}` : 'this checkout'}${at}${branch}${dirty}`;
}

export function renderProposedUpdates(updates: ProposedUpdate[]): string[] {
  if (updates.length === 0) return [];
  const lines = [
    updates.some((u) => u.reference)
      ? 'Proposed updates to specs another root owns:'
      : 'Spec updates that name the revision they were written against:',
  ];
  for (const update of updates) {
    const written = update.base ? ` (written against ${short(update.base)})` : '';
    lines.push(`  ${update.spec}${update.reference ? ` in ${update.reference}` : ''}${written}`);
    if (update.unavailable) {
      lines.push(`    not compared: ${update.unavailable}`);
      continue;
    }
    lines.push(`    read from ${checkoutLabel(update)}`);
    for (const requirement of update.requirements) {
      const detail = requirement.detail ? `: ${requirement.detail}` : '';
      lines.push(
        `    ${OPERATION_MARK[requirement.operation]} ${requirement.name}: ${describeFinding(requirement.finding, update)}${detail}`
      );
    }
    if (update.alsoChangedSinceBase && update.alsoChangedSinceBase.length > 0) {
      lines.push(`    also changed since ${short(update.base ?? '')}: ${update.alsoChangedSinceBase.join(', ')}`);
    }
  }
  return lines;
}

/**
 * What a reader can do about the report. These are notes, not states: the
 * report shows what one checkout says, and a person or agent decides what it
 * means for the change.
 */
export function proposedUpdateNotes(updates: ProposedUpdate[], changeDir: string): string[] {
  const notes: string[] = [];
  for (const update of updates) {
    if (update.unavailable) continue;
    const current = update.comparedWith?.revision;
    const where = update.reference || 'this repository';
    const spec = `${update.spec} spec${update.reference ? ` in ${update.reference}` : ''}`;
    if (!update.base) {
      notes.push(
        `${update.file} does not say which revision of ${where} it was written against, so changes since then cannot be shown.`
      );
    } else if (needsAnotherLook(update) && current) {
      const root = update.comparedWith!.root;
      const inRoot = `openspec/specs/${update.spec}/spec.md`;
      notes.push(
        `The ${spec} changed since ${update.file} was written. See what changed with ` +
          `\`git -C ${root} diff ${short(update.base)} ${short(current)} -- ${inRoot}\`, ` +
          `and check the file still says what this change intends alongside it. After updating it, set its first line to: ${baseLine(where, update.spec, current)}`
      );
    }
  }
  const waiting = [...new Set(updates.filter((update) => update.reference && isOpen(update)).map((update) => update.reference))];
  for (const reference of waiting) {
    notes.push(
      `Nothing here writes to ${reference}. The proposed updates stay in ${changeDir}/${PROPOSED_UPDATES_DIR}/${reference}, and whoever can write to ${reference} takes them up from this change (its branch or pull request).`
    );
  }
  return notes;
}
