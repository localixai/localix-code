# The window's look, motion and words (UI)

How every part a person sees is drawn, how it moves and how it reads. This covers the native frame
and glass (AppKit), the strip, the side, the nav, the menus and suggestions (HTML in WKWebViews),
Settings and notices. Every visible change keeps these rules, in every state of
[the matrix](#the-matrix).

The rules come from Apple's Human Interface Guidelines and AppKit documentation for macOS 26,
the WWDC25 design sessions, measurements of the system on macOS 26.6, and WebKit's own sources.
Where Apple states a rule, it is followed. Where Apple gives no number, the number here is ours,
and it is marked *ours*. Don't change an Apple rule to fit a design. Change the design.

## The matrix

A change is done only when it looks right in each of these states, alone and together:

| Axis         | States                                                                  |
| ------------ | ----------------------------------------------------------------------- |
| Appearance   | light, dark (the person's theme, or the system's when it follows it)    |
| Transparency | glass at each level (Low, Standard, High), solid (Off)                  |
| Window       | windowed, full screen, tiled                                            |
| Focus        | key window, inactive window (another app or window is key)              |
| Accessibility | Reduce Transparency, Increase Contrast, Reduce Motion                  |
| Accent       | any the person chose: none reaches the window (its accent is the ink)  |

Ask the person to look, or take a `window/call` screenshot of a tab (`apps/desktop/scripts/api.mjs`). Compare against Finder,
Safari or System Settings side by side when no number decides.

## Layers

The window has two layers, and nothing mixes them.

- **Content.** Web pages are opaque. Their colours are their own, and the chrome never tints
  them: what an agent sees in a screenshot never depends on the glass. The app's own panes (a
  terminal, the board, Settings) may lie clear on the glass, with their words held to the same
  contrast as the chrome's.
- **Chrome.** The strip, the side, the nav and the menus float over the content, on the
  window's glass. Chrome is always in the window's theme, never in a page's colours.
- No glass on glass. A thing on the chrome (a row, a field, a button) uses a fill, never another
  material or blur.
- **What the strip lifts over the pages stands on the window's own glass** (owner, 2026-12-03:
  the dialogs were "grey", unlike the composer): the dialog's card, the search's list, the
  strip's menus and the Event Center, the address field's suggestions. The window's ground is
  laid again under it natively, the same material and coat (`pane.rs`, `frame::Glass`), so it
  is exactly the window's tone, as the composer is, in light and dark, at every transparency
  and solid where the window is; the page draws it clear and frames it with the composer's line
  (`--surface-edge`) and a soft shadow. The page says where it is and how round (`glass x y w h
  r [bottom]`), one at a time, the dialog first. A notice or an inspector field is solid with a
  hairline. Nothing takes a CSS blur of its own over the glass, and nothing floating is a grey
  card of its own.

## Glass

The glass is one native `NSVisualEffectView` behind the whole window (`frame_macos.rs`), with
one neutral coat over it (an `NSBox` fill). The chrome pages are clear over it.

- **Material by purpose, not by look.** Light uses `sidebar` (7). Dark uses `hudWindow` (13).
  Blending is behind the window: the desktop shows through.
