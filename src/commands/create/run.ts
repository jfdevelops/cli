import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseProjectConfig, projectConfigFileName } from '../../config/read.js';
import { packageNameSchema } from '../../config/schema.js';
import { writeProjectConfig } from '../../config/write.js';
import { describeDevelopmentDependency, installDevelopmentDependency, type DependencyInstaller } from '../../dependencies/install.js';
import type { PackageManagerName } from '../../detect/package-manager.js';
import { createInstructionEdits } from '../../instructions/edits.js';
import { applyChangePlan, type AppliedAction, type ConflictResolution } from '../../plan/apply.js';
import { createChangePlan } from '../../plan/create.js';
import { refreshManagedFiles } from '../../plan/refresh.js';
import { askValidText } from '../../prompts/ask-valid.js';
import { PromptCancelledError, type Prompter } from '../../prompts/prompter.js';
import { agentNames, type AgentName } from '../../skills/agents.js';
import { createSkillInstallFiles } from '../../skills/files.js';
import { buildSkillCatalogWithSharedSkills, openSharedSkillsFromMain, sharedSkillsPackageName, type OpenSharedSkills } from '../../skills/shared.js';
import { createInitConfig } from '../init/config.js';
import { chooseAgents } from '../agents.js';
import { listPlannedEntries, resolveConflicts } from '../review.js';
import { renderFileTree } from '../tree.js';
import {
  formatCreatedProject,
  hasGitIdentity,
  initializeProjectGit,
  isGitRemoteUrl,
  readPackageManagerVersion,
  verifyCreatedProject,
  type GitIdentityCheck,
  type GitInitializer,
  type PackageManagerVersionReader,
  type ProjectFormatter,
  type ProjectVerifier,
} from './lifecycle.js';
import { createTemplateFiles, projectTemplates, type FormatterName, type ProjectKind } from './templates.js';
import { createWorkspaceFiles, createWorkspaceTargets, type WorkspaceLayout } from './workspace.js';
import { chooseAppWorkspace, chooseLibraryWorkspace, type WorkspaceAnswers } from './workspace-prompt.js';

const writtenActions = new Set<AppliedAction>(['create', 'update', 'edit', 'overwrite']);

// Matches the generated ignore list so skill copies and lockfiles are not reformatted after install.
function canFormatCreatedPath(path: string) {

  return !(
    path === projectConfigFileName ||
    path === 'pnpm-lock.yaml' ||
    path === 'package-lock.json' ||
    path === 'yarn.lock' ||
    path === 'bun.lock' ||
    path.startsWith('.agents/') ||
    path.startsWith('.claude/skills/') ||
    path.startsWith('dist/')
  );
}

function listFormatPaths(applied: Array<{ path: string; action: AppliedAction }>) {

  return applied.filter((file) => writtenActions.has(file.action) && canFormatCreatedPath(file.path)).map((file) => file.path);
}

/** Answers given as flags. Each one that is set is used as is; the rest are asked, or take their defaults. */
export type CreateAnswers = WorkspaceAnswers & {
  kind?: ProjectKind;
  templateName?: string;
  packageManager?: PackageManagerName;
  formatter?: FormatterName;
  agents?: AgentName[];
  shouldInitializeGit?: boolean;
  remoteUrl?: string;
  monorepo?: boolean;
  workspace?: boolean;
};

export type CreateOptions = {
  directory?: string;
  version: string;
  prompter: Prompter;
  answers?: CreateAnswers;
  // Applied to every conflict with an existing file instead of asking about each.
  conflicts?: ConflictResolution;
  installDependency?: DependencyInstaller;
  formatProject?: ProjectFormatter;
  verifyProject?: ProjectVerifier;
  initializeGit?: GitInitializer;
  checkGitIdentity?: GitIdentityCheck;
  readPackageManagerVersion?: PackageManagerVersionReader;
  openSharedSkills?: OpenSharedSkills;
};

