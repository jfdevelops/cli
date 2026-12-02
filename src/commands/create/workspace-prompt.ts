import { packageNameSchema, projectPathSchema } from '../../config/schema.js';
import { askValidText, type Validated } from '../../prompts/ask-valid.js';
import type { Prompter, TextOptions } from '../../prompts/prompter.js';
import { composePackageName, getPackageDirectory, type WorkspaceLayout, type WorkspacePackage } from './workspace.js';

const defaultAppName = 'web';
const defaultLibraryName = 'core';

// Names and directories already claimed in the workspace, including the workspace root's own name.
type Taken = { names: Set<string>; directories: Set<string> };

// The last segment of a typed name becomes a directory, so it cannot be empty, `.`, `..`, or contain spaces.
const directoryNamePattern = /^[a-z0-9][a-z0-9._-]*$/;

// A scoped project name such as @acme/site shares its scope; otherwise a library is scoped by the project name and an app is prefixed by it.
export function getDefaultNamespace(projectName: string, kind: 'app' | 'library') {
  if (projectName.startsWith('@')) {

    return projectName.split('/')[0] ?? projectName;
  }

  return kind === 'library' ? `@${projectName}` : projectName;
}

function parseNamespace(answer: string) {
  if (answer.toLowerCase() === 'none') {

    return { value: '' };
  }

  if (!/^@?[a-z0-9][a-z0-9._-]*$/.test(answer)) {

    return { error: `${answer} is not a namespace. Use a name like acme or @acme, or type none for bare package names.` };
  }

  return { value: answer };
}

function parseDirectory(answer: string) {
  const directory = answer.replace(/^\.\//, '').replace(/\/+$/, '');

  if (!projectPathSchema.safeParse(directory).success) {

    return { error: `${answer} is not a project-relative directory such as apps.` };
  }

  return { value: directory };
}

// The package name carries the namespace, but its directory is named after what was typed, so that must be a plain name.
function createPackageValidator(namespace: string, parentDirectory: string, taken: Taken, label: 'app' | 'package') {

  return (answer: string): Validated<WorkspacePackage> => {
    if (!directoryNamePattern.test(answer.split('/').at(-1) ?? '')) {

      return { error: answer === '' ? `Enter ${label === 'app' ? 'an app' : 'a package'} name.` : `${answer} is not a valid ${label} name.` };
    }

    const name = composePackageName(namespace, answer);
    const directory = getPackageDirectory(parentDirectory, answer);

    if (!packageNameSchema.safeParse(name).success) {

      return { error: `${name} is not a valid package name.` };
    }

    if (taken.names.has(name)) {

      return { error: `${name} is already used in this workspace. Choose a different name.` };
    }

    if (taken.directories.has(directory)) {

      return { error: `${directory} is already used in this workspace. Choose a different name.` };
    }

    return { value: { name, directory } };
  };
}

function claim(taken: Taken, workspacePackage: WorkspacePackage) {
  taken.names.add(workspacePackage.name);
  taken.directories.add(workspacePackage.directory);
}

/** Answers to workspace questions given as flags; each one that is set is used instead of asking. */
export type WorkspaceAnswers = {
  namespace?: string;
  appName?: string;
  appsDirectory?: string;
  packagesDirectory?: string;
  packages?: string[];
};

// Uses a given answer when it is valid and fails when it is not; asks only when nothing was given.
async function answerOrAsk<Value>(prompter: Prompter, answer: string | undefined, options: TextOptions, validate: (answer: string) => Validated<Value>) {
  if (answer === undefined) {

    return askValidText(prompter, options, validate);
  }

  const result = validate(answer.trim());

  if ('error' in result) {
    throw new Error(result.error);
  }

  return result.value;
}

// Validates a comma-separated list of package names together, so one bad name rejects the whole answer.
function createLibrariesValidator(namespace: string, directory: string, taken: Taken, isRequired: boolean) {

  return (answer: string): Validated<WorkspacePackage[]> => {
    const names = answer
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name.length > 0);
    const claimed: Taken = { names: new Set(taken.names), directories: new Set(taken.directories) };
    const libraries: WorkspacePackage[] = [];

    if (isRequired && names.length === 0) {

      return { error: 'Enter at least one package name.' };
    }

    for (const name of names) {
      const result = createPackageValidator(namespace, directory, claimed, 'package')(name);

      if ('error' in result) {

        return result;
      }

      libraries.push(result.value);
      claim(claimed, result.value);
    }

    return { value: libraries };
  };
}

