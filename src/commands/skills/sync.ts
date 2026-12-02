import { parseProjectConfig } from '../../config/read.js';
import type { ManagedFile, ProjectConfig } from '../../config/schema.js';
import { writeProjectConfig } from '../../config/write.js';
import type { ConflictResolution } from '../../plan/apply.js';
import { PromptCancelledError, type Prompter } from '../../prompts/prompter.js';
import type { CatalogSkill } from '../../skills/catalog.js';
import { openSharedSkillsFromMain, type OpenSharedSkills } from '../../skills/shared.js';
import { previewAndApply } from '../preview-and-apply.js';
import { inspectSkills, type InspectSkillsOptions, type SkillsInspection } from './inspect.js';

export type SkillsSyncStatus = 'complete' | 'incomplete' | 'unchanged' | 'cancelled' | 'failed';

/**
 * Records installed source versions for synchronized skills and drops removed skills once none of
 * their files remain managed; kept or failed removals stay enabled so their records stay valid.
 */
function createSyncConfig(config: ProjectConfig, sources: CatalogSkill[], removedSkills: string[], managedFiles: ManagedFile[]) {
  const sourcesByName = new Map(sources.map((source) => [source.name, source]));
  const ownerNames = new Set(managedFiles.flatMap((file) => (file.owner.type === 'skill' ? [file.owner.name] : [])));
  const skills = config.skills
    .filter((skill) => !removedSkills.includes(skill.name) || ownerNames.has(skill.name))
    .map((skill) => {
      const source = sourcesByName.get(skill.name);

      return source ? { ...skill, source: source.source } : skill;
    });

  return { ...config, skills, managedFiles };
}

// Removing a skill deletes files, so a run that cannot ask keeps them unless --remove-missing was passed.
async function chooseRemovedSkills(missing: Array<{ name: string; package: string }>, prompter: Prompter, isRemovingMissing: boolean) {
  const names = missing.map((skill) => skill.name);

  if (names.length === 0 || isRemovingMissing) {

    return names;
  }

  if (!prompter.isInteractive) {
    prompter.warn(`Kept skills whose source package is no longer installed: ${names.join(', ')}. Pass --remove-missing to remove them.`);

    return [];
  }

  return prompter.multiselect({
    message: 'These skills come from packages that are no longer installed. Which should be removed?',
    choices: missing.map((skill) => ({ value: skill.name, label: skill.name, hint: skill.package })),
    initialValues: names,
  });
}

// Asks which installed version to use for each skill that has more than one; unchosen skills stay as they are.
async function chooseVersions(inspection: SkillsInspection, prompter: Prompter) {
  const selectedVersions: Record<string, string> = {};

  for (const status of inspection.statuses.filter((candidate) => candidate.state === 'ambiguous')) {
    const candidates = inspection.candidatesByName.get(status.name) ?? [];
    const version = await prompter.select({
      message: `${status.name} is installed in more than one version. Which should be used?`,
      choices: [
        ...candidates.map((candidate) => ({
          value: candidate.source.version,
          label: `${candidate.source.package}@${candidate.source.version}`,
          hint: candidate.scopes.map((scope) => (scope === '.' ? 'project root' : scope)).join(', '),
        })),
        { value: 'keep', label: `Keep ${status.recordedVersion}` },
      ],
      initialValue: 'keep',
    });

    if (version !== 'keep') {
      selectedVersions[status.name] = version;
    }
  }

  return selectedVersions;
}

type SkillsSyncOptions = {
  directory: string;
  prompter: Prompter;
  skillNames?: string[];
  openSharedSkills?: InspectSkillsOptions['openSharedSkills'];
  // Applied to every locally edited copy instead of asking about each.
  conflicts?: ConflictResolution;
  // Removes every skill whose source package is gone instead of asking.
  isRemovingMissing?: boolean;
};

async function syncSkills({ directory, prompter, skillNames, openSharedSkills, conflicts, isRemovingMissing = false }: SkillsSyncOptions): Promise<SkillsSyncStatus> {
  const inspectOptions = {
    ...(skillNames ? { skillNames } : { includeRequiredShared: true }),
    ...(openSharedSkills ? { openSharedSkills } : {}),
  };
  const initial = await inspectSkills(directory, inspectOptions);

  if (skillNames) {
    const unknown = skillNames.filter((name) => !initial.config.skills.some((skill) => skill.name === name));

    if (unknown.length > 0) {
      throw new Error(`Unknown enabled skills: ${unknown.join(', ')}`);
    }

    initial.statuses = initial.statuses.filter((status) => skillNames.includes(status.name));
  }

  for (const problem of initial.catalog.problems) {
    prompter.warn(`${problem.package}: ${problem.message}`);
  }

  const removedSkills = await chooseRemovedSkills(initial.statuses.filter((status) => status.state === 'missing-source'), prompter, isRemovingMissing);
  const selectedVersions = await chooseVersions(initial, prompter);
  const hasChoices = removedSkills.length > 0 || Object.keys(selectedVersions).length > 0;
  const { project, config, sources, plan } = hasChoices
    ? await inspectSkills(directory, { removedSkills, selectedVersions, ...inspectOptions })
    : initial;
  const plannedConfig = parseProjectConfig(createSyncConfig(config, sources, removedSkills, plan.managedFiles));
  // Compare with the on-disk config; `config` may already include newly required shared skills.
  const isConfigChanged = JSON.stringify(plannedConfig) !== JSON.stringify(project.config);

  if (!plan.hasChanges && !isConfigChanged) {
    prompter.outro('Skills are already in sync.');

    return 'unchanged';
  }

  const result = await previewAndApply({ projectRoot: project.root, plan, prompter, isConfigChanged, ...(conflicts ? { conflicts } : {}) });

  await writeProjectConfig(project.root, createSyncConfig(config, sources, removedSkills, result.managedFiles));

  if (!result.isComplete) {
    prompter.outro('Sync finished with errors. Run it again to retry the failed files.');

    return 'incomplete';
  }

  prompter.outro('Skills synchronized.');

  return 'complete';
}

/**
 * Updates unchanged skill copies to the installed source versions, offers to remove skills whose
 * source package is gone, and asks before replacing or deleting locally edited copies unless a
 * conflict policy is given. Shared convention skills are refreshed from jfdevelops/skills main; a
 * full sync also installs any required skills that are not enabled yet.
 */
export async function runSkillsSync(options: SkillsSyncOptions): Promise<SkillsSyncStatus> {
  const { prompter } = options;

  prompter.intro('jfdevelops skills sync');

  try {

    return await syncSkills(options);
  } catch (error) {
    if (error instanceof PromptCancelledError) {
      prompter.cancel('Sync cancelled. No skill copies were changed.');

      return 'cancelled';
    }

    prompter.error(error instanceof Error ? error.message : String(error));
    prompter.cancel('Sync failed.');

    return 'failed';
  }
}
