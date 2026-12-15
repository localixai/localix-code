/**
 * The in-app browser the host gives the ui (`web-pages.ts`): none where the platform has no page of
 * its own to show (a browser page, the editor), and then a link opens outside and no page is a
 * document.
 */
import { createContext, useContext } from 'react'

import type { WebPages } from './web-pages.ts'

export const WebPagesContext = createContext<WebPages | null>(null)

/** The host's in-app browser, or null where it has none. */
export const useWebPages = (): WebPages | null => useContext(WebPagesContext)
