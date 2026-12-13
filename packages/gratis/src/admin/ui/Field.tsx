import type { ReactNode } from 'react'

/** A field's label, with its locale and an unsaved-change dot, and its error. */
export function FieldShell({
  id,
  label,
  locale,
  dirty,
  error,
  hint,
  as = 'label',
  children,
}: {
  id: string
  label: string
  locale?: string
  dirty?: boolean
  error?: string
  hint?: string
  /** A group of controls is a fieldset, whose legend labels them all. */
  as?: 'label' | 'fieldset'
  children: ReactNode
}) {
  const heading = (
    <>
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
    </>
  )
  const footer = (
    <>
      {hint && <p className="text-sm text-gray-500">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-600">
          {error}
        </p>
      )}
    </>
  )
  if (as === 'fieldset')
    return (
      <fieldset
        className="grid min-w-0 gap-1"
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <legend className="mb-1 flex items-center gap-2 font-medium">
          {heading}
        </legend>
        {children}
        {footer}
      </fieldset>
    )
  return (
    <div className="grid min-w-0 gap-1">
      <label
        id={`${id}-label`}
        htmlFor={id}
        className="flex items-center gap-2 font-medium"
      >
        {heading}
      </label>
      {children}
      {footer}
    </div>
  )
}

export const control =
  'w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 dark:border-gray-600 dark:bg-gray-900 aria-invalid:border-red-600'
