import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProgram, type ProgramDependencies } from './program.js';
import { createFixture } from './testing/fixture.js';
import { createScriptedPrompter } from './testing/prompter.js';
import { openTestSharedSkills } from './testing/shared-skills.js';

const fixtures: Array<{ remove: () => Promise<void> }> = [];
const openSharedSkills = openTestSharedSkills();

async function runProgram(args: string[], dependencies?: ProgramDependencies) {
  const program = createProgram('1.2.3', dependencies ? { openSharedSkills, ...dependencies } : undefined);
  let output = '';

  program.exitOverride().configureOutput({
    writeOut: (text) => {
      output += text;
    },
    writeErr: (text) => {
      output += text;
    },
  });

  try {
    await program.parseAsync(args, { from: 'user' });
  } catch (error) {

    return { output, error };
  }

  return { output, error: undefined };
}

afterEach(async () => {
  process.exitCode = undefined;
  await Promise.all(fixtures.splice(0).map((fixture) => fixture.remove()));
});

describe('createProgram', () => {
  it('prints the version', async () => {
    const { output, error } = await runProgram(['--version']);

    expect(output).toBe('1.2.3\n');
    expect(error).toMatchObject({ code: 'commander.version', exitCode: 0 });
  });

  it('prints help listing create and init when no command is given', async () => {
    const { output, error } = await runProgram([]);

    expect(output).toContain('Usage: jfdevelops [options] [command]');
    expect(output).toMatch(/create \[options\] \[name\]\s+Create a new app or library/);
    expect(output).toMatch(/init \[options\] \[directory\]\s+Adopt an existing project/);
    expect(error).toMatchObject({ exitCode: 0 });
  });

  it('names unknown commands', async () => {
    const { output, error } = await runProgram(['deploy']);

    expect(output).toContain("error: unknown command 'deploy'. Run jfdevelops --help to see the available commands.");
    expect(error).toMatchObject({ exitCode: 1 });
  });

  it('rejects unknown options', async () => {
    const { output, error } = await runProgram(['--nope']);

    expect(output).toContain("unknown option '--nope'");
    expect(error).toMatchObject({ exitCode: 1 });
  });
});

describe('create command', () => {
  it('routes a destination through the create flow', async () => {
    const fixture = await createFixture({});
    const destination = join(fixture.root, 'site');
    const { prompter, transcript } = createScriptedPrompter((question) => {
      if (question.kind === 'text') {

        return 'site';
      }

      if (question.kind === 'multiselect') {

        return 'cancel';
      }

      return question.initialValue ?? question.choices[0]?.value ?? '';
    });

    fixtures.push(fixture);

    await runProgram(['create', destination], { createPrompter: () => prompter, isInteractive: () => true, installDependency: async () => undefined });

    expect(transcript[0]).toBe('intro: jfdevelops create');
    expect(transcript.at(-1)).toBe('cancel: Project creation cancelled. No files were changed.');
    expect(existsSync(destination)).toBe(false);
  });

  it('answers by defaults without a terminal and names the flag a question needs', async () => {
    const fixture = await createFixture({});
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');

    fixtures.push(fixture);

    await runProgram(['create', join(fixture.root, 'site')], { createPrompter: () => prompter, isInteractive: () => false });

    expect(transcript.find((line) => line.startsWith('error:'))).toContain('Pass --kind <app|library>');
    expect(process.exitCode).toBe(1);
  });

  it('answers by defaults with --yes even in a terminal', async () => {
    const fixture = await createFixture({});
    const { prompter, transcript } = createScriptedPrompter(() => {
      throw new Error('Must not ask');
    });

    fixtures.push(fixture);

    await runProgram(['create', join(fixture.root, 'site'), '--yes'], { createPrompter: () => prompter, isInteractive: () => true });

    expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
    expect(transcript.find((line) => line.startsWith('error:'))).toContain('Pass --kind <app|library>');
  });

  it('rejects an invalid flag value before starting', async () => {
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');
    const kind = await runProgram(['create', 'site', '--kind', 'tool'], { createPrompter: () => prompter, isInteractive: () => true });

    expect(kind.output).toContain('Unknown kind: tool. Use one of: app, library.');
    expect(transcript).toEqual([]);
  });
});

describe('create skills command', () => {
  it('applies --yes to create skills wherever it is given', async () => {
    const fixture = await createFixture({ 'package.json': { name: '@acme/forms', version: '1.0.0' } });

    fixtures.push(fixture);

    for (const args of [['create', 'skills', '--yes'], ['create', '--yes', 'skills']]) {
      const { prompter, transcript } = createScriptedPrompter(() => {
        throw new Error('Must not ask');
      });

      await runProgram([...args, '--directory', fixture.root], { createPrompter: () => prompter, isInteractive: () => true });
      expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
    }
  });

  it('routes create skills separately from create and runs it without a terminal', async () => {
    const fixture = await createFixture({ 'package.json': { name: 'app', private: true } });
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');

    fixtures.push(fixture);

    await runProgram(['create', 'skills', '--package', '@acme/forms', '--directory', fixture.root], { createPrompter: () => prompter, isInteractive: () => false });

    expect(transcript[0]).toBe('intro: jfdevelops create skills');
    expect(transcript).toContain(`error: No package named @acme/forms in ${fixture.root}.`);
    expect(process.exitCode).toBe(1);
  });
});

