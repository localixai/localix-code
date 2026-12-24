# Chrome Web Store listing

The draft of the listing. Every claim in it is held to what the extension does today; when the
manifest or a behaviour changes, this page changes in the same commit. The justifications follow
`permissions-and-privacy.md`.

## Name

The store takes it from the manifest: Localix Code

## Short description

The store takes it from the manifest's `description` (132 characters at most): Your coding agents
beside every page: Claude Code, Codex or any ACP agent, through localixd.

## Detailed description

The field is plain text, so it is written here as it is pasted.

```text
Localix Code puts a chat with your coding agents beside the page you are on. They are the agents you already run on your computer: Claude Code, Codex, OpenCode or any agent that speaks the Agent Client Protocol.

ASK ABOUT THE PAGE
• The page you are on goes with your message: its address, title, text and what you selected. Remove it with one click to leave it out.
• Right-click a selection or a page and choose "Ask Localix Code about…".
• Open the chat with the toolbar button, Alt+L, or Command+Shift+L on a Mac.

LET THE AGENT WORK IN IT
• It clicks, fills in forms, picks options, drags, attaches a file from the chat's folder and takes screenshots, in the tab beside the chat, where you see every step.
• It goes on working when you switch to another tab.
• It can open a second page beside yours, and close it when it is done.
• Ask it to tidy your tabs: it groups, names and closes the ones you ask about, and sees only their titles and addresses.
• While the agent acts, Chrome shows a bar that says so. Press Cancel on it to stop the agent.

ON YOUR COMPUTER
• No Localix account, no analytics, and no Localix server in between. The extension talks only to localixd, a program on your own computer.
• What the agent reads goes to that agent's own provider, under your account with them, as it does when you use the agent anywhere else.
• Each chat starts in a folder of its own, not in your home folder.

WHAT YOU NEED
• macOS or Linux.
• localixd, free and open source. The panel shows the one command that installs it.
• A coding agent you are signed in to, such as Claude Code or Codex.

Source code and issues: https://github.com/localixai/localix-code
```

## Category

Developer Tools

## Language

English

## Single purpose

A chat with the coding agents the person already runs on their own computer, in the side panel beside
the page they are on, able to read that page and act in it when the person asks.

## Permission justifications

Each field of the dashboard takes 1,000 characters at most.

### sidePanel

The extension's single purpose is a chat beside the page: the chat is the side panel.

### nativeMessaging

The chat's agents run in localixd on the person's computer. Chrome starts localixd by native
messaging for the panel; this is the only way the extension reaches it, and localixd's host file
allows this extension's id alone.

### scripting

Reads the selection and text of the tab beside the chat when the person sends a message that
carries the page, and runs the agent's reads and acts (the page's outline, a click, a fill) in that
tab and in tabs the agent opened itself, in the extension's isolated world.

### debugger

Gives the agent's clicks, keys and dropped files to the page as real input, answers the page's own
dialogs for it, takes the page's picture and keeps the page working while the person looks at
another tab. Pages refuse input made by a script for menus on hover, new windows, the clipboard
and other sites' frames, and Chrome suspends a tab out of sight, so the agent's work the person
asked for would fail there. Only the tab the agent works in is attached, only while it acts, by a
closed list of commands; Chrome's bar shows it, and Cancel ends the agent's work.

### webNavigation

Tells when a page the agent opened has loaded, why one did not, and which tabs that page opened, so
the agent waits for the page instead of guessing. No address is kept or sent for anything else.

### tabGroups

Groups and names the person's tabs when they ask the agent to sort them, and keeps the tabs an
agent opens for itself together in a group named Localix. Only titles and addresses are seen.

### contextMenus

Adds "Ask Localix Code about this page" and "Ask Localix Code about “<the selection>”" to the
right-click menu. The selection is read only when the person chooses the item.

### storage

Keeps the right-click's selection in the session's memory until the side panel that opens for it
reads it, then removes it. Keeps there too the numbers of the tabs the agent holds, so that they are
let go if the extension restarts.

### Host access on all sites

The chat works beside any page the person opens it on, and the agent goes on working in that tab
as it loads other sites, which `activeTab` would end. Host access is also what Chrome requires to
take a tab's screenshot and to tell the extension a tab's address and title as they change.

## Remote code

No, I am not using remote code. Every script is in the package.

## Data disclosure

What is ticked under "What user data do you plan to collect", where handing data to a program on the
person's computer counts too, since their agent sends it on to its provider:

- **Website content**: the text, picture and controls of the page the agent works in.
- **Web history**: the addresses and titles of the page beside the chat and, when the person asks for
  their tabs to be sorted, of the open tabs. Chrome's history itself is never read.

Nothing else is ticked, and all three certifications are: not sold, not used for anything but the
single purpose, not used for credit. Localix receives none of it.

## Test instructions

The field takes 500 characters at most. No account of ours is needed.

```text
Needs macOS or Linux and a coding agent signed in (Claude Code or Codex).
1. In Terminal: curl -fsSL https://dl.localix.ai/install.sh | sh
2. Open any web page and press the toolbar button: the chat opens beside it.
3. Ask "Summarize this page", then on a page with a form: "Fill this in with made-up data, don't submit".
Chrome's debugging bar shows while the agent acts; Cancel stops it.
Without localixd the panel shows how to install it.
```

## Screenshots (1280×800) and promo tiles

In `store/`: a real Chrome window with the extension on a made-up shop's pages. The agent is a
stand-in that plays written answers, and what it does in the page are real calls of the extension's
tool.

1. `store/screenshots/01-fill-a-form.jpg`: the agent filled in the delivery details, applied a promo
   code and stopped before paying.
2. `store/screenshots/02-ask-about-the-page.jpg`: a question about a coffee, answered from its page.

Promo tiles: `store/promo/small-promo-tile-440x280.jpg` and
`store/promo/marquee-promo-tile-1400x560.jpg`, drawn from `store/promo/promo-source.html`
(`store/README.md`). The images hold no personal data. Look at each one before uploading.

## Support

- Homepage: `https://localix.ai/code/docs/chrome`
- Source and issues: `https://github.com/localixai/localix-code`
- Privacy policy: `https://localix.ai/code/chrome-privacy`
