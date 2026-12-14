# @jfdevelops/cli

## 1.1.0

### Minor Changes

- 4f4fc61: Scaffold Changesets versioning, npm publishing, and GitHub releases for single libraries and library workspaces, with release authentication instructions.

## 1.0.0

### Major Changes

- f46ec13: Make the intent of a command win over prompts. Running a command is now the decision to do it, so every yes/no confirmation is gone: `create`, `init`, `add`, `skills sync`, `skills update`, `update`, and `create skills` apply their plan without asking "Apply these changes?", addons and source packages install without a confirmation, `create` initializes Git unless `--no-git` is passed, and `init` trusts detected and recorded target kinds.
  
  Flags now answer their questions in a terminal as well, and only what they leave open is asked. Every command that asks or writes accepts `-y, --yes` to answer the remaining questions with their defaults and `--conflicts <keep|overwrite>` to settle conflicts with edited files. Without a terminal, commands no longer refuse to run: questions take their defaults, and a question without one fails by naming the flag to pass. Once a project is configured, `update` and `init` runs that cannot ask keep its recorded integrations instead of adopting every detected one; pass `init --addons` or run `add addon` to adopt more. Runs that cannot ask also keep files they would otherwise delete: skills whose package is gone stay unless `--remove-missing` is passed to `skills sync`, `skills update`, or `update`, and scripts replaced by Vite+ tasks stay unless `update` gets `--scripts replace`.
  
  New flags: `create --no-monorepo` and `--no-workspace`; `init --targets <path=kind,...>`; `add skill --source`; `add addon --scope`, `--skills`, `--docs-package`, and `--docs-name`; `add package --path`; `create skills --name` and `--description`. `init --skills` accepts `package@version:name`, `skills sync` and `skills update` reject `--check`, and `add --list` rejects a subcommand. A library workspace or app monorepo now takes its packages as one comma-separated answer instead of a yes/no loop, and `create` no longer asks for a destination separately from the name.

## 0.11.0

### Minor Changes

- cb7a402: `add package` asks whether the new library is private or public, defaulting to private next to an app as `create` does. Pass `--private` or `--public` to skip the question.
- 706d354: `create` and `init` add `@jfdevelops/skills` as a development dependency again, and `skills update` upgrades it when shared skills are selected. Shared skill files still come from `jfdevelops/skills` on `main`, so newly pushed skills are installed before they are published.
  
  `update` and `skills update` keep an exactly pinned package exact when they upgrade it, instead of saving the package manager's default range.
- 14b7d55: `update` no longer silently replaces a `package.json` script whose name matches a generated one. It asks whether to keep yours, use the CLI's, or merge both (your command, then the CLI's, with a warning to review the result). Pass `--scripts keep|replace|merge` to skip the question.
  
  In generated workspace packages, `update` now asks before removing `build`, `typecheck`, and `test` scripts that Vite+ tasks replace, instead of removing them silently.

## 0.10.0

### Minor Changes

- d71e22c: Install every shared convention skill by fetching `jfdevelops/skills` on `main` at install/sync time, with no hardcoded skill list and without pinning `@jfdevelops/skills` as an npm dependency.

## 0.9.0

### Minor Changes

- 27a7679: Add the `docs` addon. `jfdevelops add addon docs` installs `@jfdevelops/docs`, records which package the docs describe, adds the `docs:generate` and `docs:check` scripts and ignore entries, and adds a docs workflow that runs only when the docs or the documented package change.

## 0.8.0

### Minor Changes

- 091ad6b: Add `--yes` and choice flags so agents can run `create` and `init` without a terminal.

### Patch Changes

- e7e7622: Refuse `create` when the destination already has `jfdevelops.json`, and format only the files create wrote or overwrote so kept conflicts stay untouched.
  
  Skip unsupported file types during scaffold formatting and verification so ignore files do not cause project creation to fail.
