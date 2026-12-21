/**
 * The phone app's window with no machine, after Skip (`first-run.ts`, `none`): the window every
 * host shows with none (`no-machine.tsx`), its new chat the first screen's ways in its place
 * (this phone's server, how a computer joins the account), each opening Add Computer's sheet on
 * its page over the window, never a screen in the window's place; Add
 * Machine in the machine's menu and Machines opens the sheet a machine's window adds one in.
 */
import { FirstScreen } from '@localix-code/ui'
import type { AppSettings } from '@localix-code/ui'

import type { Reaches } from './phone-reach.ts'
import { onThisPhone, useSheets } from './phone-sheets.tsx'
import type { noneParts } from './no-machine.tsx'
import { NoMachine } from './no-machine.tsx'

export function PhoneNoMachine(props: {
  readonly reaches: Reaches
  readonly parts: ReturnType<typeof noneParts>
  readonly app: AppSettings
}) {
  const { reaches } = props
  const sheets = useSheets(reaches, null)
  return (
    <NoMachine
      parts={props.parts}
      // The ways open the sheet that adds a machine, on the chosen place, over the window.
      ways={<FirstScreen first="start" phone={onThisPhone(reaches, null)} open={sheets.add} />}
      add={sheets.add}
      over={sheets.sheets}
      app={props.app}
    />
  )
}
