import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readProjectConfig } from '../../config/read.js';
import { hashContent } from '../../plan/hash.js';
import { answerWithDefaults } from '../../prompts/defaults.js';
import { createFixture, type FixtureFiles } from '../../testing/fixture.js';
import { createScriptedPrompter, type Question, type Respond } from '../../testing/prompter.js';
import { openTestSharedSkills } from '../../testing/shared-skills.js';
import { createSkillDocument, createSkillPackage } from '../../testing/skill-package.js';
import { runInit } from '../init/run.js';
import { runSkillsStatus } from './status.js';
import { runSkillsUpdate } from './update.js';
import { runSkillsSync } from './sync.js';

const fixtures: Array<{ remove: () => Promise<void> }> = [];
const formsPackage = 'node_modules/@acme/forms';
const openSharedSkills = openTestSharedSkills();

// Accepts defaults, unless a handler overrides the question.
function answer(overrides: (question: Question) => ReturnType<Respond> | undefined = () => undefined): Respond {

  return (question) => {
    const override = overrides(question);

    if (override !== undefined) {

      return override;
    }

    if (question.kind === 'multiselect') {

      return question.initialValues ?? [];
    }

    if (question.kind === 'text') {

      return question.defaultValue ?? '';
    }

    return question.initialValue ?? question.choices[0]?.value ?? '';
  };
}

async function createInitializedProject(extra: FixtureFiles = {}) {
  const fixture = await createFixture({
    'package.json': { name: 'shop', private: true, packageManager: 'pnpm@10.28.1', dependencies: { next: '15.0.0', '@acme/forms': '1.0.0' } },
    ...createSkillPackage(formsPackage, { name: '@acme/forms', version: '1.0.0', skills: ['build-forms'] }),
    ...extra,
  });
  const { prompter } = createScriptedPrompter(
    answer((question) => (question.kind === 'multiselect' && question.message === 'Select skills to install' ? question.choices.map((choice) => choice.value) : undefined)),
  );

  fixtures.push(fixture);

  const status = await runInit({
    directory: fixture.root,
    version: '0.1.0',
    prompter,
    installDependency: async () => undefined,
    openSharedSkills,
  });

  expect(status).toBe('complete');

  return fixture.root;
}

async function upgradeForms(projectRoot: string, content = createSkillDocument('build-forms', 'Use build-forms v2')) {
  await writeFile(join(projectRoot, formsPackage, 'package.json'), JSON.stringify({
    name: '@acme/forms',
    version: '2.0.0',
    jfdevelops: { skills: [{ name: 'build-forms', path: './skills/build-forms' }] },
  }));
  await writeFile(join(projectRoot, formsPackage, 'skills/build-forms/SKILL.md'), content);
}

async function readText(projectRoot: string, path: string) {

  return readFile(join(projectRoot, path), 'utf8');
}

async function getStatus(projectRoot: string) {
  const { prompter, transcript } = createScriptedPrompter(answer());
  const status = await runSkillsStatus({ directory: projectRoot, prompter, openSharedSkills });

  return { status, transcript, table: transcript.find((line) => line.startsWith('note [Enabled skills]')) ?? '' };
}

afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((fixture) => fixture.remove()));
});

