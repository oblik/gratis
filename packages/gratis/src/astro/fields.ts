import { z } from 'astro/zod'

import { isLocaleMap } from '../core/locale.ts'
import type { Field } from '../core/schema.ts'

/**
 * A field as declared in the config: the label is optional and defaults to the
 * field's name.
 */
export type FieldConfig = Field extends infer F
  ? F extends Field
    ? Omit<F, 'label'> & { label?: string }
    : never
  : never

/**
 * Text is localized unless `localized` is false, once the site has several
 * locales.
 */
export const text = ({
  label,
  localized,
  multiline,
}: {
  label?: string
  localized?: boolean
  multiline?: boolean
} = {}): Extract<FieldConfig, { type: 'text' }> => ({
  type: 'text',
  label,
  localized,
  multiline,
})

export const boolean = ({ label }: { label?: string } = {}): Extract<
  FieldConfig,
  { type: 'boolean' }
> => ({
  type: 'boolean',
  label,
})

/**
 * So `astro check` and Astro's generated types keep working. A localized field
 * is typed as its value in one locale, which is what the getters return, but
 * it's stored as a locale map.
 */
export const zodSchemas = {
  text: ({ localized }: { localized?: boolean }): z.ZodType<string> =>
    localized === false
      ? z.string()
      : z.custom<string>(
          (value) =>
            typeof value === 'string' ||
            (isLocaleMap(value) &&
              Object.values(value).every((text) => typeof text === 'string')),
          'Expected text, or text by locale',
        ),
  boolean: (_: object): z.ZodType<boolean> => z.boolean(),
}

/** Whether a field holds a locale map on a site with `locales`. */
export const isLocalized = (field: FieldConfig, locales: number) =>
  locales > 1 && field.type === 'text' && field.localized !== false

/**
 * The zod schema of each field, so entries are typed per field rather than as a
 * record.
 */
export type Shape<F extends Record<string, FieldConfig>> = {
  [K in keyof F]: ReturnType<(typeof zodSchemas)[F[K]['type']]>
}
