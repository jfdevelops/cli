import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { writeProjectConfig } from '../../config/write.js';
import { describePackageInstall, installPackage, isExactVersion, type DependencyInstaller, type PackageInstaller } from '../../dependencies/install.js';
import { createChangePlan } from '../../plan/create.js';
import type { PackageManagerName } from '../../detect/package-manager.js';
import { detectProject } from '../../detect/project.js';
import { runCommand } from '../../process/run.js';
import type { ConflictResolution } from '../../plan/apply.js';
import { answerWithDefaults } from '../../prompts/defaults.js';
import { PromptCancelledError, type Prompter } from '../../prompts/prompter.js';
import { findInstalledPackage } from '../../skills/installed.js';
import { openSharedSkillsFromMain, type OpenSharedSkills } from '../../skills/shared.js';
import { previewAndApply } from '../preview-and-apply.js';
import { runInit } from '../init/run.js';
import { MissingConfigError, loadConfiguredProject } from '../skills/inspect.js';
import { runSkillsUpdate } from '../skills/update.js';
import type { SkillsSyncStatus } from '../skills/sync.js';
import type { PackageManagerVersionReader } from '../create/lifecycle.js';
import { createProjectUpdateFiles } from './files.js';
import { createScriptConflictResolver, type ScriptResolution } from './scripts.js';

type UpdateOptions = {
  directory: string;
  version: string;
  prompter: Prompter;
  isRefreshingProject?: boolean;
  /** Resolves every package.json script conflict this way instead of asking. */
  scriptConflicts?: ScriptResolution;
  /** Applied to every conflict with a locally edited file instead of asking about each. */
  conflicts?: ConflictResolution;
  /** Removes every skill whose source package is gone instead of asking. */
  isRemovingMissing?: boolean;
  installPackage?: PackageInstaller;
  installDependency?: DependencyInstaller;
  readPackageManagerVersion?: PackageManagerVersionReader;
  installProject?: (directory: string, packageManager: PackageManagerName) => Promise<void>;
  runInstalledUpdate?: (root: string, extraArguments: string[]) => Promise<void>;
  openSharedSkills?: OpenSharedSkills;
};

// Run the newly installed release so the refresh uses its templates and migrations, rather than this older process.
async function runInstalledUpdate(root: string, extraArguments: string[]) {
  const installed = findInstalledPackage(root, '@jfdevelops/cli', root);

  if (!installed) {
    throw new Error('The upgraded CLI was not found in this project. Reinstall @jfdevelops/cli and retry update.');
  }

  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [join(installed, 'dist/cli.js'), 'update', root, '--refresh-project', ...extraArguments], { cwd: root, stdio: 'inherit', shell: false });

    child.once('error', reject);
    child.once('exit', (code) => {
      if (code === 0) {
        resolve();
      } else if (code === 2) {
        reject(new PromptCancelledError('Project refresh declined.'));
      } else {
        reject(new Error(`The upgraded CLI could not finish the project update (exit ${code ?? 'unknown'}). Run jfdevelops update again to retry.`));
      }
    });
  });
}

async function installProject(directory: string, packageManager: PackageManagerName) {
  await runCommand(packageManager, ['install'], { cwd: directory });
}

