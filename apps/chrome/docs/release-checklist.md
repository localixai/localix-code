# Release checklist

Before a build of Localix Code for Chrome goes to the Chrome Web Store. A box is ticked only on what
was seen in this build, not remembered from the last one.

## Scope and words

- [ ] The release still has one purpose: the chat of Localix Code beside the page, with the
      agents' hands in it.
- [ ] `docs/permissions-and-privacy.md` names every permission of `src/manifest.ts`, and nothing
      more; `docs/store-listing.md`'s justifications say the same.
- [ ] The listing's claims match the build (the menu items' words, the shortcut, split view, what
      the agent may and may not do in tabs).
- [ ] `README.md` and the root `CHANGELOG.md` (Unreleased, Localix Code for Chrome) say what is
      now true.

## Version and package

- [ ] `apps/chrome/package.json` and the manifest's version agree, and are above the store's.
- [ ] `bun run check` at the root passes, and `bun run --cwd apps/chrome test:e2e`.
- [ ] `bun run --cwd apps/chrome build`, then zip what is inside `apps/chrome/dist`. The zip holds no
      source map and no test file.
- [ ] The first upload has no `key` in its `manifest.json`: the store refuses one on a new item and
      gives the item an id of its own. Before it is submitted, the store's public key (Package, View
      public key) becomes `KEY` and its id `EXTENSION_ID` in `src/manifest.ts`, the id is added to
      `localixd/crates/localixd/data/extensions.json`, and a localixd that has it is released: an
      older one does not let the store's extension start it.
- [ ] The extension's id after a store install is `EXTENSION_ID`.

## Seen in Chrome

Load the zip's folder unpacked in a clean profile of the oldest Chrome the manifest allows
(`minimum_chrome_version`) and of the newest, and:

- [ ] With no localixd: the install screen, its command, and the chat opening once it is installed.
- [ ] The toolbar button and Alt+L open the chat beside the tab; New Chat and History work.
- [ ] Right-click a selection and a page: the chat opens with them in the draft.
- [ ] An agent reads the page, fills a form and submits it; Back returns.
- [ ] `open` with `beside`: split view on a Chrome that has it, a tab after the chat's on one that
      has not; `close` ends it.
- [ ] The agent groups tabs when asked, and refuses to fold the group you are on.
- [ ] The bar "Localix Code started debugging this browser" shows as the agent acts, not as it
      reads the page in front, and goes when its turn ends. Cancel on it stops the agent, which says
      so; the next message lets it work again.
- [ ] Updated from the store's version, not only installed: a permission the installed one lacked
      has Chrome turn the extension off until the person accepts it. The release notes say so.
- [ ] No warning in `chrome://extensions`.

## Store dashboard

- [ ] Screenshots retaken (1280×800, `docs/store-listing.md`'s list), each looked at.
- [ ] Privacy policy live at `https://localix.ai/code/chrome-privacy` and matching this build.
- [ ] Data disclosure and Limited Use answered as `docs/store-listing.md` says.
- [ ] Submitted; the review's answer written to map item CHR-001.
