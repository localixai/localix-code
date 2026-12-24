/**
 * The chat's open tabs as a phone's page has them at hand (TERM-172): how many there are, and the
 * way to their list in the drawer. Null where the tabs stand in a row of their own.
 */
import { createContext, useContext } from 'react'

export interface PhoneTabs {
  readonly count: number
  /** Puts the sheet by and opens the drawer on its tabs. */
  readonly show: () => void
  /** Puts the sheet by, to the chat. */
  readonly chat: () => void
}

export const PhoneTabsContext = createContext<PhoneTabs | null>(null)

export const usePhoneTabs = (): PhoneTabs | null => useContext(PhoneTabsContext)
