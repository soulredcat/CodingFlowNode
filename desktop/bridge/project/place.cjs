const ending = '.project.json'

// The project file of a map lies next to it: shop.json and shop.cfn share shop.project.json.
const isProject = (path) => path.toLowerCase().endsWith(ending)
const baseOf = (path) =>
  isProject(path) ? path.slice(0, -ending.length) : path.replace(/\.(?:json|cfn|scip)$/i, '')
const besideMap = (path) => (isProject(path) ? path : baseOf(path) + ending)

module.exports = { baseOf, besideMap, isProject }
