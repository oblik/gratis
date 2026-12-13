import {
  entryKey,
  hasLangParam,
  json,
  parseKey,
  templateId,
  type EntryKey,
  type ObjectKey,
  type PagePath,
  type TemplateId,
} from './bucket.ts'
import {
  localeOf,
  localizeFile,
  localizePath,
  unlocalizeFile,
  type I18n,
} from './locale.ts'
import type { RouteBinding } from './schema.ts'
import type { Deps } from './template/render.ts'

export interface Page {
  template: TemplateId
  file: ObjectKey
  /** A dynamic route's page's own entry: the one its `route` sentinels read. */
  entry?: EntryKey
  /** Set when the site has `i18n`. */
  locale?: string
  deps: Deps
  /** When the page was last rendered, or `''` if it hasn't been yet. */
  updated: string
}
export interface Routes {
  /** The build that wrote this file, for debugging a deployed site. */
  build?: { at: string; commit?: string }
  pages: Record<PagePath, Page>
  /** Queued by a save in progress, or by an interrupted one. */
  _pending: PagePath[]
}

/**
 * The text of routes.json, its pages sorted by path. Nothing depends on the
 * order, but developers read the file: without sorting, pages would follow
 * Astro's route order and then the order they were added in, and shift between
 * builds.
 */
export const routesJson = (routes: Routes) =>
  json({
    ...routes,
    pages: Object.fromEntries(
      Object.entries(routes.pages).sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  })

/**
 * A page that hasn't been rendered yet: all it is known to read is its own
 * entry.
 */
const unrendered = (
  template: TemplateId,
  file: ObjectKey,
  entry?: EntryKey,
  locale?: string,
): Page => ({
  template,
  file,
  ...(entry && { entry }),
  ...(locale && { locale }),
  deps: { entries: entry ? [entry] : [], collections: {} },
  updated: '',
})

/** An entry's pages from one bound route: one per locale if it's localized. */
function bindRoute(
  template: string,
  binding: RouteBinding,
  id: string,
  i18n: I18n | undefined,
): Record<string, Page> {
  const at = (s: string) => s.replace(`[${binding.param}]`, id)
  const path = at(template)
  const file = at(binding.file)
  const entry = entryKey(binding.collection, id)
  if (!i18n) return { [path]: unrendered(template, file, entry) }
  const locales = binding.localized ? i18n.locales : [localeOf(i18n, path)]
  return Object.fromEntries(
    locales.map((locale) =>
      binding.localized
        ? [
            localizePath(i18n, path, locale),
            unrendered(
              template,
              localizeFile(i18n, file, locale),
              entry,
              locale,
            ),
          ]
        : [path, unrendered(template, file, entry, locale)],
    ),
  )
}

export function entryPages(
  bindings: Record<string, RouteBinding>,
  collection: string,
  id: string,
  i18n?: I18n,
): Record<string, Page> {
  const pages: Record<string, Page> = {}
  for (const [template, binding] of Object.entries(bindings))
    if (binding.collection === collection)
      Object.assign(pages, bindRoute(template, binding, id, i18n))
  return pages
}

/**
 * Every page of a built site, none rendered yet. `built` maps each route
 * pattern to the files the build wrote for it, which are one per locale for a
 * pattern with a `lang` param. A bound route instead gets its pages from the
 * ids in `ids`. A dynamic route that isn't bound to a collection can't be
 * rendered by the editor, so it's returned in `unbound` instead.
 */
export function listPages(
  built: Record<string, string[]>,
  bindings: Record<string, RouteBinding>,
  ids: Record<string, string[]>,
  i18n?: I18n,
): { pages: Record<string, Page>; unbound: string[] } {
  const pages: Record<string, Page> = {}
  const unbound: string[] = []
  for (const [pattern, files] of Object.entries(built)) {
    const template = templateId(pattern)
    const binding = bindings[template]
    if (binding)
      for (const id of ids[binding.collection] ?? [])
        Object.assign(pages, bindRoute(template, binding, id, i18n))
    else if (template.includes('[')) unbound.push(pattern)
    else
      for (const file of files) {
        if (!i18n) {
          pages[template] = unrendered(template, file)
          continue
        }
        // A pattern without a `lang` param is one page, whose locale is in
        // its path if anywhere, like `/es/about`.
        const localized = hasLangParam(pattern)
        const locale = localeOf(i18n, localized ? file : pattern)
        const path = localized ? localizePath(i18n, template, locale) : pattern
        pages[path] = unrendered(template, file, undefined, locale)
      }
  }
  return { pages, unbound }
}

/** The binding's file without the locale the template pass built it in. */
export const unlocalizedBinding = (
  binding: RouteBinding,
  pattern: string,
  i18n: I18n | undefined,
): RouteBinding =>
  i18n && hasLangParam(pattern)
    ? { ...binding, file: unlocalizeFile(i18n, binding.file), localized: true }
    : binding

export const ownPages = (routes: Routes, key: string) =>
  Object.keys(routes.pages).filter((path) => routes.pages[path].entry === key)

/**
 * The pages a change to an entry has to re-render: the ones that read it, and
 * the ones that query its collection by one of `fields`. Without `fields`, any
 * query of the collection counts: a new or deleted entry can change every
 * query's result.
 */
export function dependents(routes: Routes, key: string, fields?: string[]) {
  const { collection } = parseKey(key)
  return Object.keys(routes.pages).filter((path) => {
    const { deps } = routes.pages[path]
    const queried = deps.collections[collection]
    return (
      deps.entries.includes(key) ||
      (queried != null &&
        (!fields || queried.some((field) => fields.includes(field))))
    )
  })
}

/**
 * What deleting an entry touches: its own pages, and the others that read or
 * query it.
 */
export function affectedBy(routes: Routes, key: string) {
  const own = ownPages(routes, key)
  return {
    own,
    others: dependents(routes, key).filter((path) => !own.includes(path)),
  }
}
