/**
 * Which doer answers each window action. Beside a chat the person's own tabs are reachable on
 * their word (`tabs`, `group`, `ungroup`, `close` with `ids`: `groups.ts`), since the chat shares
 * the person's context. With no chat beside (the machine's browser, another program's agent) they
 * are not: the agent reaches only the tabs it opened, and every action on the person's tabs is
 * refused here, before Chrome is asked anything.
 */
import type { Done } from './interact.ts'

type Input = Readonly<Record<string, unknown>>
type Doer = (input: Input) => Promise<Done>

/** The actions on the person's own tabs, beside a chat alone. */
export const TAB_ACTIONS = ['tabs', 'group', 'ungroup'] as const

/** What reaches the person's tabs: the window's groups (`groups.ts`). */
export interface PersonalTabs {
  readonly list: () => Promise<string>
  readonly group: (input: Input) => Promise<string>
  readonly ungroup: (input: Input) => Promise<string>
  readonly close: (input: Input) => Promise<string>
}

/** Why an action on the person's tabs is refused with no chat beside. */
export const NOT_YOURS =
  "the person's own tabs are out of reach here: you act only in the tabs you opened (`list` names them), and `close` takes their keys (`tabs`)."

/** An action that answers in words alone, as a `Done`. */
const told =
  (work: (input: Input) => Promise<string>): Doer =>
  async (input) => ({ report: await work(input), state: null, missed: false })

const refused: Doer = async () => {
  throw new Error(NOT_YOURS)
}

/**
 * The doers of the page's actions (`own`, from `acts.ts`) and of the person's tabs: those of
 * `personal` beside a chat, a refusal with none (`null`).
 */
export function doersOf<A extends string>(
  own: Readonly<Record<A | 'close', Doer>>,
  personal: PersonalTabs | null,
): Readonly<Record<A | 'close' | (typeof TAB_ACTIONS)[number], Doer>> {
  // `ids` are the person's tabs, as `tabs` lists them; without, the agent's own by key.
  const close: Doer = (input) =>
    input['ids'] === undefined
      ? own.close(input)
      : personal === null
        ? refused(input)
        : told((i) => personal.close(i))(input)
  return {
    ...own,
    close,
    tabs: personal === null ? refused : told(() => personal.list()),
    group: personal === null ? refused : told((input) => personal.group(input)),
    ungroup: personal === null ? refused : told((input) => personal.ungroup(input)),
  }
}
