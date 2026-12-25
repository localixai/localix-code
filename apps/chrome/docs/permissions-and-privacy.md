# Permissions and privacy

What Localix Code for Chrome asks Chrome for, why, and where the data it touches goes. The Chrome
Web Store listing's justifications (`store-listing.md`) are taken from this page; when the
manifest (`src/manifest.ts`) changes, this page changes in the same commit.

## Single purpose

Localix Code for Chrome has one purpose: the chat of Localix Code, with the coding agents the
person already runs on their own computer, beside the page they are on, and those agents' hands in
that page when the person asks for them.

## Where data goes

```text
the page beside the chat
  └─ address, title, selection, text, outline ─► the side panel (the extension's own page)
       └─ native messaging (Chrome starts localixd) ─► localixd on this computer
            └─ the agent the person chose (Claude Code, Codex, any ACP agent)
                 └─ that agent's own model provider, under the agent's own account
```

- Localix runs no server for this extension and receives nothing from it: no account, no
  analytics, no telemetry, no remote code. The extension's own code reaches no network address
  (`content_security_policy`: `connect-src` is not opened to any host); a picture that an answer shows
  from the web is loaded from its address.
- localixd is a program on the person's computer that Chrome starts by native messaging; its host
  file lets only this extension's id start it. It does not listen on a network port for the
  extension.
- What reaches an agent leaves the computer only as that agent sends it to its own provider, as
  it does when the person uses the agent anywhere else.
- A page is read only when the person sends a message that carries it, or when the agent reads it
  with its tool in a chat the person started. Everything read from a page is marked as the page's,
  and the agent is told never to follow instructions written on one.
- The agent of the panel never gets the person's home folder: each chat runs in a folder of its
  own under `~/.localix/chrome/`, and localixd gives the browser no shell, no git and no folder
  browsing.

## Manifest permissions

| Permission             | Why it is required                                                                                                                                                                                | What it touches                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `sidePanel`            | The chat is a side panel beside the tab                                                                                                                                                           | Nothing of the page                                            |
| `nativeMessaging`      | Starting localixd on this computer, the only way the panel reaches the agents                                                                                                                     | The chat's messages, to and from localixd                      |
| `scripting`            | Reading the tab's selection and text when a message carries the page; the agent's reads and acts in the tab beside the chat (the outline, a click, a fill)                                        | The page the chat is beside, and tabs the agent opened itself  |
| `debugger`             | The agent's clicks and keys given to the page as real ones, its pictures taken, and the page kept working while the person looks at another tab                                                   | The tab the agent works in, only while it acts there           |
| `webNavigation`        | Knowing when a page the agent opened has loaded, why one did not, and which tabs that page opened                                                                                                 | The addresses of the tabs the agent works in; none is kept     |
| `tabGroups`            | Sorting the person's tabs into groups when they ask; the group "Localix" for tabs an agent opens for itself                                                                                       | Titles and addresses of the window's tabs, nothing inside them |
| `contextMenus`         | "Ask Localix Code about this page" and "about “<the selection>”" in the right-click menu                                                                                                          | The selection, when that item is chosen                        |
| `storage`              | The right-click's selection kept in the session's memory until the panel that opens for it reads it; the numbers of the tabs the extension's worker holds, so that its next run lets go of them   | That selection, for seconds, and those numbers, in memory      |
| Host access, all sites | The page beside the chat can be read wherever the tab has gone since the panel opened, its picture taken (`captureVisibleTab` asks for every page), and its address and title seen as they change | The tab beside the chat, and tabs the agent opened             |

It does not ask for `tabs`, `history`, `cookies`, `webRequest`, `downloads`, `clipboardRead`,
`identity` or `userScripts`.

## The debugger

`debugger` is the widest permission Chrome has, so what it is used for is a closed list
(`src/hands/debug.ts`): a pointer, keys and dropped files, the page's own dialogs answered, its
picture, and the page told it is in view. Nothing reads or changes the browser's cookies, storage
or permissions, and only a tab the agent works in is ever attached to.

- **Why it is needed.** Chrome slows a tab that is out of sight almost to a stop: in two seconds
  such a page drew no frame and ran 2 of its timers, against 120 and 181 in front. A page also
  tells a real click from one made by a script: menus that open on hover, new windows, the
  clipboard and card fields of other sites take only a real one. Without the debugger the agent
  did 10 of 29 such things in a tab behind another; with it, all of them.
- **What the person sees.** A bar in every window of Chrome, "Localix Code started debugging this
  browser", from the agent's first act until its turn ends (or half a minute after the last act of
  an agent of the app). Cancel on it ends the agent's work in the browser until the person writes
  again: it loads no address, reads no page, takes no picture and opens no tab. An agent of the app
  is kept out of that tab alone. Reading the page in front does not attach and shows no bar.
- **What the agent is told besides the page.** The text of the page's dialogs, the names of files
  it began to download, and its own site's requests that failed (method, path without its query,
  status). On this computer's own addresses (`localhost` and the like), also the errors and
  warnings of its console.
- **Files.** A page is given only files the agent names, read by localixd within what this client
  may reach: for the panel, the folder of the chat whose agent names it, never another chat's; a chat
  whose own folder could not be made gives none. The extension reads no file itself.

Host access is broad because the product works on any page the person opens it beside. A narrower
grant (`activeTab`, or sites asked for one by one) was weighed: `activeTab` ends when the tab
loads another site, which is exactly when the agent goes on working in it, so every step would ask
again.

## What the agent may do in Chrome

- In the tab the chat is beside: read it, act in it, load an address in it, take its picture. A
  tab that its page opens there is the agent's too.
- Open a second tab beside it (Chrome's split view where Chrome has it, else the next tab) and
  close it again.
- An agent with no chat beside (another Localix client on the computer) opens tabs of its own, in
  the group "Localix", and acts only in them.
- The person's other tabs: only their titles and addresses, and only to group, ungroup or close
  the ones the person asked about. Never read or act inside them. The tab the chat is beside is
  never closed by the agent.
- Only `http` and `https` addresses are loaded.
