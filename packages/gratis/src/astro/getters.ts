// Imported statically on purpose: in `astro dev` the module runner must
// re-fetch astro:content while re-evaluating the page, ahead of Astro's CSS
// crawler re-transforming it, or it keeps its old data store and a save doesn't
// show until a later one wins the race.
import {
  getCollection as astroGetCollection,
  getEntry as astroGetEntry,
  type CollectionEntry,
  type CollectionKey,
} from 'astro:content'

import {
  runQuery,
  type Query,
  type QueryEntry,
} from '../core/template/query.ts'
import { entryFrom, type Data, type Index } from './entries.ts'
import type { Ref } from './fields.ts'
import { fieldsInLocale } from './locales.ts'
import { state } from './state.ts'
import {
  isTemplateMode,
  placeholderEntry,
  placeholderList,
} from './template-mode.ts'

/** What a page reads: a reference is the entry, and a list holds items. */
type Resolved<T> =
  T extends Ref<infer C>
    ? C extends CollectionKey
      ? Entry<C>
      : never
    : T extends readonly (infer U)[]
      ? Resolved<U>[]
      : T extends object
        ? ResolvedFields<T>
        : T
type ResolvedFields<T> = { [K in keyof T]: Resolved<T[K]> }

export type Entry<C extends CollectionKey> = {
  id: string
  collection: C
} & ResolvedFields<CollectionEntry<C>['data']>

/**
 * `getCollection`'s result: an array that can't be filtered, sorted or cut,
 * because the editor's browser re-runs only getCollection's query when it
 * renders the page, so it would render the whole list instead.
 */
export interface List<T> extends Array<T> {
  /** @deprecated Put it in getCollection's query: `{ where }`. */
  filter(this: never, ...args: never[]): never
  /** @deprecated Put it in getCollection's query: `{ limit }`. */
  slice(this: never, ...args: never[]): never
  /** @deprecated Put it in getCollection's query: `{ sort }`. */
  sort(this: never, ...args: never[]): never
  /** @deprecated Put it in getCollection's query: `{ sort }`. */
  toSorted(this: never, ...args: never[]): never
  /** @deprecated Put it in getCollection's query: `{ sort: '-field' }`. */
  reverse(this: never, ...args: never[]): never
  /** @deprecated Put it in getCollection's query: `{ sort: '-field' }`. */
  toReversed(this: never, ...args: never[]): never
  /** @deprecated Put it in getCollection's query. */
  splice(this: never, ...args: never[]): never
  /** @deprecated Put it in getCollection's query. */
  toSpliced(this: never, ...args: never[]): never
  /** @deprecated Read the entry with getEntry, or query it. */
  find(this: never, ...args: never[]): never
}

async function loadIndex(): Promise<Index> {
  const index: Index = new Map()
  await Promise.all(
    Object.keys(state().collections).map(async (name) => {
      const entries: { id: string; data: Data }[] = await astroGetCollection(
        name as CollectionKey,
      )
      index.set(name, new Map(entries.map(({ id, data }) => [id, data])))
    }),
  )
  return index
}

/** A single's entry, or with `id`, an entry of a collection. */
export async function getEntry<C extends CollectionKey>(
  collection: C,
  id?: string,
): Promise<Entry<C>> {
  if (isTemplateMode())
    return placeholderEntry(String(collection), id) as Entry<C>
  const entry = await astroGetEntry(collection, id ?? collection)
  if (!entry)
    throw new Error(`gratis: no entry ${id ?? collection} in ${collection}`)
  return entryFrom(await loadIndex(), String(collection), entry.id) as Entry<C>
}

/**
 * `query` is all the filtering a page may do: the admin re-runs it when it
 * renders the page.
 */
export async function getCollection<C extends CollectionKey>(
  collection: C,
  query: Query = {},
): Promise<List<Entry<C>>> {
  if (isTemplateMode())
    return placeholderList(String(collection), query) as unknown as List<
      Entry<C>
    >
  const index = await loadIndex()
  // A query compares the fields in the page's locale, but the entry keeps
  // them all for its getters.
  const stored = index.get(String(collection)) ?? new Map<string, Data>()
  const entries: QueryEntry[] = [...stored].map(([id, data]) => ({
    id,
    fields: fieldsInLocale(data),
  }))
  return runQuery(entries, query).map(({ id }) =>
    entryFrom(index, String(collection), id),
  ) as unknown as List<Entry<C>>
}
