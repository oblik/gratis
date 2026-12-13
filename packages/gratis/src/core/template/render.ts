import { entryKey, parseKey, type EntryKey } from '../bucket.ts'
import { isLocaleMap, localePrefix, localize, type I18n } from '../locale.ts'
import { markdownToHtml } from '../markdown.ts'
import type { Collection, Field } from '../schema.ts'
import { queryFields, runQuery, type QueryEntry } from './query.ts'
import {
  formatValue,
  hasValues,
  LIST_KEY,
  parseHtml,
  parseList,
  parseMarker,
  parseValue,
  REF_KEY,
  replaceValues,
  type ListRef,
  type Marker,
  type ValueRef,
} from './sentinels.ts'

export type Content = Record<EntryKey, Record<string, unknown>>
/**
 * What a page read: entries, and the fields each collection's queries sort or
 * filter by.
 */
export interface Deps {
  entries: EntryKey[]
  collections: Record<string, string[]>
}
export interface Dom {
  DOMParser: new () => DOMParser
}

/**
 * A value in an island's props as Astro serializes it: a type, 0 for a plain
 * value or 1 for an array, and the value, whose objects and arrays hold pairs
 * in turn. The other types, like dates, can't hold content.
 */
type Prop = [type: number, value?: unknown]
const VALUE = 0,
  ARRAY = 1

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const mapValues = <T, U>(object: Record<string, T>, f: (value: T) => U) =>
  Object.fromEntries(Object.entries(object).map(([k, v]) => [k, f(v)]))

/** A value read from content, which is only JSON, in Astro's form. */
const toProp = (value: unknown): Prop =>
  value === undefined
    ? [VALUE]
    : Array.isArray(value)
      ? [ARRAY, value.map(toProp)]
      : isObject(value)
        ? [VALUE, mapValues(value, toProp)]
        : [VALUE, value]

const SHOW_ALL = 0xffffffff

/**
 * Every node from `root` on, in document order. That includes the content of a
 * <template>, which the DOM keeps apart from its element, and where Astro puts
 * the children of an island that it doesn't render on the server.
 */
function* descendants(root: Node): Generator<Node> {
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, SHOW_ALL)
  for (let node: Node | null = root; node; node = walker.nextNode()) {
    yield node
    if (node.nodeName === 'TEMPLATE')
      yield* descendants((node as HTMLTemplateElement).content)
  }
}

const topmost = (node: Node) => {
  while (node.parentNode) node = node.parentNode
  return node
}

/**
 * What sentinels read fields of: an entry, or an item of a list field, which
 * belongs to its entry. `schema` is how its fields are declared, when known.
 */
interface Record_ {
  /** The entry, or the entry the item belongs to. */
  key: EntryKey
  /** The entry's id; an item has none. */
  id?: string
  fields: Record<string, unknown>
  schema?: Record<string, Field>
}
/** The page's own entry, and the items of the `each` blocks around a node. */
interface Scope {
  route?: Record_
  items: Record_[]
}

export interface RenderOptions {
  content: Content
  /** The page's own entry, which `route` sentinels read. */
  entry?: string
  /** The page's locale, set when the site has `i18n`. */
  locale?: string
  i18n?: I18n
  /**
   * The site's collections, which say what references point to and what list
   * items hold. Without them, a list's items are read as they're stored.
   */
  collections?: Record<string, Collection>
}