describe('init command', () => {
  it('runs init without a terminal and without --yes', async () => {
    const fixture = await createFixture({ 'package.json': { name: 'site', private: true, packageManager: 'npm@10.0.0', dependencies: { next: '15.0.0' } } });
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');

    fixtures.push(fixture);

    await runProgram(['init', fixture.root, '--targets', '.=library'], { createPrompter: () => prompter, isInteractive: () => false, installDependency: async () => undefined });

    expect(transcript.at(-1)).toBe('outro: Project initialized.');
    expect(await readFile(join(fixture.root, 'jfdevelops.json'), 'utf8')).toContain('"kind": "library"');
  });

  it('runs init non-interactively with --yes', async () => {
    const fixture = await createFixture({ 'package.json': { name: 'site', private: true, packageManager: 'npm@10.0.0', dependencies: { next: '15.0.0' } } });
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');

    fixtures.push(fixture);

    await runProgram(['init', fixture.root, '--yes'], {
      createPrompter: () => prompter,
      isInteractive: () => false,
      installDependency: async () => undefined,
    });

    expect(transcript[0]).toBe('intro: jfdevelops init');
    expect(transcript.at(-1)).toBe('outro: Project initialized.');
    expect(existsSync(join(fixture.root, 'jfdevelops.json'))).toBe(true);
    expect(process.exitCode).toBeUndefined();
  });

  it('runs init in the given directory', async () => {
    const fixture = await createFixture({ 'package.json': { name: 'site', private: true, packageManager: 'npm@10.0.0', dependencies: { next: '15.0.0' } } });
    const { prompter, transcript } = createScriptedPrompter((question) => (question.kind === 'multiselect' ? [] : ''));

    fixtures.push(fixture);

    await runProgram(['init', fixture.root], { createPrompter: () => prompter, isInteractive: () => true, installDependency: async () => undefined });

    expect(transcript[0]).toBe('intro: jfdevelops init');
    expect(transcript.at(-1)).toBe('outro: Project initialized.');
    expect(existsSync(join(fixture.root, 'jfdevelops.json'))).toBe(true);
    expect(process.exitCode).toBeUndefined();
  });

  it('sets a failing exit code when init fails', async () => {
    const fixture = await createFixture({});
    const { prompter } = createScriptedPrompter(() => '');

    fixtures.push(fixture);

    await runProgram(['init', fixture.root], { createPrompter: () => prompter, isInteractive: () => true });

    expect(process.exitCode).toBe(1);
  });
});

