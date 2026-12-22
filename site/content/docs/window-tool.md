# What agents can do

The agent in a work session's chat works the window through one tool, `window`: it opens what you would open beside the chat and acts in it while you watch. In the app it opens terminals and files, and on the Mac web pages too.

## How an agent reaches it

Nothing to set up. Each chat is given the window's tool as an MCP server, through localixd on the machine's loopback, at an address of that chat's own. What the agent opens lands beside its chat, in its work session, and it sees nothing of another chat's tabs. An agent you start yourself in a terminal is a plain program there and does not control the window.

## Actions

| Action | What it does |
| --- | --- |
| `list` | What is open beside the chat, ending with a version. Asked again with that version, it says only what changed. |
| `open` | A file of the project by its path, at a line if asked, a terminal running a command in a folder, or on the Mac a web page by its address. |
| `interact` | Types into a terminal and waits for the text it expects, then gives back the screen. On a page it reads the page as an outline, finds a text, scrolls, clicks, fills in fields, picks options, presses keys and waits for text. |
| `screenshot` | A terminal as a picture with its screen as text, a file's text, or a picture of a page or one element of it. |
| `close` | Closes a tab the agent opened. |

## Terminals

An agent opens a terminal of the project for a program it must drive: a dev server, a test run, a REPL, another agent. It types into it and waits for the answer; localixd does the waiting, so nothing polls. What it reads back is marked as untrusted program output.

## Files

An agent opens a text file of the project, up to 2 MB, in a tab beside the chat, at the line it names. A file has one tab, shown again when it is opened again.

## Web pages

On the Mac an agent of a chat on that Mac opens a page as a tab of its own chat, loaded and worked in whether you look at that chat or not, and it never takes your focus. It acts through a small set of named reads and actions, never a script of its own, and a page cannot reach the app. When the page goes on to another address while the agent waits, a read is made again and an action says its outcome is unknown, so the agent checks before trying again. A picture of a page is at most 1440 pixels on its longest edge. The agents of a chat on another computer cannot open or work pages in the Mac's app.

## Turning it off

Settings › General › Agent access turns the tool off for every chat. Off, a chat is offered no tool, and a call from a chat that had it is refused with the reason. On again, they have it again.

## Other places

In VS Code the same tool lists the workspace (its folders, branch, uncommitted files and problems) and opens the editor's files and terminals ([VS Code](vscode.md)). In Chrome's side panel the agent works the page through the same tool ([Chrome](chrome.md#the-agent-in-the-page)). Web pages for the app's agents are covered in [Web pages in a work session](browser.md#chrome-for-agents).
