/**
 * What the ui knows of speaking: the languages the computer hears, as it says them, and who can
 * record here. A host whose page is given no microphone says so in its slots (`Slots.microphone`),
 * and the computer records in its place; where neither can, nothing of voice shows. Nor does it where the
 * computer hears no language and this device may bring it none, or there is none to bring: a localixd built without hearing.
 */
import type { VoiceSource, VoiceView } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { createContext, useContext, useMemo } from 'react'

import { useAgents } from '../agents-context.tsx'
import { rightsOf } from '../home/harness-acts.tsx'
import { useSlots } from '../slots.tsx'

export interface VoiceHere {
  readonly view: VoiceView
  readonly source: VoiceSource
}

const VoiceContext = createContext<VoiceHere | null>(null)

export function VoiceProvider(props: {
  readonly view: VoiceView | null
  readonly children: ReactNode
}) {
  const { view, children } = props
  const { microphone } = useSlots()
  const mayBring = useMayBring()
  const here = useMemo((): VoiceHere | null => {
    const brings = mayBring && view !== null && view.packs.length > 0
    if (view === null || (view.languages.length === 0 && !brings)) return null
    if (microphone !== 'computer') return { view, source: 'client' }
    return view.microphone ? { view, source: 'machine' } : null
  }, [view, microphone, mayBring])
  return <VoiceContext.Provider value={here}>{children}</VoiceContext.Provider>
}

/** Null where a message cannot be spoken. */
export const useVoice = (): VoiceHere | null => useContext(VoiceContext)

/** Whether this device may bring anything to the computer, and take it away. */
export const useMayBring = (): boolean => rightsOf(useAgents().denied ?? []).manage
