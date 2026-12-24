/** The key a new computer joins the account with, made on the machine in use (`AddMachine`): one
 *  machine, one hour. */
import type { Request } from '@localix-code/runtime'

export const enrollKeyOf = (request: Request) => (): Promise<string> =>
  request('_ai.localix/trust/enrollKey', { label: 'Added from Localix Code' }).then(
    (made) => (made as { readonly key: string }).key,
  )
