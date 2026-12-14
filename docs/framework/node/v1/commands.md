---
title: Command reference
description: Look up commands, options, defaults, and exit codes.
order: 50
---

Run commands with `npx @jfdevelops/cli <command>`, or through your package manager once the CLI is a dependency of the project, for example `pnpm exec jfdevelops <command>`. The examples below write `jfdevelops <command>` for either form. `jfdevelops --help` and `jfdevelops <command> --help` list every option.

| Command | What it does | Changes files |
| --- | --- | --- |
| `create [name]` | Create an app or library from a template | Yes |
| `create skills` | Register or scaffold skills in a library package and verify they are published | Yes |
| `init [directory]` | Adopt an existing project | Yes |
| `add` | Browse and choose an addition | Yes |
| `add -l, --list` | List compatible additions without changing anything | No |
| `add skill <name> [--source <package[@version]>]` | Enable one skill from an installed package | Yes |
| `add addon <name>` | Adopt or install an integration and enable its skills | Yes |
| `add package <name> [--path <directory>] [--private \| --public]` | Scaffold a TypeScript library in the workspace, with `src/`, `test/`, and Vite+ tasks | Yes |
| `update [directory] [--scripts <keep\|replace\|merge>] [--remove-missing]` | Upgrade the CLI and refresh managed project setup | Yes |
| `skills [directory]` | Report whether enabled skills match installed packages and the shared skills on `main` | No |
| `skills sync [directory] [--remove-missing]` | Update skill copies to the installed versions and the current `main` | Yes |
| `skills update [skills...] [--remove-missing]` | Upgrade skill source packages, then sync | Yes |
| `skills outdated [directory]` | Compare skill copies with upstream `main` | No |

## Command requirements

Most commands fetch the shared convention skills from `https://github.com/jfdevelops/skills` on `main` with Git, so they need Git and network access. This table shows what each command needs:

| Command | `jfdevelops.json` | Git and network |
| --- | --- | --- |
| `create` | Must not exist | Yes |
| `create skills` | Not needed (needs npm instead) | No |
| `init` | Optional; `init` creates it | Yes |
| `add`, including `add --list` | Required | Yes |
| `update` | Required | Yes |
| `skills`, `skills sync`, `skills update` | Required | Yes |
| `skills outdated` | Not needed | Yes, unless no skills are installed |

