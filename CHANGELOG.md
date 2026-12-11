# Changelog

## Unreleased

- A terminal in front of the web workspace is offered to the chat beside it, as the app and
  VS Code offer theirs: its chip names it as its tab does (a second `zsh` is `zsh 2`), and a
  message that carries it takes the terminal's screen, read from localixd. Before, a terminal
  chip in the web workspace went as a note that nothing was captured.

- The web workspace's Git shows a project of several repositories one at a time, as the app's
  does: a picker beside the branch names the repository shown and how many others have changes,
  and its status, the Files tree's marks and each file's diff come from the repository the file
  is in.
- A chat in the web workspace reaches the files around it: a path written in a reply is a link
  when the project holds it, and opens the file at its lines with its row shown in the Files
  tree; a chip shows its file, terminal, Git or page; Open Diff and Review All open a turn's
  changes as a tab. The file in front, and the lines selected in it, are offered to the chat as
  its context, as the app and VS Code offer their open file.
- Reopen Closed Tab (⇧⌘T, or the palette) opens the web workspace's last closed tab again; a
  terminal's tab, whose shell ended with it, is not kept.
- A file's tab in the web workspace carries the file's own icon, as its row in the Files tree
  does.
- The Git side shows no message field and Commit button while there is nothing to commit, in the
  app and the web workspace.

- The web workspace keeps everything in its own places, nothing over it: Chat history opens the
  side's chats with the keyboard in their search, Usage, Agents and localixd open as tabs beside
  the files, the Localix Account is at the right of the bar below, and the model picker rises
  over the composer at the chat's width.
- The web workspace's side and the chat beside the documents are resized by dragging their edge
  (or with the arrows when it has the focus; a double click sets it back), and the widths, the
  side's tab and whether it shows are kept between visits.
