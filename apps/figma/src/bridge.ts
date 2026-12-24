/**
 * What the plugin's two halves say to each other. Figma runs the code that reads the file in a
 * place with no window (`plugin/`), and the page in a frame with no way to the file (`page/`):
 * the page draws the chat and holds the connection to localixd, and asks the other half for what
 * only it has, the layers and Figma's own storage. Everything here is plain data and bytes, which
 * is all Figma carries between them.
 */

import type { Change, Drawn } from './design/spec.ts'

/** The pairing with this computer's localixd, its keys in base64: Figma's storage keeps no key
 *  handle, and plain text comes back from it as it went. */
export interface KeptPairing {
  readonly machine: string
  readonly own: { readonly public: string; readonly secret: string }
}

/** What is kept between two openings of the plugin, on this computer and for this plugin alone. */
export interface Kept {
  readonly pairing: KeptPairing | null
  /** The project the chats work in. */
  readonly folder: string | null
  /** The page's route and drafts. */
  readonly page: unknown
}

export const NOTHING_KEPT: Kept = { pairing: null, folder: null, page: null }

/** The layers the person selected: their ids and how a chip calls them. */
export interface Selection {
  readonly ids: readonly string[]
  readonly label: string
}

/** What the page asks of the file, each with its answer. */
interface Asks {
  /** Layers in words: those named, `selection` (the page's own when nothing is), or `page`. */
  readonly outline: {
    readonly ask: { readonly of: readonly string[] | 'selection' | 'page' }
    readonly answer: string
  }
  /** One layer as a PNG no wider or taller than `most`, with its name. */
  readonly picture: {
    readonly ask: { readonly id: string | null; readonly most: number }
    readonly answer: { readonly name: string; readonly png: Uint8Array }
  }
  /** Draws layers, on the page or into one of them; what was drawn, in words. */
  readonly draw: {
    readonly ask: { readonly layers: readonly Drawn[]; readonly into: string | null }
    readonly answer: string
  }
  /** Changes or removes layers that are there; how they are now, in words. */
  readonly change: {
    readonly ask: { readonly changes: readonly Change[] }
    readonly answer: string
  }
  /** One layer as SVG source. */
  readonly svg: { readonly ask: { readonly id: string | null }; readonly answer: string }
}
export type AskKind = keyof Asks
export type AskOf<K extends AskKind> = Asks[K]['ask']
export type AnswerOf<K extends AskKind> = Asks[K]['answer']

/** An ask with its kind, as it goes over. */
export type AnyAsk = { readonly [K in AskKind]: { readonly kind: K } & AskOf<K> }[AskKind]

export type ToPage =
  /** The first message, once the page said it is there. */
  | {
      readonly type: 'start'
      readonly kept: Kept
      readonly address: string
      readonly selection: Selection | null
      /** The file may be drawn in: Dev Mode, and a file only shared to look at, are read alone. */
      readonly draws: boolean
      /** The plugin has a window of its own, which its corner resizes; Dev Mode's panel has none. */
      readonly resizes: boolean
    }
  | { readonly type: 'selection'; readonly selection: Selection | null }
  | { readonly type: 'answered'; readonly ask: number; readonly answer: unknown }
  | { readonly type: 'refused'; readonly ask: number; readonly why: string }

export interface WindowSize {
  readonly width: number
  readonly height: number
}

export type ToPlugin =
  | { readonly type: 'ready' }
  | { readonly type: 'keep'; readonly kept: Partial<Kept> }
  | { readonly type: 'ask'; readonly ask: number; readonly what: AnyAsk }
  /** Selects layers and brings them into sight. */
  | { readonly type: 'show'; readonly ids: readonly string[] }
  | { readonly type: 'browse'; readonly url: string }
  | { readonly type: 'size'; readonly size: WindowSize }
