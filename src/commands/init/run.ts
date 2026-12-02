import { parseProjectConfig } from '../../config/read.js';
import { writeProjectConfig } from '../../config/write.js';
import { describeDevelopmentDependency, installDevelopmentDependency, type DependencyInstaller } from '../../dependencies/install.js';
import { detectIntegrations } from '../../detect/integration.js';
import type { PackageManagerName } from '../../detect/package-manager.js';
import { detectProject, type ProjectDetection } from '../../detect/project.js';
import { createInstructionEdits } from '../../instructions/edits.js';
import { applyChangePlan } from '../../plan/apply.js';
import { createChangePlan } from '../../plan/create.js';
import type { ConflictResolution } from '../../plan/apply.js';
import { PromptCancelledError, type Prompter } from '../../prompts/prompter.js';
import { agentNames, detectAgents, type AgentName } from '../../skills/agents.js';
import type { SkillCatalog } from '../../skills/catalog.js';
import { createSkillInstallFiles } from '../../skills/files.js';
import { describeEnabledSkills } from '../../skills/listing.js';
import {
  buildSkillCatalogWithSharedSkills,
  openSharedSkillsFromMain,
  sharedSkillsPackageName,
  type OpenSharedSkills,
} from '../../skills/shared.js';
import { chooseAgents } from '../agents.js';
import { renderPlanTree, reportApplyResult, resolveConflicts } from '../review.js';
import { createInitConfig } from './config.js';
import { confirmIntegrations, filterAddonSkills, resolveIntegrations } from './integrations.js';
import { findMissingSourceSkills, findUnresolvedVersionSkills, resolveSkills, selectSkills } from './skills.js';
import { chooseTargets } from './targets.js';

/** Answers given as flags. Each one that is set is used as is; the rest are asked, or take their defaults. */
export type InitAnswers = {
  packageManager?: PackageManagerName;
  agents?: AgentName[];
  addons?: string[];
  skills?: string[];
  // Kinds by target path, overriding detection.
  targets?: Map<string, 'app' | 'library'>;
};

export type InitOptions = {
  directory: string;
  version: string;
  prompter: Prompter;
  answers?: InitAnswers;
  // Applied to every conflict with an existing file instead of asking about each.
  conflicts?: ConflictResolution;
  installDependency?: DependencyInstaller;
  openSharedSkills?: OpenSharedSkills;
};

export type InitStatus = 'complete' | 'incomplete' | 'unchanged' | 'cancelled' | 'failed';

const packageManagers: PackageManagerName[] = ['pnpm', 'npm', 'yarn', 'bun'];

function hasDependency(project: ProjectDetection, packageName: string) {
  const { dependencies, devDependencies, optionalDependencies } = project.manifest;

  return packageName in { ...dependencies, ...devDependencies, ...optionalDependencies };
}

async function choosePackageManager(project: ProjectDetection, prompter: Prompter, requested: PackageManagerName | undefined) {
  if (project.packageManager) {
    if (requested && requested !== project.packageManager.name) {
      throw new Error(`This project uses ${project.packageManager.name}; --package-manager ${requested} does not match.`);
    }

    return project.packageManager.name;
  }

  // A recorded package manager is the project's earlier answer, so it is not asked again.
  const answer = requested ?? project.config?.project.packageManager;

  if (answer) {

    return answer;
  }

  return prompter.select({
    message: 'Which package manager does this project use?',
    choices: packageManagers.map((name) => ({ value: name, label: name })),
    flag: `--package-manager <${packageManagers.join('|')}>`,
  });
}

function reportCatalog(catalog: SkillCatalog, prompter: Prompter) {
  for (const problem of catalog.problems) {
    prompter.warn(`${problem.package}: ${problem.message}`);
  }

  if (catalog.missingDependencies.length > 0) {
    const names = [...new Set(catalog.missingDependencies.map((dependency) => dependency.name))];

    prompter.warn(`Not installed, so their skills cannot be discovered: ${names.join(', ')}. Install dependencies and run init again to include them.`);
  }

  if (catalog.skills.length === 0) {
    prompter.info('No installed packages declare jfdevelops skills.');
  }
}

