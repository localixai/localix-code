# Localix Code for Figma: privacy policy

What the Figma plugin Localix Code touches, and where it goes. In short: it talks only to localixd on your own computer, and Localix receives nothing from it. Localix Lab, and not Figma, is responsible for the plugin. Last changed 2026-12-24.

## What it reads

- **What you select**: the names, layout, colours, type, text and components of the layers, read when you send a message that carries them.
- **What the agent asks for**: other layers of the open file, in words, as a picture or as SVG, read when the agent of a chat you started uses its tool.
- **The names of the open file and its page**, with the layers.

It does not read your other files, your teams, your comments, your Figma account or the people a file is shared with.

## What it writes

Only the layers you ask the agent to draw or change are written into the file. Nothing of the chat is. One undo in Figma takes back one step of the agent's.

## Where it goes

Everything the plugin reads goes to one place: localixd, a program on your computer, at `localhost:7787`. What passes between the two is encrypted, and Figma holds the plugin to that one address. localixd hands it to the coding agent you chose (such as Claude Code or Codex), which sends it to that agent's own model provider under your account with them, as it does when you use that agent anywhere else. Their policies apply to what they receive. A design may hold other people's data: send it only where you may.

Localix runs no server for the plugin and collects nothing: no account, no analytics, no telemetry, no advertising. Nothing is sold or shared.

## What stays on your computer

- Figma keeps the plugin's key to localixd, the folder of your project, your drafts and the window's size, for this plugin alone. The key is not encrypted there. `localixd devices revoke <id>` ends what it opens, and clearing Figma's data on this computer removes it.
- Your chats are kept by localixd on your computer, until you delete them.

## Contact

Questions and reports: [an issue on GitHub](https://github.com/localixai/localix-code/issues). The source of the plugin is in the same repository, under `apps/figma`.
