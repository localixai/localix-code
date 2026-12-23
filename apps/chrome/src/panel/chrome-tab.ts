/**
 * The Chrome tab a page's target names, when it names one: a page of the window (`internal`) is
 * not a tab of this browser.
 */
import type { PageTarget } from '@localix-code/contracts'

const TABS: {
  readonly [K in PageTarget['kind']]: (target: Extract<PageTarget, { kind: K }>) => number | null
} = {
  internal: () => null,
  chrome: (target) => target.tab,
}

export const chromeTab = (target: PageTarget | null): number | null =>
  target === null ? null : (TABS[target.kind] as (target: PageTarget) => number | null)(target)
