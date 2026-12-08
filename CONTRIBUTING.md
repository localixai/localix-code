# Contributing

Issues and pull requests are welcome. Keep a change small and focused.

```sh
cargo build
cargo clippy --all-targets -- -D warnings
cargo test                                   # unit tests, and the API against a server with no window
bun test apps/desktop/src/browser apps/desktop/src/editor                    # UI gestures, frame cadence, motion, the editor's page
(cd apps/desktop/ui && bun install --frozen-lockfile && bun run typecheck && bun test && bun run build --check)
shellcheck install.sh apps/desktop/scripts/*.sh
cargo deny --locked check                          # advisories, licences and sources (deny.toml)
LOCALIX_CODE_DISPLAY_TESTS=1 cargo test --test browser   # real windows: needs a display, and shows some
LOCALIX_CODE_DISPLAY_TESTS=1 cargo test --test browser -- panel carried   # only the scenes whose names hold the word
```

- `cargo test` builds a test build (the `test-server` feature, turned on only by the crate's own
  dev-dependency): its server never opens a window and keeps its lock and socket in `LOCALIX_CODE_TEST_DIR`,
  so tests never reach your own server. Do not run a test build's binary by hand without that variable.
- `LOCALIX_CODE_RECORD=DIR` (set where the app is opened) records each terminal's raw output and
  resizes into `DIR` as asciicast v2, one file per terminal, readable by you alone. It is for
  development: a recording holds whatever the programs wrote, secrets too. The recordings in
  `apps/desktop/tests/fixtures/terminal/` were made so, in a scratch home with nothing of anyone's, and read by
  hand before they were kept; `apps/desktop/tests/core_screens.rs` feeds each to the terminal core and holds
  its last screen to the one kept beside it, `*.screen` (`LOCALIX_CODE_WRITE_SCREENS=1` writes them
  anew, to be read before they are committed).
- `LOCALIX_CODE_DAEMON_TERMINALS=1` (set where the app is opened) shows a terminal of localixd's
  in a new terminal tab instead of the app's own, while the move to the daemon's terminals is
  made. The daemon must grant `local` a shell (`localixd devices allow local terminals.shell`;
  no built-in profile does), else the tab falls back to the app's own terminal. Its types come
  from the daemon's schema: after a change there, `apps/desktop/scripts/gen-terminals.sh` writes
  them again with flowapi 0.4.0's command line (`FLOWAPI=`: the Rust one; the npm package's
  `flowapi` prints TypeScript only), and `cargo test` fails until it has. A new type or method
  the client uses is first named in `generated/terminals.openapi.json`.
  `apps/desktop/tests/view_daemon.rs` replays frames recorded from a real `serve`
  (`tests/fixtures/terminal/daemon/`), some with a viewer's selection or find drawn in them;
  `LOCALIX_CODE_RECORD_DAEMON=<localixd>` (built from this tree's `localixd/`) records them anew
  in a folder of the test's own, asking each case's selection and find once its output is in,
  to be read before they are kept.
- `apps/desktop/bench/` measures the terminal core against the cores other terminals are built on: how fast
  each takes in a program's output, what it holds, and whether each ends on the same screen
  (`apps/desktop/bench/run.sh`; `apps/desktop/bench/README.md` says what and how, `apps/desktop/bench/results/latest.md` the last
  figures). It is a crate of its own, outside the app's build; `apps/desktop/bench/quick/` counts a change to
  the core in instructions, in seconds. The canvas is measured by `apps/desktop/tests/view_bench.rs`.
  Its `latency` measures a key to the frame that shows it, through the app's own terminal and
  through localixd's (`LOCALIXD_BIN=<localixd> cargo run --release --bin latency`).
- The terminal core is libghostty-vt, linked statically through `ghostty-vt-sys`, which needs
  Rust 1.96 (`rust-version`). On macOS its build script fetches the release's prebuilt library
  and holds it to the sha256 the crate pins; on Linux it builds the library from the release's
  source with Zig 0.17 (`apps/desktop/scripts/install-zig.sh` installs the pinned one, checked by its
  sha256, as CI does). To build offline, point `GHOSTTY_RELEASE_DIR` at a folder that holds the
  release's files (each checked against its pinned sha256 as if fetched; Linux still builds them
  with Zig), or `GHOSTTY_VT_LIB_DIR`
  at a folder with a `libghostty-vt.a` built from the same release, which needs no Zig at all
  (`GHOSTTY_VT_LIB_SHA256` checks it).
- Read [ARCHITECTURE.md](ARCHITECTURE.md) first; its rules are checked by the lints and
  `apps/desktop/tests/architecture.rs` in the normal `cargo test` run.
- Display tests also check split proportions, sidebar row identity and IME input in the real
  WebView. Resize tests use a deterministic frame clock and do not need a display.
