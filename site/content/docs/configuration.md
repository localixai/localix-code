# Configuration

The app needs no configuration to run. These are the few things it keeps, and the switches it has.

## Variables

| Variable | Meaning |
| --- | --- |
| `LOCALIX_CODE_HOME` | Where the app keeps its log, screenshots and comments. |
| `LOCALIX_CODE_NO_WINDOW` | Terminals only: the app runs with no window. |
| `LOCALIX_CODE_VERSION` | The release the install script takes. |

## Where things are kept

| Path | What |
| --- | --- |
| `~/.config/localix-code/settings.json` | Settings: the theme, the fonts, the shortcuts. |
| localixd's settings | Resume agents and Finished commands, kept by localixd for every client of the machine. |
| `~/.local/share/localix-code/localix-code.sqlite` | Projects, tabs, history, boards. |
| `~/.local/share/localix-code/catalog.sqlite` | The Store's index. |
| `.localix/board.json` in a project | The project's board, for git. |
