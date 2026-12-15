/**
 * How the crumbs are drawn where they stand: the head's one line of steps, or the phone drawer's
 * large rows (the machine, then the project, each its menu as a sheet; the chat being the screen
 * itself). The drawer says it around its host's places (`phone-drawer.tsx`); the host draws the
 * crumbs once for both.
 */
import { createContext, useContext } from 'react'

export const CrumbsInRows = createContext(false)

/** Whether the crumbs here are the drawer's large rows. */
export const useCrumbRows = (): boolean => useContext(CrumbsInRows)