export type CreateStatus = 'complete' | 'incomplete' | 'cancelled' | 'failed';

type ProjectSelection = {
  projectName: string;
  directory: string;
  kind: ProjectKind;
  workspace: WorkspaceLayout | undefined;
  templateName: string;
  packageManager: PackageManagerName;
  formatter: FormatterName;
  agents: AgentName[];
  shouldInitializeGit: boolean;
  remoteUrl?: string;
};

const packageManagers: PackageManagerName[] = ['pnpm', 'npm', 'yarn', 'bun'];

function getDefaultDirectory(projectName: string) {

  return `./${projectName.includes('/') ? projectName.slice(projectName.lastIndexOf('/') + 1) : projectName}`;
}

// A scoped package name such as @acme/site is a name, not a path: the project lives in ./site.
function parseProjectArgument(argument: string | undefined): { name?: string; directory?: string; suggestedName?: string } {
  if (!argument) {

    return {};
  }

  if (argument.startsWith('@') && packageNameSchema.safeParse(argument).success) {

    return { name: argument, directory: getDefaultDirectory(argument) };
  }

  // A plain name or "." uses the last path segment, so "." names the project after the current directory.
  const name = basename(resolve(argument));

  return { ...(packageNameSchema.safeParse(name).success ? { name } : {}), directory: argument, suggestedName: name };
}

function hasWorkspaceAnswers(answers: CreateAnswers) {

  return [answers.namespace, answers.appName, answers.appsDirectory, answers.packagesDirectory, answers.packages].some((answer) => answer !== undefined);
}

async function chooseKind(prompter: Prompter, answers: CreateAnswers) {
  if (answers.kind) {

    return answers.kind;
  }

  // A layout flag only fits one kind, so it answers this question too.
  if (answers.monorepo !== undefined || answers.appName !== undefined || answers.appsDirectory !== undefined) {

    return 'app';
  }

  if (answers.workspace !== undefined) {

    return 'library';
  }

  return prompter.select<ProjectKind>({
    message: 'What kind of project are you creating?',
    choices: [
      { value: 'app', label: 'App', hint: 'deployable application' },
      { value: 'library', label: 'Library', hint: 'published or shared package' },
    ],
    flag: '--kind <app|library>',
  });
}

/**
 * Decides whether the project is a workspace. An explicit --monorepo or --workspace answers it, as does any flag that
 * only applies to a workspace; otherwise it is asked, defaulting to a single package.
 */
async function chooseIsWorkspace(prompter: Prompter, kind: ProjectKind, answers: CreateAnswers) {
  const [flag, otherFlag, layout] = kind === 'app' ? (['monorepo', 'workspace', 'monorepo'] as const) : (['workspace', 'monorepo', 'workspace'] as const);
  const answer = answers[flag];

  if (answers[otherFlag] !== undefined) {
    throw new Error(`--${otherFlag} is only valid with --kind ${kind === 'app' ? 'library' : 'app'}.`);
  }

  if (answer === false && hasWorkspaceAnswers(answers)) {
    throw new Error(`--no-${flag} cannot be combined with workspace flags such as --namespace or --packages.`);
  }

  if (answer !== undefined || hasWorkspaceAnswers(answers)) {

    return answer ?? true;
  }

  return (
    (await prompter.select({
      message: kind === 'app' ? 'How should the app be structured?' : 'How should the library be structured?',
      choices:
        kind === 'app'
          ? [
              { value: 'single', label: 'Single app' },
              { value: layout, label: 'Monorepo', hint: 'a workspace with apps and libraries' },
            ]
          : [
              { value: 'single', label: 'Single package' },
              { value: layout, label: 'Workspace', hint: 'several packages in one repository' },
            ],
      initialValue: 'single',
      flag: `--${flag} or --no-${flag}`,
    })) === layout
  );
}

