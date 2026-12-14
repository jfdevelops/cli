// Creates real projects for each template, formatter, and package manager combination, installing
// their dependencies and running the generated format:check and build scripts, plus typecheck and test in workspaces.
// Requires network access.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCreate } from '../dist/commands/create/run.js';
import { runCommand } from '../dist/process/run.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
const workspace = await mkdtemp(join(tmpdir(), 'jfdevelops-smoke-'));
const combinations = [
  { name: 'prettier-app', kind: 'app', template: 'node-app', formatter: 'prettier', packageManager: 'pnpm', shouldInitializeGit: true, remoteUrl: 'git@github.com:jfdevelops/prettier-app.git' },
  { name: 'biome-library', kind: 'library', template: 'typescript-library', formatter: 'biome', packageManager: 'pnpm', shouldInitializeGit: false },
  { name: 'biome-app', kind: 'app', template: 'node-app', formatter: 'biome', packageManager: 'npm', shouldInitializeGit: false },
  { name: 'prettier-library', kind: 'library', template: 'typescript-library', formatter: 'prettier', packageManager: 'npm', shouldInitializeGit: false },
  { name: 'prettier-monorepo', kind: 'app', monorepo: true, template: 'node-app', formatter: 'prettier', packageManager: 'pnpm', shouldInitializeGit: true, libraries: ['utils'] },
  { name: 'biome-monorepo', kind: 'app', monorepo: true, template: 'node-app', formatter: 'biome', packageManager: 'npm', shouldInitializeGit: false },
  { name: 'prettier-library-workspace', kind: 'library', template: 'typescript-library', formatter: 'prettier', packageManager: 'pnpm', shouldInitializeGit: false, libraries: ['core', 'utils'] },
  { name: 'biome-library-workspace', kind: 'library', template: 'typescript-library', formatter: 'biome', packageManager: 'npm', shouldInitializeGit: false, libraries: ['core'] },
];

// Workspace layout prompts, answered by accepting their defaults as pressing Enter does.
const workspaceMessages = new Set([
  'What namespace should package names use? (type none for bare names)',
  'What should the app be called?',
  'Where should apps live?',
  'Where should libraries live?',
]);

// The foundation commit needs an identity on machines without Git configuration, such as CI runners.
for (const role of ['AUTHOR', 'COMMITTER']) {
  process.env[`GIT_${role}_NAME`] ??= 'jfdevelops smoke test';
  process.env[`GIT_${role}_EMAIL`] ??= 'smoke-test@jfdevelops.invalid';
}

function createPrompter(combination, transcript) {
  const answers = {
    'What is the package name?': combination.name,
    'What kind of project are you creating?': combination.kind,
    'How should the app be structured?': combination.monorepo ? 'monorepo' : 'single',
    'How should the library be structured?': combination.libraries ? 'workspace' : 'single',
    'Which libraries should the monorepo start with? (comma-separated, Enter for none)': (combination.libraries ?? []).join(','),
    'Which packages should the workspace start with? (comma-separated)': (combination.libraries ?? []).join(','),
    'Which template should be used?': combination.template,
    'Which package manager should be used?': combination.packageManager,
    'Which formatter should be used?': combination.formatter,
    'Git remote URL (optional, press Enter to skip)': combination.remoteUrl ?? '',
  };

  const record = (kind) => (message) => transcript.push(`${kind}: ${message}`);

  function answer({ message, defaultValue }) {
    if ((combination.monorepo || combination.libraries) && workspaceMessages.has(message)) {

      return defaultValue;
    }

    assert(message in answers, `Unexpected prompt: ${message}`);

    return answers[message];
  }

  return {
    isInteractive: true,
    intro: record('intro'),
    outro: record('outro'),
    cancel: record('cancel'),
    note: record('note'),
    info: record('info'),
    warn: record('warn'),
    success: record('success'),
    error: record('error'),
    text: async (question) => answer(question),
    select: async (question) => answer(question),
    multiselect: async ({ message, initialValues }) => {
      assert.equal(message, 'Which coding agents should load the skills?', `Unexpected prompt: ${message}`);

      return initialValues ?? [];
    },
  };
}

