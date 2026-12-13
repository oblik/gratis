import { fileURLToPath } from 'node:url'

import type { Loader } from 'astro/loaders'
import { z } from 'astro/zod'

import { parseKey } from '../core/bucket.ts'
import type { Collection } from '../core/schema.ts'
import {
  compileField,
  flatFields,
  layoutOf,
  readable,
  zodOf,
  type SchemaConfig,
  type Shape,
} from './fields.ts'
import { i18nOf } from './locales.ts'
import { readContent, repoContent } from './repo.ts'
import { register } from './state.ts'
import { anyFields, isTemplateMode, singleEntry } from './template-mode.ts'

export const file = (path: string) => ({ kind: 'file' as const, path })

/** One file per entry: JSON, or Markdown with the fields in its frontmatter. */
export function glob({ pattern, base }: { pattern: string; base: string }) {
  if (pattern !== '*.json' && pattern !== '*.md')
    throw new Error('gratis: glob() supports only the patterns *.json and *.md')
  return {
    kind: 'glob' as const,
    base,
    format: pattern === '*.md' ? ('markdown' as const) : undefined,
  }
}

/**
 * Counts defineCollection calls, which the content config makes in its own
 * order.
 */
let defineCalls = 0

export function defineCollection<S extends SchemaConfig>({
  single = false,
  loader,
  schema: declared,
}: {
  single?: boolean
  loader: ReturnType<typeof file> | ReturnType<typeof glob>
  schema: S
}) {
  if (single && loader.kind !== 'file')
    throw new Error('gratis: a single needs file()')
  const fields = flatFields(declared)
  const format = loader.kind === 'glob' ? loader.format : undefined
  if (format === 'markdown' && fields.body?.type !== 'markdown')
    throw new Error(
      'gratis: a collection of Markdown files needs a `body: markdown()` field, for the body',
    )
  const position = defineCalls++
  const source =
    loader.kind === 'file' ? loader.path : loader.base.replace(/\/?$/, '/')

  // The type is the real one either way: pages are written against real
  // entries.
  const schema = (isTemplateMode()
    ? anyFields(Object.keys(fields))
    : z.object(
        Object.fromEntries(
          Object.entries(fields).map(([key, field]) => [key, zodOf(field)]),
        ),
      )) as unknown as z.ZodObject<Shape<S>>

  return {
    // What Astro's own defineCollection sets for a collection with a loader.
    type: 'content_layer' as const,
    schema,
    loader: {
      name: 'gratis',
      async load({ collection: name, store, parseData, config, watcher }) {
        const locales = i18nOf(config.i18n)?.locales.length ?? 0
        const layout = layoutOf(declared)
        const collection: Collection = {
          single,
          label: readable(name),
          source,
          ...(format && { format }),
          fields: Object.fromEntries(
            Object.entries(fields).map(([key, field]) => [
              key,
              // A Markdown file has one body, so it can't be translated.
              compileField(
                key,
                format === 'markdown' && key === 'body'
                  ? { type: 'markdown', localized: false, label: field.label }
                  : field,
                locales,
              ),
            ]),
          ),
          ...(layout && { layout }),
        }
        register(name, position, collection)
        const root = config.root
        const path = fileURLToPath(new URL(source, root))
        const repo = repoContent(root, () => ({ [name]: collection }))
        const sync = async () => {
          store.clear()
          if (isTemplateMode()) {
            // A collection stores nothing: getCollection returns its
            // placeholder.
            if (single) {
              const data = singleEntry(name, Object.keys(fields))
              store.set({ id: name, data: await parseData({ id: name, data }) })
            }
            return
          }
          const content = await readContent(repo)
          if (single && !content[name])
            throw new Error(
              `gratis: ${source}, the content of ${name}, is missing`,
            )
          for (const [key, data] of Object.entries(content)) {
            const id = parseKey(key).id ?? name
            store.set({ id, data: await parseData({ id, data }) })
          }
        }
        await sync()
        // In dev, an admin save (or a hand edit) rewrites a file; reload it
        // like Astro's loaders do.
        watcher?.add(path)
        const reload = (changed: string) =>
          (loader.kind === 'file'
            ? changed === path
            : changed.startsWith(path) &&
              changed.endsWith(format === 'markdown' ? '.md' : '.json')) &&
          sync()
        for (const event of ['change', 'add', 'unlink'] as const)
          watcher?.on(event, reload)
      },
    } satisfies Loader,
  }
}
