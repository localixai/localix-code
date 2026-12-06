## What and why

What changes and the reason. Link the issue if there is one.

## How it was checked

- [ ] The app: `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` passes
- [ ] The TypeScript workspace (`packages/`, `apps/vscode/`): `bun run check` passes at the root
- [ ] The daemon (`localixd/`): `scripts/check` passes there
- [ ] A bug has a test that failed before the fix; a feature has tests from what a person does
- [ ] Behaviour changes: `README.md` and `CHANGELOG.md` (`Unreleased`) updated in this change; for
      the extension, `apps/vscode/extension/README.md` and its `CHANGELOG.md`; for the daemon,
      `localixd/README.md` and `localixd/CHANGELOG.md` (`[Unreleased]`)

## Rules touched

The rule ids this change touches (`AGENTS.md`, `ARCHITECTURE.md`, `docs/typescript.md` S1–S23,
`localixd/AGENTS.md`), or "none".
