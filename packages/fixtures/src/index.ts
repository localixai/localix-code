/**
 * Made-up, typed data of the shared ui's states (TERM-119, docs/client-architecture.md): view
 * states, sessions, transcripts, options and the stories that play them (`playKeys` types a
 * story's keys into its page), built by small helpers so each reads as what it shows. For
 * development and tests only: the catalogue (`apps/catalog`),
 * the editor's dev page and the tests take it; no product code does (the layer map and the import
 * check refuse it).
 */
export { FAKE_ICONS } from './fake-icons.ts'
export { planLimits } from './fake-usage.ts'
export { mentionsFor } from './fake-mentions.ts'
export { promptPartsOf } from './fake-parts.ts'
export { CWD, iid, listState, session, text } from './fixtures.ts'
export { harnessOf } from './models.ts'
export { HEARD, JOIN_ACCOUNTS, JOIN_HERE, JOIN_LISTS } from './join-story.ts'
export type { Heard } from './join-story.ts'
export { OWN_ACCOUNTS } from './own-accounts.ts'
export { SHOP_CART, SHOP_CHANGES } from './shop-stories.ts'
export { signing } from './sign-in-stories.ts'
export { PHONE_MOMENTS, PHONE_OFFERED, phoneServersOf } from './phone-setup.ts'
export type { PhoneMoment } from './phone-setup.ts'
export { playKeys } from './play-keys.ts'
export { optionsFor } from './real-options.ts'
export { turn } from './scenes.ts'
export { STORY_NAMES, story } from './stories.ts'
export { TERMINAL_STATE_NAMES, terminalIn } from './terminal-states.ts'
export type { Beat } from './story-types.ts'