- **The material stays active** while another app is key. An agent may work in a window the
  person only watches, and an inactive material paints flat grey. The chrome shows that the
  window is inactive instead ([Focus and selection](#focus-and-selection)).
- **The coat is neutral**: near-black `#070707` or near-white `#f7f7f7`, at the alpha of the
  person's level (`frame::coat`). It is never a hue, a page's colour or a gradient.
- **The levels are set by what the words need**, not by taste. The dark material over a bright
  desktop is a mid grey, so the dark coat covers 85% (Low), 70% (Standard) and 40% (High): over
  such a desktop the quiet ink (`--ink-2`) keeps 4.5 to 1 at Standard and Low, and at High the
  main ink keeps 4.5 to 1 and the quiet one 3 to 1 (WCAG 2, 1.4.3 and 1.4.11). The light
  material over a dark desktop is a mid grey (about `#d4d4d4`), a dim window that washes out
  every ink and tint, so its coat is 80%, 60% and 30%: at Standard the ground lands near the
  system's light window grey (about `#e7e7e8`).
- **A terminal's colours are read on the window's ground**: a program picks them for a dark
  terminal or a light one, not for this window, so each is darkened or lightened until it
  keeps 4.5 to 1 with the ground (half of that for dim text).
- **No decoration over the glass.** No pools of colour, sheens, vignettes, noise or gradients.
  Apple says to remove custom backgrounds from toolbars and sidebars and let the material speak.
  Decoration reads as dirt on a light desktop, and as a fake wallpaper in full screen.
- **Solid when it must be.** The glass turns solid, as the person's Off is, in each of these:
  - Reduce Transparency;
  - Increase Contrast;
  - full screen, where no desktop lies behind the window to sample.

  One rule decides it: `frame::glass_level(chosen, solid)`.
- **Pages are told, never guess.** WebKit has no `prefers-reduced-transparency`. The app marks
  each page with attributes (below), and the pages style from them.

## What the pages are told

The app tells the pages the window's state through attributes on `<html>`. It sets them through
`Deck::say`, again on every refresh, so a page loaded again has them back. A page never infers
these from its own events.

| Attribute      | Meaning                                                              |
| -------------- | -------------------------------------------------------------------- |
| `data-glass`   | The window is glass: the page is clear, the material shows through.  |
| `data-reduced` | Reduce Transparency: every ground is solid.                          |
| `data-full`    | Full screen: no window buttons, so the crumbs take their room.       |
| `data-inactive`| Another window is key: the chrome recedes (below).                   |
| `data-part`    | Which part this page is: `strip`, `side` or `nav`.                   |

Add a state here, not as a page's own guess. WebKit's `:window-inactive` matches, but it never
restyles an element already drawn, so the window's focus is told the same way
(`Deck::tell_frame`, on every focus change and refresh).

The app's own pages are built through `tab_view::build_own`, which sets WebKit's system
appearance (`platform::system_appearance`). Their `-apple-system-*` keywords then answer the
person's accent and the system's selection and focus colours, never a site's fixed values.

## The frame

- **The titlebar** is an empty unified-compact `NSToolbar`. AppKit centres the window's buttons
  in it and keeps them there through every resize. The strip draws the toolbar's contents under
  it.
  - `fullSizeContentView`, a transparent titlebar, a hidden title, no separator.
  - The strip's bar is 38 pt (`strip::BAR`). The nav is 40 pt (`strip::NAV`).
- **The window's buttons** are the system's: 14 pt, 23 pt apart, 12 pt from the left edge in a
  compact toolbar. The strip keeps 78 pt clear for them (`html[data-glass] #bar`). Never cover
  them with a page that takes their clicks.
- **Full screen** is the system's (the green button, ⌃⌘F, tiling):
  - the empty toolbar is let go, so no blank band covers the strip;
  - the pages are told `data-full`;
  - the glass turns solid;
  - leaving it puts back the frame the person had.

  Don't build a full-screen mode of our own.
- **A session's documents** are a row of tabs over their pane, 32 pt tall (`strip::DOCS`), as
  wide as that pane and no wider:
  - it is the strip's own row of tabs (`.t`), each as wide as its name needs, 220 pt at most;
  - the document in sight has the shown tab's neutral fill; the others are `--ink-2`;
  - a tab that shows a file (a file in the editor, a page named for the film, sound or picture
    it shows) has the picture the tree gives that file, 14 pt, in its own colours: not dimmed
    as a line glyph is, but in a window that is not the key one. Every other tab keeps its
    kind's line glyph;
  - a tab's close button shows on the one in sight and on the one pointed at;
  - a hairline closes the row; the row is not there when the session has no document;
  - the side header, centre tabs, and chat tabs share the 32 pt band (`--pane-tabs`). A
    terminal or file starts right under its tabs, without an empty band or a second hairline.
    Every other pane's second row is one height, `--pane-tools` (a browser's toolbar, 40 pt),
    so its controls line up across the window: the side's first row (the sessions' search; the
    project's folder with its menu, "⋯"; the branch), a diff's header, and the chat's corner of
    quiet conversation actions. A row that heads tools over other content (a browser's
    toolbar, a diff's header) is closed by the tabs' hairline (`.pane-seam`); the side's first
    row and the chat's corner have none, since what they head (a list, a tree, the
    conversation) starts on the same ground under them;
  - a tab that shows a file (an editor's, a page named for a file, a diff) has that file's
    picture from the tree, in its colours;
  - it lies over the pages and is no titlebar: a press on its empty part moves nothing;
  - a tab dragged along it is a card (`--card`, the inner hairline) that follows the pointer
    within the row; the others slide aside as its middle passes theirs (a fade in place under
    Reduce Motion), the row scrolls while it is held near an edge with more past it, and let
    go it settles into its place. A press that moves less than 5 pt is a click, and Escape
    puts it back.
- **The status bar** is the window's foot, 24 pt (`strip::STATUS`), under the side and the
  panes, a hairline over it; a window with no side (GTK's column) has none. It is a page of the
  strip's (`data-part="status"`), told its project's own Git from the first, whether or not
  the side shows its Git view. Its parts are one sideways row (`.across`): in a narrow window
  it scrolls, and no part narrows or loses its words. Every part is a quiet button of
  20 pt, a 14 pt glyph and 11 pt words in `--ink-2`, `--ov-2` pointed at, the keyboard's ring
  inside it, its tooltip saying where it goes, with its key where it has one:
  - on the left, the cup (Buy Us a Coffee: the lab's tip page in the person's browser, as the
    app menu's item; the one place in the window that asks for support) and Settings, both
    `.btn.plain.ico`; then the shown project's branch (its name, else HEAD's commit; ↑ to push,
    ↓ to pull), which shows the side's Git, and, while anything is uncommitted, the count of
    changes (each file once, as the chat's changes chip counts them; its name says "N changed
    files"), which opens Git Diff. A folder that is no repository shows neither;
  - on the right, what runs for the whole app out of sight, one item each from one list
    (`status_items.rs`; a new process adds its item there and never draws one of its own):
    localixd, its version ("localixd 0.4.0", the daemon glyph), "Installing localixd 0.5.0…"
    with the working ring while an install or an update runs, its dot `--orange` while an
    update failed, each opening Settings; it shows from the app's start, once the copy chats
    will use is found (looked for off the window's thread, never installed or started). Then
    the project's sessions at work ("2 working") or waiting on the person ("1 waiting", its
    dot `--orange`, these first), which shows the first of them, and Terminal, which shows the
    session's terminal as ⌃` does, or opens one where it has none.
- **Tiling** is the system's. The window allows it (`FULL_SCREEN_PRIMARY`).
- Don't draw window controls of our own. A copy that doesn't match exactly makes the app feel
  broken.

## Colour

All colours are tokens in `frame.css`, the one sheet every page is dressed in. A page doesn't
define colours of its own beyond its `--ground`.

- **Ink** is one ladder from the page's text colour:
  - `--ink` is 90%, `--ink-2` 82% (78% in dark), `--ink-3` 68% (62% in dark), of `--fg`
    (`#1d1d1f` in light, `#ececec` in dark);
  - `--ink-3` is for marks and numbers beside words (a line number, a shortcut), never for
    words that are read;
  - a step firmer under Increase Contrast.

  Text up to 17 pt keeps 4.5:1 against what is behind it; aim for 7:1 for small text.
- **Fills** mix `currentColor`, so one rule suits light and dark: `--ov-1` 5% to `--ov-4` 20%.
- **A control is framed, not filled** (owner, 2026-12-03: "like our composer, not grey"): a
  push button (`.btn`), a text field (`.field`, the address bar, Settings' search), a pop-up, a
  chip, an event's button, the dialog's card and a floating menu's frame stand on what is behind
  them with no fill: one point of `--surface-edge` at rest, `--surface-hover` pointed at, a
  field's `--field-on` typed in, and `--ov-1` while pressed, as the chat's composer is framed.
  The place's one accent (`.btn.go`) stays filled; an icon alone (`.btn.plain`) stays quiet with
  no frame.
- **Lines**: every separator, seam and divider is `--line` (the text's colour at 20% in light,
  16% in dark, 45% under Increase Contrast, fainter in an inactive window), 0.5 pt, or
  `.pane-seam` for a pane's header. No page draws a separator of another colour or weight.
- **Status colours** are tokens too, each with light, dark and Increase Contrast values:
  `--green`, `--red`, `--orange`, `--blue`. A comparison's tints derive from them: `--add` and
  `--del` for a changed line, `--add-word` and `--del-word` for the changed words in it.
- **The accent is the text's own colour**, never a hue and never the system's accent (the
  owner's choice, 2026-11-30): `--accent` is `--fg`, and words on it take `--on-acc`, the
  ground's colour, so the primary action is the ink with the ground on it in light and dark. It
  is used sparingly: the primary action, the selected row of a list. Never a focus, and never
  two strong controls side by side. A selection (`--acc-sel`) is a grey fill of the ink with the
  text as it was (`--on-sel`); in an inactive window the accent is the system's grey. A native
  menu (NSMenu) keeps the system's own highlight.
- **Each custom colour** has a light, a dark and an Increase Contrast value. A colour without
  all three is a bug.
- **Never colour alone.** A state also changes shape, a glyph or words.
- Prefer WebKit's system keywords where one fits (`-apple-system-label`,
  `-apple-system-secondary-label`, `-apple-system-separator`,
  `-apple-system-selected-content-background`,
  `-apple-system-unemphasized-selected-content-background`, `-apple-system-alternate-selected-text`).
  They track the system per release and per appearance. Increase Contrast reaches the pages only
  through `@media (prefers-contrast: more)`.
- Status colours (red, orange, green) are for status only, never for decoration.

## Type

- **The system font** (`--ui-sys`: `-apple-system`), or the person's interface font
  (`--ui-font`). No manual `letter-spacing`: the system tracks SF at every size.
- **Sizes** follow macOS's text styles:

  | Style    | Size / line | Weight   | Use                                       |
  | -------- | ----------- | -------- | ----------------------------------------- |
  | Body     | 13 / 16     | Regular  | rows, menus, fields, buttons              |
  | Headline | 13 / 16     | Bold     | a heading inside a panel                  |
  | Callout  | 12 / 15     | Regular  | the strip's compact text                  |
  | Subhead  | 11 / 14     | Regular  | a row's second line, captions, tooltips   |
  | Footnote | 10 / 13     | Regular  | the smallest text allowed; badges         |
  | Title 3  | 15 / 20     | Semibold | a Settings section                        |
  | Title 1  | 22 / 26     | Semibold | a Settings page's title                   |

- **Every size names its line** in whole points, from the table (a control that holds one line
  may take its box's height). Never a ratio: `1.35` of 13 pt is 17.55 pt, and a column of such
  lines drifts off the pixel grid. `apps/desktop/tests/typography.rs` checks the sizes and lines of every
  page's styles. Headings and short blocks of words balance their lines (`text-wrap`), and a
  face is never faked bold or italic (`font-synthesis:none`).
- Nothing under 10 pt. Avoid Light, Thin and Ultralight. Hierarchy is weight, size and ink,
  together.
- A long address or path truncates in the middle, and its whole text is in a tooltip.

## Size and shape

- **Hit targets** are at least 20 × 20 pt, and 28 × 28 by default. Adjacent buttons in a bar touch:
  their hit regions are contiguous, so a hover never flickers in a gap.
- **Control heights** follow macOS 26: small 20, regular 24, large 28 pt. The strip's buttons
  are 28.
- **Rows**:
  - work session rows are 36 pt with an unfilled glyph. A secondary line reports the
    agent or what needs attention; it does not repeat the pane kind. Other side rows are
    44 pt for two lines or 32 to 36 pt for one;
  - menu and suggestion rows 24 pt, with 5 pt padding above and below the list;
  - a row of the side's tree of files is one line, 24 pt: a 16 pt chevron where it is a
    folder, a 16 pt picture, the name; 12 pt further in for each folder it is under. The tree
    fills the sidebar body in the Files view, in place of the sessions and their search.
    Sessions, Files, and Git are equal-width tabs with one keyboard stop. Near the
    sidebar's minimum width, the longer label gets more room. Git groups changed
    paths into collapsible folders. It uses the Files view's icons, keeps status at the
    trailing edge, and opens a read-only diff when a file is selected. The diff aligns before
    and after in a wide pane and shows one column with two line-number gutters in a narrow
    one. Only edits carry a status tint, and raw Git headers are not shown. Tab labels
    do not take a text cursor; only actual text fields do.
    Settings stays at the bottom in both views. Only the rows in view are drawn, and a folder of more than
    2,000 entries ends in one quiet row that says how many more there are. A name is written
    in the row itself, in a field of the row's height (a new entry's in a row of its own at
    the head of its folder); what the app would not do is one quiet 11/14 line under the
    entry, gone at the person's next act in the tree. A carried entry is a card of its picture
    and name, lifted as a carried tab is; the folder it would go into is lit, and where it
    cannot go the pointer says so;
  - a separator is 11 pt tall with a hairline.
- **The side** is 248 pt by default, 200 to 480 pt when dragged, and never more than half the
  window. Shut, it is a 52 pt rail.
- **The chat composer** is the pane's foot; nothing sits under it. Its frame holds the field and,
  under it, the **foot row**, 28 pt: "+" (the window's menu: Mention a File types `@`, Use a
  Command types `/`), the mode chip (its glyph and name; full access marks the glyph alone in
  `--orange`), the model chip (the agent's mark, 16 pt, the model's short name, the reasoning
  level in `--ink-2`, one down chevron), a quiet tag for each boolean setting that is on (a
  press opens the model's menu), then the usage ring and Send at the trailing end. The row
  never wraps and nothing reaches under Send: each chip is measured in each of its forms in a
  hidden copy of the row, and when room runs out the tags go first (the rightmost first), then
  the model drops its reasoning word, then the mode shows its glyph alone; past that, the
  model's name is cut at its end, its mark kept. No other label is cut. The field starts two lines tall and grows to `min(200px, 35vh)`,
  then scrolls; in a short window it grows less, leaving room to read the conversation. Its
  placeholder says what it takes: "Ask anything — / for commands, @ for files" in a new chat,
  "Reply…" in one under way, "Type to queue…" while the agent works.
- **Send** is the composer's one accent (`.btn.go`, a 28 pt square). Empty and idle it is off;
  with words it sends (Return); while the agent works and the field is empty it is Stop
  (Escape, said in its tooltip), and with words it queues them (Return). Queued messages wait
  in a strip over the composer, one line each with Edit and Remove, the first with Send Now
  (and, with two or more waiting, Merge, which makes one message of them all: the words in order
  with a blank line between, each file once);
  they go in order as each turn ends. Stop, a failed turn or a reached limit pause the queue,
  and the strip says "Paused" with Resume.
- The composer sits directly on the window's material with no fill of its own. Its chips are
  quiet at rest, 24 pt tall with 12/15 words and 14 pt icons, `--r-2`, no fill; `--ov-2`
  pointed at and while their menu is open. Hover and focus change the field's border. The mode
  chip opens the window's menu, each mode with its one-line description as its `detail`.
- **The model's menu** is the window's own menu (`menuAbove`), opened by the model chip, a tag
  or ⌘. in the field, so it has the window's glass, keys and type-to-select and nothing of the
  page's. It is kept short, a line for each thing to choose: first the agents, each a submenu
  of its models, the agent in use and its model checked (an agent localixd lists by itself
  alone is one item that moves the chat there; models with no agent are one submenu, "Model:
  Opus 5.5"); once the chat has begun, another agent's submenu opens with the heading "In a New
  Chat" over its models, off. Then the reasoning ("Effort: High"), a submenu of its levels least
  to most whatever order the agent lists them in; then each boolean setting, checked when on,
  and each other choice as a submenu named with its value ("Agent: Default"). A list of more
  than 12 models from several providers (`Google/…`) is a submenu a provider, each named
  without it. A pick applies at once. No description and no second line. A model with no
  levels has no reasoning anywhere, and a "Default" level is not written on the chip.
- Command and file suggestions scroll inside the composer's own frame on the same glass,
  separated from the draft by one hairline, at most `min(240px, 40vh)` tall. A row is one
  28 pt line: its picture (16 pt: a command's or a source's line glyph, a file's or folder's
  picture as the side's tree draws it), the name with the matched letters in bold, then its
  description or folder at the trailing side in Subhead and `--ink-2`, a folder cut at its
  start so its last names show; a folder's row ends in a right chevron. The `@` list's top is
  two groups, each under its name in Subhead, semibold and `--ink-2` (as a menu's section
  heading), drawn only while both have rows: Context (Changes with the project folder's name,
  when anything is uncommitted; Terminal with its title, when the session has one; Commits,
  ending in a chevron, when there are any), then Files, the project's search; what is typed
  narrows both. A folder, and Commits, is a level: Return, → or a click opens it in place
  (Commits by Tab too), listing its entries narrowed by what is typed after the `@` (a commit
  by its subject, its short name at the trailing side, or by its name); over them the crumbs,
  28 pt under a hairline: Back (a 24 pt icon button), then `@` and each level opened in
  Callout (a folder's name, "Commits"), each a way back to its level, the last in `--fg` and
  semibold; Backspace with nothing typed after the `@` goes up one. Return or Tab on a file, a
  source or a commit, or Tab on a folder, attaches it as a chip and takes the `@` and its word
  out of the draft.
- **The draft's context** is a row of chips between the suggestions and the field, 8 pt over
  the field's text and on its left edge; it is not there while it holds nothing. It is the
  sideways row (`.across`) and never wraps. A chip is 24 pt, `--r-2`, the inner hairline and
  no fill at rest, `--ov-2` pointed at: a 20 pt place for its picture (14 pt), the name in
  Callout and medium weight, then the rest in `--ink-2` (`:12-20`, a folder's `/`), at most
  240 pt with the name cut at its end; the path from the session's folder is its tooltip, and
  a press opens it (a file in the session's editor at its line, a folder in Files). Pointed
  at or reached by the keyboard, its act takes the picture's place as a 20 pt icon button:
  Remove (×). The editor's file, or its selection, is a chip of its own, first and taken by
  default ("From the editor" in its tooltip); its act is Leave Out (the crossed eye). Left
  out, the crossed eye stays in its picture's place and its name turns `--ink-2`, until the
  editor's file or selection changes or the message goes; Include takes it back. A chip
  attached for the same file and lines stands in for it. Send works with chips and no words.
- **A source of the session is a chip too**: the uncommitted changes ("Changes", then the
  project folder's name), the session's terminal ("Terminal", then its title) and a commit (its
  short name, then its subject), each with its line glyph (14 pt) in the picture's place and the
  rest in `--ink-2` after a space. Its tooltip says what a press does ("Show the uncommitted
  changes of app"): the changes and a commit show the side's Git view (the side opened first),
  the terminal is brought in front with the keys. What it holds is read as the message goes,
  never when it is attached, so the agent has it as it is then; one the app could not read
  keeps the message from going, and the failed turn says which and why, with Retry.
- **Anything let go over the chat** (files and folders from the Finder or the side's tree)
  becomes chips; a picture goes with the message as itself. While a drag the chat takes is
  over it, a 2 pt line of `--focus` runs round the page 4 pt in, `--r-4`, over everything and
  moving nothing; it fades in and out over `--t-fade`.
- **A sent message shows its parts** as the same chips under its words, without acts; a press
  opens the file or shows what a source names, as in the field. A chat opened again reads them
  back from what was sent.
- **Paths in an answer open where they point**: inline code that reads as a path, a Markdown
  link to a path, a bare path with folders and an extension in the words, each with its line
  (`:12`, `:12:4`, `:3-9`, `#L3-L9`). The host is asked once the answer has settled, and only
  a path it found becomes a link; until then it reads as written, so nothing changes while
  words stream. A path found reads as the file it names, not as a link's words: a quiet chip
  (`--ov-1`, a hairline, `--r-1`) with the file's picture (13 pt), its name and its line in
  `--ink-2`, lighter under the pointer (`--ov-3`), monospaced when it was written as code; the
  path from the session's folder is its tooltip. A Markdown link's own words keep a link's look.
  A diff names its file by such a chip, its folder after it in `--ink-3`; a tool's locations
  are chips with no ground until pointed at. A tool's row that worked on a file names it as a
  short chip after its name: the file's picture, its folder's name and its own (`src/cart.ts`),
  the path in its tooltip; a click opens the file and does not fold the row. A picture a tool
  gave (a screenshot, an image it read) shows as a thumbnail on a hairline, at most 320 × 200;
  a click opens its file when the tool named one, otherwise it grows to the column's width and
  back. The chat's page may draw such pictures from their data (`img-src data:`) and loads
  nothing from anywhere.
- **Nothing in the chat turns.** A step at work keeps its kind's glyph and a band of light sweeps
  across its name (`Shimmer`, 1.8 s a sweep), as across Working under the last reply, a subagent's
  name at work and the plan's step in hand (a ring in the text's colour). When a chain settles,
  its summary rises word by word out of a blur in the call's place (`BlurWords`). Reduce Motion
  draws both still, in the quiet ink.
- **A chain of calls is one line** in the chat: its mark, what is at work (or the summary), the
  count while it works (2/5), how many failed and its time, and a chevron that shows while it is
  pointed at. A press unfolds its steps under it, in the chat, and turns the chevron down; a
  second press folds them away. Nothing opens over the chat. The steps keep to the column (a long
  command ends in an ellipsis), and every step that holds anything opens, starting under its
  name: a failed one, and the only call of a chain, open already. A row names its file once (Read
  and the file's chip, not "Read src/a.ts" beside it).
- **What a step holds is drawn as what it is**, on one surface (the faintest fill on a hairline,
  `--r-3`, at most 320 pt, scrolling inside; a wide line scrolls sideways): a file the agent read
  is its code, coloured by flowdown's highlighter line by line, its own line numbers in a quiet
  gutter; an edit is its patch, each line's number on its side, added and removed lines on
  `--add` and `--del`, a gap where a hunk skips; a command is what it was for, its line after a
  `$`, how it ended when it ended badly (Exit 1, at the right in red) and what it printed under a
  hairline, following its end while it runs, as ACP v2 tells a terminal in the session's
  updates (`terminal_update`, `terminal_output_chunk`); an agent that tells none leaves a
  command its line alone. Words a call gave back read as an answer does, smaller; plain output,
  and what a call was asked when it gave nothing else, sit under a quiet label (Output, Input).
  A long text shows its first 200 lines and one row for the rest.
- **Subagents** are what the daemon says of them: ACP's own `subagent_update` and
  `session_message` (ACP v2's own, asked for by no capability), or a harness's work it marks
  `ai.localix/subagent`. Where one began (the moment it was said to start, or its launching call)
  it is a row of its own, as a tool's: its state, its name, what it was asked in the quiet mono,
  Background as a word on a hairline when it runs on, its steps, and a chevron; a click opens its
  own work in place of the chat. What a subagent made never shows among the chat's own steps.
  The ones still at work are lines at the top of the composer's own frame, over a hairline,
  for as long as each says it works (a subagent outlives the turn that started it): one is a
  line that opens its work, more fold into one line that counts and names them and opens to a
  line each. A subagent that offers to be stopped has a Stop icon at its line's end and at
  the end of its trail; it stops that subagent's work, never the chat's turn. Inside one, a
  trail at the top leads back: Chat, each subagent above it,
  then itself with its state and what it was asked; Escape goes one step up. Its work is what it
  was sent and what it sent back, and its own steps as they happen. The composer stays the chat's while a
  subagent's work is shown.
- A failed reply shows its reason and Retry once, in the conversation. Errors from
  changing a session setting use a bounded notice above the composer without taking focus.
- **The composer's status line** (an agent that could not start, localixd being installed, a
  chat switching agents) is one row at the top of its frame: the mark, the words on one line
  that scrolls sideways however long they are (`.across`, an edge with more past it fading),
  and its buttons at the end, always in their place. It never wraps.
- Conversation and composer share a reading column. The person's message uses the same
  corner and edge as the composer, with a faint ink tint rather than a solid card.
- **The usage ring** by Send is all of usage in one control: 14 pt, filled with the share of
  the context in use, no figure beside it, an empty ring when the agent gives no context size or
  nothing is used yet; `--ink-2`, `--orange` from 75%, `--red` from 90%. Pointed at or reached by
  the keyboard it shows this chat: the context (`69% · 176K / 256K tokens`), the last turn and
  this chat's totals, each a figure with a dim line under it, and Compact Now when the agent
  offers `/compact`. Pressed, it opens the usage panel with every agent's plan windows, each a
  quiet row (its name and share, a thin bar, when it resets). The composer's row has no plan chip.
- **Near a plan limit** (a window at 80% or more), one line over the composer, its clock on "+"
  and its × on Send: the clock in `--orange` (`--red` from 95%), `Approaching weekly usage limit`
  (`Weekly usage limit reached` when full), dim `Resets Mon, Dec 7, 9:00 PM`, Details (opens the
  usage panel) and ×, which hides it until the figure changes.
- **The chat's corner** has New Conversation and History, both icon buttons. History is the
  window's menu under its button: the project's chats newest first, up to 30, one item each
  with its title and, as its second line, the agent and when it changed ("Working" while it
  answers); the one shown is checked, "No History" when there is none. The session's shell is
  reached from the sidebar and the tabs, not from the chat.
- **Glyphs** are line pictures on a 16 pt grid: a 1.4 pt stroke with round caps and joins,
  no fill, in the ink of their control. Lines that meet are one path, never one shape laid
  over another: the ink is not opaque, so a shape painted over a second shows a brighter spot
  at each crossing. A mark that sits on a glyph (the bell's dot) is given a gap of the ground
  by cutting the glyph away around it, not by a ring of a colour, which would show on the
  glass.
- **Radii** are tokens (`--r-1` 4, `--r-2` 6, `--r-3` 8, `--r-4` 10, `--r-5` 12, `--r-pill`). Nested shapes are
  concentric: the inner radius is the outer radius minus the padding between them, never more.
  A capsule's radius is half its height.
- **Hairlines** are 0.5 pt at 2×: `--sh-hair` round a floating surface, `--hair-in` inside a
  control or a row. Both turn a full point under Increase Contrast and lighten in an inactive
  window.
- **Spacing** keeps a 4 pt grid: 8 between related things, 12 to 20 between groups.
- **A row that holds more than fits scrolls sideways** (`.across`): it has no bar of its own,
  an edge with more past it fades over 24 pt, a wheel turned up and down moves it, and the
  chosen item is kept in view. A row never wraps, narrows its items or puts the rest under a
  menu, and a name in it is never cut. The window's row of documents, the status bar's items,
  the side's bands (the Git view's repository and branch, the Files view's folder), the offer
  bar's sentence, the search's scopes, the chat's Git chips and the Store's tabs, categories
  and facts are this row. What a row's place acts on stays put at its end, out of what
  scrolls (the Git view's sync and More, an offer's buttons, a status line's). A button in
  the row draws the keyboard's ring inside itself, since the row clips what is outside it,
  and a hairline over or under the row is its holder's, so it never fades with the items.
- **Elevation** has three steps, each with the hairline:
  - `--sh-hair` for every floating surface;
  - `--sh-pop` for popovers;
  - `--sh-lift` for a carried tab and notices.

  The window's own menus (the strip's, the Event Center), the search's list and the dialog's card
  stand on the window's glass ([Glass](#glass)) and carry the composer's edge (`--surface-edge`,
  a full point) and a soft shadow under it instead of a hairline.

  Dark needs about twice the shadow alpha, and its hairline carries the edge.

## Focus and selection

- **Hover** lights a row or a button at once, and the light goes out over `--t-out`. Only a
  colour moves. Rows in a list don't otherwise move on hover.
- **Press.** Every custom button has a pressed state, shown at once: `--ov-1` inside a framed
  one, `--ov-3` for an icon alone.
- **Selection:**
  - The shown tab's row is a neutral fill with a hairline, as a browser's tab list is.
  - The keyboard's pick in a list (the side's arrows, the tree's) is the row in the keyboard's
    ring, while the list has focus; the list itself takes no ring. The pointer's hover is a
    lighter fill: never the same look as the pick. A menu's row under the pointer or the
    keyboard is the accent, as the system's menus are.
  - In an inactive window every selection is grey
    (`-apple-system-unemphasized-selected-content-background`), with the normal ink.
- **The inactive window recedes** (`data-inactive`):
  - glyphs drop to about 60% opacity;
  - the accent turns the system's grey, and selection turns grey;
  - hairlines lighten, the keyboard's ring fades, and a field typed in keeps only its resting
    hairline.

  The material stays as it is ([Glass](#glass)).
- **Focus is quiet and of the text's colour: never the accent, never a glow.** One place sets
  it for every page (`frame.css`: `--focus`, `--field-on`), and a page says only where a ring
  sits differently.
  - **The keyboard's ring** shows for the keyboard only (`:focus-visible`): one firm line of
    the text's colour at half strength (2 points, a point off the control; inside a row or a
    bar's button), round buttons, links and rows. A pointer's click never draws it.
  - **A field typed in and a pop-up chosen from take no ring**: their own hairline is a step
    firmer (a full point, the text's colour at about a third) while they have the focus,
    however they came by it. Recording a shortcut looks the same, since it is typed in.
  - **A divider and the side's edge** are a firmer line of the same colour under the pointer,
    held, or under the keyboard; their width never changes.
  - Under Increase Contrast the ring and the line are the text's colour in full, the line two
    points.
- **The keyboard reaches everything:**
  - Tab and Shift-Tab move through the controls;
  - the arrow keys move inside a list or a menu;
  - Return and Space act;
  - Esc closes a menu and gives focus back to what opened it.
- Standard text editing works in every field: ⌘A, ⌘C, ⌘V, ⌘X, ⌘Z, and Option and Command with
  the arrows.
- The arrow cursor is used over controls and rows, the I-beam over editable text, and the
  pointing hand only over links. Chrome isn't selectable (`user-select: none`).

### A place gone to

Whatever takes the person somewhere (the status bar's localixd to its section of Settings,
Check for Updates to Updates, a notice, the search or a chat to a tab, a chat to a file's line
or to its entry in the tree) shows the place itself, not only the page it is on: the place is
brought to the middle of what scrolls it and lit for 1.6 s with a ring and a tint of the text's
colour that rise from its own edge and settle back, never the accent (`.revealed` in
`frame.css`). With motion reduced it is lit without fading; with more contrast the ring is
firmer. One mechanism, `page/reveal.ts`: a page names its places by `id`, `data-target` or a
tab's `data-key`, joins the script, and is told `revealTarget(name)` (Rust: `page::reveal`); a
place not drawn yet is waited for. A list that draws its rows as it scrolls (the tree) keeps
the light by the entry's path, and the editor by a line decoration. A step the keyboard takes
in a list (an arrow, Next Change) moves its pick and is not lit: the pick already shows it.

## Menus, suggestions and notices

- **Menus open in place** from what opened them (`transform-origin` at the anchor), with no
  travel. Suggestions appear as the person types, without an entrance animation.
- **Rows** are 24 pt with 13 pt text in a menu, 28 pt in the chat's suggestions (above). As in the system's menus, the row under the pointer is the
  pick: a grey fill of the ink with the words as they were (`--acc-sel`, `--on-sel`). The arrows
  move the same pick. A press darkens it a step.
- **An item that opens more** (a window, a dialog, a question) ends with `…` (U+2026). An item that
  acts at once doesn't.
- **Groups** are split by separators, at most about three in a context menu. Submenus go one
  level deep, except where a choice is grouped twice (the chat's agents, then a provider's models). A
  submenu may be checked as the one its choice is under (`marked`). A group may open with the
  system's section heading (`{head}`), and an item may carry a second, quieter line (`detail`:
  one line, cut at a word).
- **A pop-up button's menu** (a setting's value, as the chat's mode) is the window's
  own menu (the chat's model and its history too), never a sheet, drawer or panel of the page's. In the page it opens over its button
  with the chosen item on the button's place (`here`, the kit's `menuOver`); a button low in the
  page (the composer's) opens it whole above itself, its foot 4 pt over the button (`menuAbove`),
  so it never runs past the window's foot. A long list keeps one line an item: a sentence of
  description is a second line only where the items are few (a mode's).
- **Shortcuts** show in the menu bar's menus, never in context menus, and in the window's search
  beside the commands it finds (below).
- **The window's search** (⌘P, the field in the bar's centre; `apps/desktop/ui/shells/search/`) takes
  what is typed in that field, as the address field does, and its list drops under it drawn as a
  menu is: the window's own glass under it (`glass`, as the open list's), 28 pt rows with the
  picture of each type (the side's own: a session's agent mark or file picture, a command's
  glyph, a folder), a section heading per type, the keys on the right as a menu shows them, the
  pick in the selection's grey. It is the one list that moves, as the owner asked (2026-11-30): the pick
  glides from row to row, the scopes' fill slides and their counts roll, rows rise into place, the
  list glides to its height and the field shakes once when nothing is found; under Reduce Motion
  each is a cut. Pointing at a row moves nothing in or around it. It is the strip's open menu
  (`search`, `unmenu`): the window under it takes no click, a press outside closes it, Escape
  clears and then closes.
- **Unavailable items** are dimmed in menu bar menus and hidden in context menus.
- **Every action has a home in the menu bar.** A context menu or a toolbar button is a shortcut
  to it, never its only place.
- **The Pane menu** is the menu bar's home of what the keyboard does to the panes of the tab
  shown: Split Right and Split Down, the keys to the pane left, right, above or below, the next
  and the one before, Zoom Pane (⇧⌘↩; greyed over a pane alone in its tab), a divider moved a
  step or a longer one, Equalize Panes, and Move Pane to New Tab (no key until the person gives
  it one). Split Right and Split Down are greyed while the
  pane in use would split under its least, and so are "+"'s Split Right with… and Split Down
  with… items: a split that cannot be made is a greyed item, never an error. Its keys are the
  same over every pane: over a file, ⌘D and ⌥⌘ with an arrow are the menu's, not the editor's.
- **A tab zoomed** on one pane is one row of the side, by the pane drawn, and that row and the
  bar's tab crumb carry a quiet mark after the name: the fill glyph (the four corners the page
  size menu uses), 12 pt, and how many panes are put by, in Subhead and `--ink-2`, fading as the
  other glyphs do in an inactive window. It is no button: ⇧⌘↩ and the menu undo it. Its words
  ("Zoomed, 2 panes hidden") are its name for VoiceOver and its tooltip, and the row's and the
  crumb's tooltips add them. The shut side's rail shows the tile alone.
- **An event's row leads to what it is about.** Its click, and its system notice's, bring that
  in front: a tab that is open is shown; what has no tab is opened as one (an agent's session
  that runs in another app is continued in a terminal here, **Continue Here**), and its line
  is then done with. A row that leads nowhere has no click.
- **An agent resumed** in a terminal opened again says so in one line under its last screen,
  dimmed as that screen is: "── Resumed Claude Code session", with "· permissions skipped"
  when the person had skipped them. It is the terminal's text, drawn by no control. One that
  did not go on is a quiet line of the Event Center ("Agents Not Resumed", not urgent) with
  Retry or Continue, Show, and Dismiss; and its terminal offers the same beside its prompt:
  "Retry Claude Code" or "Continue Claude Code", the terminal's own text in the dim ink of
  the line above, its last letter a column short of the right edge (on the row under the
  prompt where what is typed leaves no room), never on a full-screen program's screen. Pointed
  at, it is lit and underlined as a link is and the pointer is a hand, with no key held; a
  click is the Event Center's click, and either takes both away. Typing at the prompt hides
  it. It is no control: no ring, no fill, no tab stop.
- **A terminal the app has no room for** is not opened, and nothing is ended for it: one quiet
  line of the Event Center in its project ("Terminals Not Opened", not urgent), titled by the
  terminal's command, "Not opened: 128 terminals are open, the most this machine holds" beside
  it, and Dismiss alone, since nothing there would make room. It goes when a terminal opens in
  that project again.
- **What waits for the person** has one list, the Event Center, and three quiet signs read from
  it, never a source of their own: the 6 pt accent dot (on the center's button, and on a tab's
  icon while the tab is out of sight), the Dock's count of what is new, and, only while the
  person is in another app, a notice of the system's with no sound. A sign goes when the thing
  no longer waits; none of them animates or takes the focus.
- **A program at work**, by its own report (OSC 7501), is a still ring of 8 pt on its tab's
  icon, in the dot's corner: the share it says it has done in `--ink-2`, the rest in `--ink-3`,
  as two arcs that meet and never overlap; with no share told, the whole ring in `--ink-2`. It
  never turns, it says nothing wants the person, and the dot takes its place while something
  waits there. The tab's tooltip adds "— working" or "— working, 40%". What a program waits for
  or failed at is the Event Center's, with its dot; what it finished is a quiet line there.
  Such a line is titled by its terminal (its command, or "shell"), never by the program's
  words, with the name the program gives itself beside its words in the detail; it stays in
  place while the program flips between work and waiting, and goes once the person typed in
  the terminal and the program went on, so a program cannot flood the list or the notices.
- **A command that finished out of sight** (one the person typed at a shell, that ran at least
  what Settings → Terminal → Finished commands says, 30 s by default, and ended while its
  terminal was not in sight in the key window of the app in use) is one line of the Event
  Center, "Commands Finished", which wants the person: titled by its terminal, with "Finished
  in 4m 12s", "Failed with 2 after 45s" or "Ended after 1h 1m" beside it. A newer one of the
  same terminal takes its place, and it goes once the person types there. It is decided once,
  as the shell says the command ended; nothing waits on a timer.
- **Comments sent** are said back where the browser toolbar says whose turn it is, quietly in
  the address field ("Agent is working"): "Sent to the agent" when an agent's session that
  listens has them, "Kept for the agent" when they wait for its next call, the why in the
  tooltip. It stays until the next turn (the agent acting on a page, the person commenting
  again); no timer takes it away.
- **A question is a dialog**, the window's own (`dialog.rs`), one look for everything the app
  asks or announces: a mark (its glyph in an outlined circle), a title, a sentence, and two buttons, or three
  for a question that offers a second act beside the one it asks about. With the window away
  (put away, in the Dock) a question is the system's alert in front instead, with the same
  buttons.
  - the title asks about the act, with the app's or the thing's name ("Quit Localix Code?");
  - the detail says what is lost or ended, in one or two sentences, and nothing else;
  - the default button names the act (Quit, Restart, Close), never OK or Yes, and is the
    dialog's one accent; the other is quiet, second, and Esc;
  - a second act, where a question offers one, is a quiet button apart on the left, as the
    system's alert puts its third, and takes neither Return nor Esc: a web link Command-clicked
    in a terminal or clicked in a chat's answer asks "Open Link?" with its address, Open in Tab,
    Open in Browser and Cancel, unless Settings → Terminal → Open links chose one place;
  - asked again while it is up, it is not stacked; another waits its turn behind it;
  - one the person asked for takes the keys, on its default button. One the app raises on its
    own leaves the keys where they are, so a Return typed into a terminal never answers it;
  - the card stands on the window's own glass, framed as the composer is (`--surface-edge`),
    and takes no blur; a faint veil round it (the card's own shadow) keeps what is behind out of
    reach without greying it; it comes in as a fade; its buttons are 28 pt and their words stay
    on one line;
  - a question may list what the act does (an install's steps), under the sentence, and ask
    for what it needs typed: each field under its name, in the window's one text field
    (`.field`). The default button waits for what is required, the keys going to the first
    field left empty; Return in a field is the default button;
  - a tab's page asks through the same dialog (`kind::Tab::ask`) and never draws one of its
    own: the Store's installs, a source added and a source removed are asked this way.
- **News is announced once.** An update that is ready is a dialog once a version: both versions
  under the mark, what the release says is new (the one part that scrolls), Restart to Update
  and Later. Later puts it off: its row under the toolbar (the offer bar) comes back another
  day, and Settings always has it.
- **What else can wait is never a dialog.** An offer: a row under the toolbar (the offer bar),
  one at a time, with the button that does it and Not Now. It fades in, takes no focus, and
  comes back later when put off.
- **Notices** don't carry the only copy of something important:
  - one with a timer pauses while the pointer or focus is on it, and has a close button;
  - they keep off the window's bottom edge;
  - they speak to VoiceOver (`role=status`, or `alert` for errors).

## Words

- **Title case**: menu items, buttons, tab and section names, column headings, panel titles
  ("Fonts").
- **Sentence case**: tooltips, field captions, explanations, and alert text that is a sentence.
- **Buttons** start with a verb ("Open Folder", not "OK"). Use "Cancel" to cancel, and avoid
  "Yes" and "No".
- **Tooltips** name what the control does, start with a verb, stay under about 70 characters
  and have no final period.
- **No "we"**, and no "your" or "my" where nothing is lost without it ("Projects", not "Your
  Projects"). An error says what happened near where it happened, without blame or codes.
- **Settings**, never "Preferences". It opens with ⌘, from the app menu.
- **An empty place is one quiet line**, centred, in `--ink-2`, of what would be there: "No
  History", "No Matching Tabs" (title case, as a menu's disabled item). An empty board column
  says what its cards are ("Cards ready for an agent"). No glyph tile, dashed frame,
  illustration, logo or motion, and nothing to press: "+" and the menus open what can be.
- **The board inside a work session filters to it with one icon button** in its bar, beside the
  new-card field: `.btn.plain.ico` with the filter glyph (three lines, shortening), named "This
  Session Only" for assistive tools, its tooltip saying what a press does ("Cards of Work
  Session 2 only. Show all cards"). It is pressed (`aria-pressed`, the grey `--ov-2` fill, the
  text colour, never the accent) while the filter is on, which it is each time the board comes
  into a session; off, every card shows. A board in no session has no such button.
- **A page that never came is such a place**: the tab shows "Could Not Load" and the host
  asked for (with a port that is not the scheme's own), on the app's ground, in a document
  titled with that host. The tab keeps the address, and Reload asks for it again. Nothing
  else is drawn: no glyph, no button, no reason guessed at.
- **A file no page shows is such a place too** (an archive, a program, picked in the tree or
  answered by an address): "No Preview for" and the file's name, in a document titled with
  that name. The app downloads nothing and opens no other app unasked.
- **The first exception is the window with no tab to show**: none left, or the project shown has
  none open, whatever the other projects hold out of sight. The whole pages' part is empty, so it
  offers what opens a tab, as a menu does: New Page, New Terminal, Board, Open Folder…, each with
  its key as Settings sets it, quiet until pointed at. Under them, the coding agents installed:
  each its mark alone, an icon button whose name is its tooltip, which starts it in a terminal.
- **The second is a new chat with nothing in it.** Its conversation offers what to start with:
  the lab's mark (the product's file, as it is, 64 pt), and 20 pt under it a column of 248 pt
  of 28 pt rows, each a 16 pt glyph in `--ink-2`, its words and, at the trailing side in
  `--ink-3`, the key that does the same (`@`, `/`); quiet until pointed at, as the window's.
  Only the rows that apply, in this order: Ask About and the editor's file (attaches it), Review
  and the count of uncommitted changes (attaches the Changes chip and types "Review these
  changes." after what the draft holds, the caret at its end; nothing is sent), Add Context…
  (types `@`), Commands (types `/`), Chat History (the history's menu, under the row). Each
  that fills the composer gives it the keys. ↑ and ↓ move between them and
  Return presses one. While the draft holds words or chips they step back to half strength
  and leave the Tab order. It sits in the middle of the reading column, and goes with the
  first message.

## Motion

Motion says what changed and where it went. It is never decoration and never makes the person
wait.

- **Only `transform` and `opacity` move.** Never animate width, height, position, margins,
  `box-shadow` or a blur radius. To change elevation, cross-fade a shadow layer.
- **A dialog's mark draws once, as it arrives**: its ring closes, its badge lands, and for news
  the version rolls to the new one. It is the one ornament the window has; it never delays
  the buttons, and under Reduce Motion it stands drawn.
- **Frequent things don't animate:**
  - typing into suggestions;
  - moving between buttons;
  - switching tabs from the keyboard.
- **Everything can be interrupted.** A new click retargets from where the thing is now. Input is
  never blocked while something moves.
- **Direct manipulation follows the pointer one to one**, with no transition. That covers a
  carried tab, a carried entry of the tree, the side's edge and the split's divider. The
  spring starts on release.
- **What a pane holds keeps its place while its edge moves.** As a split's divider or the
  window's edge is dragged, the panes follow the pointer, and a terminal in one keeps its grid:
  its text stays where it was, cut at the pane's edge (never drawn over the pane beside it),
  raised only as far as keeps the cursor's line in a pane grown shorter. Its program is told
  the new size once, as the person lets go, so a shell or an agent redraws once, not at every
  step. Between the system's resize of the window and the layout that follows it, a pane grows
  only along the window's own right and bottom edges, never over its neighbour; a pane put by
  for another's zoom keeps its size until it is back.
- **A carried tab stands where it lands.** Over the pages, the tab's own view stands where it
  would land (the terminal or the page itself, drawing as it does anywhere), opening from the
  edge it lands at, and the panes beside it make room: the views themselves, laid out once
  for that landing and drawn there from where they stood by springs the system plays on their
  layers (`--spring`), each cut at its edge and never scaled, what it holds keeping its place
  from its top left, as while a divider is held. No picture stands in for a view, and nothing
  marks the place but the tab itself: no outline, no tint. A terminal keeps its grid while the
  tab is carried (held, as while a divider is dragged), so no program is told a size; where
  its pane grows shorter, its text is raised to keep the cursor's line by that same spring,
  going up with the pane's edge and never at once. Where it
  lands is found from the panes as the layout keeps them, never from where they are drawn
  meanwhile. A pane's left half is its left and its right half its right, so the tab stands
  under the pointer; over it and under it are taken near the pane's upper and lower edge
  only, in a zone as wide as the pane on the edge that narrows to nothing a quarter of the
  pane's height in (*ours*), so a pointer low in a half is still that half, and a corner is
  its side's. No place in a pane lands nowhere. Another side is taken only once the pointer
  is in its zone by 8 points or a twentieth of the pane's shorter side, another pane only 8
  points past the divider, so the target never flips back and forth. The window is
  laid out once for each landing, never for a step of the pointer, and a new landing takes
  the views on from where they are drawn. Let go, the layout is told and nothing moves again:
  a terminal whose pane changed is told one new grid. Escape, or back over the list, the
  panes spring back where the layout keeps them. Out past the window's edge, the tab's views
  move into the window it comes out into as they are. Under Reduce Motion nothing travels:
  the views stand where they go, and the tab's fades in (`--t-fade`).
- **Springs move things. Curves fade them.** Start at bounce 0. Add bounce (at most 0.15, and
  0.3 for a release with real momentum) only when the gesture carried momentum. A tap never
  overshoots.
- **Exits are faster than entrances** and fade only, without travel.
- **Native windows keep the system's animations.** A page inside a native motion doesn't run a
  second one of its own.

The tokens (`frame.css`) set the timings; a component never picks its own duration:

| Token          | Use                                              | Timing                              |
| -------------- | ------------------------------------------------ | ----------------------------------- |
| `--t-in`       | an entrance's fade                               | 100 ms                              |
| `--t-out`      | hover off, a colour going out, an exit's fade    | 120 ms, `--ease`                    |
| `--t-fade`     | a cross-fade; every move under Reduce Motion     | 150 ms                              |
| `--t-move`     | short moves                                      | 200 ms                              |
| `--spring`     | bounce 0: open from an anchor, a side, a layout, panes making room for a carried tab | `linear()` of a damped spring |
| `--spring-b`   | bounce 0.15: siblings making room, a tab landing | `linear()` of a damped spring       |

- A spring's CSS duration is its settling time: about 1.47 × its perceptual duration at bounce
  0, and 1.39 × at 0.15. Design by the moment it has visibly arrived (90%, at 0.62 ×).
- Native code moves by the same tokens (`browser/motion.rs`, checked against the sheet): a
  Core Animation spring of mass 1 whose stiffness and damping come from that perceptual
  duration and bounce, played over the settling time from where the layer is drawn now. A
  view a layout moved is laid out once; what travels is its layer's place and how much of it
  shows (`browser/glide.rs`), composited by the system, never a second layout or a size on
  the way.
- Opacity is quicker than the move it goes with: an entrance's fade is `--t-in`, an exit's
  `--t-out`, a cross-fade `--t-fade`.
- **Reduce Motion**:
  - nothing travels, scales or bounces; each move becomes a cross-fade of about 150 ms;
  - press feedback is colour only;
  - repeating motion (pulses, shimmer, spinners) stops at a still state;
  - dragging still follows the pointer.

  `frame.css` already limits every transition to colours and opacity under it.

## Find

- **Find is the Edit menu's**: Find… (⌘F), Find Next (⌘G) and Find Previous (⇧⌘G) are rows of
  the shortcut table, under the system's editing, and greyed over a tab that has no find. The
  window only tells the tab shown which step to take (`Deck::find_text`); the tab keeps its
  query and its count.
- **A terminal's find is a row under its screen**, as the editor's: a hairline above, 8 pt
  above and below, the gutter's 16 pt at the sides; the window's text field (`.field`, 24 pt
  here, as the editor's), the count in Callout and `--ink-2` with a width that does not change
  as it counts, and quiet icon buttons (`.btn.plain.ico`, 24 pt): the previous match, the next,
  and Close at the end. The screen ends over the row, so it covers no line. It is the browser
  toolbar's row (below), laid alone across the foot of the terminal's pane with the address
  hidden (`data-term`); the terminal searches its own screen and history, every script's case
  folded, and counts at once, and again as output comes while the row is open (as the terminal
  says it changed, never on a clock), the match shown kept and nothing scrolled.
- **A web page's find is the same row under the browser's toolbar**, as a browser's find bar
  sits under its toolbar: the page is someone else's, so nothing of the window's is drawn in it.
  The toolbar grows by the row's 40 pt with its hairline under it, and the page starts below.
  The row is one markup (`page/find.html`), one look (`.finds` in `frame.css`) and one script of
  words and keys (`page/find.js`) for both, so they never differ. Each tab keeps its row and
  query; a new document of the tab is searched again as it finishes loading, nothing scrolled.
- **The chat finds in its own page**: the same row (`page::bundled_finding`), above the chat
  with its hairline under it, its field giving up width first in a narrow chat. What is
  searched is the conversation's words as they read, a match running across bold, code or a
  link, never the composer or what is hidden; the matches are highlights over its text, so the
  chat's tree is never changed. The count follows an answer as it streams in (once a frame at
  most, the match shown kept, nothing scrolled), and Esc gives the keys back to where they were.
- **Every match is lit** in the accent over the terminal's ground at 25% (as `--acc-2`), the one
  shown at 60% (as `--acc-4`) with the accent as its edge; in an inactive window the accent's
  grey. A page's matches are the same two steps of the accent over its own colours, drawn as
  highlights (the CSS Custom Highlight API): the page's DOM is never changed, and the one shown
  is brought into view only when it is out of it. The count says "3 of 12", "No results", or
  "1,000+" past the most it lights.
- **The keys stay in the row** while it is open: Return and ⇧Return walk the matches, Esc closes
  it and gives the keys back to the terminal or the page, and nothing typed there reaches the
  program or the page.

## A file drawn to read

- **A Markdown file opens as a document**, drawn from its text: one column, 720 pt wide at
  most and centred in its pane, in the system font at 15 / 24 (*ours*: prose is content, read
  at length, not a row of the chrome), on the editor's ground and in the window's inks. Code
  takes the editor's own colours, a rule or a table's line the fills. Nothing is loaded from
  outside the page: a picture is its words, in the quiet ink.
- **One button turns between the document and its text**: an icon alone in the pane's top
  right corner (a pencil over the document, an eye over the text), 28 pt, quiet until pointed
  at, in the margin both leave it so that it never lies over a line. Its key is ⇧⌘V. Each
  keeps its own place as the person turns between them.
- **A file opens as what was asked for**: the document, but its text where text was left
  unsaved in it or a line of it was named.
- **A link leads on in the window**: to the web as a page in a tab of its own, to a file of
  the project as that file's tab, to a heading as a scroll to it. Nothing leaves the project,
  and no other app is opened.

## Settings

- **One window's tab**, opened by ⌘, from the app menu. There's no toolbar button for it.
- **Sections** are named in title case. Settings returns to the last section shown.
- **It holds few settings.** It never repeats one the system already has, except the
  window's own theme and transparency.
- **Controls by kind:**
  - a switch for one emphasized choice;
  - checkboxes for a hierarchy;
  - radio buttons or a pop-up for three or more exclusive options.

## Known gaps

What the code doesn't meet yet. Fix them through the mechanisms above, and remove a line here
when its gap is closed.

- The side's head has a Settings button. Apple keeps Settings to ⌘, and the app menu, with no
  toolbar button for it.
- Pages still mix `currentColor` and hex in places where a system keyword fits.
- The editor's own actions (Save, Find, and a Markdown file's turn between the document and
  its text) are keys of its page alone: none has a home in the menu bar yet, and none is in
  the shortcut table, so Settings cannot change them.
- A document drawn from a Markdown file has no Find: ⌘F answers only over the text.
- A web page's find reads the top document's text only: what is in a frame or a shadow root is
  not searched, and a match that runs across two elements ("need<b>le</b>") is not found.
- Over a file, the editor's own ⌘D (the next match added to the selection) and ⌥⌘↑ ⌥⌘↓ (a
  cursor added above or below) are given up to the Pane menu, and have no key of their own yet.
- No pane of a split says it is the one in use but by its caret (a terminal's is hollow out of
  focus) and the browser's toolbar over a page in use; with three panes or more this is to be
  looked at again on screen.
- The editor's Find is CodeMirror's own row and keys, not the Edit menu's: over an editor the
  menu's Find is greyed, while ⌘F in its text still opens its row.
- Elsewhere than macOS no shortcut has a key, Find among them: only macOS's menu bar sends
  what a shortcut does.

## Sources

- [Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines):
  - Materials, Color, Dark Mode, Typography, Layout, Accessibility;
  - Toolbars, Sidebars, Windows, Going Full Screen, Panels;
  - Menus, Context Menus, Pop-up Buttons, Search Fields, Text Fields, Lists and Tables;
  - Focus and Selection, Keyboards, Pointing Devices, Motion, Writing, Settings, Alerts.
- AppKit: [NSVisualEffectView](https://developer.apple.com/documentation/appkit/nsvisualeffectview),
  [Adopting Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass),
  [accessibilityDisplayShouldReduceTransparency](https://developer.apple.com/documentation/appkit/nsworkspace/accessibilitydisplayshouldreducetransparency).
- WWDC25 [219 Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/),
  [310 Build an AppKit app with the new design](https://developer.apple.com/videos/play/wwdc2025/310/),
  [356 Get to know the new design system](https://developer.apple.com/videos/play/wwdc2025/356/).
  WWDC23 10158 Animate with springs, and WWDC18 803 Designing Fluid Interfaces.
