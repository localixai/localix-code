/**
 * A page tab's key as the agent names it: `p:` and the page's id, the one its handle in a prompt and
 * the window's listing carry.
 */

/** The keys the guide names a tab by. */
export const [ONE_TAB, OTHER_TAB] = ['p:page-1', 'p:page-3'] as const

/** Whether `word` is a tab's key, never a ref (`e12`). */
export const isTabWord = (word: string): boolean => /^p:\S+$/.test(word)
