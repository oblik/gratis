import { z } from 'astro/zod'

import type { Field, LayoutNode } from '../core/schema.ts'
import { localizedByDefault } from '../core/schema.ts'

// Fields as a content config declares them: the label defaults to the field's
// name, and `localized` to the type's default.

interface Base {
  label?: string
}
interface Translatable extends Base {
  /** Whether each locale has its own value, once the site has several. */
  localized?: boolean
}
export interface TextConfig extends Translatable {
  type: 'text'
  multiline?: boolean
}
export interface MarkdownConfig extends Translatable {
  type: 'markdown'
}
export interface ImageConfig extends Translatable {
  type: 'image'
}
export interface BooleanConfig extends Base {
  type: 'boolean'
}
export interface SelectConfig<O extends string = string> extends Base {
  type: 'select'
  options: readonly O[]
}
export interface ReferenceConfig<
  C extends string = string,
  M extends boolean = boolean,
> extends Base {
  type: 'reference'
  collection: C
  multiple?: M
}
export type ItemConfig =
  | TextConfig
  | MarkdownConfig
  | ImageConfig
  | BooleanConfig
  | SelectConfig
  | ReferenceConfig
export interface ListConfig<
  I extends Record<string, ItemConfig> = Record<string, ItemConfig>,
> extends Base {
  type: 'list'
  fields: I
}
export type FieldConfig = ItemConfig | ListConfig

export interface RowConfig<F extends SchemaConfig = SchemaConfig> {
  type: 'row'
  fields: F
}
export interface SectionConfig<F extends SchemaConfig = SchemaConfig> {
  type: 'section'
  label: string
  fields: F
}
export interface TabsConfig<
  T extends Record<string, SchemaConfig> = Record<string, SchemaConfig>,
> {
  type: 'tabs'
  tabs: T
}
export type LayoutConfig = RowConfig | SectionConfig | TabsConfig
/** A collection's fields, some of them maybe grouped for the form. */
export type SchemaConfig = { [key: string]: FieldConfig | LayoutConfig }

export const text = (options: Omit<TextConfig, 'type'> = {}): TextConfig => ({
  type: 'text',
  ...options,
})

/** Stored as Markdown; a page gets it as HTML, for `set:html`. */
export const markdown = (
  options: Omit<MarkdownConfig, 'type'> = {},
): MarkdownConfig => ({ type: 'markdown', ...options })

/** An upload's path, like `/uploads/photo-1a2b3c4d.webp`, for `<img src>`. */
export const image = (
  options: Omit<ImageConfig, 'type'> = {},
): ImageConfig => ({ type: 'image', ...options })

export const boolean = (
  options: Omit<BooleanConfig, 'type'> = {},
): BooleanConfig => ({ type: 'boolean', ...options })

export const select = <const O extends string>(
  options: readonly O[],
  config: Omit<SelectConfig, 'type' | 'options'> = {},
): SelectConfig<O> => ({ type: 'select', options, ...config })

/**
 * The id of an entry of `collection`, or with `multiple`, a list of them. A
 * page reads the entry itself. Overloads rather than a type parameter for
 * `multiple`, which a schema's object literal would otherwise widen.
 */
export function reference<C extends string>(
  collection: C,
  config: Base & { multiple: true },
): ReferenceConfig<C, true>
export function reference<C extends string>(
  collection: C,
  config?: Base & { multiple?: false },
): ReferenceConfig<C, false>
export function reference(
  collection: string,
  config: Base & { multiple?: boolean } = {},
): ReferenceConfig {
  return { type: 'reference', collection, ...config }
}

/** A repeater: a list of items with `fields` each, which can't be lists. */
export const list = <I extends Record<string, ItemConfig>>(
  fields: I,
  config: Base = {},
): ListConfig<I> => ({ type: 'list', fields, ...config })

/** Fields side by side in the form. */
export const row = <F extends SchemaConfig>(fields: F): RowConfig<F> => ({
  type: 'row',
  fields,
})

/** Fields under a heading in the form. */
export const section = <F extends SchemaConfig>(
  label: string,
  fields: F,
): SectionConfig<F> => ({ type: 'section', label, fields })

/** Fields in tabs, by tab label. */
export const tabs = <T extends Record<string, SchemaConfig>>(
  tabs: T,
): TabsConfig<T> => ({ type: 'tabs', tabs })

const isLayout = (config: FieldConfig | LayoutConfig): config is LayoutConfig =>
  config.type === 'row' || config.type === 'section' || config.type === 'tabs'

