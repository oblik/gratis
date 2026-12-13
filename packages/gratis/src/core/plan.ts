import {
  contentKey,
  entryKey,
  isEntryId,
  json,
  parseKey,
  type EntryKey,
  type ObjectKey,
  type PagePath,
} from './bucket.ts'
import {
  affectedBy,
  dependents,
  entryPages,
  ownPages,
  type Routes,
} from './routes.ts'
import { changedFields, type Fields, type Schema } from './schema.ts'

/** The part of a loaded site a plan reads. */
export interface SiteState {
  schema: Schema
  routes: Routes
  /** The ids of every collection that isn't a single. */
  entries: Record<string, string[]>
}

/** The write an edit stands or falls on: an entry's content file. */
export type Write =
  | { key: ObjectKey; put: string; ifMatch?: string; ifNoneMatch?: '*' }
  | { key: ObjectKey; delete: true }

export interface Edit {
  /** Nothing below happens unless it succeeds. */
  write?: Write
  /** Routes.json's pages after the edit, when it adds or removes any. */
  pages?: Routes['pages']
  /** The entry ids after the edit, when it adds or removes any. */
  entries?: Record<string, string[]>
  /** Objects deleted after the write: the pages of a deleted entry. */
  remove: ObjectKey[]
  /** Pages rendered after the write, in this order. */
  render: PagePath[]
}

export function planSave(
  site: SiteState,
  key: string,
  { before, after, etag }: { before: Fields; after: Fields; etag?: string },
): Edit {
  return {
    write: { key: contentKey(key), put: json(after), ifMatch: etag },
    remove: [],
    render: dependents(site.routes, key, changedFields(before, after)),
  }
}

export function planCreate(
  site: SiteState,
  collection: string,
  id: string,
  fields: Fields,
): Edit {
  if (!isEntryId(id))
    throw new Error(
      `"${id}" isn't a valid id: use lowercase letters, digits and dashes`,
    )
  const key = entryKey(collection, id)
  const added = entryPages(
    site.schema.bindings,
    collection,
    id,
    site.schema.i18n,
  )
  const pages = { ...site.routes.pages, ...added }
  return {
    write: { key: contentKey(key), put: json(fields), ifNoneMatch: '*' },
    pages,
    entries: {
      ...site.entries,
      [collection]: [...site.entries[collection], id].sort(),
    },
    remove: [],
    render: [
      ...new Set([
        ...Object.keys(added),
        ...dependents({ ...site.routes, pages }, key),
      ]),
    ],
  }
}

export function planDelete(site: SiteState, key: string): Edit {
  const { collection, id } = parseKey(key)
  const { own, others } = affectedBy(site.routes, key)
  const pages = { ...site.routes.pages }
  for (const path of own) delete pages[path]
  return {
    write: { key: contentKey(key), delete: true },
    pages,
    entries: {
      ...site.entries,
      [collection]: site.entries[collection].filter((other) => other !== id),
    },
    remove: own.map((path) => site.routes.pages[path].file),
    render: others,
  }
}

/** An entry before and after changes made elsewhere; undefined is none. */
export interface Change {
  key: EntryKey
  before?: Fields
  after?: Fields
}

/**
 * Catches up with entries that changed without this site's knowledge, like
 * saves while a deploy built: `site` is the state after them, with routes.json
 * as it was before. New entries get their pages, deleted ones lose theirs, and
 * every page that depends on a change is rendered.
 */
export function planCatchUp(site: SiteState, changes: Change[]): Edit {
  const pages = { ...site.routes.pages }
  const remove: ObjectKey[] = []
  for (const { key, before, after } of changes) {
    const { collection, id } = parseKey(key)
    if (id == null) continue
    if (!before)
      Object.assign(
        pages,
        entryPages(site.schema.bindings, collection, id, site.schema.i18n),
      )
    else if (!after)
      for (const path of ownPages(site.routes, key)) {
        remove.push(pages[path].file)
        delete pages[path]
      }
  }
  const routes = { ...site.routes, pages }
  const render = new Set<PagePath>()
  for (const { key, before, after } of changes)
    for (const path of dependents(
      routes,
      key,
      before && after ? changedFields(before, after) : undefined,
    ))
      render.add(path)
  return { pages, remove, render: [...render] }
}

export const planRender = (
  site: SiteState,
  paths = Object.keys(site.routes.pages),
): Edit => ({ remove: [], render: paths })
