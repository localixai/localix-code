# Contributing

Issues and pull requests are welcome. Keep a change small and focused.

The repository holds one product, Localix Code: its page (`apps/web`, built from `packages/`)
runs in a browser and in its shell (`apps/web/src-tauri`) on the Mac and the phone, each
platform's native part a strategy of the shell (`src/platform/`) and of the page's host
(`apps/web/src/host/platform/`). Localix Code for VS Code (`apps/vscode`) and for Chrome
(`apps/chrome`) are hosts of the same packages. The daemon, `localixd/`, has its own guide.
[AGENTS.md](AGENTS.md) says how a change is made; [docs/typescript.md](docs/typescript.md) holds
the layers, what each part owns and the rules S1–S24, each with the check that holds it. Name the
rule ids a change touches.

```sh
bun install                              # the workspace and its git hooks, at the root
bun run check                            # every gate, the types and every test: before a change is called done
bun run check:static                     # the gates and the types, in seconds (the pre-push hook)
bun run test:layout                      # the catalogue's every frame held to the geometry rules, on a Mac
bun run test:link                        # the link's cryptography and store in three browsers, on a Mac (not in CI)
bun test <file>                          # one test file
bun run --cwd apps/web preview           # the page with its test machines, http://127.0.0.1:5310
(cd apps/web && bun run tauri build --bundles app)   # the Mac app (APPLE_SIGNING_IDENTITY to sign)
(cd apps/web/src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test)
```

- The protocol is `@localix-ai/localixd-sdk`, from `localixd/sdk` in this repository
  (`workspace:*`); a change to the wire is the daemon's, made in `localixd/` by its guide, and the
  packages see it at once. The machine the app installs runs a release of localixd, so a daemon
  release comes before the app's that needs it.
- Write the test first: a bug gets a test that fails for the right reason, a feature one written
  from what a person or an agent sees.
- Update `README.md` and `CHANGELOG.md` (under `## Unreleased`) with any change of behaviour.
- The former apps (the native macOS app and the phone app) are not in this tree; they are on the
  branch `archive/old-apps` and in git history, for reference only.

## The apps' descriptions

What a person is told of VS Code, Chrome, Obsidian, Figma and the Web is written once, in
`site/content/docs/<page>.md`. `bun run readmes` makes the READMEs in `apps/` and the marketplaces'
from those pages, and the table of the extension's settings from its `package.json`; never edit a
README there. `bun run check:readmes` (in `check:static` and before a commit) fails when they differ.
Notes for who changes the code are in the `DEVELOPMENT.md` beside each README.

A picture is one file, `site/public/shots/`. The Web's are taken from the landing's live frames, so
after a change of the ui run `bun run --cwd apps/catalog site-frames`, then `site-stills`, and
`site-film` for the first screen's film, which is the product itself played once and written down.
`assets/vscode-dark.png` and `assets/vscode-chat-dark.png` are shown by the README of versions
already in the marketplaces: they stay until every listed version reads the site's.

## Localix Code for Obsidian

`bun run --cwd apps/obsidian build` builds the chat's page and the plugin around it into
`apps/obsidian/dist/` (`main.js`, `manifest.json`, `styles.css`). Copy that folder into a vault as
`.obsidian/plugins/localix-code`. The plugin's `manifest.json` is at the repository's root, where
Obsidian's community catalogue reads it from the default branch. The version is there and in
`apps/obsidian/package.json`, and the build stops when they differ.

The catalogue reads the whole repository at each release, the site and the other clients too, and
an error anywhere keeps the version out of it. `check:quality` holds the ones it named for us
(`static-style`, `raw-html`, `asks-system`): a style on an element is its sheet's, by an attribute
or a class. It also installs a clean copy with no `git`, so `scripts/prepare.ts` must run without.

It releases on a tag that is the version alone, as the catalogue asks: set both versions, name the
section of [apps/obsidian/CHANGELOG.md](apps/obsidian/CHANGELOG.md) after it, then `git tag 0.1.0 &&
git push origin main 0.1.0`. The `obsidian-release` workflow builds the three files once, attests
them, waits for the localixd the plugin is built for and makes the GitHub release, never Latest. The
catalogue takes it from there. Its policies let no plugin install or update what it depends on, so
the plugin only finds `localixd`; what it reaches and reads is said in its README.

## Localix Code for Figma