try {
  await runCommand('pnpm', ['pack', '--pack-destination', workspace], { cwd: root, captureOutput: true });

  const tarball = join(workspace, (await readdir(workspace)).find((name) => name.endsWith('.tgz')) ?? '');

  for (const combination of combinations) {
    const directory = join(workspace, combination.name);
    const transcript = [];
    // The CLI version under test may not be published yet, so projects install the packed tarball instead.
    const installDependency = async ({ packageManager, isWorkspaceRoot }) => {
      const manifestPath = join(directory, 'package.json');
      const projectManifest = JSON.parse(await readFile(manifestPath, 'utf8'));

      // pnpm resolves the version already in the manifest before the tarball replaces it, which fails for an unpublished version.
      projectManifest.devDependencies[manifest.name] = `file:${tarball.replaceAll('\\', '/')}`;
      await writeFile(manifestPath, `${JSON.stringify(projectManifest, null, 2)}\n`);

      const flags = packageManager === 'pnpm' && isWorkspaceRoot ? ['--workspace-root'] : [];

      await runCommand(packageManager, packageManager === 'npm' ? ['install', '--save-dev', tarball] : ['add', '--save-dev', ...flags, tarball], { cwd: directory });
    };

    console.log(`\n=== ${combination.name}: ${combination.template}, ${combination.formatter}, ${combination.packageManager}`);

    // Git has no question, so --no-git is passed as an answer, as on the command line.
    const status = await runCreate({
      directory,
      version: manifest.version,
      prompter: createPrompter(combination, transcript),
      answers: { shouldInitializeGit: combination.shouldInitializeGit },
      installDependency,
    });

    assert.equal(status, 'complete', `${combination.name} finished as ${status}:\n${transcript.join('\n')}`);

    // Formatting must leave every CLI-managed file, including the AGENTS.md block, exactly as recorded.
    await runCommand('node', [join(root, 'dist/cli.js'), 'skills', directory, '--check'], { cwd: workspace, captureOutput: true });

    if (combination.monorepo) {
      // The root build script must have built the app inside the workspace.
      await readFile(join(directory, 'apps/web/dist/index.js'), 'utf8');
    }

    // Workspace libraries build with vp pack, which writes .mjs files, and every workspace gets the affected-only CI workflow.
    for (const library of combination.libraries ?? []) {
      await readFile(join(directory, 'packages', library, 'dist/index.mjs'), 'utf8');
      await readFile(join(directory, 'packages', library, 'dist/index.d.mts'), 'utf8');
    }

    if (combination.monorepo || combination.libraries) {
      await readFile(join(directory, '.github/workflows/ci.yml'), 'utf8');
    }

    if (combination.kind === 'library') {
      await readFile(join(directory, '.github/workflows/release.yml'), 'utf8');

      const packageDirectory = combination.libraries ? join(directory, 'packages', combination.libraries[0]) : directory;
      const packagePath = join(packageDirectory, 'package.json');
      const libraryManifest = JSON.parse(await readFile(packagePath, 'utf8'));

      await writeFile(join(directory, '.changeset/smoke.md'), `---\n${JSON.stringify(libraryManifest.name)}: minor\n---\n\nVerify generated library versioning.\n`);
      await runCommand(combination.packageManager, ['run', 'version-packages'], { cwd: directory });
      assert.equal(JSON.parse(await readFile(packagePath, 'utf8')).version, '0.1.0');
      assert.match(await readFile(join(packageDirectory, 'CHANGELOG.md'), 'utf8'), /Verify generated library versioning/);
    }

    if (combination.shouldInitializeGit) {
      const subject = await runCommand('git', ['log', '--format=%s'], { cwd: directory, captureOutput: true });
      const branch = await runCommand('git', ['branch', '--show-current'], { cwd: directory, captureOutput: true });

      assert.equal(subject.trim(), 'chore(init): initialize project');
      assert.equal(branch.trim(), 'main');

      const remotes = await runCommand('git', ['remote', '-v'], { cwd: directory, captureOutput: true });

      assert.deepEqual(
        remotes.trim().split(/\r?\n/).filter(Boolean),
        combination.remoteUrl ? [`origin\t${combination.remoteUrl} (fetch)`, `origin\t${combination.remoteUrl} (push)`] : [],
      );
    }
  }

  console.log(`\nCreated, formatted, and built ${combinations.length} projects with ${manifest.name}@${manifest.version}.`);
} finally {
  await rm(workspace, { recursive: true, force: true });
}
