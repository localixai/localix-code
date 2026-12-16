# Configuration and storage

Localix Code needs no configuration to run. This page lists the settings it has, the files it keeps and where each one lives.

## Settings

Settings (⌘,) is one page on every device. Most of it is kept in that device's own storage: the theme, fonts, shortcuts, Agent access and Chrome for agents. What localixd keeps applies to every client of the machine: Enter sends, what is open as context, finished-command notices, starred models and commit message rules.

## Variables

| Variable | Read by | Meaning |
| --- | --- | --- |
| `LOCALIX_CODE_VERSION` | The install script | The release to install, such as `0.10.0`. |
| `LOCALIX_CODE_LOCALIXD` | The Mac app | The localixd to use instead of the one it finds. |
| `LOCALIXD_HOME` | localixd | localixd's folder, `~/.localixd` when unset. |

## localixd's folder

`~/.localixd` holds what localixd keeps for the machine.

| File | What |
| --- | --- |
| `daemon.toml` | Where localixd listens and the relay it links to. |
| `access.toml` | What each device may do on this machine. |
| `harnesses.toml` | The agents you added. |
| `daemon.db` | Sessions, the board, starred models, projects and the settings clients keep. |
| `account.json` | The Localix Account this machine is signed in to. |
| `device.key`, `identity.key` | The machine's keys, readable only by you. |
| `trust/log.json` | The account's trust log as this machine holds it. |
| `daemon.sock` | The socket clients on this machine connect to. |
| `bin/` | The copies of localixd the Mac app and VS Code installed. |

An example `daemon.toml`:

```toml
[listen]
local = true                       # 127.0.0.1:7787 for pages on this computer

[relay]
url = "https://code.localix.ai/relay"
enabled = true
```

## On each device

| Place | What it keeps |
| --- | --- |
| Mac app | Settings, open tabs and drafts in its own storage; where each window was in `window.json` in the app's data. |
| Browser | Settings, open tabs and drafts in that browser's storage; its device keys in IndexedDB; the sign-in in a cookie of code.localix.ai, kept by Localix Code's session service. |
| Android | Servers in `files/s/<id>` of the app's private storage; account tokens sealed in `files/kept.json`. |
| VS Code | Its settings, under `localix.*`. |
| Chrome | Each side panel chat's folder under `~/.localix/chrome/`. |
