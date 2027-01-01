# The window's look, motion and words (UI)

How every part a person sees is drawn, how it moves and how it reads. This covers the window's
frame and glass (the shell's macOS strategy, `apps/web/src-tauri/src/platform/macos/`), and what
the shared ui (`packages/ui`) draws on every host: the bar, the side, the panes, the menus and
suggestions, Settings and notices. Every visible change keeps these rules, in every state of
[the matrix](#the-matrix).

The rules come from Apple's Human Interface Guidelines and AppKit documentation for macOS 26,
the WWDC25 design sessions, measurements of the system on macOS 26.6, and WebKit's own sources.
Where Apple states a rule, it is followed. Where Apple gives no number, the number here is ours,
and it is marked _ours_. Don't change an Apple rule to fit a design. Change the design.

## The matrix

A change is done only when it looks right in each of these states, alone and together:

| Axis          | States                                                                |
| ------------- | --------------------------------------------------------------------- |
| Appearance    | light, dark (the person's theme, or the system's when it follows it)  |
| Transparency  | glass at each level (Low, Standard, High), solid (Off)                |
| Window        | windowed, full screen, tiled                                          |
| Focus         | key window, inactive window (another app or window is key)            |
| Accessibility | Reduce Transparency, Increase Contrast, Reduce Motion                 |
| Accent        | any the person chose: none reaches the window (its accent is the ink) |

Look at it as AGENTS.md "Seeing a change" says: the page with its test machines (`bun run preview`
in `apps/web`) and the Mac app in a twin. Compare against Finder, Safari or System Settings side
by side when no number decides.

## Layers

The window has two layers, and nothing mixes them.

- **Content.** The app's own panes (a terminal, the board, Settings, a chat) may lie clear on
  the glass, with their words held to the same contrast as the chrome's. Web pages are not
  drawn in the window: they open in the person's browser.
- **Chrome.** The bar, the side, the status bar and the menus float over the content, on the
  window's glass. Chrome is always in the window's theme, never in a page's colours.
- No glass on glass. A thing on the chrome (a row, a field, a button) uses a fill, never another
  material or blur.
- **What floats over the panes takes the window's tone** (owner, 2026-12-03: the dialogs were
  "grey", unlike the composer): the dialog's card, the search's list, the menus and the Event
  Center. Where the window has glass it is the window's tone over a blur of what is under it
  (`--lx-glass-tone`, `--lx-glass-blur`), in a browser the raised ground, solid (`--lx-raised`:
  a browser has no desktop behind its page, and a see-through menu over a blur the browser did
  not draw let the page read through its rows, owner 2026-12-17), and solid under Reduce
  Transparency and Increase Contrast (`packages/ui/src/styles/page.css`,
  `apps/catalog/tests/menu-surface.e2e.test.ts`); it is
  framed with the composer's line (`--lx-edge`). A notice or an inspector field is solid with a
  hairline. Nothing floating is a grey card of its own.

## Glass

The glass is the system's material behind the whole window, set by the shell's macOS strategy
(`tauri.macos.conf.json`, `look.rs`), with one neutral coat over it, which the page draws as its
ground (`page.css`). The page is clear over it.

- **Material by purpose, not by look.** Light uses `sidebar` (7). Dark uses `hudWindow` (13).
  Blending is behind the window: the desktop shows through.
- **The material stays active** while another app is key. An agent may work in a window the
  person only watches, and an inactive material paints flat grey. The chrome shows that the
  window is inactive instead ([Focus and selection](#focus-and-selection)).
- **The coat is neutral**: near-black `#070707` or near-white `#f7f7f7`, at the alpha of the
  person's level (`--lx-coat-low`, `-standard`, `-high` in the kit's `tokens.css`). It is never a
  hue, a page's colour or a gradient.
- **The levels are set by what the words need**, not by taste. The dark material over a bright
  desktop is a mid grey, so the dark coat covers 85% (Low), 70% (Standard) and 40% (High): over
  such a desktop the quiet ink (`--lx-fg-soft`) keeps 4.5 to 1 at Standard and Low, and at High the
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

  One rule decides it, in `page.css`: the level Off, or any of these told to the page.

- **Pages are told, never guess.** WebKit has no `prefers-reduced-transparency`. The shell marks
  the page with attributes (below), and the page styles from them.

## What the pages are told

The shell tells the page the window's state through attributes on `<html>` (the macOS strategy's
`told.rs`): before the page draws, as it loads, and again on every change of focus, size or the system's
accessibility settings, whichever app is in front, so a page loaded again has them back. A page never infers these from its own events.

| Attribute       | Meaning                                                                                                                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data-glass`    | The window is glass: the page is clear, the material shows through.                                                                                                                                   |
| `data-reduced`  | Reduce Transparency: every ground is solid.                                                                                                                                                           |
| `data-contrast` | Increase Contrast, told by the Web's macOS shell: solid, as above.                                                                                                                                    |
| `data-full`     | Full screen: no window buttons, so the crumbs take their room.                                                                                                                                        |
| `data-buttons`  | The system's window buttons lie over the bar (the Web's macOS shell): the bar keeps their room clear. Glass alone never implies them.                                                                 |
| `data-trackpad` | `down` while the fingers push the trackpad over the window, `up` once they lift: what still turns then is the system's glide, nobody's swipe. Absent (a browser) the page tells the two apart itself. |
| `data-inactive` | Another window is key: the chrome recedes (below).                                                                                                                                                    |
| `data-level`    | The Web's own: the person's transparency (Low, Standard, High, Off).                                                                                                                                  |

The page takes the window's look (`data-look='window'` in `apps/web/app/index.html`: the
window's themes in the kit's one token sheet, `@localix-code/ui-kit` `tokens.css`) and the told
states from its shell. Where the shell tells `data-glass`, the page draws the coat itself over the window's
material, at the level the person chose in Settings (`data-level`, shown only there), and is solid
under `data-reduced`, `data-full`, Increase Contrast and Off; a browser, told nothing, is solid
(`@localix-code/ui/page.css`).

Add a state here, not as a page's own guess. WebKit's `:window-inactive` matches, but it never
restyles an element already drawn, so the window's focus is told the same way (`told.rs`, on
every change of focus).

## The frame

- **The titlebar** is the system's, laid over the page (`tauri.macos.conf.json`: the overlay
  title bar, a hidden title, the window's buttons placed in the page's bar). The page draws the
  bar under it; a press on its empty part moves the window, and two zoom it (`told.rs`).
  - The bar is 38 pt (`--lx-frame-bar`). A pane's second row is 40 pt (`--lx-frame-tools`).
- **The window's buttons** are the system's: 14 pt, 23 pt apart, 12 pt from the left edge in a
  compact toolbar. The bar keeps 78 pt clear for them (`--lx-frame-buttons`, under
  `data-buttons`). Never cover
  them with a page that takes their clicks.
  - In a window narrowed to a phone's width the top line is that bar, at its height, and what
    covers the whole window with no line of its own (the drawer, a terminal, a toast, a folder's
    picker) starts under the buttons, as it starts under a phone's status bar: both are one
    measure, `--lx-safe-top`. The line stays while a chat is read, since the buttons do, and the
    strip beside them moves the window on every screen (`data-window-drag` where there is no line).
- **Full screen** is the system's (the green button, ⌃⌘F, tiling):
  - the pages are told `data-full`;
  - the glass turns solid;
  - leaving it puts back the frame the person had.

  Don't build a full-screen mode of our own.

- **A session's documents** are a row of tabs over their pane, 32 pt tall (`--lx-frame-tabs`),
  as wide as that pane and no wider:
  - it is the centre's row of tabs (`center-row.tsx`, `work-tabs.css`), each as wide as its name
    needs, 14rem at most; at the row's end stand the actions of the file in front
    (`file-actions.tsx`: a drawn file's turn to its text, Save where there are no keys), never
    a bar over the file;
  - the document in sight has the shown tab's neutral fill; the others are the soft ink;
  - a tab that shows a file (a file in the editor, a page named for the film, sound or picture
    it shows) has the picture the tree gives that file, 14 pt, in its own colours: not dimmed
    as a line glyph is, but in a window that is not the key one. Every other tab keeps its
    kind's line glyph;
  - a tab's close button shows on the one in sight and on the one pointed at;
  - a hairline closes the row; the row is not there when the session has no document;
  - the side header, centre tabs, and chat tabs share the 32 pt band (`--pane-tabs`). A
    terminal or file starts right under its tabs, without an empty band or a second hairline.
    Every other pane's second row is one height, `--pane-tools` (a toolbar's, 40 pt),
    so its controls line up across the window: the side's first row (the sessions' search; the
    project's folder with its menu, "⋯"; the branch), a diff's header, and the chat's corner of
    quiet conversation actions. A row that heads tools over other content (a diff's
    header) is closed by the tabs' hairline (`.pane-seam`); the side's first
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
- **No bottom status bar**: the window has no permanent footer strip on any device. Branch and
  uncommitted changes live in the chat composer chips and the Git view, the active computer leads
  the top-bar crumbs, engine/session activity lives in the Event Center (`🔔`), and quiet `Terminal`
  and `Settings` icon buttons sit in the sidebar footer beside the account row (and in the
  collapsed left rail, which offers uniform 16 px section jumps for `Sessions`, `Files`, `Git`,
  `Terminal`, `Settings`, and account instead of duplicating open tabs).
- **The top bar** keeps at most three quiet trailing actions at rest (`+`, `🔔`, `⋯`), with `↓`
  (Downloads) appearing only once a download starts and `Q` collapsing there below `52rem`. Tab
  History (⌘Y) has no button of its own: it is a row of `⋯` and opens under it.
- **Tiling** is the system's.
- Don't draw window controls of our own. A copy that doesn't match exactly makes the app feel
  broken.

## Colour

All colours are tokens in the kit's `tokens.css`, the one sheet every page is dressed in. A page doesn't
define colours of its own beyond its `--lx-ground`.

- **Ink** is one ladder from the page's text colour:
  - `--lx-fg` is the text, `--lx-fg-soft` the second voice, `--lx-fg-faint` the third, each set
    by the kit's `tokens.css` for light, dark and the theme in use;
  - `--lx-fg-faint` is for marks and numbers beside words (a line number, a shortcut), never for
    words that are read;
  - a step firmer under Increase Contrast.

  Text up to 17 pt keeps 4.5:1 against what is behind it; aim for 7:1 for small text.

- **Fills** mix `currentColor`, so one rule suits light and dark: `--lx-veil-1` 5% to `--lx-veil-4` 20%.
- **A control is framed, not filled** (owner, 2026-12-03: "like our composer, not grey"): a
  push button (`.btn`), a text field (`.field`, the window's search, Settings' search), a pop-up, a
  chip, an event's button, the dialog's card and a floating menu's frame stand on what is behind
  them with no fill: one point of `--surface-edge` at rest, `--surface-hover` pointed at, a
  field's `--field-on` typed in, and `--lx-veil-1` while pressed, as the chat's composer is framed.
  The place's one accent (`.btn.go`) stays filled; an icon alone (`.btn.plain`) stays quiet with
  no frame.
- **Lines**: every separator, seam and divider is `--lx-line` (the text's colour at 20% in light,
  16% in dark, 45% under Increase Contrast, fainter in an inactive window), 0.5 pt, or
  `.pane-seam` for a pane's header. No page draws a separator of another colour or weight.
- **Status colours** are tokens too, each with light, dark and Increase Contrast values:
  `--lx-ok`, `--lx-error`, `--lx-warning`. A comparison's tints derive from them: `--lx-added`
  and `--lx-removed` for a changed line, `--lx-added-bg` and `--lx-removed-bg` behind it. Each
  keeps 4.5 to 1 as words on the ground it stands on. Words on a filled act take the ground's
  colour (`--lx-on-ink`, `--lx-on-error`), so the danger button keeps what its red keeps as words.
- **A state that recedes changes its ink, never the opacity of its words** (a window's figure
  gone old, an agent that cannot run): its words step down to `--lx-fg-faint` and keep 4.5 to 1;
  only a bar or a mark may fade. A field's hint is `--lx-field-placeholder`, never the browser's
  grey.
- **The accent is the text's own colour**, never a hue and never the system's accent (the
  owner's choice, 2026-11-30): the primary action is `--lx-ink` and words on it take `--lx-on-ink`,
  the ground's colour, so the primary action is the ink with the ground on it in light and dark. It
  is used sparingly: the primary action, the selected row of a list. Never a focus, and never
  two strong controls side by side. A selection (`--acc-sel`) is a grey fill of the ink with the
  text as it was (`--on-sel`); in an inactive window the accent is the system's grey. The menu
  bar's menus (the macOS strategy's `menu.rs`) keep the system's own highlight.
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

  | Style    | Size / line | Weight   | Use                                     |
  | -------- | ----------- | -------- | --------------------------------------- |
  | Body     | 13 / 16     | Regular  | rows, menus, fields, buttons            |
  | Headline | 13 / 16     | Bold     | a heading inside a panel                |
  | Callout  | 12 / 15     | Regular  | the bar's compact text                  |
  | Subhead  | 11 / 14     | Regular  | a row's second line, captions, tooltips |
  | Footnote | 10 / 13     | Regular  | the smallest text allowed; badges       |
  | Title 3  | 15 / 20     | Semibold | a Settings section                      |
  | Title 1  | 22 / 26     | Semibold | a Settings page's title                 |

- **Every size names its line** in whole points, from the table (a control that holds one line
  may take its box's height). Never a ratio: `1.35` of 13 pt is 17.55 pt, and a column of such
  lines drifts off the pixel grid. `scripts/check-styles.ts` holds every size and line in px to
  the token sheets, a sheet's own custom property included (`own-scale`). Headings and short
  blocks of words balance their lines (`text-wrap`), and a face is never faked bold or italic
  (`font-synthesis:none`).
- Nothing under 10 pt. Avoid Light, Thin and Ultralight. Hierarchy is weight, size and ink,
  together.
- A long address or path truncates in the middle, and its whole text is in a tooltip.

### A phone's keyboard: the page stays put

The page is as tall as the screen less the on-screen keyboard, so the field typed in stands right
over the keys and the head stays at the top. The page itself never moves: where a browser slides
it up under the keyboard (Safari does), the host puts it back (`apps/web`, `tauri-ground.ts`).
Only a page zoomed by two fingers moves as the person moves it.

Where the keyboard is laid over the page, a tapped field takes the focus with no scroll
(`keyboard-tap.ts`) and a drag scrolls only what scrolls (`keyboard-drag.ts`), so the page has
nothing to come back from. Its foot rises and falls with the keyboard (`data-keyboard-over`,
`page.css`), at once under Reduce Motion.

### A phone's type: one role, one look

In a phone's window (the window's look under 40rem, and under a finger up to 64rem: a phone
unfolded, a small tablet) every text is one of these roles, and a role
is drawn the same on every screen, sheet and menu: the system's own face (SF on Apple, Roboto on
Android), never a face of the page's. Each role is a token (`--lx-type-<role>`, its weight
`--lx-type-<role>-weight`) that only the phone's block of the token sheet sets; a sheet takes
`var(--lx-type-row, <its desktop size>)`, so the desktop keeps the table above to the pixel.

| Role    | Size / weight | Ink  | What it is                                                        |
| ------- | ------------- | ---- | ----------------------------------------------------------------- |
| Place   | 17 / 600      | fg   | the top line's name: Settings, a section, a machine (not a chat)  |
| Project | 20 / 600      | fg   | the drawer's project over its machine                             |
| Section | 14 / 600      | fg   | a group's name: Settings' groups, a list's day, Git's Changes     |
| Row     | 16 / 400      | fg   | a row's name: a chat, a file, a setting, a menu's row, a model    |
| Second  | 14 / 400      | soft | under or after a row's name: its hint, value, agent, path; a lead |
| Meta    | 12 / 400      | soft | a time, a count, a change's letter (in its colour), a badge       |
| Tab     | 16 / 500      | fg   | the drawer's tabs (soft when not chosen)                          |
| Field   | 16 / 400      | fg   | what is typed: the composer, a search, a text field               |

- **Lines and inks** (owner 2026-12-17, the type read raw): a Row's 16 sits on a 22 line and every
  Second's 14 on a 20 (`--lx-leading-row`, `--lx-leading-hint` in the phone's block, the window's
  own line with the Row's); running text,
  a chat's answer and the person's words, is its size and 8 (`--lx-leading-prose`: 24 on a phone,
  21 on the desktop). The three inks step 92, 64 and 50% of the text's colour in the dark, 92, 76
  and 64% in the light, each 4.5 to 1 or more on the page and on a menu's raised ground (dark 14.9,
  7.2, 4.6; light 12.6, 7.4, 4.9 on the page; `apps/catalog/tests/type-roles.e2e.test.ts`). Figures
  that change are tabular (a plan's share and times, a stepper, a diff's counts).
- **No fill, card or well under a row or a group**: rows stand on the page's ground, divided by
  hairlines; a sheet is the page's ground too (a menu's or picker's sheet over the dimmed page is
  that ground as glass, a little clear over a blur, so its foot meets the system's bar in one
  black). A control's own shape (a switch, a field, Send)
  is the only drawn surface.
- **A value is never larger or heavier than its row's name**, and a hint is a line or two: what
  takes more is said once in the section's lead. A value at a settings row's end is one look
  whatever sets it: a choice's value and chevron, a stepper's number between a quiet − and +, a
  plan's share, each in the Second role and none framed, its last glyph on the column's edge (a
  finger's press reaching 44 round it); a row's second line stands the hint's gap under its name,
  the terminal's sample too (`apps/catalog/tests/settings-rows.e2e.test.ts`).
- **A row is its words.** A mark every row of a list would carry (an agent's, a terminal's, a
  command's glyph in a sheet's menu) is left out; a state (at work, waiting) stands at the row's
  end, and a chosen row in a picker, menu, or places list is shown by a minimalist soft surface
  highlight (`var(--lx-veil-2)`) and medium label weight rather than a checkmark icon. The drawer's
  top is one line, the project over its machine, and the project's pill at the head of the
  composer's chips (beside the branch and the changes) is a second way to the same place: both
  open one sheet of where to work. It opens at once at 80% of the screen (a swipe up takes the
  rest) and keeps that height whatever it holds, so nothing in it makes it jump. Its top is the
  account's computers as the drawer's own tabs (a press or a sideways swipe turns to one, the
  line under the word follows; this device's first, the one in use shown first, one out of reach
  faint), with + to add a computer and the gear after them; the gear opens the shown computer's
  own page and is the only way from the sheet to Settings. Each computer's page is one list: a
  projects (the open one first, unpinned ones in a temporary folder last), under a field that finds one where there are more than eight,
  over a foot that holds Open Folder. Open
  Folder opens the sheet's next page (below, pages inside a sheet): the computer's folders as the
  Files tree from its home, with the tree's glyphs and a field that narrows it; a folder opens in
  place and is chosen, and the foot's one button names it (Open <folder>), standing there
  disabled as Choose a Folder until one is; a file is shown, never chosen. Another
  computer's page is read from its own connection while the window stays where it is; a project
  opened there turns the window to that computer. A computer out of reach says so on its page.
  A tall sheet like this one is opaque, never glass, so nothing under it shows through its foot.
  A list of thousands is cut to its first 30 with the field to find the rest.
- **A sheet opens to its kind's height, and every one rises.** A choice (a menu, a picker, Add)
  is as tall as what it holds, up to 60% of the screen (`--lx-sheet-first`); a place to work in
  (where to work, a computer, a page of the app) opens at 80%; a document (a file, a change, a
  terminal) at all but a sliver (`SHEET_STOPS`, `lib/sheet-moves.ts`). A swipe up on any sheet
  that shows less than it holds follows the finger and eases it to the whole screen, its list
  then filling it; a short swipe down eases it back, a longer one shuts it. One that shows all it
  holds (a row's actions) stays where it is, and one raised comes back down by itself when what
  it shows changes and fits its first height again (Back to a short page): the person raises a
  sheet, never the sheet itself. Raised whole, a sheet stops under the system's status bar and is
  opaque, its own colour with nothing under it showing (owner, 2026-12-20).
  The model picker is a choice of many parts (agents, a search, options with pages of their own),
  so it opens at a document's height and keeps it: nothing in it jumps under the finger. Every
  word in it starts on one edge (`--lx-picker-edge`, `model-picker.e2e.test.ts`).
- **The window's frame never scrolls.** Its boxes cut what is past them with `overflow: clip`, never
  `hidden`, which code bringing a row into view still scrolls; a list holds what is placed inside
  it (`position: relative`), words for a screen reader too (`window-still.e2e.test.ts`).
- **What lies side by side is turned by a swipe** (`drawer/use-pager.ts`): the drawer's pages, the
  computers where the person works, the model picker's agents.
- **A swipe to the right is Back on every page**: one over the chat and one in a sheet
  (`lib/side-swipe.ts` reads the finger for both).
- **A sheet goes deeper in place.** A row that leads to a choice of its own (Open Folder, a
  server's Keys, a place to add a computer) opens the sheet's next page (`SheetStack`) rather than
  a second sheet or another screen: it comes in from the trailing side under the sheet's head with
  Back before its name and no Close, while the page under it fades aside and keeps its scroll, its
  field and its chosen tab. Back, the system's Back and Escape take one page away at a time and
  only then shut the sheet; a swipe down shuts it from any page. The row that opens a page ends in
  a chevron. A sheet with stops keeps its height across its pages; one that fits what it holds
  takes its tallest page's. The page leaving fades at once and the one coming fades in after it,
  so two pages' words never show over each other; under Reduce Motion they only fade. A page that
  holds pages of its own (a computer's page and its Log) names its deepest in the sheet's head,
  whose Back steps up one of them first (`home/panel-head.tsx`'s claim): a page never draws a second
  head inside a sheet. The sheet of where the person works opens a computer's own page and the ways
  to add one this way, so no place there hands the person to Settings.
  All that is done to a machine stands on its one page (Settings' Computers): its state, Start or
  Stop, its facts, then its acts, what removes it last and in the error tone. The line's end holds
  the shown tab's own acts instead of a band over the tab's list.
- **A row's actions open on a long press** (`HoldRow`, and a chat's own menu): a project, a
  computer, and a chat in the drawer's Sessions (Stop while it works, Rename, Delete…), as a file's
  row in Files does. An open tab's row in the drawer's Tabs has its Close in sight, a cross at its
  end, as a browser's tabs do (a terminal's ends its shell). The actions are
  the ui's one menu, under a finger its bottom sheet, what removes last and in the error tone; a
  keyboard and a reader reach them through the row's one out-of-sight button. They open at the
  hold, with the finger still down and a tick of the haptics, never on the lift; a move after the
  hold shuts them and drags the row instead. A sheet of actions has no title: its rows, each with
  its glyph before the words, no lines between them and no edge over the sheet, in the sheet's
  own colour. A phone's sideways swipe belongs to its pages (Sessions, Files, Git, Devices, Tabs, the
  computers' tabs), so no row takes one (owner, 2026-12-20).
- **Two fingers on a trackpad are a finger** (owner, 2026-12-24). In a window as narrow as a phone
  they open the drawer, turn its pages, shut it and go Back, one to one under the pointer, by the
  same rules as a touch: every sideways swipe is read by `lib/finger.ts`, never by a listener of
  its own. One push is one step, and the glide the system plays after it is none
  (`lib/trackpad.ts`). They select nothing, so a field takes no swipe away, and a part that scrolls
  sideways keeps its own. A sheet under a mouse is a window's: it shuts by Close, Escape or the
  veil, never by a scroll past its top.
- **A phone's surfaces stand on one level.** No hairline under a row of tabs (the shown one's
  line alone), no frame round a search (a soft veil, the focus's line when typed in, the frame
  back with more contrast), no outline round the drawer's capsule: space and the type roles part
  things, never a line (owner, 2026-12-20).
- **One head on a phone.** A page gone into on the window's ground (an agent's sign-in where a new
  chat would be) puts its Back in the window's top line, in the drawer's button's place
  (`home/ground-page.tsx`), as a page of Settings and of a sheet does: no page draws a second head
  under a line that is there. A swipe to the right and the system's Back take the same step.
- **A phone's chat names nothing in its top line.** The line on a chat is the drawer's button and
  New Chat (the bell while there are events), 48px under the status bar: the person in a chat
  knows which it is, and the drawer says where it runs. Reading on down the chat puts the line
  away and leaves the screen to the words; a move back up brings it, and so does the chat's top
  (`workspace/use-line-away.ts`). An event waiting for the person keeps it.
- **A phone's composer starts everything on one edge**, 16px in: what is attached, the words, the +
  under them, and the project's, the branch's and the changes' words over the frame, which carry no
  frame of their own. Send stands 10px from the frame's side and foot. The usage ring comes with
  the chat's first figure. An app's page (Settings, a section) names itself there after Back
  (owner, 2026-12-20).
- **On a phone nothing goes with a message unasked.** The chat never sits beside a document
  there (a sheet is in front of it or gone), so the composer offers no file, terminal or page of
  its own; what a message carries is what the person attached (+, or a file dragged in).
- **A question on a phone is a sheet** from the screen's foot on the page's ground (the dialog's
  `data-phone`): its title the Place role, its sentence the Second, the act over Cancel, each a
  thumb's full width.
- **A question is answered from the keyboard, whole** (`dock/ask-focus.ts`). It takes the keys as it comes, unless the person types somewhere; ⇧⌘K puts them
  on it, and ⌃⌘A goes round the sessions that ask. A number picks, ↑ and ↓ move the mark, Return gives the marked one, Space ticks one of several, ← and →
  go between the steps (→ never sends the last), a letter or ↓ past the last row goes into an answer of the person's own and ↑ comes back out, Escape
  refuses. A question of two buttons has Return and Escape, said on them.
- **In Wing too.** A question that comes up over another app has no keys, since the person may be typing there: its buttons promise none, and one quiet
  line under it says what brings them (⌥Space). Then the question has them, before the field of the window under it, and gives them back once answered.
- **↑ and ↓ in the field go through what was sent** (`composer/recall.ts`): from an empty field, or with the caret before the first letter; the chat's own
  messages first, then this device's last hundred, each once. ↓ past the newest puts back what was being written. Once the message brought back is
  changed, the arrows are the field's again.
- **An agent's question stands in the composer's place** (`dock/ask-frame.tsx`): who asks, the
  question, a body that scrolls on its own (a command whole, in the code face), and the answers
  pinned under it. A permission's body says all the call was given (`lib/ask-words.ts`): what it is
  about, then each other place and argument by its name, and an input that came in part as it came;
  a call that changes files names the files, a moved one with where it was (`src/z.ts → a.ts`),
  a deleted one after that word (`delete a.ts`), and, as any call, every argument the files and
  their diffs do not say (`lib/ask-files.ts`).
  The agent's title, a tool's name among them, stays the question or stands first in the body:
  "Run this command?" takes its place only where the words under it say the same. A call asked
  about in other words than its own title has that title first in the body too. On a phone it takes
  up to 60% of the height, on a computer 45%, and in a low window (a phone on its side, an editor's
  panel) never less than its answers and a few lines of the question need: the frame then scrolls
  whole, and on a phone it and the chips over it stay under the top line (`apps/catalog/tests/low-chat.e2e.test.ts`). An answer that quotes the command again ("don't ask
  again for commands that start with `…`") quotes only its first words, as the body shows it whole;
  its whole words stay its accessible name.
- A new kind of text is a row of this table first, never a size in a sheet. `phone-type.e2e.ts`
  walks the phone's screens and fails on a size outside the table or a class drawn two ways.

## Size and shape

### Primitives' sizes

One kind of control has one size wherever it is drawn. The sizes as the product draws them
(measured in the preview at 1440 wide with a pointer, and at 390 wide under a finger), each from
the tokens, never a number in a sheet:

| Control                               | With a pointer                                                                                                                                              | Under a finger (phone)                                                               |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Line glyph (`Icon`)                   | 16, stroke 1.4, round ends; 12 for a chevron or a close in a chip                                                                                           | the same glyph; 20 to 24 on the top lines                                            |
| Icon button                           | 24 or 26 square, radius 6, no fill at rest                                                                                                                  | 44 or 48 square, no fill; pressed, it dims                                           |
| Push button (`Button`)                | 24 tall, 12/400, radius 6                                                                                                                                   | 44 tall, 14/500; a screen's one act a full-width 48                                  |
| Send                                  | 28 square                                                                                                                                                   | a round 40                                                                           |
| Switch                                | 28 × 16                                                                                                                                                     | 46 × 28                                                                              |
| Field (text, search, choice, stepper) | 28 tall, 13, one frame for all four: a hairline, radius 6, the line firmer when pointed at, the focus's colour in focus; a choice ends in the kit's chevron | 44 tall, 16 (no zoom on focus), on `--lx-field-bg`; radius 12, a search round        |
| Tab of the side or the drawer         | 24 tall, 12; the chosen one a veil                                                                                                                          | 48 tall, 16/500; the chosen one by its ink and a line under it, never a filled block |
| Row of a list                         | 36 (a session), 32 (a settings place), 24 (a tree, a menu)                                                                                                  | 52 to 60; a settings row 56 and taller with its hint                                 |
| Chip (branch, changes, a file)        | 22 tall, 12, radius 6                                                                                                                                       | 22 tall, 14, its press reaching 44                                                   |
| Check, chevron at a row's end         | 16 in the faint ink                                                                                                                                         | 16; the check of the one in use in the text's ink                                    |

A glyph is never circled or boxed to make it a button, a row carries no glyph of its kind, and
weight goes no further than 500 on a control and 600 on a title.

- **Under a finger** (a coarse pointer, wherever the ui is drawn: the window, a sheet over it, a
  chat alone) every target reaches 44 × 44 pt: a row or a field grows to 44 (a question's
  answers, a new chat's rows, Settings' list), and a small control keeps its look while its press
  reaches 44 round its middle by an invisible edge (an icon button, a chip, a crumb, a tab, a dialog's
  close; the chips over the composer reach it upward, never into the field); a row that scrolls is
  as tall as that, or it would cut it. What shows when pointed at stays
  in sight (a code block's actions) or takes no tap. What only the wide window has is held to this on
  a phone unfolded (`apps/catalog/tests/finger-reach.e2e.test.ts`). In a
  phone's window (the window's look under 40rem) the composer's foot is drawn at a finger's size
  instead: its buttons and chips 44 tall, their glyphs 18, Send a round 40 pt button; a menu's
  rows in its sheet are 52. The composer stands clear of the home bar's space; on an iPhone, whose
  bar is a thin line, 12 pt into it (`--lx-home-give`, set by the host), so 30 pt from the foot: any
  lower and its corners meet the screen's round ones.
- **Hit targets** are at least 20 × 20 pt, and 28 × 28 by default. Adjacent buttons in a bar touch:
  their hit regions are contiguous, so a hover never flickers in a gap.
- **Control heights** follow macOS 26: small 20, regular 24, large 28 pt. The bar's buttons
  are 28.
- **Rows**:
  - session rows are 36 pt with a mark of where the session is from (below). A secondary line reports the work
    going on or what needs attention; it does not repeat the pane kind. Other side rows are
    44 pt for two lines or 32 to 36 pt for one;
  - menu and suggestion rows 24 pt, with 5 pt padding above and below the list;
  - a row of the side's tree of files is one line, 24 pt: a 16 pt chevron where it is a
    folder, a 16 pt picture, the name; 12 pt further in for each folder it is under. The tree
    fills the sidebar body in the Files view, in place of the sessions and their search.
    Sessions, Files, Git and Devices are tabs as wide as their words ask, with one keyboard
    stop. The Git branch row keeps sync
    (showing only non-zero ahead/behind counts, or a quiet sync glyph when even), the tree/list
    view toggle, and `⋯` together at its end. Above the list, the commit composer is one light
    translucent capsule holding the borderless auto-growing message field (whose empty placeholder
    carries the quiet scope, `Message · N tracked`) inline with a square check-icon commit button
    (lit in `--lx-ink` only when ready, carrying its full label and shortcut in `aria-label` and
    tooltip) and no interior divider. Git groups changed
    paths into collapsible folders with a quiet count badge and clear spacing before diff stats.
    It uses the Files view's icons, keeps status at the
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
- **The side** is 300 pt by default, 248 to 480 pt when dragged (`workspace/panes.ts`), and never
  more than half the window. Shut, it is a rail.
- **The chat composer** is the pane's foot; nothing sits under it. Its frame holds the field and,
  under it, the **foot row**, 28 pt, the same in every host and width: "+" for what to add (the
  window's menu on mice, or a bottom sheet under a finger with Camera / Photos / Files tiles above
  Add Context… `@` and Use a Command `/`), where there is Wing whether this chat may use the Mac's apps
  (`wing/mac-button.tsx`: a quiet glyph, lit with "Mac" beside it while it may), the **unified model, mode and effort chip**
  (`composer/model/model-chip.tsx`: the agent's mark, 16 pt, the model's short name, the active
  effort level, a warning mode tag in `--orange` whenever the chosen mode lets the agent act
  unasked, and one down chevron — falling back to `composer/agent-options.tsx` only when an agent
  exposes options without a model), then, from half the context used, the usage ring, and at the trailing end a call and the
  microphone, or, with words or at work, the microphone and Send or Stop. Nothing else: what has nothing to
  say is not there (owner, 2027-01-01). Pressing the unified chip (or ⌘.) opens the ui's one picker frame (`composer/model/model-panel.tsx`,
  a bottom sheet under a finger): the model browser above
  (a provider's name a label in the list's flow, never a band of its own that rows scroll under)
  and under it the agent's options as one row of chips scrolled sideways (`AgentChips`): Mode,
  Effort, each boolean, each other choice, and Remote Access where the window runs its computer
  (`composer/remote-page.tsx`), each its name and what it is now. A boolean turns at a press; a
  choice opens its values, each with its description cut to two lines, and a pick applies at once.
  On a desk they take the picker's place under "← Mode"; under a finger they are the sheet's next
  page (`SheetStack`), named by its head, and the system's Back takes one step up. The row
  never wraps and nothing reaches under Send: where room runs out the model's name is cut at its
  end, its mark kept; no other label is cut. The field starts two lines tall and grows to `min(200px, 35vh)`,
  then scrolls; in a short window it grows less, leaving room to read the conversation. Its
  placeholder says what it takes: "Ask anything — / for commands, @ to attach" in a new chat
  ("Ask anything" in a phone's window, its + offering the two), "Reply…" in one under way, "Type
  to queue…" while the agent works. A phone's window says no tip of its own over the composer, and
  none stands over a question of the agent's, which has the field's place.
- **Send** is the composer's one accent (`.btn.go`, a 24 pt square, the chips' height; in a
  phone's window a 32 pt circle with an 18 pt arrow, centred in a 44 pt slot as the + is, its
  press reaching 44 round it): no heavier than the controls beside it. Empty and idle it is off;
  with words it sends (Return); while the agent works and the field is empty it is Stop
  (Escape, said in its tooltip), and with words it queues them (Return). What comes up there
  under the hand, Stop after a message is sent and the microphone after Stop, takes no press in its first
  half second (`lib/meant.ts`): it is the second one of a double click. Queued messages wait
  in a strip over the composer, one line each with Edit and Remove, the first with Send Now
  (and, with two or more waiting, Merge, which makes one message of them all: the words in order
  with a blank line between, each file once);
  they go in order as each turn ends. Edit is on every message: what stood among its words comes
  back as its chips, and a terminal's output, a diff or a chat gathered for it as a chip that
  sends the same text again. On a message the computer has not said it has yet both buttons stand
  in their place, off, their tooltips saying so. The queue is the computer's (localixd): every
  device shows the same one, and it goes on with no window open. A stop, a failed turn and a
  restart of the computer's service pause it, and the strip says which ("Paused after the stop",
  "after the turn failed", "after the service restarted") with Resume; when the first message may
  have gone already, it says that instead, as it is what Resume decides. One that did not go comes
  back into its own chat's field, with why in the line over it until it is sent again or the line
  is hidden; words that come back
  leave the caret where the person types.
- The composer sits directly on the window's material with no fill of its own. Its chips are
  quiet at rest, 24 pt tall with 12/15 words and 14 pt icons, `--lx-radius-2`, no fill; `--lx-veil-2`
  pointed at and while their menu is open. Hover and focus change the field's border.
- **The model's menu** is the window's own menu (`menuAbove`), opened by the model chip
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
  description or folder at the trailing side in Subhead and `--lx-fg-soft`, a folder cut at its
  start so its last names show; a folder's row ends in a right chevron. The `@` list is
  everything a chat may be given, in one place (`runtime/src/mentions/top-level.ts`). Its top is
  three groups, each under its name in Subhead, semibold and `--lx-fg-soft` (as a menu's section
  heading), drawn only while more than one has rows: Open (the chat's own tabs, the one in front
  first, five at most: a file, a terminal, a web page, a device), Context (Changes with the count of
  files, when anything is uncommitted; then a row that leads into each kind there is something of:
  Git with its branch, Sessions, Terminals, Pages, Board, Projects, each with its count), then
  Files, the project's folder. What is typed is looked for in every kind at once, commits from the
  third letter: the kind with the best match comes first, each with its best few. A kind the host
  cannot read is not there. A row that leads somewhere is a level: Return, → or a click opens it in
  place, listing its entries narrowed by what is typed after the `@` (a commit by its subject or its
  short name, a session by its title, with the folder of one that works elsewhere); a folder, a
  project and Changes attach by Return and open by →; over them the crumbs,
  28 pt under a hairline: Back (a 24 pt icon button), then `@` and each level opened in
  Callout (a folder's name, "Commits"), each a way back to its level, the last in `--lx-fg` and
  semibold; Backspace with nothing typed after the `@` goes up one. Return or Tab on what can be attached puts it in the place of the `@` and its word.
- **What is attached stands in the words** (`composer/field/`, `composer/draft-text.ts`), at the
  caret, and goes to the agent there: the message is read in the order it is seen. It reads as a word
  of the message: its picture (a file's as the side's tree draws it, a source's line glyph, a
  picture's own thumbnail), then its name in the words' size and ink, its lines in `--lx-fg-soft`
  (`:12-20`), at most 240 pt and cut at its end, with no frame, no ground and no line taller than the
  rest. It is one thing to the caret, to a selection and to Backspace; an undo puts it back, and a
  copied stretch keeps it. The path is its tooltip, and a press opens it. Pointed at, Remove (×) takes
  its picture's place, and a picture shows larger over it. Pictures with no name are Image 1, Image 2.
  Send works with attachments and no words.
- **What the editor offers** (its file, or its selection) is no word of the message: a chip in a row
  of its own over the field, taken by default, its act Leave Out (the crossed eye) or Include, until
  the editor's file or selection changes or the message goes. The same file and lines attached in the
  words stand in for it.
  With one of the agent's commands (`/mcp`) it is left out by default, as a command goes alone;
  Include still takes it in.
- **A file picked shows at once** (`composer/attaching-chip.tsx`): it stands in the words from
  the pick, a picture or a video by its first frame, dim under a ring that fills with what the
  computer has taken of it (`leaving`, never a guess; it turns until the first of it has gone),
  and clears as it arrives in the same place. Files go one after another, each to the chat it was
  picked in. × takes one back on its way. Send pressed meanwhile waits and goes by itself with
  every file in it.
- **A source of the session is a chip too**: the uncommitted changes ("Changes", then the
  project folder's name), the session's terminal ("Terminal", then its title) and a commit (its
  short name, then its subject), each with its line glyph (14 pt) in the picture's place and the
  rest in `--lx-fg-soft` after a space. Its tooltip says what a press does ("Show the uncommitted
  changes of app"): the changes and a commit show the side's Git view (the side opened first),
  the terminal is brought in front with the keys. What it holds is read as the message goes,
  never when it is attached, so the agent has it as it is then; one the app could not read
  keeps the message from going, and the failed turn says which and why, with Retry.
- **Anything let go over the chat** (files and folders from the Finder or the side's tree)
  becomes chips; a picture goes with the message as itself. While a drag the chat takes is
  over it, a 2 pt line of `--focus` runs round the page 4 pt in, `--lx-radius-4`, over everything and
  moving nothing; it fades in and out over `--lx-t-fade`.
- **A sent message shows its parts** where they stood among its words, without acts; a press
  opens the file or shows what a source names, as in the field. A chat opened again reads them
  back from what was sent.
- **Paths in an answer open where they point**: inline code that reads as a path, a Markdown
  link to a path, a bare path with folders and an extension in the words, each with its line
  (`:12`, `:12:4`, `:3-9`, `#L3-L9`). The host is asked once the answer has settled, and only
  a path it found becomes a link; until then it reads as written, so nothing changes while
  words stream. A path found reads as the file it names, not as a link's words: a quiet chip
  (`--lx-veil-1`, a hairline, `--lx-radius-1`) with the file's picture (13 pt), its name and its line in
  `--lx-fg-soft`, lighter under the pointer (`--lx-veil-3`), monospaced when it was written as code; the
  path from the session's folder is its tooltip. A Markdown link's own words keep a link's look
  and run with the sentence: they break between lines as text does, and the mark after a link or
  a chip never starts the next line (`answer-wrap`). A picture an answer shows is drawn, or its
  own words are the link to it: to the web when it does not load, to the file when it is on the
  computer's disk; the browser's mark for a broken picture never shows (`session/items/picture.tsx`).
  A diff of several files names each by such a chip, its folder after it in `--lx-fg-faint`; a tool's
  other locations are chips with no ground until pointed at. A tool's row that worked on a file names
  it after its verb: the file's picture, its folder's name and its own (`src/cart.ts`), the path in
  its tooltip; the row's Open file opens it. A picture a tool
  gave (a screenshot, an image it read) shows as a thumbnail on a hairline, at most 320 × 200,
  and a press shows it large.
- **A picture is looked at one way** (`controls/picture-view.tsx`): a tool's, an answer's, one
  attached, a file's. It comes out of the small one that was pressed, alone on the window's
  ground, and goes back into it. One finger carries it any way, smaller and its ground fainter the
  further it goes; let go 88 px out or on a flick, it shuts, else it returns. Two fingers bring it
  closer around the point between them, a double tap to where it fills the window and back; a
  closer one is moved within its edges, runs on from a flick, and is never shut by a drag. Pinched
  under four fifths it shuts. A mouse has the same by its wheel, a trackpad's pinch and `+`, `-`,
  `0`. A press beside it, Close, Escape and the system's Back shut it. A finger catches it on its
  way, and under Reduce Motion it fades. Two fingers on the small one, in a chat or in a file's
  sheet, take it up where it is and go on; a sheet is moved by one finger alone, the first. The chat's page may draw such pictures from their data (`img-src data:`) and loads
  nothing from anywhere.
- **What a text asks is worked in the agent's reply alone.** A question, a card deck, a form or a
  button a reply draws answers as the person's next message (`session/items/interactive.tsx`). The
  same source in a tool's result, a thought, a summary, a subagent's report or a file is read as it
  is written: those may be anyone's words, and none of them speaks for the person.
- **Nothing in the chat turns.** A step at work keeps its kind's glyph and a band of light sweeps
  across its name (`Shimmer`, 1.8 s a sweep), as across Working under the last reply, a subagent's
  name at work and the plan's step in hand (a ring in the text's colour). When a chain settles,
  its summary rises word by word out of a blur in the call's place (`BlurWords`). Reduce Motion
  draws both still, in the quiet ink.