describe('skills command', () => {
  async function createConfiguredProject() {
    const fixture = await createFixture({
      'package.json': { name: 'site', private: true },
      'jfdevelops.json': {
        schemaVersion: 1,
        generator: { package: '@jfdevelops/cli', version: '0.1.0' },
        project: { name: 'site', packageManager: 'npm' },
      },
    });

    fixtures.push(fixture);

    return fixture.root;
  }

  it('reports status without a terminal and fails --check when out of sync', async () => {
    const projectRoot = await createConfiguredProject();
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');
    const dependencies = { createPrompter: () => prompter, isInteractive: () => false };

    await runProgram(['skills', projectRoot], dependencies);

    expect(transcript[0]).toBe('intro: jfdevelops skills');
    expect(transcript.at(-1)).toBe('outro: Run jfdevelops skills sync to review and apply updates.');
    expect(process.exitCode).toBeUndefined();

    await runProgram(['skills', projectRoot, '--check'], dependencies);

    expect(process.exitCode).toBe(1);
  });

  it('applies add options given before the subcommand', async () => {
    const projectRoot = await createConfiguredProject();
    const { prompter, transcript } = createScriptedPrompter(() => {
      throw new Error('Must not ask');
    });

    await runProgram(['add', '--yes', '--directory', projectRoot, 'skill', 'jf-git'], { createPrompter: () => prompter, isInteractive: () => true });

    expect(transcript).toContain('intro: jfdevelops add skill');
    expect(transcript.some((line) => line.includes(projectRoot) || line.startsWith('outro:') || line.startsWith('error:'))).toBe(true);
    expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
  });

  it('rejects --list when something is added', async () => {
    const projectRoot = await createConfiguredProject();
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');

    for (const args of [['add', '--list', 'skill', 'jf-git'], ['add', 'skill', 'jf-git', '--list']]) {
      const { output, error } = await runProgram([...args, '--directory', projectRoot], { createPrompter: () => prompter, isInteractive: () => false });

      expect(output).toContain('--list does not apply to add skill, which changes files.');
      expect(error).toMatchObject({ exitCode: 1 });
    }

    expect(transcript).toEqual([]);
  });

  it('lists and adds without a terminal', async () => {
    const projectRoot = await createConfiguredProject();
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');
    const dependencies = { createPrompter: () => prompter, isInteractive: () => false };

    await runProgram(['add', '--list', '--directory', projectRoot], dependencies);

    expect(transcript[0]).toBe('intro: jfdevelops add --list');
    expect(transcript.some((line) => line.startsWith('note [Available additions]'))).toBe(true);

    await runProgram(['add', 'skill', 'jf-git', '--directory', projectRoot], dependencies);

    expect(transcript).toContain('intro: jfdevelops add skill');
    expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
  });

  it('rejects --check on skills commands that change files', async () => {
    const projectRoot = await createConfiguredProject();
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');
    const { output, error } = await runProgram(['skills', 'sync', projectRoot, '--check'], { createPrompter: () => prompter, isInteractive: () => false });

    expect(output).toContain('--check does not apply to skills sync, which changes files.');
    expect(error).toMatchObject({ exitCode: 1 });
    expect(transcript).toEqual([]);
  });

  it.each([
    [['skills', 'sync'], []],
    [['skills', 'update'], ['--directory']],
    [['update'], []],
  ])('accepts --remove-missing on %j', async (command, directoryFlag) => {
    const fixture = await createFixture({ 'package.json': { name: 'bare' } });
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');

    fixtures.push(fixture);

    const { error } = await runProgram([...command, '--remove-missing', ...directoryFlag, fixture.root], { createPrompter: () => prompter, isInteractive: () => false });

    expect(error).toBeUndefined();
    expect(transcript).toContain('error: No jfdevelops.json found. Run jfdevelops init first.');
  });

  it('routes sync and runs it without a terminal', async () => {
    const projectRoot = await createConfiguredProject();
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');

    await runProgram(['skills', 'sync', projectRoot], { createPrompter: () => prompter, isInteractive: () => false });

    expect(transcript[0]).toBe('intro: jfdevelops skills sync');
    expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
    expect(process.exitCode).toBeUndefined();
  });
});

describe('skills outdated command', () => {
  it.each([
    [[], 'different', undefined],
    [['--check'], 'different', 1],
    [['--check'], 'current', undefined],
  ])('supports non-interactive comparisons with %j and %s content', async (flags, content, exitCode) => {
    const fixture = await createFixture({ '.agents/skills/jf-git/SKILL.md': content });

    fixtures.push(fixture);

    const { prompter, transcript } = createScriptedPrompter(() => { throw new Error('Must not prompt'); });
    const { error } = await runProgram(['skills', 'outdated', fixture.root, ...flags], {
      createPrompter: () => prompter,
      isInteractive: () => false,
      loadUpstreamSkills: async () => ({ revision: 'abc123', skills: new Map([['jf-git', new Map([['SKILL.md', Buffer.from('current')]])]]) }),
    });

    expect(error).toBeUndefined();
    expect(process.exitCode).toBe(exitCode);
    expect(transcript).toContain('intro: jfdevelops skills outdated');
  });

  it('returns a failing exit code on network errors even without --check', async () => {
    const fixture = await createFixture({ '.agents/skills/jf-git/SKILL.md': 'current' });

    fixtures.push(fixture);

    const { prompter } = createScriptedPrompter(() => 'cancel');

    await runProgram(['skills', 'outdated', fixture.root], {
      createPrompter: () => prompter,
      isInteractive: () => false,
      loadUpstreamSkills: async () => { throw new Error('network unavailable'); },
    });

    expect(process.exitCode).toBe(1);
  });
});

describe('update command', () => {
  it('routes selected names and the project directory to the update flow', async () => {
    const fixture = await createFixture({ 'package.json': { name: 'bare' } });
    const { prompter, transcript } = createScriptedPrompter(() => '');

    fixtures.push(fixture);
    await runProgram(['skills', 'update', 'jf-git', '--directory', fixture.root], { createPrompter: () => prompter, isInteractive: () => true });
    expect(transcript[0]).toBe('intro: jfdevelops skills update');
    expect(transcript).toContain('error: No jfdevelops.json found. Run jfdevelops init first.');
    expect(process.exitCode).toBe(1);
  });

  it('runs update without a terminal', async () => {
    const fixture = await createFixture({ 'package.json': { name: 'bare' } });
    const { prompter, transcript } = createScriptedPrompter(() => 'cancel');

    fixtures.push(fixture);
    await runProgram(['update', fixture.root], { createPrompter: () => prompter, isInteractive: () => false });

    expect(transcript[0]).toBe('intro: jfdevelops update');
    expect(transcript).toContain('error: No jfdevelops.json found. Run jfdevelops init first.');
    expect(process.exitCode).toBe(1);
  });
});
