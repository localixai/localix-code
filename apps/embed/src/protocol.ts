/**
 * What the page and the app around it say to each other. The app puts the page in a frame, and
 * once the page says it is there (`READY`), hands it a port with `Start`; from then on both speak
 * over that port. The app owns the way to localixd, its own screens and its tools; the page owns
 * the chat. Nothing here knows what the app is for: a screen is an address only the app reads, with
 * a name for the person and a text for the agent.
 *
 * An app outside this repository copies this file with the built page (`bun run pack`).
 */

/** The page's first word to its parent, before there is a port. */
export const READY = 'localix.embed.ready'
/** The parent's answer, with the port and `Start`. */
export const START = 'localix.embed.start'

/** A program of the app's that serves tools to the agent, started by the agent on the machine. */
export interface Tools {
  readonly name: string
  /** An absolute path. */
  readonly command: string
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
}

export interface Start {
  /** How the chat's client names itself to localixd. */
  readonly client: { readonly name: string; readonly title: string; readonly version: string }
  /** The folder chats start in: an absolute path on the machine. */
  readonly folder: string
  readonly tools: readonly Tools[]
  readonly look: Look
  /** The chat to open first. */
  readonly chat: string | null
}

export interface Look {
  readonly theme: 'light' | 'dark'
  /** The app's window is glass: the page draws no ground of its own. */
  readonly glass: boolean
}

/** A screen of the app beside the chat. */
export interface Screen {
  readonly at: string
  readonly label: string
}

/** A thing of the app's this chat is linked to, drawn at the head of the chat. A press on it is
 *  `show`, or `link` when it is only offered. */
export interface Linked extends Screen {
  /** A figure beside its name, and whether it is good or bad news. */
  readonly note?: string
  readonly tone?: 'up' | 'down'
  /** Said on hover. */
  readonly title?: string
  /** It is not linked, and could be. */
  readonly offered?: boolean
}

/** Who is signed in to the Localix Account on this machine, as localixd says. */
export interface Account {
  readonly state: 'signedOut' | 'signingIn' | 'signedIn' | 'needsLogin'
  readonly email: string | null
  readonly name: string | null
  readonly problem: string | null
}

/** From the app to the page. */
export type FromApp =
  /** The connection asked for by `connect` is open, or is not, and why. */
  | { readonly type: 'open'; readonly link: number }
  | { readonly type: 'closed'; readonly link: number; readonly why: string }
  /** One message of localixd's. */
  | { readonly type: 'said'; readonly link: number; readonly text: string }
  /** What the person looks at now, offered as the message's context. */
  | { readonly type: 'screen'; readonly screen: Screen | null }
  /** The text of a screen asked for by `read`; null when it cannot be read. */
  | { readonly type: 'text'; readonly ask: number; readonly text: string | null }
  | { readonly type: 'look'; readonly look: Look }
  /** All that the chat in sight is linked to. */
  | { readonly type: 'linked'; readonly links: readonly Linked[] }
  /** Show this chat, or a new one. */
  | { readonly type: 'chat'; readonly chat: string | null }
  /** Put words into the message being written, and the keyboard with them. */
  | { readonly type: 'draft'; readonly text: string; readonly screen: Screen | null }
  | { readonly type: 'signIn' }
  | { readonly type: 'signOut' }

/** From the page to the app. */
export type FromPage =
  /** Open a connection to localixd; `link` names it in everything after. */
  | { readonly type: 'connect'; readonly link: number }
  | { readonly type: 'say'; readonly link: number; readonly text: string }
  | { readonly type: 'leave'; readonly link: number }
  | { readonly type: 'read'; readonly ask: number; readonly at: string }
  /** The person pressed a screen's chip. */
  | { readonly type: 'show'; readonly at: string }
  /** The person asked to link what was offered. */
  | { readonly type: 'link'; readonly at: string }
  /** Open a web address in the person's browser. */
  | { readonly type: 'browse'; readonly url: string }
  | { readonly type: 'copy'; readonly text: string }
  /** The chat in sight, what it is called, and whether its agent works or waits for an answer. */
  | {
      readonly type: 'chat'
      readonly chat: string | null
      readonly title: string | null
      readonly state: 'idle' | 'working' | 'asking'
      /** The agent's mode by its name, and whether it acts with no question at all; null while
       *  unknown. */
      readonly mode: { readonly name: string; readonly unasked: boolean } | null
    }
  | { readonly type: 'account'; readonly account: Account }