/** Every field, out of its groups, in the order they're declared. */
export function flatFields(schema: SchemaConfig): Record<string, FieldConfig> {
  const fields: Record<string, FieldConfig> = {}
  for (const [key, config] of Object.entries(schema)) {
    if (!isLayout(config)) {
      if (key in fields)
        throw new Error(`gratis: the field ${key} is declared twice`)
      fields[key] = config
    } else
      for (const group of config.type === 'tabs'
        ? Object.values(config.tabs)
        : [config.fields])
        for (const [name, field] of Object.entries(flatFields(group))) {
          if (name in fields)
            throw new Error(`gratis: the field ${name} is declared twice`)
          fields[name] = field
        }
  }
  return fields
}

/** The form's layout, or undefined when no field is grouped. */
export function layoutOf(schema: SchemaConfig): LayoutNode[] | undefined {
  const nodes = (schema: SchemaConfig): LayoutNode[] =>
    Object.entries(schema).map(([key, config]) => {
      if (!isLayout(config)) return key
      if (config.type === 'row')
        return { type: 'row', children: nodes(config.fields) }
      if (config.type === 'section')
        return {
          type: 'section',
          label: config.label,
          children: nodes(config.fields),
        }
      return {
        type: 'tabs',
        tabs: Object.entries(config.tabs).map(([label, fields]) => ({
          label,
          children: nodes(fields),
        })),
      }
    })
  return Object.values(schema).some(isLayout) ? nodes(schema) : undefined
}

export const readable = (key: string) =>
  key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())

const isTranslatable = (config: FieldConfig) =>
  (config.type === 'text' ||
    config.type === 'markdown' ||
    config.type === 'image') &&
  (config.localized ?? localizedByDefault(config.type))

/**
 * The field as schema.json has it. `locales` is how many the site has: with
 * one, nothing is localized.
 */
export function compileField(
  key: string,
  config: FieldConfig,
  locales: number,
): Field {
  const { label = readable(key) } = config
  const localized = locales > 1 && isTranslatable(config) ? true : undefined
  const field: Record<string, unknown> = { ...config, label, localized }
  if (config.type === 'list')
    field.fields = Object.fromEntries(
      Object.entries(config.fields).map(([name, item]) => [
        name,
        compileField(name, item, locales),
      ]),
    )
  if (config.type === 'select') field.options = [...config.options]
  // JSON drops what's undefined, like an unset `multiline`.
  return JSON.parse(JSON.stringify(field))
}

// The types of what an entry stores, and what a page reads.

declare const REF: unique symbol
/** A reference's stored id, which a page reads as the entry of `C`. */
export type Ref<C extends string> = string & { readonly [REF]: C }

type Item<I extends Record<string, ItemConfig>> = {
  [K in keyof I]: ValueOf<I[K]>
}
export type ValueOf<F> =
  F extends ReferenceConfig<infer C>
    ? F extends { multiple?: false }
      ? Ref<C>
      : Ref<C>[]
    : F extends ListConfig<infer I>
      ? Item<I>[]
      : F extends BooleanConfig
        ? boolean
        : F extends SelectConfig<infer O>
          ? O
          : string

type UnionToIntersection<U> = (
  U extends unknown ? (u: U) => void : never
) extends (i: infer I) => void
  ? I
  : never

/** The fields out of their groups, as a type. */
export type Flat<S> = {
  [K in keyof S as S[K] extends LayoutConfig ? never : K]: S[K]
} & UnionToIntersection<
  {
    [K in keyof S]: S[K] extends RowConfig<infer F> | SectionConfig<infer F>
      ? Flat<F>
      : S[K] extends TabsConfig<infer T>
        ? UnionToIntersection<{ [L in keyof T]: Flat<T[L]> }[keyof T]>
        : never
  }[keyof S]
>

/**
 * The zod schema of each field, so entries are typed per field rather than as a
 * record. A localized field is typed as its value in one locale, which is what
 * the getters return, but it's stored as a locale map.
 */
export type Shape<S extends SchemaConfig> = {
  [K in keyof Flat<S>]: z.ZodType<ValueOf<Flat<S>[K]>>
}

const orByLocale = (value: z.ZodType) =>
  z.union([value, z.record(z.string(), value)])

/** So `astro check` and Astro's generated types keep working. */
export function zodOf(config: FieldConfig): z.ZodType {
  const scalar = (() => {
    switch (config.type) {
      case 'boolean':
        return z.boolean()
      case 'select':
        return z.enum(config.options as [string, ...string[]])
      case 'reference':
        return config.multiple ? z.array(z.string()) : z.string()
      case 'list':
        return z.array(
          z.object(
            Object.fromEntries(
              Object.entries(config.fields).map(([key, item]) => [
                key,
                zodOf(item).optional(),
              ]),
            ),
          ),
        )
      default:
        return z.string()
    }
  })()
  return isTranslatable(config) ? orByLocale(scalar) : scalar
}
