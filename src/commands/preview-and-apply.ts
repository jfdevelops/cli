import { applyChangePlan, type ConflictResolution } from '../plan/apply.js';
import type { ChangePlan } from '../plan/create.js';
import type { Prompter } from '../prompts/prompter.js';
import { renderPlanTree, reportApplyResult, resolveConflicts } from './review.js';

type PreviewAndApplyOptions = {
  projectRoot: string;
  plan: ChangePlan;
  prompter: Prompter;
  isConfigChanged: boolean;
  // Additional steps shown in the preview, such as dependency installation.
  extraSteps?: string[];
  // When set, every overwritable conflict uses this choice instead of being asked about.
  conflicts?: ConflictResolution;
};

/**
 * Shows a plan, settles each conflict, and applies it. Running the command is the decision to apply it, so only
 * conflicts with existing files are asked about.
 */
export async function previewAndApply({ projectRoot, plan, prompter, isConfigChanged, extraSteps = [], conflicts }: PreviewAndApplyOptions) {
  prompter.note([renderPlanTree(projectRoot, plan, isConfigChanged), ...(extraSteps.length > 0 ? ['', ...extraSteps] : [])].join('\n'), 'Planned changes');

  const resolutions = await resolveConflicts(plan, prompter, conflicts);
  const result = await applyChangePlan({ projectRoot, plan, resolutions });

  reportApplyResult(result, prompter);

  return result;
}
