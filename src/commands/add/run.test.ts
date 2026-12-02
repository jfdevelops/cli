import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, assert, describe, expect, it } from 'vitest';
import { readProjectConfig } from '../../config/read.js';
import { writeProjectConfig } from '../../config/write.js';
import { createChangePlan } from '../../plan/create.js';
import { hashContent } from '../../plan/hash.js';
import { createProjectUpdateFiles } from '../update/files.js';
import type { PackageInstaller } from '../../dependencies/install.js';
import { createFixture, type FixtureFiles } from '../../testing/fixture.js';
import { createScriptedPrompter, type Question, type Respond } from '../../testing/prompter.js';
import { openTestSharedSkills } from '../../testing/shared-skills.js';
import { createSkillDocument, createSkillPackage } from '../../testing/skill-package.js';
import { runInit } from '../init/run.js';
import { runSkillsStatus } from '../skills/status.js';
import { runAdd, runAddList, type AddOptions } from './run.js';

const fixtures: Array<{ remove: () => Promise<void> }> = [];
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

// Creates a project and runs init, enabling only the listed optional skills.
async function createInitializedProject(files: FixtureFiles, enabledSkills: string[]) {
  const fixture = await createFixture(files);
  const { prompter } = createScriptedPrompter(
    answer((question) => {
      if (question.kind === 'multiselect' && question.message === 'Select skills to install') {

        return question.choices.filter((choice) => enabledSkills.includes(choice.label)).map((choice) => choice.value);
      }

      if (question.kind === 'multiselect' && question.message === 'Which coding agents should load the skills?') {

        return question.initialValues ?? [];
      }

      return question.kind === 'multiselect' ? [] : undefined;
    }),
  );

  fixtures.push(fixture);

  await expect(runInit({
    directory: fixture.root,
    version: '0.1.0',
    prompter,
    installDependency: async () => undefined,
    openSharedSkills,
  })).resolves.toBe('complete');

  return fixture.root;
}

function createAppFiles(extra: FixtureFiles = {}): FixtureFiles {

  return {
    'package.json': { name: 'shop', private: true, packageManager: 'pnpm@10.28.1', dependencies: { next: '15.0.0', '@acme/forms': '1.0.0' } },
    ...createSkillPackage('node_modules/@acme/forms', { name: '@acme/forms', version: '1.0.0', skills: ['build-forms', 'validate-forms'] }),
    ...extra,
  };
}

function createWorkspaceFiles(): FixtureFiles {

  return {
    'package.json': { name: 'monorepo', private: true, packageManager: 'pnpm@10.28.1' },
    'pnpm-workspace.yaml': '# Workspace packages\npackages:\n  - packages/*\n',
    'packages/ui/package.json': { name: '@acme/ui', version: '0.0.0', exports: './src/index.ts' },
  };
}

async function readText(projectRoot: string, path: string) {

  return readFile(join(projectRoot, path), 'utf8');
}

async function add(
  projectRoot: string,
  {
    onPlanned,
    ...options
  }: Omit<Partial<AddOptions>, 'directory' | 'prompter' | 'openSharedSkills'> & {
    // Runs once the planned changes are shown and before they are applied.
    onPlanned?: () => void;
  },
  respond = answer(),
) {
  const { prompter: scripted, transcript } = createScriptedPrompter(respond);
  const prompter = {
    ...scripted,
    note: (message: string, title?: string) => {
      scripted.note(message, title);

      if (title === 'Planned changes') {
        onPlanned?.();
      }
    },
  };
  const status = await runAdd({ openSharedSkills, directory: projectRoot, prompter, ...options });

  return { status, transcript };
}

afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((fixture) => fixture.remove()));
});

describe('runAddList', () => {
  it('lists skills, addons, and package availability without changing anything', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), ['build-forms']);
    const before = await readText(projectRoot, 'jfdevelops.json');
    const { prompter, transcript } = createScriptedPrompter(answer());

    await expect(runAddList({ openSharedSkills, directory: projectRoot, prompter })).resolves.toBe('complete');

    const listing = transcript.find((line) => line.startsWith('note [Available additions]')) ?? '';

    expect(listing).toContain('validate-forms · @acme/forms@1.0.0 · project root');
    expect(listing).not.toContain('build-forms');
    expect(listing).toContain('convex · Convex backend');
    expect(listing).toContain('Unavailable: this project has no workspace');
    expect(await readText(projectRoot, 'jfdevelops.json')).toBe(before);
  });
});