- A terminal in the web workspace and on the phone finds in its screen and history: ⌘F
  (Ctrl+Shift+F off a Mac, or Find in the phone's head) opens a row under the screen with Match
  Case and a count that follows the output; Return and ⌘G go back to older matches, the arrows
  step the way they point, and the matches are marked under the text.
- The web workspace opens more than one terminal: New Terminal (⌥⌘T, or the palette) adds a shell
  in the project as a tab of its own beside the others, and Show Terminal (⌃`) brings the first
  back.
- Localix Code for VS Code has the Localix Account at the foot of Chats, as the app's side has
  it: the person's picture (else their initial) and name, a menu headed by their email with
  Manage Account… and Sign Out; signed out, Sign In; while a sign-in waits, Signing In… with
  the page again and Cancel.
- The side's foot has the Localix Account: signed in, the person's picture (else their initial)
  and name, a press opening Manage Account… and Sign Out; signed out, Sign In, which opens the
  sign-in in the browser; while it waits, Signing In… with the page again and Cancel. A sign-in
  or sign-out made anywhere on the machine shows in every window.
- Localix Code for Chrome on Windows says that Windows is coming soon, in place of an install
  command that could not work there: localixd has no release for Windows yet.
- localixd's panel has the Localix Account: sign in through the browser or with a code, sign
  out, and the account's devices, each renamed or removed on its own page. A device asking to
  join comes up in a window over any screen, asking for the six digits it shows; Allow sends
  them to localixd, Deny turns it away. While this machine waits to be let in, its panel shows
  the code to type on a trusted one.
- The one dialog can ask for a code: its field drawn as a cell per digit, pasted or typed whole.
  A key pressed while a dialog is open no longer reaches the screen under it.
- The app no longer starts, marks or resumes coding agents in terminals: one typed into a
  terminal is a program like any other, and what it says of itself through its own hooks (at
  work, waiting, asking leave) still shows on its tab and in the Event Center. The agents of "+",
  the window with no tab and the search, their marks, Resume agents in Settings and the Event
  Center's Retry and Continue are gone. A card of the board runs in a chat, straight from ▶ or
  Run in a Chat in its menu. Agents are the chat's.
- localixd in the status bar opens localixd's panel in a session with no chat yet too: the chat
  it opens shows the panel, where before it came up on its own start.
- In a window with glass, the line over the chat's composer (a tip, a limit near) hides what
  scrolls under it, where before the chat's text showed through its words.
- Every terminal of the app is localixd's: the daemon runs its program and keeps its screen, so
  terminals are the same whether localixd runs on this Mac or another machine, and the app and
  the phone see the same ones. The app's own terminal is gone with the switch that chose between
  them (`LOCALIX_CODE_DAEMON_TERMINALS`): no PTY, no terminal engine linked in, no Zig to build
  it on Linux, and no `LOCALIX_CODE_RECORD`. What an agent waits for in a terminal is weighed by
  the daemon, the terminal a call comes from is the daemon's answer, and how many terminals may be
  open is its `daemon.toml`'s `[terminals]`. A terminal an agent opens runs in that agent's
  environment, sent to localixd with the open; one the person opens, in localixd's. The person
  at this Mac may open one unless `access.toml` lists `local` without `terminals.shell`.
- The phone has terminals: the drawer's Terminals page lists the server's terminals from every
  device, and one opens over the chat, sized to the phone, with the system keyboard (swipe typing
  and Paste included), a row of keys it lacks, scrolling back by a drag, pinch for the font, and
  a line while a program reads a password. A terminal goes on when the phone stops showing it;
  Close lets an ended one go. The list follows what each terminal's program says: its title, the
  program in front, the folder its shell is in, and whether it needs the person.
- The welcome is quieter everywhere: its first step is a title and one line, with no list under
  it; the sign-in step has no list of points either; each card of the places step names its place
  alone, its mark and its link on one line. Skip stands on the foot's own edge. On the phone the
  first screen's two places, the setup and the form use the shared button (48px on a touch
  screen) and keep the same 16px edges; the form keeps only the hints that help, and a cold start
  is black from the splash to the first screen, with no grey frame between.
- The welcome, the session list's "every folder" and the drop hint's "seen" are kept by
  localixd for every client, each under its own `page.` setting: the welcome seen in the app
  stays seen after a reinstall, and the list's choice follows the person from VS Code to the
  app and back. Neither the app's `settings.json` nor the extension's page keeps flags of its
  own any more, and a welcome waits for localixd's answer instead of showing on a guess. A
  welcome seen before this version is shown once more.
- The Store is gone: its tab, its keys (⇧⌘S) and its page. Localix Code installs nothing into
  an agent; an agent's plugins, skills and MCP servers are set up as its maker says. The index
  it kept (`~/.local/share/localix-code/catalog.sqlite` and `catalog/` beside it) is no longer
  read and may be deleted. The address of its page on the site goes to the docs.
- Every tab is a work session, with nothing kept for the tabs of before sessions: the app no
  longer reshapes them as it starts (a tab from then opens as a session as it is), and the
  window draws no tab as the old split of a terminal and its documents.
- VS Code reads the project through localixd too: files (an agent's edit shown as a diff, an
  undo, a link, a picked image, the `@` list's folders and search) and Git (the changes over
  the composer, a repository's changes, commits and branch as context, a commit message's
  diff). The extension reads no file of the project and asks the editor's git nothing; a path
  outside the workspace and the chats' folders is refused, and said. Needs localixd 0.8.0.
- Git is localixd's: the Git view, the status bar's branch, a diff tab and what a chat attaches
  of the changes or a commit are read through the daemon, and every operation (stage, unstage,
  discard, commit, a change block, branches, fetch, pull, push) is asked of it; the app runs no
  git of its own. A project folder inside a repository sees only its own paths, a repository
  inside the project is no change of the outer one, a discarded new file goes to the system's
  trash, and with no git on the machine the view says so. A change block is applied only where
  the page saw it; if the file moved meanwhile, the view reads it again. Needs localixd 0.8.0.
- Projects are localixd's, one list for every client: the folders opened in the app, VS Code
  and the phone show up in the same recent list everywhere, and a folder a window or a chat has
  open stays warm in the daemon, so the first search or `@` in it answers at once. The app's
  switcher lists localixd's projects and holds the one the window shows open there; the phone's
  projects sheet reads the same list; neither keeps one of its own. The app's recent projects
  from before are carried to localixd once, in their order. A folder opened inside a repository
  opens as that repository's project, by localixd's rule for every client (never a folder above
  the home folder). Chrome's own chats' folder is
  not one of them. Needs localixd 0.8.0.
- The file tree's changes are localixd's: a new file or folder, a rename, a move and Move to
  Trash go through the daemon, by the rules it keeps for every client (nothing outside the
  project, a name taken is refused, never written over). What a tab throws away, a change
  discarded in Git among them, goes to the system's trash through it too. With no localixd
  running the tree says so and changes nothing. Needs localixd 0.8.0.
- The file tree and the editor read the disk through localixd too: a folder's entries, a
  file's text and the news that either changed come from the daemon, and a save names the
  version it replaces, so a file another hand wrote in the meantime is never written over
  (the editor shows what is on disk and says so). A link in the tree opens as a folder when the
  daemon says it leads to one. With no localixd the tree is empty and a file does not open,
  saying why. What was left unsaved before this version opens as left over a file that has
  changed since, once.
- Phone: Skip for now opens the chat itself with no server, where the No server yet page was,
  and the two places agents can run (On this phone, On your computer) are offered right in it.

- The phone's haptics on Android are the system's own: a crisp tick for a choice, a toggle's
  click, confirm and reject, tuned by the phone's maker to its motor, where they were a dull hum
  of 40 to 60 milliseconds. They follow the phone's own touch-feedback setting too.

- A button is never a hue and never bold, in the app, VS Code, Chrome and the phone: the one
  primary of a screen (Next, Install, Retry) is the text's colour with the ground on it, as
  everywhere else, whatever colour an editor's theme gives its own buttons; every button is
  drawn at the weight of the text around it.
- Going into something from the chat has one head, the top line to itself: Back and where you
  stand ("Chat › explore", "localixd › Starred Models", "@ › Git"), the same control in each.
  The row of + , history and localixd gives way to it while it is open, so two bars never
  stack. A subagent's steps take the chat's full width again, and the phone's Back goes up a
  level from a subagent, then to the chat.

- A card of the board is context for a chat of its project: `@` › Board lists the cards, those
  being done first, and the chip goes with the agent reading the card as it is then (its
  column, note and history). The card open on the board is offered by itself when no file is
  in sight, as the open file is; else the session's terminal. A card's chip brings the board
  back.
- The chat's hosts say what the chat sits beside with one message (`sight`, a context chip):
  Chrome its tab, VS Code its terminal, the app the board's open card or the terminal. It
  replaces the `page` and `terminal` messages.
- localixd is managed in one place: the bar's localixd item opens the chat's localixd panel (in
  the session's chat, else a new one), as the chat's corner does; while the app installs or
  updates localixd, it opens Settings, which shows that. The chat's corner shows a server icon.
- The localixd panel: its groups sit on cards with taller rows, Back from Plan Usage, Agents,
  Log and the other pages returns to the panel instead of the chat, and the commit message
  rules are typed on the panel itself, kept as the field is left.
- The chat offers the session's terminal as context when no file or page is in sight, as it
  offers the open file (Chat: Offer What's Open as Context). A terminal attached to a message
  names its tab and how the agent goes on in it with the window tool.
- The window tool answers a terminal read with nothing typed and nothing to wait for at once
  (it waited 1.5 s), and says how to wait again (`wait_for`, `yield_ms`).
- The Event Center is where the app says its news and its work: an update being fetched shows
  in "In Progress" with a still hairline bar and its share, localixd being installed too; one
  that is ready is a row with Restart and What's New, one that failed says why with Try Again.
  The bell has three states: at rest, a still ring while work goes on, the dot when something
  is new. An update is no longer announced in a dialog.
- The bar of offers under the toolbar is gone. Localix Code for Chrome is offered over every
  chat's composer, the first time an agent's page finds it missing, until Chrome is reached.
- The composer says a tip when nothing else is said there: what the chat can do, and the
  commands the agent offers (Try types one in). It changes as a chat opens and with each
  message sent; × hides tips in that chat.
- VS Code: the status bar item is compact and quiet: an icon and the plan figure, no words and
  no coloured background; its text takes the warning or error colour when something needs you.

## 0.9.0

- Phone: an install cut short (the app closed while Ubuntu's packages unpacked) no longer fails
  for good. Every install, Retry, Repair and system update first finishes what was left half
  done, so apt's "dpkg was interrupted" is not shown again. After a failure the sheet says why
  once, under the step that stopped, with Retry as its one way on; the Start row that did the
  same is left out until it succeeds.
- Phone, first run: one question, "Where should your agents run?", with two large choices, On
  this phone and On your computer, and Skip for now. Skip opens a quiet page, No server yet,
  with one way back to the choice, and the app opens on it until a server is added.
- Phone, installing: the page says what it installs (a small Ubuntu inside the app, with Node.js
  and localixd, no root) and offers Skip for now; the install goes on and shows in the server's
  sheet. The progress line has no card under it, stays one line (a long installer line ends in an
  ellipsis), keeps the percentage's width, and opens the steps in a sheet, so nothing on the page
  moves. Its first moment reads as the first step under way, never Ready 0%.
- Phone, server sheet while installing: the head says Installing and the line alone counts.
- Where an answer comes after an action, it stands where nothing moves under a finger: the
  agents panel says what failed and what was said under the agents, not over them; the phone's
  form keeps its error and Connect together at the screen's foot. Setting up localixd and the
  agent being added read on one line in every client.
- The welcome's foot, with its marks and Back, Next and Start, keeps one width on every step;
  it used to widen with the step of the four places and move under the pointer.
- Resume agents and Finished commands (Settings, Terminal) are kept by localixd now
  (`desktop.resume-agents`, `desktop.command-notice`), not in the app's `settings.json`: a
  change in another client shows in Settings at once. The app reads them as it opens; while
  localixd cannot be reached, no agent is resumed (it waits for the next opening) and
  finished commands are told after 30 seconds. A choice made before is not carried over: both
  start at their defaults. A localixd too old to keep settings refuses a change, and Settings
  says to update it.

- One screen for localixd, the same in the app, VS Code, Chrome and the phone: the daemon's
  version and state with Restart, Logs and Settings, its agents, the models starred in any
  client, the chat's settings and the plans' usage. The app and Chrome open it from the chat's
  corner, VS Code from the chat's title menu, the phone from Settings.

- The chat's settings and the recent models are kept by localixd, as the starred models are:
  a change in one client shows in every other, at once. The app and the phone used the defaults
  until now.

- A localixd older than the app's contract is never left in use and never installed: the app
  knows the daemon of its SDK's version, counts an older copy as missing and installs that
  version, also while the latest release is older. The daemon speaks a window of protocol
  numbers, so a newer one serves the app too, and the app's release waits for its daemon's.

- The app's welcome fills the window, over the tabs and the strip, once, before anything else;
  Start, Skip or Escape lets the window go, and the next chats are not welcomed again. Linux
  keeps it in the chat.

- Chrome can start the localixd the app or VS Code installed: each install and update a client
  makes ends as localixd's own installer does, with `localixd browsers`, so Localix Code for
  Chrome finds the daemon. Its failure never stops the install and is only logged (a localixd
  older than that command does not know it).

- A chat whose localixd is older than the chat needs offers Install, which updates the copy the
  app keeps at once and links again. When the latest release is no newer, the chat says so in
  place of reinstalling the same version: "No localixd release speaks this client's protocol
  yet. Update localixd when one is out, or install the matching version by hand." VS Code does
  the same for its Install, where it used to reinstall the same release in a loop.

- A welcome, the same in every place Localix Code is (the app, VS Code, Chrome, the phone),
  shown once after the place first reaches localixd: what this place does, in its own words and
  picture, then the four places drawn side by side, this one marked "You’re here" and the others
  a link to get them. Skip, Escape and the arrow keys; one column on a side panel or a phone, the
  cards two by two in a wide place. It is the shared ui's (`packages/ui/src/welcome`); each host
  only names its product.

- Every first screen opens with its product's picture, the one the welcome draws: VS Code's and
  the app's while localixd is not installed, Chrome's panel and the phone's first run. Chrome and
  the phone no longer draw pictures of their own.

- The docs have a page for the phone (`/docs/phone`), and the landing a card and a still of it.
  The README, the landing and the docs link the Visual Studio Marketplace, Open VSX, the Chrome
  Web Store and Google Play.

- A project's page served for Chrome no longer fails with HTTP 405 the second time it opens:
  a connection Chrome opened ahead of the page and left unused is closed unanswered.

- The window has no browser of its own any more: web pages open in Chrome. An agent's page
  (`open` with kind `browser`, a `w…` tab, the pages in `list`) opens and is worked in the
  person's Chrome through Localix Code for Chrome, each call one call of its `window` tool
  carried by localixd (`_ai.localix/browser/call`). When Chrome is not reached the agent is told
  that Localix Code for Chrome is not connected, to install it from code.localix.ai/chrome, open
  Chrome and try again, and to tell the person; a localixd too old to carry the call is named
  too. The window says so once a run in its offer bar, "Agents use Chrome for web pages.", with
  Install Localix Code for Chrome. Gone with the built-in browser: page tabs, the address field
  and its suggestions, back, forward and reload, the page sizes, comments on a page and their
  turn, find in a page, New Page (⌘T), Open as Page in the tree's menu and Settings › Terminal ›
  Open links with its Open Link? question. A link Command-clicked in a terminal or in a chat's
  answer opens in Chrome, else the default browser; a file no tab takes (a picture, a PDF, a
  film) opens in the app the system opens it with. A page tab kept from before is skipped as the
  app opens.

- A chat opened again shows what the person attached as the chips they sent, in every place the
  chat is (the app, the editor, the phone, Chrome): an agent that keeps a prompt as text gives it
  back as `[@name](file://…)` links, bare context addresses and `<context ref>` blocks, and these
  are read back into the file, snippet, folder and context chips instead of being shown as text.

- Localix Code for Chrome, a first version in development (`apps/chrome`): the chat in Chrome's
  side panel beside the tab it was opened for, through localixd on this machine, with the page
  (its address, title, selection and text) offered as the prompt's context as a chip. It runs
  the phone's page client, now shared in `@localix-code/runtime`. Chrome starts localixd for it
  (native messaging): there is no port, token or setting, and it works only on this computer.
  New Chat and Chat History sit in the panel's corner. Each new chat starts in a folder of its own
  under `~/.localix/chrome`, the only folder localixd lets the browser reach, so an agent reading
  a page never gets the person's home. A page's chip, also in a sent message and a chat opened
  again, brings the page back: the tab that shows it, or a new tab at its address.
  The agent has hands in the browser: the panel serves it the `window` tool, kind `browser`, by
  MCP over ACP through localixd, with the language and order of the app's page tabs (an outline
  of refs, fill, select, click and keys in one call, only what changed after an action, up to 16
  steps at once, a screenshot). It acts in the tab the chat is beside, where an address it opens
  loads too, so the person sees each page with the chat next to it and Back returns; it never
  reads or acts inside the person's other tabs, and needs no debugger, so Chrome shows no bar.
  A second page it needs opens beside the chat's tab (`open` with `beside`), side by side in
  Chrome's split view where Chrome has it, else as the next tab, and `close` ends it.
  Asked to tidy the window, it lists the tabs' titles and addresses and puts them in tab groups,
  names, colours and folds them, takes them out, or closes the ones the person named; a new group
  with no colour asked takes one the window lacks, a group the person is on is never folded, and
  the chat's own tab is never closed. A screenshot of a window Chrome does not draw (covered or
  minimized) says so within 10 s. Alt+L opens the chat beside the tab in front, and the page's
  right-click menu has **Ask Localix Code about this page** and **about** the selection, which
  open the chat with them in the draft. It asks Chrome for no `tabs` permission.
  The extension's worker also serves the machine's browser (`_ai.localix/browser/serve`): the
  person's other clients on this computer, such as the app's agents, open pages in this Chrome,
  in tabs of their own gathered in a tab group named Localix. `apps/chrome/docs` holds the Chrome
  Web Store listing, the permissions and privacy page, and the release checklist.
  When localixd is not installed, or too old, the panel shows one screen with the one command to
  paste and how to open Terminal, and opens the chat by itself once localixd answers. Chrome 123
  or later.

- A terminal tab can show a terminal localixd runs instead of one of the app's own, behind a
  switch for development (`LOCALIX_CODE_DAEMON_TERMINALS=1`, off by default): one connection to
  the daemon's socket for every terminal shown, made again when the daemon restarts, its types
  generated from the daemon's schema. The pointer works in it as in the app's own: a program
  that reads the mouse gets it, else a drag, two clicks or three select (Option selects over
  such a program), and the wheel, focus, Select All, Copy, Find with its count and ⌘ on a link
  are this view's own, so another device watching the same terminal sees none of them. Its
  pixels are held to the app's own terminal's, a selection and a find's matches among them, and
  a benchmark measures a key to its frame on both.

- A narrow side or window no longer cuts a row of names: the Git view's repository and branch,
  the Files view's folder, the status bar's items, the offer bar's sentence, the search's
  scopes and the chat's Git chips scroll sideways instead, each name whole, an edge with more
  past it fading; the Git view's sync and More, and an offer's buttons, keep their place. The
  status bar's buttons fit its 24 points and show the keyboard's ring, which they lacked.
- The model picker's star is a control assistive tools see: VoiceOver can star a model and
  take its star away.

- A folder in the tree of files opens as a project of its own: Open as Project in its menu, as
  Open Folder… would open it, and the window goes to it.
- A model of another agent in a chat that has started: its agent's tab lists its models, under
  one line that says so, and picking one starts a new chat with it in the chat's folder, at
  once; the old chat stays as it was. Searching marks such a model "New chat".
- Starred models are the same in the app, the editor and the phone: localixd keeps them, and
  a star in one shows in all of them at once. The app's picker has Favourites now.

- A place gone to is shown, not only its page: the status bar's localixd opens Settings at
  localixd, Check for Updates at Updates, and a notice, the search or a chat that takes you to a
  tab, a file's line or its entry in the tree brings it to the middle and lights it for a
  moment in the text's colour.

- A narrow window: below the width at which a session's documents and its chat both keep
  their least (488 and 320 points), the two become one pane with one row of tabs, documents
  first; widened again, they stand side by side as before. The sidebar folds to its rail
  before either is squeezed, and the window narrows to 372 points. A row of Settings narrower
  than one line puts its control under its label instead of wrapping the label a word a line.

- The `@` list's path (`@ › Git › Commits`) scrolls sideways when it is wider than the list,
  never cut: the back arrow stays, an edge with more past it fades, and the last step is kept
  in sight.
- Localix Code for Android: one sign-in for every agent, in the model picker and under the
  agent's row in the agents panel, with no sheet of its own. A way that is the agent's own
  program (`claude /login`, `llx login`) runs on the phone's server and is drawn in place: the
  wait for the browser with the page to open again, a field for the code the page gave, its own
  lines folded under Details, and Cancel. Each way is a row tapped whole. Sign In in the line over
  the field opens the model picker on that agent.
- Localix Code for Android and VS Code: the model picker has every agent of the machine on its
  rail and does what each needs in place. One signed out shows its ways to sign in instead of an
  empty list, one being added its progress, one that cannot run its state (with Reinstall where
  the registry added it); its tab is greyed and its tooltip says why. The rail's last tab, Add,
  offers the phone's own agents and the ACP registry without leaving the picker.
- Localix Code for Android and VS Code: a sign-in can always be stopped. Cancel stops the agent's
  sign-in itself (its `auth/login` is cancelled through localixd), so closing the browser page no
  longer leaves Sign In locked until the agent gives up; stopping says nothing, a real failure
  (the browser not coming back) says why above the ways. While the browser is open the sign-in
  says so and opens the page again. An agent signing in no longer holds every other agent's
  buttons: one installs while another signs in.
- Localix Code for Android and VS Code: when localixd answers in a shape the client cannot read,
  the problem names no version ("This localixd is older than this client needs"), no longer
  "localixd unknown", and no surface calls itself an extension where it is not one.
- Localix Code for Android: buttons are drawn 36px tall again and answer a finger's 44px around
  them, so a row of buttons is light and still easy to tap.
- Localix Code for Android: Localix CLI shows its own mark on the first screen, as Claude Code and
  Codex do.
- Localix Code for Android: a server of the phone that stops shows its own screen with Start
  over the chat, no longer under the chat's "localixd keeps stopping"; once it runs again, from
  there, its sheet or by itself, the chat connects again with no Retry.
- Localix Code for Android and VS Code: one dialog asks before what cannot be taken back and for
  a new name (a title, a sentence, a field, Cancel and the act, red when it removes): removing or
  renaming a server or a chat, removing an agent, signing out of one. On the phone it sits over
  the sheet that asked, and the sheet does not move; Back is Cancel. A server renamed shows its
  new name at once, with no reload.
- Localix Code for Android: an agent that unpacks a zip archive (Antigravity) installs on a server
  of the phone. A server made from the phone's ready system kept links into that system's folder;
  the copy now takes them over, and System packages in a server's updates repairs a server made
  before.
- Localix Code for Android and VS Code: each agent that runs is asked whether it is signed in as
  the connection is ready and as it comes, so a server's sheet counts the agents signed in before
  the agents panel was ever opened.

- Localix Code for Android: a server of the phone is one connection in the list of servers. The
  setup and the list of servers both added the server just made, so it showed twice or more;
  copies kept before are taken as one. The servers take localixd 0.6.0 (sign-in by ACP for every
  agent), and the TypeScript workspace its SDK 0.6.0.
- Signing an agent in follows ACP for every agent: the agents panel offers the ways the agent
  names, several as one Sign In with a list to pick from; what the agent asks while it signs in
  (a page to open, a key to give) shows under its row and is answered there. A way that is a
  program of the agent's own runs where the host can show it: a terminal of the editor, a
  server of the phone. Localix Code for Android names no agent's sign-in command any more.
- Localix Code for Android: a server on the phone reads as running, and its chat opens, only once
  localixd can run every agent chosen for it. Claude Code and Codex are installed with the ACP
  adapters localixd runs them through, at the registry's version, instead of localixd installing
  those after it started; a new step, Agents ready, asks localixd for its list before each start
  that follows a change (a new server, a repair, an added agent, an update) and stops with which
  agent it cannot run and why.
- Localix Code for Android and VS Code: one line over the composer says what needs the person,
  with its recommended action: an agent not signed in is offered Sign In as soon as it is chosen
  (no error first), a failed reply or chat Retry, a plan limit near Details; one line that scrolls
  sideways. "/" says "No commands yet" where the agent has said none.
- Localix Code for Android: a first screen of its own: a phone drawn in one line whose rows (the
  agents) appear and write in turn, Set up on this phone at the thumb; each step has a way back,
  and Android's Back steps back. The first server is set up in that screen, its install in one
  line with its bar, and the chat opens once it runs. The agents show their own marks.
- Localix Code for Android: updates, from one manifest a release signs with its key (an OpenSSH
  Ed25519 signature, checked in the app). The app looks when it starts and when it comes back to
  the front, at most every six hours, or when asked; downloads its own newer APK (resumed,
  checked by size and SHA-256) and hands it to Android's installer, where the person confirms.
  The servers on the phone bring in a newer localixd (on trial: the old one comes back if the
  new one does not start), the system's packages and Node.js, and their agents, on their own
  when idle by default or on a tap; each remembers what it holds (`versions.json`). A raised
  `min` makes an update urgent. Settings shows the app's version with its update (Check, Update,
  Install, Retry, with the download's bar) and the switch for the servers; a server's sheet
  shows what it holds, what is newer (marked when it is an important fix, and when it waits for
  the chat to finish) with Update, and a localixd taken back with why.
- Localix Code for Android and VS Code: a chat no longer empties and fills again when localixd
  stops, restarts or a phone's server is stopped and started; the install of a phone's server
  reads as one line with its bar, every step a tap away; the registry's agents packed as zip
  archives install on a phone's server; no scroll bar on the phone.

- Localix Code for Android: one Agents page for a server (those on it with their sign-in, the
  agents this phone's server installs, the ACP registry, and adding one by its command), opened
  from the server's page, Settings and the model's picker; the model's settings as a chip of
  their own; a half sheet follows the finger as it rises; a sheet that waits for a sign-in stays
  open when the person comes back from the browser; Codex runs without its own sandbox on a
  phone's server, where it cannot start.

- The phone: Android's Back closes the newest open sheet first, one at a time, and with nothing
  left to close puts the app behind the others instead of closing it (its server keeps running).
  A chat whose server on this phone is stopped says so, with Start, instead of "Starting localixd".

- Localix Code for Android runs a server on the phone itself: "Set up on this phone" (or Add
  server, On this phone) installs Ubuntu 24.04 in the app's own storage under proot, then
  Node.js, localixd and the agents chosen (Claude Code, Codex, Localix CLI), each download
  checked against its pinned SHA-256, with each step's progress in a sheet that survives closing
  the app. The app starts it, keeps it alive with a notification that has Stop, and connects the
  chat to it over 127.0.0.1. Each server can be started, stopped, renamed, repaired (every step
  again, files kept) or removed (with the space it frees); agents can be added later. An agent
  signs in from its row: the address it asks for opens in the phone's browser, and a code it asks
  for is pasted in the sheet; an API key or token is the alternative. Settings lists the
  open-source programs the APK carries for this (PRoot, talloc, libandroid-shmem) with their
  licences and sources.

- Agents (the phone and VS Code): the registry no longer offers an agent already on the machine;
  one being added is among those on the machine at once, with its progress.

- Localix Code for phones (`apps/mobile`), a first sample for Android: the same chat as Localix
  Code for VS Code, on the shared core run in the app's page, connected to a localixd running on
  the phone through its loopback port (a device token traded for a ticket, then the WebSocket).
  The first launch asks for the port, the token and the folder new chats start in. Then: a drawer
  with the server and the project, Chats and Files as pages a swipe turns, search, Buy Us a Coffee
  and Settings at its foot; servers, projects (a folder walked on the server) and settings as
  sheets from the bottom; a top bar with the chat's title and its menu (rename, delete); the
  model picker, usage and agents as sheets that open to half the screen and rise to all of it;
  every link leaves the app through one question; a file that cannot be attached says why.
  Settings: the colour mode (light, dark or the system's, the bars around the page with it), the
  text's size and font, haptics (a choice, a message sent, a reply's start, its steps spaced out,
  its end, an agent's question), and About with the app's and the lab's places. A release build
  is about 7 MB; the launcher icon is the lab's bird on the macOS app's tile.

- The usage warning over the composer lies over the chat's foot: its coming and its closing no
  longer move the composer.

- A chat the host shows takes the place of a panel over it: New Chat, or a session a command
  opens, closes Chats, Usage or Agents instead of opening under them.

- The chat's Chats, Usage and Agents panels keep their back button and title on the tab's left
  edge, as the chat's own header does, with the list in the middle; Usage with no agent
  reporting says so in one quiet line in its middle.

- A chat's agent reads the window as it stands before its tabs: `list` starts with the
  project and its folder, the work session the chat is in, the branch and how many files are
  uncommitted, and what waits for the person; `since` says each again only when it changed.
  The tool's shared fields, actions and words are one contract with Localix Code for VS Code
  (`packages/contracts/src/window-tool.json`), which serves the same tool.

- A turn's changes open in the window: Open diff on a file the agent changed, and Review all, show
  a Changes tab beside the chat, each file under its path with what the turn added and took
  away, the unchanged runs folded, side by side or inline.

- A card on the board runs in a chat as well as in an agent's terminal: Run With, In a Chat
  opens a new chat beside the board in its work session, whose first message gives the card to
  its agent as worker `chat-c3`; the agent works the card through the window's tools.

- Settings has Agents, Agent access: on by default; off, no agent in a chat reaches the window
  (a new chat is given none of its tools, and an agent that has them is told it is off).
- The status bar shows the project's branch and changes from the first, the side's Git view
  open or not, and keeps them true after the view is closed; it counts a file staged and changed
  again once, as the chat's changes chip does, so the two always say the same.
- The chat's `@` list words and orders its rows as Localix Code for VS Code does: "Terminal:
  zsh", "Changes in shop", the commits with when each was made, the files found ranked by name.

- The branch and changes chips are over the chat's composer again, with the commits to push and
  pull beside the branch: the branch opens the menu of branches (a switch, or New Branch…), the
  changes the side's Git. The status bar keeps the branch too.

- The chat shows only what the app does: the "+" menu, a code block's actions, the start
  page's rows and the model list's favourites leave out what the app cannot do yet (attach a
  file, Fix, open in the editor, insert, star a model) instead of offering buttons that did
  nothing.
- Undo on a file the agent changed works in the chat: the file is put back through localixd,
  and only while it still holds what the agent wrote.

## 0.8.0

- Manage Agents adds an agent the ACP registry does not list, by its name and the command that
  starts it (`llx acp`, a path in quotes with its arguments): the command is split as a shell
  splits it, nothing of a shell run, and localixd keeps the agent in its `harnesses.toml`. One
  added so is removed as one added from the registry is. Needs localixd 0.5.0.
- The app's bundle identifier is `ai.localix.code` (a build of this tree: `ai.localix.code.dev`).
  macOS takes it for a new app: it asks again for the folders and devices it was allowed, and
  the pages' sign-ins and storage start empty. The disk image opens as "Localix Code", and the
  Homebrew cask, which no tap carried, is gone.
- A chat whose agent asks a question before it says the turn has started (a permission, a
  form) counts the turn's time from that question. It counted from the end of the last turn,
  so a turn begun after a pause read "Working 54m" from its first second.
- The agent in the app's chat controls the window: every chat session is given the window's
  tool as an MCP server of the app's, on 127.0.0.1, with a token of that chat's own, taken back
  when its tab closes. `window` opens pages, terminals and files there, acts in them and works
  the board. What the agent opens is its chat's and lands beside it; it cannot see or touch
  another chat's tabs or another project. What is open, with ten tabs, is answered in under a millisecond.
- The chat's agent has one tool, `window`: what it does is its `action` and what it works on
  the tab's `kind`. `list` says what is open beside the chat and ends with a version; asked
  again with `since` and that version, it says only what changed (32 bytes when nothing did).
  The Store is yours alone: an agent no longer searches it or asks to install from it.
- The window tool's guide shows its calls as the tool's arguments, and short steps as strings
  in a `steps` call.
- Localix Code has no command line. The program takes no argument and only you open it (the
  Finder, the Dock, Spotlight; on Linux its entry in your applications menu); nothing else
  starts it, and scripts only connect to the app that runs, through its API
  (`apps/desktop/scripts/api.mjs`). Its one name is now `localix-code`: the program, its
  folders (`~/.local/share/localix-code`, `~/.config/localix-code`), its variables
  (`LOCALIX_CODE_*`) and the Linux archive. What earlier versions kept under their own names is
  not carried over.
- A terminal of the app is a plain terminal: the app puts nothing of its own in it, no command
  on its `PATH`, no variables, no Claude Code plugin. What went with it: an agent in a terminal
  no longer controls the window; a terminal agent's permission requests are no longer answered
  in the Event Center; Claude Code's session id no longer comes from its hooks ("+" still gives
  it); a page's comments no longer reach an agent in a terminal as a turn. The agent in the
  app's chat controls the window instead, through MCP. A card run by an agent from the board
  starts it on a prompt that reads the card from `.localix/board.json`. Saved secrets
  (`{{secret:NAME}}`) are gone, with the masking of keys in answers.
- A thin status bar at the window's foot: the cup and Settings, the project's branch with what
  is to push and pull (it shows Git), the count of uncommitted changes (it opens Git Diff),
  localixd (its version, "Installing localixd …" while it installs or updates, a dot when an
  update failed; it opens Settings), the sessions at work or waiting on you (it shows the
  first), and Terminal. The cup and Settings
  moved there from the side's foot.
- Show Terminal (⌃`) brings the session's terminal in front, or opens one where it has none;
  Terminal in the status bar does the same in one click.
- The Create menu (+) offers Board, after New Page.
- The branch and changes chips over the chat's composer are gone: the status bar says the same
  for the whole window.
- One usage ring by Send in place of the ring and the plan chip: pointed at, it shows this chat
  (its context, last turn and totals, each a figure with a dim line under it, and Compact now);
  pressed, it opens the usage panel with every agent's plan. It draws no figure beside itself,
  and it no longer falls back to the plan's fullest window, so the composer's row no longer says
  the same weekly figure twice. A plan window is one quiet row: its share, a thin bar and when it
  resets.
- Near a plan limit, from 80% (was 90%), a line over the composer: a clock, "Approaching weekly
  usage limit" ("… reached" when full), the reset as "Resets Mon, Dec 7, 9:00 PM", Details, which
  opens the usage panel, and ×.
- A chat opened again starts at its last message and stays there while its history comes in;
  it used to stop somewhere above, as a late scroll event read as the person scrolling up.
- A new chat says "Starting the chat…", or why it did not start with a Retry, in its middle as
  every waiting place does, no longer in a corner over the composer.

- Usage shows Claude Code's and Codex's plan windows out of the box, kept across restarts
  (localixd 0.4.0).
- The app's chat draws each file with its kind's picture again (a Markdown file, a TypeScript one,
  `package.json`), the same the side's tree draws; since the shared chat it showed a plain outline.
- The agents panel and Usage show each agent's account as it says it (ACP `auth/status`): its plan
  and email, for every agent that runs, not only those that sign in from the chat. Opening Usage
  asks localixd for fresh figures.
- Usage names an agent that has not said its windows yet instead of drawing nothing.
- Popovers, the switcher, the board's inspector and the diff's bar stand on the window's glass
  instead of a grey of their own.
- A chain of tool calls unfolds its steps where it stands in the chat, and a second press folds
  them away; the Activity panel that opened over the chat is gone.
- "Starting the chat…" stands over the composer in its column, its text where the composer's
  starts, instead of at the chat's left edge in a wide window.
- A new chat in a window with no folder says to open one and opens it from its button, instead of
  a composer with no model or mode: a chat starts in a folder.
- On a machine with no agent that runs, a new chat offers the agents to add from the ACP registry
  in its place, instead of a refusal after the first prompt. Once an agent is added, the new chat
  takes its models without a reload.
- An agent that must be signed in first, and can be from the chat, says so with Sign In, which
  opens the agents panel where it signs in.
- When localixd is not installed, the chat says so in one line and offers Install; the folders
  it searched are in the log instead of on screen, and the chat no longer names Localix Code when
  another app shows it.

## 0.7.0

- Agents are added, removed and signed in from the chat, with no terminal: **Manage Agents** (the
  `+` under the agents in the model picker, or the command) lists the agents on this machine and
  the ACP registry's, each added with its button while the steps of installing it show; one added
  from the registry is removed with its own, and an agent that signs itself in does it with Sign
  In. Needs localixd 0.3.0.
- Every empty or waiting place in the chat stands in the middle: "Loading earlier messages" in a
  chat whose history is still being read (no longer at the top, and no longer beside "Ask anything
  to start"), "Starting localixd", and the chat list's "No chats yet" and "No chats match".
- A press on the usage ring by the send button opens Usage: every agent's plan usage over the
  chat; pointing at the ring still shows its card. The chat history holds the chats alone.
- The chat no longer shows through the chat history, a subagent's view or a step list on a window
  of glass: what they cover is put away while they are open.

## 0.6.0

- A turn the agent could not finish says why in the chat, in the agent's own words (not signed
  in, a model it cannot reach), instead of a bare "Ended: error".
- The model chip names the effort only when one is chosen: an effort left at the agent's default
  no longer reads "Default Default".
- A new chat's options (model, mode) are the folder's it starts in, when the window offers several
  folders.
- Built on the newest releases of everything it takes: the window's web views and windows (wry
  0.58, tao 0.38, and on Linux the GTK bindings they need), its database (rusqlite 0.43), and the
  chat's localixd SDK 0.2.1.
- The chat's package styles only its own elements (`@localix-code/ui/styles.css`): an app that
  embeds the chat keeps its own page's look. A host that gives the chat the whole page imports
  `@localix-code/ui/page.css` beside it, as the VS Code extension's page and this app's do.

- The rest of the window's controls lose their grey fill and take the composer's edge: the pills
  over the chat's composer, the board's new card field, its key hint and its pills, the editor's
  notice and find buttons. Settings' pop-ups are one width, so their column is straight; a
  session's waiting dot sits on its glyph, not over the row above; each session in the side is
  an option named with what it holds, for VoiceOver.

- What floats over the pages (the dialog, the search's list, the strip's menus, the Event Center,
  the address field's suggestions) stands on the window's own glass, laid under it natively with
  the same material and coat, so it is exactly the window's and the composer's tone instead of a
  grey card; the dialog's veil is faint and round the card alone.
- Dialogs, the search, the Event Center, menus and Settings share the chat composer's look: a
  control is framed, not filled, its edge darkening when pointed at, and only the act asked about
  keeps the accent. The dialog's mark is an outlined circle, its buttons' words stay on one line,
  and the search's highlight follows the pointer at once, scrolling the list only for the keys.
  The highlight sits on its row when the search opens; it stood 4 pt above it.
- The repository is laid out by app: the app (the crate, its pages' sources, the Claude Code
  plugin, packaging and its scripts) is in `apps/desktop`, beside the VS Code extension in
  `apps/vscode` and the TypeScript they share in `packages/`. A build from source is
  `cargo build --release && apps/desktop/scripts/bundle-macos.sh`; `install.sh` stays where it was.
- The chat is the one Localix Code for VS Code draws, in the window's colours and type: the same
  transcript, composer, questions, subagents and changes in both places, and a fix to one is a
  fix to both. The branch and changes pills stay over the composer, and the `@` list offers the
  uncommitted changes, the terminal, the newest commits and the project's files. New Chat and
  Chat History sit in the chat's top corner, a code block's Copy reaches the system's pasteboard,
  and ⌘F still finds in the conversation.
- The chat's field stands on the window's material with no fill, its edge darkening when pointed
  at and when typed in, as the chat's own field did before it was the shared one (it was grey).
- A long chat streams as fast at its fortieth answer as at its first: a streamed word no longer
  makes the whole conversation be checked again, so the work each word costs stays the same
  however long the chat grows (a quarter less in all over forty answers).
- A web link in a chat's answer opens as a terminal's link does: the window asks "Open Link?",
  in a tab beside the chat or in the default browser, unless Settings → Terminal → Open links
  chose one place.
- Code in the chat's answers is coloured again, as in the editor: 0.5.0 drew every fenced block in
  the text's one colour. The hues are the window's own pair for light and dark.
- A chat whose agent restarted and cannot open it again says so and to start a new chat, instead
  of "Not offered: session/resume is not offered" on every message sent, each with a Retry that
  could only fail again.

## 0.5.0

- ⌘F finds in the chat: the window's find row opens above it, every match in the conversation
  is lit and counted ("3 of 12"), Return and ⇧Return walk them, and the count follows an answer
  as it streams in. ⌘G and ⇧⌘G work there as over a terminal or a page.
- In the Git view, the commit message takes the side's whole width and the Commit button sits
  under it, one line each, instead of side by side with the field's words wrapping.
- The file a tab shows is picked in the Files view as the tab comes into view: the folders above
  it open (and stay open, as if you had opened them) and the tree scrolls to its row. A folder
  you shut stays shut until a file in it is shown again.

## 0.4.1

- A cup at the side's foot, beside Settings, opens the lab's tip page in your browser; so does
  Buy Us a Coffee in the app's menu, under Check for Updates….
- A question a subagent asks from its own session (Claude's subagents through localixd) waits in
  the chat for your answer (localixd 0.2.1 or later puts it there); it was turned down at once
  before, so the subagent stopped there.
- A subagent's report its own last message already says is shown once, not twice.

## 0.4.0

- A chat no longer fails, now and then, to start right after localixd was installed or updated:
  a localixd still "busy" (held open by a process started at the same moment) is started again
  for up to half a second.
- The chat speaks ACP v2 to localixd through `@localix-ai/localixd-sdk`: every message it gets is
  checked against localixd's own contract before the chat reads it, and what does not fit is
  left out rather than drawn wrong. A turn ends when localixd says the session is idle, with why
  it stopped; a turn that failed says so once, with a retry. A chat opened again is told from
  its start. A question localixd withdraws leaves the composer. An edit is drawn from its
  patch, or as the files it changed where the agent sent no patch, as before.
- The Store is in the Create menu (+) again, after New Page and Chat, with its keys (⇧⌘S); it
  had been left out when the window was rebuilt around work sessions.
- What runs in the background of a chat's session is a strip at the top of the composer: a
  subagent at work, a command the agent left running, a watch or another call that goes on, as
  localixd tells the session's state. A subagent done with its turn whose own command still runs
  stays there until the command ends (it no longer vanishes as its launching call returns). A
  line opens the subagent's work or the Activity of the command's steps; more than one fold into
  "3 in background". Each chat shows its own.
- A chat tab keeps its chat: after a reload or a restart it opens on the chat it showed, not on
  a new one of its own (a chat that was deleted meanwhile leaves the tab on a new one, quietly).
  A new chat is kept only once it has a message, and New Conversation on a chat not sent to yet
  only takes the field, so loading and restarting no longer piles up empty chats in the history.
- The chat's tool calls are drawn as what they are. In Activity every call that holds anything
  opens: a command shows what it was for, its line, what it printed and how it ended (with a
  localixd that tells terminals); a file the agent read is its code with its line numbers,
  coloured; an edit is its patch with each side's numbers. A chain of one call opens on it.
- Activity no longer breaks its column: a long command ends in an ellipsis instead of running
  past the window, and the trail at the top lines up with the steps under it. A row names its
  file once, and the pills over the composer start at its edge.

- A new work session (⌥⌘N, the sessions' +) is its chat alone: no terminal starts with it. A
  terminal joins it when one is asked for, on the chat's left.
- Settings opened in a work session with its chat on the right opens left of the chat, the chat
  staying where it was, instead of past it on the right.
- The chat's / and @ suggestions open up out of the composer's frame over the conversation, so
  the conversation no longer jumps as you type. A reply the agent writes on its own (after a
  background subagent comes back) settles when its turn ends instead of keeping its caret.
- The chat shows the subagents an agent runs (as localixd marks them): the call that launched
  one is a row with its name, what it was asked, its steps and whether it runs in the
  background; a click opens its own work in place of the chat, with a trail back (Escape). The
  ones still at work are lines at the top of the composer, until each says it is done. What a
  subagent did no longer mixes into the chat's own steps.
- A subagent at work can be stopped from its line in the composer or the top of its work, when
  it offers that: its work ends and the chat's turn goes on. Its own steps show in its work as
  they happen.
- Nothing in the chat turns any more: a step at work, Working, a subagent at work and the plan's
  step in hand say so by a band of light over their words, and a chain's summary rises word by
  word out of a blur as it settles.
- A chain of calls is one line in the chat; pressed, its steps open in place of the chat
  (Activity), with a trail back (Chat, Escape), each step opening to what it gave back there: no
  rails, no nested Details fold of arguments and raw output.
- A file in an answer lightens under the pointer and darkens as it is pressed, as every file chip
  in the chat does (in a tool's row, a diff's head, the composer's attachments).
- The bar's search field is the bar itself at rest: no line, no fill, its glass and words in the
  quiet ink, a grey fill only under the pointer; its frame shows when it opens.
- A chain of steps at work counts them (2/5); settled, it reads as one sentence (Read 4 files,
  ran 2 commands) and says how many failed. A new step's name comes in softly in the last one's
  place.
- A tool's row, a thought's and a chain's start at the text's own left with their mark, 24 pt
  high; the chevron comes last and shows while the row is pointed at or open. What a row opens
  hangs from one rail under the mark, without a step inward per level.
- The bar's search, open, and the chat's suggestions (/, @) sit on the window's own ground, one
  frame with their field, instead of a grey menu glass.
- The window's dialog, the chat's panels (model, mode, history) and its notices lie on the
  window's own ground with the composer's line, no longer a grey of their own.
- The chat's Send shows its arrow again: the chat's own reset of buttons had taken the window's
  colour from it (on the board and the Store's page too).
- A subagent's line in the composer stays inside it: its task is one line of plain words, cut
  short where it ends, and its Stop shows while the line is pointed at.
- Messages waiting in the chat's queue can be merged into one when there are two or more: the
  first row's Merge joins their words in order and their files, and they go out as one message.
- The bar's search is drawn as the chat's composer and its suggestions are: a field with no fill
  and a border that firms as you point and type, rows of 28 pt with what each is in the quiet ink.
  Moving along it is lighter: only the row that changes is drawn again.
- A tool's row names the file it worked on as a short chip, its folder and its name with the
  file's picture, that opens the file. A picture a tool gave (a screenshot, an image it read) is
  shown as a thumbnail instead of `[image]`; a click opens its file, or shows it larger in place.
- The window has no blue of its own any more: its accent is the text's colour, whatever accent
  macOS is set to. Send and the other primary buttons are dark on light and light on dark, and the
  row picked in a list (the search, the bar's menus, the chat's suggestions) is a grey fill.
- A file the chat names reads as the file, not as a link: a quiet chip with its picture, its name
  and its line, lighter under the pointer, that opens it on a click. A diff in a tool names its
  file the same way, with its folder after it, and a tool's places are such chips too.
- Search everything from the bar: ⌘P, or the field in its centre, takes what you type in place
  and lists under it, on the system's menu glass, the project's sessions, every command with its
  keys, the projects and the agents installed, by type and each with its picture, the best match
  first as the Top Hit. A row of scopes (All, Sessions, Commands, Projects, Agents) counts what
  each holds as you type; ↑ ↓ and Return pick, ⌥← ⌥→ change the scope, Escape clears and then
  closes. Before anything is typed it offers the project's sessions and the commands people start
  with.
- A build of this tree signed ad hoc (`scripts/bundle-macos.sh` without `LLXCODE_SIGN`) has its own
  bundle identifier, `io.github.rsaryev.localix-code.dev`, so running one no longer makes macOS
  forget what the released app was allowed (the Documents folder, asked again and again).

## 0.3.0

- Keep the chat's status line (an agent that could not start, localixd being installed) on one
  line that scrolls sideways instead of wrapping, so its Retry stays in its place.
- Show the project's branch and its uncommitted changes as two quiet pills over the chat's
  composer: the branch opens a menu to switch branches or start one, the changes (their count
  and the lines added and removed) open the side's Git view.
- Put the Git view's message field and Commit button on one row, the button at the field's end,
  so the view starts a row higher; the branch it commits on is the band's, right above.
- Drop the hairline under the side's first row (the sessions' search, the project's folder, the
  branch) and under the chat's corner (New Conversation, History): the list, the tree and the
  conversation start on the same ground under them, which reads quieter.
- Keep the side's tree of files where it was scrolled, and its pick, when a click opens a file
  and the window says for a moment that it shows no tree, when the Files view is hidden and shown
  again, and per project when the person goes to another project and back; before, it was thrown
  back to its top now and then.
- Keep what you left in each work session: coming back shows the document or terminal you had in
  sight there, in a session without a chat too, and an agent's document opened there meanwhile
  waits behind it; a project you go back to shows the tab its layout kept, after a restart too.
  Switching takes no copy of the window's layout any more (4 copies, 190 µs a switch on a busy
  window, before).

- Describe Localix Code as what it is now, the native workspace for many coding agents at once:
  work sessions across projects, each a chat with an agent beside its terminals, files, pages and
  board, switched in a keystroke. The README, the site, the package and `llxcode --help` say so.
- Offer an agent that did not go on after the app opened again in its own terminal: dim words
  beside the prompt ("Retry Claude Code", "Continue Claude Code"), a hand under the pointer,
  that a click takes as the Event Center's Retry or Continue would; they go as you type at the
  prompt, and a click on either takes both away.
- Show the repositories of a project folder that holds several (up to three folders down, past
  `node_modules`, `target` and hidden folders) in the Git view one at a time: the band names the
  one shown and its menu lists each with its branch and changed files. It shows the one picked
  (kept per project), else the one the session's terminal is in, else the first with changes,
  and the list follows a repository cloned, made or removed. A nested repository is no longer an
  untracked folder of the one around it, its Git's work no longer wakes that one, and a diff tab
  reads a file in the repository that holds it.

- Show the board inside the work session it is opened from, as a pane of its centre stack, not
  as a tab of the side's list: the side lists work sessions only. The project still has one board
  (its cards and `.localix/board.json` are as before); opening it from another session moves it
  there. ⇧⌘B with no session starts a new work session for it, and a card run from the board
  starts its worker in the board's session, out of focus.
- Make every tab a work session, so the side lists work sessions and nothing else. An agent
  started from the window (the empty window's marks, a session continued from the Event Center),
  a tab of a kind such as the Store, and a file the person opens join the session in sight, or
  start one where none is. What an agent outside the window opens goes into a session of its
  own, never into the one you look at, and a pane taken out of a split is a session of its own.
  The tabs a run before left (a terminal with its documents, documents alone) become work
  sessions as the app starts, laid out as they were. A document joining a session keeps the
  terminals you put side by side as they are, and its documents close with its last terminal
  only where it has no chat.
- Open Settings in the work session you are in, as a document of its centre stack (its values
  stay the whole app's); opened from another session, it moves there.
- Work out the side's rows once per drawing and copy the layout once per update, so switching
  between work sessions does less work per click.
- Give each card the work session it belongs to, and filter the board to the session it is shown
  in: a filter button in its bar (This Session Only) is on each time the board comes into a
  session, and off shows every card. A card the person adds, or an agent adds or takes from a
  terminal of a session, is of that session.
- Fix every card an agent added being told it was about tab `b1` (the call's own tab): a card's
  tab is now `about`.
- Show a chat's agents getting ready instead of "No agent could start": localixd sets up the
  ACP adapter of each agent on your `PATH` by itself (`_ai.localix/harnesses/preparing`), and the
  chat shows the step it is on ("Installing Codex 2.12.1 (2 of 3).") over a thin line in the text's
  colour, then starts by itself once an agent is ready (`harnesses/changed`). A step that failed
  is said once with Try Again, which asks localixd to check its agents again. A chat already
  under way is never interrupted by an agent being upgraded.
- Add a localixd section to Settings: the copy the chats use, its version, where it is from and
  its path (Show in Finder, Restart localixd), a program of your own chosen instead (Choose…,
  and back to the one found), and the agents localixd can run on this machine, each with what it
  needs when it cannot (Check Again).
- Add Chat to the title bar's Create menu: it reaches the session's chat, or starts its first,
  as ⇧⌘K does.
- Keep a terminal an agent opens from a work session's terminal in that session, out of focus,
  instead of a session of its own.
- Add "+" beside the sessions' search: a new work session, as ⌥⌘N. Name a work session by
  double-clicking its name in the list (Return keeps it, Escape puts it back, no words names it by
  its number again); the name is kept with the layout. A session's second line says what waits in
  any of its panes, else its agent and whether any pane is at work.
- Make the Event Center's buttons quiet push buttons whatever the event: Continue, Retry and
  Accept are no longer filled with the accent, and Clear All is in the text's colour.

## 0.2.0

- Rename the app from Localix Terminal to Localix Code: the app is `Localix Code.app` (bundle
  identifier `io.github.rsaryev.localix-code`), the command `llxcode` (no alias for `llxterm`), the
  variables `LLXCODE_*`, the Claude Code plugin and its MCP server `llxcode`, the repository
  `localixai/localix-code` and the site `code.localix.ai`. An app updated from Localix Terminal
  takes the new name on its first start and carries over the data folder, the database and the
  settings (`llxterm` to `llxcode`), stopping a Localix Terminal that still serves first; the
  releases carry bridge archives under the old names for the updaters of Localix Terminal and
  LLX Desk. Things kept in the old app's WebView storage (the chat's remembered models) start
  afresh, and macOS asks again for the permissions the old identifier held.
- Follow localixd 0.1.1's shared daemon: a copy in `~/.localixd/bin` is started through a link
  (`~/.localixd/bin/localixd`, or the installer's `~/.local/bin/localixd`), and an update points
  both at the new version, so the daemon steps down once no turn is in flight. A chat whose
  `localixd acp` ends on purpose (exit 0: an update, `localixd stop`) links again at once and
  opens the conversation it had; any other end says "localixd stopped unexpectedly." with
  Reconnect. A chat opening looks for a newer localixd, at most hourly and only when Settings →
  Updates makes updates for you.
- Give every tab that shows a file its file's picture: the documents' row hid the drawings the
  pictures come from, so a file's tab showed an empty place, and a diff tab had none.
- Line up every pane's second row: the side's first row (the sessions' search, the project's
  folder with its menu, the branch), the diff's header and the chat's actions are as tall as a
  page's toolbar, each closed by the same hairline, so one line runs across the window.
- Open a diff tab again after a restart with the file it showed, rather than an empty one.
- Attach the session's sources to a message as chips, as files are: the project's uncommitted
  changes ("Changes" and the folder), the session's terminal ("Terminal" and its title) and a
  commit (its short name and subject). Review N Changes now puts the Changes chip in the field
  with "Review these changes." and the caret after it, and sends nothing. The `@` list opens
  with a Context group (Changes, Terminal, Commits) over the files; Commits is a level of its
  own with crumbs back to `@`. What a source holds is read from the app as the message goes (a
  diff with the untracked files, `git show --stat --patch`, the terminal's last 300 lines of
  history and screen; each at most 200 KB, cut at a line with a note), never on the window's
  thread, and sent as an ACP `resource` at a `localix-context://` address that reads back into
  the same chip when a chat opens again. A source that cannot be read keeps the message from
  going and says why. A press on the Changes or a commit chip shows the side's Git view (the
  side opened first), on the Terminal chip brings the session's terminal in front.
- Start a new chat from a page of its own instead of "No Messages": the lab's mark, then only
  the rows that apply (Ask About the editor's file, Review N Changes, Add Context…, Commands,
  Chat History), each with its key, moved with ↑ ↓ and pressed with Return.
- Attach context to a message as chips over the field: files, folders, lines and pictures, each
  opening where it points. The editor's file or selection is a chip of its own, taken unless
  left out with its eye. The `@` list shows the files' and folders' pictures with the matched
  letters in bold, opens a folder in place with crumbs back up (Backspace goes up), and puts a
  file picked in as a chip instead of `@path` words. Files dropped anywhere over the chat
  become chips, under a line round the page while they are carried.
- Send a message's context as ACP blocks: a file as a link with its lines (`name:3-9`,
  `#L3-L9`), a folder as a link ending in `/`, a selection with its text as a resource, a
  picture inline. A sent message, and one read back when a chat opens, shows them as chips.
- Make paths in an answer open: inline code that reads as a path, a Markdown link to one and a
  bare path in the words, with their lines, become links (picture, name, line) once the app
  found them on disk, and only after the answer settled; a tool's locations too.
- Tell the chat what it shows beside its conversation: the file in sight in its session's
  centre with the lines selected in it (posted by the editor 150 ms after the selection stops
  changing), the project's uncommitted count from its Git, and the pictures of files. A path
  the chat names opens in an editor tab at its line and column, a folder in the Files view, and
  which of the paths an answer names are on the disk is answered off the window's thread; none
  of these asks ever reaches localixd. An entry of Files let go over the chat, and files from
  the Finder, are given to it by path.
- Rebuild the chat's composer around one row under the message: "+" (mention a file, use a
  command), the mode, the model with its reasoning, a tag for each setting that is on, the
  usage ring and Send. The row folds to a narrow pane without wrapping. The model, a tag or ⌘.
  opens the model's menu, the window's own: the agents, each opening its models, then the
  reasoning least to most and each setting, applied at once. The chat's history is the
  window's menu too, under the clock. The usage card adds the last turn and Compact Now, and is
  of the window's material.
