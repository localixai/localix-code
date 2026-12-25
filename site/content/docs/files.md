# Files and Git

The project's files and Git are on the machine that holds the project. Every device reads and changes them through that machine's localixd, by the same rules.

> [!TABS] Walkthrough
> #### Open a file
> Open the cart file beside the conversation.
>
> [![The cart file and the agent’s test results in the Mac app](../../public/shots/window.webp)](../../public/shots/window.webp)
> #### Compare
> Select the edited file in Git to see the discount calculation that changed.
>
> [![The discount calculation highlighted in the cart diff](../../public/shots/git.webp)](../../public/shots/git.webp)

## Which machine holds the files

The crumbs name the machine first. The tree, the editor and Git show that machine's disk, wherever you are: a file you save from a phone or a browser is written on the machine. localixd reaches nothing outside the project's folder, never writes over a change another hand made, and a file you delete goes to the system's trash.

## The tree

Files in the side shows the project's tree, live as an agent or you change it. A folder is read when you open it, and localixd follows it while it is in sight (FSEvents on macOS, inotify on Linux), so a file created, renamed or deleted shows as it happens. The folders you left open stay open.

A double click or Return opens a file in a tab. Its menu offers Open as Text for an SVG, a terminal in a folder and its path to copy. The menu also makes a file or a folder, renames an entry (F2) and moves it to the Trash (⌘⌫), with the name written in the row itself.

Drag an entry onto another folder to move it, onto a terminal to type its path, or into the chat as context. On a phone, a long press lifts the row first.

## The editor

A file opens in a tab of the work session. It has syntax colours for the common languages, and ⌘S saves it with its line endings kept. A script with no extension is coloured by the program its first line names (`#!/bin/sh`, `#!/usr/bin/env python3`).

A Markdown file opens drawn as a document. ⇧⌘V, or the button in its corner, turns it to its text and back.

## Saving and conflicts

A file changed on disk is followed while you have not edited it. When both you and something else changed it, a save writes nothing and says so, so the other change is not lost.

Text you left unsaved stays as the file's draft when its tab closes, and comes back when you open it again on the same device.

## What opens how

| File | Opens as |
| --- | --- |
| Text, up to 2 MB | The editor. |
| A picture (SVG too), a film, a sound, a PDF | A view that shows or plays it. |
| Anything else (an archive, a program) | One line that says so. |

A film or a sound plays as it comes, from any place, on another device too. In a browser inside another app, which gives a page no way to do that, it is loaded whole first, up to 128 MB.

## Git

Git in the side lists the project's changes. Each opens its diff. A turn's changes show under the agent's answer in the chat, and open as one diff of what that turn did.
