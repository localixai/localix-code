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
  analytics, no telemetry, no remote code. The extension's pages reach no network address at all
  (`content_security_policy`: `connect-src` is not opened to any host).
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
| `tabGroups`            | Sorting the person's tabs into groups when they ask; the group "Localix" for tabs an agent opens for itself                                                                                       | Titles and addresses of the window's tabs, nothing inside them |
| `contextMenus`         | "Ask Localix Code about this page" and "about “<the selection>”" in the right-click menu                                                                                                          | The selection, when that item is chosen                        |
| `storage`              | The right-click's selection kept in the session's memory until the panel that opens for it reads it                                                                                               | That selection, for seconds, in memory                         |
| Host access, all sites | The page beside the chat can be read wherever the tab has gone since the panel opened, its picture taken (`captureVisibleTab` asks for every page), and its address and title seen as they change | The tab beside the chat, and tabs the agent opened             |

It does not ask for `tabs`, `debugger`, `history`, `cookies`, `webRequest`, `downloads`,
`clipboardRead`, `identity` or `userScripts`. Without `debugger` Chrome shows no bar that a tab is
being controlled, and the agent can do only what a person's click and typing can.

Host access is broad because the product works on any page the person opens it beside. A narrower
grant (`activeTab`, or sites asked for one by one) was weighed: `activeTab` ends when the tab
loads another site, which is exactly when the agent goes on working in it, so every step would ask
again.

## What the agent may do in Chrome

- In the tab the chat is beside: read it, act in it, load an address in it, take its picture.
- Open a second tab beside it (Chrome's split view where Chrome has it, else the next tab) and
  close it again.
- An agent with no chat beside (another Localix client on the computer) opens tabs of its own, in
  the group "Localix", and acts only in them.
- The person's other tabs: only their titles and addresses, and only to group, ungroup or close
  the ones the person asked about. Never read or act inside them. The tab the chat is beside is
  never closed by the agent.
- Only `http` and `https` addresses are loaded.