describe('add skill', () => {
  it('enables one skill and lists it in AGENTS.md', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), ['build-forms']);
    const before = createScriptedPrompter(answer());

    await runSkillsStatus({ openSharedSkills, directory: projectRoot, prompter: before.prompter });
    expect(before.transcript).toContain('info: Also available from installed packages: validate-forms. Run jfdevelops add skill <name> to enable one.');

    const { status, transcript } = await add(projectRoot, { kind: 'skill', name: 'validate-forms' });

    expect(status).toBe('complete');
    expect(transcript.at(-1)).toBe('outro: Enabled validate-forms.');
    expect(existsSync(join(projectRoot, '.claude/skills/validate-forms/SKILL.md'))).toBe(true);
    expect(await readText(projectRoot, 'AGENTS.md')).toMatch(/build-forms[\s\S]*validate-forms/);
    expect((await readProjectConfig(projectRoot))?.skills.map((skill) => skill.name)).toContain('validate-forms');

    const status2 = createScriptedPrompter(answer());

    await expect(runSkillsStatus({ openSharedSkills, directory: projectRoot, prompter: status2.prompter })).resolves.toBe('in-sync');
  });

  it('reports skills that are already enabled or unavailable', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), ['build-forms']);
    const enabled = await add(projectRoot, { kind: 'skill', name: 'build-forms' });
    const unknown = await add(projectRoot, { kind: 'skill', name: 'missing-skill' });

    expect(enabled.status).toBe('unchanged');
    expect(enabled.transcript.at(-1)).toBe('outro: build-forms is already enabled. Run jfdevelops skills sync to update it.');
    expect(unknown.status).toBe('failed');
    expect(unknown.transcript).toContain('error: No installed package provides a skill named missing-skill. Available: validate-forms.');
  });

  it('asks which source to use when several packages provide the skill', async () => {
    const projectRoot = await createInitializedProject(
      createAppFiles({
        'package.json': { name: 'shop', private: true, packageManager: 'pnpm@10.28.1', dependencies: { '@acme/forms': '1.0.0', '@other/forms': '3.0.0' } },
        ...createSkillPackage('node_modules/@other/forms', { name: '@other/forms', version: '3.0.0', skills: ['validate-forms'] }),
      }),
      [],
    );
    const { status, transcript } = await add(
      projectRoot,
      { kind: 'skill', name: 'validate-forms' },
      answer((question) => (question.kind === 'select' ? '@other/forms@3.0.0' : undefined)),
    );

    expect(status).toBe('complete');
    expect(transcript).toContain('? validate-forms is provided by more than one package or version. Which should be installed?');
    expect((await readProjectConfig(projectRoot))?.skills.find((skill) => skill.name === 'validate-forms')?.source.package).toBe('@other/forms');
  });

  it('adds a named skill without asking', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), ['build-forms']);
    const { status, transcript } = await add(projectRoot, { kind: 'skill', name: 'validate-forms' }, () => {
      throw new Error('Must not ask');
    });

    expect(status).toBe('complete');
    expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
  });

  it('writes nothing when a conflict question is cancelled', async () => {
    const projectRoot = await createInitializedProject({ ...createAppFiles(), '.claude/skills/validate-forms/SKILL.md': 'mine\n' }, ['build-forms']);
    const before = await readText(projectRoot, 'jfdevelops.json');
    const { status, transcript } = await add(projectRoot, { kind: 'skill', name: 'validate-forms' }, answer((question) => (question.message.startsWith('How should') ? 'cancel' : undefined)));

    expect(status).toBe('cancelled');
    expect(transcript.at(-1)).toBe('cancel: Add cancelled. No project files were changed.');
    expect(await readText(projectRoot, 'jfdevelops.json')).toBe(before);
    expect(existsSync(join(projectRoot, '.agents/skills/validate-forms'))).toBe(false);
  });

  it('takes the source from --source when several packages provide the skill', async () => {
    const projectRoot = await createInitializedProject(
      createAppFiles({
        'package.json': { name: 'shop', private: true, packageManager: 'pnpm@10.28.1', dependencies: { next: '15.0.0', '@acme/forms': '1.0.0', '@other/forms': '1.0.0' } },
        ...createSkillPackage('node_modules/@other/forms', { name: '@other/forms', version: '1.0.0', skills: ['validate-forms'] }),
      }),
      [],
    );
    const { status, transcript } = await add(projectRoot, { kind: 'skill', name: 'validate-forms', source: '@other/forms' });

    expect(status).toBe('complete');
    expect(transcript.filter((line) => line.startsWith('?'))).toEqual([]);
    expect((await readProjectConfig(projectRoot))?.skills.find((skill) => skill.name === 'validate-forms')?.source.package).toBe('@other/forms');
  });
});

