/**
 * The plugin's half that Figma lets at the file: it shows the page (`page/`), tells it what is
 * selected as that changes, answers what it asks of the layers (`file.ts`) and keeps what it is
 * given (`kept.ts`). It has no network and no window; the chat and its connection are the page's.
 */
import type { AnyAsk, AskKind, AskOf, ToPage, ToPlugin } from '../bridge.ts'
import { READS, selection, show } from './file.ts'
import { keep, kept, keptSize, resize } from './kept.ts'

/** The port localixd takes a page's own sealed stream on (`scripts/build.ts` writes it in, as the
 *  manifest names it: Figma lets the page reach no other). By name, as Figma's rules have it. */
declare const LOCALIXD_PORT: number

// Figma's own way to its frame, which takes no origin: the frame is this plugin's alone.
// oxlint-disable-next-line unicorn/require-post-message-target-origin
const post = (message: ToPage): void => figma.ui.postMessage(message)

const read = (what: AnyAsk): Promise<unknown> =>
  (READS[what.kind] as (ask: AskOf<AskKind>) => Promise<unknown>)(what)

/** The editors a plugin may draw in; Dev Mode only reads. */
const DRAWS: ReadonlySet<typeof figma.editorType> = new Set(['figma'])

type Heard = { readonly [K in ToPlugin['type']]: (m: Extract<ToPlugin, { type: K }>) => unknown }

const HEARD: Heard = {
  ready: async () =>
    post({
      type: 'start',
      kept: await kept(),
      address: `ws://localhost:${LOCALIXD_PORT}/v1/local`,
      selection: selection(),
      draws: DRAWS.has(figma.editorType),
      resizes: figma.editorType !== 'dev',
    }),
  keep: ({ kept: change }) => keep(change),
  ask: ({ ask, what }) =>
    read(what).then(
      (answer) => post({ type: 'answered', ask, answer }),
      (error: unknown) =>
        post({
          type: 'refused',
          ask,
          why: error instanceof Error ? error.message : String(error),
        }),
    ),
  show: ({ ids }) => show(ids),
  browse: ({ url }) => figma.openExternal(url),
  size: ({ size }) => resize(size),
}

const told = (): void => post({ type: 'selection', selection: selection() })

async function start(): Promise<void> {
  const { width, height } = await keptSize()
  figma.showUI(__html__, { width, height, title: 'Localix Code', themeColors: true })
  figma.ui.on('message', (message: ToPlugin) => {
    void (HEARD[message.type] as (m: ToPlugin) => unknown)(message)
  })
  figma.on('selectionchange', told)
  figma.on('currentpagechange', told)
}

void start()
