# Chrome Web Store listing

The draft of the listing. Every claim in it is held to what the extension does today; when the
manifest or a behaviour changes, this page changes in the same commit. The justifications follow
`permissions-and-privacy.md`.

## Name

Localix Code for Chrome

## Short description (132 characters at most)

The coding agents you already run (Claude Code, Codex, any ACP agent) in a chat beside the page,
with hands in it.

## Detailed description

Localix Code for Chrome puts the chat of Localix Code beside the page you are on. The agents are
the ones you already run on your computer through localixd: Claude Code, Codex, OpenCode or any
agent that speaks the Agent Client Protocol. The chats are the same ones the Localix Code app,
the VS Code extension and the phone show.

### The page as context

- The page you are on (its address, title, your selection and its text) is offered to the prompt,
  the way an editor offers its open file.
- Right-click a selection or a page: "Ask Localix Code about …" opens the chat with it in the
  draft.
- Alt+L opens the chat beside the tab in front.

### Hands in the page

- The agent reads the page as an outline of its controls, clicks, fills forms, picks options,
  waits for what it expects and takes a screenshot, in the tab the chat is beside, so you see
  every step and Back returns.
- A second page opens beside yours, side by side, when the agent needs one (Chrome's split view),
  and closes when it is done.
- Ask it to tidy your tabs: it groups, names, colours and closes the ones you asked about, seeing
  only their titles and addresses.
- No debugger permission, so no "being debugged" bar: the agent can do only what your clicks and
  typing can.

### On your computer, nothing in between

- No account, no Localix server, no analytics. The extension starts localixd on your computer by
  native messaging and talks to nothing else.
- What the agent sends goes to that agent's own provider, under its own account, as it would
  anywhere else.
- The chat's agent works in a folder of its own, never your home folder, with no shell or git.
- Everything read from a page is marked as the page's, and the agent is told never to follow
  instructions written on one.

It needs localixd, the free, open source daemon (`curl -fsSL https://dl.localix.ai/install.sh |
sh`); the panel shows how to install it the first time.

## Category

Developer Tools

## Language

English

## Permission justifications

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

### tabGroups

Groups and names the person's tabs when they ask the agent to sort them, and keeps the tabs an
agent opens for itself together in a group named Localix. Only titles and addresses are seen.

### contextMenus

Adds "Ask Localix Code about this page" and "Ask Localix Code about “<the selection>”" to the
right-click menu. The selection is read only when the person chooses the item.

### storage

Keeps the right-click's selection in the session's memory until the side panel that opens for it
reads it, then removes it.

### Host access on all sites

The chat works beside any page the person opens it on, and the agent goes on working in that tab
as it loads other sites, which `activeTab` would end. Host access is also what Chrome requires to
take a tab's screenshot and to tell the extension a tab's address and title as they change.

## Data disclosure

- Website content: processed, for the extension's single purpose, and sent only to localixd on the
  person's own computer.
- No personally identifiable information, health, financial, authentication, personal
  communications, location or web history is collected by Localix.
- Not sold, not used for advertising or credit, not transferred for anything but the single
  purpose.
- No remotely hosted code.

## Screenshots (1280×800) and promo tiles

In `store/`, taken from live runs of the agent (Sonnet 5.5, Low) on test pages with made-up data:

1. `store/screenshots/01-fill-a-form.jpg`: the agent filled in a booking form, picked the
   destination from its list and submitted it; the chat says what it entered.
2. `store/screenshots/02-ask-about-the-page.jpg`: a question about a page of cancellation rules,
   answered from the page, its exception for suites included.

Still to take for the first release: a second page side by side (split view), tabs grouped by
the agent, and the first run's install screen.

Promo tiles: `store/promo/small-promo-tile-440x280.jpg` and
`store/promo/marquee-promo-tile-1400x560.jpg`, drawn from `store/promo/promo-source.html`
(`store/README.md`). The images hold no personal data. Look at each one before uploading.

## Support

- Homepage: `https://code.localix.ai/chrome`
- Source and issues: `https://github.com/localixai/localix-code`
- Privacy policy: `https://code.localix.ai/chrome/privacy`