async function chooseWorkspace(prompter: Prompter, projectName: string, kind: ProjectKind, answers: CreateAnswers) {
  if (!(await chooseIsWorkspace(prompter, kind, answers))) {

    return undefined;
  }

  return kind === 'app' ? chooseAppWorkspace(prompter, projectName, answers) : chooseLibraryWorkspace(prompter, projectName, answers);
}

async function chooseTemplate(prompter: Prompter, kind: ProjectKind, requested: string | undefined) {
  const templates = projectTemplates.filter((template) => template.kind === kind);
  const [first] = templates;

  if (!first) {
    throw new Error(`No template is available for ${kind} projects.`);
  }

  if (requested !== undefined) {
    if (!templates.some((template) => template.name === requested)) {
      throw new Error(`Unknown template: ${requested}. Use one of: ${templates.map((template) => template.name).join(', ')}.`);
    }

    return requested;
  }

  return prompter.select({
    message: 'Which template should be used?',
    choices: templates.map((template) => ({ value: template.name, label: template.label, hint: template.description })),
    initialValue: first.name,
    flag: '--template <name>',
  });
}

function validateRemoteAnswers(answers: CreateAnswers) {
  if (answers.remoteUrl !== undefined && answers.shouldInitializeGit === false) {
    throw new Error('--remote requires Git initialization; omit --no-git.');
  }

  if (answers.remoteUrl !== undefined && !isGitRemoteUrl(answers.remoteUrl)) {
    throw new Error(`That is not a Git remote URL: ${answers.remoteUrl}. Use an https://, ssh://, or git@host:path URL.`);
  }
}

/**
 * Settles every project choice. A flag or argument always answers its question; only what is left is asked, and
 * without a terminal or with --yes those questions take their defaults. Git is initialized unless --no-git is passed.
 */
async function chooseProject(options: CreateOptions): Promise<ProjectSelection> {
  const { prompter, answers = {} } = options;
  const argument = parseProjectArgument(options.directory);

  validateRemoteAnswers(answers);

  const projectName =
    argument.name ?? (await prompter.text({ message: 'What is the package name?', defaultValue: argument.suggestedName ?? 'my-project', flag: 'a name argument: jfdevelops create <name>' })).trim();

  if (!packageNameSchema.safeParse(projectName).success) {
    throw new Error(`Invalid package name: ${projectName}`);
  }

  const directory = resolve(argument.directory ?? getDefaultDirectory(projectName));
  const kind = await chooseKind(prompter, answers);
  const workspace = await chooseWorkspace(prompter, projectName, kind, answers);
  const templateName = await chooseTemplate(prompter, kind, answers.templateName);
  const packageManager =
    answers.packageManager ??
    (await prompter.select<PackageManagerName>({
      message: 'Which package manager should be used?',
      choices: packageManagers.map((name) => ({ value: name, label: name })),
      initialValue: 'pnpm',
      flag: '--package-manager <name>',
    }));
  const formatter =
    answers.formatter ??
    (await prompter.select<FormatterName>({
      message: 'Which formatter should be used?',
      choices: [
        { value: 'prettier', label: 'Prettier', hint: 'widely supported and editor-friendly' },
        { value: 'biome', label: 'Biome', hint: 'fast formatter distributed as one binary' },
      ],
      initialValue: 'prettier',
      flag: '--formatter <name>',
    }));
  const agents = answers.agents ?? (await chooseAgents(prompter, [...agentNames]));

  return {
    projectName,
    directory,
    kind,
    workspace,
    templateName,
    packageManager,
    formatter,
    agents,
    shouldInitializeGit: answers.shouldInitializeGit ?? true,
    ...(answers.remoteUrl !== undefined ? { remoteUrl: answers.remoteUrl } : {}),
  };
}

// An empty answer skips the remote; anything else must look like a Git remote URL.
async function chooseRemoteUrl(prompter: Prompter) {

  return askValidText(prompter, { message: 'Git remote URL (optional, press Enter to skip)', defaultValue: '', placeholder: 'git@github.com:owner/repo.git', flag: '--remote <url>' }, (answer) => {
    if (answer === '') {

      return { value: undefined };
    }

    return isGitRemoteUrl(answer)
      ? { value: answer }
      : { error: `That is not a Git remote URL: ${answer}. Use an https://, ssh://, or git@host:path URL, or press Enter to skip.` };
  });
}