/** The output is the same in the browser and in Node, with jsdom's DOMParser. */
export function render(
  template: string,
  { content, entry, locale, i18n, collections = {} }: RenderOptions,
  { DOMParser }: Dom,
): { html: string; deps: Deps } {
  const doc = new DOMParser().parseFromString(template, 'text/html')
  const entries = new Set<string>(entry ? [entry] : [])
  const queried: Record<string, Set<string>> = {}
  const inLocale = (value: unknown) =>
    i18n && locale ? localize(value, locale, i18n) : value
  const page = {
    locale: locale ?? '',
    prefix: i18n && locale ? localePrefix(i18n, locale) : '',
  }

  /** An entry, recorded as read; undefined when there's no such entry. */
  const entryRecord = (key: string): Record_ | undefined => {
    entries.add(key)
    const fields = content[key]
    if (!fields) return undefined
    const { collection, id } = parseKey(key)
    return { key, id, fields, schema: collections[collection]?.fields }
  }

  const base = (ref: ValueRef, scope: Scope) => {
    if (ref.scope === 'entry') return entryRecord(ref.key)
    if (ref.scope === 'route') {
      if (!scope.route)
        throw new Error(
          `gratis: ${formatValue(ref)} on a page with no entry of its own`,
        )
      return scope.route
    }
    if (ref.scope === 'item') {
      const item = scope.items[ref.depth]
      if (!item) throw new Error(`gratis: ${formatValue(ref)} outside its each`)
      return item
    }
  }

  /**
   * The record a ref's field is in, following references along its path, and
   * the field's name and declaration. Undefined when a reference is empty.
   */
  const locate = (ref: ValueRef, scope: Scope) => {
    let record = base(ref, scope)
    const path = ref.field.split('.')
    const name = path.pop()!
    for (const step of path) {
      if (!record) return undefined
      const field = record.schema?.[step]
      const id = record.fields[step]
      if (field?.type !== 'reference' || field.multiple)
        throw new Error(
          `gratis: ${formatValue(ref)}: ${step} isn't a reference to one entry`,
        )
      record =
        typeof id === 'string' && id
          ? entryRecord(entryKey(field.collection, id))
          : undefined
    }
    return record && { record, name, field: record.schema?.[name] }
  }

  const read = (ref: ValueRef, scope: Scope): unknown => {
    if (ref.scope === 'page') return page[ref.field]
    const found = locate(ref, scope)
    if (!found) return undefined
    const { record, name } = found
    if (name === 'id') return record.id
    return inLocale(record.fields[name])
  }
  const text = (value: unknown) => (value == null ? '' : String(value))

  /** What an `each` repeats for: entries a query matches, or a list's items. */
  const listRecords = (list: ListRef, scope: Scope): Record_[] => {
    if ('collection' in list) {
      const { collection, query } = list
      queried[collection] ??= new Set()
      for (const field of queryFields(query)) queried[collection].add(field)
      return runQuery(
        collectionEntries(content, collection, inLocale),
        query,
      ).flatMap(({ id }) => entryRecord(entryKey(collection, id)) ?? [])
    }
    const found = locate(list.field, scope)
    if (!found) return []
    const { record, name, field } = found
    const value = record.fields[name]
    if (!Array.isArray(value)) return []
    if (field?.type === 'reference')
      return value.flatMap((id) =>
        typeof id === 'string'
          ? (entryRecord(entryKey(field.collection, id)) ?? [])
          : [],
      )
    if (field && field.type !== 'list')
      throw new Error(
        `gratis: <!--gratis:each ${formatValue(list.field)}--> is over a field that isn't a list`,
      )
    return value.filter(isLocaleMap).map((item) => ({
      key: record.key,
      fields: item,
      schema: field?.fields,
    }))
  }

  const truthy = (value: unknown) =>
    Array.isArray(value) ? value.length > 0 : Boolean(value)

  // The start markers of `kind` under `root`, in document order.
  const starts = <K extends 'if' | 'each'>(root: Node, kind: K) => {
    const found: { start: Comment; marker: Extract<Marker, { kind: K }> }[] = []
    for (const node of descendants(root)) {
      if (node.nodeType !== 8) continue
      const marker = parseMarker((node as Comment).data)
      if (marker?.kind === kind)
        found.push({
          start: node as Comment,
          marker: marker as Extract<Marker, { kind: K }>,
        })
    }
    return found
  }
  // The siblings between a start marker and its end, counting nested pairs of
  // the same kind.
  const between = (start: Comment, kind: 'if' | 'each') => {
    const nodes: Node[] = []
    let depth = 0
    for (let node = start.nextSibling; node; node = node.nextSibling) {
      if (node.nodeType === 8) {
        const marker = parseMarker((node as Comment).data)
        if (marker?.kind === kind) depth++
        else if (marker?.kind === 'end' && marker.of === kind && !depth--)
          return { nodes, end: node as Comment }
      }
      nodes.push(node)
    }
    throw new Error(`gratis: <!--${start.data}--> has no end`)
  }

  // Removes the content of falsy `if`s and every `if` marker under `root`.
  const conditionals = (root: Node, scope: Scope) => {
    for (const { start, marker } of starts(root, 'if')) {
      if (!start.parentNode) continue
      const { nodes, end } = between(start, 'if')
      if (!truthy(readList(marker.value, scope)))
        for (const node of nodes) node.parentNode?.removeChild(node)
      start.remove()
      end.remove()
    }
  }
  // An `if` over a list field checks the stored list, which has no locale.
  const readList = (ref: ValueRef, scope: Scope) => {
    if (ref.scope === 'page') return read(ref, scope)
    const found = locate(ref, scope)
    return found?.field?.type === 'list' ||
      (found?.field?.type === 'reference' && found.field.multiple)
      ? found.record.fields[found.name]
      : read(ref, scope)
  }

  const fillProp = (
    [type, value]: Prop,
    scope: Scope,
    own: Record_ | undefined,
  ): Prop => {
    const at: Scope = { ...scope, route: own }
    if (type === VALUE && typeof value === 'string') {
      const html = parseHtml(value)
      if (html) return [VALUE, markdownToHtml(read(html, at))]
      // A sentinel that is the whole string gets the value with its type, so a
      // boolean stays a boolean.
      const ref = parseValue(value)
      if (ref) return toProp(read(ref, at))
      return [VALUE, replaceValues(value, (ref) => text(read(ref, at)))]
    }

    if (type === VALUE && isObject(value)) {
      // An empty reference is no entry at all.
      const reference = (value[REF_KEY] as Prop | undefined)?.[1]
      if (typeof reference === 'string') {
        const list = parseList(reference)
        if ('field' in list && !read(list.field, at)) return [VALUE]
      }
      // A stand-in entry's id isn't a sentinel but a placeholder, because the
      // template pass builds a route at it, so it's replaced by name.
      const standIn = LIST_KEY in value
      const object: Record<string, Prop> = {}
      for (const [key, prop] of Object.entries(value as Record<string, Prop>))
        if (key === LIST_KEY || key === REF_KEY) continue
        else if (standIn && key === 'id') object.id = toProp(own?.id)
        else object[key] = fillProp(prop, scope, own)
      return [VALUE, object]
    }

    if (type === ARRAY && Array.isArray(value)) {
      // A list is a single stand-in entry, so it gets one entry per match, with
      // the match as the entry its fields read.
      const [first] = value as Prop[]
      const list =
        value.length === 1 && first[0] === VALUE && isObject(first[1])
          ? (first[1][LIST_KEY] as Prop | undefined)?.[1]
          : undefined
      if (typeof list === 'string')
        return [
          ARRAY,
          listRecords(parseList(list), at).map((record) =>
            fillProp(first, scope, record),
          ),
        ]
      return [ARRAY, value.map((prop: Prop) => fillProp(prop, scope, own))]
    }

    return [type, value]
  }

  const fill = (root: Node, scope: Scope) => {
    const replace = (s: string) =>
      replaceValues(s, (ref) => text(read(ref, scope)))
    // Astro writes an island's props as JSON, so they're filled as JSON.
    const props = (json: string) =>
      JSON.stringify(
        mapValues(JSON.parse(json) as Record<string, Prop>, (prop) =>
          fillProp(prop, scope, scope.route),
        ),
      )
    const html: { node: Comment; value: ValueRef }[] = []
    for (const node of descendants(root)) {
      if (node.nodeType === 1) {
        const isIsland = node.nodeName === 'ASTRO-ISLAND'
        for (const attr of (node as Element).attributes)
          if (isIsland && attr.name === 'props') {
            if (
              hasValues(attr.value) ||
              attr.value.includes(LIST_KEY) ||
              attr.value.includes(REF_KEY) ||
              attr.value.includes('<!--gratis:html ')
            )
              attr.value = props(attr.value)
          } else if (hasValues(attr.value)) attr.value = replace(attr.value)
      } else if (node.nodeType === 3) {
        const parent = node.parentNode?.nodeName
        if (parent === 'SCRIPT' || parent === 'STYLE') continue
        if (hasValues((node as Text).data))
          (node as Text).data = replace((node as Text).data)
      } else if (node.nodeType === 8) {
        const marker = parseMarker((node as Comment).data)
        if (marker?.kind === 'html')
          html.push({ node: node as Comment, value: marker.value })
      }
    }
    // After the walk, so the HTML an editor wrote is never read for
    // sentinels.
    for (const { node, value } of html) {
      const parsed = doc.createElement('template')
      parsed.innerHTML = markdownToHtml(read(value, scope))
      node.replaceWith(parsed.content)
    }
  }

  /**
   * Renders `root` in `scope`: each `each` block's content is lifted out first,
   * so sentinels outside it never read its item, then rendered once per item,
   * nested blocks included, in place of its end marker.
   */
  const renderIn = (root: Node, scope: Scope) => {
    const lifted = new Set<Node>()
    const lists: { list: ListRef; item: DocumentFragment; end: Comment }[] = []
    for (const { start, marker } of starts(root, 'each')) {
      if (lifted.has(topmost(start))) continue // inside a block lifted already
      const { nodes, end } = between(start, 'each')
      const item = doc.createDocumentFragment()
      item.append(...nodes)
      lifted.add(item)
      start.remove()
      lists.push({ list: marker.list, item, end })
    }

    conditionals(root, scope)
    fill(root, scope)

    for (const { list, item, end } of lists) {
      if (!end.parentNode) continue // inside an `if` that was false
      for (const record of listRecords(list, scope)) {
        const clone = item.cloneNode(true) as DocumentFragment
        renderIn(clone, { ...scope, items: [...scope.items, record] })
        end.before(clone)
      }
      end.remove()
    }
  }

  renderIn(doc, {
    route: entry
      ? (entryRecord(entry) ?? { key: entry, fields: {} })
      : undefined,
    items: [],
  })

  const doctype = doc.doctype ? `<!DOCTYPE ${doc.doctype.name}>` : ''
  return {
    html: doctype + doc.documentElement.outerHTML,
    deps: {
      entries: [...entries].sort(),
      collections: Object.fromEntries(
        Object.keys(queried)
          .sort()
          .map((name) => [name, [...queried[name]].sort()]),
      ),
    },
  }
}

/** A collection's entries, their fields in `locale` so queries compare those. */
const collectionEntries = (
  content: Content,
  collection: string,
  inLocale: (value: unknown) => unknown,
): QueryEntry[] =>
  Object.keys(content)
    .filter(
      (key) => parseKey(key).collection === collection && key.includes('/'),
    )
    .map((key) => ({
      id: parseKey(key).id!,
      fields: mapValues(content[key], inLocale),
    }))
