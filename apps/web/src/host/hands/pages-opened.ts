/**
 * The pages an agent's call had opened by the pages it acted in: each address a page asked a window
 * for becomes a tab of the call's chat, started at once and its first load followed, and is handed
 * out once, with the page that asked, for the answer of the act that opened it.
 */
import type { WebPages } from '@localix-code/ui'

import { stateNow } from '../page-reader.ts'
import { followLoad } from './page-load.ts'
import type { PageTab, PageTabs } from './page-tabs.ts'

export class PagesOpened {
  private readonly made = new Map<string, readonly PageTab[]>()
  /** The first load of each new page, by the page's id: over when it ended, however it did. */
  private readonly loads = new Map<string, Promise<unknown>>()

  constructor(
    private readonly tabs: PageTabs,
    private readonly pages: WebPages,
    private readonly stop: AbortSignal,
  ) {}

  /** Page `by` asked a window for `url`. */
  take(by: PageTab, url: string): void {
    const tab = this.tabs.asked(url)
    // Its own address again: the page stays where it is, and nothing was opened.
    if (tab.id === by.id) return
    if (stateNow(this.pages, tab.id) === null) this.pages.open(tab.id, url)
    // Followed from before its first commit: a load is told from the next by the epoch it began at.
    if (stateNow(this.pages, tab.id)?.epoch === null && !this.stop.aborted)
      this.loads.set(
        tab.id,
        followLoad(this.pages, tab.id, () => undefined, { stop: this.stop }).catch(() => null),
      )
    const before = (this.made.get(by.id) ?? []).filter(({ id }) => id !== tab.id)
    this.made.set(by.id, [...before, tab])
  }

  /** The pages page `by` opened since it was last asked. */
  by(by: PageTab): readonly PageTab[] {
    const made = this.made.get(by.id) ?? []
    this.made.delete(by.id)
    return made
  }

  /** Until `tab` has something to show: its first load ended, or the bound of the follow. */
  async come(tab: PageTab): Promise<void> {
    await this.loads.get(tab.id)
  }
}