async function refreshProject(options: UpdateOptions): Promise<SkillsSyncStatus> {
  const { directory, version, prompter, openSharedSkills } = options;
  const conflictOptions = options.conflicts ? { conflicts: options.conflicts } : {};
  const skillStatus = await runSkillsUpdate({
    directory,
    prompter,
    ...conflictOptions,
    isRemovingMissing: options.isRemovingMissing ?? false,
    ...(options.installPackage ? { installPackage: options.installPackage } : {}),
    ...(openSharedSkills ? { openSharedSkills } : {}),
  });

  if (skillStatus !== 'complete' && skillStatus !== 'unchanged') {

    return skillStatus;
  }

  // Re-detect integrations and add newly required skills, keeping the recorded agents, targets, and skill choices.
  const initStatus = await runInit({
    directory,
    version,
    prompter: answerWithDefaults(prompter),
    ...conflictOptions,
    ...(options.installDependency ? { installDependency: options.installDependency } : {}),
    ...(openSharedSkills ? { openSharedSkills } : {}),
  });

  if (initStatus !== 'complete' && initStatus !== 'unchanged') {

    return initStatus;
  }

  const loaded = await loadConfiguredProject(directory, [], openSharedSkills ?? openSharedSkillsFromMain);

  try {
    const { project, config } = loaded;
    const files = await createProjectUpdateFiles(
      project.root,
      config,
      version,
      options.readPackageManagerVersion,
      createScriptConflictResolver(prompter, options.scriptConflicts),
    );
    const desiredPaths = new Set(files.map((file) => file.path));
    const untouched = config.managedFiles.filter((file) => file.owner.type === 'project' && !desiredPaths.has(file.path));
    const plan = await createChangePlan({
      projectRoot: project.root,
      managedFiles: config.managedFiles.filter((file) => !untouched.includes(file)),
      files,
      owners: [{ type: 'project' }],
    });

    if (!plan.hasChanges) {
      prompter.outro('Project setup is up to date.');

      return 'unchanged';
    }

    const result = await previewAndApply({
      projectRoot: project.root,
      plan,
      prompter,
      isConfigChanged: true,
      extraSteps: ['Install dependencies after updating project tooling.'],
      ...conflictOptions,
    });

    await writeProjectConfig(project.root, { ...config, managedFiles: [...result.managedFiles, ...untouched] });

    if (!result.isComplete) {

      return 'incomplete';
    }

    await (options.installProject ?? installProject)(project.root, config.project.packageManager);
    prompter.outro('Project tooling updated.');

    return 'complete';
  } finally {
    if (loaded.ownsCheckout) {
      await loaded.checkout.close();
    }
  }
}

export async function runUpdate(options: UpdateOptions): Promise<SkillsSyncStatus> {
  const { directory, prompter, installPackage: install = installPackage, runInstalledUpdate: runInstalled = runInstalledUpdate } = options;

  prompter.intro('jfdevelops update');

  try {
    if (options.isRefreshingProject) {

      return await refreshProject(options);
    }

    // CLI upgrade only needs project metadata; cloning shared skills waits until the refresh step.
    const project = await detectProject(directory);

    if (!project.config) {
      throw new MissingConfigError('No jfdevelops.json found. Run jfdevelops init first.');
    }

    const installOptions = {
      directory: project.root,
      packageManager: project.config.project.packageManager,
      packageName: '@jfdevelops/cli@latest',
      isDevelopment: !project.manifest.dependencies?.['@jfdevelops/cli'],
      isWorkspaceRoot: project.workspace?.source === 'pnpm-workspace.yaml',
      isExact: isExactVersion(project.manifest.dependencies?.['@jfdevelops/cli'] ?? project.manifest.devDependencies?.['@jfdevelops/cli']),
    };

    prompter.note(
      describePackageInstall(installOptions.packageManager, installOptions.packageName, installOptions.isDevelopment, installOptions.isWorkspaceRoot, installOptions.isExact),
      'Upgrade CLI',
    );
    prompter.info('The latest CLI then applies skill, integration, and generated tooling updates, asking only about conflicts with your edits.');

    await install(installOptions);
    await runInstalled(project.root, [
      ...(options.scriptConflicts ? ['--scripts', options.scriptConflicts] : []),
      ...(options.conflicts ? ['--conflicts', options.conflicts] : []),
      ...(options.isRemovingMissing ? ['--remove-missing'] : []),
      ...(prompter.isInteractive ? [] : ['--yes']),
    ]);
    prompter.outro('CLI and project update finished.');

    return 'complete';
  } catch (error) {
    if (error instanceof PromptCancelledError) {
      prompter.cancel('Project update cancelled.');

      return 'cancelled';
    }

    prompter.error(error instanceof Error ? error.message : String(error));
    prompter.cancel('Project update failed. Applied package or file changes remain; rerun update to retry.');

    return 'failed';
  }
}