- **A chain of calls is one line** in the chat: its mark, what is at work (or the summary), the
  count while it works (2/5), how many failed and its time, and a chevron that shows while it is
  pointed at, and always under a finger. The summary begins with what matters most, so a narrow line cuts the least of it: what
  changed, what ran, then what was only read. A press unfolds its steps under it, in the chat, and
  turns the chevron down; a second press folds them away. Nothing opens over the chat. The steps'
  glyphs stand in one column under the chain's, one hairline running between them, and every step
  that holds anything opens: a failed one, and the only call of a chain, open already. A chain may
  hold thousands, so only the steps near the view are in the page (`activity/step-list.tsx`), and
  nothing of it is seen: the rest keep their room, and what was opened, folded or marked stays as it
  was left.
- **A step's line says it in words** (`lib/tool-words.ts`): what the agent says a command is for
  ("Read the dataset card"), and the command itself, monospaced, only where it says nothing; a file
  by its folder and name, once (Read and `sync/retry.ts`, never cut on a phone); a search by what it
  looked for; a server's tool by what it does (Create issue, of `tracker`). Its glyph is its kind's
  in every state, and a band of light crosses the words while it works. **One fact stands at its
  end** (`lib/step-facts.ts`): how it failed (Exit 1, in red), what it changed (+9 −3), else how long
  it took from a second on.
