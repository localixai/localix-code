# Agents in the window

The agent in the app's chat works in the window through one tool, `window`: it opens what you would open and acts in it while you watch. What it does is its `action` (`open`, `interact`, `screenshot`, `list`, `close`…), and what it works on is the tab's `kind` (a page, a terminal, a file, the board). `list` says what is open beside the chat and ends with a version; asked again with that version, it says only what changed.

## How an agent reaches it

Nothing to set up: each chat session is given the window's tools as an MCP server of the app's, on your computer only (`127.0.0.1`), with a token of that chat's own. What the agent opens is its chat's: it lands beside the chat, in its session, and it sees nothing of another chat's or another project's. The token is forgotten when the chat's tab closes. An agent you start yourself in a terminal is a plain program there, and does not control the window.

## The guide

How to use the tool is one text, read a topic at a time with the tool's `guide` action: the overview and the topics, and `commands`, `pages`, `terminals`, `panes`, `board`, `files` and `person` (your comments, its asks, secrets) each give one. The tool's description is built from it, a short lead and a line a topic, so an agent's context holds little until it needs a topic. The text always matches the app's version.

## Steps

Several actions go in one call as `steps`, each an action or a short step written as words: `open localhost:3000`, `click e12`, `fill e4 ada@example.com`, `type t1 'npm test' --enter`, `wait Saved`. They run in order, each in the tab the step before used: `["open localhost:3000", "click \"Create account\"", "wait Welcome"]` opens a page, clicks a button by its name and checks what it shows, without reading the page first. The first step that fails or misses (a control gone, a name no control has, text that never showed) stops the rest. The answer is a line a step and the last step's tab once, so an agent reads less than it would in separate calls. The `commands` topic lists them all.

## Pages

An agent opens a page beside its terminal: a dev server, a file of the project served as a site, or any address. It reads the page as an outline in which each control has a ref, and clicks, fills and picks options by those refs or by a control's exact name, never by where they are on the screen; it waits for the text that says something worked.

A script it runs in the page returns a value, cheaper and surer than a picture; a screenshot is for how it looks. It can frame the page as a phone or a tablet, as [⇧⌘M](browser.md#sizes) does for you.

What the page told besides its content comes back with it: a dialog and how it was answered (a page's `confirm` and `prompt` get Cancel unless the agent said to accept), a toast that came and went, a field that refused what was typed. A field the page refused reads `[invalid: why]`.

## Terminals

An agent opens a terminal of the project for a program it must drive: a REPL, an installer's questions, another agent. It types into it and waits for the answer. In your shell the wait ends with the command and says its exit code; lines go as one paste to a program that takes pastes. A wait on a password prompt ends at once and says so.

## Beside a pane

An agent can open a terminal on the right of or under a pane of the project, in that pane's tab, or a page or a file among that tab's documents: the split is drawn, and your focus and the tab you look at stay as they are. It can zoom a tab on one of its panes and back, and it is told which tab each of its panes is in and what lies beside it. Dividers and the keys between panes stay yours.

## The board

An agent plans on the project's [board](board.md): it adds cards, takes one into Doing, hands it in to Review with a note of what it did and how it checked it, or blocks it with what it needs. Subagents each take a card of their own, so two never do the same thing, and only you accept.

## The Store

The [Store](store.md) is yours alone: an agent neither searches it nor installs from it.

## You and the agent

An agent can ask you, under the Event Center's bell, for what only you can do: sign in, a code from your phone, a decision. Your Done reaches it as your note.

What you send from the window, a comment pinned to an element or what you do on the board, reaches it with its next step.

A password it should type but not see is a [saved secret](configuration.md#secrets): it asks you to save it once, the app types the value, and it only ever sees the name.

## Projects

What an agent opens belongs to its chat, in the chat's project. It closes its tabs when it is done.
