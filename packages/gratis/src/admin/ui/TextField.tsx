import { useId } from 'react'

const control =
  'w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 dark:border-gray-600 dark:bg-gray-900 aria-invalid:border-red-600'

export interface TextFieldProps {
  label: string
  value: string
  onChange(value: string): void
  multiline?: boolean
  dirty?: boolean
  error?: string
  /** The locale a localized field shows, next to its label. */
  locale?: string
  placeholder?: string
  type?: 'text' | 'password'
}

export function TextField({
  label,
  value,
  onChange,
  multiline,
  dirty,
  error,
  locale,
  placeholder,
  type,
}: TextFieldProps) {
  const id = useId()
  const props = {
    id,
    value,
    placeholder,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
    className: control,
  }
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="flex items-center gap-2 font-medium">
        {label}
        {locale && (
          <span className="rounded bg-gray-100 px-1 text-xs font-normal text-gray-600 uppercase dark:bg-gray-800 dark:text-gray-300">
            {locale}
          </span>
        )}
        {dirty && (
          <span
            className="size-1.5 rounded-full bg-amber-500"
            title="Unsaved change"
          />
        )}
      </label>
      {multiline ? (
        <textarea
          {...props}
          rows={4}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          {...props}
          type={type}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}