- Remove the chat's status row under the composer and its Terminal button.
- Open the person's own shell in a terminal when the app was started without `SHELL` (the
  Finder, or `serve` under a bare environment): the shell their account names, never `sh`.
- Leave the Git view empty while its first read runs, and say "No Changes", "No Git
  Repository" or "Git Is Not Installed" as the side's other views do, centred.

- Install localixd when a chat opens and finds none: the latest release, checked against its
  signature and checksum, into `~/.localixd/bin`, with "Installing localixd 0.1.0…" in the chat
  meanwhile, and on a failure the reason, Retry and the terminal command. A localixd older than
  0.1.0 is passed over. The app's update check also keeps a localixd in `~/.localixd/bin` up to
  date, and Settings → Updates says which localixd the chats use.
- Work with Git from the sidebar: stage, unstage and discard files or folders, commit, amend,
  undo the last commit, switch and create branches, fetch, pull and push, with the branch's
  distance from its upstream, merge conflicts and Git's errors in plain words. The view follows
  the disk as it changes, and discarded untracked files go to the Trash.
- Stage, unstage or revert one change block from a file's comparison; picking a file whose
  comparison is open shows that tab.

- Queue messages typed while the agent works: they wait over the composer, can be edited,
  removed or sent now, and go in order as each turn ends; Stop pauses them. Send shows whether
  it sends, stops or queues, and Escape stops only an empty draft.