async function createProject(options: CreateOptions): Promise<CreateStatus> {
  const {
    version,
    prompter,
    installDependency = installDevelopmentDependency,
    formatProject = formatCreatedProject,
    verifyProject = verifyCreatedProject,
    initializeGit = initializeProjectGit,
    checkGitIdentity = hasGitIdentity,
    readPackageManagerVersion: readVersion = readPackageManagerVersion,
    openSharedSkills = openSharedSkillsFromMain,
  } = options;
  const selection = await chooseProject(options);

  if (existsSync(join(selection.directory, projectConfigFileName))) {
    throw new Error(
      `Destination already has ${projectConfigFileName}. Use jfdevelops init to adopt an existing project, or choose a directory without one.`,
    );
  }

  if (selection.shouldInitializeGit && !(await checkGitIdentity())) {
    prompter.warn('Git has no author name and email configured, so the foundation commit will be skipped. Set user.name and user.email, then commit the project yourself.');
    selection.shouldInitializeGit = false;
  }

  if (selection.shouldInitializeGit && existsSync(join(selection.directory, '.git'))) {
    prompter.warn('The destination is already a Git repository, so Git will not be initialized. Commit the new files yourself.');
    selection.shouldInitializeGit = false;
  }

  const remoteUrl = selection.shouldInitializeGit ? (selection.remoteUrl ?? (await chooseRemoteUrl(prompter))) : undefined;

  const checkout = await openSharedSkills();

  try {
    const catalog = await buildSkillCatalogWithSharedSkills(selection.directory, [], checkout);
    const selectedSkills = catalog.skills;
  const { workspace } = selection;
  const templateFiles = workspace
    ? createWorkspaceFiles({
        projectName: selection.projectName,
        version,
        formatter: selection.formatter,
        packageManager: selection.packageManager,
        packageManagerVersion: await readVersion(selection.packageManager),
        layout: workspace,
      })
    : createTemplateFiles(selection.projectName, selection.templateName, version, selection.formatter, selection.packageManager, selection.kind === 'library' ? await readVersion(selection.packageManager) : undefined);
  const skillFiles = (await Promise.all(selectedSkills.map((skill) => createSkillInstallFiles(skill, selection.agents)))).flat();
  const owners = [
    { type: 'project' as const },
    ...selectedSkills.map((skill) => ({ type: 'skill' as const, name: skill.name })),
  ];
  const plan = await createChangePlan({
    projectRoot: selection.directory,
    files: [...templateFiles, ...skillFiles],
    edits: createInstructionEdits(selectedSkills, [], selection.agents),
    owners,
  });
  const configOptions = {
    existing: undefined,
    version,
    name: selection.projectName,
    packageManager: selection.packageManager,
    targets: workspace ? createWorkspaceTargets(workspace, selection.templateName) : [{ path: '.', kind: selection.kind, template: selection.templateName }],
    addons: [],
    agents: selection.agents,
    formatter: selection.formatter,
    selectedSkills,
    keptSkills: [],
  };
  const plannedConfig = parseProjectConfig(createInitConfig({ ...configOptions, managedFiles: plan.managedFiles }));
  const plannedChanges: string[] = [];

  if (plan.conflicts.length > 0) {
    plannedChanges.push(`${plan.conflicts.length} existing file${plan.conflicts.length === 1 ? '' : 's'} in the destination differ from the plan; you choose what to do with each.`);
  }

  const dependencies = [
    { packageName: '@jfdevelops/cli', version },
    { packageName: sharedSkillsPackageName, version: 'latest' },
  ];

  plannedChanges.push(
    `Install dependencies: ${dependencies.map((dependency) => describeDevelopmentDependency(selection.packageManager, dependency.packageName, dependency.version, Boolean(workspace))).join(', then ')}`,
  );
  plannedChanges.push(`Format and verify: ${selection.packageManager} run format, then ${workspace ? 'typecheck, test, and build' : 'build'}`);

  if (selection.shouldInitializeGit) {
    plannedChanges.push('Initialize Git on main and create chore(init): initialize project');

    if (remoteUrl) {
      plannedChanges.push(`Add Git remote origin: ${remoteUrl}`);
    }
  }

  // Everything in a new project is created, so only files that differ from that are tagged.
  const layoutEntries = [...listPlannedEntries(plan, false), { path: 'jfdevelops.json' }].map(({ path, note }) => ({ path, ...(note === 'create' ? {} : { note }) }));
  const layoutNote = renderFileTree(basename(selection.directory), layoutEntries, { isCollapsingAgentDirectories: true });

  prompter.note(workspace ? `${layoutNote}\n\nPackages build on their own until you link them with workspace dependencies.` : layoutNote, 'Project layout');
  prompter.note(plannedChanges.join('\n'), 'Planned project');

  const resolutions = await resolveConflicts(plan, prompter, options.conflicts);

  await mkdir(selection.directory, { recursive: true });

  const result = await applyChangePlan({ projectRoot: selection.directory, plan, resolutions });
  let dependencyError: unknown;

  try {
    for (const dependency of dependencies) {
      await installDependency({
        directory: selection.directory,
        packageManager: selection.packageManager,
        packageName: dependency.packageName,
        version: dependency.version,
        isWorkspaceRoot: Boolean(workspace),
      });
    }
  } catch (error) {
    dependencyError = error;
    prompter.error(`Could not install project dependencies: ${error instanceof Error ? error.message : String(error)}`);
  }

  // Installing rewrites package.json, so generated files are recorded as they are afterwards.
  let managedFiles = await refreshManagedFiles(selection.directory, result.managedFiles, (file) => file.owner.type === 'project');
  let verificationError: unknown;
  const formatPaths = listFormatPaths(result.applied);

  if (result.isComplete && !dependencyError) {
    try {
      await formatProject({
        directory: selection.directory,
        packageManager: selection.packageManager,
        formatter: selection.formatter,
        paths: formatPaths,
      });
      managedFiles = await refreshManagedFiles(selection.directory, managedFiles, (file) => file.owner.type === 'project');
    } catch (error) {
      verificationError = error;
      prompter.error(`Could not format the project: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  await writeProjectConfig(selection.directory, createInitConfig({ ...configOptions, managedFiles }));

  if (result.isComplete && !dependencyError && !verificationError) {
    try {
      await verifyProject({
        directory: selection.directory,
        packageManager: selection.packageManager,
        formatter: selection.formatter,
        paths: formatPaths,
        isWorkspace: Boolean(workspace),
      });

      if (selection.shouldInitializeGit) {
        await initializeGit(selection.directory, remoteUrl);
      }
    } catch (error) {
      verificationError = error;
      prompter.error(`Could not verify or initialize the project: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (!result.isComplete || dependencyError || verificationError) {
    prompter.outro('Project creation finished with errors. Resolve them before using the project.');

    return 'incomplete';
  }

  prompter.outro(`Created ${plannedConfig.project.name} in ${selection.directory}.`);

  return 'complete';
  } finally {
    await checkout.close();
  }
}

export async function runCreate(options: CreateOptions): Promise<CreateStatus> {
  const { prompter } = options;

  prompter.intro('jfdevelops create');

  try {

    return await createProject(options);
  } catch (error) {
    if (error instanceof PromptCancelledError) {
      prompter.cancel('Project creation cancelled. No files were changed.');

      return 'cancelled';
    }

    prompter.error(error instanceof Error ? error.message : String(error));
    prompter.cancel('Project creation failed.');

    return 'failed';
  }
}
