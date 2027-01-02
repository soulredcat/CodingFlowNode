import { Check, Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { useCopy } from '../useCopy'

type Props = { link: string; fail: (e: unknown) => void; children: ReactNode; label?: string }

// The app never goes online, so an address is there to be copied.
export function CopyLink({ link, fail, children, label }: Props) {
  const { copied, copy } = useCopy(link, fail)
  return (
    <button
      className="copy-link"
      title={'Copy ' + link}
      aria-label={label && label + '. Copy the link'}
      onClick={copy}
    >
      <span>{children}</span>
      {copied ? <Check className="mint" aria-label="Copied" /> : <Copy />}
    </button>
  )
}