- Pick models from a searchable list with the agents as a column of marks, one line a model and
  the arrow keys; reasoning is a row of levels at the picker's foot, in order from least to most.
  Context in use is a ring that turns orange and red near the limit.
- Keep the chat smooth while it streams: one update a frame, long tool output cut at 200 lines
  with Show All, and file suggestions read after a pause in typing.
- Make the light window brighter and the dark one's secondary text firmer; every separator,
  status colour and comparison tint comes from one set of tokens with Increase Contrast values.

- End a chat's localixd as its tab closes, keep reading its output past bytes that are no text,
  and drop what an ended link still says. Sending to a localixd that reads nothing never holds
  the chat.
- Hold a coding agent's permission request only in the terminal its hook runs in, and keep a
  second request of the same terminal waiting when the person answers the first.
- Keep the person's splits when a terminal joins a tab made before work sessions, and keep a
  chat's tab its own when tabs of an earlier run are reshaped.

- Show Git comparisons as numbered lines with highlighted edits, side by side when space allows.

- Improve the contrast of labels, placeholders and field borders in both window themes.

- Distinguish folders from files in chat mentions and keep browsing after selecting a folder.
- Open changed files from the Git tree in a read-only diff, with the Files view's icons.

- Show failed replies once, inline with Retry. Keep configuration notices inside narrow panes.
- Align chat messages with the composer and let the window material show through the message tint.
- Unify chat menus and suggestions with the window palette, and fit long status and permission
  messages inside narrow chats.

- Group the agent mark, model and reasoning in the chat status row next to usage, leaving the
  composer for the message, permissions and Send.

### Added

- **A chat with your coding agents (⇧⌘K).** The right-hand panel of a work session
  talks to agents through localixd (`localixd acp`, from dl.localix.ai): the project's
  chats in a searchable list, newest first, a working one marked; the conversation with the agent's
  answers set as text (headings, lists, tables, code with Copy), its thinking, the tools it ran
  and the changes it made, each a quiet line that opens, its plan, and the tokens the session
  has used. What the agent asks to do is asked over the composer, and answered there. The
  session's model and mode are menus over the text; Return sends, Shift-Return makes a new
  line, Escape stops the turn. A new chat prepares a session so the model and mode are available
  before the first message.
  `LLXCODE_LOCALIXD` names another localixd.
- **The chat’s model picker groups models by agent.** Agent tabs scroll sideways above the model
  list. The current model is checked; its reasoning level has its own button. localixd runs on the
  login shell's `PATH` so it can find the same agents as the shell.
- **Work sessions keep related panes together.** The title bar and sidebar plus buttons open a
  separate session directly. The centre plus adds a terminal, page, or agent terminal to it.
  Terminals, files, and pages switch in the centre; chats have a separate tab row on the right.
  Switching work sessions restores focus, and closing a central tab leaves the others open.

### Fixed

- **Chat adapts as the window narrows.** The sidebar gives way to its rail, the divider
  preserves space for the composer, and the composer has no separate fill over the window.

- **One Create menu in the title bar.** New work sessions and content share one entry point.
  The chat uses one model and reasoning control, and the footer shows the active agent's
  reported plan windows and reset times.

- **New work sessions start with a shell and chat.** The chat footer shows reported
  usage and takes you back to the shell. The sidebar's Git tab reads the branch and lists
  changed entries without modifying the checkout.
- **Find and pin models across agents.** Recent models are remembered when the agent
  confirms a selection. Search and pinning do not switch agents or models.

- **The sidebar gives sessions, files, and Git their own views.** Git groups changes into
  collapsible folders. Switching views leaves the current
  workspace alone. Settings stays at the bottom, and Search Sessions opens that view directly.
- **Browsing models no longer switches agents.** The composer keeps its controls on one row,
  and the picker filters available models without modifying the conversation.
- **Chat keeps its controls in one corner.** The plus starts a conversation in place, the clock
  opens its history, and the title bar's Chat button returns to the pane already open.
- **Tool activity stays compact.** Expand a group to see its steps, then expand individual
  results, thoughts, or raw details. Long results scroll without taking over the conversation.
- **Terminals and files start directly below their tabs** next to a chat, without an empty
  toolbar row or a second separator.
- **Chat controls keep their state while the agent works.** Streaming replies preserve existing
  transcript elements and disclosures, history keeps the search while sessions are refreshed,
  and an answer from a disconnected link cannot replace the new session's state. Consecutive tool
  calls and thoughts share one expandable timeline, and plans show which steps are in progress.
- **Chat failures explain what happened.** When the agent supplies a reason, the transcript
  and a notice above the composer show it right away. Selecting an agent in a new chat loads
  its model list without another trip through the picker.
- **Editing a board card stays uninterrupted by agent updates.** The inspector keeps its draft
  and focus, and a drag or text composition gets the newest board state after it ends.

- **Coding agents report their state in the terminal again.** A program that asks which states
  the terminal reads (OSC 7501) and then for its device attributes in the same write takes the
  attributes' answer as the end of the answers; the terminal answered the attributes first, so
  Claude Code decided the terminal reads none and never said it was working, waiting for a
  permission or a question, or done. The status answer is now written in its place among the
  terminal's answers.
- **Files dropped on a terminal are typed as their paths.** A file dragged from the Finder, a
  screenshot's thumbnail or another app and let go over a terminal is pasted as its path, with
  what a shell would read otherwise (spaces, quotes, brackets) escaped by a backslash and a
  space after it; several files are one line. So an image dropped into a coding agent's prompt
  reaches the agent, as in other terminals. Text dragged from a page or an editor is pasted as
  it is. Before, a drop on a terminal did nothing.
- **The working ring keeps its size on the side's rail.** With the side shut, the ring that
  marks an agent at work grew to twice its size and crossed the rail's edge onto the terminal;
  it is 8 points on its tile's corner again, as on the open side.

- **A comment reaches the agent session that opened its page.** An agent that opened a page
  from another repository of its session (`cd` there, then `llxcode open`) filed the page under
  that repository, while its session listened as its own folder, so the comments sent on the
  page reached no one. A page now also belongs to the terminal that opened it, and its comments
  go to the session listening there. After Send, the toolbar says whether a listening session
  has them or they wait for the agent's next call.
- **Gemini CLI starts without a security warning.** The app no longer sets
  `GEMINI_CLI_SYSTEM_DEFAULTS_PATH`: Gemini CLI reads that file only when root owns it and its
  folders, so it skipped it and warned at every start. Gemini CLI finds `llxcode` on the `PATH`,
  as Codex does.
- **Claude Code plugin: `/clear`, `/resume` and `/branch` keep the project's tabs.** Only ending
  the session closes them, and the line above the prompt keeps showing the app after a clear.
  A session starts without running `git`, and stopping Claude with Esc takes back its line in
  the Event Center at once, not at the next turn.

### Added

- **Permission requests wait in the Event Center.** When Claude Code asks for a permission in a
  terminal of the app, the request is also a row of the Event Center with the tool, its
  description and its command, and Allow, Always (when Claude offers a rule) and Deny answer the
  agent. The terminal's own dialog stays open; answering there still works, and the row goes.
  The plugin hands the request to `llxcode hook permission`, which decides nothing outside a
  terminal of the app or when the app is not running.

## 0.1.9

### Added

- **A link ⌘-clicked in a terminal asks where it opens.** The window's dialog names the address
  and offers Open in Tab (Return), which opens it in a tab of the terminal's project as before,
  Open in Browser, which hands it to your default browser, and Cancel (Escape). Settings →
  Terminal → Open links chooses one place for every link instead: Ask Each Time (the default),
  In a Tab, or In Default Browser. Only http and https addresses are opened, as before; a link
  an agent opens with `llxterm open` still opens in a tab. The window's dialog can now offer a
  second act beside the one it asks about, and so can the system's alert that asks while the
  window is put away.
- **A program can ask a terminal its size and its name.** Asked its size, a terminal answers
  its grid in characters and, in pixels, its text area and one cell as the window draws them
  (`CSI 14 t`, `16 t`, `18 t`, `19 t`), and the terminal device carries the same pixel size, so
  a program that draws pictures in the terminal can fit them to its cells. The size is told
  again when only the cell changes, for a font size that keeps the grid or a screen of another
  scale. A terminal no window has drawn yet answers zero pixels. Asked its terminfo name
  (XTGETTCAP `TN`), it answers `xterm-256color`, the `TERM` its programs are given.

### Changed

- **A terminal's output reaches the screen with about half the work.** Each frame a terminal
  draws reads the rows that changed: a plain character is now read from the cell itself, and the
  library is asked only about a cell with a style, a ground of its own, or several codepoints.
  The terminal also looks for the start and end of a program's frame many bytes at a time.
- **Full-screen programs that draw in synchronized frames run about 5× faster.** Coding agents,
  editors and other programs that ask the terminal to hold each frame until it is finished no
  longer make it read the whole screen out at every frame: the frame's output waits until the
  program says it is done, the screen keeps showing the frame before (to you and to an agent
  reading it alike), and the new frame lands whole. A frame never finished still shows after a
  second, or at once as the terminal is resized. An answer to a question the program asks the
  terminal in the middle of such a frame comes as the frame ends, as in other terminals that
  hold frames.
- **The document view takes flowdown 0.9.0.** Code in a Markdown file is coloured by flowdown's own
  highlighter, a line at a time, so the preview script no longer carries highlight.js and is a
  quarter smaller (202 KB, was 275 KB). A long reply or a long code block draws faster, and an open
  code block draws what the finished one will.

### Fixed

- **An emoji made of several codepoints takes the two columns programs expect.** A joined emoji
  (👩‍💻) took one pair of columns for each of its parts and an emoji heart (❤️) one column, so the
  cursor in a coding agent's prompt stood further right than the agent drew it. Such characters
  are now measured as Unicode says, from the start and after a reset; a program that asks for
  the old widths still has them.
- **The cursor is drawn where it is after every move.** A cursor that a program only moved, with
  nothing written, stayed drawn where it had been until a row changed: a space typed at the end
  of a coding agent's prompt (the agent moves the cursor and draws nothing for a trailing
  space), the shell's Left and Right arrows, a second Backspace. The cursor now steps with each
  of them, and so does a cursor a program hides, shows or reshapes, a ground colour it sets
  (OSC 11) and a mode it turns on, all with no row written.
- **A block cursor shows the character it stands on** after it moved onto a row that did not
  change, where it was drawn as a solid block with the character hidden.
