# Connect an agent

A local AI agent can ask the open map who calls a function, or what a change may affect, without reading every file. It connects through the Model Context Protocol (MCP) and can only read the map that you opened.

This works in the desktop app. The agent program needs Node 24 on your computer.

## Set up once

Add the client to your agent's MCP settings. Most agents use this form:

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

If you run from source, use the full path to `desktop/bridge/client.cjs` instead.

With the path of a project file as a second argument, the same client also manages goals, tasks and notes. See [Work with agents](Work-with-agents.md).

## Share a map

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

Two clients can connect at once. Each can send 240 requests per minute, and all answers together may hold 1 MiB in 15 minutes.

Next: [Work with agents](Work-with-agents.md)