describe('runSkillsStatus', () => {
  it('reports every enabled skill as current right after init', async () => {
    const projectRoot = await createInitializedProject();
    const { status, table, transcript } = await getStatus(projectRoot);

    expect(status).toBe('in-sync');
    expect(table).toMatch(/build-forms\s+current\s+@acme\/forms@1\.0\.0/);
    expect(table).toMatch(/jf-git\s+current\s+@jfdevelops\/skills@/);
    expect(transcript.at(-1)).toBe('outro: All skills are in sync.');
  });

  it('reports upgraded packages, edited copies, and removed sources', async () => {
    const projectRoot = await createInitializedProject();

    await upgradeForms(projectRoot);
    await writeFile(join(projectRoot, '.claude/skills/jf-git/SKILL.md'), 'my edits\n');

    const upgraded = await getStatus(projectRoot);

    expect(upgraded.status).toBe('out-of-sync');
    expect(upgraded.table).toMatch(/build-forms\s+outdated\s+@acme\/forms@2\.0\.0 · 1\.0\.0 → 2\.0\.0, 2 outdated files/);
    expect(upgraded.table).toMatch(/jf-git\s+modified\s+.* · 1 locally edited file/);

    await rm(join(projectRoot, formsPackage), { recursive: true });

    expect((await getStatus(projectRoot)).table).toMatch(/build-forms\s+missing-source\s+@acme\/forms@1\.0\.0 · @acme\/forms is not installed/);
  });

  it('fails clearly without a configuration', async () => {
    const fixture = await createFixture({ 'package.json': { name: 'bare' } });
    const { prompter, transcript } = createScriptedPrompter(answer());

    fixtures.push(fixture);

    await expect(runSkillsStatus({ directory: fixture.root, prompter })).resolves.toBe('failed');
    expect(transcript).toContain('error: No jfdevelops.json found. Run jfdevelops init first.');
  });

  it('does not list required shared skills as addable', async () => {
    const fixture = await createFixture({
      'package.json': { name: 'shop', private: true, packageManager: 'pnpm@10.28.1', dependencies: { next: '15.0.0', '@acme/forms': '1.0.0' } },
      'jfdevelops.json': {
        schemaVersion: 1,
        generator: { package: '@jfdevelops/cli', version: '0.1.0' },
        project: { name: 'shop', packageManager: 'pnpm' },
        targets: [{ path: '.', kind: 'app', template: 'next-app' }],
        addons: [],
        agents: ['cursor'],
        formatter: 'prettier',
        skills: [],
        managedFiles: [],
      },
      ...createSkillPackage(formsPackage, { name: '@acme/forms', version: '1.0.0', skills: ['build-forms'] }),
    });

    fixtures.push(fixture);

    const { status, transcript } = await getStatus(fixture.root);
    const available = transcript.find((line) => line.startsWith('info: Also available from installed packages:'));

    expect(status).not.toBe('failed');
    expect(available).toBe('info: Also available from installed packages: build-forms. Run jfdevelops add skill <name> to enable one.');
  });
});