`bun run --cwd apps/figma build` builds the two halves of the plugin into `apps/figma/dist/`, which
Figma's desktop app loads by its `manifest.json` (Plugins → Development). How it is made is in
[apps/figma/DEVELOPMENT.md](apps/figma/DEVELOPMENT.md).

It releases on its own tag: set the version in `apps/figma/package.json`, name the section of
[apps/figma/CHANGELOG.md](apps/figma/CHANGELOG.md) after it and put the version into the two links
of `site/content/docs/figma.md` (`bun run readmes`), then `git tag figma-v<version> && git push origin
main figma-v<version>`. The `figma-release` workflow builds the plugin once, attests its archive and
makes the GitHub release, never Latest. Figma's Community takes a plugin from its app alone, by hand,
and its guidelines are against a chat with an agent in a plugin: it is not published there.

## Localix Code for Chrome

How it is built is in [apps/chrome/DEVELOPMENT.md](apps/chrome/DEVELOPMENT.md). It releases on its own
tag: set the version in `apps/chrome/package.json`, go through
[the checklist](apps/chrome/docs/release-checklist.md), then `git tag chrome-v<version> && git push origin
main chrome-v<version>`. The `chrome-release` workflow builds the package once, uploads it to the Chrome
Web Store and submits it. Google reviews every version, and the store publishes it once it passes.

## Localix Code for VS Code

The extension is a host of the same packages (`apps/vscode/`). `bun run build` builds its page
and the extension into `apps/vscode/extension/dist/`, and `bun run package` makes the `.vsix` in
`apps/vscode/extension/`. To see its page without VS Code, `bun run --cwd apps/vscode/page dev`.

A change a person of the extension would notice gets its line under `[Unreleased]` in
[apps/vscode/extension/CHANGELOG.md](apps/vscode/extension/CHANGELOG.md). Its licence is
[apps/vscode/extension/LICENSE](apps/vscode/extension/LICENSE).

The extension releases on its own tag: set its version in `apps/vscode/extension/package.json`,
name its CHANGELOG section after it, then `git tag vscode-v<version> && git push origin main
vscode-v<version>`. Releases take even minor versions (0.6.0, 0.8.0); the first public one is
0.6.0. The `vscode-release` workflow (its header says why each step is there):

1. `build`: checks that the tag is on main and names the extension's version, then builds the
   `.vsix` once, attests it and keeps it as the run's `release` artifact.
2. `daemon`, beside the build: waits up to 90 minutes, asking every 30 seconds, until the localixd
   the extension is built for (the version of `localixd/sdk`) is on dl.localix.ai, with `latest`
   not older, and on npm (`scripts/daemon-released.sh --wait 90`). **The daemon's release still
   comes first**, but its tag need not be out before this one: nothing below runs until it is.
3. `marketplace` and `openvsx`, after both, side by side in the `publish` environment: each
   publishes that same file with a token the run obtains itself (Trusted Publishing, OIDC: `vsce
   publish --oidc`, `ovsx publish --trusted-publishing`), skips a version already published, and
   then reads the version back from the marketplace. No token is stored anywhere. `openvsx` runs
   only where the repository variable `OPENVSX_ENABLED` is `true`.
4. `release`, after the build and the daemon: the GitHub release with the CHANGELOG section as
   notes, never Latest. It does not wait for the marketplaces: one that refuses stays a red job
   of its own, re-run once it is fixed.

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

## Branches

Work goes to the branch `next`, and reaches `main` at a release, squashed (`git merge --squash`)
when the owner says to release (2026-12-17). `main` holds what is released: a push there that touches
`site/` or `CHANGELOG.md` deploys the site. No workflow checks either branch, so a commit is checked
by hand before its push (`bun run check`, `localixd/scripts/check`). The code this repository held
before Localix Code moved in is the tag `talk-codebase`.

## Releasing

CI releases and nothing else (2026-12-16): a tag builds, signs and publishes, and a push to `main`
deploys the site. No workflow checks a push or a pull request, and no release waits for a check or
runs one. The checks are run on the machine the change is made on: the git hooks at a commit and
at a push (`lefthook.yml`: format, lints, the gates, the secrets scan, each product's fast
checks), and the whole of them by the person releasing, before a change is called done and before
any tag, with their results written where the release is recorded:

