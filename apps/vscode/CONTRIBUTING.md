# Contributing to Localix Code for VS Code

Thank you for helping. A change that fits the project's rules goes in fastest, so here is how the
repository works.

## Before you start

- A bug: open an issue with the bug form, or send the fix with a test that failed before it.
- Anything larger than a fix: open an issue first and say the problem and the outcome you want.
  A change agreed on before it is written is not written twice.
- A security problem: never in a public issue. [SECURITY.md](SECURITY.md) says where.

## Build and check

```sh
bun install            # the workspaces and the git hooks
bun run check          # every gate, the types and every test: what CI runs
```

`bun run check:static` runs the gates and the types in seconds; the pre-push hook runs it.
`bun test <file>` runs one test file. `bun run build` builds the page and the extension into
`apps/extension/dist/`, and `bun run package` makes the `.vsix` in `apps/extension/`. The protocol
is `@localix-ai/localixd-sdk`, taken from npm at an exact version; a change to the wire is the
SDK's, in the localixd repository. To see the ui without VS Code, `bun run --cwd apps/webview dev`.

## The rules

[AGENTS.md](AGENTS.md) is the guide: the layers, what each part owns, and the rules, each with an
id and the check that holds it. A change that does not fit a rule is redesigned, never excepted in
code. Name the rule ids your change touches in the pull request.

## Sending a change

- One change a pull request, with its tests, and its line under `[Unreleased]` in
  [apps/extension/CHANGELOG.md](apps/extension/CHANGELOG.md) when a person would notice it.
- Commits in Conventional Commits form (`feat:`, `fix:`, `build:`), English only.
- The checks pass before review; a hook is never skipped.

By contributing you agree that your work is licensed under the project's licence
([apps/extension/LICENSE](apps/extension/LICENSE)).
