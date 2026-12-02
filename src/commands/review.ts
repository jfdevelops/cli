import { basename } from 'node:path';
import { canOverwrite, type ApplyResult, type ConflictResolution } from '../plan/apply.js';
import type { ChangePlan, ConflictReason } from '../plan/create.js';
import { formatChangeDiff } from '../plan/diff.js';
import type { Prompter } from '../prompts/prompter.js';
import { renderFileTree, type TreeEntry } from './tree.js';

const reasonDescriptions: Record<ConflictReason, string> = {
  'locally-edited': 'was edited after the CLI last wrote it',
  unmanaged: 'already exists and is not managed by the CLI',
  'owned-elsewhere': 'is managed for something outside this setup',
  'edited-before-removal': 'is no longer needed but was edited after the CLI wrote it',
  'not-a-file': 'is a directory or link, not a file',
};

// Every change that would alter the project, tagged with its action.
export function listPlannedEntries(plan: ChangePlan, isConfigChanged: boolean): TreeEntry[] {
  const entries = plan.changes.filter((change) => change.action !== 'unchanged').map((change) => ({ path: change.path, note: change.action }));

  return isConfigChanged ? [...entries, { path: 'jfdevelops.json', note: 'write' }] : entries;
}

// The planned changes drawn as a folder tree, with the project root named by its directory.
export function renderPlanTree(projectRoot: string, plan: ChangePlan, isConfigChanged: boolean) {

  return renderFileTree(basename(projectRoot), listPlannedEntries(plan, isConfigChanged));
}

/**
 * Shows each conflict with its diff and asks whether to keep the current file or apply the planned
 * content. Conflicts that cannot be overwritten are reported and kept. When policy is set, every
 * overwritable conflict uses that choice without prompting; answering by defaults keeps the file.
 */
export async function resolveConflicts(plan: ChangePlan, prompter: Prompter, policy?: ConflictResolution) {
  const resolutions: Record<string, ConflictResolution> = {};

  for (const conflict of plan.conflicts) {
    if (conflict.action !== 'conflict') {
      continue;
    }

    const description = `${conflict.path} ${reasonDescriptions[conflict.reason]}`;

    if (!canOverwrite(conflict.reason)) {
      prompter.warn(`${description}; it will be left unchanged.`);
      resolutions[conflict.path] = 'keep';
      continue;
    }

    prompter.note(formatChangeDiff(conflict.path, conflict.current, conflict.desired), description);

    if (policy) {
      resolutions[conflict.path] = policy;
      continue;
    }

    resolutions[conflict.path] = await prompter.select({
      message: `How should ${conflict.path} be handled?`,
      choices: [
        { value: 'keep', label: 'Keep the current file' },
        { value: 'overwrite', label: conflict.desired === undefined ? 'Delete it' : 'Replace it with the planned content' },
      ],
      initialValue: 'keep',
      flag: '--conflicts <keep|overwrite>',
    });
  }

  return resolutions;
}

export function reportApplyResult(result: ApplyResult, prompter: Prompter) {
  if (result.applied.length > 0) {
    prompter.success(`Applied ${result.applied.length} change${result.applied.length === 1 ? '' : 's'}.`);
  }

  if (result.skipped.length > 0) {
    prompter.info(`Kept unchanged: ${result.skipped.map((file) => file.path).join(', ')}`);
  }

  for (const file of result.failed) {
    prompter.error(`${file.path}: ${file.message}`);
  }
}
