// The template pass: the same Astro build run a second time, in which every
// read of Gratis content gives a sentinel instead of a value, so each route's
// output is a template the renderer can fill. Everything that differs in that
// pass is here.

import { AsyncLocalStorage } from 'node:async_hooks'

import { z } from 'astro/zod'

import { entryKey } from '../core/bucket.ts'
import type { Field, RouteBinding } from '../core/schema.ts'
import type { Query } from '../core/template/query.ts'
import {
  formatHtml,
  formatList,
  formatMarker,
  formatValue,
  LIST_KEY,
  parseList,
  parseValue,
  REF_KEY,
  type ListRef,
  type ValueRef,
} from '../core/template/sentinels.ts'
import { state } from './state.ts'

const MODE = 'GRATIS_MODE'

export const isTemplateMode = () => process.env[MODE] === 'template'

/**
 * Runs `build` with template mode on: the pass is a nested build in the same
 * process.
 */
export async function inTemplateMode<T>(build: () => Promise<T>) {
  process.env[MODE] = 'template'
  try {
    return await build()
  } finally {
    delete process.env[MODE]
  }
}

/** Every field accepts a sentinel. */
export const anyFields = (fields: string[]) =>
  z.object(Object.fromEntries(fields.map((field) => [field, z.any()])))

/** `site.title` is `{{gratis:entry:site:title}}`. */
export const singleEntry = (collection: string, fields: string[]) =>
  Object.fromEntries(
    fields.map((field) => [
      field,
      formatValue({ scope: 'entry', key: collection, field }),
    ]),
  )

const placeholderId = (collection: string) => `gratis-placeholder-${collection}`
const PLACEHOLDER_ID = /gratis-placeholder-([\w-]+)/

/** Whether `text` has a placeholder entry's id, which is content too. */
export const hasPlaceholder = (text: string) => PLACEHOLDER_ID.test(text)

/**
 * A list stand-in carries the list it stands for under this symbol, for `Each`
 * to put in its marker, with how its items are declared. A registered symbol,
 * since the getters and the components may be loaded as separate module
 * instances.
 */
const LIST = Symbol.for('gratis.list')
interface ListInfo {
  list: ListRef
  /** The fields of each item. */
  fields: Record<string, Field>
  /** Set when the items are entries of a collection. */
  collection?: string
}

/**
 * How many `Each` items the template pass is rendering inside of, which names
 * an item's sentinels: `item` in the outermost, `item1` in the next.
 */
const depth = () => (state().itemDepth ??= new AsyncLocalStorage<number>())

const fieldsOf = (collection: string) =>
  state().collections[collection]?.fields ?? {}

/**
 * An entry, or a list item, whose fields are sentinels of `ref(field)`. A
 * reference is the entry it points to, with sentinels down that path, and a
 * list is a list stand-in. It lists its keys, `id` and `collection` for an
 * entry, then its fields, so `Object.entries` and spreading see them, and Astro
 * can serialize it whole into an island's props. `extra` sets values of its
 * own, for those keys or for more after them.
 */
function standIn(
  fields: Record<string, Field>,
  ref: (field: string) => ValueRef,
  { collection, extra = {} }: { collection?: string; extra?: object } = {},
): Record<string, unknown> {
  const own = extra as Record<string, unknown>
  const keys = [
    ...new Set([
      ...(collection ? ['id', 'collection'] : []),
      ...Object.keys(fields),
      ...Object.keys(own),
    ]),
  ]
  const get = (key: string): unknown => {
    if (collection && key === 'collection') return collection
    if (Object.hasOwn(own, key)) return own[key]
    const field = fields[key]
    if (field?.type === 'markdown') return formatHtml(ref(key))
    if (field?.type === 'list')
      return listStandIn({ field: ref(key) }, field.fields)
    if (field?.type === 'reference')
      return field.multiple
        ? listStandIn(
            { field: ref(key) },
            fieldsOf(field.collection),
            field.collection,
          )
        : standIn(fieldsOf(field.collection), (name) => ref(`${key}.${name}`), {
            collection: field.collection,
            extra: { [REF_KEY]: formatList({ field: ref(key) }) },
          })
    return formatValue(ref(key))
  }
  return new Proxy(
    {},
    {
      get: (_, key) => (typeof key === 'string' ? get(key) : undefined),
      ownKeys: () => keys,
      getOwnPropertyDescriptor: (_, key) =>
        typeof key === 'string' && keys.includes(key)
          ? { value: get(key), enumerable: true, configurable: true }
          : undefined,
    },
  )
}

