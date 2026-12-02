# @jfdevelops/cli

Set up new and existing projects with the jfdevelops conventions and the agent skills their dependencies publish, then keep those skills current.

```sh
npx @jfdevelops/cli create my-project   # start a new app or library
npx @jfdevelops/cli init                # adopt an existing project
```

Running a command is the decision to do it, so there are no yes/no confirmations. Flags answer their questions in a terminal too. With `--yes`, or without a terminal, every remaining question takes its default and a question without one fails, naming the flag to pass when it has one, so agents and scripts can run any command. Planned changes are shown and then applied, asking about conflicts with files you edited unless `--conflicts keep|overwrite` settles them.

## Commands

| Command | Purpose |
| --- | --- |
| `create [name]` | Create a TypeScript app or library with your choice of formatter and optional Git initialization |
| `init [directory]` | Adopt an existing project: settle targets, integrations, skills, and agents, then apply the plan |
| `add` / `add --list` | Browse or list compatible additions |
| `add skill <name>` | Enable one skill from an installed package |
| `add addon <name>` | Adopt or install Convex, docs tooling, Portless, or an individual TanStack or jfdevelops library |
| `add package <name> [--path <dir>] [--private \| --public]` | Scaffold a TypeScript library in the workspace, with `src/`, `test/`, and Vite+ tasks |
| `update [directory] [--scripts <keep\|replace\|merge>] [--remove-missing]` | Upgrade the CLI and apply project setup updates |
| `skills update [skills...] [--remove-missing]` | Update all enabled skills or selected names |
| `skills` / `skills sync [directory] [--remove-missing]` | Check skill status with `skills` or refresh enabled skills with `skills sync` |
| `skills outdated [directory] [--check]` | Compare installed skills with `jfdevelops/skills` on `main` without changing files |
| `create skills` | Register or scaffold the skills a library publishes and verify its tarball |

## Documentation

- [Overview](docs/framework/node/v1/overview.md) and [installation](docs/framework/node/v1/installation.md).
- [Getting started](docs/framework/node/v1/getting-started.md): first run, what ends up in your project, and keeping it current.
- [Questions, flags, and defaults](docs/framework/node/v1/answers.md): where each answer comes from, and how to run commands in scripts and agents.
- [Command reference](docs/framework/node/v1/commands.md): every command, option, default, and exit code.
- [Skills, updates, and conflicts](docs/framework/node/v1/skills.md): skill sources, status, syncing, and how local edits are protected.
- [Addons](docs/framework/node/v1/addons.md): adopting integrations and setting up the docs addon.
- [Configuration](docs/framework/node/v1/configuration.md): `jfdevelops.json` fields and how the format evolves.
- [Authoring skills](docs/framework/node/v1/authoring.md): publishing skills from a library with `create skills`.
- [Migrating from v0 to v1](docs/framework/node/v1/migration.md): upgrading 0.x projects and the automation that runs the CLI.

See [the project roadmap](ROADMAP.md) for scope, milestones, and open decisions.

## Developing the CLI

Development requires Node.js 22.12.0 or newer and pnpm 10.28.1. The CLI uses Commander for commands and Clack for prompts, and keeps prompts separate from detection, planning, and file operations.

```sh
pnpm install --frozen-lockfile
pnpm check          # typecheck, tests, skill provenance, and the packed executable
pnpm smoke:create   # create, install, format, lint, and build real projects (needs network)
pnpm skills:sync    # regenerate this repository's agent files from the sibling skills checkout
```

This repository follows the shared naming, coding, and Git conventions from `jfdevelops/skills`, installed as checked-in copies with their provenance recorded in `jfdevelops.json`. See [CONTRIBUTING.md](CONTRIBUTING.md) before changing conventions or tooling.

Update enabled skills, then review changes to the managed copies:

```sh
jfdevelops skills update
jfdevelops skills update jf-git jf-coding-conventions
jfdevelops skills update jf-git --directory ./my-project
```

`create` and `init` install `@jfdevelops/cli` and `@jfdevelops/skills` as development dependencies and fetch every shared convention skill from `jfdevelops/skills` on `main`. `skills update` refreshes dependency-owned skill packages, including `@jfdevelops/skills`, with the project package manager, refreshes shared conventions from `main`, then uses the same local-edit review as `skills sync`. Selecting skills limits which copies are synchronized. With `--yes` or without a terminal, sync warns and keeps selected skills whose source is missing. Pass `--remove-missing` to `skills sync`, `skills update`, or `update` to select missing-source skills for removal. Upgrading a source package also updates its code and may cross major versions. Local workspace/file packages are synchronized without a registry update. Use `jfdevelops skills --check` in CI to detect stale or edited copies.

Run `jfdevelops update` (or `jfdevelops update ./my-project`) to upgrade the project's CLI to the latest published release and continue the project refresh with that release. It updates skills, where the full sync installs newly added shared skills, and reruns init while keeping the recorded integrations and enabled skills (it adopts no new integrations and does not enable newly available package skills), then reviews generated template tooling and new CI/build configuration. Existing application sources, tests, README files, workspace membership, and unrelated dependencies are preserved. A script with the same name as a generated one and a different command is a conflict: keep it, use the CLI's, or merge both (`--scripts keep|replace|merge` skips the question, once the project's installed CLI supports the flag). In generated workspace packages, `update` checks `build`, `typecheck`, and `test` scripts whose names match Vite+ tasks. In a terminal without `--yes` or `--scripts`, it recommends removal and preselects **Remove it**. With `--yes` or without a terminal, it keeps those scripts by default. `--scripts replace` selects removal, while `--scripts keep` and `--scripts merge` retain them. If you keep a conflicting `package.json`, its scripts stay as they were. Missing template entry/test stubs can be added. Local tooling edits require conflict review. Projects adopted through init have no recorded scaffold templates, so their existing build tooling is preserved. The command installs dependencies after applying tooling changes.
