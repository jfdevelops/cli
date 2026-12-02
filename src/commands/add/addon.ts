import { join } from 'node:path';
import { describePackageInstall, type PackageInstaller } from '../../dependencies/install.js';
import type { ConflictResolution } from '../../plan/apply.js';
import { PromptCancelledError, type Prompter } from '../../prompts/prompter.js';
import type { CatalogSkill } from '../../skills/catalog.js';
import type { OpenSharedSkills } from '../../skills/shared.js';
import { findAdditions, type ProjectAdditions } from './additions.js';
import { resolveAddon, type AddonDefinition } from './addons.js';
import { applyAdditions, type AdditionChanges, type AddStatus } from './apply.js';
import { createDocsSetup, docsAddonName, isDocsSetUp, type DocsAnswers } from './docs.js';
import { chooseSource } from './skill.js';

type AddAddonOptions = {
  directory: string;
  additions: ProjectAdditions;
  name: string;
  prompter: Prompter;
  installPackage: PackageInstaller;
  openSharedSkills?: OpenSharedSkills;
  // Where to install the addon package when it is missing: `.` or a target path.
  scope?: string;
  // Addon skills to install; omitted, every skill the addon provides is offered.
  skills?: string[];
  docs?: DocsAnswers;
  conflicts?: ConflictResolution;
};

function describeScope(scope: string) {

  return scope === '.' ? 'the project root' : scope;
}

async function chooseScope({ additions, prompter, scope: requested }: AddAddonOptions, addon: AddonDefinition) {
  const scopes = [...new Set(['.', ...additions.config.targets.map((target) => target.path)])];

  if (requested !== undefined) {
    const scope = requested.replace(/^\.\/(?=.)/, '').replace(/\/+$/, '') || '.';

    if (!scopes.includes(scope)) {
      throw new Error(`${requested} is not the project root or a target. Use one of: ${scopes.join(', ')}.`);
    }

    if (addon.isRootOnly && scope !== '.') {
      throw new Error(`${addon.package} is installed at the project root only.`);
    }

    return scope;
  }

  if (scopes.length === 1 || addon.isRootOnly) {

    return '.';
  }

  return prompter.select({
    message: `Where should ${addon.package} be installed?`,
    choices: scopes.map((candidate) => ({ value: candidate, label: describeScope(candidate) })),
    initialValue: '.',
    flag: '--scope <path>',
  });
}

// Naming the addon is the decision to install its package, so the install is shown rather than confirmed.
async function installAddon(options: AddAddonOptions, addon: AddonDefinition) {
  const { additions, prompter, installPackage } = options;
  const { project, config } = additions;
  const scope = await chooseScope(options, addon);
  const { packageManager } = config.project;
  // pnpm refuses to add dependencies at a workspace root without --workspace-root.
  const isWorkspaceRoot = scope === '.' && packageManager === 'pnpm' && project.workspace?.source === 'pnpm-workspace.yaml';
  const command = describePackageInstall(packageManager, addon.package, addon.isDevelopment, isWorkspaceRoot);

  prompter.info(`Installing ${addon.package} in ${describeScope(scope)} with \`${command}\`.`);

  await installPackage({ directory: join(project.root, scope), packageManager, packageName: addon.package, isDevelopment: addon.isDevelopment, isWorkspaceRoot });
}

/**
 * Offers each skill once by name, or takes the requested names; when several installed versions provide a skill, the
 * user picks one, as in add skill.
 */
