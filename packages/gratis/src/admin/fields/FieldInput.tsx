// One input per field type. A localized field shows and edits its value in the
// editing locale; clearing a translation other than the default locale's
// removes it, so the page falls back to the default locale's value.

import { getRouteApi } from '@tanstack/react-router'
import { useId } from 'react'

import { isLocaleMap } from '../../core/locale.ts'
import { equal, type Field } from '../../core/schema.ts'
import { useEditingLocale } from '../locale.tsx'
import { Checkbox } from '../ui/Checkbox.tsx'
import { control, FieldShell } from '../ui/Field.tsx'
import { ImageInput } from './ImageInput.tsx'
import { ListInput } from './ListInput.tsx'
import { MarkdownEditor } from './MarkdownEditor.tsx'
import { ReferenceInput } from './ReferenceInput.tsx'

const route = getRouteApi('/_app')

export interface FieldInputProps {
  field: Field
  value: unknown
  saved: unknown
  error?: string
  onChange(value: unknown): void
}

export function FieldInput(props: FieldInputProps) {
  const { field, value, saved, onChange } = props
  const { i18n, locale } = useEditingLocale()
  if (!(i18n && field.localized && isLocaleMap(value)))
    return <Widget {...props} dirty={!equal(value, saved)} />
  const translations = isLocaleMap(saved) ? saved : {}
  const fallback = locale !== i18n.defaultLocale
  return (
    <Widget
      {...props}
      value={value[locale]}
      locale={locale}
      fallback={fallback ? value[i18n.defaultLocale] : undefined}
      dirty={!equal(value[locale], translations[locale])}
      onChange={(next) => {
        const { [locale]: _, ...others } = value
        onChange(
          (next === '' || next == null) && fallback
            ? others
            : { ...value, [locale]: next },
        )
      }}
    />
  )
}

function Widget({
  field,
  value,
  saved,
  error,
  onChange,
  dirty,
  locale,
  fallback,
}: FieldInputProps & {
  dirty: boolean
  locale?: string
  /** The default locale's value, which shows when this one is empty. */
  fallback?: unknown
}) {
  const id = useId()
  const { site } = route.useRouteContext()
  const text = (value: unknown) => (value == null ? '' : String(value))
  const shell = {
    id,
    label: field.label,
    locale,
    dirty,
    error,
    hint:
      fallback !== undefined && !value && field.type !== 'text'
        ? 'Empty: the page shows the default locale’s.'
        : undefined,
  }
  const aria = {
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  }

  switch (field.type) {
    case 'boolean':
      return (
        <Checkbox
          label={field.label}
          checked={value === true}
          onChange={onChange}
          dirty={dirty}
          error={error}
        />
      )
    case 'text':
      return (
        <FieldShell {...shell}>
          {field.multiline ? (
            <textarea
              id={id}
              rows={4}
              value={text(value)}
              placeholder={fallback ? text(fallback) : undefined}
              onChange={(event) => onChange(event.target.value)}
              className={control}
              {...aria}
            />
          ) : (
            <input
              id={id}
              value={text(value)}
              placeholder={fallback ? text(fallback) : undefined}
              onChange={(event) => onChange(event.target.value)}
              className={control}
              {...aria}
            />
          )}
        </FieldShell>
      )
    case 'markdown':
      return (
        <FieldShell {...shell}>
          <MarkdownEditor
            // A new editor per locale, since it owns its document.
            key={locale}
            id={id}
            value={text(value)}
            onChange={onChange}
            {...aria}
          />
        </FieldShell>
      )
    case 'select':
      return (
        <FieldShell {...shell}>
          <select
            id={id}
            value={text(value)}
            onChange={(event) => onChange(event.target.value)}
            className={control}
            {...aria}
          >
            {!field.options.includes(text(value)) && (
              <option value={text(value)}>{text(value) || '—'}</option>
            )}
            {field.options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </FieldShell>
      )
    case 'image':
      return (
        <FieldShell {...shell}>
          <ImageInput
            id={id}
            value={text(value)}
            onChange={onChange}
            objects={site.objects}
            {...aria}
          />
        </FieldShell>
      )
    case 'reference':
      return (
        <FieldShell {...shell} as={field.multiple ? 'fieldset' : 'label'}>
          <ReferenceInput
            id={id}
            field={field}
            value={value}
            onChange={onChange}
            {...aria}
          />
        </FieldShell>
      )
    case 'list':
      return (
        <FieldShell {...shell} as="fieldset">
          <ListInput
            field={field}
            value={value}
            saved={saved}
            onChange={onChange}
          />
        </FieldShell>
      )
  }
}