async function adoptProject({
  directory,
  version,
  prompter,
  answers = {},
  conflicts,
  installDependency = installDevelopmentDependency,
  openSharedSkills = openSharedSkillsFromMain,
}: InitOptions): Promise<InitStatus> {
  const project = await detectProject(directory);
  const checkout = await openSharedSkills();

  try {
    for (const warning of project.warnings) {
      prompter.warn(warning);
    }

    const packageManager = await choosePackageManager(project, prompter, answers.packageManager);
    const targets = await chooseTargets(project.targets, answers.targets ?? new Map(), prompter, project.config?.targets);
    const scopes = ['.', ...targets.map((target) => target.path)];
    const integrations = await detectIntegrations(project.root, scopes);
    // Flags answer a question outright; without them, a terminal asks and --yes takes the defaults.
    const addons =
      answers.addons !== undefined || !prompter.isInteractive
        ? resolveIntegrations(integrations, project.config?.addons ?? [], answers.addons, prompter, Boolean(project.config))
        : await confirmIntegrations(integrations, project.config?.addons ?? [], prompter);
    const discoveredCatalog = await buildSkillCatalogWithSharedSkills(project.root, scopes, checkout);
    const catalog = filterAddonSkills(discoveredCatalog, integrations, addons);

    reportCatalog(catalog, prompter);
    prompter.info(`Shared convention skills from ${sharedSkillsPackageName} main at ${checkout.revision}.`);

    const enabledSkills = project.config?.skills ?? [];
    // Checked against every installed package, so skills of a deselected addon are removed rather than treated as missing.
    const missingSourceSkills = findMissingSourceSkills(discoveredCatalog, enabledSkills);

    for (const skill of missingSourceSkills) {
      prompter.warn(`${skill.name} is enabled but ${skill.source.package} is not installed; its files are left as they are.`);
    }

    // A run that cannot ask never picks between versions, so these keep their files and record.
    const unresolvedSkills = answers.skills === undefined && !prompter.isInteractive ? findUnresolvedVersionSkills(catalog, enabledSkills) : [];

    for (const skill of unresolvedSkills) {
      prompter.warn(`${skill.name} is enabled from ${skill.source.package}@${skill.source.version}, but only other versions are installed; its files are left as they are. Run jfdevelops skills sync in a terminal to choose one.`);
    }

    const selectedSkills =
      answers.skills !== undefined || !prompter.isInteractive
        ? resolveSkills(catalog, enabledSkills, answers.skills, prompter, Boolean(project.config))
        : await selectSkills(catalog, enabledSkills, prompter);
    const detectedAgents = detectAgents(project.root);
    const agents =
      answers.agents ??
      (prompter.isInteractive
        ? await chooseAgents(prompter, project.config?.agents ?? (detectedAgents.length > 0 ? detectedAgents : [...agentNames]))
        : (project.config?.agents ?? [...agentNames]));
    const keptSkills = [...missingSourceSkills, ...unresolvedSkills];
    const keptNames = new Set(keptSkills.map((skill) => skill.name));
    const ownerNames = new Set([...selectedSkills, ...enabledSkills].map((skill) => skill.name).filter((name) => !keptNames.has(name)));
    const files = (await Promise.all(selectedSkills.map((skill) => createSkillInstallFiles(skill, agents)))).flat();
    const plan = await createChangePlan({
      projectRoot: project.root,
      managedFiles: project.config?.managedFiles ?? [],
      files,
      edits: createInstructionEdits(
        [
          ...selectedSkills,
          ...missingSourceSkills.map((skill) => ({ name: skill.name, description: `${skill.source.package} is not installed` })),
          ...describeEnabledSkills(unresolvedSkills, catalog.skills),
        ],
        project.agentFiles,
        agents,
      ),
      owners: [...ownerNames].map((name) => ({ type: 'skill' as const, name })),
    });
    const configOptions = { existing: project.config, version, name: project.name, packageManager, targets, addons, agents, selectedSkills, keptSkills };
    const plannedConfig = parseProjectConfig(createInitConfig({ ...configOptions, managedFiles: plan.managedFiles }));
    const isConfigChanged = JSON.stringify(plannedConfig) !== JSON.stringify(project.config);
    const dependencies = [
      { packageName: '@jfdevelops/cli', version },
      // Skill content always comes from main; the package records the shared skills a project depends on.
      { packageName: sharedSkillsPackageName, version: 'latest' },
    ].filter(({ packageName }) => !hasDependency(project, packageName));
    const isWorkspaceRoot = packageManager === 'pnpm' && project.workspace?.source === 'pnpm-workspace.yaml';

    if (!plan.hasChanges && !isConfigChanged && dependencies.length === 0) {
      prompter.outro('Already up to date. No changes needed.');

      return 'unchanged';
    }

    const plannedChanges = [renderPlanTree(project.root, plan, isConfigChanged)];

    for (const { packageName, version: dependencyVersion } of dependencies) {
      plannedChanges.push(`Install development dependency: ${describeDevelopmentDependency(packageManager, packageName, dependencyVersion, isWorkspaceRoot)}`);
    }

    prompter.note(plannedChanges.join('\n'), 'Planned changes');

    const resolutions = await resolveConflicts(plan, prompter, conflicts);
    const result = await applyChangePlan({ projectRoot: project.root, plan, resolutions });

    let dependencyError: unknown;

    for (const { packageName, version } of dependencies) {
      try {
        await installDependency({ directory: project.root, packageManager, packageName, version, isWorkspaceRoot });
      } catch (error) {
        dependencyError = error;
        prompter.error(`Could not install ${packageName}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    await writeProjectConfig(project.root, createInitConfig({ ...configOptions, managedFiles: result.managedFiles }));
    reportApplyResult(result, prompter);

    if (!result.isComplete || dependencyError) {
      prompter.outro('Init finished with errors. Run it again to retry the failed files.');

      return 'incomplete';
    }

    prompter.outro('Project initialized.');

    return 'complete';
  } finally {
    await checkout.close();
  }
}

/**
 * Adopts an existing project: detects it, settles targets, integrations, skills, and agents from flags or questions,
 * shows the planned changes, asks only about conflicts with existing files, then applies the plan and records it in
 * jfdevelops.json.
 */
export async function runInit(options: InitOptions): Promise<InitStatus> {
  const { prompter } = options;

  prompter.intro('jfdevelops init');

  try {

    return await adoptProject(options);
  } catch (error) {
    if (error instanceof PromptCancelledError) {
      prompter.cancel('Init cancelled. No files were changed.');

      return 'cancelled';
    }

    prompter.error(error instanceof Error ? error.message : String(error));
    prompter.cancel('Init failed.');

    return 'failed';
  }
}
