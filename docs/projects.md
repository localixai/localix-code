# Projects: the scope of everything

A project is a folder on a machine. Everything the workspace holds belongs to exactly one: its
work sessions (each a chat and the documents beside it), its board, its files and its Git. The
window shows one project at a time (docs/windows.md); the others go on working out of sight.

## Identity

- A project is identified by its folder: an absolute, canonical path (links resolved), and across
  machines by `(machine, projectId)` (docs/client-architecture.md, Identity). Its name is the
  folder's name; two projects of the same name are told apart by their paths in the project's
  menu.
- Which project a path is in is localixd's to say, one rule for every client: the nearest folder
  at or above it with `.git`, never above the person's home, links followed, else the path
  itself (`projects/open` answers the root). A folder the person opens opens at that root.
- A session is of one project: the deepest of the recent list that holds its folder. A project
  opened inside another keeps its sessions out of the outer one's lists (`chat-project.ts`).
- **The recent list is localixd's**, one for every client of the machine (the page in a browser
  and in its shell, VS Code, Chrome): the page lists the daemon's projects in its order, pinned
  first, then the last opened first (`_ai.localix/projects/list`, heard again on
  `projects/changed`), and a pin or a forget is sent to the daemon, whose answer is the list that
  stays (`packages/core/src/projects.ts`). The folders the workspace shows are held open in
  localixd (`projects/open`, `close`), so the daemon keeps them warm.

## Hierarchy

```text
project ─┬─ work session        a chat and its documents: files, diffs, terminals, a turn's
         │                      changes (docs/windows.md); kept by the page (`docs-store.ts`)
         ├─ board               localixd's tasks of the folder, opened as a document (⇧⌘B)
         ├─ files               the side's tree, read through localixd
         └─ Git                 the side's changes, each opening its diff
```

- **Settings** belong to no project: a layer of the side (docs/windows.md, The side), the same
  whichever project is shown.

## The window

- **The crumbs** in the head (`packages/ui/src/workspace/crumbs.tsx`) name the machine, the
  project and the chat; the project's step is a menu of the machine's projects, with Open Folder…
  (⌘O) and Close Project where the host gives them. Switch Project (⌃⌘P) opens the palette on
  Projects.
- **Scope**: the side lists the shown project's sessions, files and Git; the row of tabs and its
  keys (⌘1…⌘9, History) are the session's. The Event Center shows every project's events, each
  named by its project.
- **An agent in another project** never moves the window: its events wait in the Event Center.
- **What is in front is of the project shown.** A document is a session's and a session is its
  project's, so nothing typed or pressed lands in a project out of sight.
- **Out of sight is not out of work.** A session's terminals run on in localixd, and a pane put
  by keeps its size, so nothing it holds is told a new one (`split-view.tsx`).
- **Close Project** (⌃⌘W) leaves the window with no project open, on the choice of a project
  (`project-choice.tsx`: the machine's recent projects and its folders); the project's sessions,
  documents and board stay as kept. The side stays: the recent projects over every project's
  chats, each under its project's name. A chat chosen there, from Chat History or from the
  palette opens its project with that chat in front (`chat-project.ts`, the chat in its address).

## Restore

- The place a window shows (its chat, Settings and its page) is its address (docs/windows.md,
  Addresses): a reload, a link, Back and Forward come back to it, on a phone as on a desktop. A
  window opened on a bare address opens on the chat it showed last (`kept-place.ts`).
- A session's documents come back as it left them, from the page's store (`docs-store.ts`); a
  turn's changes are kept for the visit alone.
- A terminal is localixd's and outlives the page: the session finds it in the daemon's list as
  the page connects again, and one gone from that list leaves the session.
- The board is as localixd keeps it.
