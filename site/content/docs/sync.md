# How devices sync

Your projects stay on the machine that runs them. Your devices connect to that machine and see the same work, and each device keeps its own layout.

```text
 Mac app ─┐
 browser ─┼── localixd on the machine ── agents, terminals, files, Git, board
 phone ───┘
```

## What lives where

| What | Where it lives |
| --- | --- |
| Agents, their installations and credentials | On the machine running them. |
| Chats, questions, messages waiting their turn, project history and the board | With localixd on that machine. Each device sees what its grant allows. |
| Running terminals | On the machine. They outlive the page that shows them, and their programs keep running while no device is connected. |
| Files and Git | On the machine's disk. Devices read and change them through localixd. |
| Starred models, commit message rules, finished-command notices | With localixd, the same for every client of the machine. |
| Open tabs, panes, unsaved drafts and the window's layout | In each app, window or browser's own storage. |
| Which devices reach a computer | Those signed in to its account, while its Remote Access is on; or the account's trust log, signed by your devices, on a computer set to admit by it. |

Chrome's side panel keeps its chats apart: each starts in a folder of its own, and its history shows only those chats ([Chrome](chrome.md)).

## Catching up

localixd holds the truth about sessions, work, terminals and questions. A device that connects again reads what it missed from localixd and draws it, so two devices on one machine show the same chat.

## Three questions

### Do my files get copied to every device?

No. Opening the same project from another device reaches the original machine. Two copies of a repository on two machines are two projects.

### What happens when I lose the connection?

Work already running on the machine goes on, and the messages waiting their turn go one after another. A device catches up when it connects again. A device on another network needs the relay to reach the machine, while a device on the machine itself connects to localixd directly. Agent providers and sign-in may still need the internet.

### What can Localix see?

The relay carries end-to-end encrypted traffic between your devices and your machines. It sees connection details (account and device ids, times, addresses and traffic volume) and stores the signed trust log. It cannot read a message. The agent you choose may send your code and prompts to its own provider. When the app's page fails, a short report without your chats or files goes to Sentry ([Error reports](security.md#error-reports)). [How the relay works](relay.md) has the full list.

## What needs an account

Working on the machine you sit at in VS Code, Chrome, Obsidian or Figma needs no account. The Mac app asks you to sign in at its first start, and Continue Without an Account opens it on that Mac alone. The Android app and the Web at code.localix.ai sign in to a Localix Account first. Reaching a machine from another device needs the account and the relay at code.localix.ai ([Connect another device](devices.md#what-works-today)).
