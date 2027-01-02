import { useState } from 'react'

// Copies a text, and says for a moment that it worked.
export function useCopy(text: string, fail: (e: unknown) => void) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }, fail)
  return { copied, copy }
}
