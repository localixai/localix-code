/**
 * Who is signed in, as the issuer's UserInfo says it (localix-platform `docs/CONTRACT.md`,
 * "UserInfo"): the name, the verified email, the username and the picture, each only where the
 * account has it, parsed at the edge. It is asked once, at the sign-in, with the token the code
 * was exchanged for (the issuer's own, the one UserInfo takes; the relay's is not), and kept for
 * the tab beside the session, so the side names the person at once on a reload. Nothing here is a
 * secret.
 */
import type { Fetch } from './account-config.ts'

export interface Profile {
  readonly name: string | null
  readonly email: string | null
  readonly login: string | null
  readonly picture: string | null
}

/** A field of the answer as text, or null when it is not one. */
const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' && value.length <= 512 ? value.trim() : null

/** A profile from fields that are each a string or absent; null when the value is not one. */
function profileOf(value: unknown): Profile | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const fields = value as Record<string, unknown>
  const picture = textOf(fields['picture'])
  return {
    name: textOf(fields['name']),
    // An unverified email is no email (CONTRACT.md section 3).
    email: fields['email_verified'] === true ? textOf(fields['email']) : null,
    login: textOf(fields['preferred_username'] ?? fields['login']),
    picture: picture?.startsWith('https://') === true ? picture : null,
  }
}

/** The profile in a kept or answered text, or null. */
function readProfile(text: string | null): Profile | null {
  if (text === null) return null
  try {
    return profileOf(JSON.parse(text) as unknown)
  } catch {
    return null
  }
}

const field = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** A profile as this page kept it (`JSON.stringify` of one); null when none or not one. */
export function keptOf(text: string | null): Profile | null {
  if (text === null) return null
  try {
    const kept = JSON.parse(text) as Partial<Record<keyof Profile, unknown>> | null
    if (typeof kept !== 'object' || kept === null) return null
    return {
      name: field(kept.name),
      email: field(kept.email),
      login: field(kept.login),
      picture: field(kept.picture),
    }
  } catch {
    return null
  }
}

/** Asks `issuer`'s UserInfo with `access`; null when it refuses or cannot be reached. */
export async function askProfile(
  fetcher: Fetch,
  issuer: string,
  access: string,
): Promise<Profile | null> {
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(10_000)
        : undefined
    const answer = await fetcher(`${issuer}/oauth/userinfo`, {
      headers: { authorization: `Bearer ${access}` },
      ...(signal === undefined ? {} : { signal }),
    })
    return answer.ok ? readProfile(await answer.text()) : null
  } catch {
    return null
  }
}
