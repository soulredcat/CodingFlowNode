import { Fragment, type CSSProperties } from 'react'

const leading = 1.15
// Width of one character of the monospaced font, relative to its size.
const advance = 0.6

// Break names where a reader expects it: after a separator or before a capital.
const partsOf = (name: string) => name.split(/(?<=[\s_./\\:-])|(?<=[a-z0-9])(?=[A-Z])/)

// A long path such as std::fs::File::open() keeps its last two steps on a small map.
function shorten(name: string) {
  const steps = name.split('::')
  return steps.length > 2 ? steps.slice(-2).join('::') : name
}

function linesAt(parts: string[], room: number) {
  let lines = 1
  let used = 0
  for (const part of parts) {
    const size = part.trimEnd().length
    if (size > room) return Infinity
    if (used + size > room) {
      lines++
      used = 0
    }
    used += part.length
  }
  return lines
}

// Largest size at which the whole name fits into a card, on one or two lines.
export function fit(name: string, width: number, height: number) {
  const parts = partsOf(name)
  for (let size = 38; size > 17; size--) {
    const lines = linesAt(parts, Math.floor(width / (size * advance)))
    if (lines <= 2 && lines * size * leading <= height) return size
  }
  return 17
}

// A small map only shows names, as large as the zoom level asks for and the card allows.
export function Name({ children, width, height }: { children: string; width: number; height: number }) {
  const short = shorten(children)
  const path = children.slice(0, children.length - short.length)
  return (
    <strong style={{ '--fit': fit(short, width, height) + 'px' } as CSSProperties}>
      {path && <em>{path}</em>}
      {partsOf(short).map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </strong>
  )
}
