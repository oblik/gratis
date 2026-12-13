// The site's locales come from Astro's i18n config. A locale's pages are under
// its prefix, like `/es/about`, and so are the default locale's when
// `prefixDefaultLocale` is set. A localized field holds a map from locale to
// value, and every other field holds a plain value.

import type { Field, Fields } from './schema.ts'

export interface I18n {
  locales: string[]
  defaultLocale: string
  prefixDefaultLocale: boolean
}

/** One locale needs no maps, so its content stays plain. */
export const isMultilingual = (i18n: I18n | undefined): i18n is I18n =>
  (i18n?.locales.length ?? 0) > 1

/** `''` for an unprefixed default locale, `/es` otherwise. */
export const localePrefix = (i18n: I18n, locale: string) =>
  locale === i18n.defaultLocale && !i18n.prefixDefaultLocale ? '' : `/${locale}`

/**
 * The locale of a page path or an object key: its first segment when that is a
 * locale's prefix, and the default locale otherwise.
 */
export function localeOf(i18n: I18n, path: string): string {
  const first = path.replace(/^\//, '').split('/')[0]
  return (
    i18n.locales.find((locale) => localePrefix(i18n, locale) === `/${first}`) ??
    i18n.defaultLocale
  )
}

/** `/about` in `es` is `/es/about`, and `/` is `/es`. */
export function localizePath(i18n: I18n, path: string, locale: string) {
  const prefix = localePrefix(i18n, locale)
  return prefix && path === '/' ? prefix : prefix + path
}

/** `about/index.html` in `es` is `es/about/index.html`. */
export function localizeFile(i18n: I18n, file: string, locale: string) {
  const prefix = localePrefix(i18n, locale)
  return prefix ? `${prefix.slice(1)}/${file}` : file
}

/** The inverse of localizeFile. */
export function unlocalizeFile(i18n: I18n, file: string) {
  const prefix = localePrefix(i18n, localeOf(i18n, file))
  return prefix ? file.slice(prefix.length) : file
}

/**
 * A plain object in a field is a locale map, because every other value is a
 * string, a boolean or a list. A list's items are plain objects too, but they
 * are never a field's value on their own.
 */
export const isLocaleMap = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** An empty translation counts as missing, so it falls back too. */
const isMissing = (value: unknown) => value == null || value === ''

/**
 * The value in `locale`, or in the default locale when that translation is
 * missing. A plain value is the same in every locale.
 */
export function localize(value: unknown, locale: string, i18n: I18n) {
  if (!isLocaleMap(value)) return value
  return isMissing(value[locale]) ? value[i18n.defaultLocale] : value[locale]
}

/**
 * The fields in the shape the schema says, for the admin to edit: a localized
 * field stored as a plain value becomes the default locale's, and a shared one
 * stored as a map keeps the default locale's value. Either happens when a
 * field's `localized` or the site's locales change after content was written.
 */
export function editableFields(
  fields: Record<string, Field>,
  values: Fields,
  i18n: I18n | undefined,
): Fields {
  if (!i18n) return values
  const result: Fields = { ...values }
  for (const [key, field] of Object.entries(fields)) {
    const value = values[key]
    if (field.type === 'list' && Array.isArray(value))
      result[key] = value.map((item) =>
        isLocaleMap(item) ? editableFields(field.fields, item, i18n) : item,
      )
    else if (field.localized) {
      if (!isLocaleMap(value))
        result[key] = value == null ? {} : { [i18n.defaultLocale]: value }
    } else if (isLocaleMap(value)) result[key] = value[i18n.defaultLocale]
  }
  return result
}
