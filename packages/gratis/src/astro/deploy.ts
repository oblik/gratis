import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

import { JSDOM } from 'jsdom'

import { AUTH, CONTENT, parseContentKey, UPLOADS } from '../core/bucket.ts'
import { planCatchUp, type Change } from '../core/plan.ts'
import { commit } from '../core/save.ts'
import { equal } from '../core/schema.ts'
import { loadSite, readContent } from '../core/site.ts'
import { ConflictError, createCache, type Storage } from '../core/storage.ts'
import { contentType, folderBackend } from '../emulator/index.ts'

async function* files(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* files(path)
    else yield path
  }
}

/**
 * Seeded on the first deploy and never replaced after: editors own them once
 * the site is live. An upload's name is unique, so seeding one that exists
 * changes nothing anyway.
 */
const SEEDED = [CONTENT, UPLOADS]
/** Never uploaded: editors create them. */
const SKIPPED = [AUTH]
/** Content-hashed, so cacheable forever. */
const IMMUTABLE = ['_astro/', 'admin/assets/', UPLOADS]
const under = (key: string, prefixes: string[]) =>
  prefixes.some((prefix) => key.startsWith(prefix))

/** Returns how many files were written. */
export async function upload(storage: Storage, dist: string) {
  let uploaded = 0
  for await (const path of files(dist)) {
    const key = relative(dist, path).split('\\').join('/')
    if (under(key, SKIPPED)) continue
    const seeded = under(key, SEEDED)
    await storage
      .put(key, await readFile(path), {
        type: contentType(key),
        cacheControl: under(key, IMMUTABLE)
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
        ifNoneMatch: seeded ? '*' : undefined,
      })
      .then(
        () => uploaded++,
        (error) => {
          if (!(seeded && error instanceof ConflictError)) throw error
        },
      )
  }
  return uploaded
}

/**
 * Renders what editors changed in the bucket while the build ran: the upload
 * replaced the pages they rendered with the build's, and routes.json with one
 * that lacks the entries they added. Returns the pages rendered.
 */
export async function catchUp(storage: Storage, dist: string) {
  const site = await loadSite(createCache(storage), new JSDOM('').window)
  const built: Record<string, Record<string, unknown>> = {}
  const files = folderBackend(dist)
  for (const key of await files.list(CONTENT))
    built[parseContentKey(key)!] = JSON.parse(
      new TextDecoder().decode((await files.read(key))!),
    )
  const live = await readContent(site)
  // A single missing from the bucket reads as empty, so it isn't a change.
  for (const [name, { single }] of Object.entries(site.schema.collections))
    if (single && !Object.keys(live[name] ?? {}).length) delete live[name]
  const changes: Change[] = [
    ...new Set([...Object.keys(built), ...Object.keys(live)]),
  ]
    .filter((key) => !equal(built[key], live[key]))
    .map((key) => ({ key, before: built[key], after: live[key] }))
  if (!changes.length) return []
  return commit(site, planCatchUp(site, changes))
}
