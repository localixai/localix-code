<!-- Made from site/content/docs/figma.md: change that file, then run `bun run readmes`. -->

# Localix Code for Figma

Your coding agents beside the design. Select a frame and ask for it in your project, or describe a screen and have it drawn as real layers. The agents are the ones you added to localixd (Claude Code, Codex, any ACP agent), and the chats are the ones the Mac app, the browser and VS Code show.

![A canvas with a coffee shop's sign-in screen, light and dark, the dark one selected, and the plugin's window beside them, where the agent says what it drew](../../site/public/shots/figma.webp)

Asked for a sign-in screen, the agent drew it on the canvas, looked at it, mended what was off and put a dark one beside it.

![Three moments of the plugin: the code that connects it to this computer; a message with the selected frame; and the agent asking before it changes the design](../../site/public/shots/figma-chat.webp)

The plugin is connected once with a code, the selected frame goes with your message, and the agent asks before it draws when its mode is to ask.

## Install

1. Install localixd, unless the Mac app or VS Code already did, and keep it running:

   ```sh
   curl -fsSL https://dl.localix.ai/install.sh | sh
   localixd serve --detach
   ```

2. Download [the plugin](https://github.com/localixai/localix-code/releases/download/figma-v0.1.0/localix-code-figma.zip) and unzip it into a folder that will stay, such as Documents: Figma reads the plugin from there each time.
3. In Figma's desktop app open a design file, then Plugins › Development › Import plugin from manifest…, and choose `manifest.json` in that folder.
4. Run it from Plugins › Development › Localix Code. It shows one command; run it in a terminal and type the code it prints:

   ```sh
   localixd devices add --profile work
   ```

The plugin comes from [its release](https://github.com/localixai/localix-code/releases/tag/figma-v0.1.0) and is not in Figma's Community. For a newer version, put its files in the same folder in place of the former ones.

You need Figma's desktop app on a Mac. A plugin from a file runs only there, and localixd has no Windows release yet. The code works once and lasts ten minutes. Figma lets a plugin start no program, so this is how localixd knows that the one asking is yours.

## What it does

- What you select goes with your message. The composer shows the layer as a chip. Press the chip to bring the layer into sight, or its eye to leave it out.
- The agent reads the design itself: auto layout, sizes, colours, type and effects, with the names of your styles, variables and components, so it can find the same ones in your code. It also sees a layer as a picture and takes icons as SVG.
- It draws. A screen comes as named frames with auto layout, text and icons, beside what is on the page. It looks at what it drew and mends it.
- It changes what is there: text, colours, sizes, layout, the order of layers. One undo in Figma takes back one step of the agent's.
- It works in your project. Choose the folder once and new chats start there. The folder button at the top opens another.
- It wears Figma's light or dark theme, and its window is resized by the bottom right corner.

Closing the plugin does not stop the agent: the turn goes on in localixd. It cannot read or draw in the file until you open the plugin with that chat again.

## Limits

- It draws plain colours: no gradients, pictures, new components or variables yet.
- In Dev Mode Figma lets a plugin only read, so the agent does not draw there.
- FigJam and Slides are not supported.

## Network, files and accounts

- The plugin reaches one address, `localhost:7787`, where localixd listens on your computer. Figma holds it to that. What passes is encrypted between the two, and there is no telemetry.
- localixd starts your agent, and the agent sends its provider (Anthropic, OpenAI or whichever you chose) your messages, what you attach and what it reads, the design included. Most agents need an account or a key with their provider, some of them paid. Localix Code needs no account.
- Only the layers you ask for are written into the file, nothing of the chat. People you share the file with see the design alone.
- The plugin may read and change files in your projects and start chats there. It cannot sign anyone in, update anything or let another device in.
- Figma keeps the plugin's key, your drafts and the window's size on this computer. The key is not encrypted there. `localixd devices list` shows the plugin, and `localixd devices revoke <id>` ends its access at once.

The whole of it is in [the privacy policy](https://localix.ai/code/figma-privacy).

---

[This page in the docs](https://localix.ai/code/docs/figma) · [How it is built](DEVELOPMENT.md) · [Changelog](https://github.com/localixai/localix-code/blob/main/CHANGELOG.md) · [MIT License](https://github.com/localixai/localix-code/blob/main/LICENSE)
