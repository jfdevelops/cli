import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { createTemplateFiles } from './templates.js';
import { createWorkspaceFiles } from './workspace.js';

function readManifest(files: ReturnType<typeof createTemplateFiles>, path = 'package.json') {
  return JSON.parse(String(files.find((file) => file.path === path)?.content));
}

describe('library releases', () => {
  it.each([
    ['pnpm', '10.28.1', 'pnpm install --frozen-lockfile', 'pnpm install --lockfile-only --no-frozen-lockfile --ignore-scripts'],
    ['npm', '11.0.0', 'npm ci', 'npm install --package-lock-only --ignore-scripts'],
    ['yarn', '1.22.22', 'yarn install --frozen-lockfile', 'yarn install --ignore-scripts'],
    ['yarn', '4.5.2', 'yarn install --immutable', 'yarn install --mode=update-lockfile'],
    ['bun', '1.3.0', 'bun install --frozen-lockfile', 'bun install --lockfile-only --ignore-scripts'],
  ] as const)('scaffolds a runnable %s@%s version and publish workflow', (packageManager, packageManagerVersion, install, updateLockfile) => {
    const files = createTemplateFiles('@acme/core', 'typescript-library', '1.0.0', 'prettier', packageManager, packageManagerVersion);
    const workflow = parse(String(files.find((file) => file.path === '.github/workflows/release.yml')?.content));
    const steps = workflow.jobs.release.steps;

    expect(readManifest(files)).toMatchObject({
      packageManager: `${packageManager}@${packageManagerVersion}`,
      scripts: { changeset: 'changeset', 'version-packages': 'changeset version', release: `${packageManager} run build && changeset publish` },
      devDependencies: { '@changesets/cli': '^3.0.3' },
      publishConfig: { access: 'public', provenance: true },
    });
    expect(readManifest(files, '.changeset/config.json')).toMatchObject({
      baseBranch: 'main', access: 'public', changelog: '@changesets/cli/changelog', format: 'prettier', privatePackages: { version: false, tag: false },
    });
    expect(workflow.on).toMatchObject({ push: { branches: ['main'] }, workflow_dispatch: null });
    expect(workflow.permissions).toMatchObject({ contents: 'write', 'pull-requests': 'write', 'id-token': 'write' });
    expect(workflow.concurrency['cancel-in-progress']).toBe(false);
    expect(steps).toContainEqual({ run: install });
    expect(steps).toContainEqual({ run: `${packageManager} run format:check` });
    expect(steps).toContainEqual(expect.objectContaining({
      uses: 'changesets/action@v2',
      with: expect.objectContaining({
        'github-token': '${{ secrets.RELEASE_TOKEN || github.token }}',
        'version-script': `${packageManager} run version-packages && ${updateLockfile}`,
        'publish-script': `${packageManager} run release`,
        'create-github-releases': true,
      }),
      env: expect.objectContaining({ NPM_TOKEN: '${{ secrets.NPM_TOKEN }}', NODE_AUTH_TOKEN: '${{ secrets.NPM_TOKEN }}' }),
    }));
    expect(files.find((file) => file.path === 'README.md')?.content).toContain('.changeset/README.md');
    expect(files.find((file) => file.path === '.changeset/README.md')?.content).toContain('`v<version>`');
    expect(files.find((file) => file.path === '.changeset/README.md')?.content).toContain(`${packageManager} run changeset${packageManager === 'npm' ? ' --' : ''} --empty`);
  });

  it('keeps release tooling at the root of a publishable library workspace', () => {
    const files = createWorkspaceFiles({
      projectName: 'acme', version: '1.0.0', formatter: 'biome', packageManager: 'npm', packageManagerVersion: '11.0.0',
      layout: { appsDirectory: undefined, packagesDirectory: 'packages', apps: [], libraries: [{ name: '@acme/core', directory: 'packages/core' }] },
    });
    const workflow = parse(String(files.find((file) => file.path === '.github/workflows/release.yml')?.content));

    expect(readManifest(files)).toMatchObject({ private: true, devDependencies: { '@changesets/cli': '^3.0.3' }, scripts: { release: 'npm run build && changeset publish' } });
    expect(readManifest(files, 'packages/core/package.json')).toMatchObject({ publishConfig: { access: 'public', provenance: true } });
    expect(readManifest(files, 'packages/core/package.json').devDependencies).not.toHaveProperty('@changesets/cli');
    expect(readManifest(files, '.changeset/config.json').format).toBe(false);
    expect(workflow.jobs.release.steps).toEqual(expect.arrayContaining([{ run: 'npm run typecheck' }, { run: 'npm run test' }]));
    expect(files.find((file) => file.path === '.changeset/README.md')?.content).toContain('`package-name@version`');
  });

  it('keeps apps and their private workspace libraries free of release tooling', () => {
    const single = createTemplateFiles('acme', 'node-app');
    const workspace = createWorkspaceFiles({
      projectName: 'acme', version: '1.0.0', formatter: 'prettier', packageManager: 'pnpm', packageManagerVersion: '10.28.1',
      layout: { appsDirectory: 'apps', packagesDirectory: 'packages', apps: [{ name: 'acme-web', directory: 'apps/web' }], libraries: [{ name: 'acme-core', directory: 'packages/core' }] },
    });

    for (const files of [single, workspace]) {
      expect(readManifest(files).devDependencies).not.toHaveProperty('@changesets/cli');
      expect(files.some((file) => file.path.startsWith('.changeset/') || file.path === '.github/workflows/release.yml')).toBe(false);
    }

    expect(readManifest(workspace, 'packages/core/package.json')).not.toHaveProperty('publishConfig');
  });
});
