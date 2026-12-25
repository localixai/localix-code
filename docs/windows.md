# Windows, sessions and panes

What the person sees is one hierarchy, drawn the same on every host of the page by the shared
workspace (`packages/ui/src/workspace/`). This is its model, where each part of it is kept and how
it lays itself out, in the layers of `docs/client-architecture.md`.

## Hierarchy

```text
machine                          a localixd: the Mac's own, the account's
                                 computers (listed on their link or away, TERM-150)
└─ project                       a folder on it (docs/projects.md)
   └─ session                    a chat (optional until started) and what it has open beside it: a row of the side's Sessions
      ├─ chat                    the session's conversation, beside the documents
      └─ documents               files, diffs, terminals, a turn's changes, the board; one in front
         └─ tab of the row       a document alone, or a split: a tree of panes
            ├─ branch            side by side or one above the other; each child with its share
            └─ leaf → pane       one document, in use or not
```

In short: project → session → its documents. A window shows one workspace at a time: the
project the head's crumbs name (`crumbs.tsx`: the machine while the account has more than one,
the project on it, the chat in it), each step a menu of its siblings. A window is a browser's tab
or a window of the shell; each keeps its own tabs and panes apart by its name
(`apps/web/src/host/window-place.ts`).

## Sessions and their documents

A session holds an optional agent chat and what it has open beside it (`docs.ts`): files, diffs, terminals, a
turn's changes, the project's board, web pages and devices with a screen, each a document with a key of
its kind (`f:<path>`, `d:<path>`, `t:<id>`, `c:<id>`, `b:board`, `p:<id>`, `v:<id>`), and the one in front of them.

