# Connecting agents

Your coding agents run on a machine, through localixd, and work in a work session's chat. Localix Code has no model of its own and installs nothing into an agent: the agents are the ones you already use.

## Add and sign in

Settings › Agents lists the agents localixd can run on the machine in use, including Claude Code, Codex, Antigravity, GitHub Copilot, OpenCode and Localix CLI. Each row says how the agent stands (Not installed, Did not start) and offers its next step, such as Add or Sign In; Sign Out and Remove are in the row's ⋯ menu. Agents from the ACP registry install in one click without opening a terminal and stay current automatically as new registry versions ship; any other ACP agent can be added by the command that starts it.

Sign-in adapts to how each agent authenticates — opening a browser page, showing a one-time device code, taking an authorization callback URL or API key directly in the picker, or running the agent's interactive sign-in screen on the remote machine.

A new chat on a machine where no agent runs offers Add a Coding Agent… as the last row of its start list.

## Choose a model

The composer's model picker chooses the agent and the model for a new chat. Starred models are kept by localixd, so every client of the machine shows the same ones.

## What runs where

An agent runs on the machine whose localixd started it, with that machine's files, programs and credentials. When you work from another device, the agent still runs on the machine. [How devices sync](sync.md) says what stays on each side.

## The window's tools

Every chat is given [the window's tools](window-tool.md) as an MCP server, reached through localixd on the machine's loopback, under an address of that chat's own. An agent whose chat takes MCP servers sees what is open beside its chat and opens terminals and files there. Settings › General › Agent access turns this off for every chat.

An agent you start yourself in a terminal is a plain program there. The app puts nothing in a terminal's environment and writes nothing into an agent's settings or your home.

## What an agent tells you

The Event Center (⇧⌘E) lists what waits for you: a question, an approval, a card to review. An agent that reports its state to its terminal (through OSC 7501, which every terminal of the window reads) says there when it waits for you, and while it works its tab's icon carries a ring.

On the Mac, what waits also counts on the Dock's icon and, while you are in another app, comes as a silent macOS notice whose click shows its tab.