No command needs a terminal; see [Answers and terminals](#answers-and-terminals). Every command that changes files shows its planned changes as a file tree with an action label for each file, then applies them; see [Read a planned change](skills.md#read-a-planned-change).

## Answers and terminals

Flags answer questions everywhere, including in a terminal, and a question with no default fails the command under `--yes` or without a terminal. The tables below list each option with the question it answers and that question's default. See [Questions, flags, and defaults](answers.md) for the model.

## Common options

| Option | Commands | Description |
| --- | --- | --- |
| `-y, --yes` | `create`, `create skills`, `init`, `add` and its subcommands, `update`, `skills sync`, `skills update` | Answer every question the flags leave open with its default instead of asking |
| `--conflicts <keep\|overwrite>` | The same commands | Keep or overwrite every file that differs from the plan instead of asking about each. Defaults to asking in a terminal and to `keep` otherwise |
| `-d, --directory <path>` | `create skills`, `add` and its subcommands, `skills update` | Project directory (default `.`). Other commands take a `[directory]` argument |
| `-h, --help` | Every command | Show command help |
| `-v, --version` | The program | Show the CLI version |

Put subcommand options after the subcommand, for example `jfdevelops add skill build-forms --yes`. For `add <kind>`, `-y, --yes`, `--conflicts`, and `-d, --directory` also work before the kind. For `create skills`, `-y, --yes` and `--conflicts` also work before `skills`. The `create` command accepts its own options there, but options such as `--kind` have no effect on `create skills`. Put child-only options such as `--name`, `--source`, and `--scope` after the subcommand. `skills --check outdated` is valid. `skills sync` and `skills update` reject `--check` in either position (see [skills sync](#skills-sync-directory)), and `skills --yes sync` fails with an unknown-option error. `add --list` also rejects a subcommand in either order.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Finished, including when nothing needed to change or you cancelled a question |
| 1 | Failed, finished with errors on some files, had a question with no default under `--yes` or without a terminal, or was given a rejected flag value, flag combination, argument, or unknown command or option |

Some commands add their own failures:

- `skills` exits with 1 when it cannot read the status, for example when there is no `jfdevelops.json` or `main` cannot be fetched. With `--check`, it also exits with 1 when anything needs syncing.
- `skills outdated` exits with 1 when the comparison fails. With `--check`, it also exits with 1 when compared skills differ.
- `create skills` exits with 1 when the publication check fails.
- `skills sync` and `skills update` exit with 1 when given `--check`, which they reject; use `skills --check` or `skills outdated --check`.

Commander's choices (`--conflicts`, `--scripts`) and the values parsed up front (`--kind`, `--package-manager`, `--formatter`, `--agents`, and the syntax of `--targets`) are checked before the command starts, so a rejected value changes nothing. Other values are checked as the command runs: for example, `add addon` checks `--skills` and `--docs-package` after it has installed a missing package, which then stays installed.

## `create [name]`

The optional argument names the project or its destination. `create my-project` creates `./my-project`, and a valid scoped name such as `@acme/site` names the package `@acme/site` in `./site`. Any other argument is the destination, and its last path segment is the package name. Use `.` to create the project in the current directory, named after that directory. There is no destination question; to create the project elsewhere, pass the path as the argument. The destination may already contain files; differing paths are offered as conflicts. A destination that already has `jfdevelops.json` is refused; use `init` to adopt that project instead.

The validity check uses the argument's last path segment, so `create apps/web` names the package `web` without asking. When that segment is not a valid package name, `create` asks only for the name, with the segment as the default, and with `--yes` it fails with "Invalid package name" instead. With no argument, it asks for the name, defaulting to `my-project`, so `create --kind app --yes` creates `./my-project`.

The questions run in this order: name, app or library, structure (a single app or a **Monorepo**; a single package or a **Workspace**), the workspace questions, template, package manager, formatter, coding agents, and the remote URL. Git has no question: it is initialized unless you pass `--no-git`. When Git is initialized, a remote can be added: paste an `https://`, `ssh://`, or `user@host:path` URL, or press Enter to skip. The URL is added as `origin` and nothing is pushed.

`create` shows the project layout and the planned changes, then writes the files. It installs `@jfdevelops/cli` at the running version and `@jfdevelops/skills` at its latest release as exact development dependencies, and formats the files it wrote with the chosen formatter and ESLint. It then checks them and runs `build`, or `typecheck`, `test`, and `build` in a workspace. The shared convention skills it installs are every skill registered in `jfdevelops/skills` on `main`. `create` also writes `AGENTS.md`, and `CLAUDE.md` when Claude Code is selected.

Git is skipped with a warning when Git has no author or committer identity (`git var` is used, so environment variables count as well as `user.name` and `user.email`) or the destination already contains a `.git` entry (a file counts too, for example in a worktree). Otherwise `create` runs `git init -b main`, stages everything, and commits with `chore(init): initialize project`.

### Project options

| Option | Answers | Default |
| --- | --- | --- |
| `--kind <app\|library>` | What kind of project you are creating | No default. If no flag supplies the kind, `create` asks in a terminal and fails with `--yes` or without a terminal. `--monorepo`, `--no-monorepo`, `--app-name`, or `--apps-dir` imply `app`, and `--workspace` or `--no-workspace` implies `library` |
| `--template <name>` | Which template to use | The only template for the kind. Must match the kind |
| `--package-manager <name>` | Which package manager to use: `pnpm`, `npm`, `yarn`, or `bun` | `pnpm` |
| `--formatter <name>` | Which formatter to use: `prettier` or `biome` | `prettier` |
| `--agents <list>` | Which coding agents load the skills, comma-separated: `claude-code`, `codex`, `cursor`, `copilot` | All agents |
| `--git` / `--no-git` | Whether to initialize Git and create the foundation commit | Initialize Git; there is no question |
| `--remote <url>` | The Git remote URL to add as `origin` | None. Errors with `--no-git`, and is ignored whenever Git is skipped; accepts `https://`, `ssh://`, or `user@host:path` URLs |
| `-y, --yes`, `--conflicts <keep\|overwrite>` | See [common options](#common-options) | |

Example: `npx @jfdevelops/cli create my-app --kind app --yes`.

Templates:

| Template | Kind | Contents |
| --- | --- | --- |
| `node-app` | App | Private TypeScript application compiled for Node.js |
| `typescript-library` | Library | Publishable ESM library with type declarations |

Single-package projects build with `tsc`; workspaces use Vite+ (below). TypeScript is pinned to `^6.0.3`. Both include the selected formatter (Prettier or Biome) and an ESLint Stylistic policy that enforces the shared spacing and brace rules through `format` and `format:check` scripts.

Before writing, `create` shows the layout it will write as a folder tree (generated agent and skill files are summarized) above the list of changes.

### Workspace options

These options answer the structure and workspace questions. `--namespace`, `--app-name`, `--apps-dir`, `--libraries-dir`, and `--packages` each imply a workspace, so a command such as `create acme --kind app --namespace acme` creates a monorepo. `--monorepo` and `--workspace` state it outright.

| Option | Answers | Default |
| --- | --- | --- |
| `--monorepo` / `--no-monorepo` | How an app is structured | A single app |
| `--workspace` / `--no-workspace` | How a library is structured | A single package |
| `--namespace <name>` | The namespace for package names: the project name for an app monorepo, `@<project>` for a library workspace. `none` gives bare names | The scope of a scoped project name; otherwise the project name (app monorepo) or `@<project>` (library workspace) |
| `--app-name <name>` | The app's short name in a monorepo | `web` |
| `--apps-dir <path>` | Where apps live in a monorepo | `apps` |
| `--libraries-dir <path>` | Where libraries live | `packages` |
| `--packages <list>` | The libraries to create, comma-separated short names | None for an app monorepo; `core` for a library workspace, which needs at least one |

Contradictions fail before anything is written:

- `--no-monorepo` or `--no-workspace` with any workspace option: "--no-monorepo cannot be combined with workspace flags such as --namespace or --packages."
- The other kind's structure flag, including its `--no-` form: "--workspace is only valid with --kind library." or "--monorepo is only valid with --kind app."
- `--app-name` or `--apps-dir` with a library: "--app-name and --apps-dir are only valid for an app monorepo."

### Monorepo

Choosing an app asks **How should the app be structured?** with **Single app** (the default) or **Monorepo**. A monorepo is a private workspace root named after the project, with the formatter, ESLint policy, and CLI dependency at the root, and the app in its own package. You are asked for:

| Question | Default | Result |
| --- | --- | --- |
| Namespace | The project name, or the scope of a scoped project name | `acme` gives package names such as `acme-web`; `@acme` gives `@acme/web`; `none` gives bare names |
| App name | `web` | The package name is the namespace plus this name, and the directory is `apps/<name>` |
| Apps directory | `apps` | Where apps live |
| Libraries directory | `packages` | Where libraries live |
| Libraries | None | Which libraries the monorepo starts with, in one comma-separated answer such as `ui, utils`; press Enter for none |

The libraries answer is checked as a whole: if any name is invalid, repeated, or already used in the workspace, the whole answer is rejected and asked again. Libraries next to an app are private.

The workspace is defined in `pnpm-workspace.yaml` for pnpm and in the `workspaces` field of `package.json` for npm, yarn, and bun. The root `packageManager` field records the package manager version you created it with. Each package is recorded as a target in `jfdevelops.json`. Packages build on their own until you link them with workspace dependencies. Use [`add package`](#add-package) to add libraries afterwards.

#### Packages and tasks

Workspaces use Vite+. Every package has its sources in `src/` (a stub `index.ts`) and its tests in `test/` (a stub `index.test.ts` that imports from `vite-plus/test`), with a `tsconfig.json` that type checks both and a `tsconfig.build.json` for the compiled sources. Each package's `vite.config.ts` defines three cached tasks:

| Task | Library | App |
| --- | --- | --- |
| `build` | `vp pack` (tsdown) to `dist/index.mjs` and `dist/index.d.mts` | `tsc -p tsconfig.build.json` |
| `typecheck` | `tsc` | `tsc` |
| `test` | `vp test run` (Vitest) | `vp test run` |

Each task first builds the workspace packages its package depends on. The root `build`, `typecheck`, and `test` scripts run these tasks in every package with `vp run -r`. A task whose inputs have not changed replays from the Vite+ cache instead of running again.

#### CI

Workspaces also get `.github/workflows/ci.yml`. It installs Vite+, Node.js, and your package manager with `voidzero-dev/setup-vp`, then checks formatting. Next, `scripts/run-affected.mjs` runs `typecheck`, `test`, and `build` only in the packages a change affects. It compares with the pull request's base, or with the previous commit on pushes to `main`, and selects each package that has changed files, along with the packages that depend on it, through `vp run --filter "...{<directory>}"`. Changes only to Markdown, `.agents/`, `.claude/`, or `jfdevelops.json` run nothing. A change outside every package, such as the lockfile or root configuration, runs the tasks everywhere, and so does a base that cannot be compared. The workflow also restores and saves the Vite Task cache (`node_modules/.vite/task-cache`) between runs. Run `BASE_SHA=<commit> node scripts/run-affected.mjs typecheck test build` to do the same locally.

### Library workspace

Choosing a library asks **How should the library be structured?** with **Single package** (the default) or **Workspace**. A workspace is a private workspace root with only a libraries directory. You are asked for the namespace (default `@<project name>`, so `acme` gives `@acme/core`), the libraries directory (default `packages`), and the packages the workspace starts with, in one comma-separated answer (default `core`; at least one is required). Libraries in a library workspace are publishable, and each is recorded as a library target in `jfdevelops.json`.

### Library releases

Single libraries and library workspaces include `@changesets/cli`, `.changeset/config.json`, release setup instructions in `.changeset/README.md`, and `.github/workflows/release.yml`. The root scripts are `changeset` to record a change, `version-packages` to consume changesets and update versions and changelogs, and `release` to build and publish to npm. Publishable packages use public access and npm provenance. App templates and their private libraries do not include release automation.

Run your package manager's `run changeset` command for each change to a publishable package, select the bump and release summary, and commit the generated file with your change. Commit the lockfile and push to a GitHub repository whose default branch is `main`. Allow GitHub Actions to create pull requests, and add an `NPM_TOKEN` secret with package publishing access, or configure npm trusted publishing for `release.yml`. Add a `RELEASE_TOKEN` secret with Contents and Pull requests write permissions to let version PRs trigger CI; without it, the workflow uses GitHub's built-in token and those PRs may need a manual CI run. See the generated `.changeset/README.md` for setup details.

On pushes to `main`, the workflow checks formatting (plus types and tests in workspaces) and opens or updates a version PR. Merging that PR builds and publishes the packages and creates GitHub releases using changelog notes. Changesets uses `v<version>` tags for a single package and `package-name@version` tags in workspaces; private packages are excluded. The workflow can also run manually. `update` adds this tooling to existing single libraries and library-only workspaces with recorded templates and a supported formatter, subject to the usual file and script conflict handling.

## `create skills`

| Option | Answers | Default |
| --- | --- | --- |
| `--package <name>` | Which package owns the skills, by package name | The only named non-app package; with several, no default |
| `--path <skill-directory>` | A skill directory to register, or to scaffold when it has no `SKILL.md`; relative to the current directory or the package root | None |
| `--name <skill-name>` | The name of a new skill to scaffold in `skills/<name>/` | No new skill |
| `--description <text>` | When an agent should use the new skill, 1 to 1024 characters | None; with `--yes` or without a terminal, scaffolding fails without it |
| `-d, --directory <path>` | The project directory | `.` |
| `-y, --yes`, `--conflicts <keep\|overwrite>` | See [common options](#common-options) | |

After choosing the package, a run without `--path` offers valid, uniquely named unregistered skills, all preselected. You can also supply `--name` or enter a name to scaffold a new skill, and the command then asks for its description unless you pass `--description`. With `--path`, the command skips the registration and name questions. It registers an existing valid `SKILL.md` and ignores `--name` in that case. To scaffold in an empty or missing directory, it uses the directory name and reads the description from `--description` or asks for it in a terminal. If supplied, `--name` must match the directory name. It needs npm on `PATH` and runs without a terminal. It does not need `jfdevelops.json`. See [authoring skills](authoring.md).

## `init [directory]`

Detects the project, then settles target types, integrations, skills, and the coding agents that load them from your flags, the project's record, or questions. It shows the planned changes with any conflicts, applies them, and records the setup. It also adds development dependencies the root manifest does not have: `@jfdevelops/cli` at the running version, and `@jfdevelops/skills` at its latest release. Both are saved as exact versions. A later `update` (for `@jfdevelops/cli` and `@jfdevelops/skills`) or `skills update` (for `@jfdevelops/skills`) keeps a plain `x.y.z` version exact when it upgrades; any other specifier gets your package manager's default range. The CLI the project already has installed performs the `@jfdevelops/cli` upgrade, so upgrading from a release without this behavior saves a range; run that first upgrade as `npx @jfdevelops/cli@latest update` to keep the pin. Shared skill files still come from `main`, not from the installed package.

| Option | Answers | Default with `--yes` or without a terminal |
| --- | --- | --- |
| `--package-manager <name>` | Which package manager the project uses. A value that differs from the detected manager is an error | The detected manager, else the recorded one; with neither, no default |
| `--targets <list>` | The kind of each target; see [target kinds](#target-kinds) | The recorded kind, else the detected kind; an unknown kind has no default |
| `--addons <list>` | Comma-separated names of all detected integrations to keep or adopt. Recorded addons no longer detected are retained. If nothing is detected, the list has no effect. Otherwise, an undetected name is an error | A configured project keeps exactly its recorded integrations. A project without `jfdevelops.json` adopts every detected integration |
| `--skills <list>` | The complete list of dependency skills to keep enabled, comma-separated names; use `package:name` when more than one package provides a name. Enabled skills you leave out are removed, and their unchanged copies are deleted, but only when their source package is still installed and provides them. When it no longer does, `init` warns and keeps the skill's files and record; use [`skills sync --remove-missing`](#skills-sync-directory) to remove it. An edited copy is a conflict, and keeping it keeps that skill enabled. When one package is installed in several versions, use `package@version:name`. To add one skill, use [`add skill`](#add-skill) | A configured project keeps its enabled dependency skills. Without `--skills`, when `init` cannot ask, it uses the recorded version if it still provides the skill. If exactly one other version of the recorded package provides it, `init` uses that version. If several others provide it, `init` warns and preserves the skill's files and record. A new project enables each available dependency skill with a single provider. If several packages or versions provide the same name, the command fails; pass `--skills` to choose a provider. Required shared convention skills are always included and take precedence when a dependency provides the same name. |
| `--agents <list>` | Which coding agents load the skills, comma-separated: `claude-code`, `codex`, `cursor`, `copilot` | The recorded agents, else all. A terminal preselects the recorded agents, then the detected ones, then all |
| `-y, --yes`, `--conflicts <keep\|overwrite>` | See [common options](#common-options) | |

Example: `jfdevelops init --yes`.

To add one integration while keeping the others, use [`add addon`](#add-addon). For example, if `convex` is already adopted and both `convex` and `portless` are detected, `jfdevelops add addon portless` keeps `convex`. The equivalent integration selection for `init` is `--addons convex,portless`.

### Target kinds

`init` decides the kind of each target in this order: `--targets`, the kind recorded in `jfdevelops.json`, the detected kind, and finally a question. A detected kind is unknown when a package is private or has no name and uses no known app framework, or when it matches both kinds. The question has no default, so under `--yes` or without a terminal an unknown kind fails and names `--targets <path>=<app|library>`. The "Detected targets" note shows the kind that is used and where it came from: `from --targets`, `recorded in jfdevelops.json`, or the detection reasons.

`--targets` takes comma-separated `path=app` or `path=library` entries. A leading `./` and a trailing `/` are ignored. A path that is not a detected target is an error. In a single-package project the only target is the project root, `.`. In a workspace the targets are the workspace packages, and the root is not one.

```sh
# single-package project
jfdevelops init --targets .=library
# workspace
jfdevelops init --targets packages/ui=library,apps/web=app
```

## `add`

All `add` commands accept `-d, --directory <path>` (default `.`), `-y, --yes`, and `--conflicts`. They need `jfdevelops.json` (see [command requirements](#command-requirements)). `add` alone asks what you would like to add, offering only the kinds that are available. When several kinds are available, that question has no default. When exactly one kind is available, `--yes` or a run without a terminal chooses it, while a terminal still shows the question. The question about the item that follows usually has no default either, so with `--yes` or without a terminal pass a kind and a name instead, such as `jfdevelops add skill <name>`.

### List available additions

`add -l, --list` prints available skills with their source and the workspace packages that can use them, addons that are installed but not adopted or that can be installed, and whether `add package` is available. It never lists enabled skills or shared convention skills, and it changes nothing. Combining `--list` with a subcommand, as in `add --list skill <name>` or `add skill <name> --list`, is rejected with the message `--list does not apply to add <kind>, which changes files. Use jfdevelops add --list.` and exit code 1. Individual `@tanstack/*` and `@jfdevelops/*` libraries can also be added by package name.

### `add skill`

`add skill <name>` enables one skill from an installed package. A skill that is already enabled points you to `skills sync`. Shared convention skills cannot be added this way; `skills sync` installs them.

| Option | Answers | Default |
| --- | --- | --- |
| `--source <package[@version]>` | Which package, or package version, provides the skill when several do | The only provider; with several left, no default |

### `add addon`

`add addon <name>` accepts an addon name (`convex`, `docs`, or `portless`), its package name, or an individual `@tanstack/*` or `@jfdevelops/*` library. An installed integration is adopted as is. Otherwise the command prints the install command and runs it, without a confirmation. Convex and the libraries are runtime dependencies, and Portless and docs are development dependencies. Its skills are then enabled, all of them unless you choose. If a later step fails or is cancelled, the package stays installed; run the command again to finish. See [Addons](addons.md).

| Option | Answers | Default |
| --- | --- | --- |
| `--scope <path>` | Where to install a missing addon package: `.` for the project root, or a target path | `.`. The docs addon is always installed at the root |
| `--skills <list>` | Which of the addon's skills to enable, comma-separated names. A name the addon does not provide is an error | All the skills the addon provides |
| `--docs-package <path>` | Docs addon: the package the docs describe, `.` or a library target | The first library target, or `.` when there is none |
| `--docs-name <name>` | Docs addon: the library name shown in the docs | The title-cased last segment of the package name |

`add addon docs` installs `@jfdevelops/docs` and sets up the docs scripts, ignore entries, `docs/README.md`, and a docs workflow; see [Set up the docs addon](addons.md#set-up-the-docs-addon). When the addon provides a skill that several installed versions provide, the command asks which version to use, and that question has no default.

### `add package`

`add package <name>` scaffolds a TypeScript library in the workspace. It needs a workspace (`pnpm-workspace.yaml` or `package.json` workspaces) and a valid npm package name. The library has `src/`, `test/`, and Vite+ tasks. The command adds the directory to the workspace when no pattern covers it and records a `typescript-library` target. It refuses a directory that is already recorded or not empty. Run your package manager's install afterwards to link the package.

| Option | Answers | Default |
| --- | --- | --- |
| `--path <directory>` | Where to create the package, relative to the project root | The parent of the first `<directory>/*` workspace pattern, otherwise `packages`, plus the last segment of the name. There is no question |
| `--private` | Mark the package private by adding `"private": true` to its manifest | Private when `jfdevelops.json` records an app target, otherwise public |
| `--public` | Make the package publishable | |

`--private` and `--public` cannot be combined. Without either, the command asks whether the package should be published, with that default.

## `update [directory]`

Needs `jfdevelops.json`. Use `--scripts <keep|replace|merge>` to resolve script conflicts without asking. `--remove-missing` selects every missing-source skill for removal during the sync step. Edited copies still follow the file conflict policy. The command runs in this order:

1. It shows the command that upgrades `@jfdevelops/cli` to the latest release (a development dependency unless it is a runtime dependency; an exact pin stays exact) and runs it, without a confirmation.
2. The installed release then refreshes the project:
   1. `skills update` for all skills, which upgrades their source packages and then syncs the copies.
   2. `init` with the recorded setup. It reuses the recorded targets, integrations, agents, and enabled skills, adopts no other integrations, and asks no questions, even in a terminal. Its package manager is the detected one, and the recorded one only when none is detected. The CLI upgrade in step 1 always uses the recorded package manager, and `init` can record a different one. A conflict with a file you edited is kept unless you pass `--conflicts overwrite`.
   3. Tooling regeneration, only for projects created with `create` whose recorded formatter is `prettier` or `biome` and whose targets have a template.
3. It runs the package manager's install after the tooling changes.

`--yes`, `--conflicts`, `--scripts`, and `--remove-missing` are passed on to the installed CLI, and `--yes` is passed whenever the run has no terminal. In a terminal without `--yes`, the skill sync asks which missing-source skills to remove unless you pass `--remove-missing`, and the tooling step asks about conflicting scripts unless you pass `--scripts`. Both steps ask about overwritable file conflicts unless you pass `--conflicts`.

Because the `init` step takes defaults, it fails when a target has no recorded or detected kind, and `update` has no `--targets` option. Run `jfdevelops init --targets <path>=<app|library>` first, then run `update` again.

To change the agents or the integrations a project uses, run `jfdevelops init` after `update`, for example `jfdevelops init --agents claude-code,codex`.

A project still on a 0.x release performs step 1 with its old CLI, which needs a terminal, asks for confirmation, and rejects `--yes`, `--conflicts`, and `--remove-missing`. For that first upgrade, run `npx @jfdevelops/cli@latest update`, with `--yes` to answer every question with its default; see [Migrating from v0 to v1](migration.md).

| Item | What `update` does |
| --- | --- |
| Application sources and tests, `README.md`, `.gitignore`, `pnpm-workspace.yaml` | Never regenerated |
| `src/` and `test/` stubs | Added only when missing |
| `package.json` `name`, `version`, `private`, `workspaces`, `dependencies`, other devDependencies, fields the template does not generate, and scripts it does not generate | Kept, except scripts you choose to remove for Vite+ tasks (below) |
| Other `package.json` fields the template generates, such as `type`, `files`, `exports`, and the root `packageManager` | Replaced with the generated values |
| Generated scripts | Added when missing. An existing script with the same name and a different command is a conflict you resolve (below) |
| Tooling devDependency versions | Replace entries with the same name |

### Script conflicts

When a `package.json` script has the same name as a generated one but runs a different command, `update` asks what to do with it, defaulting to keeping the current command. This includes a script an earlier release generated whose command has changed, so choose **Use the CLI's** for scripts you never edited.

| Choice | Result |
| --- | --- |
| Keep yours | Your command stays |
| Use the CLI's | The generated command replaces yours |
| Merge both | The script runs your command, then the CLI's, joined with `&&` |

A merged script can fail, conflict, or run the same work twice, so `update` warns when you merge and you should review it before committing. A script that already ends with `&& <generated command>` from an earlier merge is not asked about again. These answers decide the new `package.json`, which then goes through the normal conflict handling. Upgrading the CLI rewrites the root `package.json`, and `skills update` rewrites the manifests whose packages it upgrades, so those files usually appear there as locally edited even if you did not change them. Choose to overwrite them to apply your script answers; keeping a file discards the script answers and tooling changes for it. Under `--yes`, or without a terminal, such files are kept unless you pass `--conflicts overwrite`.

Pass `--scripts keep`, `--scripts replace`, or `--scripts merge` to apply that choice to every conflict without asking, in a terminal or not. The flag is read by the CLI the project has installed, so a project whose CLI predates the flag rejects it. For that first upgrade, run `npx @jfdevelops/cli@latest update --scripts <choice>`.

In each workspace app and library the CLI generated, Vite+ tasks named `build`, `typecheck`, and `test` in the package's generated `vite.config.ts` replace scripts of the same names. For each such script the package has, `update` asks whether to remove it, recommending removal because a script beside a task of the same name can clash with it. With `--yes`, or without a terminal, and without `--scripts`, a script that differs from the generated one is kept, and so is a script that duplicates a Vite+ task. For a script that duplicates a Vite+ task, `--scripts replace` selects removal from the proposed `package.json`. Both `--scripts keep` and `--scripts merge` retain it. The workspace root has no task configuration, so its scripts go only through the questions above.

Adopted projects without template metadata keep their existing build tooling. Cancelling a question stops the remaining steps, and earlier package upgrades and applied changes remain; run `update` again to retry.

## `skills [directory]`

Needs `jfdevelops.json`. It prints a table of each enabled skill's state, source package, and details, then lists the skills from installed packages that you could still enable. Shared convention skills are compared with the current `main` commit; other skills are compared with their installed package versions. It asks nothing and changes nothing. See [Check skill status](skills.md#check-skill-status).

| Option | Description |
| --- | --- |
| `--check` | Exit with code 1 when anything needs syncing, for CI |

## `skills sync [directory]`

Needs `jfdevelops.json`. It rejects `--check` wherever it is given, with "--check does not apply to skills sync, which changes files. Use jfdevelops skills --check or jfdevelops skills outdated --check." and exits with 1. It refreshes shared convention skills to the current `main` commit, installs shared skills that were newly added there, and updates other copies to the installed versions. It uses the coding agents recorded in `jfdevelops.json`; run `init` again to change them. Without confirmation, it shows the updates and applies them. It accepts `-y, --yes`, `--conflicts`, and `--remove-missing`, and asks:

| Question | Default |
| --- | --- |
| Which missing-source skills to select for removal | In a terminal, all are preselected. With `--yes` or without a terminal, sync keeps them and warns with their names. `--remove-missing` selects them all without asking this question. Edited copies still follow the file conflict policy. |
| Which version to use for a skill installed in several versions | Keep the recorded version |
| What to do with each locally edited copy | Keep it |

See [Sync after an upgrade](skills.md#sync-after-an-upgrade).

## `skills update [skills...]`

Needs `jfdevelops.json`. Use `-d, --directory <path>` to choose a project. It accepts `-y, --yes`, `--conflicts`, and `--remove-missing`, and rejects `--check` like `skills sync`. Names that no enabled skill uses are rejected before anything is installed. A source package pinned to a plain `x.y.z` version stays exact after the upgrade; see [Update skill sources](skills.md#update-skill-sources).

The command shows the source-package upgrades to `latest`, warns that updating a source package updates all of its code, and then installs them without asking. Multiple skills from the same package share one package upgrade per scope. Local `workspace:`, `file:`, `link:`, and `portal:` sources are synced without a registry update. An optional source dependency makes the command exit with 1 and an error before anything is installed; update that package with your package manager, then run `skills sync`. When shared convention skills are selected and the project declares `@jfdevelops/skills`, that package is upgraded to `latest` too, but the shared skill files still refresh from `main` during the sync.

It then runs a sync with the questions above: a full sync, which also installs newly added shared skills, when you gave no names, and only the named skills' copies otherwise. Package upgrades change the manifest and lockfile even if you cancel a later question. To see what would be upgraded first, run `jfdevelops skills`. See [Update skill sources](skills.md#update-skill-sources).

## `skills outdated [directory]`

Read-only comparison of installed `.agents/skills` resources against the registered skills on `jfdevelops/skills`'s `main` branch. Defaults to the current directory; needs no project configuration. Reports the upstream commit and the changed paths for each matching skill. Unmatched skills are reported as not compared.

`--check` exits with code 1 when compared skills differ; otherwise differences are informational. Comparison failures always exit with code 1. No skills installed, or no differences among compared skills, exits with code 0. Local edits count as differences. This command does not install updates.

## Next steps

- [Understand questions, flags, and defaults](answers.md).
- [Check and synchronize skills](skills.md).
- [Add addons](addons.md).
- [Understand `jfdevelops.json`](configuration.md).
- [Upgrade from 0.x](migration.md).
