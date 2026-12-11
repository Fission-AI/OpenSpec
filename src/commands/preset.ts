/** `openspec preset`: links presets to a project. */

import { addPresets } from '../core/presets/add.js';
import { PresetError } from '../core/presets/errors.js';
import { planExtract } from '../core/presets/extract.js';
import { updatePresets, type UpdatedPresets } from '../core/presets/update.js';
import { resolveRootForCommand } from '../core/root-selection.js';
import { emitFailure } from './shared-output.js';

export async function presetAddCommand(args: string[]): Promise<void> {
  await report(async () => {
    const presets = args.slice(0, -1);
    const repoOrPath = args.at(-1);
    if (presets.length === 0 || repoOrPath === undefined) {
      throw new PresetError(
        'Give at least one preset, and then the repo or path to link it from.',
        'preset_arguments_missing',
        { fix: 'Use: openspec preset add <preset...> <repo-or-path>' }
      );
    }

    const result = await addPresets(await findProject(), presets, repoOrPath, sayDownloading);
    const from = result.sha ? `${result.from} at ${result.sha}` : result.from;
    if (result.added.length > 0) {
      console.log(`Linked ${result.added.join(', ')} from ${from}.`);
    }
    if (result.alreadyLinked.length > 0) {
      console.log(`Already linked from ${from}: ${result.alreadyLinked.join(', ')}.`);
    }
    for (const { name, path } of result.replaced) {
      console.log(`Replaced the link to ${name} in ${path}.`);
    }
    if (result.newDefault) {
      const { preset, insteadOf } = result.newDefault;
      console.log(`New changes now use the preset ${preset} instead of the schema ${insteadOf}.`);
    }
  });
}

export async function presetUpdateCommand(repo?: string): Promise<void> {
  await report(async () => {
    const updates = await updatePresets(await findProject(), repo, sayDownloading);
    console.log(
      updates.length > 0
        ? updates.map(describeUpdate).join('\n\n')
        : "There's nothing to update. This project doesn't link any presets from a repo."
    );
  });
}

export async function presetExtractCommand(name: string, folder: string): Promise<void> {
  await report(async () => {
    const root = await resolveRootForCommand({}, { allowImplicitRoot: false });
    const plan = await planExtract(root!, name, folder);
    for (const step of plan.steps) {
      step();
    }

    console.log(`Created the preset ${name}: ${plan.presetPath}`);
    if (plan.updatedChanges.length > 0) {
      console.log(`Changes that now use it: ${plan.updatedChanges.join(', ')}`);
    }
    if (plan.changesLosingSettings.length > 0) {
      console.error(
        `Warning: these changes no longer get the project's ${plan.movedSettings.join(', ')}: ${plan.changesLosingSettings.join(', ')}`
      );
    }
    console.log(
      `\nThe preset is linked by its path, which works only on this machine. ` +
        `Once you push ${plan.folder} to a git repo, link it from there:\n` +
        `  openspec preset add ${name} <repo>`
    );
  });
}

/** Describes an update in Markdown, so that it can go in a pull request description. */
function describeUpdate({ repo, from, to, presets, changes }: UpdatedPresets): string {
  if (from === to) {
    return `${repo} is already up to date.`;
  }
  const moved = `Updated ${repo}\nfrom ${from}\nto ${to}`;
  const names = presets.join(', ');
  if ('unknown' in changes) {
    return `${moved}\n\nCan't show what changed in ${names}. ${changes.unknown}`;
  }
  if (changes.diff === '') {
    return `${moved}\n\nNo changes to ${names}.`;
  }
  // Longer than any fence in the diff, because templates are Markdown too.
  const longest = Math.max(2, ...[...changes.diff.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  // The diff can have a change that leaves content the same, such as a file's mode.
  const changed = changes.changed.length > 0 ? changes.changed.join(', ') : names;
  return `${moved}\n\nChanges to ${changed}:\n\n${fence}diff\n${changes.diff.trimEnd()}\n${fence}`;
}

/** Finds the project, even if it has broken links that these commands can fix. */
async function findProject(): Promise<string> {
  const root = await resolveRootForCommand({}, { allowImplicitRoot: false, preparePresets: false });
  return root!.path; // Null only in JSON output.
}

function sayDownloading(repo: string): void {
  console.error(`Downloading the preset collection ${repo}...`);
}

async function report(command: () => Promise<void>): Promise<void> {
  try {
    await command();
  } catch (error) {
    emitFailure(false, {}, error, 'preset_error');
  }
}
