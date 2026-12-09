/**
 * The dev page: the ui on the page store, the host replaced by a scripted fake. Query: `story`
 * (list, starting, missing, failed, stream, permission, form, long, queue, composer,
 * composer-chips), `settled` (play the story's timeline at once), `theme=light`, `icons=off` (no
 * file icon theme), `place=editor`, `width=<px>` (380 is a side bar), `editor=none|file|selection`
 * (the focused editor, a selection by default), `type=<text>` (typed into the composer, to see a
 * popup), `keys=<k,k>` (pressed there after it, `ArrowDown,Enter`; `Mod%2B.` holds Cmd/Ctrl,
 * `=text` types into the focused field), `open=<label>` / `menu=<label>` (press or right-press a
 * control, by its label or else its text; `a,b` presses one after the other), `model=<value>` (the new chat's model), `probe=picker`, `drag=over|drop` (`probe.ts`),
 * `show=history` (the host's `show`), `setup=<step>` (the host setting localixd up), `here=<product>`
 * (the host names its product: its welcome shows first, `desktop|vscode|chrome|mobile`),
 * `signin=github,google` (the host offers an account: the welcome opens on the ways to sign in),
 * `corner` (the host has no title bar and gives the chat's corner, as the app and Chrome do).
 */
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@localix-code/ui/page.css'
// The editor's theme over the ui's tokens, as the real page has it.
// oxlint-disable-next-line import/no-unassigned-import
import '../editor-theme.css'
// oxlint-disable-next-line import/no-unassigned-import
import '../tailwind.css'
// A stylesheet is imported for its effect: Vite bundles it.
// oxlint-disable-next-line import/no-unassigned-import
import './themes.css'

import type { ViewOp } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import { ChatCorner, createPageStore, mount, PRODUCTS, SIGN_IN_WAYS } from '@localix-code/ui'
import { createFakeHost } from './fake-host.ts'
import { FAKE_ICONS } from './fake-icons.ts'
import { harnessOf } from './models.ts'
import { optionsFor } from './real-options.ts'
import { CWD } from './fixtures.ts'
import { pressKeys, typeInto } from './type-into.ts'
import { dragDev, probePicker } from './probe.ts'
import { story } from './stories.ts'

const query = new URLSearchParams(location.search)
const root = document.documentElement
if (query.get('theme') === 'light') {
  root.dataset['theme'] = 'light'
  document.body.className = 'vscode-light'
}
root.dataset['place'] = query.get('place') === 'editor' ? 'editor' : 'sidebar'
const width = query.get('width')
if (width) {
  document.body.classList.add('dev-frame')
  document.body.style.setProperty('--dev-width', `${Number(width)}px`)
}

const chosen = story(query.get('story') ?? 'list', Date.now())
let fake: ReturnType<typeof createFakeHost> | null = null
const store = createPageStore({
  post: (intent) => fake?.handle(intent),
  saved: { route: chosen.route, drafts: chosen.drafts ?? {} },
  save: () => undefined,
})
fake = createFakeHost(store.receive, () => store.snapshot().view)

store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: chosen.state }] })
// `model=<value>`: the new chat starts on that model (and its harness), to see the picker open on it.
const startModel = query.get('model')
if (startModel) {
  const harness = harnessId(harnessOf(startModel) ?? '')
  const draft = { harness, options: optionsFor(startModel, true), commands: [], loading: false }
  store.receive({ type: 'ops', ops: [{ op: 'draft', draft }] })
}
if (query.get('icons') !== 'off') store.receive({ type: 'icons', theme: FAKE_ICONS })
// `setup=<step>`: the host is setting localixd up, at that step.
const setupStep = query.get('setup')
if (setupStep) store.receive({ type: 'setup', step: setupStep })
if (query.has('settled')) {
  const all: ViewOp[] = chosen.beats.flatMap((beat) => beat.ops)
  store.receive({ type: 'ops', ops: all })
} else {
  fake.play(chosen.beats)
}

const element = document.getElementById('root')
const here = PRODUCTS.find((product) => product === query.get('here'))
const ways = SIGN_IN_WAYS.filter((way) => (query.get('signin') ?? '').split(',').includes(way))
const signIn = ways.length > 0 ? { ways, start: () => {} } : undefined
if (element)
  mount(element, store, {
    ...(here === undefined ? {} : { here }),
    ...(signIn === undefined ? {} : { signIn }),
    ...(query.has('corner') ? { corner: <ChatCorner tell={store.receive} /> } : {}),
  })

const editor = query.get('editor') ?? 'selection'
store.receive({
  type: 'editor',
  editor:
    editor === 'none'
      ? null
      : {
          path: `${CWD}/src/sync/retry.ts`,
          label: 'retry.ts',
          language: 'typescript',
          selection: editor === 'file' ? null : { start: 3, end: 9 },
        },
})

const typed = query.get('type')
if (typed !== null) setTimeout(() => typeInto(typed), 400)
if (query.get('probe') === 'picker') {
  setTimeout(() => probePicker(Number(query.get('stop') ?? 99)), 900)
}
// The view's History action, as the host sends it.
const screen = query.get('show') === 'history' ? 'history' : chosen.screen
if (screen) setTimeout(() => store.receive({ type: 'show', screen }), 600)
const drag = query.get('drag')
if (drag) setTimeout(() => dragDev(drag === 'drop'), 900)
const keys = query.get('keys')?.split(',') ?? chosen.keys
if (keys) setTimeout(() => pressKeys(keys), 900)

// `open=<label>` presses the control whose name starts with it, to see a menu open;
// `menu=<label>` right-presses it instead (the model's recent models).
const byLabel = (label: string) =>
  [...document.querySelectorAll('button')].find((node) =>
    (node.getAttribute('aria-label') ?? node.textContent ?? '')
      .trim()
      .toLowerCase()
      .startsWith(label.toLowerCase()),
  )
const press = query.get('open')
if (press) {
  press.split(',').forEach((label, index) => {
    setTimeout(() => byLabel(label)?.click(), 600 + index * 400)
  })
}
const menu = query.get('menu')
if (menu) {
  setTimeout(() => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
    byLabel(menu)?.dispatchEvent(event)
  }, 600)
}