- **Each session keeps its own documents** (`docs-store.ts`, in the store the page gives: the
  browser's `localStorage`), so going back to a session brings back its files and its terminals.
  Deleting a session removes its persisted documents from memory and storage.
- **The new session** (`New Session`, `new-work.ts`) is a session too: a person may open
  terminals, pages or files in it without starting a chat first, switch away and return to it, and
  what it has open goes with the started session once its first message starts an agent chat. Its
  row heads Sessions while it is shown, and while another session is shown as long as it holds
  words or a document; an empty one is no row. What was kept and no longer reads is left out,
  never a failure; a store that refuses a write keeps the documents for this visit only.
- **Closing the document in front** brings the last left forward. The closed ones are kept to
  open again, the last closed first (⇧⌘T), at most 50 a session. A session's Tab History (⌘Y, a
  menu under the bar's ⋯, `tab-history.ts`) lists each document with what became of it, the newest
  first; a terminal's shell ends with its tab, so a closed terminal is no entry.
- **A turn's changes or an image in front at a reload** goes with the visit; the last document left
  comes forward, as when one is closed.
- **A terminal is localixd's.** One opened from the foot joins the session in front; one gone
  from localixd's list leaves the session with it (`front.ts`). It is drawn by localixd's screen
  through the page's store, fitted to its pane (`center.tsx`).
- **A turn's changes** the chat showed are kept for this visit, not across a reload
  (`compares.ts`): their texts come from the chat, not from the disk.
- **A web page** is the platform's own view laid over the pane (`web/`, `WebPages`: a WebKit view
  on the Mac, a WebView on Android; none in a browser or the editor, where a page's tab says so and
  opens it outside). It lives while some session has its tab and ends with the last one
  (`page-keeper.tsx`); its tab is named by its title once it comes, and the address it moves to is
  kept, so it opens there again. Over it: Back, Forward, Reload (Stop while loading), the address,
  Page Size, Find (the terminal's row, read from the top) and Comment on an Element, a mode that stays until Done (`web/use-comments.ts`; on a phone at the
  page's foot, `web/page-note.tsx`): each comment lives in the message's draft and is shown in the
  page by its number (`web/page-comments.ts`, the shell's `marks.js`), which puts
  one chip into the composer, the way a file is attached: the element as the page showed it and
  the person's note (`page-comment.tsx`). The page in front is offered as the message's context,
  and any open page is attached from `@` › Pages, as the same chip. Anything drawn over a page (a menu, a dialog) hides its view while it is up, and nothing of it
  shows before its first load comes. A thin line runs under the bar while it loads. A page that did
  not come leaves why, its address, Try Again and Open in Browser in the middle of its place
  (`page-failed.tsx`); an address of this device (`localhost`) opened beside another computer says
  whose it is. In a phone's sheet the head is the page's title over its site, which turns into the
  address once pressed (`page-head.tsx`), and the bar is at the foot, under the thumb: Back,
  Forward, Reload, Comment and a menu with the rest (`web-foot.tsx`). On the Mac the
  view is WebKit's own, laid over the slot beside the app's web view and apart from the app (no
  bridge, a data store of its own, the app's scripts in a world of their own); a page that asks
  for a window gets a page tab instead, but for a small one its script opens (a site's sign-in):
  that stands over the page in its own place, tied to it as the web ties them, and goes as it
  closes itself or by Back. While a page goes to another site, its address stays the one of the
  document drawn until the new one takes its place (`src-tauri/src/pages/seen.rs`). On Android a
  small window is named by the address it has loaded, `about:blank` before the first, never by one
  it was only sent to. A file is not kept here: it is offered to the person's own
  browser, in a row over the page that led to it or in the place of one that never came. What a page asks
  the person (`alert`, `confirm`, `prompt`, files, a name and password) is put by the system's own
  means, and a page out of sight on the Mac asks nothing. A page may be plain `http`, as in any
  browser, and a phone's head says so (`Not Encrypted`); the app's own page is held to loopback by
  its CSP (`apps/web/DEVELOPMENT.md`, This Mac).
- **A device** (`device/`, TERM-183) is one of the computer's virtual machines, emulators and
  simulators, its live screen drawn in the tab. Open Device… opens a tab on the start's own screen
  (`device-choice.tsx`): the devices, those that run first, a search over them from nine on, and under
  them the three that can be made here. The one chosen or made takes the tab (`deviceChosen`); a
  stopped one has Start. One being made is the window's to know and not the tab's
  (`device-making.ts`), and a tab of a device on its way up waits for that start, so it says why it
  did not come. The host
  gives the devices and each screen's canvas (`devices-port.ts`); the ui fits it in the pane, cuts an iPhone's picture
  to the corners of its glass (`screen-corner.ts`), says how
  many of the display's pixels it shows, and that nobody sees it when the tab or the window is out of
  sight, so the device then sends nothing (`screen-place.ts`). A screen is kept with its last picture
  while some session has its tab, and ends with the last one (`device-keeper.tsx`). The pointer, two
  fingers (Option holds the second opposite the first), the wheel, keys and pastes go to the device;
  Command's keys stay the window's (`screen-hands.ts`). Under it one row: the buttons the device's
  body has, and Stop Device. Closing the tab stops no device.
  Where the computer's localixd is an older one kept for its work, the tab offers its restart
  (`older-service.tsx`).
  **Devices**, the side's last view and a page of a phone's drawer (`devices-panel.tsx`, TERM-185), is the
  computer's list and not the project's: those that run first, a press opens a device's tab and starts
  it where it was stopped, Start or Stop and a "…" (Open in Split View, Delete…) stand on the row
  pointed at, + makes a new one. Each device has a tab of its own, as a file has, and one opened again
  is gone to. The list is told by localixd as any client changes it, and read again as the
  person comes back to the window; nothing asks on a period. An agent has the same devices by the
  `window` tool (Agents, below).
- **A link asks where it opens**, every time (`page/link-leave.tsx`): the ui's menu at the link,
  the address as a small line with Copy at its end, then Open in Localix Code (a page tab of the
  session in front, where the window shows pages) and Open in Browser; a mail link has Open. An
  address written with a host and no scheme (`//host/path`) is a web link too, shown whole. In the
  app a middle press asks the same; in a browser it opens the browser's own tab. The app's own
  WebView shows the app's page alone: the shell refuses any other navigation, the system menu's
  Open Link among them (`src-tauri/src/stays.rs`).
- **A file's unsaved text** stays its draft when its tab closes; opened again, the text comes back
  (`editor/drafts.ts`). It stays as well however many other projects and computers are opened in
  the window, for as long as the page lives (`apps/web/src/host/kept-files.ts`).
- **What the chat sits beside is told to it** (`tell-chat.ts`): the file in front and the lines
  selected in it as the `editor` signal, a terminal in front as the `sight` signal, named as its
  tab is. The composer offers what they name as the message's context.

The centre draws the documents as a row of tabs (`center-row.tsx`, `doc-tab.tsx`), one for each
document alone and one for each split, the one in front drawn below. The row never wraps or
narrows a tab: more than fit scroll sideways, an edge with more past it fades, and the tab in
front is kept in view. A tab drags along the row and drops before the tab it is over, or last
over the row's empty end; a file of the project dropped on the row opens there
(`doc-drag.tsx`). A tab's menu, on a right click (`tab-menu.tsx`), offers a terminal in its place,
the place in the Finder where the machine is this computer, Open in Split View or, on a split,
Move Pane to New Tab, then closing it, the others, or those to its right; an item it cannot do is
left out.

With nothing open, the middle of the pane offers a short column of what to start, each with its
chord (`empty-window.tsx`): New Session, New Terminal, Chat, Changes, and Open Folder… where
the host opens folders.

## The side

The side (`side.tsx`) shows the views of the project the crumbs name, and after them the computer's devices: **Sessions**,
**Files** (its tree) and **Git** (its changes, each opening its diff), with New Session beside them.
Every window holds it, a project open or not: with none, Sessions alone, the machine's recent
projects over every project's chats, each under its project's name, and a chat chosen there opens
its project with the chat in front (`chat-project.ts`); it folds into its rail as any side does.
The chosen view is the page's to keep (`layout-store.ts`). A session is renamed in its row by a
double click on it (`home/session-row.tsx`); its second line says what waits on the person, else
its agent and whether it is at work. **Search Sessions** (⇧⌘A) puts the keys in the sessions'
search. The list holds the chats localixd made for its clients, never a session started
with an agent's own command in a terminal (localixd's README).

The side is one frame whose content is a stack of layers (`side-stack.tsx`): at its root the
project's views, and over them a layer a part of the app pushes (Settings first), which draws its
head in the side's head (Back, with its title) and its page where the panes were. Back or Escape
takes it off and the panes are as they were: they are only hidden under it, so a chat, a terminal
and their scroll stay.

The side is 300 points wide until the person drags its edge, at least 248 and at most 480, or half
the workspace when that is less (`panes.ts`). Put away (its button, ⌃⌘S, or its edge pulled past
its least), it slides out to the left while the panes glide into its place (`side-frame.tsx`),
at once under Reduce Motion; shut, a narrow rail stands where it was (`shut-side.tsx`), with a
tile for the chat and for each open tab, and its edge pulled brings the side back.

A window whose machine cannot answer (its remote access off, offline, an older engine, this
device not let in yet) says so in each place that would wait on it, from the host's list of the
account's computers (`home/machine-wait.tsx`, docs/ui.md, Waiting): never a skeleton that waits
for nothing. A computer away is not dialled. While the page is shown the list is watched: one
request the relay holds until the account's computers change (`?wait=<revision>`), asked again
as each is answered, so a computer turned on again is noticed with no reload; hidden, nothing is
held, and the list is read again on the page's own events (the page shown, the network back, a
connection's end). The window connects once the computer is on.

An address that names no computer opens the one this device used last while it can be reached,
else one that is ready, and one that cannot be reached only when none is (then the one used
last, so the words are about the computer the person knows; `machine-location.ts`). A computer
the address names opens as it is. While the window's computer cannot answer and another is
ready, its waiting words offer that one by name (Use okak's MacBook Pro), the crumbs' own switch.

Before the account and the machine have answered, the window's first frame is its own frame at
its final geometry (`window-skeleton.tsx`): the bar naming the machine and project it last showed
(kept as the window is made, `kept-place.ts`), the side at the width it had, the panes and the
foot, each part that waits drawn as a skeleton (docs/ui.md, Waiting: structure first).

## The keyboard on panes

The Pane menu (a group of the shortcut table, `key-table.ts`: the menu bar's on the Mac and a
section of Settings) acts on the tab in front, from its pane in use (`pane-acts.ts`, `splits.ts`):

- ⌥⌘ and an arrow: the keys to the pane that way, by the geometry (`pane-geometry.ts`
  `neighbour`): of the panes whose edge meets the one in use on that side, the one alongside it
  most, then the one nearest its middle. Nothing wraps round the tab's edge. ⌥⌘] and ⌥⌘[: the
  next pane in the order they lie, and the one before, round, the zoom kept.
- ⌃⌘ and an arrow: the divider on that side of the pane in use moves a step that way (5 % of its
  branch, ⇧ 20 %); at the tab's edge on that side, the divider on its other side does, so the
  arrow's way is the way a divider goes.
- ⌃⌘=: every branch of the tab even by what its children hold.
- ⇧⌘↩ (Zoom Pane): the pane in use alone over the tab, and back. ⌥⌘ and an arrow and ⌃⌘ and an
  arrow draw the tab whole first and then act on it.
- Move Pane to New Tab (no key; the tab's menu too): the pane out of its split, into a tab of its
  own right after it, in front. Split View (⇧⌘\): a split tab gives up the pane in use, a zoomed
  one is drawn whole, and a tab alone takes the next tab of the row beside it.

An item that would do nothing is greyed in the menu bar (`menu-off.ts`): Split Right where the
pane in use is under two panes' least, Zoom Pane over a pane alone.

The workspace's keys are heard before a terminal or the editor under them
(`use-workspace-keys.ts`, in the capture phase), so a pane's keys are the same whatever it shows.

⌃⌘ and an arrow is free on macOS 26: the system keeps ⌃ and an arrow for Spaces and Mission
Control, and Fn ⌃ and an arrow for its tiling, never ⌃⌘. Off a Mac, ⌘ is Ctrl and ⌃ is Alt, so
the ⌃⌘ pairs stay two keys.

### A new pane

Split Right (⌘D) and Split Down (⇧⌘D) open a new terminal on that side of the pane in use, in its
tab, where it fits: the pane in use is at least two panes' least and the line between them. Where
it does not, the key does nothing and the menu greys the item: no error, since it is no failure.
With the chat in front or no document open, they open a terminal as New Terminal does.

## A tab's tree in the window

A split tab holds a tree of its documents (`pane-tree.ts`, `split-keys.ts`): a leaf is one pane,
named by its document's key; a branch lays its children side by side (`across`) or one above the
other, each with its share of the branch. A pane beside a split of the same way is one more child
of that branch, never a branch of its own, and no branch holds fewer than two children. A
document is in at most one split; one in none is a tab of its own.

It is laid out by its geometry (`pane-geometry.ts`): each pane its rectangle in the centre's room,
a line of 1 point between two, each pane at least 190 points and a tenth of its branch at the
least. A split is drawn by `split-view.tsx`: on each line a divider the person drags (the panes
follow it one to one), moves with the arrows (Shift farther), or makes its branch even with a
double click or Home. A press or the keys in a pane put it in use. Zoomed, or where the room is
too small for every pane's least (a phone, a narrow window), the pane in use is drawn alone over
the tab and the others are put by at their own size, so nothing they hold is told a new one.

Each pane of a split names its own document, asks localixd to show its terminal there sized to it
as it comes and lets it go as it leaves, so each pane has its own size, history and find
(`pane-body.tsx`).

### A tab carried over the panes

A tab carried over a pane lands on the side of that pane whose edge the pointer is nearest,
beside it in its tab, and the half it would take is marked while it is over it
(`pane-drop.tsx`). A tab over its own pane is not taken. The drag is the ui's one drag mechanism
(`packages/ui/src/drag/`).

## A narrow window

As the workspace narrows, each part gives way only when the next has reached its least
(`panes.ts`):

1. The side narrows to its least (248 points), then steps out of the way: the host's rail then
   opens it over the panes (`side-frame.tsx`).
2. The documents and the chat narrow to their leasts: the chat 320 points, the documents beside
   it 488 (a row of Settings on one line), each pane of a split 190.
3. Narrower still, the session's documents and its chat become **one pane with one row of
   tabs**, its documents first and the chat after them (`center.tsx`). The tab in use stays in
   sight. Widened 24 points past the width that merged them, so a live resize does not flicker
   across the line, the two stand side by side again.

The width is the workspace's, not the window's: a page fits the pane it is drawn in. A row of
Settings narrower than one line puts its control under its label at the row's width.

On a phone the workspace is one thing at a time (`phone-work.ts`): the chat fills the screen, a
document rises over it in the ui's one bottom sheet (`phone-sheet.tsx`), and the side is a drawer
from the left (`phone-drawer.tsx`).

A window of the Mac dragged under 640 points is this same phone, with the system's buttons over its
top and a trackpad for a finger (docs/ui.md, "The frame" and "Two fingers on a trackpad").

A phone unfolded, or held on its side, is the wide window under a finger, with nothing of it under
a notch or the home bar (`apps/catalog/tests/screen-edges.e2e.test.ts`). Turning from one to the
other keeps the person's place: the chat on the message read (`session/use-follow.ts`), a document
where it was read (`lib/kept-scroll.ts`, as a tab turned back to), a followed log at its newest line,
and Settings' page as it stands, its list alone moved into the side and back
(`apps/catalog/tests/fold.e2e.test.ts`).

- **The top line** (`title-line.tsx`) is 56 points (the bar's 38 beside a window's buttons) on the
  page's own ground with no edge: ☰, the session's name (with its agent's mark once started) over
  "project · computer", and at its end New Session's pencil (none on a new session) and, while the
  Event Center holds anything, its bell. It has no menu: the sessions' search, the terminals and
  Settings are the drawer's; the board is a wide window's; a file is found in its Files or by the
  composer's @. The palette's search over everything is a keyboard's, not offered on a phone.
  Settings and its sections take the screen under it, the line naming each with Back.
- **The drawer** opens on where the person is, as a switcher: the machine a small line over the
  project, the project its title, each with a chevron and its menu a sheet; no glyph, no path.
  Then Sessions, Files, Git, Devices and Tabs, a tab pressed chosen at once while the pages slide; at the
  foot New Session and a capsule of Search, Settings and the account.
- **A new chat** is the lab's mark alone and the composer under it: "Ask anything", the mode its
  glyph alone, the model, Send a round 40-point button; no tip over it.
- **Sheets** (a menu, a document) lie on the page's ground with 16-point corners over a black
  veil; a menu's rows are 52 points and none is lit until a key moves. A document's sheet takes
  all of the screen but a sliver.
- **The scale** is the token sheet's (`tokens.css`, the window's look under 40rem): body 16, a
  title 17, a heading 20, code 14, the dark ground true black. An editor's or a side panel's page
  keeps the editor's scale, however narrow.

## Several windows

New Window (⌘N) opens the page again in another window, and a tab is in one window at a time
(`tear-way.ts`):

- **Torn out.** A tab let go outside the window, where nothing of the page took it, opens in a
  window of its own with its session (`tear-out.ts`); the window it left closes it.
- **Carried into another window.** A tab let go on another open window's row moves there
  (`tab-carry.ts`): the window that takes it opens the document and tells the others on the one
  channel the page's windows share (a `BroadcastChannel` of the origin), and the window it came
  from closes it on that word alone.

On the Mac the last window's close button puts it away as Minimize does (`presence.rs`), so the app
stays open with its chats linked: only Quit ends it. Any other window closes.

Opening a window is the host's: a browser's new window, or on the Mac a window of the shell
(`apps/web/src-tauri/src/platform/macos/windows.rs`), which opens where it was last left
(`placement.rs`, `window.json` in the app's data) when enough of that is still on a screen, else a
step down and right of the window in front. The first window opens 1280 × 820 points and is never
made smaller than 360 × 480 (`tauri.macos.conf.json`).

## Addresses

What a window shows is one route (`WindowRoute`, `packages/contracts/src/window-route.ts`: one
type, one reader `readRoute`, one writer `writeRoute`), carried by the page's address in its
fragment, the same in a browser and in the app's web view:

```text
#/machines/<machine>/projects/<project>/chats/<chat>/settings/<section>/<machine | this>
```

Each part is optional, in that order: `#/machines/m1` is a machine at its last project,
`#/machines/m1/projects/p2/chats/s9` a chat in front, `…/settings` Settings on its list,
`…/settings/agents` a section, `…/settings/computers/m7` a computer's page in Computers and
`…/settings/computers/this` the page of the computer in use (an old `…/settings/machines/…` reads
as Computers and is written anew). On the Mac, `ai.localix.code://settings/remote` opens the
window there, on This Computer (TERM-150); on a phone the menu of the app's icon opens it by
`ai.localix.code://new` (a new session) and `ai.localix.code://window#/machines/…/chats/…`, the
address above (`apps/web` `app-links.ts`). A link shows a place and does nothing else, since any
page or app may open one. A project is named by the opaque key
the browser minted for it, never its folder, so no path of the person's is in an address; a key
another browser minted is dropped and the machine opens at its start (`machine-location.ts`).
The query keeps only what configures the window, not a place: its name (`?window=`), a tab
carried in (`?carry=`), the loopback port (`?localixd=`).

- **The address is the place.** At start the route is read from it; every move writes it
  (`packages/ui` `workspace/window-router.ts`): a step a person goes Back from (Settings opened,
  a machine's page in Machines, and narrow its list to a section) is an entry of its own, a
  change in place (another chat, another section beside the panes) is written over the entry.
  Back and Forward put the window where the entry names. Settings (`settings-at.ts`,
  `side-stack.tsx`) and Machines' pages read the route, nothing of the place kept beside it.
- **Another machine or project** in an entry is another window: the page loads it anew.
- **Going up** from a step (Settings' ‹, Escape) is the tab's own Back where this load of the page
  made the step; one from before a reload is written over instead, so Back never leaves the page
  by an entry it did not make. The phone's own layers (the drawer, a document's sheet, and every
  sheet or dialog of the ui opened over them, `phone-layers.ts`) are steps of `phone-back.ts`,
  which counts only the entries this load made: Back takes off the topmost first, as Escape
  does, and a sheet goes with the layer it was opened over.
- **A phone's map of places and its one way back** (owner, 2026-12-20). Every place is one of
  these, and Back (the ‹ in the top line, the system's key and gesture, a swipe) always leads to
  where the person came from, never somewhere new:

  | Place                                                                                      | Over                   | Back, and the swipe that is Back                                       |
  | ------------------------------------------------------------------------------------------ | ---------------------- | ---------------------------------------------------------------------- |
  | The chat                                                                                   | nothing (the root)     | the app goes behind the others; a swipe to the right opens the drawer  |
  | The drawer (Sessions, Files, Git, Devices, Tabs)                                           | the chat, slid aside   | the chat; a swipe to the left turns a page, past the last one shuts it |
  | A sheet (a file, a change, a terminal, a choice, where to work)                            | the chat or the drawer | what it was opened over; a swipe down                                  |
  | A sheet's own page (Open Folder, a computer's page)                                        | its sheet              | the sheet's page before it (its ‹)                                     |
  | Settings' list                                                                             | the chat               | the chat; a swipe to the right                                         |
  | A section opened from the list                                                             | the list               | the list; a swipe to the right uncovers it                             |
  | A section opened from elsewhere (Plan Usage from the chat's ring, Computers from the foot) | the chat               | the chat, straight; a swipe to the right uncovers it                   |
  | A section's own page (a computer's Log)                                                    | its section            | the section; a swipe gives way a quarter                               |
  | A menu or a dialog                                                                         | anything               | shuts; no swipe of its own                                             |

  A page lies over the chat (`phone.css`), the chat drawn under it, so a swipe or the system's
  gesture slides the page off what Back leads to, one to one under the finger
  (`lib/page-back.ts`, `workspace/use-page-swipe.ts`, `lib/back-follow.ts`); the drawer opens
  from the chat alone, never from a page. A step asked for from a sheet as it shuts (Plan Usage
  from the usage sheet, Settings from a menu) is taken once the sheet has given its own step back
  (`window-router.ts` `goTo`, `phone-back.ts` `afterBack`), so it never lands under the sheet's.

- **Outside input.** The fragment is read strictly: at most 640 characters, the known parts in
  their order, each id of letters, digits, `_` and `-`. Anything else is no place: the window
  opens where it would with none and the address is written anew. A section that does not exist
  is Settings' list; a chat the machine's whole list no longer holds gives way to a new chat,
  quietly, the address corrected.
- **No place named** (the app opened afresh, a new tab on the bare address): the window opens on
  the chat it showed last (`kept-place.ts`), Settings shut. An address in the old form
  (`?machine=…&project=…&chat=…`) is read once and written in the new one.
- **Hosts.** The Web in a browser and in its shell (the Mac's windows, Android) start the route
  from the page's address (`apps/web/src/host/window-route.ts`). The extensions' pages (VS Code,
  Chrome) have no address of their own and do not draw the window: their Settings goes through
  the same route held in memory.

## Agents

Each chat's agent is served the `window` tool of the window beside it
(`packages/runtime/src/window/daemon-window.ts`, the contract `packages/contracts/src/window-tool.ts`):
what it lists and opens are that session's tabs, the ones beside its chat, whether the
person looks at them or not (`docs-window.ts`). It offers files, terminals and devices. A terminal is one
of localixd's, opened in the chat's folder, typed into, waited on by the daemon (never polled)
and read as text; a file is shown in a tab and read through localixd. A device is opened by its name or
its system (`iphone`), started where it is stopped (`device-acts.ts`); its tab is the person's to touch, and
the agent works in the same device by the `twin` command, as the answer tells it. What an agent opens joins
that chat's tabs and comes in front of them; a diff or a turn's changes is the person's and is not
listed. With Settings › Agents › Agent access off, every call is refused, saying why.

The Mac app's web pages are worked by the agents of the Mac's own localixd alone. A window on
another computer of the account has the same pages for the person, and a page chip carries the
selection to its chat, but that computer's agents open, read and click nothing in them: they are
offered its files, its terminals and, where allowed, its Chrome (`MachineWindowDeps.hands`).
