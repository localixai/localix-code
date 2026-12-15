/**
 * What the window's tabs are called beside their kind's own words (`labelOf`): a terminal by what
 * runs in it, as the app's are, not by its shell's title; a web page by its title once it comes.
 * The tab row, Tab History and the phone's sheet read the same names.
 */
import { terminalNames } from '@localix-code/view'
import { useMemo } from 'react'

import { usePageTitles } from '../web/page-keeper.tsx'

type Listed = readonly { readonly id: string; readonly program: string | null }[] | null

/** The names of the tabs by their terminal's or page's id. */
export function useTabNames(terminals: Listed): ReadonlyMap<string, string> {
  const titles = usePageTitles()
  return useMemo(
    () =>
      titles.size === 0
        ? terminalNames(terminals ?? [])
        : new Map([...terminalNames(terminals ?? []), ...titles]),
    [terminals, titles],
  )
}
