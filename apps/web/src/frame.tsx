/**
 * The page's frame, as the account cabinet's: the head (the lab's mark, the product, then the
 * crumbs of where the person is: server, project, chat), the rail, and one panel with its rounded corner.
 */
import type { ReactNode } from 'react'

import type { Section } from './rail.tsx'
import { Rail } from './rail.tsx'

function Head(props: { readonly crumbs: ReactNode }) {
  return (
    <header className="flex h-9 shrink-0 items-center gap-2 px-3 text-sm">
      <picture className="contents">
        <source srcSet="./logo-light.svg" media="(prefers-color-scheme: light)" />
        <img src="./logo.svg" alt="" className="size-5" />
      </picture>
      <span className="hidden shrink-0 font-medium sm:inline">Localix Code</span>
      <span aria-hidden="true" className="hidden text-muted-foreground/50 sm:inline">
        /
      </span>
      {props.crumbs}
    </header>
  )
}

export function Frame(props: {
  /** Where the person stands: the server, the project, the chat (the ui's `Crumbs`). */
  readonly crumbs: ReactNode
  readonly section: Section
  readonly go: (section: Section) => void
  /** The workspace's side is open over its panes (the rail's workspace button opened it). */
  readonly sideOpen: boolean
  readonly connected: string
  readonly canWork: boolean
  readonly children: ReactNode
}) {
  return (
    <div className="lx-ground flex h-dvh flex-col bg-sidebar">
      <Head crumbs={props.crumbs} />
      <div className="flex min-h-0 flex-1">
        <Rail
          section={props.section}
          go={props.go}
          sideOpen={props.sideOpen}
          connected={props.connected}
          canWork={props.canWork}
        />
        <main className="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-tl-[20px] border-t border-l border-border bg-background">
          {props.children}
        </main>
      </div>
    </div>
  )
}
