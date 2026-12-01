// The template language: the template pass formats it, the renderer parses it.
//
// A value is a sentinel, anywhere a string goes (text, attributes, <title>):
//
//   {{gratis:entry:site:title}}  a field of a named entry, like `posts/hello`
//   {{gratis:route:title}}       a field of the page's own entry
//   {{gratis:item:title}}        a field of the current item of an `each`
//   {{gratis:page:locale}}       the page's locale, like `es`
//   {{gratis:page:prefix}}       its path prefix, like `/es`, or `` for the
//                                default locale
//
// Blocks are comment pairs around their content. An `if` is kept when its value
// is truthy; an `each` repeats once per entry its query matches:
//
//   <!--gratis:if route:featured--> … <!--/gratis:if-->
//   <!--gratis:each query:posts {"sort":"-date"}--> … <!--/gratis:each-->
//
// An island's props are JSON, where a value is a sentinel string too. A list
// there is a single stand-in entry, which keeps the list's query under LIST_KEY
// (Astro's [type, value] pairs left out):
//
//   [{"id": "gratis-placeholder-posts", "title": "{{gratis:route:title}}", …,
//     "gratis:list": "query:posts {\"sort\":\"-date\"}"}]

import type { Query } from './query.ts'

export type ValueRef =
  | { scope: 'entry'; key: string; field: string }
  | { scope: 'route'; field: string }
  | { scope: 'item'; field: string }
  | { scope: 'page'; field: PageField }

export type PageField = 'locale' | 'prefix'
const PAGE_FIELDS = new Set<string>(['locale', 'prefix'] satisfies PageField[])

export interface ListRef {
  collection: string
  query: Query
}

export type Marker =
  | { kind: 'if'; value: ValueRef }
  | { kind: 'each'; list: ListRef }
  | { kind: 'end'; of: 'if' | 'each' }

export const LIST_KEY = 'gratis:list'

const SENTINEL = /\{\{gratis:([^}]+)\}\}/g
const PREFIX = '{{gratis:'

// Values

const formatRef = (ref: ValueRef) =>
  ref.scope === 'entry'
    ? `entry:${ref.key}:${ref.field}`
    : `${ref.scope}:${ref.field}`

function parseRef(text: string): ValueRef {
  const [scope, ...rest] = text.split(':')
  if (scope === 'entry' && rest.length === 2 && rest.every(Boolean))
    return { scope, key: rest[0], field: rest[1] }
  if ((scope === 'route' || scope === 'item') && rest.length === 1 && rest[0])
    return { scope, field: rest[0] }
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
export const formatList = ({ collection, query }: ListRef) => {
  const json = Object.keys(query).length
    ? ` ${JSON.stringify(query).replace(/>/g, '\\u003e')}`
    : ''
  return `query:${collection}${json}`
}

export function parseList(text: string): ListRef {
  const match = text.match(/^query:([^ ]+)(?: (.*))?$/)
  if (!match)
    throw new Error(
      `gratis: <!--gratis:each ${text}--> lists other than queries are not supported yet`,
    )
  return { collection: match[1], query: match[2] ? JSON.parse(match[2]) : {} }
}

export function formatMarker(marker: Marker): string {
  if (marker.kind === 'end') return `<!--/gratis:${marker.of}-->`
  const body =
    marker.kind === 'if' ? formatRef(marker.value) : formatList(marker.list)
  return `<!--gratis:${marker.kind} ${body}-->`
}

/** Null for a comment that isn't Gratis's; throws if it is but is malformed. */
export function parseMarker(data: string): Marker | null {
  if (data === '/gratis:if' || data === '/gratis:each')
    return { kind: 'end', of: data === '/gratis:if' ? 'if' : 'each' }
  if (data.startsWith('gratis:if '))
    return { kind: 'if', value: parseRef(data.slice('gratis:if '.length)) }
  if (data.startsWith('gratis:each '))
    return { kind: 'each', list: parseList(data.slice('gratis:each '.length)) }
  if (/^\/?gratis:/.test(data))
    throw new Error(`gratis: unknown marker <!--${data}-->`)
  return null
}
