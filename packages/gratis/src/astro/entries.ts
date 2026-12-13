// The entries pages read outside the template pass: fields resolved as they're
// read, in the page's locale, with a reference as the entry it points to and
// Markdown as HTML.

import { isMultilingual, localize } from '../core/locale.ts'
import { markdownToHtml } from '../core/markdown.ts'
import type { Field } from '../core/schema.ts'
import { pageLocale } from './locales.ts'
import { state } from './state.ts'

export type Data = Record<string, unknown>
/** Every entry of every Gratis collection, which references are read from. */
export type Index = Map<string, Map<string, Data>>

/**
 * A localized field is resolved when it's read rather than now, in the locale
 * of the page reading it, because a page may get its entry from getStaticPaths,
 * which runs before any page and so outside every page's locale.
 */
function inLocale(value: unknown) {
  const { i18n } = state()
  return isMultilingual(i18n) ? localize(value, pageLocale()!, i18n) : value
}

function resolve(field: Field | undefined, value: unknown, index: Index) {
  switch (field?.type) {
    case 'markdown':
      return markdownToHtml(inLocale(value))
    case 'reference': {
      const entry = (id: unknown) =>
        typeof id === 'string' && id
          ? entryFrom(index, field.collection, id)
          : undefined
      return field.multiple
        ? (Array.isArray(value) ? value : []).flatMap((id) => entry(id) ?? [])
        : entry(value)
    }
    case 'list':
      return (Array.isArray(value) ? value : []).map((item: Data) =>
        withFields({}, field.fields, item, index),
      )
    default:
      return inLocale(value)
  }
}

/** Adds the fields to `target` as getters. */
function withFields<T extends object>(
  target: T,
  fields: Record<string, Field>,
  data: Data,
  index: Index,
) {
  for (const key of new Set([...Object.keys(fields), ...Object.keys(data)]))
    Object.defineProperty(target, key, {
      enumerable: true,
      get: () => resolve(fields[key], data[key], index),
    })
  return target
}

export function entryFrom(index: Index, collection: string, id: string) {
  const data = index.get(collection)?.get(id)
  if (!data) return undefined
  const fields = state().collections[collection]?.fields ?? {}
  return withFields({ id, collection }, fields, data, index)
}
