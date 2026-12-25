/**
 * The pages a chat's agent acts in (TERM-136): the page documents of that chat's work session,
 * under their keys (`p:<id>`, the ones a page's handle names). A page the agent opens is a new page
 * document of that session, in front of its tabs there, started by the address it loads
 * (`window-hands.ts`), so it loads and runs
 * whether the person looks at that chat or not; it never takes the person's focus, and no other
 * session changes. A call with no tab acts in the page last used. Closing one closes its document,
 * and the window's keeper ends the page with it.
 */
import type { KeyedTab } from '@localix-code/hands'
import type { WindowTab } from '@localix-code/runtime'
import type { DocsStore, WebPages } from '@localix-code/ui'
import { closed, docKey, newPageId, opened, pageAt, pageOf } from '@localix-code/ui'

import { hostOf, stateNow } from '../page-reader.ts'

/** A page as the hands act in it: its key and the window's id of it. */
export interface PageTab extends KeyedTab {
  readonly id: string
}

/** Where a new page starts, until the agent's address loads. */
const BLANK = 'about:blank'

const tabOf = (id: string): PageTab => ({ key: `p:${id}`, id })

export class PageTabs {
  private last: string | null = null

  constructor(
    private readonly chat: string,
    private readonly docs: DocsStore,
    private readonly pages: WebPages,
  ) {}

  /** The ids of the chat's pages, in their tabs' order. */
  private ids(): string[] {
    return this.docs.get(this.chat).docs.flatMap((doc) => {
      const page = pageOf(doc)
      return page === null ? [] : [page.id]
    })
  }

  /** Whether `key` is one of the chat's pages; with none, whether a page was used last. */
  owns(key: string | null): boolean {
    if (key !== null) return key.startsWith('p:')
    return this.last !== null && this.ids().includes(this.last)
  }

  /** The page `key` names; none, the page last used. */
  get(key: unknown): PageTab {
    const wanted = typeof key === 'string' && key.trim() !== '' ? key.trim() : null
    const ids = this.ids()
    if (wanted === null) {
      if (this.last === null || !ids.includes(this.last))
        throw new Error('there is no page open yet: `open` one with its `url`')
      return tabOf(this.last)
    }
    const id = ids.find((one) => tabOf(one).key === wanted)
    if (id === undefined) {
      const known = ids.map((one) => tabOf(one).key).join(', ')
      throw new Error(
        `there is no page \`${wanted}\` beside this chat${known === '' ? '' : `: the pages are ${known}`}`,
      )
    }
    this.last = id
    return tabOf(id)
  }

  /** The page an `open` loads in: the one named, else a new page of the chat's. */
  async forOpen(
    key: unknown,
    _beside?: boolean,
    initialUrl?: string,
  ): Promise<{ tab: PageTab; made: null }> {
    if (typeof key === 'string' && key.trim() !== '') return { tab: this.get(key), made: null }
    const id = newPageId()
    this.docs.change(this.chat, (now) =>
      opened(now, { kind: 'page', id, url: initialUrl ?? BLANK }),
    )
    this.last = id
    return { tab: tabOf(id), made: null }
  }

  /** The tab of an address a page of the chat asked a window for: the one that shows it already,
   *  else a new one, in front of the chat's tabs. A call with no tab still acts in the page last
   *  used. */
  asked(url: string): PageTab {
    const known = pageAt(this.docs.get(this.chat), url)
    const id = (known === null ? null : pageOf(known)?.id) ?? newPageId()
    this.docs.change(this.chat, (now) => opened(now, known ?? { kind: 'page', id, url }))
    return tabOf(id)
  }

  /** Closes the chat's pages `keys`: the keys closed. */
  async close(keys: readonly string[]): Promise<string[]> {
    const tabs = keys.map((key) => this.get(key))
    for (const tab of tabs) this.docs.change(this.chat, (now) => closed(now, tab.key))
    if (tabs.some((tab) => tab.id === this.last)) this.last = null
    return tabs.map((tab) => tab.key)
  }

  /** The chat's pages as the window's listing says them. */
  list(): WindowTab[] {
    const now = this.docs.get(this.chat)
    return now.docs.flatMap((doc) => {
      const page = pageOf(doc)
      if (page === null) return []
      const state = stateNow(this.pages, page.id)
      const url = state?.url ?? page.url
      const title = state?.title.trim() || 'Untitled'
      return [
        {
          key: docKey(doc),
          kind: 'browser, internal',
          shown: now.front === docKey(doc),
          detail: `${title} — ${hostOf(url)}`,
        },
      ]
    })
  }
}
