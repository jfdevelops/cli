import { describe, expect, it } from 'vitest';
import { answerWithDefaults } from '../../prompts/defaults.js';
import { createScriptedPrompter, type Question } from '../../testing/prompter.js';
import { chooseAppWorkspace, chooseLibraryWorkspace } from './workspace-prompt.js';

const namespaceMessage = 'What namespace should package names use? (type none for bare names)';
const appMessage = 'What should the app be called?';
const librariesMessage = 'Which libraries should the monorepo start with? (comma-separated, Enter for none)';
const packagesMessage = 'Which packages should the workspace start with? (comma-separated)';

// Answers by message, in order; a message with no answers left accepts its default, as pressing Enter does.
function answerWith(answers: Record<string, string[]>) {
  const remaining = Object.fromEntries(Object.entries(answers).map(([message, values]) => [message, [...values]]));

  return (question: Question) => remaining[question.message]?.shift() ?? '';
}

function warnings(transcript: string[]) {

  return transcript.filter((line) => line.startsWith('warn:'));
}

describe('chooseAppWorkspace', () => {
  it('accepts every default for an unscoped project and adds no libraries', async () => {
    const { prompter, transcript } = createScriptedPrompter(answerWith({}));

    await expect(chooseAppWorkspace(prompter, 'acme')).resolves.toEqual({
      appsDirectory: 'apps',
      packagesDirectory: 'packages',
      apps: [{ name: 'acme-web', directory: 'apps/web' }],
      libraries: [],
    });
    expect(transcript).toEqual([`? ${namespaceMessage}`, `? ${appMessage}`, '? Where should apps live?', '? Where should libraries live?', `? ${librariesMessage}`]);
  });

  it('defaults the namespace to the scope of a scoped project name', async () => {
    const defaults: Array<string | undefined> = [];
    const { prompter } = createScriptedPrompter((question) => {
      if (question.kind === 'text') {
        defaults.push(question.defaultValue);
      }

      return '';
    });

    await expect(chooseAppWorkspace(prompter, '@acme/site')).resolves.toMatchObject({ apps: [{ name: '@acme/web', directory: 'apps/web' }] });
    expect(defaults).toEqual(['@acme', 'web', 'apps', 'packages', '']);
  });

  it('applies a typed namespace, bare names, and custom directories', async () => {
    const { prompter } = createScriptedPrompter(
      answerWith({ [namespaceMessage]: ['none'], [appMessage]: ['dashboard'], 'Where should apps live?': ['./services/'], 'Where should libraries live?': ['libs'] }),
    );

    await expect(chooseAppWorkspace(prompter, 'acme')).resolves.toMatchObject({
      appsDirectory: 'services',
      packagesDirectory: 'libs',
      apps: [{ name: 'dashboard', directory: 'services/dashboard' }],
    });
  });

  it('keeps a full package name typed for the app and names its directory after the last segment', async () => {
    const { prompter } = createScriptedPrompter(answerWith({ [appMessage]: ['@other/site'] }));

    await expect(chooseAppWorkspace(prompter, 'acme')).resolves.toMatchObject({ apps: [{ name: '@other/site', directory: 'apps/site' }] });
  });

  it('takes libraries as one comma-separated answer, naming each from the namespace', async () => {
    const { prompter } = createScriptedPrompter(answerWith({ [librariesMessage]: ['utils, ui'] }));

    await expect(chooseAppWorkspace(prompter, 'acme')).resolves.toMatchObject({
      libraries: [
        { name: 'acme-utils', directory: 'packages/utils' },
        { name: 'acme-ui', directory: 'packages/ui' },
      ],
    });
  });

  it('uses answers given as flags without asking them', async () => {
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');

    await expect(
      chooseAppWorkspace(prompter, 'acme', { namespace: '@acme', appName: 'site', appsDirectory: 'services', packagesDirectory: 'libs', packages: ['ui'] }),
    ).resolves.toEqual({
      appsDirectory: 'services',
      packagesDirectory: 'libs',
      apps: [{ name: '@acme/site', directory: 'services/site' }],
      libraries: [{ name: '@acme/ui', directory: 'libs/ui' }],
    });
    expect(transcript).toEqual([]);
  });

  it('fails on an invalid flag value instead of asking again', async () => {
    const { prompter } = createScriptedPrompter(() => 'cancel');

    await expect(chooseAppWorkspace(prompter, 'acme', { namespace: 'acme', appName: 'Bad Name' })).rejects.toThrow('Bad Name is not a valid app name.');
  });

  it('fails on an invalid default when answering by defaults, naming the flag', async () => {
    const prompter = answerWithDefaults(createScriptedPrompter(() => 'cancel').prompter);

    await expect(chooseAppWorkspace(prompter, 'web', { namespace: 'none' })).rejects.toThrow('web is already used in this workspace. Choose a different name. Pass --app-name <name>.');
  });

  it('asks again after an invalid namespace, app name, or directory', async () => {
    const { prompter, transcript } = createScriptedPrompter(
      answerWith({ [namespaceMessage]: ['Not A Namespace', 'acme'], [appMessage]: ['Bad Name', 'web'], 'Where should apps live?': ['../outside', 'apps'] }),
    );

    await expect(chooseAppWorkspace(prompter, 'acme')).resolves.toMatchObject({ apps: [{ name: 'acme-web' }], appsDirectory: 'apps' });
    expect(warnings(transcript)).toEqual([
      'warn: Not A Namespace is not a namespace. Use a name like acme or @acme, or type none for bare package names.',
      'warn: Bad Name is not a valid app name.',
      'warn: ../outside is not a project-relative directory such as apps.',
    ]);
  });

  // An empty answer is not listed: pressing Enter accepts the default `web`, so only whitespace and similar answers reach validation.
  it.each(['   ', '.', '..', '../escape', 'two words', '@other/', 'Upper'])('asks again when the app name is %j', async (invalid) => {
    const { prompter, transcript } = createScriptedPrompter(answerWith({ [appMessage]: [invalid, 'web'] }));

    await expect(chooseAppWorkspace(prompter, 'acme')).resolves.toMatchObject({ apps: [{ name: 'acme-web', directory: 'apps/web' }] });
    expect(warnings(transcript)).toHaveLength(1);
  });

  it('asks again for an app named like the workspace itself', async () => {
    const { prompter, transcript } = createScriptedPrompter(answerWith({ [namespaceMessage]: ['none'], [appMessage]: ['acme', 'web'] }));

    await expect(chooseAppWorkspace(prompter, 'acme')).resolves.toMatchObject({ apps: [{ name: 'web' }] });
    expect(warnings(transcript)).toEqual(['warn: acme is already used in this workspace. Choose a different name.']);
  });

  it('asks again for libraries named like the app, in a directory the app uses, or repeated', async () => {
    const { prompter, transcript } = createScriptedPrompter(
      answerWith({
        'Where should apps live?': ['shared'],
        'Where should libraries live?': ['shared'],
        // acme-web is the app's name, shared/web is its directory, and utils is repeated.
        [librariesMessage]: ['web', '@other/web', 'utils, utils', 'utils, ui'],
      }),
    );

    const layout = await chooseAppWorkspace(prompter, 'acme');

    expect(layout.libraries.map((library) => library.name)).toEqual(['acme-utils', 'acme-ui']);
    expect(warnings(transcript)).toEqual([
      'warn: acme-web is already used in this workspace. Choose a different name.',
      'warn: shared/web is already used in this workspace. Choose a different name.',
      'warn: acme-utils is already used in this workspace. Choose a different name.',
    ]);
  });
});