function chooseNamespace(prompter: Prompter, projectName: string, kind: 'app' | 'library', answer: string | undefined) {

  return answerOrAsk(
    prompter,
    answer,
    { message: 'What namespace should package names use? (type none for bare names)', defaultValue: getDefaultNamespace(projectName, kind), flag: '--namespace <name>' },
    parseNamespace,
  );
}

function chooseDirectory(prompter: Prompter, answer: string | undefined, options: TextOptions) {

  return answerOrAsk(prompter, answer, options, parseDirectory);
}

async function chooseLibraries(
  prompter: Prompter,
  answer: string[] | undefined,
  { namespace, directory, taken, isRequired }: { namespace: string; directory: string; taken: Taken; isRequired: boolean },
) {
  const libraries = await answerOrAsk(
    prompter,
    answer?.join(','),
    isRequired
      ? { message: 'Which packages should the workspace start with? (comma-separated)', defaultValue: defaultLibraryName, flag: '--packages <list>' }
      : { message: 'Which libraries should the monorepo start with? (comma-separated, Enter for none)', defaultValue: '', placeholder: 'ui, utils', flag: '--packages <list>' },
    createLibrariesValidator(namespace, directory, taken, isRequired),
  );

  for (const library of libraries) {
    claim(taken, library);
  }

  return libraries;
}

/**
 * Lays out an app monorepo: the namespace for package names, the first app, the directories that apps and libraries
 * live in, and any libraries to start with. Each answer comes from its flag when given; otherwise it is asked with its
 * default shown grey, so pressing Enter accepts it.
 */
export async function chooseAppWorkspace(prompter: Prompter, projectName: string, answers: WorkspaceAnswers = {}): Promise<WorkspaceLayout> {
  const taken: Taken = { names: new Set([projectName]), directories: new Set() };
  const namespace = await chooseNamespace(prompter, projectName, 'app', answers.namespace);
  // The apps directory is asked after the app, so the app is placed once its directory is known.
  const appName = await answerOrAsk(prompter, answers.appName, { message: 'What should the app be called?', defaultValue: defaultAppName, flag: '--app-name <name>' }, (answer) => {
    const result = createPackageValidator(namespace, '', taken, 'app')(answer);

    return 'value' in result ? { value: { ...result.value, typedName: answer } } : result;
  });
  const appsDirectory = await chooseDirectory(prompter, answers.appsDirectory, { message: 'Where should apps live?', defaultValue: 'apps', flag: '--apps-dir <path>' });
  const packagesDirectory = await chooseDirectory(prompter, answers.packagesDirectory, { message: 'Where should libraries live?', defaultValue: 'packages', flag: '--libraries-dir <path>' });
  const app = { name: appName.name, directory: getPackageDirectory(appsDirectory, appName.typedName) };

  claim(taken, app);

  const libraries = await chooseLibraries(prompter, answers.packages, { namespace, directory: packagesDirectory, taken, isRequired: false });

  return { appsDirectory, packagesDirectory, apps: [app], libraries };
}

/**
 * Lays out a library workspace: the namespace for package names, the libraries directory, and at least one package.
 * Each answer comes from its flag when given; otherwise it is asked with its default.
 */
export async function chooseLibraryWorkspace(prompter: Prompter, projectName: string, answers: WorkspaceAnswers = {}): Promise<WorkspaceLayout> {
  if (answers.appName !== undefined || answers.appsDirectory !== undefined) {
    throw new Error('--app-name and --apps-dir are only valid for an app monorepo.');
  }

  const taken: Taken = { names: new Set([projectName]), directories: new Set() };
  const namespace = await chooseNamespace(prompter, projectName, 'library', answers.namespace);
  const packagesDirectory = await chooseDirectory(prompter, answers.packagesDirectory, { message: 'Where should libraries live?', defaultValue: 'packages', flag: '--libraries-dir <path>' });
  const libraries = await chooseLibraries(prompter, answers.packages, { namespace, directory: packagesDirectory, taken, isRequired: true });

  return { appsDirectory: undefined, packagesDirectory, apps: [], libraries };
}
