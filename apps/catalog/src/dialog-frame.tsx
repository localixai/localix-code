/**
 * The ui's one dialog alone (`?dialog=<kind>`, TERM-123), open over a quiet frame as a window
 * shows it: a question that cannot be undone, one that takes a name, one that takes a code, a
 * device asking the machine's owner for a terminal (`access`), a link's ask where the window shows
 * pages (`link`) and where it does not or for mail (`link-outside`), and the stories: Add Machine
 * (`add`, with no machine in use to hear the new one), Add Another Computer as a machine of the
 * account hears it (`add-watch`, `add-code`: `join-story.tsx`) and a terminal that is off
 * (`shell-off`), and a phone's servers' sheets (`add-server`, `server`: `servers-story.tsx`).
 * Presses go nowhere; it stays open.
 */
import type { DialogProps, UiHost } from '@localix-code/ui'
import { AccessAsks, AddMachine, Dialog, HostProvider } from '@localix-code/ui'
import { ShellOff } from '@localix-code/ui/catalog'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { JoinStory } from './join-story.tsx'
import { LinkStory } from './link-story.tsx'
import { AddComputerSignedOutStory, AddServerStory, ServerStory } from './servers-story.tsx'

const none = () => undefined
const LINK =
  'https://github.com/acme/console/pull/482/files#diff-6b1f0c2a9e1d4f8b0a7e3c5d9f2b4a6c8e0d1f3aR118'

const KINDS: Readonly<Record<string, Omit<DialogProps, 'open' | 'onYes' | 'onClose'>>> = {
  remove: {
    tone: 'danger',
    icon: 'trash',
    title: 'Remove this server?',
    detail: 'Its Ubuntu, its agents and their sign-ins go with it.',
    yes: 'Remove',
  },
  rename: {
    tone: 'neutral',
    icon: 'edit',
    title: 'Rename Machine',
    detail: 'The name every device of your account shows for it.',
    yes: 'Save',
    field: { label: 'Name', value: 'okak’s MacBook Pro' },
  },
  allow: {
    tone: 'neutral',
    icon: 'shield',
    title: 'Allow Chrome on a Mac?',
    detail: 'Type the code it shows. It can then reach your machines.',
    yes: 'Allow',
    field: { label: 'Code', value: '', code: 6 },
  },
}

const ASKED = {
  read: false,
  devices: [],
  asks: [{ id: '1', device: 'Chrome on Mac', capability: 'terminals.shell', folder: '/w/alpha' }],
}

/** The frames drawn by a component of their own rather than a dialog's words alone. */
const OWN: Readonly<Record<string, () => ReactNode>> = {
  access: () => (
    <HostProvider value={{ post: none } as unknown as UiHost}>
      <AccessAsks devices={ASKED} machine="okak’s MacBook Pro" />
    </HostProvider>
  ),
  add: () => <AddMachine open close={none} />,
  'add-watch': () => <JoinStory keyless={false} />,
  'add-code': () => <JoinStory keyless />,
  'shell-off': () => <ShellOff device="4c769ca19f77" machine="okak’s MacBook Pro" close={none} />,
  link: () => <LinkStory url={LINK} inside />,
  'link-outside': () => <LinkStory url="mailto:dana@acme.dev" inside={false} />,
  'add-server': () => <AddServerStory />,
  'add-computer-out': () => <AddComputerSignedOutStory />,
  server: () => <ServerStory />,
}

export function drawDialog(root: HTMLElement, kind: string): void {
  root.className = 'lx-ground lx-viewport'
  const props = KINDS[kind]
  const own = OWN[kind]
  createRoot(root).render(
    props ? (
      <Dialog {...props} open onYes={none} onClose={none} />
    ) : (
      (own?.() ?? <p>No dialog {kind}.</p>)
    ),
  )
}