describe('chooseLibraryWorkspace', () => {
  it('makes a workspace of scoped libraries with no apps directory, starting with core by default', async () => {
    const { prompter, transcript } = createScriptedPrompter(answerWith({}));

    await expect(chooseLibraryWorkspace(prompter, 'acme')).resolves.toEqual({
      appsDirectory: undefined,
      packagesDirectory: 'packages',
      apps: [],
      libraries: [{ name: '@acme/core', directory: 'packages/core' }],
    });
    expect(transcript).toEqual([`? ${namespaceMessage}`, '? Where should libraries live?', `? ${packagesMessage}`]);
  });

  it('takes several packages in one answer', async () => {
    const { prompter } = createScriptedPrompter(answerWith({ [packagesMessage]: ['core,utils'] }));

    await expect(chooseLibraryWorkspace(prompter, 'acme')).resolves.toMatchObject({
      libraries: [
        { name: '@acme/core', directory: 'packages/core' },
        { name: '@acme/utils', directory: 'packages/utils' },
      ],
    });
  });

  it('defaults the namespace to the scope of a scoped project name', async () => {
    const defaults: Array<string | undefined> = [];
    const respond = answerWith({});
    const { prompter } = createScriptedPrompter((question) => {
      if (question.kind === 'text' && question.message === namespaceMessage) {
        defaults.push(question.defaultValue);
      }

      return respond(question);
    });

    await expect(chooseLibraryWorkspace(prompter, '@acme/kit')).resolves.toMatchObject({ libraries: [{ name: '@acme/core' }] });
    expect(defaults).toEqual(['@acme']);
  });

  it('asks again for a library named like the workspace itself', async () => {
    const { prompter, transcript } = createScriptedPrompter(answerWith({ [namespaceMessage]: ['none'], [packagesMessage]: ['core', 'utils'] }));

    await expect(chooseLibraryWorkspace(prompter, 'core')).resolves.toMatchObject({ libraries: [{ name: 'utils' }] });
    expect(warnings(transcript)).toEqual(['warn: core is already used in this workspace. Choose a different name.']);
  });

  it('rejects an empty package list and app-only flags', async () => {
    const { prompter } = createScriptedPrompter(() => 'cancel');

    await expect(chooseLibraryWorkspace(prompter, 'acme', { namespace: 'acme', packagesDirectory: 'packages', packages: [] })).rejects.toThrow('Enter at least one package name.');
    await expect(chooseLibraryWorkspace(prompter, 'acme', { appName: 'web' })).rejects.toThrow('--app-name and --apps-dir are only valid for an app monorepo.');
  });
});
