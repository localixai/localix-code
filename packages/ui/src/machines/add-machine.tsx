/**
 * Add Another Computer, from any window (TERM-122, TERM-123). Where a machine of the account is in
 * use and the window hears its account, the flow a person watches (`JoinWatch`): the line to run
 * with the key the machine made, then each thing heard of the new computer, ending on it joined
 * and the way to open it. Where none is (a browser with no machine yet), nothing of the new
 * computer can be heard: the dialog is a story (the app's picture in motion) with the line to run
 * (`JoinLine`) and Done.
 */
import type { LocalixAccountView } from '@localix-code/contracts'

import { Button } from '../controls/button.tsx'
import { Dialog } from '../controls/dialog.tsx'
import { FlowDialog } from '../controls/flow-dialog.tsx'
import { JoinLine } from '../first-run/computer-setup.tsx'
import type { UiHost } from '../host.tsx'
import { ProductPicture } from '../welcome/pictures.tsx'
import { JoinWatch } from './join-watch.tsx'
import type { MachinesSlot } from './machine-list.ts'

export function AddMachine(props: {
  readonly open: boolean
  readonly close: () => void
  /** Makes a key one machine joins the account with, on the machine in use; none where no
   *  machine of the account is in use. */
  readonly enrollKey?: () => Promise<string>
  /** The account as the machine in use tells it, live, with the way to answer through that
   *  machine (the new computer's code typed, a join denied): the flow hears the new computer by
   *  it. Given together, since the flow stands over the window, outside the workspace's scope,
   *  where no host is around it to ask. */
  readonly heard?: { readonly account: LocalixAccountView; readonly post: UiHost['post'] }
  /** The window's machines: where the new one shows online, and is opened from. */
  readonly machines?: MachinesSlot
  /** This device may run the agents itself instead (a phone's own server); none elsewhere. */
  readonly here?: () => void
}) {
  const { heard, machines, enrollKey, here } = props
  const instead = here ? (
    <Button
      look="quiet"
      block
      onClick={() => {
        props.close()
        here()
      }}
    >
      Set Up on This Phone Instead
    </Button>
  ) : null
  if (heard !== undefined)
    return (
      <FlowDialog open={props.open} close={props.close} label="Add Another Computer">
        <JoinWatch
          account={heard.account}
          post={heard.post}
          close={props.close}
          {...(machines ? { machines } : {})}
          {...(enrollKey ? { enrollKey } : {})}
        />
        {instead}
      </FlowDialog>
    )
  return (
    <Dialog
      open={props.open}
      tone="neutral"
      icon="plus"
      title="Add Another Computer"
      detail="Run this in a terminal on that computer. It installs localixd and joins your account, and the computer shows here."
      yes="Done"
      solo
      picture={<ProductPicture product="desktop" size="hero" live />}
      onYes={props.close}
      onClose={props.close}
      body={
        props.open ? (
          <>
            <JoinLine bare {...(props.enrollKey ? { enrollKey: props.enrollKey } : {})} />
            {instead}
          </>
        ) : null
      }
    />
  )
}
