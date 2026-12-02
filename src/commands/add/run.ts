import { installPackage as defaultInstallPackage, type PackageInstaller } from '../../dependencies/install.js';
import type { ConflictResolution } from '../../plan/apply.js';
import { PromptCancelledError, type Prompter } from '../../prompts/prompter.js';
import type { OpenSharedSkills } from '../../skills/shared.js';
import { findAdditions, formatAdditions, type ProjectAdditions } from './additions.js';
import { addAddon } from './addon.js';
import type { DocsAnswers } from './docs.js';
import { applyAdditions, type AddStatus } from './apply.js';
import { addPackage, type PackageVisibility } from './package.js';
import { addSkill, chooseSkills } from './skill.js';

export type AdditionKind = 'skill' | 'addon' | 'package';

export type AddOptions = {
  directory: string;
  prompter: Prompter;
  kind?: AdditionKind;
  name?: string;
  visibility?: PackageVisibility;
  // add package: directory for the new package.
  path?: string;
  // add addon: where to install a missing addon package.
  scope?: string;
  // add addon: which of the addon's skills to install.
  skills?: string[];
  // add addon docs: the documented package and library name.
  docs?: DocsAnswers;
  // add skill: the package, or package@version, that provides the skill.
  source?: string;
  conflicts?: ConflictResolution;
  installPackage?: PackageInstaller;
  openSharedSkills?: OpenSharedSkills;
};

// Lets the user pick a kind of addition and then the item, offering only kinds that are available.
async function browseAdditions(options: AddOptions, additions: ProjectAdditions): Promise<AddStatus> {
  const { prompter } = options;
  const choices = [
    ...(additions.skills.length > 0 ? [{ value: 'skill' as const, label: 'Skills', hint: 'from installed packages' }] : []),
    ...(additions.addons.length > 0 ? [{ value: 'addon' as const, label: 'Addons', hint: 'integrations and their skills' }] : []),
    ...(additions.canAddPackage ? [{ value: 'package' as const, label: 'Workspace package', hint: 'TypeScript library' }] : []),
  ];

  if (choices.length === 0) {
    prompter.outro('Nothing is available to add.');

    return 'unchanged';
  }

  const kind = await prompter.select({ message: 'What would you like to add?', choices, flag: 'a kind and name, such as jfdevelops add skill <name>' });

  if (kind === 'skill') {
    const skills = await chooseSkills(additions, prompter);
    const status = await applyAdditions(additions, { skills }, prompter, options.conflicts);

    if (status === 'complete') {
      prompter.outro(`Enabled ${skills.map((skill) => skill.name).join(', ')}.`);
    }

    return status;
  }

  if (kind === 'addon') {
    const name = await prompter.select({
      message: 'Which addon should be added?',
      choices: additions.addons.map((addon) => ({ value: addon.name, label: addon.name, hint: addon.isInstalled ? 'installed, not adopted' : addon.description })),
      flag: 'an addon name: jfdevelops add addon <name>',
    });

    return addNamed(options, additions, 'addon', name);
  }

  return addNamed(options, additions, 'package', await prompter.text({ message: 'Package name', placeholder: '@scope/name', flag: 'a package name: jfdevelops add package <name>' }));
}

function addNamed(options: AddOptions, additions: ProjectAdditions, kind: AdditionKind, name: string): Promise<AddStatus> {
  const { directory, prompter, openSharedSkills, conflicts } = options;
  const conflictOptions = conflicts ? { conflicts } : {};

  switch (kind) {
    case 'skill':

      return addSkill(additions, name, prompter, { ...(options.source ? { source: options.source } : {}), ...conflictOptions });
    case 'addon':

      return addAddon({
        directory,
        additions,
        name,
        prompter,
        installPackage: options.installPackage ?? defaultInstallPackage,
        ...(openSharedSkills ? { openSharedSkills } : {}),
        ...(options.scope !== undefined ? { scope: options.scope } : {}),
        ...(options.skills ? { skills: options.skills } : {}),
        ...(options.docs ? { docs: options.docs } : {}),
        ...conflictOptions,
      });
    case 'package':

      return addPackage(additions, name, prompter, {
        ...(options.visibility ? { visibility: options.visibility } : {}),
        ...(options.path !== undefined ? { path: options.path } : {}),
        ...conflictOptions,
      });
  }
}

async function addToProject(options: AddOptions): Promise<AddStatus> {
  const { directory, kind, name, openSharedSkills } = options;
  const additions = await findAdditions(directory, [], openSharedSkills);

  if (kind && name) {

    return addNamed(options, additions, kind, name);
  }

  return browseAdditions(options, additions);
}

/**
 * Adds a skill, addon, or workspace package to a configured project, or browses what is available.
 * Every change is shown as it is applied; only conflicts with existing files are asked about.
 */
export async function runAdd(options: AddOptions): Promise<AddStatus> {
  const { prompter, kind } = options;

  prompter.intro(kind ? `jfdevelops add ${kind}` : 'jfdevelops add');

  try {

    return await addToProject(options);
  } catch (error) {
    if (error instanceof PromptCancelledError) {
      prompter.cancel('Add cancelled. No project files were changed.');

      return 'cancelled';
    }

    prompter.error(error instanceof Error ? error.message : String(error));
    prompter.cancel('Add failed.');

    return 'failed';
  }
}

/** Lists compatible additions without changing anything. */
export async function runAddList({
  directory,
  prompter,
  openSharedSkills,
}: {
  directory: string;
  prompter: Prompter;
  openSharedSkills?: OpenSharedSkills;
}) {
  prompter.intro('jfdevelops add --list');

  try {
    prompter.note(formatAdditions(await findAdditions(directory, [], openSharedSkills)), 'Available additions');
    prompter.outro('Run jfdevelops add <skill|addon|package> <name> to add one.');

    return 'complete' as const;
  } catch (error) {
    prompter.error(error instanceof Error ? error.message : String(error));
    prompter.cancel('Could not list additions.');

    return 'failed' as const;
  }
}
