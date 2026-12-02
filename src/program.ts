import { Command, Option } from 'commander';
import { runAdd, runAddList, type AdditionKind } from './commands/add/run.js';
import type { PackedFileLister } from './authoring/packed-files.js';
import { parseAgentsFlag, parseCommaList, parseEnumFlag, parseTargetsFlag } from './commands/flags.js';
import { runCreate, type CreateAnswers } from './commands/create/run.js';
import { runCreateSkills } from './commands/create/skills.js';
import type { FormatterName, ProjectKind } from './commands/create/templates.js';
import { runInit, type InitAnswers } from './commands/init/run.js';
import { runSkillsOutdated } from './commands/skills/outdated.js';
import { runSkillsStatus } from './commands/skills/status.js';
import { runSkillsSync } from './commands/skills/sync.js';
import { runSkillsUpdate } from './commands/skills/update.js';
import { runUpdate } from './commands/update/run.js';
import { scriptResolutions } from './commands/update/scripts.js';
import type { DependencyInstaller, PackageInstaller } from './dependencies/install.js';
import type { PackageManagerName } from './detect/package-manager.js';
import type { ConflictResolution } from './plan/apply.js';
import { answerWithDefaults } from './prompts/defaults.js';
import { createClackPrompter } from './prompts/clack.js';
import { createLoggingPrompter } from './prompts/logging.js';
import type { Prompter } from './prompts/prompter.js';
import type { OpenSharedSkills } from './skills/shared.js';
import type { UpstreamSkills } from './skills/upstream.js';

export type ProgramDependencies = {
  createPrompter: () => Prompter;
  isInteractive: () => boolean;
  installDependency?: DependencyInstaller;
  installPackage?: PackageInstaller;
  listPackedFiles?: PackedFileLister;
  loadUpstreamSkills?: () => Promise<UpstreamSkills>;
  openSharedSkills?: OpenSharedSkills;
};

const defaultDependencies: ProgramDependencies = {
  createPrompter: () => (process.stdin.isTTY && process.stdout.isTTY ? createClackPrompter() : createLoggingPrompter()),
  isInteractive: () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
};

const projectKinds = ['app', 'library'] as const satisfies readonly ProjectKind[];
const packageManagers = ['pnpm', 'npm', 'yarn', 'bun'] as const satisfies readonly PackageManagerName[];
const formatters = ['prettier', 'biome'] as const satisfies readonly FormatterName[];
const conflictResolutions = ['keep', 'overwrite'] as const satisfies readonly ConflictResolution[];

// Options every command that can ask a question or write files accepts.
type AnswerCliOptions = { yes?: boolean; conflicts?: ConflictResolution };

type CreateCliOptions = AnswerCliOptions & {
  kind?: string;
  template?: string;
  packageManager?: string;
  formatter?: string;
  agents?: string;
  git?: boolean;
  remote?: string;
  monorepo?: boolean;
  workspace?: boolean;
  namespace?: string;
  appName?: string;
  appsDir?: string;
  librariesDir?: string;
  packages?: string;
};

type InitCliOptions = AnswerCliOptions & {
  packageManager?: string;
  agents?: string;
  addons?: string;
  skills?: string;
  targets?: string;
};

type AddCliOptions = AnswerCliOptions & {
  list?: boolean;
  directory: string;
  private?: boolean;
  public?: boolean;
  path?: string;
  scope?: string;
  skills?: string;
  docsPackage?: string;
  docsName?: string;
  source?: string;
};

// Copies only the flags that were given, so every other question is still asked or defaulted.
function definedEntries<Values extends object>(values: Values) {

  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as { [Key in keyof Values]?: Exclude<Values[Key], undefined> };
}

function createAnswersFromFlags(options: CreateCliOptions): CreateAnswers {

  return definedEntries({
    kind: options.kind === undefined ? undefined : parseEnumFlag('kind', options.kind, projectKinds),
    templateName: options.template,
    packageManager: options.packageManager === undefined ? undefined : parseEnumFlag('package-manager', options.packageManager, packageManagers),
    formatter: options.formatter === undefined ? undefined : parseEnumFlag('formatter', options.formatter, formatters),
    agents: options.agents === undefined ? undefined : parseAgentsFlag(options.agents),
    shouldInitializeGit: options.git,
    remoteUrl: options.remote,
    monorepo: options.monorepo,
    workspace: options.workspace,
    namespace: options.namespace,
    appName: options.appName,
    appsDirectory: options.appsDir,
    packagesDirectory: options.librariesDir,
    packages: options.packages === undefined ? undefined : parseCommaList(options.packages),
  });
}