- **What a step holds stands on the page's ground under its words**, with no box, fill or rail of its
  own, in the small type (`--lx-text-xs`): a command after a `$` and what it printed, its last lines,
  which follow the end while it runs, as ACP v2 tells a terminal in the session's updates
  (`terminal_update`, `terminal_output_chunk`); a file the agent read as its code, coloured by
  flowdown's highlighter, its own line numbers in a quiet gutter; an edit as its patch, one number a
  line, added and removed lines on their washes, a hunk told by the function it is in; words a call
  gave back as an answer reads, smaller; and what a server's tool was asked as its fields by name,
  never as JSON. Nothing is said twice: not the command in the line and again under it, not the file
  the line names, not the input of a call whose body shows it.
- **What is long keeps to a few lines** (`session/tools/clip.tsx`): a command three, an output ten,
  code twelve, a patch sixteen, the cut edge fading, and one quiet "Show all 214 lines" under them.
  Nothing in the chat scrolls inside itself until that is pressed; then it is at most three fifths
  of the window tall, and Show less folds it back.
- **What was pressed stays where it was pressed** (`session/hold-place.ts`): a chat at its end lets
  go of it for a step the person opens, and the step's line does not move while it opens, however
  much comes under it; Show all keeps the text's first line. Scrolling, Jump to latest, or a message
  sent, gives the end back: what the person sends brings the chat to its end from wherever they read,
  but not one that waited in the queue or came from another device (`session/sent-here.ts`). Only a chat shorter than its window, which stands at its foot, first takes the room over
  it.
- **What can be done with a step is a glyph in its line**, there while the step is open
  (`session/tools/tool-acts.tsx`): open the file, open the diff, undo, copy the output, stop. Under a
  finger they stand 44 apart, a step's line is 36 tall and has no chevron.
- **Subagents** are what the daemon says of them: ACP's own `subagent_update` and
  `session_message` (ACP v2's own, asked for by no capability), or a harness's work it marks
  `ai.localix/subagent`. Where one began (the moment it was said to start, or its launching call)
  it is a card of its own, pressed as a whole: its state, its name over what it is on, its time and a
  chevron; it opens its own work in place of the chat. What a subagent made never shows among the
  chat's own steps. What is at work beside the chat is **one line** at the top of the composer's own
  frame (`dock/work-strip.tsx`), the subagents and the commands that still run together, for as long
  as each says it works (they outlive the turn that started them): it speaks of the one that wants the
  person first and counts them all, and opens to a row each, a subagent under the one that launched
  it, with its time, and a Stop where it offers one. A command is called by what the agent says it is
  for, and the last line it printed stands after it only when that line says anything: a rule of
  dashes does not. A line never stands empty: what no agent named is called by its tool call, else by
  its kind. Inside a subagent **its head says where the person is**: on
  a phone the window's top line (Back, its name over "Running · 2m 05s · 14 steps", and a press on the
  name turns to another), elsewhere the path from Chat, the same facts, and its neighbours (← and →).
  The composer gives way to one line in its frame: "Write in the chat…", which leads back with the
  caret in the field, and this subagent's own Stop where the chat's is; the strips, the chips and the
  suggestions are the chat's and step aside. No second panel says again what the head says.
- A failed reply shows its reason and Retry once, in the conversation. Errors from
  changing a session setting use a bounded notice above the composer without taking focus.
- **The composer's status line** (an agent that could not start, localixd being installed, a
  chat switching agents) is one row at the top of its frame: the mark, the words on one line
  that scrolls sideways however long they are (`.across`, an edge with more past it fading),
  and its buttons at the end, always in their place. It never wraps.
- Conversation and composer share a reading column. The person's message uses the same
  corner and edge as the composer, with a faint ink tint rather than a solid card.
- **Jump to latest** (`.lx-jump` in the chat, `.lx-tty-latest` in a terminal) is a quiet frosted
  translucent circular icon button (36 pt, 44 pt touch reach on coarse pointers, hairline edge,
  solid fallback under Reduce Transparency or Increase Contrast) centered above the dock when
  scrolled away from the end, carrying its label for assistive technology and tooltip rather than
  a text pill.
- **The usage ring** by Send is all of usage in one control: 14 pt, filled with the share of
  the context in use, no figure beside it, an empty ring when the agent gives no context size or
  nothing is used yet; `--lx-fg-soft`, `--orange` from 75%, `--red` from 90%. Pointed at or reached by
  the keyboard it shows this chat: the context (`69% · 176K / 256K tokens`), the last turn and
  this chat's totals, each a figure with a dim line under it, and Compact Now when the agent
  offers `/compact`. Pressed, it opens the usage panel with every agent's plan windows, each a
  quiet row (its name and share, a thin bar, when it resets). Under a finger, with no pointing,
  a tap opens the same lines as the ui's bottom sheet in the phone's type roles, Plan Usage a row
  of it; Back from Plan Usage is the chat (docs/windows.md, "A phone's map of places"). The
  composer's row has no plan chip.
- **A card opens by pointing only as the mouse comes to its thing** (`usePointerAt`, `controls/in-page.tsx`): the usage ring's, a picture's and an answer's figures. What comes under a mouse at rest,
  since a button beside it went or the talk scrolled, opens nothing: nobody has pointed at it. One that the keyboard has opened stays while the focus is in it, in a window that is left for another too
  (`lib/focus-left.ts`): the focus is where it was as the person comes back.
- **Near a plan limit** (a window at 80% or more), one line over the composer, its clock on "+"
  and its × on Send: the clock in `--orange` (`--red` from 95%), `Approaching weekly usage limit`
  (`Weekly usage limit reached` when full), dim `Resets Mon, Dec 7, 9:00 PM`, Details (opens the
  usage panel) and ×, which hides it until the figure changes.
- **The line over the composer** (`dock/alert-line.tsx`: a sign-in wanted, a chat that did not
  start, a limit near) is one line in any width: its words are the sideways row (`.lx-across`),
  never wrapped and never cut with an ellipsis, the edge with more past it faded, and its action
  and × stay whole at its end, out of what scrolls (`apps/catalog/tests/alert-line.e2e.test.ts`;
  owner 2026-12-17: the limit's line in two lines on a phone broke the rule of rows).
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
- **Radii** are tokens (`--lx-radius-1` 4, `--lx-radius-2` 6, `--lx-radius-3` 8, `--lx-radius-4` 12, `--lx-radius-round`). Nested shapes are
  concentric: the inner radius is the outer radius minus the padding between them, never more.
  A capsule's radius is half its height. A row of a list 32 tall or less has 6, a taller one 8.
- **The side's heads** stand on one grid (`side-heads.e2e`): what Sessions, Files and Git each
  start with is 16 from the window's edge, the icon button at the end is under the fold button,
  and their words are on one middle line. The tabs of the side and of the panes share a line too,
  and the rail's fold button is on it. A tab pointed at is lighter than the chosen one.
- **Hairlines** are 0.5 pt at 2×: `--sh-hair` round a floating surface, `--hair-in` inside a
  control or a row. Both turn a full point under Increase Contrast, where what floats (a menu, a
  card) has a firm edge as any framed control, and lighten in an inactive window.
- **Spacing** keeps a 4 pt grid: 8 between related things, 12 to 20 between groups.
- **A row that holds more than fits scrolls sideways** (`.across`): it has no bar of its own,
  an edge with more past it fades over 24 pt, a wheel turned up and down moves it, and the
  chosen item is kept in view. A row never wraps, narrows its items or puts the rest under a
  menu, and a name in it is never cut. The window's breadcrumbs (keeping the active trailing step
  in view), the window's row of documents, the status bar's items,
  the side's bands (the Git view's repository and branch, the Files view's folder), the offer
  bar's sentence, the search's scopes and the chat's Git chips are this row. What a row's place acts on stays put at its end, out of what
  scrolls (the Git view's sync and More, an offer's buttons, a status line's). A button in
  the row draws the keyboard's ring inside itself, since the row clips what is outside it,
  and a hairline over or under the row is its holder's, so it never fades with the items.
- **Elevation** has three steps, each with the hairline:
  - `--sh-hair` for every floating surface;
  - `--sh-pop` for popovers;
  - `--sh-lift` for a carried tab and notices.

  The window's own menus (the bar's, the Event Center), the search's list and the dialog's card
  stand on the window's glass ([Glass](#glass)) and carry the composer's edge (`--surface-edge`,
  a full point) and a soft shadow under it instead of a hairline.

  Dark needs about twice the shadow alpha, and its hairline carries the edge.