/**
 * A list: one stand-in item. Read outside an `Each`, its fields are the page's
 * own entry's (`{{gratis:route:title}}`). In an island's props, the list is
 * that item alone, so it carries the list too, which the renderer replaces with
 * one item per match.
 */
function listStandIn(
  list: ListRef,
  fields: Record<string, Field>,
  collection?: string,
  extra: object = {},
) {
  const item = standIn(fields, (field) => ({ scope: 'route', field }), {
    collection,
    extra: { ...extra, [LIST_KEY]: formatList(list) },
  })
  return Object.assign([item], {
    [LIST]: { list, fields, collection } satisfies ListInfo,
  })
}

/**
 * `getCollection`'s result. A dynamic route's getStaticPaths puts its id in the
 * params, so the pass builds the route exactly once, at a path that names the
 * collection (routeBinding).
 */
export const placeholderList = (collection: string, query: Query) =>
  listStandIn({ collection, query }, fieldsOf(collection), collection, {
    id: placeholderId(collection),
  })

/** `getEntry`'s result: `{{gratis:entry:site:title}}`. */
export const placeholderEntry = (collection: string, id?: string) =>
  standIn(
    fieldsOf(collection),
    (field) => ({ scope: 'entry', key: entryKey(collection, id), field }),
    { collection, extra: { id: id ?? collection } },
  )

const listOf = (value: unknown) =>
  value != null && typeof value === 'object'
    ? (value as Record<symbol, ListInfo | undefined>)[LIST]
    : undefined

/** The field a reference's stand-in entry was read from. */
function referenceOf(value: unknown): ValueRef | undefined {
  const ref =
    value != null && typeof value === 'object'
      ? (value as Record<string, unknown>)[REF_KEY]
      : undefined
  if (typeof ref !== 'string') return undefined
  const list = parseList(ref)
  return 'field' in list ? list.field : undefined
}

const valueOf = (value: unknown): ValueRef | undefined =>
  typeof value === 'string' ? parseValue(value) : undefined

/**
 * What an `Each` over `of` renders in the template pass: its item once, as a
 * placeholder, between markers, and `render` renders it a level deeper.
 * Undefined outside the pass, or when `of` isn't Gratis content: then it
 * renders as usual.
 */
export function eachBlock(of: unknown) {
  if (!isTemplateMode()) return undefined
  const info = listOf(of)
  if (!info) {
    if (valueOf(of))
      throw new Error(
        'gratis: <Each> over a field that is neither a list nor references',
      )
    return undefined
  }
  const level = depth().getStore() ?? 0
  return {
    start: formatMarker({ kind: 'each', list: info.list }),
    end: formatMarker({ kind: 'end', of: 'each' }),
    items: [
      standIn(
        info.fields,
        (field) => ({ scope: 'item', depth: level, field }),
        { collection: info.collection },
      ),
    ],
    render: <T>(item: () => Promise<T>) => depth().run(level + 1, item),
  }
}

/**
 * The markers an `If` wraps its content in during the template pass: a list
 * field is truthy when it has items, and a reference when it's set. Undefined
 * outside the pass, or when `when` isn't Gratis content: then it renders as
 * usual.
 */
export function ifBlock(when: unknown) {
  if (!isTemplateMode()) return undefined
  const info = listOf(when)
  if (info && !('field' in info.list))
    throw new Error(
      'gratis: <If> over a query is not supported; use a field, or a list field',
    )
  const value =
    info && 'field' in info.list
      ? info.list.field
      : (referenceOf(when) ?? valueOf(when))
  if (!value) return undefined
  return {
    start: formatMarker({ kind: 'if', value }),
    end: formatMarker({ kind: 'end', of: 'if' }),
  }
}

/**
 * The collection a dynamic route is bound to, from the placeholder id in its
 * built path.
 */
export function routeBinding(
  template: string,
  builtFile: string,
): RouteBinding | undefined {
  const collection = builtFile.match(PLACEHOLDER_ID)?.[1]
  const param = template.match(/\[(\w+)\]/)?.[1]
  if (!collection || !param) return undefined
  return {
    collection,
    param,
    file: builtFile.replace(PLACEHOLDER_ID, `[${param}]`),
  }
}
