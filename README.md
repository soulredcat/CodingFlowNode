# CodingFlowNode

[![Check](https://github.com/soulredcat/CodingFlowNode/actions/workflows/check.yml/badge.svg)](https://github.com/soulredcat/CodingFlowNode/actions/workflows/check.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> [!IMPORTANT]
> **This is the last public patch.** Advanced patches are developed in a private repository and will not be published here. Everything in this repository stays available under the [MIT license](LICENSE).

See how the parts of a codebase connect. CodingFlowNode opens a map of your code and draws functions, files and services as boxes, with a line for every call between them.

![The full map of a project: folders and files as colored areas, functions as tiles, and moving beads on the links between them](wiki/images/full.png)

- **See the big picture.** The full map shows the whole project on one canvas, from folders down to functions. Open any part to see how it depends on the others.
- **Follow a call.** Step through a call tree, trace the path between two functions, or list everything that may break when you change one, however far away it is.
- **Watch it change.** The map follows its file. When a script or a coding agent writes a new version, the new parts light up and you keep your place.
- **See the direction.** Beads run along every line from the caller to the symbol it calls. You can pause them.
- **Group the parts.** Give code a group such as `engine` or `db`, with subgroups as deep as you need. Each group has its own color and folds into a single box.
- **Plan with your agents.** Coding agents share the goals, tasks, rules, decisions and evidence of a project in one file. It always names one next step, so nobody has to guess the direction.
- **Trust results, not promises.** Nothing counts as done without evidence, and each result says where it comes from. Only you change rules and gates.
- **Keep the architecture.** Say which part must not use another. An agent cannot finish work that adds a link across this boundary.
- **Do nothing twice.** Duplicates are refused, failed attempts are remembered, and the next session starts where the last one stopped. The overview shows measured results.
- **Set limits.** Every agent gets the same fixed list of what it may do, has to ask about and must never do. No agent changes CodingFlowNode itself, and the tools stop when somebody does. Close parts of your code to agents, or open them for one task at a time.
- **See how good it is.** Agents compare each part with the three best repositories that do the same job, and a second agent checks it. You see what these are built with, rates from 1 to 10, what they do better, and which commit made a part better or worse.
- **Know why something is open.** Phases, sub-phases and subtasks go as deep as you need. Each one says what it waits for, and agents discuss blockers until there is an outcome.
- **Work offline.** The app only reads the map file. It does not need the source code, a server or a network connection.
- **Open large projects.** A `.cfn` map is one portable file. A synthetic map with one million symbols and ten million links has been opened locally. Packing, checking and reading use every processor core.

CodingFlowNode does not analyze source code itself. A script, an indexer or a coding agent writes the map, and [Create a map](wiki/Create-a-map.md) explains the format.

## Five views of one project

| Tab | What it shows |
|---|---|
| **Nodes** | The code: what calls what, as a focused map, a full map or a table |
| **Structure** | Folders and files as a tree of boxes, with everything they hold |
| **Todo** | Phases, sub-phases and tasks, what is below each one and why it is not finished |
| **Ratings** | How ready, mature and advanced each part is, next to the three best similar repositories, commit by commit |
| **Project** | Goals, next step, progress, rules, decisions, and which agent does what |

They are linked, so a task leads to its code and back.

![The todo list: phases with sub-phases and subtasks, reasons why they are open, and a discussion about a blocker](wiki/images/todo.png)

## Requirements

- Linux with Landlock ABI 4, which arrived in kernel 6.7. The desktop reader refuses to start without it.
- Building from source needs Node 24, stable Rust and a C toolchain.

The browser preview runs on any system, for small JSON maps.

## Install

Build the package, then install it.

```bash
git clone https://github.com/soulredcat/CodingFlowNode.git
cd CodingFlowNode
npm ci
npm run package
sudo apt install ./release/codingflownode_0.1.0_amd64.deb
```

To run it without installing:

```bash
npm ci
npm run build
npm start -- /path/to/project.json
```

## Quick start

1. Save this as `shop.json`.

   ```json
   {
     "version": 1,
     "project": "shop",
     "nodes": [
       { "id": "main.rs", "type": "file", "label": "main.rs", "group": "engine" },
       { "id": "main", "type": "function", "label": "main()", "parent": "main.rs", "tags": ["entry"] },
       { "id": "store.rs", "type": "file", "label": "store.rs", "group": "db" },
       { "id": "save", "type": "function", "label": "save()", "parent": "store.rs" }
     ],
     "edges": [{ "from": "main", "to": "save", "type": "calls", "evidence": "exact" }]
   }
   ```

2. Open `shop.json` in the app with **Ctrl+O**. You see `main()` in the `engine` group calling `save()` in the `db` group.
3. Add a function to the file and save it. The open map shows it a moment later.

## Guide

Start with [the wiki](wiki/Home.md).

| Page | What it covers |
|---|---|
| [Install and open](wiki/Install-and-open.md) | Desktop app, browser preview, opening a file |
| [Read the map](wiki/Read-the-map.md) | Boxes, lines, colors and the panels around them |
| [Groups](wiki/Groups.md) | Named groups, subgroups, colors and folding |
| [Follow the code](wiki/Follow-the-code.md) | Search, call tree, trace path, potential impact, filters |
| [Create a map](wiki/Create-a-map.md) | The JSON format, SCIP and `cfn-pack` |
| [Connect an agent](wiki/Connect-an-agent.md) | Read-only access for a local AI agent |
| [Work with agents](wiki/Work-with-agents.md) | Goals, tasks, gates and memory that several coding agents share |
| [Limits for agents](wiki/Limits-for-agents.md) | What agents may do, have to ask about and must never touch |
| [Rate the parts](wiki/Rate-the-parts.md) | How each part does next to the best similar repositories |
| [Check the work](wiki/Check-the-work.md) | Which results count, and what only you decide |
| [Troubleshooting](wiki/Troubleshooting.md) | Messages, limits and shortcuts |

## Status

Version 0.1.0 is an early release, tested on one Linux machine and in continuous integration. Windows and macOS builds do not exist yet.

## Development

```bash
npm run check          # types, formatting, lints and source limits
npm run build          # web interface and native reader
npm test               # Rust and Node tests
npm run test:ui        # browser tests, after: npx playwright install chromium
npm run test:desktop   # desktop test, needs a graphical session
```

`native/` holds the Rust packer and reader, `desktop/` the Electron shell and agent bridge, and `web/` the React interface.

## License

[MIT](LICENSE). Every build collects the licenses of the projects it includes. Read them under **Licenses** on the start page, or in `licenses.txt` inside the installed app.
