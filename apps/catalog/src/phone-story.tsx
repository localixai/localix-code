/**
 * The phone's first server set up, as the product draws it (`FirstInstall`), on servers told here
 * as the phone's shell tells them: its install plan in its own words (`plan.rs`), each step's share
 * and what it does now. `?control=phone-install` starts at the first step with a bar of the
 * events to move it on (a report, a stop, the server running); `&at=<step>|stopped|ready` draws
 * one state alone, for the geometry checks.
 */
import {
  nextReport,
  PHONE_READY,
  PHONE_START,
  phoneAtOf,
  phoneServersAt,
  type PhoneAt,
} from '@localix-code/fixtures'
import { Button, FirstPage } from '@localix-code/ui'
import { FirstInstall } from '@localix-code/ui/catalog'
import { useMemo, useState } from 'react'

export function PhoneInstall() {
  const fixed = phoneAtOf(new URLSearchParams(location.search).get('at'))
  const [at, setAt] = useState<PhoneAt>(fixed ?? PHONE_START)
  const [run, setRun] = useState(0)
  const servers = useMemo(() => phoneServersAt(at), [at])
  const again = () => {
    setAt(PHONE_START)
    setRun(run + 1)
  }
  return (
    <div className="lx-ground catalog-phone">
      <FirstPage>
        <FirstInstall
          key={run}
          servers={servers}
          id="s1"
          ready={fixed === null ? again : () => undefined}
        />
      </FirstPage>
      {fixed === null ? (
        <div className="catalog-events">
          <Button small onClick={() => setAt(nextReport(at))}>
            It reports
          </Button>
          <Button small onClick={() => setAt({ ...at, stopped: true })}>
            It stops here
          </Button>
          <Button small onClick={() => setAt(PHONE_READY)}>
            It runs
          </Button>
          <Button small onClick={again}>
            Again
          </Button>
        </div>
      ) : null}
    </div>
  )
}