| Run                                        | What it is                                                                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `bun run check`                            | every gate, the types and every test of the workspace                                                                       |
| `bun run test:layout`, `bun run test:link` | every frame of the catalogue held to the geometry rules, and the link in three browsers, on a Mac (its own font and WebKit) |
| `bun run test:relay`                       | a real page at a real daemon behind the relay, in three browsers                                                            |
| `bun run --cwd apps/chrome test:e2e`       | the agent's hands in a real Chrome, on pages written to be hard, with the tab in front and out of sight                     |
| `localixd/scripts/check`                   | the daemon's whole gate: its tests and benches                                                                              |
| `server/scripts/check --all`               | the server's gate with the acceptance cases against both servers on both stores (Docker)                                    |

Run what the change touches; before a tag, what the release ships.

The app releases on a tag `v<version>` by `.github/workflows/release.yml` (its header says why
each step is there), for macOS on Apple silicon, and for Android once it is let out ("The phone's
app" below); Linux has no release yet (TERM-120). The version is `apps/web/package.json`'s (the shell's `tauri.conf.json` reads it) and
the same in `apps/web/src-tauri/Cargo.toml` and its `Cargo.lock`; it must be above every earlier
`v*` tag, the former macOS app's included (0.9.0 was its last), since the release becomes the
repository's Latest, which `install.sh` and the site download. Set the version, rename
`## Unreleased` in `CHANGELOG.md` to `## <version>`, squash it into `main`, and once the checks
above passed on that tree, `git tag v<version> && git push origin v<version>`. `apps/web/scripts/check-version.sh
v<version>` says beforehand what the gate will say of the version.

1. `gate`: the tag is on `main` and names that version. The daemon is not part of the gate, so
   the Mac build starts at once.
2. `macos`, on a Mac of its own (below) in the `release` environment (its Apple secrets): `bun run tauri build
   --no-bundle` in `apps/web` builds the page and the program before any secret is on the machine,
   then `bun run tauri bundle --bundles app,dmg` packs that program and builds nothing, the app
   signed with the Developer ID, notarized and stapled by Tauri, the disk image signed, notarized
   and stapled after it, then both checked as Gatekeeper would. Run by hand (`gh workflow run
   release.yml --ref main`) it stops here, a dry run whose files stay on the run.
3. `release`: first waits up to 90 minutes, asking every 30 seconds, until the localixd the app
   needs (the version of `localixd/sdk`) is on dl.localix.ai and npm (`daemon-released.sh --wait
   90`, the extension's check), so **the daemon is out before the app**; then `SHA256SUMS`, a
   build provenance attestation per file, and the GitHub release of `Localix-Code-macos.dmg` and
   `Localix-Code-macos.zip` with the version's `CHANGELOG.md` section as notes, marked Latest.
4. `update`, on GitHub's Mac: the update manifest every app of 0.10.0 or later reads
   (`https://dl.localix.ai/localix-code/app/manifest.json`, `apps/web/scripts/update-manifest.mjs`),
   made from the released app with its zip beside it, signed with `LOCALIXD_RELEASE_KEY` (the key
   localixd's releases are signed by) under the namespace `localix-code-update`, refused when the
   key's public half is not `apps/web/src-tauri/update/src/trust.rs`'s. The job that has the key
   installs no package of a registry. An app before 0.10.0 takes the release from releases/latest,
   as it always did.
5. `upload`, on a machine of its own: the zip, then the signed manifest last, to dl.localix.ai.

An upload that broke halfway, this one or the daemon's, is finished by `gh run rerun <id> --failed`
(`.github/wrangler/release-upload.sh`): a file already there is left when its bytes are the same and
stops the run when they are not, and a run of an older version never goes over a newer one.

What uploads there (these two and `localixd-ghostty.yml`) runs the wrangler of
`.github/wrangler`, installed from its lockfile with no install script (`npm ci --ignore-scripts`).
To raise it: the version in its `package.json`, then `npm install --package-lock-only
--ignore-scripts` in that folder, and commit both files.

### The phone's app

A phone's own server is a Linux with localixd in it, made by `apps/web/scripts/android-system.sh` from
`apps/web/phone-system/pins.json`. The APK downloads both as a server is set up, from dl.localix.ai;
the bundle for Google Play carries them, since the store lets no app download programs. So a daemon the
app needs is released first, its version, size and SHA-256 are written into the pins, and the image is
published at its pinned address before the app's tag; the job `system` refuses any other file. As
the daemon's version moves, `bun apps/web/scripts/first-agents.ts <localixd>` writes anew the agents a
start offers before there is a server to ask.

The same tag builds the Android app beside the Mac's while the repository's variable
`ANDROID_RELEASE` is `true`, as it is since 0.20.0 (`gh variable set ANDROID_RELEASE --body true -R localixai/localix-code`);
unset, a tag releases the Mac alone. The job `android`, on GitHub's machine, builds two files with no
key there: the APK a person downloads, and the bundle for Google Play (`LOCALIX_CODE_CHANNEL=play`).
Only then `apps/web/scripts/android-sign.sh` signs both with the key in the `release` environment
(`ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`) and refuses a file of any other certificate,
since Android installs an update only over the same key. The APK joins the release, `SHA256SUMS`, the
attestation, the update manifest and dl.localix.ai. With the variable on, a failed Android build holds
the whole release: one manifest names both apps. The bundle stays on the run (artifact
`google-play`) and is uploaded to the Play Console by hand, with the words of
`apps/web/docs/play-listing.md`. The app there is registered with this same key, so an app from the
site and one from the store can update each other. Run by hand (`gh workflow run release.yml --ref
main`) the job makes both files and publishes nothing.

The site's page of the phone (`site/content/docs/phone.md`) and its landing download the APK from the
latest release, so a release without it takes that download away.

### The Macs the releases run on

Every Mac job of a release (`macos` and `update` of the app's, `darwin` and the Mac's `install` of
localixd's) runs on GitHub's `macos-15`, or, while the repository's variable `MAC_RUNNER` is set, on the runner it names: a
virtual Mac on the lab's own machine, made new for that one job and deleted after it (the
workspace's `lab-mac-ci`), for the days GitHub has none to give. Such a Mac is given the Apple
secrets in a build and the release key in `update`, which installs no package; its runner is
registered only while a job of our own push waits, since the repository is public. Every other job of
a release, the ones with the Cloudflare token above all, runs on GitHub's alone, and none on the lab's
shared Linux runners (`apps/web/tests/release-trust.test.ts`).

### The server's images

The server (`server/`: the relay and the session service, one `code-server`) and the Web (`apps/web` served by nginx) release
together as images on a
tag `server-v<version>` by `.github/workflows/server-release.yml` (its header says why each step
is there), for linux/amd64, the platform's servers. The version is `server/Cargo.toml`'s
`[workspace.package]` version, every image's. Set it, squash into `main`, and once the checks
above passed on that tree, `git tag server-v<version> && git push origin server-v<version>`.

1. `gate`: the tag is on `main` and names that version.
2. `images`, each on a machine GitHub makes for it alone, side by side:
   `ghcr.io/localixai/localix-code-server` from `server/Dockerfile`, and
   `ghcr.io/localixai/localix-code-web` from `apps/web/Dockerfile` after `bun install
   --frozen-lockfile` and `bun run build:app` (no `LOCALIX_ACCOUNT`: Localix ID and the relay at
   `https://code.localix.ai/relay`). Each is pushed as `:<version>` and `:<commit>` with a build
   provenance attestation (`gh attestation verify oci://<image>:<version> -R
   localixai/localix-code`), and the run's summary names each digest, which the deployment pins.

A version already on GHCR is never pushed again: the run fails before it, and a fix is the next
version. Run by hand (`gh workflow run server-release.yml --ref main`) it builds the images and
pushes nothing. The deployment (the platform's cluster) takes a digest from the summary; nothing
here reaches a server.

The former macOS app's workflow is on the branch `archive/old-apps`. Localix Code for VS Code releases on its own tag
(above).

The daemon, the app and the extension can be tagged together, each tag pushed on its own: GitHub
starts no workflow for tags when more than three are pushed at once (`for t in localixd-v<daemon>
server-v<server> v<app> vscode-v<extension>; do git push origin "$t"; done`). The app's Mac build and the extension's build run
beside the daemon's release, and each publishes only once its daemon is on dl.localix.ai and npm;
a daemon not out within the 90 minutes fails that release's publishing job with the reason, and
`gh run rerun <id> --failed` takes it up again once the daemon is out.

The workflows run on pushes, tags and by hand only, never on a pull request: some Linux jobs run on
the project's self-hosted runners, which a fork's code must never reach. Those runners share one
host and its Docker among the jobs of every repository, so no file a person installs and no server
image is made, attested or published there, and no job here takes the release key or the Cloudflare
token there: the site's deploy, which uses the token the releases upload with, runs on GitHub's.
What is left there makes no file: the gates of the app's and the server's tags, the wait for a
daemon's release, the re-run of a job no machine took.
