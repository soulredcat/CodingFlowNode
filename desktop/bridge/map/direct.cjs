const { existsSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { answer } = require('./answer.cjs')
const { LIMIT, Refusal, reasonFor } = require('./reply.cjs')
const { Document, mapOf } = require('./document.cjs')
const { program } = require('./program.cjs')

// A map that an agent reads from its file, without the app. Answers are the same as those of the app.
class MapFile {
  constructor(path) {
    this.path = path
  }

  async open() {
    const path = mapOf(this.path)
    if (!existsSync(path)) throw new Refusal(`There is no map at ${path}.`)
    const binary = program()
    if (!binary) throw new Refusal('The program cfn-pack is missing beside cfn-mcp.')
    this.map = new Document(binary, tmpdir(), path, (error) => (this.reason = error ?? this.reason))
    try {
      await this.map.open()
    } catch (error) {
      this.map.close()
      throw new Refusal(error.message)
    }
  }

  async ask(name, args) {
    try {
      const { flowOf } = await import('./flow.mjs')
      if (!this.map || this.map.closed) await this.open()
      const { map } = this
      await map.verified()
      if (map.closed) throw new Refusal(this.reason)
      const reply = await answer(map, map.id, { name, args }, flowOf)
      if (Buffer.byteLength(JSON.stringify(reply)) > LIMIT) throw Error('Response exceeds limit')
      return reply
    } catch (error) {
      return { error: error instanceof Refusal ? error.message : reasonFor(error) }
    }
  }

  close() {
    this.map?.close()
  }
}

module.exports = { MapFile }
