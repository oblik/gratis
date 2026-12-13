// The editor's session: the decrypted keys in sessionStorage, and the site
// loaded with them.

import {
  decryptCredentials,
  encryptCredentials,
  type AuthBlob,
} from '../core/auth.ts'
import { AUTH } from '../core/bucket.ts'
import { renderPending } from '../core/save.ts'
import { loadSite, type Site } from '../core/site.ts'
import {
  createCache,
  createStorage,
  type Credentials,
} from '../core/storage.ts'

const SESSION_KEY = 'gratis.session'

/** The decrypted keys, where they're for, and whose they are. */
type Session = Credentials & { username?: string }

export class LoginError extends Error {}

export interface Opened {
  site: Site
  /** Pages of an interrupted save that opening the site finished rendering. */
  finished: string[]
}

let opened: Promise<Opened> | null = null

/**
 * In `astro dev` the page says storage is the local emulator on this origin,
 * which needs no login.
 */
export const isLocal = () =>
  document.querySelector('meta[name="gratis-storage"][content="local"]') != null

function session(): Session | null {
  if (isLocal())
    return {
      endpoint: location.origin,
      region: 'local',
      accessKeyId: 'local',
      secretAccessKey: 'local',
    }
  const saved = sessionStorage.getItem(SESSION_KEY)
  return saved ? JSON.parse(saved) : null
}

export const hasSession = () => session() != null

/**
 * Loads the site once per session, finishing any interrupted save. Null when
 * logged out.
 */
export function openSite(): Promise<Opened> | null {
  const current = session()
  if (!current) return null
  opened ??= (async () => {
    const site = await loadSite(createCache(createStorage(current)), {
      DOMParser,
    })
    return { site, finished: await renderPending(site) }
  })()
  opened.catch(() => (opened = null))
  return opened
}

export async function logIn(username: string, password: string) {
  const res = await fetch(
    `/_gratis/auth/${encodeURIComponent(username)}.json`,
    { cache: 'no-store' },
  )
  if (!res.ok) throw new LoginError('Wrong username or password.')
  const blob: AuthBlob = await res.json()
  let keys
  try {
    keys = await decryptCredentials(blob, password)
  } catch {
    throw new LoginError('Wrong username or password.')
  }
  sessionStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ ...blob.storage, ...keys, username } satisfies Session),
  )
}

/**
 * A login link `/admin/#login=<username>:<password>`, for a password manager to
 * keep. The fragment never reaches a server, and it's removed from the address
 * bar and history as soon as it's read.
 */
export async function logInFromLink() {
  const match = location.hash.match(/^#login=([^:]*):(.*)$/)
  if (!match) return
  history.replaceState(null, '', location.pathname + location.search)
  try {
    await logIn(decodeURIComponent(match[1]), decodeURIComponent(match[2]))
  } catch {
    // The login form says what went wrong once the editor tries again.
  }
}

export const loginLink = (username: string, password: string) =>
  `${location.origin}${location.pathname}#login=${encodeURIComponent(username)}:${encodeURIComponent(password)}`

export const currentUsername = () => session()?.username

/**
 * Re-encrypts the editor's keys under a new password and replaces their blob,
 * which the old password then no longer opens.
 */
export async function changePassword(password: string) {
  const current = session()
  const { site } = await openSite()!
  if (!current?.username) throw new Error('Log in again first.')
  const { endpoint, region, accessKeyId, secretAccessKey } = current
  const blob = await encryptCredentials(
    { accessKeyId, secretAccessKey },
    password,
    { endpoint, region },
  )
  await site.objects.put(
    `${AUTH}${current.username}.json`,
    JSON.stringify(blob, null, 2) + '\n',
    { type: 'application/json' },
  )
}

export function logOut() {
  sessionStorage.removeItem(SESSION_KEY)
  opened = null
}
