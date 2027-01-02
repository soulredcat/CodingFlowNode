import { Check, Copy } from 'lucide-react'
import { useState, type ReactNode } from 'react'

type Props = { link: string; fail: (e: unknown) => void; children: ReactNode; label?: string }

// The app never goes online, so an address is there to be copied.
export function CopyLink({ link, fail, children, label }: Props) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="copy-link"
      title={'Copy ' + link}
      aria-label={label && label + '. Copy the link'}
      onClick={() =>
        void navigator.clipboard.writeText(link).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }, fail)
      }
    >
      <span>{children}</span>
      {copied ? <Check className="mint" aria-label="Copied" /> : <Copy />}
    </button>
  )
}
