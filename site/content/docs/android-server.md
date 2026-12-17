# Your Android as a server

A phone can be a machine of its own: an Ubuntu system inside the app, with localixd, your agents and a terminal, and no root. This page covers setting it up, keeping it running and repairing it.

> [!TABS] Setup example
> #### Start
> Choose **On this phone**, select your agents and tap **Set up**. This example shows the installer downloading Ubuntu.
>
> [![Ubuntu downloading on the phone at step one of nine](../../public/shots/setup-0.webp)](../../public/shots/setup-0.webp)
> #### Keys
> After the system tools are installed, the app prepares the keys for this phone.
>
> [![The installer preparing settings and access at step five](../../public/shots/setup-4.webp)](../../public/shots/setup-4.webp)
> #### Retry
> If storage runs out, free the space shown and tap **Retry** to resume.
>
> [![Installation paused at Node.js with a request for 1.2 GB more space](../../public/shots/setup-stopped.webp)](../../public/shots/setup-stopped.webp)
> #### Ready
> Once the agent checks pass and the server starts, open a chat on the phone.
>
> [![All nine setup steps complete and the phone server ready](../../public/shots/setup-ready.webp)](../../public/shots/setup-ready.webp)

## Set it up

On the first screen choose On this phone, pick the agents to put in the server (Claude Code, Codex, Localix CLI, each with its download size) and press Set up. Each step shows as it runs, with Retry where one stopped. An install that stopped resumes from the last step it finished.

| Step | What it does |
| --- | --- |
| Ubuntu 24.04 | Ubuntu Base 24.04.5 for arm64, checked against its published SHA-256. |
| System tools | apt installs git, curl, less, CA certificates and libatomic1. |
| Node.js 26 | Node.js 26.14.0 for linux-arm64, its SHA-256 pinned. |
| localixd | localixd 0.11.0 for linux-arm64 from dl.localix.ai, its SHA-256 pinned. |
| Settings and access | The network's resolvers, the phone's trusted certificates and this app's device token. |
| The agents chosen | Each with the ACP adapter localixd runs it through. |
| Agents ready | localixd must be able to run every agent chosen, or the install stops and says which and why. |
| Start | localixd starts on a free loopback port of the phone. |

Programs run under proot, inside the app's private storage. Every download is cached once, and a second server copies the system the first one prepared.

## Sign an agent in

Sign an agent in from the model picker, or from its row in Settings › Agents. A sign-in that opens a page opens it in the phone's browser and comes back to the app. An agent's API key or token can also go in the server's Keys, which the app keeps outside the page's storage.

## Keep it running

While a server runs or installs, a notification with Stop keeps it alive in the background and with the screen off. Android may still stop the app, and a stopped server does not restart by itself. If an agent stops during long work, turn on Developer options › Disable child process restrictions (Android 14 and later). Keep few servers running at once, since Android stops apps that start many processes in the background.

## Manage it

Manage Machine… in the machine's menu opens the server's sheet:

- Start or Stop.
- Rename.
- Repair runs every step again and keeps your files.
- Remove deletes the server and its files, after asking, and says how much room it frees.
- Keys holds your agents' API keys and tokens.
- Versions shows what the server runs, with an update when one waits.

Servers take a newer localixd, system or agent while idle, unless Update servers automatically is off.

## Storage

Each server has its own Ubuntu in the app's private storage. Removing a server, or uninstalling the app, deletes the projects inside it, so keep work you care about in a Git remote.

## From other devices

Reaching the phone's server from another device is not finished yet: today only the phone itself works with it.
