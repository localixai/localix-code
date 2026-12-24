# How Localix Code for Obsidian is built

What a person is told of it is in [the README](README.md), made from the site's docs. How it is
released is in [CONTRIBUTING.md](../../CONTRIBUTING.md).

`src/page` is the chat, the shared page of `packages/ui` in a frame of its own, so Obsidian's styles
and the chat's do not touch. `src/plugin` runs the shared client (`packages/runtime`) and answers it
with Obsidian; `packages/local-daemon` finds and starts `localixd`, as it does for VS Code.
The build puts the page into `main.js`, since a plugin is three files.
