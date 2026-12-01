import type { AstroConfig, MiddlewareHandler } from 'astro'

import {
  isMultilingual,
  localeOf,
  localePrefix,
  localize,
  type I18n,
} from '../core/locale.ts'
import { formatValue } from '../core/template/sentinels.ts'
import { state } from './state.ts'
import { isTemplateMode } from './template-mode.ts'

/** Gratis's view of Astro's i18n config: a locale is its path segment. */
export function i18nOf(config: AstroConfig['i18n']): I18n | undefined {
  if (!config) return undefined
  const routing = config.routing
  return {
    locales: config.locales.map((locale) =>
      typeof locale === 'string' ? locale : locale.path,
    ),
    defaultLocale: config.defaultLocale,
    prefixDefaultLocale:
      typeof routing === 'object' && routing.prefixDefaultLocale === true,
  }
}

/**
 * Runs every page render with the page's locale in an async context, which the
 * getters' entries read their localized fields in. The locale is derived from
 * the page's path, the same way routes.json derives it, so it doesn't depend on
 * Astro's i18n routing or on how the page names its `lang` param.
 */
export const onRequest: MiddlewareHandler = (context, next) => {
  const { i18n, locale } = state()
  if (!i18n) return next()
  return locale.run(localeOf(i18n, context.url.pathname), next)
}

/** The locale of the page being rendered. */
const pageLocale = () => {
  const { i18n, locale } = state()
  return i18n && (locale.getStore() ?? i18n.defaultLocale)
}

/**
 * Adds the fields to `entry` as getters that resolve a localized field when
 * it's read rather than now, because a page may get its entry from
 * getStaticPaths, which runs before any page and so outside every page's
 * locale.
 */
export function withLocalizedFields<T extends object>(
  entry: T,
  fields: Record<string, unknown>,
) {
  const { i18n } = state()
  if (!isMultilingual(i18n)) return Object.assign(entry, fields)
  for (const [key, value] of Object.entries(fields))
    Object.defineProperty(entry, key, {
      enumerable: true,
      get: () => localize(value, pageLocale()!, i18n),
    })
  return entry
}

/**
 * The fields queries compare, in the page's locale, because the renderer runs a
 * page's queries in its locale too.
 */
export function fieldsInLocale(fields: Record<string, unknown>) {
  const { i18n } = state()
  if (!isMultilingual(i18n)) return fields
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      localize(value, pageLocale()!, i18n),
    ]),
  )
}

/**
 * The `lang` param of every locale, for a route like `[...lang]/about.astro` to
 * build a page per locale: `undefined` for an unprefixed default locale and
 * `'es'` for Spanish. The template pass builds one page per route, in the
 * default locale, since the template carries no locale.
 */
export function locales(): (string | undefined)[] {
  const { i18n } = state()
  if (!i18n) return [undefined]
  const params = i18n.locales.map(
    (locale) => localePrefix(i18n, locale).slice(1) || undefined,
  )
  return isTemplateMode()
    ? [params[i18n.locales.indexOf(i18n.defaultLocale)]]
    : params
}

/** The page's locale, like `es`, or undefined when the site has no i18n. */
export function currentLocale(): string | undefined {
  if (isTemplateMode() && state().i18n)
    return formatValue({ scope: 'page', field: 'locale' })
  return pageLocale()
}

/**
 * `path` in `locale`, by default the page's: `/about` is `/es/about` in
 * Spanish, and `/` is `/es/`. The prefix is prepended as it is, because the
 * template pass can only prepend a sentinel.
 */
export function localePath(path: string, locale?: string): string {
  const { i18n } = state()
  if (!i18n) return path
  if (locale) return localePrefix(i18n, locale) + path
  if (isTemplateMode())
    return formatValue({ scope: 'page', field: 'prefix' }) + path
  return localePrefix(i18n, pageLocale()!) + path
}
