# Configuration

The app needs no configuration to run. These are the few things it keeps, and the switches it has.

## Secrets

A password an agent should type but not see is saved once as a secret: the agent asks you to save it, names it in what it types, and the app types the value. What the agent reads back shows only the name, never the value.

Secrets are kept in `~/.config/llxcode/secrets/`, one file each, with mode 0600.

## Variables

| Variable | Meaning |
| --- | --- |
| `LLXCODE_HOME` | Where the app keeps its log, screenshots and comments. |
| `LLXCODE_NO_WINDOW` | Terminals only: the app runs with no window. |
| `LLXCODE_VERSION` | The release the install script takes. |

## Where things are kept

| Path | What |
| --- | --- |
| `~/.config/llxcode/settings.json` | Settings: the theme, the fonts, the shortcuts. |
| `~/.local/share/llxcode/llxcode.sqlite` | Projects, tabs, history, boards. |
| `~/.local/share/llxcode/catalog.sqlite` | The Store's index. |
| `.localix/board.json` in a project | The project's board, for git. |
