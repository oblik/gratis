import { useState } from 'react'

import type { Cache } from '../../core/storage.ts'
import { upload } from '../../core/uploads.ts'
import { prepareImage } from '../images.ts'
import { Button } from '../ui/Button.tsx'

/** The upload happens on choosing a file, so a save only writes its path. */
export function ImageInput({
  id,
  value,
  onChange,
  objects,
  ...aria
}: {
  id: string
  value: string
  onChange(path: string): void
  objects: Cache
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}) {
  const [status, setStatus] = useState<string | null>(null)

  async function choose(file: File | undefined) {
    if (!file) return
    try {
      setStatus('Uploading…')
      const { name, type, bytes } = await prepareImage(file)
      onChange(await upload(objects, name, bytes, type))
      setStatus(null)
    } catch (error) {
      setStatus(`Upload failed: ${(error as Error).message}`)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {value ? (
        <img
          src={value}
          alt=""
          className="size-20 rounded-md border border-gray-200 object-cover dark:border-gray-700"
        />
      ) : (
        <span className="grid size-20 place-items-center rounded-md border border-dashed border-gray-300 text-sm text-gray-500 dark:border-gray-600">
          None
        </span>
      )}
      <div className="grid gap-1.5">
        <input
          id={id}
          type="file"
          accept="image/*"
          onChange={(event) => {
            void choose(event.target.files?.[0])
            event.target.value = ''
          }}
          className="text-sm file:mr-2 file:rounded-md file:border file:border-gray-300 file:bg-transparent file:px-3 file:py-1.5 file:font-medium dark:file:border-gray-600"
          {...aria}
        />
        {value && (
          <Button onClick={() => onChange('')} className="justify-self-start">
            Remove
          </Button>
        )}
        {status && <p className="text-sm text-gray-500">{status}</p>}
      </div>
    </div>
  )
}
