/**
 * The agent's hands in a browser, with no platform: the in-page probe (`probe/`, bundled by each
 * host and put into its pages), the outline with refs and the page's epochs (`reading.ts`,
 * `probe-replies.ts`), `interact` over a host's page (`PagePort`), the window tool's actions over a
 * host's tabs, pages and pictures (`HandsPorts`, `acts.ts`), steps, changes since the last whole
 * read, the tool's fields, its guide and its short words. A host gives the ports: Chrome's
 * extension now, an in-app browser on the Mac and Android next.
 */
export type { HandAction, HandsPorts, Shot } from './acts.ts'
export { HandActs } from './acts.ts'
export type { PersonalTabs } from './dispatch.ts'
export { doersOf, NOT_YOURS, TAB_ACTIONS } from './dispatch.ts'
export { BROWSER_FIELDS } from './fields.ts'
export type { GroupInfo, TabInfo, WindowTabsPort } from './groups.ts'
export { WindowGroups } from './groups.ts'
export { description, guide } from './guide.ts'
export type { Done, PagePort, Picture, Snapshot } from './interact.ts'
export { runInteract } from './interact.ts'
export {
  readEpoch,
  readNavigating,
  readPageText,
  readPressed,
  readRect,
  readSnapshot,
} from './probe-replies.ts'
export type { Notice, PageText, PageView } from './reading.ts'
export type { HandTab, Made, Place, Shows, TabsChrome } from './tabs.ts'
export { HandTabs } from './tabs.ts'
