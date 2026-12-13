// The template language: the template pass formats it, the renderer parses it.
//
// A value is a sentinel, anywhere a string goes (text, attributes, <title>):
//
//   {{gratis:entry:site:title}}  a field of a named entry, like `posts/hello`
//   {{gratis:route:title}}       a field of the page's own entry
//   {{gratis:item:title}}        a field of the item of the outermost `each`,
//   {{gratis:item1:title}}       of the `each` inside that one, and so on
//   {{gratis:route:author.name}} a field of the entry that `author` references
//   {{gratis:page:locale}}       the page's locale, like `es`
//   {{gratis:page:prefix}}       its path prefix, like `/es`, or `` for the
//                                default locale
//
// A Markdown field is HTML, so it's a comment the renderer replaces with
// elements:
//
//   <!--gratis:html route:body-->
//
// Blocks are comment pairs around their content. An `if` is kept when its value
// is truthy, and a list is truthy when it has items. An `each` repeats once per
// entry a query matches, or once per item of a field that is a list:
//
//   <!--gratis:if route:featured--> … <!--/gratis:if-->
//   <!--gratis:each query:posts {"sort":"-date"}--> … <!--/gratis:each-->
//   <!--gratis:each route:tags--> … <!--/gratis:each-->
//
// An island's props are JSON, where a value is a sentinel string too. A list
// there is a single stand-in entry, which keeps the list's query under LIST_KEY
// (Astro's [type, value] pairs left out):
//
//   [{"id": "gratis-placeholder-posts", "title": "{{gratis:route:title}}", …,
//     "gratis:list": "query:posts {\"sort\":\"-date\"}"}]
//
// A reference there is the entry it points to, which keeps the field under
// REF_KEY, so an empty reference can be left out:
//
//   {"name": "{{gratis:route:author.name}}", "gratis:ref": "route:author"}

import type { Query } from './query.ts'

/**
 * `field` is a path: `author.name` reads `name` of the entry that `author`
 * references. An item's `depth` counts the `each` blocks its own is in.
 */
export type ValueRef =
  | { scope: 'entry'; key: string; field: string }
  | { scope: 'route'; field: string }
  | { scope: 'item'; depth: number; field: string }
  | { scope: 'page'; field: PageField }

export type PageField = 'locale' | 'prefix'
const PAGE_FIELDS = new Set<string>(['locale', 'prefix'] satisfies PageField[])

/** The entries a query matches, or the items of a field that is a list. */
export type ListRef = { collection: string; query: Query } | { field: ValueRef }

export type Marker =
  | { kind: 'if'; value: ValueRef }
  | { kind: 'each'; list: ListRef }
  | { kind: 'html'; value: ValueRef }
  | { kind: 'end'; of: 'if' | 'each' }

export const LIST_KEY = 'gratis:list'
export const REF_KEY = 'gratis:ref'

const SENTINEL = /\{\{gratis:([^}]+)\}\}/g
const PREFIX = '{{gratis:'
const PATH = /^[\w-]+(\.[\w-]+)*$/

// Values

const formatRef = (ref: ValueRef) =>
  ref.scope === 'entry'
    ? `entry:${ref.key}:${ref.field}`
    : ref.scope === 'item'
      ? `item${ref.depth || ''}:${ref.field}`
      : `${ref.scope}:${ref.field}`

function parseRef(text: string): ValueRef {
  const [scope, ...rest] = text.split(':')
  const item = scope.match(/^item(\d*)$/)
  if (scope === 'entry' && rest.length === 2 && rest[0] && PATH.test(rest[1]))
    return { scope, key: rest[0], field: rest[1] }
  if (scope === 'route' && rest.length === 1 && PATH.test(rest[0]))
    return { scope, field: rest[0] }
  if (item && rest.length === 1 && PATH.test(rest[0]))
    return { scope: 'item', depth: Number(item[1] || 0), field: rest[0] }
  if (scope === 'page' && rest.length === 1 && PAGE_FIELDS.has(rest[0]))
    return { scope, field: rest[0] as PageField }
  throw new Error(`gratis: malformed sentinel ${PREFIX}${text}}}`)
}

export const formatValue = (ref: ValueRef) => `${PREFIX}${formatRef(ref)}}}`

/** The value a string stands for when it is exactly one sentinel. */
export function parseValue(text: string): ValueRef | undefined {
  const match = text.match(/^\{\{gratis:([^}]+)\}\}$/)
  return match ? parseRef(match[1]) : undefined
}

export const hasValues = (text: string) => text.includes(PREFIX)

/**
 * Replaces every sentinel in `text` with `fill(ref)`, in one pass so filled
 * values are never re-read.
 */
export const replaceValues = (text: string, fill: (ref: ValueRef) => string) =>
  text.replace(SENTINEL, (_, ref: string) => fill(parseRef(ref)))

// Markers

/**
 * The query is JSON inside a comment, so `>` is escaped where it could end the
 * comment early.
 */
export const formatList = (list: ListRef) => {
  if ('field' in list) return formatRef(list.field)
  const { collection, query } = list
  const json = Object.keys(query).length
    ? ` ${JSON.stringify(query).replace(/>/g, '\\u003e')}`
    : ''
  return `query:${collection}${json}`
}

export function parseList(text: string): ListRef {
  const match = text.match(/^query:([^ ]+)(?: (.*))?$/)
  if (!match) return { field: parseRef(text) }
  return { collection: match[1], query: match[2] ? JSON.parse(match[2]) : {} }
}

export function formatMarker(marker: Marker): string {
  if (marker.kind === 'end') return `<!--/gratis:${marker.of}-->`
  const body =
    marker.kind === 'each' ? formatList(marker.list) : formatRef(marker.value)
  return `<!--gratis:${marker.kind} ${body}-->`
}

/** Null for a comment that isn't Gratis's; throws if it is but is malformed. */
export function parseMarker(data: string): Marker | null {
  if (data === '/gratis:if' || data === '/gratis:each')
    return { kind: 'end', of: data === '/gratis:if' ? 'if' : 'each' }
  const match = data.match(/^gratis:(if|each|html) (.*)$/s)
  if (match) {
    const [, kind, body] = match
    if (kind === 'each') return { kind, list: parseList(body) }
    return { kind: kind as 'if' | 'html', value: parseRef(body) }
  }
  if (/^\/?gratis:/.test(data))
    throw new Error(`gratis: unknown marker <!--${data}-->`)
  return null
}

/** A Markdown field's marker, as a string a page puts in with `set:html`. */
export const formatHtml = (value: ValueRef) =>
  formatMarker({ kind: 'html', value })

/** The value an HTML marker stands for, when `text` is exactly one. */
export function parseHtml(text: string): ValueRef | undefined {
  const match = text.match(/^<!--(gratis:html [^>]*)-->$/)
  const marker = match ? parseMarker(match[1]) : null
  return marker?.kind === 'html' ? marker.value : undefined
}
