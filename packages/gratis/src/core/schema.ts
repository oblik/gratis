import { isLocaleMap, type I18n } from './locale.ts'

interface FieldBase {
  label: string
  /** Set only when the site has several locales. */
  localized?: boolean
}
export interface TextField extends FieldBase {
  type: 'text'
  multiline?: boolean
}
/** Stored as Markdown, read by pages as HTML. */
export interface MarkdownField extends FieldBase {
  type: 'markdown'
}
/** The path of an upload, like `/uploads/photo-1a2b3c4d.webp`. */
export interface ImageField extends FieldBase {
  type: 'image'
}
export interface BooleanField extends FieldBase {
  type: 'boolean'
}
export interface SelectField extends FieldBase {
  type: 'select'
  options: string[]
}
/** The id of an entry of `collection`, or a list of ids when `multiple`. */
export interface ReferenceField extends FieldBase {
  type: 'reference'
  collection: string
  multiple?: boolean
}
/** A repeater: a list of items, each with `fields`, which can't be lists. */
export interface ListField extends FieldBase {
  type: 'list'
  fields: Record<string, Field>
}
export type Field =
  | TextField
  | MarkdownField
  | ImageField
  | BooleanField
  | SelectField
  | ReferenceField
  | ListField

export type Fields = Record<string, unknown>

/**
 * How the admin lays out a form: a field by name, or a group of them. It never
 * changes what an entry stores.
 */
export type LayoutNode =
  | string
  | { type: 'row'; children: LayoutNode[] }
  | { type: 'section'; label: string; children: LayoutNode[] }
  | { type: 'tabs'; tabs: { label: string; children: LayoutNode[] }[] }

export interface Collection {
  single: boolean
  label: string
  /**
   * In the repo: a single's file, a folder (ending in `/`) with one JSON or
   * Markdown file per entry, or one JSON file keyed by entry id.
   */
  source: string
  /** Set for a folder of Markdown files: `body` is the file's body. */
  format?: 'markdown'
  fields: Record<string, Field>
  /** Set when the collection groups its fields; otherwise they're in order. */
  layout?: LayoutNode[]
}

/**
 * A dynamic route bound to a collection: one page per entry, the entry id in
 * `param`.
 */
export interface RouteBinding {
  collection: string
  param: string
  /**
   * The object key of the page, with `[param]` where the id goes, and without a
   * locale prefix.
   */
  file: string
  /** Whether the route has a `lang` param, so it has a page per locale. */
  localized?: boolean
}

export interface Schema {
  collections: Record<string, Collection>
  /**
   * How to make the page for a new entry, by template. Static routes have none:
   * their pages already exist, in routes.json.
   */
  bindings: Record<string, RouteBinding>
  /** Astro's i18n config, when the site has one. */
  i18n?: I18n
  /** Astro's `site`, the origin the sitemap's URLs start with. */
  site?: string
}

/** Text and Markdown are translated unless they say otherwise. */
export const localizedByDefault = (type: Field['type']) =>
  type === 'text' || type === 'markdown'

export function emptyValue(field: Field): unknown {
  switch (field.type) {
    case 'boolean':
      return false
    case 'select':
      return field.options[0] ?? ''
    case 'list':
      return []
    case 'reference':
      return field.multiple ? [] : ''
    default:
      return ''
  }
}

/** Every field is present, so the build's schema accepts the new entry. */
export const emptyFields = (fields: Record<string, Field>): Fields =>
  Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [key, emptyValue(field)]),
  )

/** The message for a value that doesn't fit `field`, in one locale. */
function invalid(field: Field, value: unknown): string | undefined {
  if (value == null) return undefined
  switch (field.type) {
    case 'text':
    case 'markdown':
    case 'image':
      if (typeof value !== 'string') return 'Must be text.'
      if (field.type === 'text' && !field.multiline && value.includes('\n'))
        return 'Must be a single line.'
      return undefined
    case 'boolean':
      return typeof value === 'boolean' ? undefined : 'Must be on or off.'
    case 'select':
      return field.options.includes(value as string)
        ? undefined
        : `Must be one of ${field.options.join(', ')}.`
    case 'reference':
      return (
        field.multiple
          ? Array.isArray(value) && value.every((id) => typeof id === 'string')
          : typeof value === 'string'
      )
        ? undefined
        : 'Must be an entry.'
    case 'list':
      if (!Array.isArray(value)) return 'Must be a list.'
      for (const [i, item] of value.entries()) {
        if (!isLocaleMap(item)) return `Item ${i + 1} is malformed.`
        const errors = validateFields(field.fields, item)
        const [name] = Object.keys(errors)
        if (name)
          return `Item ${i + 1}, ${field.fields[name].label}: ${errors[name]}`
      }
      return undefined
  }
}

/** Errors by field name. A localized field is valid when every translation is. */
export function validateFields(
  fields: Record<string, Field>,
  draft: Fields,
): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const [key, field] of Object.entries(fields)) {
    const value = draft[key]
    const values =
      field.localized && isLocaleMap(value)
        ? Object.entries(value)
        : [[undefined, value] as const]
    for (const [locale, one] of values) {
      const error = invalid(field, one)
      if (error) {
        errors[key] = locale ? `${error} (${locale})` : error
        break
      }
    }
  }
  return errors
}

export const validate = (collection: Collection, draft: Fields) =>
  validateFields(collection.fields, draft)

export const changedFields = (before: Fields, after: Fields) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (field) => !equal(before[field], after[field]),
  )

export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a == null || b == null)
    return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) =>
    equal(
      (a as Record<string, unknown>)[key],
      (b as Record<string, unknown>)[key],
    ),
  )
}

/**
 * `values` with every reference to `from` in `collection` pointing to `to`
 * instead, lists' items included; undefined when none does.
 */
export function renameReferences(
  fields: Record<string, Field>,
  values: Fields,
  collection: string,
  from: string,
  to: string,
): Fields | undefined {
  let changed = false
  const result: Fields = { ...values }
  for (const [key, field] of Object.entries(fields)) {
    const value = values[key]
    if (field.type === 'reference' && field.collection === collection) {
      if (value === from) result[key] = to
      else if (Array.isArray(value) && value.includes(from))
        result[key] = value.map((id) => (id === from ? to : id))
      else continue
      changed = true
    } else if (field.type === 'list' && Array.isArray(value)) {
      const items = value.map(
        (item) =>
          (isLocaleMap(item) &&
            renameReferences(field.fields, item, collection, from, to)) ||
          item,
      )
      if (items.some((item, i) => item !== value[i])) {
        result[key] = items
        changed = true
      }
    }
  }
  return changed ? result : undefined
}
