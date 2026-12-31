// A browser only hands out later versions of a file through a handle, which not every browser offers.
export type Handle = { getFile(): Promise<File> }
type Picker = { showOpenFilePicker?: (options: object) => Promise<Handle[]> }

export const canFollow = () => !!(window as Picker).showOpenFilePicker

// Ask for a file. The answer is empty when the dialog was closed.
export async function pick(): Promise<Handle[]> {
  const types = [{ description: 'Code map', accept: { 'application/json': ['.json'] } }]
  try {
    return await (window as Picker).showOpenFilePicker!({ types, multiple: true })
  } catch (error) {
    if ((error as Error).name === 'AbortError') return []
    throw error
  }
}

// The project file of a map: shop.json has shop.project.json.
export const isProject = (name: string) => name.toLowerCase().endsWith('.project.json')
export const baseOf = (name: string) => name.replace(/(\.project)?\.\w+$/i, '')

// The handle has to be requested while the drop is still being handled.
export async function dropped(item: DataTransferItem): Promise<Handle | undefined> {
  const source = item as DataTransferItem & { getAsFileSystemHandle?: () => Promise<Handle | null> }
  const handle = await source.getAsFileSystemHandle?.().catch(() => null)
  return handle && 'getFile' in handle ? handle : undefined
}

const stampOf = (file: File) => file.lastModified + ':' + file.size

// Report every new version of a file once nobody writes to it any more. Returns a function that stops.
export function follow(handle: Handle, first: File, changed: (file: File) => Promise<void>) {
  let known = stampOf(first)
  let last = known
  let busy = false
  const look = async () => {
    if (busy) return
    busy = true
    try {
      const file = await handle.getFile()
      const stamp = stampOf(file)
      if (stamp !== known && stamp === last) {
        known = stamp
        await changed(file)
      }
      last = stamp
    } catch {
      // The file is being replaced or was removed. Look again later.
    } finally {
      busy = false
    }
  }
  const timer = setInterval(look, 700)
  return () => clearInterval(timer)
}
