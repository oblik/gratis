import { editableFields } from '../../core/locale.ts'
import { emptyFields, type Fields, type ListField } from '../../core/schema.ts'
import { useEditingLocale } from '../locale.tsx'
import { Button } from '../ui/Button.tsx'
import { FieldInput } from './FieldInput.tsx'

/** A repeater: each item is a group of the list's fields. */
export function ListInput({
  field,
  value,
  saved,
  onChange,
}: {
  field: ListField
  value: unknown
  saved: unknown
  onChange(value: Fields[]): void
}) {
  const { i18n } = useEditingLocale()
  const items = Array.isArray(value) ? (value as Fields[]) : []
  const savedItems = Array.isArray(saved) ? (saved as Fields[]) : []
  const set = (index: number, item: Fields) =>
    onChange(items.map((other, i) => (i === index ? item : other)))
  const move = (index: number, by: number) => {
    const next = [...items]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    onChange(next)
  }

  return (
    <div className="grid gap-3">
      {items.map((item, index) => (
        <div
          key={index}
          className="grid gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700"
        >
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <span className="mr-auto">Item {index + 1}</span>
            <Button
              onClick={() => move(index, -1)}
              disabled={index === 0}
              aria-label={`Move item ${index + 1} up`}
            >
              ↑
            </Button>
            <Button
              onClick={() => move(index, 1)}
              disabled={index === items.length - 1}
              aria-label={`Move item ${index + 1} down`}
            >
              ↓
            </Button>
            <Button
              onClick={() => onChange(items.filter((_, i) => i !== index))}
              className="text-red-600"
            >
              Remove
            </Button>
          </div>
          {Object.entries(field.fields).map(([name, sub]) => (
            <FieldInput
              key={name}
              field={sub}
              value={item[name]}
              saved={savedItems[index]?.[name]}
              onChange={(next) => set(index, { ...item, [name]: next })}
            />
          ))}
        </div>
      ))}
      <Button
        onClick={() =>
          onChange([
            ...items,
            editableFields(field.fields, emptyFields(field.fields), i18n),
          ])
        }
        className="justify-self-start"
      >
        Add {items.length ? 'another' : 'an item'}
      </Button>
    </div>
  )
}
