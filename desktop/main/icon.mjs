import { Resvg } from '@resvg/resvg-js'
import { writeFileSync } from 'node:fs'
const glyph =
  '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#111c30"/><path d="M6 32 18 20l12 12-12 12Zm14 0L32 20l12 12-12 12Zm14 0L46 20l12 12-12 12Z" fill="none" stroke="#b1a2ff" stroke-width="3.2" stroke-linejoin="round"/></svg>'
writeFileSync('build/icon.png', new Resvg(glyph).render().asPng())