### One source, checked on every change

What the catalogue shows is what every product draws, because every product takes it from one
place: `packages/ui` (and the kit's tokens). `check-styles` holds it (`ui-restyle`, `ui-markup`,
at zero):

- a host's or the catalogue's sheet never names a ui class (`.lx-…`, `.fd-…`): a host sets
  tokens (`--lx-*`), never a primitive's look;
- an app never writes a ui control's class by hand (`className="lx-button"`): it takes the
  component (`Button`, `FirstPage`, `FirstHint`…). A page's root (`lx-ground`,
  `lx-viewport`) and the two primitives that are a class alone (`lx-input`, `lx-quiet`) are the
  only ui classes an app writes;
- a missing variant goes into the primitive for every caller (`ProgressBar`'s `thick`), never a
  second component beside it.

### Geometry, checked on every frame

What a person sees as "crooked" is a fault the layout tests find (`apps/catalog/tests/
geometry.e2e.test.ts`, `bun run test:layout`, on a Mac before a change a person sees is called done and before a tag; CI
runs it only by hand, since it needs the Mac's font). They walk every frame
the catalogue lists, a screen at 320, 380, 720 and 1024 and a page or a window at a phone's 380
and a desktop's 1024, and every one under a finger on a phone unfolded, whole (750 × 832) and over
its keyboard (750 × 416), and hold each to all of these; a frame added to the catalogue is held to
them with no change to the tests, and each check is proven on parts made faulty on purpose
(`geometry-checks.e2e.test.ts`). A frame shows the state it is named for: one whose state is a
press, a pointer or typing away names them (`press=`, `point=`, the story's `keys`,
`apps/catalog/src/frame.tsx`), and is measured once they are done.

- **Nothing past the room's edge**, outside a part that scrolls.
- **No text cut**: across only with an ellipsis; at its letters' foot never (a label's line is as
  tall as its letters' ascent and descent, so `line-height: 1` under `overflow: hidden` is a cut).
- **No two controls over each other.**
- **A control's content in its middle**: a glyph to half a pixel, words to one. A control lays
  its content out itself (`inline-flex` or `grid`, centred), never as a glyph in a line of text,
  which sits on the line's baseline.
- **A glyph a step from its words**: at least the smallest space step (4px) between a line icon,
  a picture or an agent's mark and the words on its line.
- **No short word broken over lines**: a box too narrow for its words (a label squeezed to a
  column of letters) is a fault; a long address or path may break anywhere.
- **Rows of one list agree**: a part of a row (its mark, its words, its acts) stands in one place
  in every row, by its start, its end, its middle or its gap from the part before. A row's acts
  are columns kept in every row, never wrapped under its words in one row and beside them in the
  next.
- **One owner for each thing an element is laid out by**: two of the ui's classes on one element
  never both set one property of its layout (its display, size, padding, gaps, alignment, type
  size). Two components that happen to take one class name is how a code block came out a column
  of letters and a menu's "⋯" off its button's middle. A modifier is written on its owner
  (`.lx-first.lx-gate`), so it wins by being more specific, not by the order the sheets load in.

## Focus and selection

- **Hover** lights a row or a button at once, and the light goes out over `--lx-t-out`. Only a
  colour moves. Rows in a list don't otherwise move on hover. Every `:hover` rule stands inside
  `@media (hover: hover)` (or `pointer: fine`): a touch screen keeps the last tapped control
  "hovered", and its pointing look would stick there (`check-styles`, `touch-hover`). What also
  holds without a pointer (an open menu's `[aria-expanded]`, a focus) stays outside it. What code
  opens on a hover is a mouse's alone: a finger's tap leaves a pointer behind, and what comes to
  stand under it would open unasked (`glyph-cards`).
- **Press.** Every custom button has a pressed state, shown at once (`styles-press.test.ts`):
  `--lx-veil-1` inside a framed one; `--lx-veil-3` for an icon, a row or a word on the ground;
  `--lx-veil-4` where it has a fill of its own; and `--lx-press-opacity` for words read inside a
  line and for a picture, which have no ground to darken. A phone's settings rows dim too, with no veil. The one list
  is `base.css`.
- **Selection:**
  - The shown tab's row is a neutral fill with a hairline, as a browser's tab list is.
  - The keyboard's pick in a list (the side's arrows, the tree's) is the row in the keyboard's
    ring, while the list has focus; the list itself takes no ring. The pointer's hover is a
    lighter fill: never the same look as the pick. A menu's row under the pointer or the
    keyboard is the accent, as the system's menus are.
  - In an inactive window every selection is grey
    (`-apple-system-unemphasized-selected-content-background`), with the normal ink.
  - Words that are chosen (`--lx-selection`) stand on a grey as far from the ground as the system's own selection is: 20% of
    the ink in light, 28% in dark, 12% and 16% in an inactive window, 40% under Increase Contrast. A thing among them (a
    file, a picture) is in the same even stretch. A list's pick is the fainter fill (`--lx-suggest-selected-bg`).
- **The inactive window recedes** (`data-inactive`):
  - glyphs drop to about 60% opacity;
  - the accent turns the system's grey, and selection turns grey;
  - hairlines lighten, the keyboard's ring fades, and a field typed in keeps only its resting
    hairline.

  The material stays as it is ([Glass](#glass)).

- **Focus is quiet and of the text's colour: never the accent, never a glow.** One place sets
  it for every page (the kit's `tokens.css`: `--lx-focus`), and a page says only where a ring
  sits differently.
  - **The keyboard's ring** shows for the keyboard only (`:focus-visible`): one firm line of
    the text's colour at half strength (`--lx-ring`: 2 points, 2 off the control; inside a row,
    a bar's button or one packed beside others), round buttons, links and rows. It follows the control's corners, the smallest radius where
    it has none; a settings row's stands on the ground that reaches past its words. A pointer's
    click never draws it.
  - **A field typed in and a pop-up chosen from take no ring**: their own hairline is a step
    firmer (a full point, the text's colour at about a third) while they have the focus,
    however they came by it. Recording a shortcut looks the same, since it is typed in.
  - **A divider and the side's edge** are a firmer line of the same colour under the pointer,
    held, or under the keyboard; their width never changes.
  - Under Increase Contrast the ring and the line are the text's colour in full, the line two
    points.
- **The keys nobody holds are the chat's** (`composer/keys-home.ts`), wherever there is a keyboard:
  - its field has the caret as the chat comes on the screen (the app opened, a chat chosen in the list or in ⌘P), and as
    the window comes to the person;
  - a press on the ground of its frame gives it the caret, and a press on a button there never takes it away, Send
    the first of them;
  - a press on what is read leaves the keys with nobody, so that words can be chosen and copied. The next letter, ⌘V, ⌘Z
    or ⌘A goes to the field all the same, after what is written there and never in place of words chosen in it before;
  - what holds the keys keeps them: a search, a list walked with the arrows, a menu, a dialog. A terminal or a file that
    was written in last has them back before the chat, until the chat is pressed. A card that is open is open still as the
    window comes to the person, and the first letter goes to the field and shuts it;
  - under a finger nothing of this happens: a keyboard comes up by a tap in the field alone.
- **What is let go over the window brings it the keys.** A drag begun in the Finder leaves the Finder in front, which would
  have the next letters; the window comes forward as the drag ends in it (`drop.rs`, `followDrops`), and Wing takes the
  keys and leaves the app under it in front. The layer that said where to let go is gone half a second later.
- **The keyboard reaches everything:**
  - Tab and Shift-Tab move through the controls;
  - the arrow keys move inside a list or a menu;
  - Return and Space act;
  - Esc closes a menu and gives focus back to what opened it;
  - Tab in a menu closes it and goes on from its button; past a card's last control it closes
    the card; in a dialog, a drawer or a picture it goes round inside;
  - a menu closes as its window gives way to another;
  - the focus is never lost to the page: what opens a place has it back as the place shuts, and
    a control is never hidden while it has it (`apps/catalog/tests/focus.e2e.test.ts` walks every
    story);
  - a menu opened by a mouse shows no ring until a key moves in it.
- Standard text editing works in every field: ⌘A, ⌘C, ⌘V, ⌘X, ⌘Z, and Option and Command with
  the arrows.
- The arrow cursor is used over controls and rows, the I-beam over editable text, and the
  pointing hand only over links. Chrome isn't selectable (`user-select: none`).

### A place gone to

Whatever takes the person somewhere (the status bar's computer to its section of Settings,
Check for Updates to Updates, a notice, the search or a chat to a tab, a chat to a file's line
or to its entry in the tree) shows the place itself, not only the page it is on: the place is
brought to the middle of what scrolls it and lit for 1.6 s with a ring and a tint of the text's
colour that rise from its own edge and settle back, never the accent. With motion reduced it is
lit without fading; with more contrast the ring is firmer. A place not drawn yet is waited for.
A list that draws its rows as it scrolls (the tree) keeps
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
- **The window's search** (⌘P, the field in the bar's centre; `packages/ui/src/palette/`) rests
  on a quiet recessed veil with no resting border (restoring its edge under Increase Contrast),
  collapses to a borderless icon button below `52rem`, and takes
  what is typed in that field; its list drops under it drawn as a
  menu is: the window's own glass under it (`glass`, as the open list's), 28 pt rows with the
  picture of each type (the side's own: a session's agent or file picture, a command's
  glyph, a folder), a section heading per type, the keys on the right as a menu shows them, the
  pick in the selection's grey. It is the one list that moves, as the owner asked (2026-11-30): the pick
  glides from row to row, the scopes' fill slides and their counts roll, rows rise into place, the
  list glides to its height and the field shakes once when nothing is found; under Reduce Motion
  each is a cut. Pointing at a row moves nothing in or around it. It is the window's open menu:
  the window under it takes no click, a press outside closes it, Escape clears and then closes.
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
  size menu uses), 12 pt, and how many panes are put by, in Subhead and `--lx-fg-soft`, fading as the
  other glyphs do in an inactive window. It is no button: ⇧⌘↩ and the menu undo it. Its words
  ("Zoomed, 2 panes hidden") are its name for VoiceOver and its tooltip, and the row's and the
  crumb's tooltips add them. The shut side's rail shows the tile alone.
- **An event's row leads to what it is about.** Its click, and its system notice's, bring that
  in front: a tab that is open is shown; what has no tab is opened as one, and its line is then
  done with. A row that leads nowhere has no click (an agent's session that runs in another app
  is one: the app continues no agent's session).
- **A terminal the app has no room for** is not opened, and nothing is ended for it: one quiet
  line of the Event Center in its project ("Terminals Not Opened", not urgent), titled by the
  terminal's command, "Not opened: 128 terminals are open, the most this machine holds" beside
  it, and Dismiss alone, since nothing there would make room. It goes when a terminal opens in
  that project again.
- **One mark leads a session everywhere** (`controls/session-mark.tsx`): its row, the crumbs, its tab, the palette, Localix Wing, on a computer and a
  phone alike. The first there is of: the app the person asks it from, by the app's own picture (its first letter until that comes); the agent's
  mark; the neutral glyph of a chat. A session begun over an app in Wing is that app's, and goes along as it is asked from another; one of Localix Code's
  own that is only taken into Wing stays its agent's. localixd keeps the app and its picture (`ai.localix/app`), so a phone shows them too. How a session
  stands never takes the mark's place: a spinner at work, the warning glyph as it asks, a check once done stand at the row's end, or in Wing, whose
  pictures have no row, in the picture's corner.
- **What the person picks for a chat is what the next one starts with** (`packages/core/src/picks.ts`): the model of all, and by agent the mode, the thought level and
  each other option, whichever window or device it was picked on. A level the chosen model has not is kept for one that has. A chat that stands keeps
  its own, which localixd sets again whenever its agent has to be started anew or its model is changed.
- **What waits for the person** has one list, the Event Center, plus completed-reply tracking
  (`notification-policy.ts`) governed by Settings → General → Alerts (`desktop.notifications`:
  All, Questions Only, or Off). System notices run through each platform's own strategy (macOS
  `UNUserNotificationCenter` with `threadIdentifier` grouping and Dock badge, Android
  `NotificationManagerCompat` with per-category channels and tap routing, browser badge/title plus
  opt-in Web Notifications while hidden). Anti-spam rules suppress notices for the active focused
  chat, ignore baseline/reconnect snapshots, require a minimum turn duration for routine replies,
  apply per-session cooldown, and retract notices automatically as soon as the person views the
  session or answers. A turn that failed or met a limit says so in place of Finished replying, and
  one the person stopped is not told. None of them animates or takes the focus.
- **A notice is answered where it is read** (`notice-answers.ts`; macOS and Android draw the
  buttons, a browser's notices only lead back). A permission has Allow (once) and Deny (once), a
  finished chat Reply with a field. A question (`notice-question.ts`) is said with all its choices,
  numbered, as the system cuts a button's words: up to three are a button each, Reply beside them while a button is left; more than three are
  listed with Reply alone, and several questions, or several answers to one, are answered in the
  chat. A chat that asks while the person is away is opened then, so its notice says what it asks.
  Allow is offered only where the notice shows the whole of what
  is allowed, the tool, every argument of the call and each file with its folder (240 characters,
  5 lines, 3 files); else, or where the call's input came in part, or nothing but its title is
  known and that is no command, or a command's call was given arguments and no command among them,
  Deny alone, and the rest is read in the chat. All but Deny ask for
  the device to be unlocked; Android before 12 cannot ask from a button, so there such an answer
  waits on its notice, whose tap asks and sends it. An answer names its question by what it says,
  never by its number, which another question has after a new link. One that reached nobody in 30 s
  is said again, a message written kept in its chat's field. One given while Android had closed the
  app is kept by the app itself until its notice is tapped, and is sent once; what opens the app
  only names a chat, and never says anything in it.
- **An agent at work is shown while the person is away** on a phone (`work-notice.ts`): the chat's
  title, the step of its plan and the steps done, or how many sessions work; one quiet
  notification, the system's live one where there is such, gone as the app is opened or the work
  ends. The service under it (`KeepAliveService.kt`) is what keeps the phone linked meanwhile.
- **What another app shares** (Android's Share, `shared-in.ts`) goes into the field of a new
  session, after what is typed there: a page's title over its address, files as the paper clip
  attaches them. Nothing is sent by it. Files wait 30 s for the computer; what did not go is one
  toast with its name and why. Parts put into a chat whose field is not on the screen wait in its
  draft (`page/drafts.ts`), and a field on its way out takes none.
- **The app's icon has a menu** (`recent-chats.ts`; the Mac's Dock, a long press on Android): New
  Session, then the project's last three chats by title, the last written first. A chat's row
  brings the window in front on it; one that is gone gives way to a new session. The list is the
  window's in front, and is emptied as the person signs out.
- **Some shortcuts work in any app** (`anywhere.ts`, the Mac): New Session from Any App, ⌃⌥⌘N, and
  while Localix Wing is on ([Over other apps](#over-other-apps)) a pair, Open Wing, ⌥Space, and the same with Shift, Open Localix Code,
  ⌥⇧Space. They are in the one shortcut table and changed or taken off in Settings › Keyboard as any
  other. Each is listed only where the host takes it from the system and only while it is wanted,
  and is in no menu: in the window New Session is the first one's item. Chords another app holds are
  said when the person chooses them.
- **A program at work**, by its own report (OSC 7501), is a still ring of 8 pt on its tab's
  icon, in the dot's corner: the share it says it has done in `--lx-fg-soft`, the rest in `--lx-fg-faint`,
  as two arcs that meet and never overlap; with no share told, the whole ring in `--lx-fg-soft`. It
  never turns, it says nothing wants the person, and the dot takes its place while something
  waits there. The tab's tooltip adds "— working" or "— working, 40%". What a program waits for
  or failed at is the Event Center's, with its dot; what it finished is a quiet line there.
  Such a line is titled by its terminal (its command, or "shell"), never by the program's
  words, with the name the program gives itself beside its words in the detail; it stays in
  place while the program flips between work and waiting, and goes once the person typed in
  the terminal and the program went on, so a program cannot flood the list or the notices.
- **A command that finished out of sight** (one the person typed at a shell, that ran at least
  what Settings → Terminal → Finished commands says (kept by localixd as `desktop.command-notice`), 30 s by default, and ended while its
  terminal was not in sight in the key window of the app in use) is one line of the Event
  Center, "Commands Finished", which wants the person: titled by its terminal, with "Finished
  in 4m 12s", "Failed with 2 after 45s" or "Ended after 1h 1m" beside it. A newer one of the
  same terminal takes its place, and it goes once the person types there. It is decided once,
  as the shell says the command ended; nothing waits on a timer.
- **A question is a dialog**, the ui's one dialog (`packages/ui/src/controls/dialog.tsx`), one
  look for everything the app
  asks or announces: a mark (its glyph in an outlined circle), a title, a sentence, and two buttons, or three
  for a question that offers a second act beside the one it asks about. With the window away
  (put away, in the Dock) a question is the system's alert in front instead, with the same
  buttons.
  - the title asks about the act, with the app's or the thing's name ("Quit Localix Code?");
  - the detail says what is lost or ended, in one or two sentences, and nothing else;
  - the default button names the act (Quit, Restart, Close), never OK or Yes, and is the
    dialog's one accent; the other is quiet, second, and Esc;
  - a second act, where a question offers one, is a quiet button apart on the left, as the
    system's alert puts its third, and takes neither Return nor Esc;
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
  - a tab's page asks through the same dialog and never draws one of its own;
  - a question whose yes comes in a few kinds (for how long a device may open a terminal, what
    a new device may do on a machine) asks it under the sentence in a choice field
    (`controls/choice-field.tsx`): what is chosen in the quiet small text, the choices in one
    row the card's width (the segmented control), and the chosen one's sentence under it, its
    place two lines tall so the buttons never move. It opens on the choice that gives the least
    a person is likely to want, so a Return by habit gives no more; a choice's name is one or
    two words that fit a third of a phone's dialog (For Now, not While Connected).
- **A dialog that announces or guides is a story** (the same dialog with its `picture`): one of the
  product's own line pictures in motion (`ProductPicture` live: its frame draws in, its rows rise
  and write), then its title and one sentence centred under it, what it needs (a code, a line to
  copy) across the card, and its buttons centred at the foot; no head row and no hairlines.
  Adding a computer, letting this browser in and a terminal that is off are stories; a question
  (remove, rename, sign out, a device asking) keeps the head. No new drawing is made for a
  dialog: it takes the onboarding's pictures, and under Reduce Motion the picture stands drawn.
- **News and work in progress are the Event Center's, never a dialog or a bar.** An update
  being fetched or installed is a row of its "In Progress" section: a quiet dot, the work's
  words, a still hairline bar under them and its share in the time's place where it is known;
  it has no x and goes when the work ends. One that is ready is a row of "Updates" with Restart
  and What's New (its notes, in Chrome); one that failed says why, with Try Again. The bell
  has three states: at rest the bell alone; work going on, a still ring on its shoulder (its
  share when one thing works and says it); something new, the dot, which wins over the ring.
  Any part of the app says its news and its work as a source of the center (`desk/center/`).
- **An offer is said over the chats, never in a bar of the window.** What the app offers (today
  Localix Code for Chrome, the first time an agent's page finds it not connected) is a tip over
  every chat's composer, before the chat's own, its button opening its page; × hides it in that
  chat, and it goes everywhere once what it offers is done. The app's own update that waits for the person is said there too
  (`dock/update-alert.ts`; owner, 2027-01-01), in every chat, with Update, or Try Again where it did not go; × puts it off until the app
  starts again. A tip of the chat's own is for who begins: a chat under way says none.
- **Notices** don't carry the only copy of something important:
  - one with a timer pauses while the pointer or focus is on it, and has a close button;
  - they keep off the window's bottom edge;
  - they speak to VoiceOver (`role=status`, or `alert` for errors).

### Over other apps

**Localix Wing** is Localix Code's second shape: a small window over any other app (`packages/ui/src/spot/`, the Mac; TERM-196,
TERM-203), where the chat that is open goes on: the text there put right, translated or answered, a form filled in, a page
summed up, a thing done. It is one program with one set of chats, settings, models and leaves. It is off until
the person opens it, and off means nothing of it is there: no key taken or listed, nothing told.

- **Its door is a button at the sidebar's foot** (`wing/wing-button.tsx`), its icon's own mark, right after the
  account's name: Open Wing. Where Wing may read other apps already the press opens it. Else one dialog leads through
  what it needs: Accessibility, which it cannot do without, and Screen Recording, which can wait, each a
  row with Allow… that turns to "Allowed" as the person allows it. Open Wing in the dialog is off
  until the first is there; Cancel leaves Wing as it was, off.
- **One key for each shape, and the same key back.** ⌥Space opens Wing over the app in front, and folds it. In Localix Code it takes the chat
  out into Wing, over the app the person was in before. ⌥⇧Space, or the button before Fold in the window's first line, opens Localix Code
  with the chat they are at; pressed there, it goes back to the app before. The Dock and ⌘Tab always bring Localix Code's own window, never Wing.
  Over a full screen both keys work, or are left to that app, by a switch in Settings.
- **The chat goes from the one into the other** (`wing/wing-way.ts`, `glides.rs`): Wing comes out of the chat's own field and glides to its corner in
  0.48 s; on the way back it glides into that field and is gone in 0.36 s, while Localix Code's window fades in under it. Under Reduce Motion only the
  opacity changes. What is half written goes along, attachments too (`wing/draft-way.ts`), and the caret stands in the field. A new chat with words in it is
  Localix Code's new chat; one with none leaves Localix Code at the chat it had. While Localix Code is in front there is
  no Wing, folded or open.
- **An app an agent opens takes the chat along.** Asked in Localix Code's window to do something in an app, the agent has the tool `app`
  there as in any chat of this computer, one begun on a phone too (`apps/web/src/host/spot/app-tool.ts`). The app comes in front, and the chat before the
  person goes into Wing over it: once in a turn, so who comes back is left alone. A chat they do not have before them has its app opened behind.
- **The chat it opens with is the one open in Localix Code** (`spot-here.ts`), until the person goes to another here or begins one, and that until
  they open something else there. Coming back they have the chat they were at. A new one is an ordinary chat of Localix Code's list, from its first message.
- **It is always in one corner**, the screen's lower right one, whatever was pressed where. It grows up and
  to the left, and that corner stays. Folded or open it can be dragged, by any ground of its own, to any other place in the lower part
  of a screen (near an edge it goes to it), and opens there from then on.
- **It folds, and never closes** (`spot-fold.tsx`): − is the last button of its first line in every face, at the
  same place; Esc, ⌘W and ⌥Space do the same. There is no ×, since nothing is lost: the session goes on.
- **Folded it is a small button in that corner** (`SpotFolded`), unless Settings turns the button off: a press, or the pointer that rests on it,
  unfolds the window over the app in front. One the pointer unfolded folds again as it goes, unless something was done in it.
  Before the button stand the sessions that are at work, ask, or have an answer nobody has read, each by the picture of its app and with its
  mark. One the person has taken back to Localix Code is read there, and stands here no more. With the button off, or over a full screen, only those are seen; Hide Wing, the last row of …, puts it away until it is opened again.
- **Any chat of this computer asks here** (`spot-asked.ts`), one that is in no app too, whenever Localix Code's own window is not in front:
  its question unfolds over the folded button, or over the open window, by the chat's title and its project, and is answered there: a leave, or a
  question with answers to choose from, by a press; words of the person's own in the chat itself, which Answer or a press in the field opens over the
  app in front. One question stands at a time. − puts it behind the chat's picture until it is pressed, and it does not unfold again. Answered elsewhere it is
  gone. With Notices off, or Wing put away, none comes. What Wing shows is not said by the system's notice as well (`workspace/shown-elsewhere.ts`); a
  question that has not come up in Wing within a second and a half is.
- **An answer unfolds it by itself** (`spot-coming.ts`), over the app in front, so the person goes on from there. It takes no keys then:
  they may be typing, and for six seconds nothing they do in the app folds it. A question that stands unfolds alone, as before.
- **It goes out of the way by itself.** The person who types or clicks in the app under it has gone on
  with their work, and it folds. It stays where that was for the window: words or files are chosen there, a question is half
  written, another field is gone to with nothing asked yet, or a text waits to be put in: the click is where it goes. Scrolling the app never folds it.
- **It opens at once, whatever the app under it is at.** An app that is just starting, is busy, or is built on a browser's engine takes up to two
  seconds to tell of itself. After 150 ms the window opens by the app's name (`Look.late`): the field is there and takes words, and the title and the buttons come as the app
  tells (`spot-touches.ts`), whatever chat the person has gone to in it meanwhile. A question that was sent by then waits for that, folded or not. An app
  that never tells is said not to answer in the window's place, and a chat that came along with it waits in the corner. Where the person is at a message
  in it, or has gone to a chat there, the window stays and says it under the chat; the message goes without what the app shows.
- **What it showed goes away with it** (`spot-leaves.ts`): as it folds, its last picture stays in its place, fades, and is cut by the window's edge; an empty window never shrinks.
- **Where it cannot open it says why in one line, and nothing is lost** (`SpotComing.refused`): the session that stood there goes to the stack. The line folds by itself after six seconds; an app that does
  not answer has Try Again, and leave the system has not given stays with Allow…. It has the keys as the open window does: Esc, ⌘W and ⌥Space fold it, and Return does what it offers.
  A question from another chat stands on over it, and has the keys first. A session whose window is closed is no such case: it opens over the app in front.
- **It has four faces** (`spot-face.ts`), and each shows only what is wanted then:
  - _fresh_, a head with the app's picture and name and what is open or chosen in it, the field under it ("Ask about this"),
    three buttons in a line, and the composer's tools. While a command or a file is chosen from a list the three buttons are out of sight;
  - _at work_, one line (`spot-line.tsx`): the app's picture with the turning mark, the agent's last words (till it
    has any, what it was asked) and Stop. A press on the line, or a letter typed, opens the talk with its field;
  - _asking_, the same line with the question under it, and the talk between them once the line is pressed;
  - _an answer_, in its talk, with the field and the composer's tools below it, among them Copy, and Insert for a
    text. A short answer stays short, and a long one is shown while it comes.
- **Done is said once it is done**: the line at work says "Done" as the agent's last call in the app (`last`) has succeeded, while it writes its closing words.
- **The whole talk is there to scroll** (`talkOf` in `spot-face.ts`), its steps too, as in Localix Code, in a new window over a chat that was talked in before as well;
  no button shows or hides it. **An answer is read from its beginning** (`use-follow.ts`), also while the rest comes, with a line of what stands above it in
  sight; the first scroll of the person's lets go of that. A text for the app is drawn as one in its place at the end. The question a talk began with is said by the
  head alone, until there is another.
- **The field holds only what is written.** The app's picture, its name and every button of the window are in the head (`spot-first.tsx`);
  the head's picture, the field's words, a list's marks and the tools under them begin on one line, and the last buttons of the head stand
  over the last ones of the tools.
- **A new chat says its project** (`spot-project.tsx`), among the tools: the agent works with its files and rules. A
  press shows the ones the person has sessions in, the last ones first and temporary folders left out; the new chat is
  of the one chosen.
- **What is chosen in the app is what is asked about** (`spot-scope.ts`), as a selected line of a file
  is in a chat. Chosen anew under the open window, it is taken as it is chosen; a text that waits to be
  put in stands until then.
- **The composer is the chat's own** (`spot-window.tsx`, `index.html?card=1`), with the same tools under its field in the same places: +, the model with its
  effort and mode, the plan's usage, the microphone and Send. Wing's own stand before the usage (`spot-foot.tsx`): a new chat's project, …, Copy and Insert.
  Over them is a line only where there is something to say: what can be done here at once, or what became of an answer. The field says what is asked of whom
  ("Say what to change", "Say more…"), so there is no chip, tip or Git line, and no clock or tokens under an answer.
- **It is spoken to as it is written to** (`voice/voice-around.ts`, `spot-voice.ts`): the call wave and microphone stay together
  under the field, before Send or Stop. While recording the check stands alone, the same size and in the microphone's place, so the line
  never changes its height and the chat over it never moves, in every window and on a phone, where the two ends of the line mirror each other. ⌥Space held has it listen for as long, from anywhere: the window opens as the key goes down, and the words are in
  the field to read over as it is let go (on a call they are sent). Let go, by a key or a hand, nothing listens on, also where the microphone
  had not opened by then. A short press still opens and folds. At work the line opens for the words.
  While a voice is heard the offers and the project are out of sight, Return ends it and Escape drops it, and a click in
  the app does not fold the window: the person points at what they speak of. One that is left keeps what was heard. Why a
  voice ended stands in the buttons' place for a moment, with Allow… where the system said no. On a Mac the app itself asks the
  system before the page opens the microphone (`mayHear`, `wing/wing-on.ts`): where the person has said no, WebKit leaves the page's own
  question without any answer, and the field would say Listening… for good. With no language here yet the
  question which to bring is the window itself, as every dialog is there (`dialog-shell.tsx`).
- **A chat uses the Mac's apps by the person's word alone** (`wing/mac-chats.ts`; owner, 2027-01-01): each chat has its own. One begun in Wing
  may from its first message; in any other the button beside "+" lets it, or its agent's first try asks once, in the field's place: "Let this
  chat use the apps on this Mac?", Allow and Don't. A yes lets the very call that waited go on; a no holds, with nothing asked again, until the button is pressed.
  Pressed again, it ends that at once, a program at work too.
- **A call is talking with no hands** (`voice/call.ts`, `hands-free.ts`; owner, 2026-12-30): a voice's wave stands before the microphone in every composer, until there is something to send or to stop (the handset is only the red one that ends it). The
  microphone writes one message down; a call goes on until it is ended. The person alone begins and ends it, there is one at a time on a computer, and there is no
  setting for it. While it is on the microphone is open whenever the agent is not at work, wherever the person is: a pause sends what was said (longer after a word nobody
  ends with), and all of it is for the agent. Nothing guesses whom they speak to: to speak to somebody else they put it on hold, which shuts the microphone and stops the clock.
  What is written in the field, or a dialog's own, has the word before the voice. A question that stands is answered aloud, once. It goes on in a new session that is begun, waits on hold
  where its chat was left for another, and ends by itself after ten minutes in which nothing was said and nothing done. A microphone that cannot be had holds it, and says why.
  It goes with the person between the two windows (`wing/call-way.ts`, `spot/spot-call-way.ts`): left for another app Localix Code offers it, and Wing takes it once it stands there; back in Localix Code it is
  in the chat again. Until the other window has taken it, it goes on where it was, so it is never lost on the way. With Wing off it goes on in Localix Code, out of sight.
  A message that is being spoken with the microphone goes the same way (`voice/recording.ts`), into Wing's field: the voice begins there first, then the one it was in ends, and what that had heard
  comes with the draft and stands before the words that follow. On to a third app Wing stays in sight and open (`SpotComing.crosses`), so neither voice stops on the way. One the key is held for ends with the key. Either way Wing comes out of the chat's field, as when it is opened by hand.
  Both shapes show the same state: listening, working, speaking or held. A call waiting for its microphone says only On a call. Wing keeps two lines for the latest words, in the direction of their text. The buttons stay put.
  A settled phrase can go by the silence since the last sound, not a second full wait after the words arrived. A thought left open still gets the longer pause. Which of the two it is the computer
  hears by the sound and the words, where it can for the language (`done`, `utterance.ts`), and else the last word tells: finished, it goes half a second after the voice; who is thinking is waited for.
  Held or ended in the middle of a sentence, the microphone shuts with the call, and what was heard stays in the message, unsent. Where Wing is hidden, or cannot open, the call is on hold: nobody is heard by what they cannot see. So it is on the way from Localix Code
  too: the shell tells the page where Wing does not open (`anywhere://unopened`), the page tells the window that has the call (`Handed.cannot`), and a session still being made is waited for three seconds.
  Its answers are heard (`voice/aloud.ts`): up to two sentences of the opening paragraph and with nothing that is for the eye alone (`aloud-words.ts`), as soon as nothing that comes can change them, so a
  long answer is heard while the agent still writes it; one that is short, as it is whole. What the agent says between its steps is an answer too, where it is as long as that. Each is said once, one after
  another, and none that stood there before the call or came while it was muted or held (`Call.last`). They are said by a woman or a man, whichever is chosen in Settings, Voice, and with the first language; both are one download. There is no third choice that is silence: a call is made
  silent by its own speaker, which is in sight on every call of a computer that can speak, and where the voice is not here yet leads to it, so a call is never silent for a reason nobody sees. They are picked by ear (`voice/voice-pick.tsx`): a row for each, whose button plays a sentence of it that the app carries itself, drawn as
  loud as it is and taking the text's ink as it is heard. The computer works the sound out and the page plays it. Meanwhile the message's microphone is shut, or it would hear the answer as
  the person's words, and who speaks over it is heard as at work. A hold, the mute beside it, something written and the next message silence it at once, and an answer the person has stopped is not read. One that could not be said, or whose
  sound the browser or the system holds back for three seconds, is over: a line says so once, and the call listens again. In Wing the agent is told
  that its beginning is heard (`aloud-ask.ts`), so it says there what matters. The player stays where the answer began. Its id travels with the call: Stop Speaking in either window skips just this answer,
  and the microphone for a message waits for the last sample. The speaker mutes future answers as well; a download mark in its place means the voice is not installed.
  In its session it is a line over the field (`call-strip.tsx`): the voice, how long was talked, hold and the end. In Wing it begins as a card (`call-card.tsx`, the face `call`): the app's
  picture, one thought in two lines at most (what is heard, what the agent does or has said), the voice and the clock, hold, the session, the end. The card leaves the keys to the app under it, but for a question of another chat that the person has called Wing to by ⌥Space, for as long as that stands; and it goes to
  the next one with the person; the session unfolds by a press, and Fold, a click in the app under it or going to another app brings the card back; a message that is half written keeps it open over the same app while no agent is at work. A question of the agent's is the window itself. The voice is a light from below, as high as it is loud: the system's own drawing, since it may stand for hours.
- **A few words are the window's own on a call**, in English alone (`voice/spoken-words.ts`): "new session", "stop listening", which holds the call, "hang up"; in a chat "thanks" ends it, and in
  Wing it folds. In Wing also "previous session", "show sessions", "open Localix Code",
  "insert", "copy that", and whatever its menu offers, by the button's name or a plain sentence
  (`spot/deed-words.ts`): "can you translate this, please". Only all that was said counts: "translate this into French" is the agent's, as is all else in any language.
  While it waits the field tells the names of what is at hand, one after another.
- **What an app can do by its own menu Wing can do by its name** (`spot/native.ts`, `spot-native.ts`): the menu is read from the app as Wing comes over it, in
  the app's own language, so there is no list of ours. A command said by its whole name ("export as PDF") is done at once with no agent, where one
  command alone has the name and it is not off. Other English words for it ("new private page", "windows" as a voice hears it: `nativeLike`) do it too, where one command
  alone may be meant and nothing in the window has the very name; in Wing's … menu they are found by typing, with their keys, and stay out of sight till then. What was done is said
  under the field. The list is never sent to an agent: it holds visited pages and recent files. Find a command, or "what is the shortcut", opens that … menu
  and asks no agent (`gives: 'finds'`).
- **A control is pressed as its name is said** (`spot-controls.ts`, `apps/web` `app-named.ts`), a page's button on any site too: "Subscribe", or "press Subscribe". It
  is looked for in the window as it is then, and pressed at once with no agent and no question, whatever it does: the person has said it. Two of one
  name, none, a bare yes or no, or words typed and not said go to the agent. Of what is said the window's own words come first, then its buttons, the app's menu, what stands in the window, and last a command of the menu by other words.
  All it may be called is looked for in one reading. Said with other words round it, in any language, it is the agent's; once the agent has understood the same
  words as a press of two different controls, they press at once (`press-words.ts`, no list of words), but never as a question. A name that was found and could not
  be pressed ends it: another is never pressed in its place.
- **An app holds the next step only until a press comes to something** (`desk/swift/Hush.swift`): 50 ms after its first sign. What is read, typed, scrolled or pressed
  again waits until all of it is there; a page of System Settings opened for the first time, for as long as another program takes to draw it.
- **Pointing opens nothing in Wing** (`usePointing`, `controls/in-page.tsx`): a panel there is a page in place of the talk, so it would take what is pointed at from under the
  pointer, shut, and open again. A picture, the usage ring and an answer's figures open by a press.
- **Who speaks is listened to, and the agent gives way** (`voice/stop-ear.ts`, `voice/breaks-in.ts`; owner, 2027-01-01), on a call, with a microphone
  of its own, apart from the message's: the first word hushes the answer being said, three end the work while more is still to come, or fewer once they are over, and
  all of it goes as the next message. "Stop", "wait", «стоп», «подожди» and their like stop at once and are no message. An "uh-huh", a thank-you and the answer's own
  words back from the speakers end nothing; a command of the window's is done and ends nothing either. What is heard stands where the field and Wing's line say what
  they take: "Type to queue, or just speak", "Just speak". Typing does not shut it. Who goes to another window of the app
  in the middle of a sentence is not cut off: what they had said goes with the call (`voice/carried.ts`), stands in the message there and goes with what
  follows, or by itself after two and a half seconds of silence. A page sends the computer only what is louder than the room (`voice/voiced.ts`). Said to a question "stop" ends
  the work too, unless it is one of its answers; said to an agent that has stopped it changes nothing.
- **Every question of an agent is answered aloud as well as by hand** (`dock/ask-voice.ts`, `voice/voice-asked.tsx`), in a chat and in Wing. One of another chat that stands over
  a call in Wing has the word first, for its answers alone (`over-asked.ts`): all else, and what was begun before it came, goes to the call. A line under the
  question says what to say and shows what is heard; when nobody spoke, the microphone stays there to press. A permission takes yes (for this once), no, always, a number or
  an answer's words; questions the same step by step, any other words as the person's own answer where there is a field for one, and "next", "back", "skip"; a
  form value by value, or a field's name and its value. Only the whole of what was said counts, and what fits two answers, or may mean the opposite,
  answers nothing and is listened for again. The computer is told the answers ahead (`expects`), so a word alone is heard. A secret is typed and never said, and what guards the computer itself (a device let in, a thing deleted for good) is
  pressed. Over a question Return and Escape are the voice's while somebody speaks, and the question's again after. An input method, another editor beside it and a dialog over it keep
  theirs (`by-hand.ts`). A question that comes in the middle of
  a spoken message waits over the field, as it does for a typed one. One place listens at a time.
- **It grows by what it holds**, up to a height it scrolls from, and never past its page. On the Mac a large change
  of height glides in 200 ms from its foot; a line more, another width and anything under Reduce Motion is there at once. A text with no mistakes
  is a word in the line and no more.
- **The buttons are what can be done where the person is** (`kinds.ts`, `deeds.ts`): three at hand
  and the rest under …, by the kind of place (a field with a text, an empty one, a
  form, a table, a picture, an error, a page, files). Return is the first one's while nothing is
  written, ⌘1–3 press them. A place the app gives no kind for is told by what it holds and what can be
  done with it.
- **A press is a message** of the chat it stands with. A new chat is made ahead, in the open chat's folder and with its
  agent, model and thought level; one that nothing was asked in is in no list, and its words wait for the next (`spot-fresh.ts`).
- **One chat, in whatever app the window is opened over**: "open Cyprix", then "press Start" there. Only New Session (⌘N, +) begins another. An agent that failed
  ends none. The last answer is still read for a quarter of an hour, in any app; then, or where words are chosen, the buttons are there, and the
  chat goes on under them. A text to put in stands only where it is of what stands there now.
- **The window's title is the way from one chat to another** (`spot-sessions.tsx`): the picture of the app in front, those other chats are at work in
  peeking out behind it, the chat's title, and an arrow down. A press, or ⇧⌘A, lists Localix Code's chats, the last one first, each by its title, its project and
  when; it is there at work too, and by voice "previous session" does it. With one alone it is a plain title, with no arrow.
- **Its agent works by programs** (`packages/hands/src/program/`; TERM-206): one call of the tool `app` is a short JavaScript program that does all of a task, `open('Safari'); fill('Phone', '…');
  click('Send', { asks: 'Send it?' })`, since what a person waits for is the agent's turns, some seconds each, and not the presses. Each line waits for what it does. One that cannot be done ends the program there, with
  why and the window as it is; Stop ends it between two acts, and one that was stopped does nothing more, whatever has begun since (`runs.ts`). The agent is told what its program has changed, and no more of the window than that. A form is filled in by one line, `fill({ 'Full name': 'Ada', … })`. It is evaluated by `packages/program`, with nothing but what it is given, so the page needs
  no leave to run code from a text and nothing leads out of a program to the page: what an agent reads in an app may lead it astray, so its program is trusted with no more than its functions. Wing's page is kept awake for this though nobody sees it (`anywhere/on.rs`).
- **What an app keeps is asked of the app itself** (`packages/hands/src/commands/`, `plugins/desk/swift/Tell.swift`): a reminder ticked, a note read, eight files renamed, by the commands an app brings its own words for, in milliseconds, with
  no window opened and nothing touched that the person has before them. macOS asks the person once for each app whether Localix Code may; a no is of the app and not of the way to it: neither is it given commands nor is its window told or worked in, until the person has written again. An app's words are read from its bundle; one that tells them only as it runs is asked with that same leave. No command runs what it is told: a line of
  the shell, a script in a page, a terminal's; none opens a program or an address that does something of its own, makes a rule or an alarm that acts by itself, or tells a password. Of System Events there is the dark look, the Dock and the desktop alone, since its processes are every app's windows, and what turns the computer off is the person's (`gate.ts`). What sends, deletes, empties, writes over or runs
  waits for the person's yes whether the agent asks for one or not, and the question names the very thing, by what the app calls it, each of several, and everybody it goes to, copies and hidden copies too: "delete the note “Trip” in Notes" (`about.ts`). That yes is of one command, and of the very thing or the list of things it named, wherever they stand by then; what has changed while the person thought is not done. A question of the program's own, `if (ask('Empty it?'))`, bears one such command, which is asked about once more in the app's words.
- **What lets an agent in is not the agent's to press** (`Field.swift`, `Theirs.swift`): the system's own questions, and on the pages of System Settings that say what apps may do, who signs in or what begins by itself, every switch, by a press or by the keys. Such a page is opened, read and gone through, and the person is told what to switch. Localix Code's own pages in a browser are neither worked in nor read for an agent, by a window or by the browser's own commands (`Own.swift`): what is said there is of the person's other chats.
- **Its agent goes from app to app** (`spot-places.ts`): it opens one by its name, or a file or a page by where that is (`Opens.swift`), and the window is there with it: that very file's, and not one of the same name or whatever stood in front; an app it has been in is still
  its to work in. Where the person is at something else by then, the app opens behind that.
- **A thing is known by what a person would call it** (`packages/hands/src/near.ts`): a chat by whom it is with, though its row says the last words too; a button by its own words, though a count follows them, and never by a part of
  them, since “Delete” is not “Delete All”. One word is a name only where it stands apart: “Anna” is not Anna Smith. What was taken for the words is said in the answer; of several that fit none is taken, and the agent is told how to say which. It is the same however a thing is asked for, `{ role: 'button', name: 'Delete' }` too. A field is known though its signs are others: “Email” is E-mail.
- **A panel that asks where a file goes takes a whole path** (`Panel.swift`): `fill('Save As:', '~/Letters/a.pdf')` goes to the folder first, as a person does by the panel's own sheet for that.
- **A press that nothing has come of yet is waited for** where its outcome is told or read: a page that asks its server answers within a second, and an agent that saw nothing would press again.
- **A call is called by the apps it works in** (`lib/app-face.ts`): "Use Notes and Reminders" in the chat and in Wing's line. Opened, it is the program, read as code.
- **A text for the app is drawn as one** (`spot-result.tsx`): a corrected word on a veil, given back
  by a click and then dotted under; a new one as it is, always one and never several to choose from. Insert is Return's.
  Any other answer is the chat itself, and each text for the app that stands in it is a block with Copy and Insert at its side. Such a text goes
  where the caret is by the time Insert is pressed. Is it nowhere, the text is copied, the window stays, and a line under the field says so; the person
  clicks the place, in any app, and the window is there again over it, with the same answer
  (`SpotSays`): what takes a sentence never stands in the buttons' row, whose field keeps two fifths of it.
- **A press is an act as any other** (`app-press.ts`): whether an agent may work in apps at all, and whether it is asked about each call, is the mode
  the person has the session in, as with a command. No list of words says what is grave: the agent knows the task, the app and the language, and gives a step that
  sends, pays, publishes or deletes the question the person is to answer first (`asks`), in their language. "Send the letter to Anna?"
- **A form is written at one go** (`program/form.ts`, `Form.swift`): all its fields are found in one look, none is waited for alone, and once the last is written all are looked at again. A list that the page
  has brought anew meanwhile is picked from again, a text the page writes its own way is told as it stands, and one it has put back is an error that names the field.
  A field goes with what it was called as it was read, since an app that draws its lines anew has the same control stand for another of them: then it is looked for again by its name (`app-again.ts`), and nothing is
  written into the one that stands there.
- **A question begins with the agent's words, and under them, softer, is what is really done**: what is pressed, by the app's own name for it ("Press “Send” in
  Mail"), with the file whose menu it is in or what is chosen, the first three by name and how many more; a text with all its lines, a form with every field and what goes into it (`app-word.ts`, `app-asked.ts`). Both keep their lines, and each scrolls past eight of them, so that what is done and the two buttons are always in sight. A yes is to that one act: a step that asks does nothing else, and
  nothing is pressed where the selection or the row has changed while the person thought. Passwords are never typed, whatever the mode.
- **What the system shows over every app** (`system-page.ts`) is a second place its agent can name: the menu
  bar's icons and what they have open, Notification Centre and Control Centre. An icon of the bar is opened with no
  question, since that only shows something, but over another app than the one it was asked in only once the person says yes; a press in what it opened is as in any app. A
  question about a permission is not among them, so it stays the person's to answer; a terminal is an app as any other; what asks a password is left alone, and a password manager's icon is not even told of. The Dock comes as a person brings it: the pointer
  rests at an edge or a corner of the screen (`system.hover('bottom')`, `plugins/desk/swift/Edge.swift`), and what is in it is told of while it is out. The pointer stays there for the next step, since the Dock goes
  in as it leaves, then goes back to where the person had it, after 20 s at the latest. An item is pressed as an icon of the bar is.
- **What its agent is told is what happened** (`plugins/desk/swift/Press.swift`, `Reach.swift`, `Stood.swift`). A control is pressed only where the person could press it: what another thing covers
  is refused by the name of what lies over it, and one that goes from under the pointer is gone after three times, then told as moved. A place in a picture is pressed while what stood there in it
  stands there still. "Not done" is said only of what is known to have failed; a thing done whose effect is not seen is told as that. A field that writes a text its own way, a phone number in brackets, has taken it, and the answer says what it shows.
- **A press does all that a person's does.** A row of a sidebar is pressed and not only chosen; a pop-up opens with its app in front, and the keys go to its menu whoever draws it. A date is typed into
  its parts, a number steps with the arrow keys where the app rounds what it is told. A ref holds as long as its control lives; one the app has drawn anew is found again by its role, its name and which of several it was.
- **A row that is drawn only near what is in sight is found all the same** (`Seek.swift`): the list is turned to its beginning, and one in order is opened where the row would stand. It takes 8 seconds at most and then says that it did not look to the end. In Chrome such a list is not found yet.
- **No app is opened by a guess** (`Named.swift`): a whole name, or whole first words that are one app's alone; else the answer has the closest names.
- **A question stands in the field's place at once** (`hands-asked.tsx`, the chat's own `asks.tsx`), under
  the line that has Stop: "Press “Submit” in Safari?", with Don’t and the act. Escape is Don’t. No answer to it is heard in its first half second (`lib/meant.ts`): it comes up where
  another button may have stood, under a press already on its way.
- **It is a window at just its page's size**: the page tells the shell what it measures, so nothing
  in it is laid out by the window's width, and it is never taken for a phone's (`data-frame`). Its
  ground is a menu's. The web view behind it never changes its size: the shell cuts the window out of
  it, with the 12 pt corner and the line round it, so they never wait for the page to be drawn
  (`card.rs`).
- **Nothing floats in it** (`controls/in-page.tsx`): a panel (the model, …, what to attach) or a
  picture opened large takes the window whole under a line that names it and goes back, and the talk is
  there again as it shuts. A picture's page is as tall as the picture.
  The `/` and `@` list stands in line with the field, over it, so the field
  stays where it is typed in.
- **Going to another app folds it too**, and folding never stops an agent: only its Stop does. Where there is
  nothing to do it is one line that says why: no leave to read yet, an app that is left alone (a
  password manager).
- **The other apps' talks stand with it in the same corner** (`spot-stack.tsx`), one for each app: by their pictures
  in the open window's first line, each with how its talk stands (at work, asks, done), and folded as said above, where only what
  works, asks or is done and not looked at yet is shown. A line has what its agent is at and Stop or ×. A press brings that app
  in front with its talk.
- **A question from another app unfolds in that corner** by itself and is answered there, over
  whatever is in front; − folds it back, and a press on its app's picture unfolds it. It takes no key. One that is to be written to is
  answered in its own window. Meanwhile an agent does only what takes neither the person's keys and pointer nor
  what they have in front; for the rest it stops and says what is left.
- **It has a section of Settings, Localix Wing** (`home/settings-wing.tsx`): the switch, what
  the system allows it, its shortcuts and whether they work over a full screen, its button in the corner, and whether ideas are kept. The leave to see the screen is asked at the first picture, if not before. An idea an answer held for the project goes into its
  `ideas` folder and is said in one line, with Undo.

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
- **A failure in the shared pages** (`packages/ui`: the browser, the Mac's and the phone's app) is
  their one toast (`toast/store.ts`, `showToast`), docked in the window's top corner under the bell, whose
  list keeps what waits, and at the top centre under the status bar on phone/compact touch, so it
  never lies over the lists, the composer, the keyboard, or full-screen sheets. It lies over what the
  person does, so it is a small card whatever it has to say (`ToastWords`). What a chat asks is its
  name on one line, the question on two and one line of what it is about, each cut at its end: the
  whole is read in the chat, and the toast goes as the question is answered anywhere. Something done
  is two lines, and where it is. A failure is never cut: past the card's greatest height it scrolls
  in it, the edge with more past it faded, and each scroll begins its time anew; a finger moves it up and down, and still throws
  the toast away sideways. Every element (leading glyph, title and optional muted detail,
  optional action button, and close glyph) aligns on one horizontal centreline. Red and kept until
  closed only when serious; never a block drawn in the part's place. A field's own validation stays by
  its field, and a routine state (no repository, nothing to read) is no error at all.
- **Settings**, never "Preferences". It opens with ⌘, from the app menu.
- **An empty place is one quiet line**, centred, in `--lx-fg-soft`, of what would be there: "No
  History", "No Matching Tabs" (title case, as a menu's disabled item). An empty board column
  says what its cards are ("Cards ready for an agent"). No glyph tile, dashed frame,
  illustration, logo or motion, and nothing to press: "+" and the menus open what can be.
- **What is on its way says so, and what is gone says so.** Older messages come over the top of a
  chat as it is scrolled up, moving nothing; only when they are more than half a second late does
  "Loading earlier messages" stand there, and where the computer keeps no older ones "Earlier
  messages are no longer kept" does, so the top of what is shown is never taken for the beginning.
  A call opened from history shows what is here at once and "Loading the rest" under it; what did
  not load has Try Again, and what is kept no more is said in the same place.
- **The ways to sign in are equal rows** (the account gate, `welcome/gate.tsx`): under the lab's
  mark, the product's name and the product's own sentence ("Your coding agents on your
  machines"), each way is a row of the first screens' kind, its mark, "Continue with GitHub", a
  chevron, a line between two; none is filled and none is the primary, since to a person they
  are one choice. What signing in shares is said once under them, in the account service's own
  words ("We never post anything or read your repositories."), never as a sentence under each
  way and never as a card (owner 2026-12-16, of three drawings; before, the first way was a
  filled button and the second read as a link).
- **The board inside a session filters to it with one icon button** in its bar, beside the
  new-card field: `.btn.plain.ico` with the filter glyph (three lines, shortening), named "This
  Session Only" for assistive tools, its tooltip saying what a press does ("Cards of this
  session only. Show all cards"). It is pressed (`aria-pressed`, the grey `--lx-veil-2` fill, the
  text colour, never the accent) while the filter is on, which it is each time the board comes
  into a session; off, every card shows. A board in no session has no such button.
- **A file no tab shows** (a picture, a film, a PDF, an archive, picked in the tree) opens in
  the app the system opens it with, as the person picked it; the window draws no place for it.
  On the Mac a file whose own app acts on opening it (a program, a script, an installer, a disk
  image, a profile, terminal settings, a location file) is shown in the Finder instead, a
  downloaded one too (`platform/macos/open.rs`).
- **Files too large or binary in a tab, and remote downloads**: a file that cannot be shown inline
  renders a centered view with its file icon, name, quiet reason, and a single Download / progress /
  Open action when the host can download it (`file-fallback.tsx`). Remote downloads stream straight
  to `Downloads/Localix Code` on Android and `~/Downloads` on macOS; the toast reports the saved
  place and offers `Open` or `Show` only after the file is written. A file saved on the Mac carries
  the system's mark of a downloaded one, so macOS checks an app or an installer as it is first
  opened. Once a download starts in a
  session, a quiet `Downloads` button with a circular progress ring appears in the bar (desktop)
  and phone top line, opening a popover (mouse) or bottom sheet (touch) with progress, destination,
  and `Open` / `Show` / `Share` / `Retry` actions.
- **The first exception is the window with no tab to show**: none left, or the project shown has
  none open, whatever the other projects hold out of sight. The whole pages' part is empty, so it
  offers what opens a tab, as a menu does: New Session, New Terminal, Board, Open Folder…, each with
  its key as Settings sets it, quiet until pointed at. A phone's window shows no key on any start
  row (`StartList`): it has no keyboard to press it on. A computer that cannot answer leads the
  window's middle with why and its one thing to do, never Open Folder… above it.
- **The second is a chat with nothing in it**, new or started and never written to. Its conversation offers what to start with:
  the lab's mark (the product's file, as it is, 64 pt), and 20 pt under it a column of 248 pt
  of 28 pt rows, each a 16 pt glyph in `--lx-fg-soft`, its words and, at the trailing side in
  `--lx-fg-faint`, the key that does the same (`@`, `/`); quiet until pointed at, as the window's.
  Only the rows that apply, in this order: Ask About and the editor's file (attaches it), Review
  and the count of uncommitted changes (attaches the Changes chip and types "Review these
  changes." after what the draft holds, the caret at its end; nothing is sent), Add Context…
  (types `@`), Commands (types `/`), Session History (the history's menu, under the row). Each
  that fills the composer gives it the keys. ↑ and ↓ move between them and
  Return presses one. While the draft holds words or chips they step back to half strength
  and leave the Tab order. It sits in the middle of the reading column, and goes with the
  first message. In a phone's window the mark stands alone in the middle of the screen: the
  composer's + (Mention, a command) and the drawer (its Sessions, its Git) offer what the rows would,
  and the short screen is the conversation's.

### Devices, roles and sign-ins, in the same words everywhere

- **A device's role on a machine** is one of three, said the same in the dialog that lets it in
  and on the machine's devices page (`machines/device-roles.ts`): **View** (see, change
  nothing), **Work** (chat, files and git; a terminal asks first), **Manage** (the machine
  itself too). A device the machine gave nothing says **Not allowed yet**; one taken out,
  **Removed**; a profile of the person's own file is said as the file names it.
- **A terminal's rule** for a device is **Ask**, **Always** or **Never**; the ask itself is
  answered **Once**, **For Now** (while the device stays connected) or **Always**.
- **Where a device stands in the account**: signed in is in (TERM-150): a computer that lets
  the account's devices in by the account asks nothing. Only one that lets them in by approval
  (the log) says **Waiting for approval** or **Not allowed** (with why, and Ask Again). An account
  that does not answer says so and says nothing of the device.
- **A computer is a computer** in every word a person reads (About This Computer, Other
  computers, Remove from This Computer); "machine" stays in the code's names alone.
- **A computer's state, in the same words everywhere** (`machine-words.ts` `STATE_WORD`), one
  state for its row, its page and the window's waiting words: **Online**, **In use** (only while
  the computer in use answers), **Remote access off**, **Offline** (with "Last seen 2 h ago"), **Needs an
  update**, **Waiting for approval**, **Not allowed**. No way to it ("Through the relay"), no
  engine's version and no id on an ordinary row: the version is under a computer's Advanced, and
  `localixd` is named only under Add Your Computer's Without the App, and in a command a person
  runs (Terminals Are Off's line, a computer that lets devices in by approval).
- **A place on that very computer** (a browser reaching it by its loopback port, way `local`)
  whose computer is off or closed adds Open Localix Code under the words
  (`ai.localix.code://settings/remote`, the Mac app's own scheme, which opens it on This
  Computer); on another device the words alone.
- **An agent whose own program the computer does not find is not installed**, said the same in
  the picker and in Agents: "<Agent> is not installed on <computer>.", the daemon's install line to
  copy where it has one, How to Install <Agent> where the agent has a page, and Check Again;
  Reinstall only where a newer adapter may help.
- **What needs the Localix Account, while it is not signed in** (TERM-162: the Mac and the phone
  offer Continue Without an Account on their sign-in screen, under a line that says what one is for) is shown, never hidden: the thing as it is, stepped back
  and out of reach (`NeedsAccount`, `home/needs-account.tsx`: a disabled fieldset), with one line
  under it, "Sign in to your Localix Account …" and what signing in gives there, and the
  account's own **Sign In…**; while a sign-in runs, "Signing in…" and nothing to press. Every
  place that needs the account wraps its control in it, never a line of its own: Remote Access's
  switch, the line that adds a computer.
- **An agent's sign-in** is a step, never a terminal to read: one sentence of where it goes on
  ("Continue on github.com."), the code to type there on a line with its copy, the page opened by a
  button (Open Sign-In Page). Once the page is open the sentence says so ("Finish on github.com.
  This goes on by itself.") and what may still be wanted is rows of the ways' own kind
  (`home/sign-in-row.tsx`): Open the Page Again, Enter a Code, Show the Terminal. The program is
  seen in the window's own terminal in a sheet (`home/sign-in-terminal.tsx`), on every host: a tab
  would outlive the sign-in. One that names no page asks the rest there. A screen with its own Back
  (a start) stops the sign-in by it and shows no Cancel. The step is one for every way
  (`home/sign-in-step.tsx`), and the code stands until the sign-in ends.
  Ways by a key come after the others. Once it ended, the place says what came of it:
  checking, cannot say who is signed in, or still signed out, with Try Again.
- **A long list of things to add accounts for all of them** (`home/registry-list.tsx`): how many
  there are over it, what is here already and what a person installs themselves on shelves of their
  own, never left out unsaid; what is said of a whole shelf is said once, at its head. Rare ways in
  stand over it, where a hundred rows do not hide them. Read again, it stays as it was.

## Waiting: structure first

What waits is drawn at its final geometry first, and its content comes after, in place.

- **A part that waits stands where it will be**, its rows, lines, cards and pictures drawn as the
  kit's skeleton (`controls/skeleton.tsx`: `SkeletonBar`, `SkeletonRows`; a list of starts'
  `StartListWaiting`; a section of Settings' `SettingsWaiting`; the chat's `OpeningLog`; the
  window's `WindowSkeleton`). Its content takes the skeleton's box: a short opacity fade on the
  motion tokens (`lx-arrive`, `useArrives`), no travel, no scale, nothing moving; under Reduce
  Motion at once.
- **A skeleton waits one entrance before it shows** (`--lx-t-in`, `lx-waiting`), so a thing that
  comes within a frame or two never flashes one; content here at the first paint is drawn at once.
- **A skeleton stands only while an answer is on its way** (TERM-150): the connection starting,
  or mending a drop by itself, where a place reads the computer. The chat already shown says
  nothing of a drop the client mends by itself (the link connecting again, a token refreshed): no
  line, no banner; only a drop that stops passing shows the connection's page over it (owner,
  2026-12-20). Why a place that reads the computer has nothing yet has one owner,
  `home/machine-wait.tsx` (`MachineWait` around the place's skeleton, worked out once in the ui's
  scope from the connection and the host's word for the computer); `machine-wait-owner.test.ts`
  holds every file that draws a skeleton to it, or names what else it waits on. When the computer
  cannot answer, the place says so in its stead, one quiet line and the one thing to do under it
  (`machine-words.ts` `WAIT_WORDS`): "Remote access is off" · "Turn it on in Localix Code on
  Studio."; "Studio is offline" · "Open Localix Code on Studio. Last seen 2 h ago."; "Studio needs
  an update" · "Update Localix Code on Studio."; "Waiting for Studio" · "Allow this browser in
  Localix Code on Studio." with Show Request; a connection stopped for good, its own reason. The
  composer's foot and a list that repeats the middle say nothing then.
- **No sentence and no spinner where a list, a page or a pane will stand.** A sentence stays only
  where the person must act (finish a sign-in in their browser, let a device in) or where the
  thing truly failed. An answer is never said early: "No agent yet." is the machine's answer, not
  its wait.
- **The page's first frame is the window**, not a gate that waits (`apps/web` `first-frame.ts`):
  a device that signed in before draws the window's skeleton until the window takes its place,
  one that never did draws the ways in at once.
- **A chat opens at its end and stands still** (TERM-160): its rows stand at the foot, over the
  composer, while they do not fill the screen (`.lx-log`, `justify-content: flex-end`), so the
  older history read in above grows upward and never moves the newest row; a row read in above
  does not rise in (`session/settled-ids.ts`), only one the agent writes at the end does.
  `phone-chat-open.e2e.test.ts` holds the newest row's place across every painted frame. Its
  history comes whole in the answer that opens it (TERM-161), so it is drawn once: the quiet
  placeholder until then, the chat after; a chat open again after a drop keeps its rows until
  the new page takes their place.
- **What may stay a shimmer**: words that more is coming into a list that already shows (Loading
  more sessions), and a flow's own status line the person watches (an agent's sign-in, an install's
  step), where a skeleton row would say less.

## Motion

Motion says what changed and where it went. It is never decoration and never makes the person
wait.

- **Only `transform` and `opacity` move.** Never animate width, height, position, margins,
  `box-shadow` or a blur radius. To change elevation, cross-fade a shadow layer. A part that
  opens or folds away does it through `Collapse`, the one owner of a height that changes. Two
  other heights ease: a touch sheet's between its first height and the whole screen
  (`controls/sheet-stops.ts`), where the list inside it is laid out at the height it comes to, so a
  transform would only stretch it; and the page's over a phone's keyboard (`page.css`), whose head
  stays as its foot moves.
- **A duration and an ease are tokens** (`tokens.css`), never numbers in a sheet: a change of
  colour `--lx-duration-fast`, a small part `micro`, a row `item`, a section `section`, a page
  `page`, a bar `fill`. What goes on until its work ends has three paces and no fourth: a turn
  (`--lx-loop-turn`), a breath (`--lx-loop-breathe`) and the band over words being made
  (`--lx-loop-band`). Only a check just earned overshoots (`--lx-ease-pop`).
- **What turns or sweeps while work goes on moves by steps**, twelve a second for a ring and twenty
  for the band (`--lx-steps-turn`, `--lx-steps-band`), never smoothly. A smooth one has the system
  draw the window anew at the screen's own rate, up to 120 times a second, for as long as the agent
  works, and the agent's own work on the graphics processor waits for it (`shimmer.test.tsx`).
- **A phone's drawer lies under the chat.** Opened by a finger, a press or Back, the chat (its top
  line with it) slides right off the screen, under a finger one to one, while the drawer comes in
  beneath it from a third of its width to the left, dimmed, at a third of that pace, and clears;
  shutting plays it back (`lib/drawer-pull.ts`, `styles/drawer.css`; owner, 2026-12-20). The
  chat is pushed aside, never covered, and no control on it marks the drawer open.
- **A row of pages is turned by the app, never by the browser's snap** (`drawer/use-pager.ts`,
  `lib/pager.ts`: the drawer's Sessions, Files, Git, Devices, Tabs; the computers in where to work).
  A touch's axis is fixed after a few pixels; sideways, the row has it while it has a page that
  way, one to one under the finger, and as the finger lets go a flick turns a page its way, else
  past half a page, else back, gliding by the settling ease. Up and down is the lists' own
  scroll. A page asked for (the drawer opened on the page it was left on) is there at once,
  never slid to through the pages between; a touch from the screen's edges is the system's Back;
  a part that scrolls sideways itself keeps its swipe while it can move; past the last page the
  swipe shuts the drawer (owner, 2026-12-20). Only the page shown is painted, and while the row
  moves the pages it passes over (`pagesDrawn`); at rest the pages lie on one another with no
  transform at all, each moved beside the others only while the row moves, so no page is a layer
  a phone's web view could leave black or stale after a pause; a page scrolls up and down alone, never
  sideways, and paints nothing past its edges, so a phone never shows a page half drawn, twice,
  or slid inside itself mid-turn. What the drawer pushes past the screen's edge is cut off
  (`overflow: clip`), never a width the window could scroll to (owner, 2026-12-20).
- **One motion for each kind of change, owned once, in every place** (from the lab's motion
  study, TERM-123):
  - a push button gives under a press (`scale(0.97)`), an icon button a little more (`0.92`);
  - words that change roll into their line (`RollingWords`: up a line, 0.3 s, the soft ease):
    every `Button`'s words, a step's state, a flow's status line; the first words stand still;
  - a number that changes rolls its digits (`RollingNumber`), each on the words' baseline beside
    it: a context share, a plan window's percent, a step count;
  - the mark under what is chosen glides to the next choice on the settling spring
    (`ChosenMark`): segments, Settings' places, the model picker's agents, a flow's step under
    way; a choice made by the keys lands at once;
  - a bar fills from its start in the fill (`--lx-ease-fill`, `--lx-duration-fill`) and grows
    from nothing as it is first drawn: plan windows, a flow's steps, every `ProgressBar`;
  - a list of steps (a flow's, an install's opened, the agents being made ready) is one list,
    the flow's `Steps`: the one under way on its plate, a done one's dot, why one stopped;
  - a toast arrives on the settling spring and leaves quicker, a little down and smaller (0.22 s).
- **A start is one line of whole screens** (`first-run/start-screen.tsx`, TERM-182): what a person has to
  decide comes first (their agent), then one wait for all of it, then the agent's sign-in. Every step
  is that one screen: a head with Back, a bar a step, and Not Now where the rest may be put off; the
  step; its one act at the thumb. A step that asks reads from the leading edge; one only watched stands
  a little over the middle, its ring at one height through the wait and its end, so the ring that
  filled is the ring that closes. "Ready" is said once, when the agent takes a message, never for a part
  (a server that runs is a part). A part is what a person knows it by (Linux, Localix, the agent), not
  the machine's steps. In the hand: a tick for a row chosen, a firm press for the act, a light tick as
  a part lands, the one `success` at the end, `error` where it stopped. A phone's start stands with no
  window round it; on a computer the same screens take the place of a new chat. What differs is what
  each has to bring: the phone its own Linux with the agent, in one wait; the Mac its engine first
  (`engine-step.tsx`), since the agents already on it are found by that and then nothing is asked; a
  browser the person's computer (`add-computer.tsx`); and a computer on which no project was ever
  opened ends on Open Your First Project, one act. How much is not known turns a quarter of the ring.
- **The first steps are one set in every place** (`welcome/welcome.tsx`, TERM-105, TERM-201; owner, 2026-12-31): what this place does; the languages a person speaks, the
  models they bring and their first words; remote access; Localix Wing; the four places. Each stands only where there is something to say of it. An extension has them in its panel, a computer's window on one
  card that keeps its size from step to step, a phone on its whole screen (`steps-frame.tsx`, `steps-dialog.tsx`): Skip above, marks, Back and the way on at the foot, which
  names what the press does where it does something ("Download 432 MB"). They come once a computer has its agent, and all of them again from Settings, General, with the agents
  among them, whatever was answered before (`first-run/again.ts`). A step with a primary act of its own has a quiet way on (`FrameStep.on.quiet`), so a screen has one primary.
- **A language brings its models** (`voice/voice-setup.ts`; owner, 2026-12-31): voice is asked in one way wherever that is, in the first steps, where the microphone is pressed with no language
  yet, and by Add a Language in Settings. First every language there is, those of the device on top, found by either name; then the models we advise for the ones chosen, what hears and what
  answers, each with its maker, its licence and its size, all brought by one press. They come from their makers' own pages; this product gives out no copy.
- **The first words are said where the languages are waited for** (`voice/step-words.tsx`, TERM-204): the third of those steps says how far they have come, and as soon as one is here, while the voice for
  answers is still on its way, the person presses Speak, sees their words come and falls silent, which ends it as on a call. Nothing is sent. So the system's question about the microphone, a refusal (with
  Allow… where the app can show the place) and a microphone that hears nothing are met there, and not in the middle of a message. Then it names the two buttons, Speak and Call, each by its glyph. The voice is
  the step's picture, the five lines of the message's own button; it, the title and the button keep their places in every state. Speaking is the step's one primary act until it was done; going on is quiet.
  A download that was left to go on by itself is told of once, as it is here ("You can speak now", with Try It) or did not come (with why, and Try Again), and never beside open steps (`voice/voice-came.tsx`).
  What was asked for is on its way from the press on (`core/src/voice-brings.ts`); where the computer refuses it, the connection goes before the computer has heard, or it is stopped in the middle, by another device or by a
  computer that began anew, it did not come, and the steps and Settings say why. One that was told as lost and came after all is told as here.
  A device that may not add to the computer is offered no language to add, in Settings and in the first steps, nothing to remove, and, where that hears nothing yet, no microphone (`useMayBring`).
- **A flow a person watches** (another computer joining the account) is a `StepFlow`, and each of its steps is a thing the host saw happen, never a timer's
  guess. Add Another Computer, where a machine of the account is in use, hears the new computer
  through that machine's account (`join-flow.ts`): its request with a code, let in right in the
  flow while the screen's own ask stays quiet; its place in the account (`trust/changed`); and
  the account's machines read again as it joins, until it is online in them; the end opens it.
  In a
  dialog it stands in `FlowDialog` (the one dialog's card with no head or foot of its own); its
  way out before the end (Close) is a quiet button at its foot. Its parts:
  - its head: the title, a line that rolls as the flow moves on, and a disc (the thing's glyph
    while it waits, a turning ring, a check drawn on the "ok" colour, the warning glyph);
  - one thick bar per step (the ui's one `ProgressBar`, `thick`), filled by the step's share,
    "Step 2 of 3" and the time since it began, each digit rolling, "Done in 01:12" at the end;
  - one body at a time, the old folding as the new opens: what the person does before anything
    can be seen (the line to run); the steps on their well, the one under way on a raised plate
    that glides to the next, a done step's dot springing in, a running step's own words under it
    (cut to a line) and why a stopped one stopped (whole); the end;
  - the end is the second mark that draws once, after a dialog's: a seal turns in from a tilt and
    lands past its size, its check draws, a ring of short strokes and dots bursts once in the same
    colour and is gone; under it what was done and the one button that goes on, which presses
    itself when the ring at its end runs out (the animation's end is the event, no timer).
    Under Reduce Motion everything stands drawn and nothing presses itself. No blur, sheen, pulsing
    ring, floating or second colour.
- **A dialog's mark draws once, as it arrives**: its ring closes, its badge lands, and for news
  the version rolls to the new one. It is the one ornament the window has; it never delays
  the buttons, and under Reduce Motion it stands drawn.
- **A voice's words come as they are heard** (`voice/live-words.tsx`, `voice.css`): in the field at the caret, each new one
  fades in, in the soft ink until it is sure, then the text's own. One the computer thinks better of is exchanged in place, so the
  line never jumps, and as the voice ends the same words are the message's in the same frame. The words are what a person
  watches: no strip of a wave runs under them and no clock counts (owner, 2026-12-28). The line under them
  keeps Call and Speak before Send as the person types (`toolbar.tsx`, `RoundButton`). A call waits for a draft to be sent or cleared. Dictation into that draft edits it without sending it. The line shows only one button
  while a voice is heard the voice itself (`voice-bars.tsx`; owner, 2026-12-29), with the other tools out of sight: five short lines as high as it is
  loud, the outer ones a moment behind the middle one; dots in silence, and a check under the pointer, which is what a press does.
  Under Reduce Motion they stand, and are the clearer the louder.
- **It is seen when it is the person's turn, and what they may say** (owner, 2026-12-29): as the microphone opens by itself a thin light runs once round the
  edge of the place that listens (`voice-edge.tsx`), and no more; until the first word a low swell goes through the dots from the
  middle out every 2.4 s, and the words that say what may be said (`voice-hints.tsx`) stand where the message will, a light passing over them, the next line rising into
  their place as it has gone by: "Listening…", "Ask about this", "Say “translate”". Under a question they are its answers, the one that
  is being said is lit in the list before it is given, and words that answer nothing are told: "Didn’t catch that". The first line is enough alone, and under
  Reduce Motion it stands. All of it goes with the first word. In a full field the lines glide up and the first fades as it leaves.
  Escape drops a voice.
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
  pane's height in (_ours_), so a pointer low in a half is still that half, and a corner is
  its side's. No place in a pane lands nowhere. Another side is taken only once the pointer
  is in its zone by 8 points or a twentieth of the pane's shorter side, another pane only 8
  points past the divider, so the target never flips back and forth. The window is
  laid out once for each landing, never for a step of the pointer, and a new landing takes
  the views on from where they are drawn. Let go, the layout is told and nothing moves again:
  a terminal whose pane changed is told one new grid. Escape, or back over the list, the
  panes spring back where the layout keeps them. Out past the window's edge, the tab's views
  move into the window it comes out into as they are. Under Reduce Motion nothing travels:
  the views stand where they go, and the tab's fades in (`--lx-t-fade`).
- **Springs move things. Curves fade them.** Start at bounce 0. Add bounce (at most 0.15, and
  0.3 for a release with real momentum) only when the gesture carried momentum. A tap never
  overshoots.
- **Exits are faster than entrances** and fade only, without travel.
- **Native windows keep the system's animations.** A page inside a native motion doesn't run a
  second one of its own.

The tokens set the timings (the kit's `tokens.css`); a component never picks its own duration:

| Token           | Use                                                                | Timing                        |
| --------------- | ------------------------------------------------------------------ | ----------------------------- |
| `--lx-t-in`     | an entrance's fade                                                 | 100 ms                        |
| `--lx-t-out`    | hover off, a colour going out, an exit's fade                      | 120 ms                        |
| `--lx-t-fade`   | a cross-fade; every move under Reduce Motion                       | 150 ms                        |
| `--lx-t-move`   | short moves                                                        | 200 ms                        |
| `--lx-t-settle` | a thing coming to rest                                             | 250 ms                        |
| `--lx-spring`   | open from an anchor, a side, a layout, panes making room for a tab | `cubic-bezier(.2, .8, .2, 1)` |

- A view React moves (a page entering, a highlight gliding, a layer pushed) takes its timing
  from `motion/transitions.ts` (`MOTION`: page, section, item, micro, and the springs pop and
  settle), under the page's one `MotionConfig` that follows Reduce Motion.
- A view a layout moved is laid out once; what travels is its place and how much of it shows,
  never a second layout or a size on the way. The page moves its views by the kit's tokens
  (`--lx-t-in`, `--lx-t-out`, `--lx-t-fade`, `--lx-t-move`, `--lx-t-settle`, `--lx-spring`):
  `packages/ui` `motion/glide.ts` plays a view's place (`transform`) and its fade, never a size.
- Opacity is quicker than the move it goes with: an entrance's fade is `--lx-t-in`, an exit's
  `--lx-t-out`, a cross-fade `--lx-t-fade`.
- **Reduce Motion**:
  - nothing travels, scales or bounces; each move becomes a cross-fade of about 150 ms;
  - press feedback is colour only;
  - repeating motion (pulses, shimmer, spinners) stops at a still state;
  - dragging still follows the pointer.

  The ui's moves stand still under it (`packages/ui/src/styles/motion.css`).

## Find

- **Find is the Edit menu's**: Find… (⌘F), Find Next (⌘G) and Find Previous (⇧⌘G) are rows of
  the shortcut table, under the system's editing, and greyed over a tab that has no find. The
  workspace only tells the tab shown which step to take; the tab keeps its query and its
  count.
- **A terminal's find is a row under its screen**, as the editor's: a hairline above, 8 pt
  above and below, the gutter's 16 pt at the sides; the window's text field (`.field`, 24 pt
  here, as the editor's), the count in Callout and `--lx-fg-soft` with a width that does not change
  as it counts, and quiet icon buttons (`.btn.plain.ico`, 24 pt): the previous match, the next,
  and Close at the end. The screen ends over the row, so it covers no line. It is the window's
  one find row, laid across the foot of the terminal's pane: one component
  (`packages/ui/src/terminals/terminal-find.tsx`), which the chat's row is too, so they never
  differ. The terminal searches its own screen and history, every script's case
  folded, and counts at once, and again as output comes while the row is open (as the terminal
  says it changed, never on a clock), the match shown kept and nothing scrolled.
- **The chat finds in its own page**: the same row (`session/chat-find-row.tsx`), above the chat
  with its hairline under it, its field giving up width first in a narrow chat. What is
  searched is the conversation's words as they read, a match running across bold, code or a
  link, never the composer or what is hidden; the matches are highlights over its text, so the
  chat's tree is never changed. The count follows an answer as it streams in (once a frame at
  most, the match shown kept, nothing scrolled), and Esc gives the keys back to where they were.
- **Every match is lit** in the accent over the terminal's ground at 25% (as `--acc-2`), the one
  shown at 60% (as `--acc-4`) with the accent as its edge; in an inactive window the accent's
  grey. The chat's matches are the same two steps of the accent over its own colours, drawn as
  highlights (the CSS Custom Highlight API): its DOM is never changed, and the one shown
  is brought into view only when it is out of it. The count says "3 of 12", "No results", or
  "1,000+" past the most it lights.
- **The keys stay in the row** while it is open: Return and ⇧Return walk the matches, Esc closes
  it and gives the keys back to the terminal or the page, and nothing typed there reaches the
  program or the page.

## Mistakes and hints in the editor

Where a host checks the text or knows its language (`packages/editor`; Localix Code gives neither
yet, and its editor has no place for them then):

- **A mistake is a wavy line** under its word in `--lx-error` and a 14 pt mark before the line's
  number, in a gutter that stands as long as the host checks, so the text never moves as a mistake
  comes or goes. Never a fill, and never the line's colour.
- **What is said of the text floats over it**: a card on the menus' ground with a hairline and a
  short shadow (a menu's deep one would dim the very word it speaks of), 4 pt off the line, at the
  text's width up to 520. A mistake and what its word is stand in one card, the mistake first. It
  scrolls past 220 pt, and goes with the pointer, a step of the caret, or Escape.
- **The keyboard has all of it**: F8 and ⇧F8 go through the mistakes round and round, F1 says what the
  word at the caret is; both are read out as they are shown, and the editor's description tells how
  many mistakes there are.
- **The list of words** is a menu's: 24 pt rows (44 under a finger), its kind's line glyph in
  `--lx-fg-soft`, the word in the code's face with what is typed of it in bold, the description of the
  chosen one in a card beside it. It comes as one types, with no entrance, and Return or Tab takes a word.

## A file drawn to read

- **A Markdown file opens as a document**, drawn from its text: one column, 720 pt wide at
  most and centred in its pane, in the system font at 15 / 24 (_ours_: prose is content, read
  at length, not a row of the chrome), on the editor's ground and in the window's inks. Code
  takes the editor's own colours, a rule or a table's line the fills. Nothing is loaded from
  outside the page: a picture is its words, in the quiet ink.
- **An HTML file opens as its page**, as a browser shows it: the whole pane, on the browser's
  light canvas where the page paints no ground of its own, in a frame with an empty sandbox
  (`files/page-view.tsx`). None of its scripts run, nothing in it submits or opens a window, a
  pressed link leaves it in place, and what it names beside it on the disk (a stylesheet, a
  picture) is not read: a page an agent wrote is read, never run. Its text is the same turn away.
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
- **No card under a group of settings**, in every client and on the Platform: a group is the
  kit's section (`SettingsSection` of `packages/ui-kit`), its title over a hairline, its rows
  divided by hairlines on the page's own ground, groups 32 px apart; no fill, shadow, frame or
  rounded corner under a group. A row's name (and its hint) stands on the left, its control,
  value or chevron on the right. A fill belongs only to what is pressed or typed into: a row's
  hover, a field, a selection. A new settings screen starts from these sections, never from a
  card of its own.
- **One column, near its list.** A section's page is one column at most 55rem (880 px) wide,
  with a third of the room left over before it and two thirds after, so it stands near the list
  it belongs to and the room around it reads as a margin (`prefs.css`); its groups stand one under
  another, each title over its rows, 32 px apart; a hint keeps to 35rem. A quiet button on a
  row's right ends its words on the column's edge, where a value's end. A page of a stream or a
  table (a machine's Log) is wide: it takes the place's whole width and height and scrolls on its
  own.
- **Computers** (TERM-150): one row per computer, its state in words; a computer's page holds,
  for the computer the window runs on, the host's own section first (`ThisComputerSection`), then
  its state with the one thing to do, Remove from Account for one that is not connected, and under
  a closed Advanced (the ui's `Fold`) About This Computer, the log and, only for a computer that
  lets devices in by approval, Devices (the Mac's own computer, which its row does not say how it
  admits, by its engine standing in the account's log). The engine's state is plain words
  (Running, Setting Up…, Updating…), its uptime under it, said once; the copy the app keeps (Show
  Copy in Finder) and the engine's name and version only under Advanced.
- **This Computer** (TERM-150, `machines/this-computer-section.tsx`): where the host runs the
  computer itself (the Mac app, the editor's panel; `RUNS_HERE`) and the
  engine says it, the Remote Access switch (the ui's `SwitchRow`) with one sentence of what it does
  while off and what its link is doing while on, and, while on, Open on Your Phone… (the ui's one
  dialog with the address and its QR code, `address-code.tsx`, which holds the address alone: the
  page of the account the host signs in to, `MachinesSlot.opensAt`; none offered without it). A
  browser on that computer, or any device from afar, has an empty section: only the computer can
  turn it on. The one model and its words are `machines/remote-access.tsx` (`REMOTE_WORDS`); the
  composer's agent options, the turn's hint and the desktop's first run read it too, no fourth
  copy.
  Signed out of the Localix Account (`signedOut`, `needsLogin`), the row is Remote Access with
  "Sign in to your Localix Account to use this computer's agents from your phone or another
  browser." and Sign In…, a push button that starts the account's own sign-in
  (`home/sign-in-page.ts`); while signing in, "Signing in…" and no button. Signed out, the
  composer's Remote Access page says "Remote Access Is Off" with Sign In to Turn On… and
  Settings…; the turn's hint waits until the account is signed in, and the first steps offer the sign-in.
- **Remote Access in the composer** is the last row of the agent's options (`composer/
  remote-page.tsx`), Off or On; its page says what it does, or what the link is doing, then Turn
  On; or Open on Your Phone…, Turn Off and Settings….
- **Asked once, at the moment** (TERM-150): a turn past a minute on a computer whose remote access
  is off shows one quiet line under the turn's time, "Turn on Remote Access to follow this from
  your phone.", Turn On and the close glyph (`session/remote-hint.tsx`, keyed off the turn line's
  own clock); the Mac's window has it among its first steps (the phone's picture and
  Turn On; turned on, the address and its code; `first-run/remote-step.tsx`). Each is kept answered
  by a page flag (`remote-access.hint-done`, `remote-access.asked`) on every client.
- **A page inside a section takes the section's head**: "Machines › This Mac › Log" in place of
  the title and its line, each step above the last a way back and Back one step up
  (`section-head.tsx`, `StepScope`); no page draws a second head under it. Where the panel's own
  head holds the way (a narrow panel, the editor's), the section under it is headed by the page
  it stands on, a computer's page by that computer's name, never the list's title and its line.
- **A log is a console in the page** (`home/daemon-log.tsx`): no frame round it; one bar of
  Filter, Wrap Lines, Copy Lines and Follow over a hairline; each line its quiet time, a glyph for
  a warning or an error (in their colours), its event and its soft fields; unwrapped, a long line
  scrolls sideways with the list; where the day turns, the day's name.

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
- Over a file, the editor's own ⌘D (the next match added to the selection) and ⌥⌘↑ ⌥⌘↓ (a
  cursor added above or below) are given up to the Pane menu, and have no key of their own yet.
- No pane of a split says it is the one in use but by its caret (a terminal's is hollow out of
  focus); with three panes or more this is to be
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
