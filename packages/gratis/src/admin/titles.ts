import { contentKey, entryKey } from '../core/bucket.ts'
import { isLocaleMap, type I18n } from '../core/locale.ts'
import type { Site } from '../core/site.ts'

/**
 * How the admin names an entry: by its first text field, like a title, in the
 * editing locale or else the default one, and by its id when that's empty.
 */
export function entryTitle(
  site: Site,
  collection: string,
  id: string,
  locale?: string,
) {
  const { fields } = site.schema.collections[collection] ?? { fields: {} }
  const titleField = Object.keys(fields).find(
    (key) => fields[key].type === 'text',
  )
  const file = site.objects.peek(contentKey(entryKey(collection, id)))
  if (!titleField || !file) return id
  let value: unknown = JSON.parse(file.text)[titleField]
  if (isLocaleMap(value)) {
    const i18n = site.schema.i18n as I18n | undefined
    value = (locale && value[locale]) || (i18n && value[i18n.defaultLocale])
  }
  return typeof value === 'string' && value ? value : id
}
