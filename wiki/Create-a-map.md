# Create a map

A map is a JSON file that lists boxes (`nodes`) and lines (`edges`). Anything that can write JSON can make one, such as a script or a coding agent. The project you map does not need to install or know about CodingFlowNode.

## A complete example

```json
{
  "version": 1,
  "project": "price-bot",
  "producer": "my-indexer 1.0",
  "commit": "a1b2c3d",
  "generated_at": "2026-12-31T12:00:00Z",
  "coverage": { "calls": "full", "uses": "partial" },
  "nodes": [
    { "id": "src", "type": "folder", "label": "src" },
    { "id": "src/main.rs", "type": "file", "label": "main.rs", "parent": "src", "file": "src/main.rs", "group": "engine/core" },
    { "id": "src/main.rs::main", "type": "function", "label": "main()", "parent": "src/main.rs", "file": "src/main.rs", "line": 12, "tags": ["entry"] },
    { "id": "src/price.rs", "type": "file", "label": "price.rs", "parent": "src", "file": "src/price.rs", "group": "engine/price" },
    { "id": "src/price.rs::fetch", "type": "function", "label": "fetch()", "parent": "src/price.rs", "file": "src/price.rs", "line": 8, "summary": "Read the latest price from the RPC node." },
    { "id": "src/store.rs", "type": "file", "label": "store.rs", "parent": "src", "file": "src/store.rs", "group": "db" },
    { "id": "src/store.rs::save", "type": "function", "label": "save()", "parent": "src/store.rs", "file": "src/store.rs", "line": 20, "signature": "fn save(price: f64) -> Result<()>" },
    { "id": "ext:rpc", "type": "external", "label": "Public RPC" }
  ],
  "edges": [
    { "from": "src/main.rs::main", "to": "src/price.rs::fetch", "type": "calls", "evidence": "exact" },
    { "from": "src/main.rs::main", "to": "src/store.rs::save", "type": "calls", "evidence": "exact" },
    { "from": "src/price.rs::fetch", "to": "ext:rpc", "type": "uses", "evidence": "inferred" }
  ]
}
```

## Open it

Choose the JSON file in the desktop app or the browser preview. Write the same file again whenever the code changes, and [the open map follows](Install-and-open.md#when-the-file-changes). Writing to another name first and then renaming it avoids half-written versions.

## Pack a large map

A packed `.cfn` map opens at once at any size and is easy to copy to another computer.

```bash
cfn-pack price-bot.json price-bot.cfn
cfn-pack check price-bot.cfn
```

`cfn-pack` never overwrites a file, so choose a new name or move the old map first. It uses every processor core by itself, and a map with one million symbols and four million links takes about 15 seconds on 16 cores. Find the program here:

| You have | Location |
|---|---|
| The source folder, after `npm run build` | `target/release/cfn-pack` |
| The installed app | `/opt/CodingFlowNode/resources/bin/cfn-pack` |

### From a SCIP index

The desktop app opens `.scip` files, and `cfn-pack index.scip project.cfn` packs them. They are made by a [SCIP](https://github.com/sourcegraph/scip) tool, up to 256 MiB. SCIP records references and does not prove that one function calls another, so these maps show every relationship type instead of only calls.

## Fields

### Top level

| Field | Required | Content |
|---|---|---|
| `version` | Yes | Always `1` |
| `project` | Yes | Name to display |
| `nodes`, `edges` | Yes | Lists, which may be empty |
| `coverage` | No | For each relationship type, `"full"` when nothing was left out, otherwise `"partial"` |
| `producer`, `commit`, `generated_at` | No | Where the map came from |

### Nodes

| Field | Required | Content |
|---|---|---|
| `id` | Yes | Unique name. Use the path and symbol, never the line number, because lines move. |
| `type` | Yes | `folder`, `file`, `class`, `function`, `endpoint`, `table`, `doc` or `external`. Other values are accepted. |
| `label` | Yes | Short text on the box |
| `parent` | No | `id` of the folder, file or class around it, to any depth |
| `group` | No | Named group such as `engine/cache`. See [Groups](Groups.md). |
| `file`, `line`, `end_line` | No | Location in the source |
| `summary`, `signature` | No | Text for the details panel |
| `tags` | No | List of words to search for. `entry` marks a starting point. |
| `status` | No | `"planned"` for code that does not exist yet. Leave it out otherwise. |

Leave out optional fields that you do not know. Do not write `null`.

### Edges

| Field | Required | Content |
|---|---|---|
| `from`, `to` | Yes | `id` of the caller and of the symbol it calls |
| `type` | Yes | `calls`, `requests`, `queries`, `reads`, `writes`, `imports`, `uses`, `references` or your own |
| `evidence` | No | `"exact"` when confirmed, `"inferred"` when concluded |
| `label` | No | Note for one call, such as `Line 34 · Load settings` |

## Tips

- **Never put secrets in a map.** Everything in the file can be read by anyone who has it.
- Tag the main function with `entry`, so the map opens there.
- For several apps in one repository, make one map with a folder for each app. Give each address of a server a node such as `POST /orders` with the type `endpoint`, and link the code that asks for it with `requests`. The map then shows how the apps depend on each other.
- Write one edge for each call site. The map merges them and shows the count.
- Write short summaries. They help more than anything else when someone reads the map later.
- Create the whole file again after the code changes. This also removes symbols that no longer exist.

Next: [Connect an agent](Connect-an-agent.md)
