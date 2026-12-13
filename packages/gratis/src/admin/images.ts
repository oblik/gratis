// Photos straight from a phone are several megabytes, so an image is scaled
// down and re-encoded as WebP in the browser before it's uploaded. SVGs, GIFs
// (which may be animated) and images that wouldn't get smaller are uploaded as
// they are.

const MAX_SIDE = 2400
const QUALITY = 0.85
const KEEP = new Set(['image/svg+xml', 'image/gif'])

export interface Prepared {
  name: string
  type: string
  bytes: Uint8Array<ArrayBuffer>
}

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

export async function prepareImage(file: File): Promise<Prepared> {
  const original = {
    name: file.name,
    type: file.type,
    bytes: await bytesOf(file),
  }
  if (KEEP.has(file.type) || !file.type.startsWith('image/')) return original
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = new OffscreenCanvas(
      Math.round(bitmap.width * scale),
      Math.round(bitmap.height * scale),
    )
    canvas
      .getContext('2d')!
      .drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const webp = await canvas.convertToBlob({
      type: 'image/webp',
      quality: QUALITY,
    })
    if (webp.type !== 'image/webp' || webp.size >= file.size) return original
    return {
      name: file.name.replace(/\.[^.]*$/, '') + '.webp',
      type: 'image/webp',
      bytes: await bytesOf(webp),
    }
  } catch {
    return original
  }
}