describe('add addon', () => {
  // Stands in for the package manager: installs a package that ships one skill.
  const installConvex: PackageInstaller = async ({ directory, packageName, isDevelopment }) => {
    const manifestPath = join(directory, 'package.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, Record<string, string>>;
    const field = isDevelopment ? 'devDependencies' : 'dependencies';

    manifest[field] = { ...manifest[field], [packageName]: '1.20.0' };
    await writeFile(manifestPath, JSON.stringify(manifest));
    await mkdir(join(directory, 'node_modules', packageName, 'skills/convex-functions'), { recursive: true });
    await writeFile(
      join(directory, 'node_modules', packageName, 'package.json'),
      JSON.stringify({ name: packageName, version: '1.20.0', jfdevelops: { skills: [{ name: 'convex-functions', path: './skills/convex-functions' }] } }),
    );
    await writeFile(join(directory, 'node_modules', packageName, 'skills/convex-functions/SKILL.md'), createSkillDocument('convex-functions'));
  };

  it('installs a missing addon without asking first and offers its skills', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), ['build-forms']);
    const { status, transcript } = await add(projectRoot, { kind: 'addon', name: 'convex', installPackage: installConvex });

    expect(status).toBe('complete');
    expect(transcript).toContain('info: Installing convex in the project root with `pnpm add convex`.');
    expect(transcript).toContain('? Select the addon skills to install');
    expect(existsSync(join(projectRoot, '.agents/skills/convex-functions/SKILL.md'))).toBe(true);
    expect(await readProjectConfig(projectRoot)).toMatchObject({ addons: [{ name: 'convex', options: {} }] });
  });

  it('adopts an installed integration without reinstalling it', async () => {
    const projectRoot = await createInitializedProject(
      createAppFiles({
        'package.json': { name: 'shop', private: true, packageManager: 'pnpm@10.28.1', devDependencies: { portless: '0.4.0' } },
        ...createSkillPackage('node_modules/portless', { name: 'portless', version: '0.4.0', skills: ['portless-dev'] }),
      }),
      [],
    );
    const listing = createScriptedPrompter(answer());

    await runAddList({ openSharedSkills, directory: projectRoot, prompter: listing.prompter });
    expect(listing.transcript.join('\n')).not.toContain('portless-dev');

    const { status, transcript } = await add(projectRoot, { kind: 'addon', name: 'portless', installPackage: () => Promise.reject(new Error('should not install')) });

    expect(status).toBe('complete');
    expect(transcript.some((line) => line.startsWith('? Install'))).toBe(false);
    expect((await readProjectConfig(projectRoot))?.skills.map((skill) => skill.name)).toContain('portless-dev');
  });

  // Stands in for the package manager: installs @jfdevelops/docs, which ships no skills.
  const installDocs: PackageInstaller = async ({ directory, packageName }) => {
    const manifestPath = join(directory, 'package.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, Record<string, string>>;

    manifest.devDependencies = { ...manifest.devDependencies, [packageName]: '0.1.0' };
    await writeFile(manifestPath, JSON.stringify(manifest));
    await mkdir(join(directory, 'node_modules', packageName), { recursive: true });
    await writeFile(join(directory, 'node_modules', packageName, 'package.json'), JSON.stringify({ name: packageName, version: '0.1.0' }));
  };

  it('sets up docs generation with scripts, ignore entries, a README, and a docs workflow', async () => {
    const projectRoot = await createInitializedProject(
      createAppFiles({
        'package.json': { name: '@acme/forms-kit', private: true, packageManager: 'pnpm@10.28.1', scripts: { 'docs:check': 'custom check' } },
        '.gitignore': 'node_modules/\n',
      }),
      [],
    );
    const { status, transcript } = await add(projectRoot, { kind: 'addon', name: 'docs', installPackage: installDocs });

    expect(status).toBe('complete');
    expect(transcript).toContain('info: Installing @jfdevelops/docs in the project root with `pnpm add --save-dev @jfdevelops/docs`.');
    expect(transcript).toContain('? Library name shown in the docs');
    expect(JSON.parse(await readText(projectRoot, 'package.json')).scripts).toEqual({ 'docs:generate': 'jfdevelops-docs generate', 'docs:check': 'custom check' });
    expect(await readText(projectRoot, '.gitignore')).toBe('node_modules/\n\n# Generated by @jfdevelops/docs\ndocs/docs.json\ndocs/**/meta.json\n');
    expect(await readText(projectRoot, 'docs/README.md')).toContain('framework/<framework>/v<major>/');

    const workflow = await readText(projectRoot, '.github/workflows/docs.yml');

    expect(workflow).toContain("      - 'docs/**'\n      - 'src/**'\n      - 'package.json'\n      - 'CHANGELOG.md'");
    expect(workflow).toContain('      - uses: pnpm/action-setup@v6');
    expect(workflow).toContain('      - run: pnpm install --frozen-lockfile\n      - run: pnpm run docs:generate\n      - run: pnpm run docs:check');

    const config = await readProjectConfig(projectRoot);

    expect(config?.addons).toEqual([{ name: 'docs', options: { package: '.', name: 'Forms Kit' } }]);
    expect(config?.managedFiles).toContainEqual(expect.objectContaining({ path: '.github/workflows/docs.yml', owner: { type: 'addon', name: 'docs' } }));
  });

  it('edits a managed package.json and .gitignore and keeps them managed', async () => {
    const projectRoot = await createInitializedProject(createAppFiles({ '.gitignore': 'node_modules/\n' }), []);
    const config = await readProjectConfig(projectRoot);
    const project = { type: 'project' as const };

    assert(config);
    await writeProjectConfig(projectRoot, {
      ...config,
      managedFiles: [
        ...config.managedFiles,
        { path: '.gitignore', owner: project, sha256: hashContent(await readText(projectRoot, '.gitignore')) },
        { path: 'package.json', owner: project, sha256: hashContent(await readText(projectRoot, 'package.json')) },
      ],
    });

    const { status } = await add(projectRoot, { kind: 'addon', name: 'docs', installPackage: installDocs });
    const managedFiles = (await readProjectConfig(projectRoot))?.managedFiles ?? [];

    expect(status).toBe('complete');
    expect(JSON.parse(await readText(projectRoot, 'package.json')).scripts).toMatchObject({ 'docs:generate': 'jfdevelops-docs generate' });
    expect(managedFiles).toContainEqual({ path: '.gitignore', owner: project, sha256: hashContent(await readText(projectRoot, '.gitignore')) });
    // Installing the package changed package.json first, so it keeps its record and stays marked as locally edited.
    expect(managedFiles).toContainEqual(expect.objectContaining({ path: 'package.json', owner: project }));
  });

  it('finishes the setup of a docs addon that init adopted without options', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), []);

    await installDocs({ directory: projectRoot, packageManager: 'pnpm', packageName: '@jfdevelops/docs', isDevelopment: true });

    const config = await readProjectConfig(projectRoot);

    assert(config);
    await writeProjectConfig(projectRoot, { ...config, addons: [{ name: 'docs', options: {} }] });

    const { status, transcript } = await add(projectRoot, { kind: 'addon', name: 'docs', installPackage: () => Promise.reject(new Error('should not install')) });

    expect(status).toBe('complete');
    expect(transcript.some((line) => line.includes('already enabled'))).toBe(false);
    expect((await readProjectConfig(projectRoot))?.addons).toEqual([{ name: 'docs', options: { package: '.', name: 'Shop' } }]);
    expect(existsSync(join(projectRoot, '.github/workflows/docs.yml'))).toBe(true);
  });

  it('installs docs at the workspace root even when a workspace package already has it', async () => {
    const files = createWorkspaceFiles();
    const projectRoot = await createInitializedProject(
      { ...files, 'packages/ui/package.json': { name: '@acme/ui', version: '0.0.0', devDependencies: { '@jfdevelops/docs': '0.1.0' } } },
      [],
    );
    const { status, transcript } = await add(projectRoot, { kind: 'addon', name: 'docs', installPackage: installDocs });

    expect(status).toBe('complete');
    expect(transcript).toContain('info: Installing @jfdevelops/docs in the project root with `pnpm add --save-dev --workspace-root @jfdevelops/docs`.');
    expect(transcript.some((line) => line.startsWith('? Where should'))).toBe(false);
    expect(JSON.parse(await readText(projectRoot, 'package.json')).devDependencies).toEqual({ '@jfdevelops/docs': '0.1.0' });
  });

  it('rejects unsupported addons', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), []);
    const { status, transcript } = await add(projectRoot, { kind: 'addon', name: 'left-pad' });

    expect(status).toBe('failed');
    expect(transcript).toContain('error: Unsupported addon: left-pad. Supported: convex, docs, portless, and individual @tanstack/* or @jfdevelops/* libraries.');
  });

  it('asks which version to use when the addon is installed in several versions', async () => {
    const projectRoot = await createInitializedProject(
      {
        'package.json': { name: 'monorepo', private: true, packageManager: 'pnpm@10.28.1', devDependencies: { portless: '1.0.0' } },
        'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
        'packages/ui/package.json': { name: '@acme/ui', version: '1.0.0', exports: './index.js', devDependencies: { portless: '2.0.0' } },
        ...createSkillPackage('node_modules/portless', { name: 'portless', version: '1.0.0', skills: ['portless-dev'] }),
        ...createSkillPackage('packages/ui/node_modules/portless', { name: 'portless', version: '2.0.0', skills: ['portless-dev'] }),
      },
      [],
    );
    const { status, transcript } = await add(
      projectRoot,
      { kind: 'addon', name: 'portless' },
      answer((question) => (question.kind === 'select' && question.message.startsWith('portless-dev is provided') ? 'portless@2.0.0' : undefined)),
    );

    expect(status).toBe('complete');
    expect(transcript).toContain('? portless-dev is provided by more than one package or version. Which should be installed?');
    expect((await readProjectConfig(projectRoot))?.skills.find((skill) => skill.name === 'portless-dev')?.source.version).toBe('2.0.0');
  });

  it('says the package stays installed when cancelled after installing it', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), []);
    const { status, transcript } = await add(
      projectRoot,
      { kind: 'addon', name: 'convex', installPackage: installConvex },
      answer((question) => (question.message === 'Select the addon skills to install' ? 'cancel' : undefined)),
    );

    expect(status).toBe('cancelled');
    expect(transcript.at(-1)).toBe(
      'cancel: Add cancelled. convex was installed, but the addon was not recorded. Run jfdevelops add addon convex again to finish, or uninstall the package.',
    );
    expect(transcript).not.toContain('cancel: Add cancelled. No project files were changed.');
  });

  it('installs at a pnpm workspace root with --workspace-root', async () => {
    const projectRoot = await createInitializedProject(createWorkspaceFiles(), []);
    const installs: unknown[] = [];
    const { transcript } = await add(projectRoot, {
      kind: 'addon',
      name: 'convex',
      installPackage: async (options) => {
        installs.push(options);
        await installConvex(options);
      },
    });

    expect(transcript).toContain('info: Installing convex in the project root with `pnpm add --workspace-root convex`.');
    expect(installs).toEqual([expect.objectContaining({ isWorkspaceRoot: true })]);
  });
});