- **Control with Shift reaches the program.** Ctrl+Shift+Space (NUL), Ctrl+_ (readline's and
  Emacs's undo, typed as Control, Shift and minus), Ctrl+^ and Ctrl+? sent nothing; Ctrl+Shift with
  a letter sends the letter's control byte.
- **Keys reach a program that reads plain bytes as terminals send them.** Ctrl+[, Ctrl+I and
  Ctrl+M are Escape, Tab and Return again (they sent nothing; vi's Escape on Ctrl+[ works as it
  did), and Return, Tab and Escape with Control or Option, and Escape with Shift, are the keys
  themselves (Shift+Tab stays a back-tab, Shift+Return a line feed), where
  they came as `ESC[27;5;13~` and the like, which a shell prints. A program that asks for the
  keyboard protocol or turns on modifyOtherKeys is still told them apart, and the latter is told
  Control on every letter as it asked, where Ctrl+A came as a plain ^A.
- **A pasted Windows or web line is one Return.** Lines ending in CR LF were pasted as two
  Returns each, running an empty command after every line, when the program had not asked to
  be told of pastes.

## 0.1.8

### Added

- **Short commands, and several steps in one call.** Each action of the window tool is also a
  short command: `llxterm open URL`, `term`, `edit`, `goto`, `click`, `fill`, `select`, `press`,
  `type`, `wait`, `read`, `eval`, `size`, `ask`, `shot`, `show`, `close`, `list` (one table makes
  their JSON, `--help`, the guide's `commands` topic and every usage error). A lone `+` joins
  them into one call, and `llxterm do -` reads them a line each from stdin, for text with quotes
  in it; through MCP the same is `{"action": "steps", "steps": [...]}`, each step an action or a
  command's string. Every step is checked before the first runs; a step with no tab works in
  the tab of its kind the step before used; the first that fails or misses (a ref gone, text that
  never showed, a script that threw) stops the rest, and the command exits 1. The answer is a
  line a step and the last step's tab once, its changes told against what the agent last read.
  `llxterm open` with nothing or a folder still opens the app; anything else opens a page. The
  Claude Code skill may run each command, and nothing else of the app (not `quit`, not
  `secret`).
- **A control by its name.** `click`, `fill` and `select` take a control's exact name from the
  outline as well as its ref (`click "Create account"`), so a page not read yet is worked in one
  call; a name no control has, or several have, is said with the nearest names or their refs.
- **The guide through MCP.** The window tool's `guide` action prints a topic, for an agent with
  no shell.

- **A coding agent goes on in its tab after the app opens again.** A terminal that ran Claude
  Code, Codex, GitHub Copilot or OpenCode when the app quit (or crashed) opens again as your
  shell with its last screen, a dimmed line under it ("Resumed Claude Code session"), and the
  command that resumes that very session typed into the shell once its prompt is ready: the
  agent waits for you, and when it ends you are in your shell. Only the agent's own words of
  its command line are carried, through a list per agent: never a prompt, a run that prints
  and ends, a value that looks like a key, nor Codex's sandbox bypass (the line says it was not
  carried); the permission skip you chose (`--dangerously-skip-permissions`) is carried, and
  the line says "permissions skipped". The session is known from the command line, from the
  Claude Code plugin (which tells its terminal the session's id as it starts and after
  `/clear` or `/resume`), and from "+", which starts Claude Code and Copilot with a session id
  of their own. The command is typed only into the shell itself, with nothing running and at a
  prompt you have not typed at; a folder is carried by its form alone (the disk is never asked
  as the app starts), and nothing that does not print (a control such as ^U, a mark that turns
  text around) is carried or typed. A session that ends at once with an error is typed once
  more, then waits in the Event Center with Retry; one that ends well at once is let go of; an
  agent whose session is not known (Gemini CLI, Hermes, an agent typed without one), or whose
  shell was busy, waits there with Continue, which goes on with its folder's last. Your Retry
  or Continue types once the shell is in front with nothing running, also in a shell that
  marks no prompt (fish, tmux), and a double click types once; an agent you start in that
  terminal yourself takes the line away. A session is never resumed in two terminals, a
  board's worker never, a terminal you closed never. Settings → Terminal → Resume agents turns
  it off. Zsh and bash now also say when
  their prompt is ready (OSC 133 A).

- **Zoom a pane.** Zoom Pane (⇧⌘↩, in the Pane menu; greyed over a pane alone in its tab)
  draws the pane in use alone over its tab's part; the other panes are put by and keep
  running, as a tab out of sight does. The side lists the tab as one row, and the row and the
  bar's crumb carry a quiet mark of how many panes are hidden, named for VoiceOver. ⇧⌘↩ again,
  a new split (⌘D too), a pane closed or taken out, a divider moved, the tab made even or a
  way to another pane (⌥⌘ and an arrow) draws the tab whole again; ⌥⌘] and ⌥⌘[ take the zoom to
  the next pane, as showing another pane of the tab does.

- **An agent opens beside a pane.** The window tool's `open` takes `beside` (a tab of the
  project) and `side` (`right`, the default, or `down`): a terminal goes on that side of it in
  its tab, a page or a file among that tab's documents, and the person's focus and the tab
  they look at stay as they are; a side with no room left is refused with what to do instead.
  `show` takes `zoom` (true or false). `list` says of each pane which tab it is in, the pane a
  zoomed tab shows, and what lies on each side of it (`t1 (terminal) in tab 1, t2 below it:
  …`). An agent moves no divider and no keys between panes.

- **New panes beside the one in use, and the keyboard on panes.** Split Right (⌘D) and Split
  Down (⇧⌘D) open a terminal beside the pane in use, in the folder its shell is in (beside a
  page or a file, the project's), and it takes the keys; "+" → Split Right with… or Split Down
  with… starts an agent there. A split that would leave a pane under its least is greyed in the
  menu. A new Pane menu, and a Pane section in Settings, hold the keys: ⌥⌘ and an arrow moves
  the keys to the pane that way (a tie goes to the pane used last), ⌥⌘] and ⌥⌘[ to the next and
  the one before, ⌃⌘ and an arrow moves the nearest divider that way (⇧ for a longer step),
  ⌃⌘= makes every branch of the tab even by the panes it holds, and Move Pane to New Tab puts
  the pane in use in a tab of its own. ⌘W in a tab of several panes closes the pane in use, and
  the pane used last (else the neighbour that takes its room) takes the keys. A tab dragged
  onto the pages goes beside the pane under it, on the left or the right by the half of the
  pane you hold it over, above or below near the pane's upper or lower edge. A terminal's folder is kept as it closes and as the app quits, so it opens again
  where its shell was.

- **A split tab of more than two panes.** The window draws a tab's whole tree of panes as the
  layout keeps it, side by side and one above the other, each pane in its place, and lists
  them in the side as one row. Every line between two panes is dragged to resize, across or up
  and down (the arrows along it, Shift for more; a double-click or Home evens its panes), and
  each pane keeps at least 190 points while there is room. A click in a pane makes it the one
  in use, and the layout keeps it as the tab's focus. A tab let go of over the pages goes
  beside the pane it is over, on that side.

- **What an agent says of its state reaches the window.** A terminal answers a program that
  asks whether it reads program status (OSC 7501), as it answers a cursor query, with or
  without its page; Claude Code (2.1.295 and later) and Codex report to it only then. Each
  terminal keeps what its program reports, up to 256 records, a report of up to 4 KiB read
  whole: one that waits for you (an approval with its words, "approve Bash: npm test", a
  question, a sign-in) is a line on its terminal in the Event Center, titled by the terminal
  with the agent's name beside its words, with the dot on its tab out of sight and a silent
  notice while you are in another app; one that failed is a line among the programs that ended;
  a finished turn is a quiet line. Each line stays in place until you type in the terminal and
  the program goes on: a program flipping between working and waiting keeps its one line and
  one notice, and tells the window no more often than it reads. While it works, its tab's icon in the side carries a still
  ring, its share drawn when it says how far. What was at work goes when the program ends or
  leaves the front (its shell, or the next command, comes in front). The words are the program's, plain, never acted on. Terminals
  say `LLXTERM_PROGRAM_STATUS=1`, and the Claude Code plugin then leaves its own "Claude asks"
  line to the terminal, except inside tmux or screen, whose own terminal hears the report;
  "Claude finished" stays.

- **Find in a terminal's output.** ⌘F opens a find row under the terminal, as the editor's:
  what you type is searched as you type, case ignored, over the scrollback and the screen (a
  full-screen program's screen alone), every match lit and the one shown more, with "3 of 12"
  or "No results" beside it. Return or ⌘G goes to the next match, ⇧Return or ⇧⌘G to the one
  before, and Esc closes the row and gives the keys back to the terminal; nothing typed there
  reaches the program. Find, Find Next and Find Previous are in the Edit menu and Settings, so
  their keys are yours to change.
- **Find in a web page.** ⌘F over a page opens the same find row under its toolbar: searched as
  you type, case ignored, in what you can see of the page; every match lit in the accent and the
  one shown more, scrolled into view, with "3 of 12", "No results" or "1,000+". ⌘G and ⇧⌘G, or
  Return and ⇧Return, walk the matches; Esc closes the row and gives the keys back to the page.
  Each tab keeps its row and query, and a new document of the tab is searched again as it loads.
  The page is never changed: its matches are highlights (WebKit's Custom Highlights), and the
  find works under any site's Content Security Policy.
- **The app's terminals connect your agents with nothing installed.** `llxterm` is on their
  `PATH` (the bundle's `Contents/Resources/bin`, one link to the app's program), put first
  again after your profile or `path_helper` sets a `PATH`; `llxterm guide` prints the window
  tool's guide. Claude Code 2.1.280 and later loads the plugin from the app's copy of it in its
  data folder (`CLAUDE_CODE_PLUGIN_DIRS`, after any folders you name; its hooks module needs
  2.1.287), and not where managed settings turn plugin folders off or cannot be read. Gemini CLI
  (`GEMINI_CLI_SYSTEM_DEFAULTS_PATH`) and OpenCode (`OPENCODE_CONFIG`) read a settings file of
  the app's that declares the window tool's MCP server, merged with your own servers; a variable
  you set is left alone. Nothing is written into an agent's settings.
- **A terminal says which it is.** `LLXTERM_PANE` (`t3`) and `LLXTERM_PANE_PROJECT` (its
  project's folder): a call names its terminal by them before its lineage, so one from inside
  tmux lands beside its terminal, and a call from a folder of the project with no repository of
  its own is of that project.

- **A Markdown file opens as a document.** A `.md` file picked in the tree, or opened by an
  agent, is drawn to read by flowdown, the lab's own renderer: headings, tables, callouts and
  code in the editor's colours, on the window's ground. The icon button in its corner, or ⇧⌘V,
  turns to the file's text and back; the document is drawn from that text, so it shows an
  unsaved edit and follows the disk as the text does. A file with text left unsaved, or one
  opened at a line, opens as its text. A link to a file of the project opens that file in a
  tab, a link to the web opens a page, and a picture is shown as its words: the page loads
  nothing.
- **Shift+Enter is a newline in a coding agent's prompt.** ⇧↩ sends LF (Ctrl+J), which Claude
  Code reads as a new line rather than the end of the message with nothing to set up, and a
  shell as Enter.
- **Option can be Meta in a terminal.** Settings → Terminal → Option key as Meta makes the left
  Option, the right one or both send Escape and the key, as readline, editors and agents read
  Alt (⌥B, ⌥F move by words), and open terminals take it at once. It is off until you choose:
  many layouts (German, French, Nordic, Polish) type @ [ ] { } | \ ~ with Option. ⌥↩ sends ESC
  CR from an Option that is Meta, and is Enter from one that is not.
- **A program can copy to the pasteboard** (OSC 52, as tmux, vim and programs over ssh do):
  only from the terminal you are typing in, in the window in front, up to 1 MiB of text. A
  request to read the pasteboard is never answered. Option-drag now selects text even where a
  program took the mouse, and no longer makes a column selection.
- **A command that finished while you were not looking says so.** A command you typed at a
  shell that ran 30 seconds or more and ended while its terminal was out of sight, its window
  not the key one or the app not in use is one line in the Event Center ("Finished in 4m 12s",
  "Failed with 2 after 45s"), titled by the terminal, with the tab's dot and, while you are in
  another app, a silent macOS notice. A newer one takes its place; it goes when you type in
  that terminal. It is decided once, as the shell says the command ended (OSC 133): no timer.
  What an agent types and a coding agent's own run are not told (its status says it).
  Settings → Terminal → Finished commands sets the time (10 seconds to 5 minutes) or turns it
  off. Inside tmux nothing reaches the app: tmux keeps the shell's marks.
- **A terminal tells a program which terminal it is.** It answers XTVERSION (`CSI > q`) with
  `llxterm` and its version, as it answers where the cursor is: with or without a page that
  shows it, and once. `TERM` stays `xterm-256color`; the README has a `~/.tmux.conf` that tells
  tmux what the terminal draws (curly and coloured underlines, overline, strikethrough, links).

### Changed

- **Focus is quiet: no blue ring and no glow anywhere.** The address field, the search fields,
  Settings' pop-ups and search, the board's and the Store's fields, the file tree's rename
  field and the editor's find field no longer light up in the accent with a halo when you
  click or type in them: their own hairline turns a step firmer, in the text's colour. The
  keyboard's focus on a button, a link or a row is one neutral ring, drawn for the keyboard
  alone; the keyboard's pick in the tab list and the file tree is that ring round the row,
  not a blue fill. A split's divider and the side's edge are a firmer grey line under the
  pointer, not a blue one, and recording a shortcut looks as a field typed in does. The accent
  stays for the one primary button of a place and a menu's selected row.

- **The README shows the app in dark only.** Its pictures are the dark ones, whatever GitHub's
  theme, and `scripts/e2e.sh --update` copies only those; the light copies are gone. The run still
  checks every scene in dark and in light.
- **An agent reads a terminal as a terminal draws it.** The screen it reads is kept by a new
  terminal core, libghostty-vt (a terminal emulation library, linked into the program): a box a
  program draws with the line drawing characters (`top`, `htop`, `mc`, tmux's borders) reads as
  `┌──┐`, no longer `lqqk`; a wide character takes its two columns; after a resize the lines
  are wrapped again to the new width and rows come back from above, where the screen was cut
  before; and while a program holds a frame back as it draws the next (synchronized output), the
  agent reads the frame it showed before, never half a frame; a program that holds one longer
  than a second and then writes nothing more has it drawn when the second ends. Each terminal keeps about 10,000
  rows of history in the core. The core also reads a shell's marks (OSC 133) and divides the
  screen into prompt, what was typed and output, for what agents will read next. Its licences
  are in NOTICE.md.
- **Terminals are drawn by the window itself**, natively from the terminal core, over the
  window's glass in your theme, code font and size, with the cursor, the selection and the
  scrollbar as before. A row is drawn again only when it shows something else; a terminal out
  of sight draws nothing and keeps no picture; its grid follows its pane. While you drag a
  split's divider or the window's edge, each terminal keeps its grid and its text in place
  (cut at the pane's edge, raised only to keep the cursor's line in a shorter pane), and its
  program is told the new size once, as you let go: a 200-point drag told each shell 25 sizes
  before, now one. A window resized step by step never tells a pane a size between two (a pane
  of a split no longer stretches over the one beside it before the layout catches up), and a
  pane put by for another's zoom keeps its size until it is back. A tab carried from the column
  over the pages stands where it would land: the tab itself (the terminal or the page, live)
  opens there from the edge it lands at, and the panes beside it glide aside to make room, cut
  at their edge and never stretched. They are the views themselves: no picture stands in for
  one, and no outline marks the place. A terminal keeps its grid and text while the tab is
  carried and is told its new size once, as the tab lands; let go, nothing moves again. Where
  it lands is found from the panes as they lay when the tab came over them: over a pane's
  left half it lands on its left and over its right half on its right, under the pointer, and
  above or below only near the pane's upper or lower edge, so a hand low in the right half
  still lands it on the right; each side is kept until the pointer is clearly in another's
  zone, so the place never flips back and forth (before, a rectangle of the accent marked the
  pane, and the layout under it moved).
  Escape, or back over the column, puts the panes back. Carried out past the window's edge,
  the window it comes out into has the tab's views as they were. Keys go through the
  core's encoder as the program asked (the keyboard protocol, Option as Meta on the side
  Settings names, Shift+Return a line feed until the program asks for the protocol) with the
  Mac's own keys on top (⌘K, ⌘← ⌘→, ⌥← ⌥→, ⌘⌫ ⌥⌫, ⌘↑ ⌘↓); an input method composes at the
  cursor and the program gets only what is committed; the pointer selects or reaches a program
  that takes the mouse, and a selection dragged past an edge scrolls on at the display's pace;
  the wheel and the trackpad scroll; a right click offers Copy, Paste, Select All and Clear;
  focus reports and bracketed paste are sent as asked; macOS's secure input is on while a
  program reads a password, from the moment it asks (no key needs pressing first) until it is
  done, as the terminal shows it, and a paste on Linux never holds the window while the
  program that owns the clipboard answers. ⌘F, ⌘G and ⇧⌘G find in a terminal through the find row, alone
  across the foot of its pane: its own search over the screen and the history, case folded in
  every script ("привет" finds "ПРИВЕТ"), "2 of 3" or "No results", every match lit in your
  accent and the one shown brighter, the view scrolled to it, and Esc gives the keys back. While
  ⌘ is held, an http or https address in the output, or a link a program gave (OSC 8), is
  underlined under the pointer, which becomes a hand; ⌘-click opens it in a tab. A program's
  copy (OSC 52, text of at most a mebibyte) reaches the pasteboard only from the terminal shown
  that has your keys in the window in front; no program can read the pasteboard. A bell rung
  in a terminal you are not looking at is news in the Event Center and the tab's dot until you
  type there; in sight it does nothing. The scrollbar shows while the pointer is over the
  terminal and fades as it leaves (at once under Reduce Motion), is brighter pointed at, and
  can be dragged. An emoji written as several joined (a family, a flag, a skin tone) is drawn as
  one picture across its cells, no taller than the row. Settings → Terminal → Ligatures (on by
  default) turns off the letters a code font joins (`->`, `!=`). Under Increase Contrast text
  keeps a contrast of 7 to 1 with its ground; under Reduce Transparency the terminal's ground
  is solid; in a window not in front a find's matches are grey. VoiceOver reads a terminal as
  a text area of its screen's lines, the insertion point on the cursor's line, and reads new
  output out as it comes, at once, as the terminal page did: not the echo of what you type, and
  past twenty lines a sentence that there is more. An agent's `screenshot` of a terminal gives a
  picture of it as well as its text, drawn by the window from the terminal (a tab out of sight
  has one too). A change in Settings (code font, size, ligatures, Option as Meta, theme) is
  drawn at once in every open terminal. The find row's count follows output that comes while
  it is open, the match shown kept. Option as Meta sends a letter key's Latin letter under a
  layout of another script (Meta-b moves a word back under a Cyrillic layout too).
- **On Linux too, terminals are drawn by the window itself**, from the same core and the same
  layout as on macOS: Pango and Cairo draw your code font (the first of its names fontconfig
  has, else the system's monospace), its fallback fonts and colour emoji, on the terminal's own
  solid ground in your theme, as the terminal page was there. Keys go through GTK's input
  method (what it composes stays at the cursor; the program gets what is committed), then the
  core's encoder: Alt as Meta on the side Settings names, Super in place of ⌘ (Super+K clears,
  Super+↑ and Super+↓ go to the top and the bottom); the pointer, the wheel, the right-click
  menu, Super-held links, the scrollbar, find, a program's copy and its bell work as on macOS.
  Paste now reads the clipboard there. A screen reader is told the view is a terminal, not yet
  its text.
- **The cursor blinks when the program asks it to** (a blinking shape, or mode 12), as the
  terminal page did: shown for half a second and hidden for the other half, only in the
  terminal you type in, and never under Reduce Motion (on Linux, with GTK's animations off).
- **A program that ended leaves a dimmed line under its last screen**, "(the program exited with
  3)" or "(the program ended)", where its cursor was, and the cursor goes.
- **The core answers a program's queries.** Every byte of output now reaches the terminal core,
  which answers what a program asks (where the cursor is, which terminal it is, its colours,
  its modes) and keeps a frame a program holds back (synchronized output) for at most a second,
  without holding up what agents read.
- **macOS 13 or later.** The terminal core's library is built for macOS 13, and so is the app.
  Building it takes Rust 1.96, and on Linux Zig 0.17 (`scripts/install-zig.sh`); CONTRIBUTING.md
  says how to build offline.
- **`LLXTERM_RECORD=DIR`** records each terminal's raw output and resizes as asciicast v2 files,
  readable by you alone, for development.

- **No longer 16 terminals at most.** The app holds as many terminals as this machine's memory
  and open-file limit allow, every project's counted: a terminal takes about 9 MiB of the app's
  memory with 10,000 rows of history, at most 16 MiB (the core's limit on a history), and three
  descriptors and two threads, so a quarter of the memory and half the open-file limit bound
  the count, never under 16 (384 on a Mac with 24 GB). One more is not opened: an agent's `open` says so in its answer, and the
  Event Center has one quiet line in its project, "Terminals Not Opened", until a terminal
  opens there again.

- A terminal's `wait_for` with nothing typed in the call waits for the answer to what was typed
  last, and finds one that came before the call (it waited for another).
- A call's answer says when what it was to check did not hold (`missed`): a short command exits
  1 on it, and `window '<json>'` keeps exit 0. A page's changes after a call now follow what the
  page told during it.

- **One guide for agents, a topic at a time.** `llxterm guide [topic]` prints how to use the
  window tool: with no topic the overview and the topics (`pages`, `terminals`, `panes`,
  `board`, `files`, `person`, and each kind of tab such as `store`), each well under the 4096
  bytes some hosts keep. The tool's description is built from it (the overview's lead and a
  line a topic: 1.9 KB, from 4.1 KB), and the Claude Code plugin's `window` and `board` skills
  are short stubs of its most common calls (1.0 KB and 0.9 KB, from 6.1 KB and 4.7 KB) that
  send to it for the rest; a test holds every call they show to the guide, and every call the
  guide shows to the tool's schema. `llxterm window --help` prints what `llxterm window` does.
- **Split View in a tab of several panes puts the pane in use in a tab of its own**, and leaves
  the rest of the tab as it is; it made the tab whole, every other pane a tab of its own. A
  pane's menu says Move Pane to New Tab for it, where it said Close Split View. A session of
  one terminal is still made whole, its documents put by.
- **A session takes more terminals.** A terminal alone carried onto a session, or opened beside
  one of its terminals, joins its tab, and the tab keeps one row of documents for all of its
  terminals: what is opened from any of them joins it. The side lists the session by its
  terminal in use. Before, a session took no other pane. A board still stays a tab of its own.
- **The window stays on the project you are in.** Closing a project's last tab left the window
  on a tab of another project; it now stays, with no tab and its start of a new one. Going to a
  project gives the keys to the tab it shows, with no click needed first.
- **The README, the site and the docs are about the terminal, not its command.** Their first
  steps are the window's: open a folder, start your agent, watch it work, point at what is
  wrong, plan on the board. `llxterm`, the program agents reach the window through, is no
  longer taught there: "Agents in the window" says what an agent can do in it and how the app
  connects it, the protocol's page is gone, and saving a secret is something your agent asks
  you to do.
- **Claude Code's line above the prompt says Localix Terminal**, as do its notices and `/tabs`,
  where it said "desk", the app's name before it was Localix Terminal; so do the plugin's
  descriptions in `/plugin`.
- **Claude Code's line above the prompt follows the app's events.** The plugin ran `llxterm
  status` and listed the tabs every 3 seconds of every session; it now starts one `llxterm
  window --watch`, which prints a line as the app comes or goes, as a tab of the session's
  opens, changes or closes, as the board changes and as you comment. The app tells
  `tab/changed` and `board/changed` to its subscribers for it. A follower (`--watch`, `--said
  --follow`) waits for the app's socket through the system's notices of its folder and ends
  when the program that started it does, instead of looking every half second and every two.

### Removed

- **The terminal's page.** xterm.js and the WebKit page each terminal had are gone (a terminal
  no longer costs a WebKit process).
- **Installing into agents, and agents outside the app's terminals.** `llxterm setup`,
  Settings → Integrations and its Copy MCP Entry, the offer bar's "Add to …", the `llxterm`
  link in `~/.local/bin` and the profile line it added, the Linux desktop entry, the Claude Code
  marketplace in the bundle and the repository, and the round that put all of them in place
  when the app started and every hour are gone. Nothing is written into an agent's settings or
  your home: your agents reach the app only in its own terminals, through their environment.
  The Homebrew cask no longer links `llxterm` into its `bin`. Entries an earlier version wrote
  are left as they are.

### Fixed

- **A split's divider is drawn the way its panes lie, every time.** A divider between panes
  side by side that came to lie between panes one above the other (a tab split right, then
  another split down, or a split changed its way) kept its upright line and moved side to
  side: it was told its way once, and never again. Now it lies across and is dragged up and
  down.

- **No running program is ended to make room for a terminal.** At the limit, a new terminal
  took the place of the oldest one of its project whose tab you had closed, ending a program
  that still ran out of sight (a build, an agent). Now only a terminal whose program ended
  makes room; otherwise the new one is not opened.

- **A control not found stops its `interact`.** A call that fills, selects or clicks a control
  by a ref or a name the page does not have now stops there, with the closest names, and does
  not go on to its keys, script or wait: a fill that missed followed by Enter no longer sends
  the form without the field.

- **A coding agent that did not resume is said to have failed only after its last try.** The
  first of its two tries was briefly shown as failed while the second was still to be typed,
  which could put a Retry in the Event Center beside that second try.

- **A program that asks again at once after you answered is a new line.** Your keys are taken
  as seen before they reach the program, so a question it asks the moment it reads your answer
  is no longer folded into the line you just answered.

- **A terminal drawn again keeps the modes its program set.** A page that loaded again, a
  panel that dropped output and a flood all send the whole screen again; focus reports, the
  cursor's shape and colour, autowrap, insert, the scroll region and origin mode are now set
  again after it, where they were lost. The keypad's mode (`ESC =`) was always drawn again as
  off, and a full reset (`ESC c`) never reached the screen kept for agents: both reach it now.

- **Closing a terminal never hangs.** A terminal closed while its program was writing could
  leave the program stuck as it exited, and the close waiting on it for good: macOS holds a
  program's exit until what it wrote into its terminal is read, and nothing read it once the
  terminal was closing. What it still writes is now read and dropped until it is gone.

- **A page size drawn smaller to fit the window lays out at that size.** A phone's page in a
  window too short for it was a CSS pixel narrower than the phone (392 for 393): its view is
  placed in whole points now, and its scale taken from them.

- **⌘K no longer wipes a full-screen program.** In an editor, a pager or tmux, ⌘K cleared the
  screen the program had drawn and left it blank until the program drew again; it now leaves
  that screen alone, and the terminal's menu offers Clear only at a shell.

- **A project with no tab open no longer shows another project's tab.** Going to a project
  with nothing open left the tab of the project before it on the screen, a running agent's
  terminal among them, under the new project's name: what was typed went to it, the key that
  closes a tab closed it, and after a few seconds the window could go back to that project by
  itself. The window now shows no tab there, its start of a new one, and nothing of a project
  out of sight takes a key.
- **An agent reads and works a page that is out of sight.** A page of a project not shown, or
  one behind the tab in sight, was laid out with no size, so its outline came back empty and
  nothing on it could be clicked or filled by ref until the person looked at it. It now keeps
  the size of the pages' part out of sight, and is drawn as it stands when shown again.
- **Going back to a project shows its files at once.** The side emptied and filled again on
  every switch while the tree was read from the disk; it now shows the tree as it was left,
  and what changed meanwhile is laid over it.
- **A Markdown file with link definitions follows its text as fast as any other.** Drawn as a
  document, a file with a line such as `[docs]: https://…` was read whole each time its text
  changed; with flowdown 0.6.2 it is read block by block, each block finding the definitions of
  the others, and only what changed is drawn again.
- **The README and the site no longer say the app listens on no port.** It does on the
  loopback, from the first page a window opens from disk until that window closes, to serve that
  page's directory, as the security notes said two lines further down. They now say what
  listens where: commands on a socket of your own user, your pages on 127.0.0.1, nothing on the
  network.
- **A script with no ending has its colours.** A file whose name says nothing of its language
  (`bootstrap`, `lab-ci`) is coloured by the program its first line names: `#!/bin/sh`,
  `#!/usr/bin/env python3`, `node`, `bun`, `ruby`, `php`, `lua`, `swift`.
- **A tree of files let go of as a change is told no longer stops the app.** Letting go of a
  folder's watch waited for the news under way, so a tree that left sight just as a change on
  disk was told left the two waiting for each other, and a watch let go of in its own news
  ended the app. A watch let go of now ends without waiting, on macOS and on Linux.

## 0.1.7

### Added

- **An end-to-end run** (`scripts/e2e.sh`): this tree's app is started beside the person's and
  used as a person and an agent use it, in dark and in light; each step is checked, and each
  scene is pictured. The README's pictures are its output, of a demo project.
- **`LLXTERM_RUNTIME`** names the directory of an app's lock and socket: an app given one runs
  apart from the person's, and leaves their setup (the command's link, the agents' entries)
  alone.
- **The Store.** A tab (⇧⌘S, the "+" menu, `open` with `kind: "store"`) that lists plugins,
  skills and MCP servers for coding agents: the Claude Code and Codex plugin marketplaces, Agent
  Skills and the MCP Registry, read when the Store is opened and at most once an hour, kept in
  an index of its own and searched on the Mac as you type. A listing is installed into Claude
  Code, Codex, Gemini CLI, GitHub Copilot or OpenCode, each agent shown with where it stands
  (not found, installed, a newer one listed). Before anything is written or run the Store says
  what the install would do and asks for what the listing needs, in the window's own dialog;
  a skill is copied, an MCP
  server becomes an entry of the agent's own configuration, a plugin is installed by the
  agent's own program. Installed and Updates list what the Store put in place, and it removes
  only that. Its rows of tabs, of categories and of a listing's facts scroll sideways when
  they do not fit, as the window's row of documents does, with an edge that fades where there
  is more.
- **Agents use the Store through `window`.** `store` searches and reads listings; `install`
  shows the person what it would do and waits for their answer. Nothing is installed on an
  agent's word, and only the person removes.

### Changed

- **The project is Localix Terminal, the terminal for you and your coding agents.** The README,
  the landing page and the package's description say what it is: a terminal whose sessions
  belong to a project and come back as you left them, where Claude Code, Codex or any CLI agent
  runs as it ships, with the browser, the board and the Store beside it.
- **The app is Localix Terminal and its command is `llxterm`.** The repository is
  `localixai/localix-terminal`, the bundle is `io.github.rsaryev.localix-terminal`, the plugin and
  the MCP server are `llxterm`, the skills are `llxterm:window`, `llxterm:board` and
  `llxterm:end`, and the variables a terminal is given start with `LLXTERM_`. The data and
  settings live in `~/.local/share/llxterm` and `~/.config/llxterm`. A release's archives are
  `Localix-Terminal-macos.zip`, `Localix-Terminal-macos.dmg` and
  `llxterm-x86_64-unknown-linux-gnu.tar.gz`.
- **LLX Desk is now Localix Terminal, and what you had comes with it.** LLX Desk 0.1.6 updates
  to this release as it would to any other, and the first time Localix Terminal starts it takes
  over what LLX Desk kept: your projects, sessions, boards and settings move from
  `~/.local/share/llx-desk` and `~/.config/llx-desk` to `~/.local/share/llxterm` and
  `~/.config/llxterm`, and the database takes its new name. Nothing is copied or deleted on the
  way: what cannot be moved stays where it was, and `app.log` says what was done. A folder you
  chose with `LLX_DESK_DATA` or `LLX_DESK_HOME` is still used, and stays where you put it, until
  you set `LLXTERM_DATA` or `LLXTERM_HOME`.
- **On macOS the app takes its new name.** An `LLX Desk.app` that the update replaced renames
  itself `Localix Terminal.app`, in the same folder, and opens again from there, once. It keeps
  its old name, and runs as before, where another `Localix Terminal.app` is already beside it
  or the folder cannot be written to.
- **Your agents' LLX Desk entries are replaced by Localix Terminal's.** The `llx-desk` server
  in Codex, Gemini CLI, GitHub Copilot, OpenCode and Hermes, the `llx-desk` plugin and
  marketplace in Claude Code, the `llx-desk` command in `~/.local/bin` and, on Linux, the LLX
  Desk desktop entry are taken out once, and the `llxterm` ones are put in, as before. Only
  what runs the old LLX Desk program, now gone, or this app is taken out; an LLX Desk you kept
  installed elsewhere is left alone, and an agent you said no to stays declined.
- **The window is dark by default.** It followed the system's appearance until the theme was
  chosen; Settings → Appearance still offers System and Light, and a theme already chosen stays.
- **A kind of tab that draws itself is one description.** The window, the "+" menu, the
  shortcuts, the tool's schema and the ledger read a kind's name, key, picture and fields from
  the kind itself (`kind.rs`), so a new kind is added in one place.

### Fixed

- **A fetch keeps to its size limit with any curl.** Before curl 8.4, `--max-filesize` is
  skipped for an answer whose size is not told first (a `file://` URL, a chunked answer), so a
  Store index larger than allowed was read whole. The answer's length is now checked too.
- **The window opens though the project used last is gone.** With that project's folder deleted
  (or on a disk not attached), the app started in the background showed no window when it was
  opened again, from the Dock or with `open -a`, and said nothing. It now opens with the last
  project whose folder is there, else Home.
- **The app's warnings are written to its log** (`app.log`): they were said to no one.
- **A terminal's colours are read on the window's ground.** A program that picks colours for a
  dark terminal (a yellow, a pale grey) was faint in the light theme; each colour now keeps a
  contrast of 4.5 to 1 with the ground.
- **The Store's tiles follow the theme**: light ones in the light theme, where they were dark.

## 0.1.6

### Added

- **A session's documents are put in order by dragging.** A tab of the row over them is carried
  along it, the others moving aside, and stays where it is let go: the session keeps the order,
  across a restart too. Escape puts it back.

- **Files.** The side shows the project's tree under its tabs (the Files head folds it away).
  A folder is read when it is opened and is heard from the system while it is in sight, so a
  file made, renamed or deleted by anyone shows at once; nothing is read or watched for a
  project no window shows. Each kind of file has its picture, the folders left open stay open,
  and an entry's menu reveals it in the Finder or copies its path, whole or from the project's
  folder.
- **Files are made, named, moved and thrown away in the tree.** A folder's menu makes a file or
  a folder in it, and an entry's names it anew (F2) or moves it to the Trash (⌘⌫); the name is
  written in the row itself, Return keeps it and Escape lets it go. An entry is dragged into
  another folder (a shut one opens when the pointer rests on it, and the tree scrolls at its
  edges), or out over the pages: let go over a terminal, its path is typed there, as **Insert
  Path in Terminal** does for the terminal in sight; a file let go over another pane opens.
  Nothing is ever written over: a name in use, a folder moved into itself and what the system
  refuses are said in one line under the entry. A file's open tab, what is unsaved in it and
  the folders left open follow an entry that is named or moved.
- **Sessions.** A project's tabs are its sessions: a terminal, and the files and pages opened
  in it. They are a row of tabs on the terminal's right, one of them in sight, and the side
  lists the session alone, so two terminals never mix what each has open. What an agent opens
  from a terminal joins that terminal's session; a file you pick in the tree, or a page you
  open, joins the one you look at. An agent's document does not take the pane from one you are
  reading: it waits as a tab of the row. Closing a session closes its documents, switching
  between sessions and projects shows each as it was left, at once, and the tabs you had are
  brought to this shape when the app starts. The side lists terminals' sessions and the board,
  never a file or a page: one asked from no session (another terminal app's agent, you with
  the board in sight) joins the session the project shows, else its last, and only a project
  with no terminal keeps its documents in a tab of their own, which its first terminal takes.
  A page you open is in its session the moment its tab exists, not once it has loaded: it no
  longer shows as a row of the side for a second, nor fills the window before it moves to its
  half. The row of a session's documents scrolls sideways when they do not fit, and no tab
  narrows; the one in sight is brought into view. The board stays a tab of its own, one per
  project.
- A tab's menu in the row of a session's documents opens where you clicked, not at the
  window's top left. From a file or a page, **Close Other Tabs** and **Close Tabs to the
  Right** close the documents of its row, never a terminal; from a session they close the
  other sessions and leave its own documents. A file's **Show in Finder** selects the file,
  and **New Terminal Here** opens in its folder.
- The window is told the layout once for a change, not once for each thing the change says
  (a tab opened says four): it redraws its lists and its split a quarter as often.
- **An editor**, a kind of tab (`f1`): a file picked in the tree opens in the session in
  sight, beside its terminal. Syntax colours for C and C++, CSS, Go, HTML,
  Java, JavaScript and TypeScript, JSON, Markdown, PHP, Python, Rust, SQL, XML, YAML and the
  common shell and config formats. ⌘S saves the file in place, with the line ends and byte
  order mark the disk had. A file changed on disk is followed (one Undo step) while it is not
  edited; edited on both sides, a save writes nothing and says what the disk holds. What is
  left unsaved is kept with the file's path, past its tab and the app. It takes UTF-8 text up
  to 2 MB. What is not such text opens as a page: a picture (PNG, JPEG, GIF, WebP, AVIF, HEIC,
  TIFF, BMP), a film (MP4, MOV, M4V, WebM), a sound (MP3, M4A, AAC, WAV, FLAC, Ogg) and a PDF
  are shown and played there, its tab named for the file. An SVG, text that is a picture,
  opens drawn. What no page shows (an archive, a program) says so in one quiet line, "No
  Preview for build.zip", and nothing leaves for another app unasked. A file's menu in the
  tree offers **Open in New Tab** and **Open in Default App** for every file, **Open as Page**
  for HTML and **Open as Text** for SVG.
- Agents open a file for the person with `open` and `kind: "file"` (`path`, `line`), and
  `interact` reads it as the person sees it. A file tab holds a file of its own project only,
  however its path is said (`..`, a link), and is listed, read and closed by that project's
  agents alone.
- A project's tabs open again once: a restore asked for twice in a row runs one time, and a
  file kept open in two rows comes back as one tab.

- The window with no tab left shows the mark of each coding agent you have installed, under
  its first commands: a click starts that agent in a terminal of the project.
- **Dialogs.** Everything the app asks or announces in its window has one look: a card over
  the window with a mark that draws itself, a title, a sentence and two buttons. Quit and
  Restart to Update are asked in it (with the window away, as the system asks).
- **An update is announced once a version**, in that dialog: both versions, what the release
  says is new, Restart to Update and Later. Later puts the update's row off as Not Now does.

- An event leads to what it is about even where that has no tab. A coding agent's session that
  runs outside the window (in another terminal app or an editor) and waits for you has
  **Continue Here**: its row's click, or its system notice's, opens a terminal of its project
  in the folder that agent works in and continues its last session there (`claude
  --continue`, `codex resume --last`, and each other agent's own words); the line is done with
  once that terminal opened. It is the last session of that folder that is continued, and one
  still open in the other app goes on there too. The agent is known from the program the call
  comes from, so this needs nothing of the agent or its plugin. What an event leads to is one kind of thing for every source (a tab, a
  board, a session), found or opened in one place.
- The app updates itself. A newer release is looked for soon after the app starts and every few
  hours, downloaded while you work, held to the checksum its release lists and, on macOS, to the
  project's Developer ID signature and Apple's notarization; nothing is installed on its own.
  When it is ready a row under the toolbar says so, with Restart to Update and Not Now; restarting
  asks first when a terminal still runs a program, and the window opens again with the tabs it
  had. Settings → Updates shows the build that runs, how far an update is (a download with its
  part), Check Now, the release's notes, and a choice to look for updates only when asked; the
  app menu has Check for Updates…. Only an app installed from a release is updated: a build from
  source says so and asks nothing of the network.
- A wait on a terminal ends when the shell's command does, and says how: "The command ended with
  exit code 1 after 3.2s", where it could only say the output settled. A text waited for that
  never shows is no longer waited out once the command is over, and the screen's read says
  whether the shell's command still runs or how the last one exited. A command at work is
  waited for to its end or the call's limit ("The command is still running after 10s"), not
  given up on at its first quiet moment; one that takes keys (an editor, a REPL) or stays
  quiet for three seconds (a question) ends the wait as before. zsh and bash in a tab say so
  by themselves: the shell starts on a file of the app's that reads the person's own files
  first (for bash: `/etc/profile`, then the first of `.bash_profile`, `.bash_login`,
  `.profile`, as a login shell reads them), then marks each command's start and end; nothing
  of theirs is changed, and `LLXTERM_SHELL_MARKS=0` in the environment leaves the shell as it
  is. A bash with a DEBUG trap of its own is left unmarked, and so is a line that is one
  subshell alone (`( … )`). Any other shell that marks its commands (OSC 133) is read the same
  way.
- What waits for you is said outside the Event Center's list too, all three read from that one
  list:
  - a tab that waits carries a dot on its icon while it is out of sight, and its second line says
    what waits (`Claude asks: Which database…`);
  - while you are in another app, each new thing is a notice in Notification Center, with no
    sound; a click shows the tab it is about (the list, where it has none), and the notice is
    taken back once the thing no longer waits. macOS asks once whether to allow them, when the
    first one comes; System Settings → Notifications turns them off. What already waited when
    the app was started is counted and not told again, and a notice an earlier run left is
    taken back;
  - the Dock's icon counts what is new, until the list is seen.
- A session that waits for you in a terminal is that terminal's line in the Event Center: it has
  Show, the coding agent's mark and name, and two agents of one project each keep their own line
  (one used to replace the other).
- The Claude Code plugin says more of what waits for you, each as one line that goes when the
  session goes on: a question Claude asks you (`Claude asks: Which database…`), and a turn an
  error ended (however short). A turn you stopped yourself says nothing.
- The Event Center has its button in the bar again, before history's: a bell alone, with the
  crumbs' dot while something new wants the person. With no room it waits in "»" with the rest.
- What a program asks its terminal to tell the person (a notification: OSC 9, OSC 777
  `notify`) waits in the Event Center under "Programs Say", with the tab to show, until they
  type in that terminal. The words are the program's, shown as plain text and told to no agent.

- A call is known by the terminal its program descends from, with any agent and no setup: that
  is how a file or a page an agent opens joins its terminal's session (Sessions, above), and
  the keys stay in the terminal. A terminal or the board an agent opens is a tab of its own
  and leaves the window to what you look at.
- Claude Code in a terminal of Localix Terminal opens the pages the person asks for ("open google") as
  tabs of the window, not in another browser it has the tools of, unless the person names it.
  It is told so by a row at the start of the session, which holds where an organization's
  policy passes over what a plugin adds to the system prompt.
- A card waiting in Backlog or Todo is run by an agent the person picks among those installed
  (Claude Code, Codex, Gemini CLI, GitHub Copilot, OpenCode, Hermes): ▶ on a Todo card or on the
  open card, or Run With in a card's menu. The card goes to Doing as that agent's worker
  (`codex-c3`), past the limit, and the agent starts in a terminal of the project, titled
  `c3 · codex`, on a first prompt that names its card, its name on the board and how to hand it in.

### Changed

- **A tab that shows a file has that file's picture**, the one the tree gives it by its name,
  where it had the same plain glyph for every file: a file in the editor, and a page named for
  the film, sound or picture it shows. A page with a title of its own keeps the globe.
- The README shows a still of the window in place of the recorded demo, for now.

- The strip's glyphs are redrawn so that none shows a brighter spot where its lines meet: each is
  one stroked path, painted once (the sidebar's fold button, a page's globe, the board, the
  search glass, the desktop size). The gear has six even teeth, the bell a flared rim, and the
  dot of what is new sits on the bell's shoulder with the bell cut away around it.

- **The glass lets less of the desktop through in the dark appearance.** Over a bright
  desktop the old Standard left the quiet words at about 3.4 to 1 against their ground, under
  the 4.5 to 1 text needs (WCAG 2). The dark coat now covers 85% at Low, 70% at Standard and
  40% at High: Standard is what Low was, and High what Standard was, so who liked the old look
  picks High in Settings. Off and the light appearance are as they were.
- The first window opens in the middle of the screen at about three quarters of it each way
  (up to 1200 × 760 points), so what is around it stays in sight, where it used to take a
  strip of the screen's right edge at full height. Where you leave the window, and its
  size, are kept between launches; a window whose screen is gone opens on the one that is there,
  held to what it leaves.
- A terminal takes in a flood of output about four times as fast while a call waits on it: the
  wait is woken once a frame, not with every kilobyte, and the program in front is read on a
  timer. The window is sent the output 60 times a second (it was 30).
- A wait on a terminal whose program asks for a password (input it hides) ends at once and says
  so, as the screen's read does, where it sat out its whole time before.
- A program that dies with the mouse reported or the cursor hidden no longer leaves the shell's
  prompt taking clicks as typing: when the shell says the command ended, both are put right.
- Lines an agent types into a program that takes pastes (an agent's prompt, a REPL's editor)
  arrive as one paste, and the line breaks that end them are Enter after it. Before, each line
  was Enter and a prompt sent its first line alone. One line is typed as ever.

- `llxterm mcp` speaks the MCP revision an agent asks for: every one from 2024-11-05 to
  2025-11-25 after the `initialize` handshake, and 2026-07-28 with none, each request naming its
  revision (`server/discover` says which are served; one not served is refused with the list to
  try). It tells the agent what the window is for (pages, terminals, the board), names the tool
  "Localix Terminal Window" and says that it changes things outside the agent. A call the agent cancels
  is not answered, and one it follows with a progress token is told every few seconds that it
  still runs, so a long wait is not given up on. Arguments that are not an object, an id that is
  neither text nor a number, a cursor into the one-page tool list and a batch of requests are
  each refused with the protocol's own error.
- The window tool's description fits the 4096 bytes some agents keep of one (it was 5809): each
  fact is said once, in the field it belongs to or in its kind's guide, and every field says what
  it takes. A `tabs` list is declared as the ids or the tabs it holds.
- The Claude Code plugin's version is the one a session loads: read from the app's folder, the
  folder's own, so an app that was updated is not told its plugin is older.
- A card's hover move (Move to Todo, Reopen, Unblock, Run) is a quiet grey icon with its words as a
  tooltip, in the age's place, instead of a filled button with text and a shadow.
- Open Folder… and the question before quitting are sheets on the window (an alert of their own
  only while the window is away), so pages, terminals and agents keep running while they wait.
  Quitting again while the question is up keeps that one question; its answer goes to both.
  Screenshots are encoded off the window's thread. Refreshes during a command are drawn once, the
  page's scripts are sent only when what they say changed, and views that already stand where a
  layout puts them are left alone. A load into a closed tab is refused at once, and a closed tab
  leaves no project or detail entry behind.
- Sidebar and split-divider resizing use one captured pointer and demand-driven animation frames,
  with Escape/cancellation cleanup and keyboard resizing. Title-only tab updates preserve their
  DOM nodes without remeasuring the list; FLIP is reserved for actual row changes.
- Board snapshots coalesce to one paint per frame and clock-only frames no longer rebuild cards.
  Card drags and IME composition defer replacement until safe; draft text, focus and scrolling stay.
  Terminal fitting coalesces resize and font changes, with a fallback for concealed windows.
- Split the large Rust modules along their responsibilities: board data and allocation, tool
  calls and events, pane restoration and layout projection, native UI commands and view construction,
  tab transfer and sizing, page reads and controls, terminal waits and SQLite migrations. Public
  entry points and the stored schema are unchanged. Removed redundant dispatch wrappers and an
  unreachable board interaction branch; connection shutdown now releases the pending-call lock
  before notifying its waiters.
- Normal tests now enforce documented, named Rust modules under 300 working lines in `src/`,
  domain-model independence from adapters, and unchanged existing SQL migrations.
- The Claude Code plugin asks the program that answered last first, so a `llxterm` missing from
  the PATH no longer costs a failed start every few seconds, and redraws its line only when
  something changed. A hung app is no longer asked again under each of the program's places, and
  closing the tabs as a session ends waits 1.5 s at most.
- CI also runs the Bun tests, shellcheck and `cargo deny`; a test pins the `status` and `list`
  lines and the board columns the plugin reads. Releases build with an exact Rust and carry a build
  provenance attestation. `install.sh` runs only once it is downloaded whole, and can pin the
  team that signs the Mac app (`TEAM_ID`).

- Settings' Theme and Window Transparency are pop-up buttons, as the fonts are, rather than
  segmented controls. The shortcuts search is a field in the controls' own fill and hairline, no
  longer a solid, sticky bar. The terminal builds its screen-reader tree when VoiceOver is running.

- Type follows one scale on every page of the app: each size names its own line height in whole
  points (13/16, 12/15, 11/14, 10/13, 15/20, 22/26), instead of a ratio inherited from the page
  (`1.35`, `1.3`, `1.38`, `1.4`, `1.45` made lines of 16.2 and 17.55 pt). Settings' title is
  semibold, headings balance their lines, and fonts are never faked bold or italic.
  `tests/typography.rs` keeps the scale.

- Every page the app builds takes the first click of a window that is not the key one, so a
  button acts at once, not on the second press; a test requires it.

### Security

- A key in what an agent reads (a terminal's screen, a page's text, a script's answer) is shown
  as its kind, `[hidden: GitHub token]`, not its value: GitHub, AWS, Google, Stripe, Slack,
  GitLab, npm and model API keys, signed tokens and private keys, known by their shape. The
  window shows the person what it always did.
- A page's own scripts can no longer speak for the app or the person. Only the app's own calls
  reach the probe, by a per-run key. Each call carries a random 64-bit id and a 128-bit word from
  the system's random source, and its reply counts only with both and only from the tab it went
  to. A comment counts only while the person is commenting in that window, and only the app's
  checks take a script's presses as the person's.
- The probe keeps the builtins it uses from when it is installed, and builds its replies from
  plain copies. A page that changes prototypes or gives Object and Array a `toJSON` cannot alter a
  reply or reach the comment card.
- The strip and Settings run their one script by its SHA-384 and allow no inline script. The
  agents' marks reach the strip as JSON data.

### Removed

- The mini player, the small floating preview of the tab. The main window's yellow button and ⌘M
  (Window ▸ Minimize) put the window away: nothing of it on screen, its pages still drawing, its
  tabs kept. Only the Dock icon or `llxterm open` brings it back, never an agent.
  The bar has no mini button and no Event Center button any more; ⇧⌘E and the Window menu open
  the Event Center, under the bar's end.

### Fixed

- **A link ⌘-clicked in a terminal opens** where the window has no page yet (it did nothing
  there), in the window that terminal is in, as a page of the session you look at.
- **A page that never comes says so.** A new tab asked for an address where nothing answers
  (a dev server that has stopped, no such host) was an empty page that had forgotten its
  address. It now shows one line, "Could Not Load localhost:5175", is named for the place,
  keeps the address in its bar, and Reload asks for it again; an agent that opens such a page
  reads the same line. A tab that shows a page keeps it, as before. An address that answers
  with a file to keep (an archive, an installer), which the app does not download, says "No
  Preview for" and the file's name in the same way.
- A split window stays split under an open list: opening the Event Center, the history or a
  dialog no longer takes one half away and stretches the other across the window until the
  list shuts. The same holds while you type an address: the page's half keeps its place, and
  the toolbar's menus and the address's suggestions open under the toolbar of the right half
  too.
- An agent started in a tab (Claude Code, Codex) is found when the app was opened from the
  Finder or the Dock: its command is looked for where your own shell looks, not on the system's
  `PATH` alone (`sh: claude: command not found`).
- The app no longer starts `claude` each time it opens to check its plugin: it reads Claude
  Code's own records, so macOS stops asking for folders other plugins are kept in.
- The app looks after its integrations by itself, as a doctor: the command, the Claude Code
  plugin and the window tool in every other agent are checked and put right when the app
  starts, however it was started, and every hour while it runs. An agent installed after the
  app opened, or an entry another program rewrote, is connected without opening the app
  again, where only opening the app from the Finder or the Dock did this before (a server a
  call started set nothing up). What you took out stays out. The log (`app.log`) says what
  each round changed, not the same lines every hour.
- A card's worker, run from the board (Run), is that worker by the terminal it runs in: its
  session acts on the board under its name with nothing passed (`who`), what you say of its
  card (a comment, a card sent back) is told to it alone while its terminal runs, and to the
  project's agent once that is over; what it opens joins its terminal's session, as the project's
  own agent's pages do. Its first prompt is half as long. Before, the project's main session
  was woken with every note meant for the worker.
- A tab that opens while the window is split takes the window whole, as another tab picked
  does, where it used to take the half in use and keep the other half's tab beside it. The
  split stays the project's: either of its two tabs picked shows it again.
- A terminal's tab is named by what it runs (`shell`, `claude`), without `session 8 ·` before
  it: its key already says which terminal it is.
- Claude Code plugin: the row above the prompt is one line, cut at its end in a narrow pane,
  where its parts wrapped into each other; it no longer counts the app's terminals.
- A session that starts is no longer woken with the quiet news of the board from before it (a
  card added, a card run by a worker of its own): only what wants acting on (a comment, a card
  sent back) is told again to one who subscribes, and the rest comes with its next call.
- GitHub Copilot and Hermes are offered only by their own commands, `copilot` and `hermes`. A
  shell helper that suggests one command and a runner that does one task and leaves were taken
  for them, and started a program that is not the agent.
- The window tool in Codex is found when its `command` is a literal string (a path with a quote
  or a backslash) or has a comment after it; it read as "not added" and was added again.
- An agent's configuration is read where the agent itself keeps it: in the folder its own
  variable names (`CODEX_HOME`, `GEMINI_CLI_HOME`, `COPILOT_HOME`, `XDG_CONFIG_HOME` for OpenCode,
  `HERMES_HOME`) as your login shell sets it, and for Hermes in the profile in use. The agent's
  `mcp add` runs with the same variables. It was always read under the home directory, so a moved
  one read as "not added" forever.
- Settings with comments in them (Gemini CLI, OpenCode) are read; they counted as empty.
- The window tool already added to an agent is left as it is when the app opens or you press Add:
  the agent's `mcp add` wrote the entry anew, without the timeouts and tool lists you set in it.
- GitHub Copilot gives a call of the window tool two minutes (it gave 30 seconds, less than a
  terminal may be waited on); an entry added before is added once more with the timeout.
- After adding the tool, Settings and `llxterm setup` name the agent's own reload command
  (`/mcp reload` in Gemini CLI and Copilot) in place of starting it again.
- On Linux, a terminal opened with a command (an agent from "+") names that program in front, not
  `sh`: the shell that only runs the command is looked past, as macOS's replaces itself.
- The app and the command line opening the database at the same moment no longer leave the app
  keeping nothing for its whole run: the second waits for the first, and a schema step is never
  run twice.
- What the window tells as the app quits (a tab closed, a project shown) is written before it
  ends, and the window never waits on the disk to close a tab, show a project or move a tab.
- A program's cursor-position query split across two reads of its output is answered.
- The Event Center no longer shows an older list over a newer one when a change and a click
  arrive together, and a page's changes are worked out without holding up other tabs.

- Interactive terminals no longer inherit `NO_COLOR`, `FORCE_COLOR` or `CLICOLOR_FORCE` from
  automation clients. They advertise their own terminal identity, 256-color/truecolor support
  and `CLICOLOR=1`, including for macOS tools such as `ls`. Shell profiles and explicit per-command
  color preferences still take precedence. Color output and screen replay are tested in the real
  xterm panel for ANSI, 256-color and RGB modes.
- Split View updates its paired sidebar row even when no other tab data changed, and saves the
  divider's final proportions in the pane tree. Restored layouts cannot undo a newer local drag
  while its write is being projected back.
- Viewport types and the view-layout facade are available on Linux as well as macOS; an
  accidental macOS-only module gate and missing GTK layout stubs prevented the Linux browser
  from compiling. GTK retains ownership of its child layout.
- Malformed UI geometry messages with a fifth non-numeric argument are refused, rather than
  silently accepted as four coordinates.
- An exhausted board card counter refuses new cards without changing the board, rather than
  reusing its last id. Tab ids must contain decimal digits, not a signed number.
- Invalid JSON-RPC ids (objects, arrays and booleans) are rejected as invalid requests, rather
  than being treated as notifications.
- Claude Code's long-turn notification and its removal explicitly name the session's project,
  like the plugin's other window calls. A mocked-host regression test covers both calls and
  ensures aborted and short turns send no notification.

### Also in this release

- **A full app.** The window is an ordinary window of the app, not a panel: a click makes Localix Terminal
  the app in front, with its menu, and the green button zooms it on the current desktop. A window an agent
  opens still comes to the front without taking the keys. `llxterm open` has the system open the
  app and is done, so closing the terminal it ran in leaves the app running.
- **Apple Silicon only on macOS.** The app is built for Apple Silicon; there is no Intel or
  universal build.
- **A signed, notarized disk image.** A release carries `Localix-Terminal-macos.dmg` (the app and a link
  to Applications) beside the zip `install.sh` fetches, both made by `scripts/dmg.sh`, signed with
  a Developer ID and notarized by Apple, so Gatekeeper opens them on any Mac. A macOS job in CI
  builds the app and smoke-tests it on every push, and the release builds it on a Mac runner.
- **Programs in a terminal can ask for the camera, the microphone and the rest.** macOS counts a
  program run in a terminal as part of Localix Terminal: the app now carries what the system asks the
  person for each (microphone, camera, location, Bluetooth, contacts, calendars, reminders,
  photos, other apps, the Desktop, Documents and Downloads folders, volumes, administrator
  rights), and is signed with the matching entitlements, so the system asks instead of refusing.
- **A Homebrew cask.** `packaging/homebrew/llxterm.rb` is the cask for a tap, filled in with a
  release's version and checksum.
- The terminal's cursor is in the text's colour again (an outline in a pane not in use), and the
  terminal draws no overview ruler beside its scrollbar.
- A tab the person opened and then closes is no news to an agent; one an agent opened still is.
- **Quieter at rest.** The window refreshes less often, a page's title is written to the store
  off the interface's thread, and a terminal out of sight paints less often.
- **A tab out into a window of its own.** Drag a tab past the edge of its window and a window opens
  with it at once, following the pointer; the page or terminal moves as it is, nothing reloads.
  Over another window's list of tabs it turns clear and the list opens a slot: let go there and the
  tab goes into that window. Let go anywhere else and the new window stays. With one tab in the
  window, the window itself moves. Back over its own list, or Escape, takes it back.
- **Windows.** ⌘N opens a new window on the project shown, with your shell in it; each window has
  its own tabs, side and split, and an agent's tabs open in the window you work in. Closing a window
  closes its tabs. Agents see every window's tabs. After a restart the tabs of the other windows are
  gathered into the first.
- **Split View.** Two of a project's tabs side by side, any kind in either half: ⇧⌘\, any tab's
  menu (Open in Split View / Close Split View), or a tab dragged from the side onto the pages
  (the window splits as it moves). A split is one tab of two panes: the side lists the two as a
  pair, the half in use lit. Another tab picked shows it whole, the split kept: either of its tabs
  picked again (still listed as a pair), the window splits as it was; so too on coming back to the project, and after
  the app restarts.
- **Tabs drag.** A tab dragged along the side goes where it is let go of, the others sliding aside;
  ⌘1–⌘9 follow the order. The rail's button and tabs are one tile size, lit under the pointer.
- In a split window a click in a half makes it the one in use: it has the page's toolbar; a tab
  dropped on it takes its place. The line between the halves drags to resize and double-clicks to
  even them. A split window shows one project.
- **A compact bar, and a toolbar of its own for a page.** The bar is one row, a compact
  titlebar's height: crumbs beside the window's buttons, 📁 the project ⌄ / the tab ⌄ (the
  project's menu: Open Folder…, every project, Close Project; the tab's: the project's tabs), and
  the window's buttons. Back, forward, reload, the address field, the page's size and comments
  moved to a toolbar over the page, there only when a page is shown. A terminal's menu (New
  Terminal Here, Show in Finder) works where its shell is now.
- The app's icon: the bird on a near-black plate, larger, without the glow and the rim that made
  it look dim in the Dock.
- **Nothing of one project reaches another.** A page a page opens (`window.open`) is of its
  opener's project, never of the one shown; an agent's first page is of its project from the
  start; a subscriber always names its project (`events/subscribe` without one is refused) and a
  tab of no one's is told to no one; a project's terminals are never ended to make room for
  another's; Show on another project's event (and the person's acts from the Event Center) go to
  that project first; an event whose id comes back in another project or after it settled is
  new, not dismissed; an owner is its project's id (a folder's name never makes two alike); a
  session's end takes its asks with it; a crumb's terminal stays inside the project (no `..`);
  what the last run left open is history once the project has a tab again. Settings are the
  window's own, listed in every project.
- **The window stays when every tab is closed.** It offers, centred and quiet as a menu, what opens
  a tab: New Page, New Terminal, Board, Open Folder…, each with its key as Settings sets it. Every
  other empty place says what would be there in one quiet line, with no glyph, frame or button:
  the tabs ("No Tabs"), the history, the Event Center, a search in Settings, a board column ("Cards
  ready for an agent").
- **The glass's levels are even steps**, Standard as a system window's (half the desktop through),
  Low and High a step either side, Off opaque.
- **The side shuts to a rail** of the tabs' pictures, its button where it was, instead of
  leaving the window. An agent showing a tab of a project the window does not show gives it its tab back there,
  without moving the window.
- **Every agent connected by itself.** Each time the app opens it puts its integrations in place
  for whatever agent is installed: the Claude Code plugin, and the window tool in Codex, Gemini
  CLI, GitHub Copilot, OpenCode and Hermes, each with the agent's own `mcp add` (OpenCode's JSON,
  as it has no such command). One the person removes stays removed. Cursor is no longer one.
- Settings' icon is a gear; a shortcut being recorded shows the keys held as they go down.
- `window --said --follow` ends on its own when the session that started it is gone: no follower
  is left behind waiting for the app.
- **The mini player only when you ask.** The window opens as an ordinary window and stays one
  when you click another app; the mini (the small floating preview) comes from its button in the
  bar, the yellow button or ⌘M, as a video's player shrinks to a corner. `LLXTERM_KEEP_EXPANDED`
  is gone with the old behaviour.

- **Projects are the scope of everything.** A project is a folder (the nearest one with `.git`),
  kept in the database with everything that is its own: its tabs, the pages they showed, its
  terminals' last screens, its board and its events. The window shows one project at a time,
  named left of the address: click it (⌃⌘P) for the projects used last, Open Folder… (⌘O) and
  Close Project (⌃⌘W). The tab list, ⌘1…⌘9, the history (⌘Y), Reopen Closed Tab and the
  address field's suggestions keep to the project shown; an agent working in another project
  never moves the window, its project gets a dot. A project comes back as it was left, after a
  restart too: its pages at their addresses, a shell in each terminal's folder with the last
  screen dimmed above. `llxterm open DIR` opens the window on a folder as a project. Every call
  names its project (`--project DIR`, `LLXTERM_PROJECT`, else the folder it runs in); `--as NAME`
  is an agent of that project. The plugin passes its session's folder. A new database
  (`llxterm.sqlite`) and protocol 3: nothing of the old owner strings is carried over.
- The tab's menu fits its kind: Reload, Duplicate, Copy Address, Open in Default Browser (also
  ⇧⌘O) for a page; Copy Folder, Show in Finder for a terminal; Close Other Tabs and Close Tabs
  Below for all.

- **Localix Terminal is the app, and the app is all there is to install.** It is the server: the window,
  the terminals, the board and the database live in it, and it serves one API on a unix socket.
  The `llxterm` command, `llxterm mcp` and the Claude Code plugin are thin faces of that API with
  nothing of their own. On macOS it is a regular app (Dock icon, menu bar built from the shortcuts,
  ⌘Q); the first call of an agent starts it through LaunchServices, in the background, and nothing
  an agent does takes your keys. Opened, it links `llxterm` into `~/.local/bin` and brings the
  window to you, with what the project had open (nothing left open, the window's start of a new
  tab; no terminal opens unasked). The Dock icon brings the window back;
  the main window's close button quits as ⌘Q does (as does the Dock's Quit, or logging out),
  asking first while terminals run a program. `install.sh` installs the app (macOS:
  `~/Applications`; Linux: the program, the command and a desktop entry, `llxterm open`).
- **Settings → Integrations** and `llxterm setup`: the command line, the Claude Code plugin
  (installed from the app's own bundle, of its version, and refreshed when the app updates), and
  the window tool as an MCP server in Codex, with one click; any other MCP host
  takes the entry _Copy MCP Entry_ gives (`llxterm setup mcp`).
- **The API describes itself**: `api/describe` gives every method with its params as JSON Schema,
  the events, and the window tool's description and schema, from one table the dispatch reads
  too. `llxterm mcp` is back as an MCP server on stdio whose one tool is that window tool. Only
  the user's own processes are served.
- Removed: the plugin's download of a program of its own version (it runs the app's), the
  `window/closed` event (the window no longer closes but to the mini, or by quitting), and the
  handling of servers of the older protocol.
- **No daemon apart from the app**: `llxterm status` and `llxterm quit` replace `serve status`
  and `serve stop` (`status` exits 3 when the app is not running); the methods are `app/status`
  and `app/quit`, the event `app/quitting`; the log is `app.log`. `serve` is the app's own
  launch, no longer listed.
- **The theme is the person's alone**: system, light or dark, for the window and its pages; no
  page or terminal changes it any more.
- **A bare bar**: no capsules round the buttons or the address; icons and words on the glass, a
  button lighting as the pointer comes. Only a button that is on and the address being typed in
  have a ground.
- **One glass for the window's chrome**: the bar, the tab list, a terminal and the board are the
  window's own glass in every tab. A page no longer runs under the bar, blurred by a material of
  its own that read in another colour than the tab list beside it: it starts below the bar.
- **Offers, at the moment they fit**: run Claude Code or Codex in a terminal of the window (opened
  as an agent, or typed in its shell) while its integration is off, and a bar under the strip
  offers it: _Add Plugin_ / _Add to Codex_, or _Not Now_, which asks again after a day, then three,
  a week, a month. Taken, never again. The bar is one component any part of the app can offer
  through. A terminal shows the mark of the agent in front, typed in its shell too.
- **Only what fits the tab, and a bar that stays still**: back, forward, reload, the page size
  and comments are a page's; over a terminal, the board or the settings they fade out where they
  stand, their room kept, so nothing in the bar moves as the tabs change, and the menu bar greys
  them. Over a terminal, the board or
  the settings the address field takes an address for a new page.
- **The history opens every page again**, the browser too when none is open (it did nothing once
  the last page closed). A page the person opens (New Page, the history, an address typed over a
  terminal, Duplicate) is one ask of the desk, a page of the project's, wherever it comes from.
- **Shortcuts**: ⌘1…⌘9 show the project's tabs by place, and nearly everything the window does has
  a key (⇧⌘[ ⇧⌘] tabs, ⌘T new page, ⌥⌘T terminal, ⌘W close, ⇧⌘T reopen, ⌘L address, ⇧⌘A search
  tabs, ⌘R ⌘[ ⌘] page, ⌃⌘S sidebar, ⌘Y history, ⇧⌘E events, ⌘, Settings…). Each is the strip's
  own click, and the buttons' hints name their keys.
- **Settings**, a tab of the window: theme (system, light, dark), window transparency (off, low,
  standard, high), interface font, code font and the terminals' font size, all applied at once;
  every shortcut can be recorded anew, taken off, reset, or all reset, and a key another shortcut
  has asks before it moves. Kept in `~/.config/llxterm/settings.json`.
- A terminal takes a Mac terminal's keys: ⌘K clears it (a shell draws its prompt again at the
  top), ⌘← ⌘→ go to the line's start and end, ⌥← ⌥→ move by words, ⌘⌫ ⌥⌫ delete to the start and
  the word before, ⌘↑ ⌘↓ scroll to the top and bottom, ⌘A selects all.
- The side's search is a line of the column, no field drawn around it, with Settings, "+" and
  the button that hides the side beside it (hidden, the bar's button brings it back); a tab's hint names the key that shows it (⌘1…⌘8 by place, ⌘9 the last).
- A terminal running a coding agent shows the agent's mark in the side, its name, and under it the
  title the session sets (Claude Code's topic, for one), spinners left off. Any terminal shows its
  program's title there.
- The core names no agent's variables: what a terminal leaves out of its caller's environment is
  what the integration lists in `LLXTERM_SCRUB` (the Claude Code plugin's launcher lists Claude
  Code's session variables).
- Leaks and waste found in a review of the whole: a terminal whose program ended, or whose tab the
  person closed, gives its place to a new one at the limit (now 16) instead of refusing it, and
  two starts never take the last place together; a session is closed once, so no reaped id is
  signalled; the change feed keeps its consumers' cursors once a page, not once a notice, and
  the store commits without waiting for the disk (WAL, `synchronous=NORMAL`); the Event Center
  writes its journal only when what it gathers changed; the board's actions from the window run
  off its thread, in order; a card's history keeps its first step and the latest 200; an owner
  that never calls again holds at most 200 notes; comment pictures are pruned as screenshots are;
  the local file server stops writing to a client that stopped reading and serves no file over
  64 MB; an idle terminal's reader wakes once a second, not 30 times; a connection over the
  daemon's limit is told why; the environment goes with a call only when it opens a tab or names
  a program, read from the call, not from words in it.

- The desk knows no model and no agent. `goal` and its decision model (Jev over OpenRouter, Claude
  Haiku through Claude Code), the check of a card handed in, `llxterm key`, `llxterm mcp` and the
  plugin's MCP server are gone: the desk makes no network call and holds no key. Every agent drives
  it from its shell with `llxterm window`, and an integration (the Claude Code plugin today) is its
  own side of it. A card handed in goes to Review as it is; only the person accepts.
- A page is acted on by the refs of its outline (`[e12]`): `click` (one ref or several, in order),
  `fill` (`{"e4": "text"}`, `{{secret:NAME}}` typing a saved secret) and `select`
  (`{"e7": "Large"}`). A ref that is gone or covered stops the rest and says so.
- A call with a field the `window` tool does not know (`goal`) is refused with the fields it takes,
  and nothing is done, where it used to be ignored.
- `llxterm window --board` prints the project's open cards from `.localix/board.json`, with no daemon: what
  an integration gives an agent as it starts. The Claude Code plugin's `board` skill loads with it.
- The Claude Code plugin works through the CLI: its skills allow `Bash(llxterm:*)`, its worker
  calls `llxterm window`, and a worker's call on the board without its name as `who` is refused
  with the name to pass.
- `LLXTERM_PROJECT` names the project a call belongs to, when it is not the one around the
  current directory.
- The Event Center: a bell in the window's toolbar counts what waits for you, and opens a list of
  it, each with its buttons: a card handed in (Accept, Open Board), a blocked card (Unblock), a
  terminal whose program ended (Show, Close); any of them dismissed until
  it changes. It is gathered from what the desk holds, so it is never out of step with the board
  or the tabs.
- The agent asks the person on a tab (`ask` on `act`/`interact`, any kind of tab): sign in, a code,
  a decision. It waits in the Event Center until they press Done, which reaches the agent as their
  note; one a tab, taken back with `""`, gone with its tab. The bell counts only what wants the
  person (an ask, a card to accept, a blocked card, a program that failed);
  what ended well is listed without counting.
- After a long turn (30 seconds or more), the Claude Code plugin leaves one line in the Event
  Center that the session waits for you, with the first line of Claude's answer; the next turn
  takes it back. `ask` with no tab says the same for any agent.
- The board has a Discarded column, last: what the person gives up, from any column. The agent
  hears it as a move, cannot take or change a discarded card, and reads it named in the board's
  snapshot.
- Every menu of the window is the system's: a panel's page names its own items (a card's Open,
  Move To, Discard, Delete; the terminal's Copy and Paste) and the window shows them, with lines
  and submenus, handing the pick back to the page. The board's card shows its status as a pop-up
  button and is deleted from a trash icon in its header.
- "+" opens a New Page even when the window holds only a board or a terminal.
- The Event Center and the history menu open under their buttons, their right edges on the
  buttons', not under the whole strip. Clear All empties the list at once: the window was not told
  when nothing was left to show.
- A tab the person closes no longer wakes the agent: it reads so with its next call.
- A new page no longer flashes white over a dark window: until it has drawn, the window shows
  through it in the system's light or dark, and the page draws over it, the first page of the
  window too.
- `interact` refuses a field the tab does not take (`op` on a page, `input` on a board) with what
  it takes and how to do it there, where it used to do nothing and say the page had not changed.
- A subagent passes its name on the board itself, as its task gives it.
- The Claude Code plugin's mod uses no classic hook and no prompt content, which an organization's
  security default keeps from the plugins a person installs: a worker's name is kept as it is
  spawned, a worker that ends with its card in Doing is sent word to finish it, and the project's
  tabs close as the session ends, all from the mod's own events.
- A terminal no longer carries the session of the agent that opened it (`CLAUDECODE`, `AI_AGENT`,
  `CLAUDE_CODE_SESSION_ID`, `CLAUDE_PROJECT_DIR`…): a `claude` started in it is a session of its own,
  of the directory it runs in, not a child of the agent bound to its project.
- An `op` on a page that names a field the call carries (`"op": "script"` beside its `script`) is
  let be.
- A page the desk cannot read (an SVG, an image) answers at once that it is one, where it used to
  wait five seconds for a reader that never comes. `wait_for` finds a control's name and a field's
  value too, as the outline shows them.
- One change feed under the desk: what changes is recorded once, by whoever owns it, and every
  part that cares (the notes to the agent, the Event Center, the board's file) reads it at its own
  pace. It is kept in a SQLite database (`~/.local/share/llxterm/desk.db`, moved with
  `LLXTERM_DATA`) with the boards and the Event Center's journal, written in the same transaction
  as the change it announces, so after a restart each reader goes on from where it was. The
  architecture is described in `docs/architecture.md`.
- The Event Center keeps a journal: every event it showed, with what you did with it (seen,
  dismissed) and when it settled, kept a month; what you saw and dismissed outlives a restart.
- A board: a kanban board of cards in the window, `b1`, one per project, kept in the desk's
  database and written out to `.localix/board.json`. The agent plans cards (`add`), takes one into Doing (`take`), hands it in
  with a note of what was done (`review`), or blocks it with what it waits for; the person drags
  cards, comments, edits, accepts a card into Done or sends it back to the top of Todo with what is
  wrong, and that reaches the agent as comments do. Each worker has at most one card in Doing, and
  only the person moves a card to Done. The board is a kind of tab: `open` with `kind` board,
  `interact` with an `op`; no new command.
- Backlog, a column before Todo: a card the person writes down lands there, and the agent puts an
  idea there with `add` and `"to": "backlog"`; nobody takes a card from it, and the person moving one
  to Todo makes it work.
- Subagents on the board: `who` names the worker, and in Claude Code the plugin sets it from the
  subagent's task, so a subagent acts on its own cards alone. The plugin adds a `worker` agent that
  works one card and a `board` skill; a card sent back that a running subagent had goes to it; a
  subagent that stops with its card in Doing is asked once to hand it in, release it or block it,
  and the main agent hears of it if it stops again (the main agent too, with the plugin's
  `finish_cards` setting); a session starts knowing the board; the line
  above the prompt shows who has which card and what waits for review.
- Terminals are on the window's glass too, as the board is (a solid ground where transparency is
  reduced, and off macOS).
- A clear page on the window's glass (the board, a terminal) is pictured on the window's background in the
  mini preview.
- The window's bar and side keep the window's own light or dark look over every tab: a dark page
  no longer paints them its colour. They follow the system's appearance, or the theme Settings
  name, when it changes.
- **What an agent sees of a page is its own.** The outline of a page no longer lists the window's
  other tabs (`- tabs: ... (this is wN)`), which were other projects' too: `list` names an agent's
  tabs. A page is opened in the window as it is (the old `show` override of one call that closed a
  window open the other way and opened it again is gone).
- **`reopen` follows the project the person last went to**: a project an agent only called is not
  marked as used; what the window shows is.
- **Calls that name what they do not take are refused, with the reason, rather than dropped.** In a
  `tabs` entry of `open`, a field no call has (a typo in `command`) is refused with nothing opened.
  On the CLI, `--follow` and `--json` without `--said`, a JSON argument with `--end`, `--said` or
  `--board`, `status` or `quit` with any argument, `llxterm secret NAME` typed on a terminal, and
  `--as` or `--project` followed by another option, exit with code 3 and say why. `--said --json`
  still follows, as before.

## 0.1.5

- Page sizes: the size button in the window's toolbar frames the page shown as a device (iPhone SE,
  iPhone 15 Pro, Pixel 8, iPad Mini, Laptop, Desktop), in the middle of the window, or lets it fill
  the window again; Rotate turns a size. Each tab keeps its own. The agent's `size` takes the same
  names, `mobile`, `tablet`, `WIDTHxHEIGHT` or `window`, and frames the page instead of resizing the
  person's window. A size larger than the window is drawn smaller to fit it, as a browser's device
  view does, and the page still lays out at that size; screenshots of it are cut right. `desktop`
  is now the Desktop size, 1440 × 900.
- The agent no longer sizes the person's window: the `resize` action is gone (it could push the
  window past the screen's edge). A call to it says to give the page a `size` instead.
- Comments work in a modal dialog (a cart, a sign-in): the card opened under the dialog, where the
  page's inert rest took no typing. It now opens inside the dialog, on top of it, and Escape in
  it closes the card alone; a mark of a part of a dialog that closed goes with it.
- A comment comes to Claude Code as one message: its picture's path came as a turn of its own.
  `window --said --follow` writes each note at once, and `--json` prints each one as a JSON string
  on a line of its own, which the plugin reads whole.
- A narrow window keeps its toolbar in order: the address field gives way first, then the buttons
  that no longer fit go into "»", the system's menu of them, as Safari's do. They no longer slide
  over the address field.

## 0.1.4

- The mini no longer goes missing on the desktop after a full-screen app leaves full screen and
  comes back: macOS left it on that app's Space alone. Going to another Space now puts it on
  every Space again.
- A closed window is let go of: each one stayed in the window server, invisible, for the rest of
  the daemon's life. AppKit's own observers of the window, from before it became a panel, made
  its teardown stop halfway (and the log say an autorelease pool was drained twice).

## 0.1.3

- Closing the window takes a moment again, not seconds: the window's own thread no longer waits
  on itself for its list of tabs. The pages of a closed window are now forgotten too, and their
  owners hear `tab/closed`.

## 0.1.2

- While the person comments on the pages, the agent's actions that would move a page (a click,
  typing, keys, a load, a goal's steps) wait for them, up to 60 s, and then answer that the person
  is commenting. Scripts are not held. Send, turning comments off, or collapsing the window gives the
  turn back; Send now ends commenting too.
- The strip says whose turn it is, in quiet words at the end of the address field: "Agent is
  working", "Paused while you comment", "Agent is waiting for you".
- A new look for the strip: monochrome, buttons in shared capsules, thin icons drawn as SVG instead
  of text characters, the address field always centred, larger project pills that count their tabs,
  and tabs in the same style.
- The Claude Code plugin hands the OpenRouter key from its settings to the MCP server, so `goal`
  works with a key given only there. An unfilled setting is no key.

## 0.1.1

- Linux: a terminal draws as soon as it opens and after it is shown again. It showed one character
  until the window was resized: xterm paused while hidden and never heard it was back in sight.
- A page's `keys` type into the focused field: a character goes in at the caret with the `input` the
  page hears, Backspace and Delete erase, Ctrl+A selects all. They reported keys pressed and typed
  nothing.
- An argument of the wrong type is refused with what it takes (`"read": "h1"`), not read as absent.
- The Claude Code plugin asks for the OpenRouter key when it is enabled: optional, kept in the system
  keychain, and needed only for `goal`. A key in the environment still comes first.
- Linux: the history and "+" are GTK's own menus, under the button and over the page. The history
  list drawn in the strip took the pages' place there, and closing it left the window blank; "+"
  had no menu and always opened a page. The address field's suggestions no longer take the window
  on Linux either.
- The daemon's `daemon/stopping` reaches every subscriber before it exits.

## 0.1.0

- Release builds for macOS (Apple silicon and Intel) and Linux x86_64, from a tag, each archive listed
  in the release's `SHA256SUMS`. `install.sh` installs the latest in one line; the Claude Code plugin
  runs a program of its own version, downloading the release build the first time when none is on
  `PATH`.
- The tabs' row reads on a light page while the Mac is in the dark appearance: it takes the ink of the
  page under the strip, as the toolbar and the projects did; it was light words on a light bar.
- A page's native dialogs never block it and are never agreed to on its say-so: `alert` is noted,
  `confirm` and `prompt` are answered Cancel unless the call says `dialog: "accept"` (`dialog_text` for a
  prompt), in a goal too. What a page tells besides its content follows the call's report under "The
  page said", and reaches a goal's decision model: a dialog and its answer, words announced in a live
  region that may be gone by the next look (a "Saved" toast, each time it shows), a field that did not
  keep what was typed. A live region with controls in it (a feed marked `aria-live`) is content, not an
  announcement.
- A field the page refused reads `[invalid: why]` in the snapshot: `aria-invalid`, or a form the browser
  would not send for it (its own bubble is never seen in the window), with the page's message.
- An action waits for the requests it started (a search's results, a save) up to 2 s, instead of
  returning while they are out; a request repeated at a steady pace (a poll) no longer keeps a page busy,
  and the page's own site is its registrable domain (`api.shop.com` is `www.shop.com`'s).
- A click on a control an overlay still covers, or one not enabled yet, is tried again for 0.6 s before
  it is refused.
- Typing reads the field back: one whose script rewrote or refused the value (an input mask, a box that
  reads keys) is typed again a key at a time. A date field takes `Nov 5, 2026` or `05.11.2026` as
  `2026-11-05`. Zero-width characters inside words are dropped from what is read.
- A goal pays, orders or deletes only when its own words ask for it: such controls are held back
  otherwise, and the report says so, one line per reason. Only what the goal asks to do counts, not
  how to tell it is done ("done when the order shows" asks for no order), nor what it says not to do
  ("without booking"). A control is read by its verb ("Edit Buy oat milk" edits). It never clicks the
  same paying control twice once it acted, nor one an earlier goal in the tab clicked, unless the goal
  asks to do it again; the report names each step that may have paid, deleted or sent something.
  Enter in a field sends its form, so it is held back with the form's paying or deleting control,
  and counted as clicking it when it is not.
- A goal no longer offers to type the values it already typed into a password field (it reads as dots)
  again, nor trades them between fields; a field the page refused is offered its other values.
- The helper's report ends with what the model was asked: `Model: 5 decisions, $0.0006, 1.9 s.`
- Secrets: `llxterm secret NAME < FILE` saves one (0600); a goal's `values` and a terminal's `input`
  name it as `{{secret:NAME}}`. The daemon types the value, and every answer shows `{{secret:NAME}}`
  where it would be, as typed, in an address, in JSON or in base64; a goal's decision model never sees
  it. What a goal's model is sent has credential shapes masked (provider keys, bearer tokens, a
  password in an address, a value assigned to a credential's name).
- The expanded window collapses to the mini when the person clicks in another app (macOS): the
  window never takes the app's focus, so a click elsewhere is what losing it means.
  `LLXTERM_KEEP_EXPANDED=1` keeps it open beside their work.
- A benchmark of the goal helper (`bench/`): tasks on the demo sites run through the desk in a real
  window, scored by a check of the page's state (`51/54`), with steps, requests, cost and time, one row
  per run in `bench/SCORES.md` and each run in `bench/runs/`. Paid, so only with `LLXTERM_BENCH=1`.
- A goal's helper presses keys (`PRESS_KEY`, from the one list a call's `keys` take, `view::KEYS`) and goes
  to an address among its `values` (`GO_TO`), through the same paths as a call's `keys` and `url`; on a
  terminal it presses keys too. It stops on the third try in a row of an action that changes nothing it
  can read, and chooses BLOCKED for an error its values cannot fix.
- `llxterm key < FILE` saves the OpenRouter key a goal needs (0600), read when `OPENROUTER_API_KEY` is
  not set: an agent's host often starts the MCP server without the person's shell variables.
- The MCP server takes over a new build of itself while idle (`exec` on the same pipes) and tells the host
  `notifications/tools/list_changed`; a build that does not answer `--version` is refused.
- Pages the window no longer has (the person closed it) are forgotten, with `tab/closed`, instead of being
  listed with no page behind them.
- A terminal's `wait_for` waits for the program's output, not the echo of the typed input.
- `ArrowUp` and the other names a page takes are terminal keys too.
- One daemon per user: the lock and the socket are at a fixed per-user place that `LLXTERM_HOME` and
  `TMPDIR` do not move (`LLXTERM_HOME` now places only the log, screenshots and comments). A second
  `serve` exits 0 and prints nothing. `LLXTERM_NO_WINDOW` is honoured by `serve`.
- Protocol v2 between the clients and the daemon: JSON-RPC 2.0 with `initialize`, ids and pipelined calls,
  an idempotency key per call, notifications by subscription, a screenshot as bytes on the connection, a
  request's panic as that request's error. The CLI is a v2 client; `window --said --follow` subscribes to
  comments instead of polling, and a comment is kept until acknowledged. An older daemon is reported, and
  `serve stop` still ends it.
- The owner of a `window` call from the command line is now found from `CLAUDE_PROJECT_DIR` when Claude
  Code sets it (as the MCP server does), else from the current directory, so both reach the same tabs.
- `llxterm mcp`: a stdio MCP server with the tools `open`, `act`, `look`, `screenshot`, `tabs` and
  `comments`, one persistent connection to the daemon that is pinged, reconnected and subscribed again by
  itself, calls asked again with their idempotency key, a goal's steps as progress. The Claude Code plugin
  starts it (`.mcp.json`), and its skill prefers the tools, the command line being the fallback.
- Initial release.
