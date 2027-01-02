/**
 * The catalogue (TERM-119, TERM-123, docs/client-architecture.md), the stand the shared ui is
 * proven and agreed on: every frame takes `appearance=dark|light` and draws in it. `?foundation=`
 * a foundation (`foundation-frame.tsx`); `?control=` a primitive's states (`control-frame.tsx`);
 * `?dialog=<kind>` the ui's dialog (`dialog-frame.tsx`); `?gate=<step>` a step of signing in or
 * the join's dialog (`gate-frame.tsx`); `?server=<state>` a screen of the phone's server
 * (`server-story.tsx`); `?terminal=<state>` the terminal in one state
 * (`terminal-frame.tsx`); `?page=<state>` a web page as a document (`page-frame.tsx`);
 * `?device=<state>` a device with a screen as one (`device-frame.tsx`);
 * `?spot=<state>` the window over other apps and its settings (`spot-frame.tsx`);
 * `?film=shop` that window alive, for the site's film (`film-frame.tsx`);
 * `?shelf=<stage>&edge=<edge>` that window folded to an edge of the screen (`shelf-frame.tsx`);
 * `?voice=<state>` speaking a message (`voice-frame.tsx`);
 * `?toast=<state>` the one toast over a chat (`toast-frame.tsx`);
 * `?editor=<state>` the code editor or a difference in one state (`editor-frame.tsx`);
 * `?window=<state>` the window itself, its first frame and with no project (`window-frame.tsx`); `?story=<name>&width=<px>&height=<px>` one story of
 * `@localix-code/fixtures` alone, as the layout tests open it (`frame.tsx`); without any, the
 * catalogue's screen (`shell.tsx`), its groups down the side, opened on `show=<id>`.
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// oxlint-disable-next-line import/no-unassigned-import
import './tailwind.css'
// oxlint-disable-next-line import/no-unassigned-import
import './catalog.css'

import { drawFilm } from './film-frame.tsx'
import { drawShelf } from './shelf-frame.tsx'
import { drawSpot } from './spot-frame.tsx'
import { drawControl } from './control-frame.tsx'
import { drawFoundation } from './foundation-frame.tsx'
import { drawStory } from './frame.tsx'
import { drawDevice } from './device-frame.tsx'
import { drawDialog } from './dialog-frame.tsx'
import { drawEditor } from './editor-frame.tsx'
import { drawGate } from './gate-frame.tsx'
import { drawCatalogue } from './shell.tsx'
import { drawPage } from './page-frame.tsx'
import { drawServer } from './server-story.tsx'
import { drawTerminal } from './terminal-frame.tsx'
import { drawToast } from './toast-frame.tsx'
import { drawVoice } from './voice-frame.tsx'
import { drawWindow } from './window-frame.tsx'

const query = new URLSearchParams(location.search)
const root = document.getElementById('root')

/** Each frame's kind, by the parameter that names it; the first one present is drawn. */
const FRAMES: readonly (readonly [string, (root: HTMLElement, name: string) => void])[] = [
  ['foundation', drawFoundation],
  ['control', drawControl],
  ['dialog', drawDialog],
  ['gate', drawGate],
  ['server', drawServer],
  ['terminal', (at, name) => drawTerminal(at, name, query)],
  ['page', drawPage],
  ['device', drawDevice],
  ['film', drawFilm],
  ['spot', drawSpot],
  ['shelf', (at, name) => drawShelf(at, name, query)],
  ['editor', drawEditor],
  ['window', (at, name) => drawWindow(at, name, query)],
  ['voice', (at, name) => drawVoice(at, name, query)],
  ['toast', (at, name) => drawToast(at, name, query)],
  ['story', (at, name) => drawStory(at, name, query)],
]

// Every frame and the catalogue's screen are the window's look (`data-look='window'`, the one
// product's: the Web, the Mac, the phone), so the appearance a frame is asked (`appearance`)
// decides light or dark; the catalogue's screen follows the system's.
document.documentElement.dataset['look'] = 'window'
const appearance = query.get('appearance')
if (appearance !== null) document.documentElement.dataset['appearance'] = appearance
const frame = FRAMES.find(([key]) => query.has(key))
if (root && frame) frame[1](root, query.get(frame[0]) ?? '')
else if (root) drawCatalogue(root, query)