function initAnswersFromFlags(options: InitCliOptions): InitAnswers {

  return definedEntries({
    packageManager: options.packageManager === undefined ? undefined : parseEnumFlag('package-manager', options.packageManager, packageManagers),
    agents: options.agents === undefined ? undefined : parseAgentsFlag(options.agents),
    addons: options.addons === undefined ? undefined : parseCommaList(options.addons),
    skills: options.skills === undefined ? undefined : parseCommaList(options.skills),
    targets: options.targets === undefined ? undefined : parseTargetsFlag(options.targets),
  });
}

function addAnswerFlags(command: Command) {

  return command
    .option('-y, --yes', 'answer every question left open by flags with its default instead of asking')
    .addOption(new Option('--conflicts <policy>', 'keep or overwrite files that differ from the plan instead of asking about each').choices(conflictResolutions));
}

function addCreateFlags(command: Command) {

  return addAnswerFlags(
    command
      .option('--kind <app|library>', 'project kind')
      .option('--template <name>', 'template name for the project kind')
      .option('--package-manager <name>', 'package manager (default: pnpm)')
      .option('--formatter <name>', 'formatter (default: prettier)')
      .option('--agents <list>', 'comma-separated coding agents (default: all)')
      .option('--git', 'initialize Git and create the foundation commit (default)')
      .option('--no-git', 'skip Git initialization')
      .option('--remote <url>', 'Git remote URL to add as origin')
      .option('--monorepo', 'create an app as a workspace with apps and libraries')
      .option('--no-monorepo', 'create a single app')
      .option('--workspace', 'create a library as a workspace of packages')
      .option('--no-workspace', 'create a single library package')
      .option('--namespace <name>', 'package name namespace, or none for bare names')
      .option('--app-name <name>', 'app package short name in a monorepo (default: web)')
      .option('--apps-dir <path>', 'apps directory in a monorepo (default: apps)')
      .option('--libraries-dir <path>', 'libraries directory (default: packages)')
      .option('--packages <list>', 'comma-separated library package short names'),
  );
}

function addInitFlags(command: Command) {

  return addAnswerFlags(
    command
      .option('--package-manager <name>', 'package manager when it cannot be detected')
      .option('--agents <list>', 'comma-separated coding agents (default: the recorded agents, or all)')
      .option('--addons <list>', 'comma-separated detected integrations to adopt (default: the recorded ones, or all detected in a new project)')
      .option('--skills <list>', 'comma-separated skills to enable, as name or package:name (default: the enabled skills, or all available)')
      .option('--targets <list>', 'comma-separated path=app or path=library kinds, overriding detection'),
  );
}