describe('add package', () => {
  it('tracks added package tooling for updates while preserving existing managed files', async () => {
    const projectRoot = await createInitializedProject(createWorkspaceFiles(), []);
    const initial = await readProjectConfig(projectRoot);

    if (!initial) {
      throw new Error('Expected initialized configuration');
    }

    await writeFile(join(projectRoot, 'README.md'), 'Project documentation');
    const readme = { path: 'README.md', owner: { type: 'project' as const }, sha256: hashContent('Project documentation') };

    await writeProjectConfig(projectRoot, { ...initial, formatter: 'prettier', managedFiles: [...initial.managedFiles, readme] });
    await expect(add(projectRoot, { kind: 'package', name: '@acme/utils' })).resolves.toMatchObject({ status: 'complete' });
    const config = await readProjectConfig(projectRoot);

    if (!config) {
      throw new Error('Expected configuration after adding the package');
    }

    expect(await readText(projectRoot, 'README.md')).toBe('Project documentation');
    expect(config.managedFiles).toContainEqual(readme);
    expect(config.managedFiles).toContainEqual({ path: 'packages/utils/vite.config.ts', owner: { type: 'project' }, sha256: hashContent(await readText(projectRoot, 'packages/utils/vite.config.ts')) });
    const files = (await createProjectUpdateFiles(projectRoot, config, '0.2.0')).filter((file) => file.path.startsWith('packages/utils/'));
    const managedFiles = config.managedFiles.filter((record) => files.some((file) => file.path === record.path));
    const plan = await createChangePlan({ projectRoot, files, managedFiles, owners: [{ type: 'project' }] });

    expect(plan.conflicts).toEqual([]);
    expect(plan.changes).toContainEqual(expect.objectContaining({ path: 'packages/utils/vite.config.ts', action: 'update' }));
    expect(plan.changes).toContainEqual(expect.objectContaining({ path: 'packages/utils/package.json', action: 'update' }));
    await writeFile(join(projectRoot, 'packages/utils/vite.config.ts'), '// locally edited tooling\n');
    const edited = await createChangePlan({ projectRoot, files, managedFiles, owners: [{ type: 'project' }] });

    expect(edited.conflicts).toContainEqual(expect.objectContaining({ path: 'packages/utils/vite.config.ts', reason: 'locally-edited' }));
  });

  it('scaffolds a library inside an existing workspace pattern', async () => {
    const projectRoot = await createInitializedProject(createWorkspaceFiles(), []);
    const workspaceBefore = await readText(projectRoot, 'pnpm-workspace.yaml');
    const { status, transcript } = await add(projectRoot, { kind: 'package', name: '@acme/utils' });

    expect(status).toBe('complete');
    expect(transcript.at(-1)).toBe('outro: Created @acme/utils in packages/utils. Run pnpm install to link it into the workspace.');
    expect(JSON.parse(await readText(projectRoot, 'packages/utils/package.json'))).toMatchObject({ name: '@acme/utils', type: 'module', scripts: { build: 'vp run package-build' } });
    expect(existsSync(join(projectRoot, 'packages/utils/src/index.ts'))).toBe(true);
    expect(await readText(projectRoot, 'pnpm-workspace.yaml')).toBe(workspaceBefore);
    expect((await readProjectConfig(projectRoot))?.targets).toContainEqual({ path: 'packages/utils', kind: 'library', template: 'typescript-library', options: {} });
  });

  it('asks whether the package is public, defaulting to public in a library workspace', async () => {
    const projectRoot = await createInitializedProject(createWorkspaceFiles(), []);
    const { status, transcript } = await add(projectRoot, { kind: 'package', name: '@acme/utils' });
    const manifest = JSON.parse(await readText(projectRoot, 'packages/utils/package.json')) as { private?: boolean };

    expect(status).toBe('complete');
    expect(transcript).toContain('? Should @acme/utils be published to a registry?');
    expect(manifest.private).toBeUndefined();
  });

  it('marks the package private when that is chosen, and skips the question when a visibility is given', async () => {
    const chosenRoot = await createInitializedProject(createWorkspaceFiles(), []);
    const chosen = await add(chosenRoot, { kind: 'package', name: '@acme/utils' }, answer((question) => (question.kind === 'select' ? 'private' : undefined)));

    expect(chosen.status).toBe('complete');
    expect(JSON.parse(await readText(chosenRoot, 'packages/utils/package.json'))).toMatchObject({ name: '@acme/utils', private: true });

    const flaggedRoot = await createInitializedProject(createWorkspaceFiles(), []);
    const flagged = await add(flaggedRoot, { kind: 'package', name: '@acme/utils', visibility: 'private' });

    expect(flagged.status).toBe('complete');
    expect(flagged.transcript).not.toContain('? Should @acme/utils be published to a registry?');
    expect(JSON.parse(await readText(flaggedRoot, 'packages/utils/package.json'))).toMatchObject({ private: true });
  });

  it('registers directories outside the workspace patterns', async () => {
    const projectRoot = await createInitializedProject(createWorkspaceFiles(), []);
    const { status } = await add(projectRoot, { kind: 'package', name: 'tools', path: 'libs/tools' });

    expect(status).toBe('complete');
    expect(await readText(projectRoot, 'pnpm-workspace.yaml')).toBe('# Workspace packages\npackages:\n  - packages/*\n  - libs/tools\n');
  });

  it('refuses occupied directories and projects without a workspace', async () => {
    const workspaceRoot = await createInitializedProject(createWorkspaceFiles(), []);
    const occupied = await add(workspaceRoot, { kind: 'package', name: 'ui' });
    const appRoot = await createInitializedProject(createAppFiles(), []);
    const noWorkspace = await add(appRoot, { kind: 'package', name: 'utils' });

    expect(occupied.transcript).toContain('error: packages/ui is already in use.');
    expect(noWorkspace.transcript).toContain('error: add package needs a workspace defined in pnpm-workspace.yaml or package.json workspaces.');
  });

  it('refuses a directory path taken by a file', async () => {
    const projectRoot = await createInitializedProject({ ...createWorkspaceFiles(), 'packages/notes': 'a file' }, []);
    const { status, transcript } = await add(projectRoot, { kind: 'package', name: 'notes' });

    expect(status).toBe('failed');
    expect(transcript).toContain('error: packages/notes is already in use.');
  });

  it('skips brace patterns when choosing the default directory', async () => {
    const projectRoot = await createInitializedProject(
      { ...createWorkspaceFiles(), 'pnpm-workspace.yaml': 'packages:\n  - "{apps,tools}/*"\n  - packages/*\n' },
      [],
    );
    const { status, transcript } = await add(projectRoot, { kind: 'package', name: 'utils' });

    expect(status).toBe('complete');
    expect(transcript).toContain('outro: Created utils in packages/utils. Run pnpm install to link it into the workspace.');
  });

  it('does not record a package whose scaffold failed, so it can be retried', async () => {
    const projectRoot = await createInitializedProject(createWorkspaceFiles(), []);
    // A file appearing between the preview and applying makes that write fail.
    const { status, transcript } = await add(
      projectRoot,
      {
        kind: 'package',
        name: '@acme/utils',
        onPlanned: () => {
          mkdirSync(join(projectRoot, 'packages/utils'), { recursive: true });
          writeFileSync(join(projectRoot, 'packages/utils/package.json'), '{}\n');
        },
      },
    );

    expect(status).toBe('incomplete');
    expect(transcript.at(-1)).toBe('outro: Finished with errors. Remove what was created in packages/utils, then run jfdevelops add package @acme/utils --path packages/utils --public again.');
    expect((await readProjectConfig(projectRoot))?.targets.map((target) => target.path)).not.toContain('packages/utils');
  });
});