async function chooseAddonSkills(skills: CatalogSkill[], prompter: Prompter, requested: string[] | undefined) {
  if (skills.length === 0) {
    if (requested && requested.length > 0) {
      throw new Error(`This addon does not provide jfdevelops skills, so --skills ${requested.join(',')} cannot be installed.`);
    }

    prompter.info('This addon does not provide jfdevelops skills.');

    return [];
  }

  const names = [...new Set(skills.map((skill) => skill.name))];
  const unknown = (requested ?? []).filter((name) => !names.includes(name));

  if (unknown.length > 0) {
    throw new Error(`This addon does not provide ${unknown.join(', ')}. Available: ${names.join(', ')}.`);
  }

  const selectedNames = requested ?? await prompter.multiselect({
    message: 'Select the addon skills to install',
    choices: names.map((name) => {
      const versions = skills.filter((skill) => skill.name === name).map((skill) => skill.source.version);

      return { value: name, label: name, hint: `${skills[0]?.source.package}@${versions.join(', ')}` };
    }),
    initialValues: names,
    flag: '--skills <list>',
  });
  const selected: CatalogSkill[] = [];

  for (const name of selectedNames) {
    const source = await chooseSource(skills.filter((skill) => skill.name === name), prompter);

    if (source) {
      selected.push(source);
    }
  }

  return selected;
}

// Options, files, and edits an addon sets up beyond recording it; only docs has any.
async function createAddonSetup(addon: AddonDefinition, additions: ProjectAdditions, prompter: Prompter, docs: DocsAnswers = {}): Promise<{ options: Record<string, string> } & AdditionChanges> {
  if (addon.name === docsAddonName) {

    return createDocsSetup(additions, prompter, docs);
  }

  return { options: {} };
}

// Whether an enabled addon still needs its setup, as docs does when it was adopted by init or its setup failed.
function needsSetup(addon: AddonDefinition, options: Record<string, unknown>) {

  return addon.name === docsAddonName && !isDocsSetUp(options);
}

/**
 * Adopts an installed integration, or installs its package first, then records the addon, sets up what it needs, and
 * offers the skills its package provides.
 */
export async function addAddon(options: AddAddonOptions): Promise<AddStatus> {
  const { directory, additions, name, prompter } = options;
  const addon = resolveAddon(name);

  if (!addon) {
    throw new Error(`Unsupported addon: ${name}. Supported: convex, docs, portless, and individual @tanstack/* or @jfdevelops/* libraries.`);
  }

  const enabled = additions.config.addons.find((candidate) => candidate.name === addon.name);

  if (enabled && !needsSetup(addon, enabled.options)) {
    prompter.outro(`${addon.name} is already enabled.`);

    return 'unchanged';
  }

  // A root-only addon installed only in workspace packages is installed at the root as well.
  const isInstalled = additions.integrations.some(
    (integration) => integration.name === addon.name && (!addon.isRootOnly || integration.scopes.includes('.')),
  );

  if (!isInstalled) {
    await installAddon(options, addon);
  }

  try {
    const current = await findAdditions(directory, [addon.name], options.openSharedSkills);
    const skills = await chooseAddonSkills(current.skills.filter((skill) => skill.source.package === addon.package), prompter, options.skills);
    const { options: addonOptions, ...setup } = await createAddonSetup(addon, current, prompter, options.docs);
    const otherAddons = current.config.addons.filter((candidate) => candidate.name !== addon.name);
    const status = await applyAdditions(
      current,
      {
        ...setup,
        skills,
        addons: [...otherAddons, { name: addon.name, options: addonOptions }],
        // Without its options the addon stays unfinished, so running the same command again repeats the setup.
        addonsOnFailedEdits: [...otherAddons, { name: addon.name, options: {} }],
        editRetryHint: `Fix the reported files and run jfdevelops add addon ${addon.name} again.`,
      },
      prompter,
      options.conflicts,
    );

    if (status === 'complete') {
      prompter.outro(`Added ${addon.name}.`);
    }

    return status;
  } catch (error) {
    if (isInstalled) {
      throw error;
    }

    const unrecorded = `${addon.package} was installed, but the addon was not recorded. Run jfdevelops add addon ${addon.name} again to finish, or uninstall the package.`;

    // The install already changed package.json, so the generic "nothing changed" cancellation would be wrong.
    if (error instanceof PromptCancelledError) {
      prompter.cancel(`Add cancelled. ${unrecorded}`);

      return 'cancelled';
    }

    prompter.warn(unrecorded);

    throw error;
  }
}
