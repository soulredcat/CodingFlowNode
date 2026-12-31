const { lstat } = require('node:fs/promises')

const pause = (time) => new Promise((done) => setTimeout(done, time))

// Changes whenever a file is written again or replaced. A missing file has none.
async function stampOf(path) {
  try {
    const { dev, ino, size, mtimeNs, ctimeNs } = await lstat(path, { bigint: true })
    return [dev, ino, size, mtimeNs, ctimeNs].join()
  } catch {
    return ''
  }
}

// Writers often need several steps. Continue once the file has not changed for a moment.
async function settled(path, stopped) {
  let last = await stampOf(path)
  for (let missing = 0; !stopped() && missing < 40;) {
    await pause(250)
    const now = await stampOf(path)
    if (now && now === last) return now
    missing = now ? 0 : missing + 1
    last = now
  }
  return ''
}

module.exports = { pause, settled, stampOf }
