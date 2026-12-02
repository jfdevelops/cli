---
title: Overview
description: Set up projects and keep their shared and package-owned agent skills current with the jfdevelops CLI.
order: 10
---

The jfdevelops CLI creates TypeScript projects, adopts existing repositories, and installs two kinds of agent skills: shared jfdevelops conventions fetched from the `jfdevelops/skills` repository, and skills your installed packages publish. Use it when your team needs consistent project setup and instructions that track installed packages.

## Choose a workflow

| Goal | Command | Read next |
| --- | --- | --- |
| Start an app or library | `npx @jfdevelops/cli create my-project` | [Getting started](getting-started.md) |
| Adopt an existing repository | `npx @jfdevelops/cli init` | [Getting started](getting-started.md#adopt-an-existing-project) |
| Add an integration such as Convex or docs | `jfdevelops add addon <name>` | [Addons](addons.md) |
| Enable a skill or add a workspace package | `jfdevelops add` | [Command reference](commands.md#add) |
| Check installed skill copies | `jfdevelops skills --check` | [Skills and conflicts](skills.md#check-skill-status) |
| Compare skills with upstream | `jfdevelops skills outdated` | [Skills and conflicts](skills.md#compare-with-upstream-main) |
| Refresh the CLI and setup | `jfdevelops update` | [Command reference](commands.md#update-directory) |
| Publish skills with a library | `jfdevelops create skills` | [Authoring skills](authoring.md) |
| Upgrade a 0.x project | `npx @jfdevelops/cli@latest update` | [Migrating from v0 to v1](migration.md) |

## How it works

| Term | Meaning |
| --- | --- |
| Project and `jfdevelops.json` | The project root and the file where the CLI records its setup; see [Configuration](configuration.md) |
| Target | An app or library the CLI tracks: each workspace package, or the project itself |
| Shared convention skills | Skills from the `jfdevelops/skills` repository on `main`, installed in every project |
| Package skills | Skills that a dependency declares in its `package.json` |
| Addon | An integration such as Convex, Portless, or docs that gates its package's skills; see [Addons](addons.md) |
| Coding agents | Claude Code, Codex, Cursor, and GitHub Copilot, which load the skills in `.agents/skills` and `.claude/skills` |
| Managed files | Files the CLI owns, recorded with a hash; see [Skills](skills.md#how-the-cli-tells-your-edits-from-its-own-files) |
| Answers | Where each question's answer comes from: a flag, the project's record, detection, a question, or a default; see [Questions, flags, and defaults](answers.md) |

## What a command does when you run it

Running a command is the decision to apply it: the CLI shows the planned changes as a file tree and applies them, with no confirmation. Flags, the project's record, and defaults answer the questions; see [Questions, flags, and defaults](answers.md) and [Run in automation](installation.md#run-in-automation).

To look before you change anything, run a read-only command: `skills`, `skills outdated`, or `add --list`. The CLI records file hashes in `jfdevelops.json` so later runs can distinguish its generated content from local edits. Most commands need Git and network access; see [command requirements](commands.md#command-requirements).

## Next steps

- [Install the CLI](installation.md).
- [Create or adopt a project](getting-started.md).
- [Understand questions, flags, and defaults](answers.md).
- [Look up commands and options](commands.md).
- [Manage skills and conflicts](skills.md).
- [Adopt addons](addons.md).
- [Understand configuration and ownership](configuration.md).
- [Publish skills from a library](authoring.md).
- [Upgrade from 0.x](migration.md).
