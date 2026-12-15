# Connecting agents

Your coding agents work in the app's chat, through localixd, with nothing installed into them. The app has no model of its own: the agents are the ones you already run, and the one account is your Localix ID.

## The window's tools

Every chat session is given [the window's tools](window-tool.md) as an MCP server of the app's, on your computer only, with a token of that chat's own. Any agent whose chat takes MCP servers gets them: it sees what is open beside its chat, opens pages, terminals and files there, and works the project's board.

An agent you start yourself in a terminal of the window is a plain program there: the app puts nothing in a terminal's environment and writes nothing into an agent's settings or your home.

## What an agent tells you

An Event Center (⇧⌘E) tells you what waits for you. An agent that reports its state to its terminal (Claude Code 2.1.295 and later and Codex do, through OSC 7501, once the terminal answers that it reads it, which every terminal of the app's does) says there when it waits for you: an approval it needs ("approve Bash: npm test"), a question, a sign-in. That is one line on its terminal, named by the agent, gone as soon as it goes on; one that stopped on an error is a line among the programs that ended, and one that finished a turn is listed quietly, until you type in its terminal. While it is at work, its tab's icon carries a still ring in the side, with how far it has come when it says.

What waits also marks its tab with a dot and its words, counts on the Dock's icon, and, while you are in another app, comes as a silent macOS notice whose click shows the tab. A session that runs outside the window has no tab yet: its line's **Continue Here** continues it in a terminal of its project.
