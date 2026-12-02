---
'@jfdevelops/cli': major
---

Make the intent of a command win over prompts. Running a command is now the decision to do it, so every yes/no confirmation is gone: `create`, `init`, `add`, `skills sync`, `skills update`, `update`, and `create skills` apply their plan without asking "Apply these changes?", addons and source packages install without a confirmation, `create` initializes Git unless `--no-git` is passed, and `init` trusts detected and recorded target kinds.

Flags now answer their questions in a terminal as well, and only what they leave open is asked. Every command that asks or writes accepts `-y, --yes` to answer the remaining questions with their defaults and `--conflicts <keep|overwrite>` to settle conflicts with edited files. Without a terminal, commands no longer refuse to run: questions take their defaults, and a question without one fails by naming the flag to pass. Runs that cannot ask also keep files they would otherwise delete: skills whose package is gone stay unless `--remove-missing` is passed to `skills sync`, `skills update`, or `update`, and scripts replaced by Vite+ tasks stay unless `update` gets `--scripts replace`.

New flags: `create --no-monorepo` and `--no-workspace`; `init --targets <path=kind,...>`; `add skill --source`; `add addon --scope`, `--skills`, `--docs-package`, and `--docs-name`; `add package --path`; `create skills --name` and `--description`. `init --skills` accepts `package@version:name`, `skills sync` and `skills update` reject `--check`, and `add --list` rejects a subcommand. A library workspace or app monorepo now takes its packages as one comma-separated answer instead of a yes/no loop, and `create` no longer asks for a destination separately from the name.
