# Projects and work sessions

A machine holds projects, and a project holds work sessions. A work session is a task's chat with the terminals, files and pages you open beside it.

```text
machine          where localixd runs: this Mac, a phone's server, another computer
└─ project       a folder on that machine
   └─ work session   a chat and its documents: files, diffs, terminals, pages, the board
```

## Projects

A project is a folder on one machine. Its work sessions, board, files and Git belong to it, and two copies of a repository on two machines are two projects.

Which project a path is in is localixd's to say: the nearest folder at or above it with `.git`, never above your home. Open Folder… (⌘O) opens a folder at that root. On the Mac it is macOS's own open panel; on another machine, a phone's server or in a browser it is the window's folder browser.

The recent list is localixd's, the same for every client of the machine. The crumbs at the top name the machine, the project and the chat; the project's step is a menu of the machine's projects, with Open Folder… and Close Project (⌃⌘W). Switch Project (⌃⌘P) opens the list.

An agent in another project never moves the window. Its events wait in the Event Center, each named by its project.

## Work sessions

The side lists the project's work sessions, with Files and Git beside them. New Work Session (⌥⌘N) starts one, and what you open in it before its first message goes with the chat that message starts. Search Sessions (⇧⌘A) searches them.

Sessions that an agent started elsewhere, in a terminal or another app, fold under one line at the foot of the list, such as "3 Other Sessions". One you open here stays with the rest.

Each session keeps its own documents: a row of tabs beside the chat, one in front. Going back to a session brings back its files and terminals. ⌘1…⌘9 show its tabs by their place, and Tab History (⌘Y) lists what it closed.

## What comes back

- A session's documents come back as it left them, from this device's storage.
- A terminal is localixd's and outlives the window. A session finds it again when it connects.
- The board is as localixd keeps it.
- A turn's changes are kept for the visit only.

## Split View

Split View (⇧⌘\\), a tab's menu, or a tab dragged onto a pane makes one tab of several panes. ⌘D and ⇧⌘D open a new terminal right of, or under, the pane in use. Drag a line between panes to resize it, double-click it to even them, and ⇧⌘↩ zooms the pane in use over the tab and back. [Shortcuts](shortcuts.md) lists every pane key.

## Several windows

On the Mac and in a browser, New Window (⌘N) opens another window with its own tabs and panes. Drag a tab past the edge of its window and it opens in a window of its own; let it go on another window's row and it moves there.

## The side

The side holds Sessions, Files and Git. Drag its edge to resize it, and Show or Hide the Sidebar (⌃⌘S) shuts it to a rail. Settings opens over the side and Back takes it off, with the panes as they were.