- The chat speaks to localixd through `@localix-ai/localixd-sdk`, the SDK in `localixd/sdk`,
  taken from the workspace (`workspace:*`). A contract change is made there (`bun run gen` in
  `localixd/sdk`) and the chat sees it at once; the daemon the app installs is a release, so a
  daemon release comes before the app's that needs it.
- The web code is strict TypeScript and its interface React: a source is `.ts` or `.tsx`, never
  `.js` or `.jsx` (`apps/desktop/ui/sources.test.ts` fails on a new one, and on more `any`), checked by
  `bun run typecheck` with `noUncheckedIndexedAccess` (an element a loop knows is there is read
  with `nth`, `apps/desktop/ui/shared/nth.ts`). The `.js` files under `src/` that carry
  `Generated by` are build output, never edited by hand; `apps/desktop/ui/js-left.txt` lists any
  still written by hand, and holds none now.
- A script a page runs as a plain script, not a module (the pages' kit, the find row, the
  editor's page, the Store's, the side's tree), is a `.ts` beside the `.js` Rust embeds:
  `apps/desktop/ui/scripts.ts` emits each with only its types taken out. The scripts a page runs
  together share its globals, so each page is a project of its own,
  `apps/desktop/ui/tsconfig.<page>.json` (the editor's page is in `apps/desktop/editor/tsconfig.json`, with the editor's packages, which
  `bun install` there brings first); `bun run typecheck` checks them all. One made of modules (the
  page probe, `apps/desktop/src/browser/probe/probe.ts`, which Localix Code for Chrome runs in
  Chrome's tabs) is bundled from its entry into one script beside it, not minified, and the
  names its host replaces in it are checked to come out once. A style
  sheet a React page puts in is a `.css` file taken as text (`with { type: 'text' }`), never CSS
  in a string.
- Edit the WebViews in `apps/desktop/ui`. With Bun 1.4.5, `bun run build` in that directory updates
  static React shells, runtime bundles, their CSP digests, and the Tailwind stylesheet in
  `src/`. The Rust build uses those checked-in assets without installing JavaScript dependencies.
  Use `tw:` utilities alongside the shared `frame.css` tokens; do not enable Tailwind Preflight.
  The editor and older window adapters still own their interactive DOM inside the static shells.
- Write the test first: a bug gets a test that fails for the right reason, a feature one written from
  what a person or an agent sees.
- Every Rust source file under `src/`, including unit tests, opens with a `//!` line and stays
  under 300 nonblank, non-comment lines. Split by responsibility, not by line count; keep a
  module's data, its pure rules and its adapters separate. `cargo test --test architecture`
  checks the limit, headers and domain-to-adapter boundaries.
- SQL migrations in `apps/desktop/src/store/schema.rs` are append-only. A regression test fingerprints the
  existing steps: append a new step instead of changing an existing step or its fingerprint.
- Update `README.md` and `CHANGELOG.md` (under `## Unreleased`) with any change of behaviour.
- A change a person sees follows [docs/ui.md](docs/ui.md) in every state of its matrix.
- English only, in code, comments and docs.

## Localix Code for VS Code: the TypeScript workspace

The extension and the packages it is built from (`packages/`, `apps/vscode/`) are one Bun
workspace at the root, under their own rules: [docs/typescript.md](docs/typescript.md) (the
layers, what each part owns, rules S1–S23, each with the check that holds it). Name the rule ids a
change touches.

```sh
bun install            # the workspace and its git hooks, at the root
bun run check          # every gate, the types and every test: what CI (vscode.yml) runs
```

`bun run check:static` runs the gates and the types in seconds; the pre-push hook runs it when a
push touches the workspace. `bun test <file>` runs one test file. `bun run build` builds the page
and the extension into `apps/vscode/extension/dist/`, and `bun run package` makes the `.vsix` in
`apps/vscode/extension/`. The protocol is `@localix-ai/localixd-sdk`, from `localixd/sdk` in
this repository (`workspace:*`); a change to the wire is the daemon's, made in `localixd/` by its
guide. To see the ui without
VS Code, `bun run --cwd apps/vscode/page dev`.

A change a person of the extension would notice gets its line under `[Unreleased]` in
[apps/vscode/extension/CHANGELOG.md](apps/vscode/extension/CHANGELOG.md). Its licence is
[apps/vscode/extension/LICENSE](apps/vscode/extension/LICENSE).

The extension releases on its own tag: set its version in `apps/vscode/extension/package.json`,
name its CHANGELOG section after it, then `git tag vscode-v<version> && git push origin main
vscode-v<version>`. Releases take even minor versions (0.6.0, 0.8.0); the first public one is
0.6.0. The `vscode-release` workflow (its header says why each step is there):

1. `build`: checks that the tag is on main, that `vscode.yml` passed on it, and that the localixd
   the extension is built for (the version of `localixd/sdk`) is already on dl.localix.ai and npm,
   so **the daemon's `localixd-v*` release comes first**; then builds the `.vsix` once, attests it
   and keeps it as the run's `release` artifact.
2. `marketplace` and `openvsx`, side by side in the `publish` environment: each publishes that
   same file with a token the run obtains itself (Trusted Publishing, OIDC: `vsce publish --oidc`,
   `ovsx publish --trusted-publishing`), skips a version already published, and then reads the
   version back from the marketplace. No token is stored anywhere. `openvsx` runs only where the
   repository variable `OPENVSX_ENABLED` is `true`.
3. `release`: the GitHub release with the CHANGELOG section as notes, last, never Latest.

After a failed run, `gh run rerun <id> --failed` finishes the rest without building again. There
is no staged rollout and the last version cannot be deleted: a bad release is answered by the next
patch version (`vscode-v0.6.1`), never by `vsce unpublish`. An editor takes an update about 12
hours after it is published, Cursor and Windsurf after their Open VSX mirror has it.

Done once by the owner (2026-12-07): the Marketplace publisher `localix` (Localix Lab) and its
Trusted Publishing policy for `localixai/localix-code`, `vscode-release.yml`, environment
`publish`. Still to do: restrict the GitHub environment `publish` to the tags `vscode-v*`
(Settings, Environments, deployment tags; it holds no secret); the first upload of an extension
may need doing by hand from the run's `release` artifact (a new extension through `--oidc` is
untried); claim the Open VSX namespace `localix` (publish the first version with a token once,
claim ownership, register the Trusted Publisher with the same repository, workflow and
environment, delete the token), then set `OPENVSX_ENABLED` to `true` (`gh variable set
OPENVSX_ENABLED --body true -R localixai/localix-code`). `vsce` and `ovsx` are exact
devDependencies of the extension, run from the lockfile.

The app's `v<version>` tags are the Release workflow's; neither starts the other.

## Branches

Work is committed to `next` and pushed there to keep it; `main` takes it by a merge when the
owner says so (2026-12-07). CI, the extension's checks and the site run on `main`, so a commit
on `next` is checked by hand before its push (`bun run check`, `cargo test`, `localixd/scripts/check`). The code this repository held before Localix Code moved in is the tag
`talk-codebase`.

## Releasing

1. Set the new version in `apps/desktop/Cargo.toml`; `apps/desktop/scripts/check-versions.sh v0.2.0`
   says when the tag or the changelog does not match it.
2. Rename `## Unreleased` in `CHANGELOG.md` to `## 0.2.0` (the version) and open a new `## Unreleased`
   above it; that section is the release's notes.
3. Commit, then `git tag v0.2.0 && git push origin main v0.2.0`. The Release workflow first checks that
   the tag is on main and that CI passed for it. Then it builds Linux on the project's server and the
   Mac app on GitHub's Mac runner, signed and notarized with the project's Developer ID: one disk image
   (`Localix-Code-macos.dmg`) and one zip (`Localix-Code-macos.zip`, which `install.sh` fetches), for Apple
   Silicon only. It publishes them with the Linux archive and `SHA256SUMS`, each with a build
   provenance attestation (`gh attestation verify FILE -R localixai/localix-code`).

Releases build with the exact Rust that `RUSTUP_TOOLCHAIN` names in `release.yml`; move it to a
newer stable once CI passed on it. `TEAM_ID` in `install.sh` is the Apple team that signs the app:
the Release workflow fails when it names another team, and warns while it is empty.

`apps/desktop/scripts/dmg.sh [--universal] [--notarize]` makes the same Mac files here (ad hoc signed unless you
have a Developer ID identity; `--notarize` needs `LLX_NOTARY_PROFILE`, see the script's header).
`--universal` is optional: it joins an Apple Silicon and an Intel program, but releases are Apple
Silicon only and do not use it.
Running Release by hand from the Actions tab is a dry run: it builds, signs and notarizes the same
files and publishes nothing; they stay on the run as artifacts. The Apple secrets live in the
`release` environment of the repository, and only the macos job uses them.

`apps/desktop/scripts/e2e.sh [--update] [dark|light]` is the end-to-end run, at a Mac (`apps/desktop/scripts/e2e-twin.sh`,
with the same arguments, runs it in a twin instead: from an agent's shell, or to keep the Mac free;
it needs `twin` and its ready image): it builds this tree, starts its app beside yours (its own
socket, data and settings in a scratch folder, so your app keeps running), and uses it on the demo
project in `apps/desktop/e2e/project` as a person and an agent do: a board worked by two agents, an agent
in a terminal, a file, a page, the Store and Settings, in dark and in light. Each step is checked by
what the `window` tool reports, what is written to the project and what the window offers to
assistive tools, and each scene is pictured into `target/e2e`. Run it before a release and after a
change a person sees, and look at the pictures; `--update` also copies the README's
(`assets/*-dark.png`: what is shown of the app, in the README and demos, is dark only), to be
committed. It hides the other apps while it runs, so leave the Mac alone for the two minutes it
takes.

The workflows run on pushes, tags and by hand only, never on a pull request: the Linux jobs run on the
project's self-hosted runners, which a fork's code must never reach.
