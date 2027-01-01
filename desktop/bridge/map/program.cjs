const { existsSync } = require('node:fs')
const { join } = require('node:path')

// The program that reads maps lies beside cfn-mcp, or where a build of the repository leaves it.
const program = (root = join(__dirname, '..')) =>
  ['cfn-pack', '../../target/release/cfn-pack'].map((path) => join(root, path)).find(existsSync)

module.exports = { program }