describe('runSkillsSync', () => {
  it('updates unchanged copies to the installed version and records it', async () => {
    const projectRoot = await createInitializedProject();

    await upgradeForms(projectRoot);

    const { prompter } = createScriptedPrompter(answer());

    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter })).resolves.toBe('complete');
    expect(await readText(projectRoot, '.agents/skills/build-forms/SKILL.md')).toContain('Use build-forms v2');
    expect(await readText(projectRoot, '.claude/skills/build-forms/SKILL.md')).toContain('description: Use build-forms v2');
    expect(await readText(projectRoot, 'AGENTS.md')).toContain('): Use build-forms v2');
    expect((await readProjectConfig(projectRoot))?.skills.find((skill) => skill.name === 'build-forms')?.source.version).toBe('2.0.0');
    expect((await getStatus(projectRoot)).status).toBe('in-sync');

    const repeat = createScriptedPrompter(answer());

    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter: repeat.prompter })).resolves.toBe('unchanged');
  });

  it('replaces copies from before agents were selectable with stubs and removes unneeded ones', async () => {
    const projectRoot = await createInitializedProject();
    const recorded = await readProjectConfig(projectRoot);

    if (!recorded) {
      throw new Error('init did not record jfdevelops.json');
    }

    const { agents: _agents, ...config } = recorded;
    const fullCopy = await readFile(join(projectRoot, '.agents/skills/build-forms/SKILL.md'));
    const owner = { type: 'skill' as const, name: 'build-forms' };
    const legacyPaths = ['.claude/skills/build-forms/SKILL.md', '.cursor/skills/build-forms/SKILL.md', '.github/skills/build-forms/SKILL.md'];

    for (const path of legacyPaths) {
      await mkdir(join(projectRoot, dirname(path)), { recursive: true });
      await writeFile(join(projectRoot, path), fullCopy);
    }

    const legacyRecords = legacyPaths.map((path) => ({ path, owner, sha256: hashContent(fullCopy) }));
    const managedFiles = [...config.managedFiles.filter((file) => !legacyPaths.includes(file.path)), ...legacyRecords];

    await writeFile(join(projectRoot, 'jfdevelops.json'), JSON.stringify({ ...config, managedFiles }));
    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter: createScriptedPrompter(answer()).prompter })).resolves.toBe('complete');

    expect(await readText(projectRoot, '.claude/skills/build-forms/SKILL.md')).toContain('Read and follow `.agents/skills/build-forms/SKILL.md`');
    expect(existsSync(join(projectRoot, '.cursor/skills/build-forms'))).toBe(false);
    expect(existsSync(join(projectRoot, '.github/skills/build-forms'))).toBe(false);
    expect((await readProjectConfig(projectRoot))?.managedFiles.map((file) => file.path)).not.toContain('.cursor/skills/build-forms/SKILL.md');
  });

  it('asks before replacing locally edited copies', async () => {
    const projectRoot = await createInitializedProject();

    await upgradeForms(projectRoot);
    await writeFile(join(projectRoot, '.claude/skills/build-forms/SKILL.md'), 'my edits\n');

    const { prompter, transcript } = createScriptedPrompter(answer());

    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter })).resolves.toBe('complete');
    expect(transcript).toContain('? How should .claude/skills/build-forms/SKILL.md be handled?');
    expect(await readText(projectRoot, '.claude/skills/build-forms/SKILL.md')).toBe('my edits\n');
    expect(await readText(projectRoot, '.agents/skills/build-forms/SKILL.md')).toContain('Use build-forms v2');
    expect((await getStatus(projectRoot)).table).toMatch(/build-forms\s+modified/);
  });

  it('removes skills whose source package is gone when chosen', async () => {
    const projectRoot = await createInitializedProject();

    await rm(join(projectRoot, formsPackage), { recursive: true });

    const { prompter, transcript } = createScriptedPrompter(answer());

    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter })).resolves.toBe('complete');
    expect(transcript).toContain('? These skills come from packages that are no longer installed. Which should be removed?');
    expect(existsSync(join(projectRoot, '.agents/skills/build-forms'))).toBe(false);
    expect(await readText(projectRoot, 'AGENTS.md')).not.toContain('build-forms');
    expect((await readProjectConfig(projectRoot))?.skills.map((skill) => skill.name)).not.toContain('build-forms');
  });

  it('keeps skills whose source package is gone when not chosen', async () => {
    const projectRoot = await createInitializedProject();

    await rm(join(projectRoot, formsPackage), { recursive: true });

    const { prompter } = createScriptedPrompter(answer((question) => (question.kind === 'multiselect' ? [] : undefined)));

    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter })).resolves.toBe('complete');
    expect(existsSync(join(projectRoot, '.agents/skills/build-forms/SKILL.md'))).toBe(true);
    expect(await readText(projectRoot, 'AGENTS.md')).toContain('): @acme/forms is not installed');
    expect((await readProjectConfig(projectRoot))?.skills.map((skill) => skill.name)).toContain('build-forms');

    const repeat = createScriptedPrompter(answer((question) => (question.kind === 'multiselect' ? [] : undefined)));

    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter: repeat.prompter })).resolves.toBe('unchanged');
  });

  it('keeps skills whose source package is gone when it cannot ask, and removes them with the flag', async () => {
    const projectRoot = await createInitializedProject();

    await rm(join(projectRoot, formsPackage), { recursive: true });

    const { prompter, transcript } = createScriptedPrompter(() => {
      throw new Error('Must not prompt');
    });

    await runSkillsSync({ directory: projectRoot, openSharedSkills, prompter: answerWithDefaults(prompter) });
    expect(existsSync(join(projectRoot, '.agents/skills/build-forms/SKILL.md'))).toBe(true);
    expect((await readProjectConfig(projectRoot))?.skills.map((skill) => skill.name)).toContain('build-forms');
    expect(transcript).toContain('warn: Kept skills whose source package is no longer installed: build-forms. Pass --remove-missing to remove them.');

    // The flag answers the question in a terminal too.
    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter, isRemovingMissing: true })).resolves.toBe('complete');
    expect(existsSync(join(projectRoot, '.agents/skills/build-forms'))).toBe(false);
    expect((await readProjectConfig(projectRoot))?.skills.map((skill) => skill.name)).not.toContain('build-forms');
  });

  it('asks which version to use when several are installed', async () => {
    const fixture = await createFixture({
      'package.json': { name: 'monorepo', private: true, packageManager: 'pnpm@10.28.1', dependencies: { '@acme/forms': '1.0.0' } },
      'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
      'packages/ui/package.json': { name: '@acme/ui', version: '0.0.0', exports: './src/index.ts', dependencies: { '@acme/forms': '2.0.0' } },
      ...createSkillPackage(formsPackage, { name: '@acme/forms', version: '1.0.0', skills: ['build-forms'] }),
    });
    const init = createScriptedPrompter(
      answer((question) => (question.kind === 'multiselect' && question.message === 'Select skills to install' ? question.choices.map((choice) => choice.value) : undefined)),
    );

    fixtures.push(fixture);
    await runInit({ directory: fixture.root, version: '0.1.0', prompter: init.prompter, installDependency: async () => undefined, openSharedSkills });
    await mkdir(join(fixture.root, 'packages/ui', formsPackage, 'skills/build-forms'), { recursive: true });
    await upgradeForms(join(fixture.root, 'packages/ui'));

    expect((await getStatus(fixture.root)).table).toMatch(/build-forms\s+ambiguous\s+.*more than one installed version \(1\.0\.0, 2\.0\.0\); run jfdevelops skills sync to choose/);

    const { prompter, transcript } = createScriptedPrompter(answer((question) => (question.kind === 'select' && question.message.startsWith('build-forms is installed') ? '2.0.0' : undefined)));

    await expect(runSkillsSync({ directory: fixture.root, openSharedSkills, prompter })).resolves.toBe('complete');
    expect(transcript).toContain('? build-forms is installed in more than one version. Which should be used?');
    expect(await readText(fixture.root, '.agents/skills/build-forms/SKILL.md')).toContain('Use build-forms v2');
    expect((await readProjectConfig(fixture.root))?.skills.find((skill) => skill.name === 'build-forms')?.source.version).toBe('2.0.0');
  });

  it('applies unedited updates without asking', async () => {
    const projectRoot = await createInitializedProject();

    await upgradeForms(projectRoot);

    const { prompter, transcript } = createScriptedPrompter(() => {
      throw new Error('Must not ask');
    });

    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter })).resolves.toBe('complete');
    expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
    expect(await readText(projectRoot, '.agents/skills/build-forms/SKILL.md')).toContain('v2');
  });

  it('writes nothing when a conflict question is cancelled', async () => {
    const projectRoot = await createInitializedProject();
    const before = await readText(projectRoot, 'jfdevelops.json');

    await upgradeForms(projectRoot);
    await writeFile(join(projectRoot, '.agents/skills/build-forms/SKILL.md'), 'local edit');

    const { prompter, transcript } = createScriptedPrompter(answer((question) => (question.message.startsWith('How should') ? 'cancel' : undefined)));

    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter })).resolves.toBe('cancelled');
    expect(transcript.at(-1)).toBe('cancel: Sync cancelled. No skill copies were changed.');
    expect(await readText(projectRoot, 'jfdevelops.json')).toBe(before);
    expect(await readText(projectRoot, '.agents/skills/build-forms/SKILL.md')).toBe('local edit');
  });

  it('applies a conflict policy without asking', async () => {
    const projectRoot = await createInitializedProject();

    await upgradeForms(projectRoot);
    await writeFile(join(projectRoot, '.agents/skills/build-forms/SKILL.md'), 'local edit');

    const { prompter, transcript } = createScriptedPrompter(() => {
      throw new Error('Must not ask');
    });

    await expect(runSkillsSync({ directory: projectRoot, openSharedSkills, prompter, conflicts: 'overwrite' })).resolves.toBe('complete');
    expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
    expect(await readText(projectRoot, '.agents/skills/build-forms/SKILL.md')).toContain('v2');
  });
});

