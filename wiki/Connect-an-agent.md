# Connect an agent

A local AI agent can ask a map who calls a function, or what a change may affect, without reading every file. It connects through the Model Context Protocol (MCP) and can only read.

There are two ways:

- **Name the map in the settings of the agent.** The agent reads the file by itself. The app does not have to run, and nobody has to approve anything.
- **Share the map that is open in the app.** You approve each connection, and it ends when you want.

Both need Node 24 on your computer.

## Name the map in the settings

Add the client and the full path of your map to the MCP settings of the agent. Most agents use this form:

```json
{
  "mcpServers": {
    "codingflownode": {
      "command": "node",
      "args": ["/opt/CodingFlowNode/resources/bin/cfn-mcp", "/path/to/shop.cfn", "--map"]
    }
  }
}
```

That is all. The map can be a `.cfn`, `.json` or `.scip` file. When the file changes, the agent gets the new version.

With `--map` the agent only gets the map. Leave it out, and the same client also manages goals, tasks and notes beside the map. See [Work with agents](Work-with-agents.md).

The path is your permission: every agent with these settings can read this map at any time, and its model may send what it reads off your computer. To stop that, remove the entry from the settings. Your agent may still ask you once whether it may use a new MCP server.

If you run from source, use the full path to `desktop/bridge/client.cjs` instead of `cfn-mcp`.

## Share the open map

Leave the path out when you want to decide about each connection:

```json
{
  "mcpServers": {
    "codingflownode": {
      "command": "node",
      "args": ["/opt/CodingFlowNode/resources/bin/cfn-mcp"]
    }
  }
}
```

1. Open the map and wait for **Integrity verified**.
2. Press **Agent** at the top right.
3. Ask your agent something about the code. A window appears in CodingFlowNode with an eight-character code.
4. Compare it with the code that the client writes to its log, then choose **For 15 minutes** or **Until I revoke it**.

Press **Revoke** to stop at any time. Access also ends when you open or close a map.

Access continues when the file of the map changes, so an agent can write a new version and then ask about it. The `revision` in each answer shows which version it comes from. A handle belongs to one version, so answers and pages of two versions never mix. After a change, the agent is told to call `map_status` again.

## What the agent can ask

| Tool | Answer |
|---|---|
| `map_status` | Handle, revision and coverage. The agent starts here. |
| `search_symbols` | Symbols by name, path, ID or tag |
| `symbol_detail` | One symbol |
| `neighbors` | Direct callers or calls, including requests to endpoints and queries |
| `trace_path` | The shortest route between two symbols, step by step, with the kind of each link |
| `impact` | Everything that may be affected by a change: callers at any distance, nearest first, with their total number |

The agent receives IDs, names, types and links. It does not receive summaries, signatures, file locations or groups. IDs often contain a path, so a map can still reveal names from your project.

Long answers come in pages. The agent passes `more` as `after` to read on. When a question cannot be answered, the agent gets the reason, such as a symbol that is not on the map.

Two clients can connect to the app at once. Each can send 240 requests per minute, and all answers together may hold 1 MiB in 15 minutes.

Next: [Work with agents](Work-with-agents.md)