- b2b5e23: Planned changes now appear as a file tree with each file's action, `create` can scaffold into a non-empty directory (existing files that differ are offered as conflicts, and Git is not re-initialized in an existing repository), and package manager commands on Windows no longer print Node's DEP0190 deprecation warning.

## 0.7.0

### Minor Changes

- d3a04a2: Add skills update for all or selected enabled skills and a project update command that upgrades the CLI and refreshes recorded template tooling, integrations, and skills, install the shared skills package directly during init, and show planned file changes as a nested tree with folder and file icons.
- d3a04a2: Workspace packages now have stub sources in `src/` and stub tests in `test/`, and build, type check, and test through cached Vite+ tasks. New workspaces also get a CI workflow that runs these tasks only in the packages a change affects and the packages that depend on them, reusing cached results between runs.

## 0.6.0

### Minor Changes

- 4d51e7d: Add skills outdated to compare installed skill resources with jfdevelops/skills on main, with a --check exit code for CI.

### Patch Changes

- 17cef01: Preselect installed integrations during init and offer a Select all option for adopting every detected integration.

## 0.5.0

### Minor Changes

- 895a11e: `init` and `create` now ask which coding agents should load the skills (Claude Code, Codex, Cursor, GitHub Copilot) and record the choice in `jfdevelops.json`. Each skill is installed once in `.agents/skills`; Claude Code gets a small stub per skill in `.claude/skills` and a `CLAUDE.md` pointer instead of a full copy, except for skills that use Claude Code's argument substitution, `${CLAUDE_*}` variables, or command injection, which keep a full copy there. The next `skills sync` in an existing project replaces the old `.claude/skills` copies with stubs and removes the `.cursor/skills` and `.github/skills` copies.

## 0.4.0

### Minor Changes

- 4e70d06: Let `jfdevelops create` add a pasted Git remote URL as `origin` after the foundation commit, validating the URL, listing it in the planned changes, and never pushing.
- 2109a5e: Offer a Monorepo option when `jfdevelops create` makes an app. It creates a private workspace root with shared formatting and linting, the app in its own package under `apps/`, a configurable namespace for package names, configurable app and library directories, and a root build script for pnpm, npm, yarn, and bun. `create` now also shows the folder layout it will write as a tree before you confirm.
- 020c83c: Let `jfdevelops create` add packages while it sets up a project. App monorepos and library projects ask "Do you want to add a package?", name each library in a loop that shows where it will be created, and repeat until you are done. Agreeing in a library project creates a workspace of publishable libraries; libraries added to an app monorepo are private. Invalid and duplicate names are asked for again, and every package is recorded as a target in `jfdevelops.json`.

### Patch Changes

- 1526781: Show the default package name, project destination, and `add package` directory as grey hints instead of editable text, so pressing Enter accepts the default and typing replaces it.

## 0.3.0

### Minor Changes

- cbbbd6f: Let `jfdevelops create` take the package name as its argument, including scoped names, or `.` to create the project in the current directory, and skip the name and destination prompts when the name is valid.

## 0.2.0

### Minor Changes

- 49e51d1: Add `jfdevelops add` to extend a configured project. `add --list` shows compatible additions without changing anything. `add skill <name>` enables one skill from an installed package. `add addon <name>` adopts an installed integration, or installs Convex, Portless, or an individual TanStack or jfdevelops library after confirmation, and offers its skills. `add package <name>` scaffolds a TypeScript library in the workspace and registers its directory when needed. Running `add` alone browses the available additions. `skills sync` now asks which version to use when a skill is installed in more than one version.
- a45c912: Complete existing-project adoption by detecting supported integrations for explicit confirmation, always installing the published shared convention skills as required, previewing and retaining the exact CLI version as a development dependency, and recording the confirmed addons.
- f62df87: Add `jfdevelops create` with reviewed minimal TypeScript app and library templates, required shared skills, project configuration, Prettier or Biome formatting with shared ESLint Stylistic spacing enforcement, dependency installation and verification, optional Git initialization with a foundation commit, cancellation safety, and non-empty destination protection.
- 593d68c: Add `jfdevelops create skills` for library authors. It selects the owning package in a workspace (or `--package <name>`), offers existing `SKILL.md` directories for registration, scaffolds new skills from a name and description, or handles a single `--path <skill-directory>`. It records them in `jfdevelops.skills`, adds their directory to `files` when it would otherwise be left out, and then verifies the registrations and the `npm pack` contents so consumers receive every skill file. Repeat runs add no duplicate registrations.
- 8827667: Add `jfdevelops skills` to report whether each enabled skill is current, outdated after a package upgrade, locally modified, or missing its source package, with `--check` exiting 1 when anything needs syncing. Add `jfdevelops skills sync` to update unchanged skill copies to the installed versions, ask before replacing locally edited copies, offer to remove skills whose source package is gone, and record the synchronized versions. The AGENTS.md skill list is now sorted by name.

