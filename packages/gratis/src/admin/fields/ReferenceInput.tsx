import { getRouteApi } from '@tanstack/react-router'

import type { ReferenceField } from '../../core/schema.ts'
import { useEditingLocale } from '../locale.tsx'
import { control } from '../ui/Field.tsx'
import { entryTitle } from '../titles.ts'

const route = getRouteApi('/_app')

/**
 * One entry is a select. Several are checkboxes, and a list keeps the order
 * they were checked in, which is the order pages show them in.
 */
export function ReferenceInput({
  id,
  field,
  value,
  onChange,
  ...aria
}: {
  id: string
  field: ReferenceField
  value: unknown
  onChange(value: unknown): void
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}) {
  const { site } = route.useRouteContext()
  const { locale } = useEditingLocale()
  const ids = site.entries[field.collection] ?? []
  const title = (id: string) => entryTitle(site, field.collection, id, locale)

  if (!field.multiple) {
    const current = typeof value === 'string' ? value : ''
    return (
      <select
        id={id}
        value={current}
        onChange={(event) => onChange(event.target.value)}
        className={control}
        {...aria}
      >
        <option value="">—</option>
        {current && !ids.includes(current) && (
          <option value={current}>{current} (missing)</option>
        )}
        {ids.map((id) => (
          <option key={id} value={id}>
            {title(id)}
          </option>
        ))}
      </select>
    )
  }

  const chosen = Array.isArray(value) ? (value as string[]) : []
  if (!ids.length)
    return <p className="text-sm text-gray-500">No entries to choose from.</p>
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {ids.map((option) => (
        <label key={option} className="inline-flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={chosen.includes(option)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...chosen, option]
                  : chosen.filter((other) => other !== option),
              )
            }
            className="size-4 accent-blue-600"
          />
          {title(option)}
        </label>
      ))}
    </div>
  )
}
