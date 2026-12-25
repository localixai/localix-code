/**
 * The way to put a question off while a message is written first: the composer's to give, the
 * question's head to offer (`dock/ask-frame.tsx`). None where a question has no field behind it.
 */
import { createContext, useContext } from 'react'

const AskLaterContext = createContext<(() => void) | null>(null)

export const AskLaterProvider = AskLaterContext.Provider

export const useAskLater = (): (() => void) | null => useContext(AskLaterContext)
