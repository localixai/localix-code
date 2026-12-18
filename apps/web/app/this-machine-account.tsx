/**
 * The app's own localixd (`this-machine`, This Mac's now) signed in to another account than the app (TERM-122,
 * `src/host/this-machine-account.ts`): the window's one dialog says whose each is and offers to switch
 * localixd to the app's account, signing it out and in again in the person's browser; Keep leaves
 * it as it is for this run. Nothing switches unasked.
 */
import { Dialog } from '@localix-code/ui'
import { useState, useSyncExternalStore } from 'react'

import type { DaemonFollow } from '../src/host/this-machine-account.ts'
import { followDaemonAccount } from '../src/host/this-machine-account.ts'

/** The other account the daemon is signed in to, as the dialog reads it. */
export interface OtherAccount {
  readonly now: () => string | null
  /** Signs localixd out and in again in the person's browser, its page opened there. */
  readonly switch: () => void
  readonly subscribe: (heard: () => void) => () => void
  readonly stop: () => void
}

/** Follows the daemon's account for the window: its sign-in begun when signed out as the person signs
 *  the app in, and the other
 *  account it is signed in to, for the dialog. */
export function daemonFollower(follow: Omit<DaemonFollow, 'other'>): OtherAccount {
  const heard = new Set<() => void>()
  let other: string | null = null
  const follower = followDaemonAccount({
    ...follow,
    other: (now) => {
      if (now === other) return
      other = now
      for (const listener of heard) listener()
    },
  })
  return {
    now: () => other,
    switch: follower.switch,
    stop: follower.stop,
    subscribe: (listener) => {
      heard.add(listener)
      return () => heard.delete(listener)
    },
  }
}

export function OtherAccountAsk(props: { readonly other: OtherAccount; readonly page: string }) {
  const daemon = useSyncExternalStore(props.other.subscribe, props.other.now)
  const [kept, setKept] = useState<string | null>(null)
  if (daemon === null || daemon === kept) return null
  return (
    <Dialog
      open
      tone="neutral"
      icon="person"
      title="Switch This Mac's localixd?"
      detail={`localixd on this Mac is signed in as ${daemon}; this app as ${props.page}. Switch localixd to ${props.page}? Its chats stay on this Mac.`}
      yes="Switch"
      no="Keep"
      onYes={() => {
        props.other.switch()
        setKept(daemon)
      }}
      onClose={() => setKept(daemon)}
    />
  )
}