describe('failed skill additions', () => {
  it('point to skills sync to finish the remaining files', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), ['build-forms']);
    const { status, transcript } = await add(
      projectRoot,
      {
        kind: 'skill',
        name: 'validate-forms',
        onPlanned: () => {
          mkdirSync(join(projectRoot, '.claude/skills/validate-forms'), { recursive: true });
          writeFileSync(join(projectRoot, '.claude/skills/validate-forms/SKILL.md'), 'mine\n');
        },
      },
    );

    expect(status).toBe('incomplete');
    expect(transcript.at(-1)).toBe('outro: Finished with errors. Run jfdevelops skills sync to install the remaining skill files.');
  });
});

describe('browsing additions', () => {
  it('offers available kinds and adds the chosen skills', async () => {
    const projectRoot = await createInitializedProject(createAppFiles(), []);
    const { status, transcript } = await add(
      projectRoot,
      {},
      answer((question) => {
        if (question.message === 'What would you like to add?') {

          return 'skill';
        }

        return question.kind === 'multiselect' ? ['validate-forms'] : undefined;
      }),
    );

    expect(status).toBe('complete');
    expect(transcript).toContain('outro: Enabled validate-forms.');
    expect((await readProjectConfig(projectRoot))?.skills.map((skill) => skill.name)).toContain('validate-forms');
  });
});