describe('runSkillsUpdate', () => {
  it('explains that completed package upgrades remain after cancelling the skill file review', async () => {
    const projectRoot = await createInitializedProject();

    await writeFile(join(projectRoot, '.agents/skills/build-forms/SKILL.md'), 'local edit');

    const before = await readText(projectRoot, '.agents/skills/build-forms/SKILL.md');
    const { prompter, transcript } = createScriptedPrompter(answer((question) => (question.message.startsWith('How should') ? 'cancel' : undefined)));

    await expect(runSkillsUpdate({
      directory: projectRoot,
      openSharedSkills,
      skillNames: ['build-forms'],
      prompter,
      installPackage: async () => {
        await upgradeForms(projectRoot);
        await writeFile(join(projectRoot, 'pnpm-lock.yaml'), 'updated source package lockfile');
      },
    })).resolves.toBe('cancelled');
    expect(await readText(projectRoot, 'pnpm-lock.yaml')).toBe('updated source package lockfile');
    expect(await readText(projectRoot, '.agents/skills/build-forms/SKILL.md')).toBe(before);
    expect(transcript).toContain('cancel: Sync cancelled. No skill copies were changed.');
    expect(transcript).toContain('info: Source package upgrades remain installed, including manifest and lockfile changes.');
    expect(transcript.join('\n')).not.toContain('No files were changed');
  });

  it('reports a package installation failure without changing skill copies', async () => {
    const projectRoot = await createInitializedProject();
    const before = await readText(projectRoot, '.agents/skills/build-forms/SKILL.md');

    await expect(runSkillsUpdate({ directory: projectRoot, openSharedSkills, prompter: createScriptedPrompter(answer()).prompter, installPackage: async () => { throw new Error('offline'); } })).resolves.toBe('failed');
    expect(await readText(projectRoot, '.agents/skills/build-forms/SKILL.md')).toBe(before);
  });

  it('syncs local package skills without replacing the local dependency with a registry version', async () => {
    const projectRoot = await createInitializedProject();

    await writeFile(join(projectRoot, 'package.json'), JSON.stringify({ name: 'shop', packageManager: 'pnpm@10.28.1', dependencies: { '@acme/forms': 'workspace:*' } }));
    await upgradeForms(projectRoot);
    const installs: string[] = [];

    await expect(runSkillsUpdate({ directory: projectRoot, openSharedSkills, skillNames: ['build-forms'], prompter: createScriptedPrompter(answer()).prompter, installPackage: async (options) => void installs.push(options.packageName) })).resolves.toBe('complete');
    expect(installs).toEqual([]);
    expect(await readText(projectRoot, '.agents/skills/build-forms/SKILL.md')).toContain('Use build-forms v2');
  });

  it('updates the selected source package and synchronizes only the selected copy', async () => {
    const projectRoot = await createInitializedProject();
    const beforeGit = await readText(projectRoot, '.agents/skills/jf-git/SKILL.md');
    const installs: string[] = [];
    const { prompter } = createScriptedPrompter(answer());
    const status = await runSkillsUpdate({
      directory: projectRoot,
      openSharedSkills,
      skillNames: ['build-forms'],
      prompter,
      installPackage: async (options) => {
        installs.push(options.packageName);
        expect(options.isDevelopment).toBe(false);
        await upgradeForms(projectRoot);
      },
    });

    expect(status).toBe('complete');
    expect(installs).toEqual(['@acme/forms@latest']);
    expect(await readText(projectRoot, '.agents/skills/build-forms/SKILL.md')).toContain('Use build-forms v2');
    expect(await readText(projectRoot, '.agents/skills/jf-git/SKILL.md')).toBe(beforeGit);
    expect((await readProjectConfig(projectRoot))?.skills.find((skill) => skill.name === 'build-forms')?.source.version).toBe('2.0.0');
  });

  it('updates dependency skill packages by default, refreshes shared skills from main, and rejects unknown names before installing', async () => {
    const projectRoot = await createInitializedProject();
    const installs: string[] = [];
    const installPackage = async (options: { packageName: string }) => void installs.push(options.packageName);
    const { prompter, transcript } = createScriptedPrompter(answer());

    await expect(runSkillsUpdate({ directory: projectRoot, openSharedSkills, prompter, installPackage })).resolves.toBe('unchanged');
    expect(installs).toEqual(['@acme/forms@latest']);
    expect(transcript.some((line) => line.includes('Shared convention skills refresh from @jfdevelops/skills main'))).toBe(true);
    installs.length = 0;
    await expect(runSkillsUpdate({ directory: projectRoot, openSharedSkills, skillNames: ['typo'], prompter: createScriptedPrompter(answer()).prompter, installPackage })).resolves.toBe('failed');
    expect(installs).toEqual([]);
  });

  it('upgrades a declared @jfdevelops/skills package while shared skill files still come from main', async () => {
    const projectRoot = await createInitializedProject();
    const manifestPath = join(projectRoot, 'package.json');
    const manifest = JSON.parse(await readText(projectRoot, 'package.json')) as { devDependencies?: Record<string, string> };

    await writeFile(manifestPath, `${JSON.stringify({ ...manifest, devDependencies: { ...manifest.devDependencies, '@jfdevelops/skills': '0.2.1' } }, null, 2)}
`);

    const installs: { packageName: string; isDevelopment: boolean; isExact: boolean }[] = [];

    await expect(runSkillsUpdate({
      directory: projectRoot,
      openSharedSkills,
      prompter: createScriptedPrompter(answer()).prompter,
      installPackage: async (options) => void installs.push({ packageName: options.packageName, isDevelopment: options.isDevelopment, isExact: Boolean(options.isExact) }),
    })).resolves.toBe('unchanged');
    expect(installs).toContainEqual({ packageName: '@jfdevelops/skills@latest', isDevelopment: true, isExact: true });
    expect(installs).toContainEqual(expect.objectContaining({ packageName: '@acme/forms@latest', isExact: true }));
    expect((await readProjectConfig(projectRoot))?.skills.find((skill) => skill.name === 'jf-git')?.source.version).toBe('test-revision');
  });

  it('installs newly required shared skills on a default update without naming them', async () => {
    const projectRoot = await createInitializedProject();
    const config = await readProjectConfig(projectRoot);

    await writeFile(join(projectRoot, 'jfdevelops.json'), `${JSON.stringify({
      ...config,
      skills: (config?.skills ?? []).filter((skill) => skill.name !== 'jf-docs'),
      managedFiles: (config?.managedFiles ?? []).filter((file) => file.owner.type !== 'skill' || file.owner.name !== 'jf-docs'),
    }, null, 2)}\n`);
    await rm(join(projectRoot, '.agents/skills/jf-docs'), { recursive: true, force: true });
    await rm(join(projectRoot, '.claude/skills/jf-docs'), { recursive: true, force: true });

    await expect(runSkillsUpdate({
      directory: projectRoot,
      openSharedSkills,
      prompter: createScriptedPrompter(answer()).prompter,
      installPackage: async () => undefined,
    })).resolves.toBe('complete');
    expect(existsSync(join(projectRoot, '.agents/skills/jf-docs/SKILL.md'))).toBe(true);
    expect((await readProjectConfig(projectRoot))?.skills.map((skill) => skill.name)).toContain('jf-docs');
  });

  it('installs source packages without asking', async () => {
    const projectRoot = await createInitializedProject();
    const installs: string[] = [];
    const { prompter, transcript } = createScriptedPrompter(answer());

    await runSkillsUpdate({ directory: projectRoot, openSharedSkills, prompter, installPackage: async (options) => void installs.push(options.packageName) });
    expect(installs).toContain('@acme/forms@latest');
    expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
  });

  it('keeps unselected skills untouched even when they share the updated source package', async () => {
    const projectRoot = await createInitializedProject({
      ...createSkillPackage(formsPackage, { name: '@acme/forms', version: '1.0.0', skills: ['build-forms', 'validate-forms'] }),
    });
    const before = await readText(projectRoot, '.agents/skills/validate-forms/SKILL.md');

    await expect(runSkillsUpdate({
      directory: projectRoot,
      openSharedSkills,
      skillNames: ['build-forms'],
      prompter: createScriptedPrompter(answer()).prompter,
      installPackage: async () => {
        await upgradeForms(projectRoot);
        await writeFile(join(projectRoot, formsPackage, 'skills/validate-forms/SKILL.md'), createSkillDocument('validate-forms', 'v2'));
      },
    })).resolves.toBe('complete');
    expect(await readText(projectRoot, '.agents/skills/validate-forms/SKILL.md')).toBe(before);
    expect((await readProjectConfig(projectRoot))?.skills.find((skill) => skill.name === 'validate-forms')?.source.version).toBe('1.0.0');
  });
});
