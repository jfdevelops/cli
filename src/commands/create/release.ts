import type { PackageManagerName } from '../../detect/package-manager.js';
import type { DesiredFile } from '../../plan/create.js';
import { createJsonFile, projectOwner, type FormatterName } from './templates.js';

export function getReleaseManifest(packageManager: PackageManagerName) {
  return {
    scripts: {
      changeset: 'changeset',
      'version-packages': 'changeset version',
      release: `${packageManager} run build && changeset publish`,
    },
    devDependencies: { '@changesets/cli': '^3.0.3' },
  };
}

function createReleaseWorkflow(packageManager: PackageManagerName, packageManagerVersion: string, isWorkspace: boolean) {
  const install = packageManager === 'npm'
    ? 'npm ci'
    : packageManager === 'yarn' && Number(packageManagerVersion.split('.')[0]) >= 2
      ? 'yarn install --immutable'
      : `${packageManager} install --frozen-lockfile`;
  const updateLockfile = packageManager === 'npm'
    ? 'npm install --package-lock-only --ignore-scripts'
    : packageManager === 'pnpm'
      ? 'pnpm install --lockfile-only --no-frozen-lockfile --ignore-scripts'
      : packageManager === 'yarn'
        ? Number(packageManagerVersion.split('.')[0]) >= 2 ? 'yarn install --mode=update-lockfile' : 'yarn install --ignore-scripts'
        : 'bun install --lockfile-only --ignore-scripts';
  const setup = [
    ...(packageManager === 'pnpm' ? ['      - uses: pnpm/action-setup@v6'] : []),
    ...(packageManager === 'yarn' ? ['      - run: corepack enable'] : []),
    '      - uses: actions/setup-node@v7',
    '        with:',
    '          node-version: 24',
    '          registry-url: https://registry.npmjs.org',
    ...(packageManager === 'bun' ? ['      - uses: oven-sh/setup-bun@v2', '        with:', `          bun-version: '${packageManagerVersion}'`] : [`          cache: ${packageManager}`]),
  ];

  return [
    'name: Release',
    '',
    'on:',
    '  push:',
    '    branches: [main]',
    '  workflow_dispatch:',
    '',
    'permissions:',
    '  contents: write',
    '  pull-requests: write',
    '  id-token: write',
    '',
    'concurrency:',
    '  group: release',
    '  cancel-in-progress: false',
    '',
    'jobs:',
    '  release:',
    '    name: Version or publish',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v7',
    '        with:',
    '          fetch-depth: 0',
    '          token: ${{ secrets.RELEASE_TOKEN || github.token }}',
    ...setup,
    `      - run: ${install}`,
    `      - run: ${packageManager} run format:check`,
    ...(isWorkspace ? [`      - run: ${packageManager} run typecheck`, `      - run: ${packageManager} run test`] : []),
    '      - uses: changesets/action@v2',
    '        with:',
    '          github-token: ${{ secrets.RELEASE_TOKEN || github.token }}',
    `          version-script: ${packageManager} run version-packages && ${updateLockfile}`,
    `          publish-script: ${packageManager} run release`,
    "          commit-message: 'chore(release): version packages'",
    "          pr-title: 'chore(release): version packages'",
    '          create-github-releases: true',
    '        env:',
    '          NPM_TOKEN: ${{ secrets.NPM_TOKEN }}',
    '          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}',
    // Yarn's version step must update the lockfile even on CI; the initial install explicitly stays immutable.
    ...(packageManager === 'yarn' ? ["          YARN_ENABLE_IMMUTABLE_INSTALLS: 'false'"] : []),
    '',
  ].join('\n');
}

export function createReleaseFiles(packageManager: PackageManagerName, packageManagerVersion: string, formatter: FormatterName, isWorkspace = false): DesiredFile[] {
  const emptyChangesetCommand = `${packageManager} run changeset${packageManager === 'npm' ? ' --' : ''} --empty`;
  const readme = `# Releases

Run \`${packageManager} run changeset\` for each change to a publishable package. Select the packages, bump type, and release summary, then commit the generated changeset with the change. Use \`${emptyChangesetCommand}\` for changes without release impact.

Push the repository to GitHub with \`main\` as its default branch and commit the package-manager lockfile. Enable GitHub Actions and allow Actions to create pull requests in the repository's Actions settings.

Add an \`NPM_TOKEN\` repository secret with permission to publish the packages to npm. For scoped packages, publishing defaults to public access. To use npm trusted publishing instead, configure each package's trusted publisher for this repository and \`release.yml\`, and leave \`NPM_TOKEN\` unset.

Add a \`RELEASE_TOKEN\` repository secret with Contents and Pull requests write permissions so version PRs trigger CI automatically. Without it, the workflow uses GitHub's built-in token; version PRs may require a manual CI run.

On pushes to \`main\`, the release workflow opens or updates a version PR that consumes changesets, bumps package versions, and writes changelogs. Merge that PR to build and publish the packages and create GitHub releases with \`${isWorkspace ? 'package-name@version' : 'v<version>'}\` tags and changelog release notes. Private packages are not published or tagged. You can also rerun the workflow manually; Changesets skips versions already published to npm.

For local versioning, run \`${packageManager} run version-packages\`, then \`${packageManager} install\` to refresh the lockfile. The workflow refreshes it in the version PR automatically. Run \`${packageManager} run release\` only when you intend to publish to npm; GitHub releases are created by the workflow.
`;

  return [
    createJsonFile('.changeset/config.json', {
      $schema: 'https://unpkg.com/@changesets/config@4.0.1/schema.json',
      changelog: '@changesets/cli/changelog',
      commit: false,
      fixed: [],
      linked: [],
      access: 'public',
      baseBranch: 'main',
      updateInternalDependencies: 'patch',
      ignore: [],
      // Biome does not format Markdown; automatic detection can select an unusable changelog formatter.
      format: formatter === 'prettier' ? 'prettier' : false,
      privatePackages: { version: false, tag: false },
    }),
    { path: '.changeset/README.md', owner: projectOwner, content: readme },
    { path: '.github/workflows/release.yml', owner: projectOwner, content: createReleaseWorkflow(packageManager, packageManagerVersion, isWorkspace) },
  ];
}