export function createProgram(version: string, dependencies = defaultDependencies) {
  const program = new Command('jfdevelops')
    .description('Project setup and skill discovery for jfdevelops projects')
    .version(version, '-v, --version', 'Show the CLI version')
    .helpOption('-h, --help', 'Show command help')
    .helpCommand(false);

  /**
   * Flags answer their questions everywhere. What is left is asked in a terminal, or answered by its default with
   * --yes or without a terminal, so agents and scripts never wait for input.
   */
  function createPrompter(options: AnswerCliOptions) {
    const prompter = dependencies.createPrompter();

    return options.yes || !dependencies.isInteractive() ? answerWithDefaults(prompter) : prompter;
  }

  function setExitCode(status: string) {
    if (status === 'incomplete' || status === 'failed') {
      process.exitCode = 1;
    }
  }

  // Flag values are checked before the command starts, so a typo fails without changing anything.
  function parseFlags<Parsed>(parse: () => Parsed) {
    try {

      return parse();
    } catch (error) {

      return program.error(error instanceof Error ? error.message : String(error));
    }
  }

  // `skills` takes --check, so `skills sync --check` would otherwise write files while the caller meant to check.
  function rejectCheck(command: Command) {
    if (command.optsWithGlobals<{ check?: boolean }>().check) {
      program.error(`--check does not apply to skills ${command.name()}, which changes files. Use jfdevelops skills --check or jfdevelops skills outdated --check.`);
    }
  }

  const sharedSkillsDependency = () => (dependencies.openSharedSkills ? { openSharedSkills: dependencies.openSharedSkills } : {});

  const create = addCreateFlags(
    program.command('create').description('Create a new app or library from a template').argument('[name]', 'package name, or . to create the project in the current directory'),
  ).action(async (directory: string | undefined, options: CreateCliOptions) => {
    const answers = parseFlags(() => createAnswersFromFlags(options));
    const status = await runCreate({
      ...(directory ? { directory } : {}),
      version,
      prompter: createPrompter(options),
      answers,
      ...(options.conflicts ? { conflicts: options.conflicts } : {}),
      ...(dependencies.installDependency ? { installDependency: dependencies.installDependency } : {}),
      ...sharedSkillsDependency(),
    });

    setExitCode(status);
  });

  addAnswerFlags(
    create
      .command('skills')
      .description('Register or scaffold skills in a library package and verify they are published')
      .option('--package <name>', 'workspace package that owns the skills')
      .option('--path <skill-directory>', 'skill directory to register, or to scaffold when it has no SKILL.md')
      .option('--name <skill-name>', 'scaffold a new skill in skills/<name>')
      .option('--description <text>', 'when agents should use a newly scaffolded skill')
      .option('-d, --directory <path>', 'project directory', '.'),
  ).action(async (_options: unknown, command: Command) => {
    // create declares --yes and --conflicts too and takes them when they come first, so both levels are read.
    const options = command.optsWithGlobals<AnswerCliOptions & { package?: string; path?: string; name?: string; description?: string; directory: string }>();

    const status = await runCreateSkills({
      directory: options.directory,
      prompter: createPrompter(options),
      ...definedEntries({ packageName: options.package, skillPath: options.path, skillName: options.name, description: options.description, conflicts: options.conflicts }),
      ...(dependencies.listPackedFiles ? { listPackedFiles: dependencies.listPackedFiles } : {}),
    });

    setExitCode(status);
  });

  addInitFlags(program.command('init').description('Adopt an existing project, applying its planned setup and asking only about conflicts').argument('[directory]', 'project directory', '.')).action(
    async (directory: string, options: InitCliOptions) => {
      const answers = parseFlags(() => initAnswersFromFlags(options));
      const status = await runInit({
        directory,
        version,
        prompter: createPrompter(options),
        answers,
        ...(options.conflicts ? { conflicts: options.conflicts } : {}),
        ...(dependencies.installDependency ? { installDependency: dependencies.installDependency } : {}),
        ...sharedSkillsDependency(),
      });

      setExitCode(status);
    },
  );

  async function runAddCommand(kind: AdditionKind | undefined, name: string | undefined, options: AddCliOptions) {
    // Listing promises to change nothing, so it is never combined with adding something.
    if (options.list) {
      program.error(`--list does not apply to add ${kind}, which changes files. Use jfdevelops add --list.`);
    }

    const visibility = options.private ? 'private' : options.public ? 'public' : undefined;
    const docs = definedEntries({ package: options.docsPackage, name: options.docsName });
    const status = await runAdd({
      directory: options.directory,
      prompter: createPrompter(options),
      ...definedEntries({
        kind,
        name,
        visibility,
        path: options.path,
        scope: options.scope,
        skills: options.skills === undefined ? undefined : parseCommaList(options.skills),
        source: options.source,
        conflicts: options.conflicts,
      }),
      ...(Object.keys(docs).length > 0 ? { docs } : {}),
      ...(dependencies.installPackage ? { installPackage: dependencies.installPackage } : {}),
      ...sharedSkillsDependency(),
    });

    setExitCode(status);
  }

  const add = addAnswerFlags(
    program
      .command('add')
      .description('Add skills, integrations, or workspace packages, or browse what is available')
      .option('-l, --list', 'list compatible additions without changing anything')
      .option('-d, --directory <path>', 'project directory', '.'),
  ).action(async (options: AddCliOptions) => {
    if (!options.list) {
      await runAddCommand(undefined, undefined, options);

      return;
    }

    if ((await runAddList({ directory: options.directory, prompter: dependencies.createPrompter(), ...sharedSkillsDependency() })) === 'failed') {
      process.exitCode = 1;
    }
  });

  addAnswerFlags(
    add
      .command('skill')
      .description('Enable a skill provided by an installed package')
      .argument('<name>', 'skill name')
      .option('--source <package[@version]>', 'package, or package version, to take the skill from when several provide it')
      .option('-d, --directory <path>', 'project directory', '.'),
  ).action((name: string, _options: AddCliOptions, command: Command) => runAddCommand('skill', name, command.optsWithGlobals<AddCliOptions>()));

  addAnswerFlags(
    add
      .command('addon')
      .description('Adopt or install an integration and its skills')
      .argument('<name>', 'addon name')
      .option('--scope <path>', 'where to install a missing addon package: . or a target path (default: .)')
      .option('--skills <list>', 'comma-separated addon skills to install (default: all it provides)')
      .option('--docs-package <path>', 'docs addon: the package the docs describe (default: the first library)')
      .option('--docs-name <name>', 'docs addon: the library name shown in the docs')
      .option('-d, --directory <path>', 'project directory', '.'),
  ).action((name: string, _options: AddCliOptions, command: Command) => runAddCommand('addon', name, command.optsWithGlobals<AddCliOptions>()));

  addAnswerFlags(
    add
      .command('package')
      .description('Scaffold a TypeScript library package in the workspace')
      .argument('<name>', 'package name')
      .option('--path <directory>', 'package directory (default: the first workspace directory, such as packages/<name>)')
      .addOption(new Option('--private', 'mark the package private instead of asking').conflicts('public'))
      .addOption(new Option('--public', 'make the package publishable instead of asking').conflicts('private'))
      .option('-d, --directory <path>', 'project directory', '.'),
  ).action((name: string, _options: AddCliOptions, command: Command) => runAddCommand('package', name, command.optsWithGlobals<AddCliOptions>()));

  addAnswerFlags(
    program
      .command('update')
      .description('Upgrade the project CLI and apply updates to its managed project setup')
      .argument('[directory]', 'project directory', '.')
      .addOption(new Option('--scripts <choice>', 'resolve package.json script conflicts without asking').choices(scriptResolutions))
      .option('--remove-missing', 'remove skills whose source package is no longer installed')
      .addOption(new Option('--refresh-project').hideHelp()),
  ).action(async (directory: string, options: AnswerCliOptions & { refreshProject?: boolean; removeMissing?: boolean; scripts?: (typeof scriptResolutions)[number] }) => {
    const status = await runUpdate({
      directory,
      version,
      prompter: createPrompter(options),
      isRefreshingProject: Boolean(options.refreshProject),
      isRemovingMissing: Boolean(options.removeMissing),
      ...definedEntries({ scriptConflicts: options.scripts, conflicts: options.conflicts }),
      ...(dependencies.installPackage ? { installPackage: dependencies.installPackage } : {}),
      ...(dependencies.installDependency ? { installDependency: dependencies.installDependency } : {}),
      ...sharedSkillsDependency(),
    });

    setExitCode(status);

    if (status === 'cancelled' && options.refreshProject) {
      process.exitCode = 2;
    }
  });

  const skills = program
    .command('skills')
    .description('Show whether enabled skills match the installed package versions')
    .argument('[directory]', 'project directory', '.')
    .option('--check', 'exit with code 1 when skills need syncing')
    .action(async (directory: string, options: { check?: boolean }) => {
      const status = await runSkillsStatus({
        directory,
        prompter: dependencies.createPrompter(),
        ...(dependencies.openSharedSkills ? { openSharedSkills: dependencies.openSharedSkills } : {}),
      });

      if (status === 'failed' || (options.check && status === 'out-of-sync')) {
        process.exitCode = 1;
      }
    });

  addAnswerFlags(
    skills
      .command('update')
      .description('Update all enabled skills, or only the named skills, from their latest published source packages')
      .argument('[skills...]', 'enabled skill names (defaults to all)')
      .option('--remove-missing', 'remove skills whose source package is no longer installed')
      .option('-d, --directory <path>', 'project directory', '.'),
  ).action(async (skillNames: string[], options: AnswerCliOptions & { directory: string; removeMissing?: boolean }, command: Command) => {
    rejectCheck(command);

    const status = await runSkillsUpdate({
      directory: options.directory,
      skillNames,
      prompter: createPrompter(options),
      isRemovingMissing: Boolean(options.removeMissing),
      ...(options.conflicts ? { conflicts: options.conflicts } : {}),
      ...(dependencies.installPackage ? { installPackage: dependencies.installPackage } : {}),
      ...sharedSkillsDependency(),
    });

    setExitCode(status);
  });

  skills
    .command('outdated')
    .description('Compare installed skills with jfdevelops/skills on main without changing files')
    .argument('[directory]', 'project directory', '.')
    .option('--check', 'exit with code 1 when skills differ from upstream main')
    .action(async (directory: string, _options: { check?: boolean }, command: Command) => {
      const status = await runSkillsOutdated({
        directory,
        prompter: dependencies.createPrompter(),
        ...(dependencies.loadUpstreamSkills ? { loadUpstream: dependencies.loadUpstreamSkills } : {}),
      });

      if (status === 'failed' || (command.optsWithGlobals<{ check?: boolean }>().check && status === 'outdated')) {
        process.exitCode = 1;
      }
    });

  addAnswerFlags(
    skills
      .command('sync')
      .description('Update skill copies to the installed versions, asking only about locally edited copies')
      .argument('[directory]', 'project directory', '.')
      .option('--remove-missing', 'remove skills whose source package is no longer installed'),
  ).action(async (directory: string, options: AnswerCliOptions & { removeMissing?: boolean }, command: Command) => {
    rejectCheck(command);

    const status = await runSkillsSync({
      directory,
      prompter: createPrompter(options),
      isRemovingMissing: Boolean(options.removeMissing),
      ...(options.conflicts ? { conflicts: options.conflicts } : {}),
      ...sharedSkillsDependency(),
    });

    setExitCode(status);
  });

  // Extra words reach this action only when they match no command, so report them as unknown.
  program.allowExcessArguments().action(() => {
    const [unknownCommand] = program.args;

    if (unknownCommand) {
      program.error(`error: unknown command '${unknownCommand}'. Run jfdevelops --help to see the available commands.`);
    }

    program.help();
  });

  return program;
}