### Patch Changes

- a345b6e: Make projects from `jfdevelops create` pass their own `format:check` and lint:
  - Pin TypeScript 6.0 in templates, because typescript-eslint does not support TypeScript 7 yet.
  - Keep Prettier and Biome away from CLI-managed skill copies, `jfdevelops.json`, and lockfiles.
  - Format the generated files once after installing dependencies, and record their resulting hashes.
  - Write the AGENTS.md managed block with the blank lines Markdown formatters expect. Existing blocks are updated on the next `init`, `add`, or `skills sync`.
- 8037c5f: Report `jfdevelops <unknown>` as an unknown command with a pointer to `--help`, instead of "too many arguments".
- 5276f04: Document getting started, every command with its terminal requirements and exit codes, skill updates and conflicts, `jfdevelops.json` and its compatibility policy, and authoring library skills.
- 67ed9dd: Run package managers and Git through a shell on Windows so `init`, `create`, and `add addon` can install dependencies and verify projects there; Node refuses to launch the package managers' `.cmd` shims directly.

## 0.1.0

### Minor Changes

- 72ca375: Apply change plans file by file with atomic writes, require a keep or overwrite decision for every conflict, refuse files edited since planning or reached through links outside the project, report applied, skipped, and failed files, and write `jfdevelops.json` only after validating it.
- 3a9a2a8: Plan managed-file changes before writing anything: classify each file as create, update, unchanged, adopt, delete, forget, or conflict using recorded hashes, limit removals to the owners being planned, and build per-agent install files for discovered skills.
- 3a201af: Add the `jfdevelops` executable with `--help` and `--version`.
- d64e195: Add `jfdevelops init` to adopt an existing project: confirm detected targets, choose skills from installed packages, review every planned change with diffs and conflict decisions, then install skill copies for each agent, maintain a managed skill list in `AGENTS.md` and pointers in existing agent instruction files, and record the setup in `jfdevelops.json`. Cancelling before confirmation writes nothing, and repeat runs report when the project is already up to date.
- e807cec: Define and validate the `jfdevelops.json` project configuration, covering generator, project, targets, addons, formatter, skill sources, and managed-file hashes.
- 3afa17d: Detect a project's package manager, workspace packages, app and library targets, existing agent instruction files, and `jfdevelops.json` configuration, reporting conflicting signals as warnings instead of guessing.
- d3fbada: Discover skills declared in installed packages' `jfdevelops.skills` metadata and build a catalog per project scope, reporting invalid metadata, missing dependencies, and same-named skills from different sources instead of choosing one.

### Patch Changes

- 3e2ad2c: Check out files with LF line endings so recorded skill digests match on Windows.
- 3a201af: Publish releases to npm with provenance when the release pull request merges, and verify the packed executable in CI.
- 6a20828: Manage versions and the changelog with Changesets, open release pull requests from `main`, and run CI checks on Linux, Windows, and macOS with Node.js 22 and 24.
- 3e2ad2c: Add TypeScript type checking and Vitest tests to `pnpm check`.
