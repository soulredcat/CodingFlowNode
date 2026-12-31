# Work with agents

Several coding agents can work on one project without getting in each other's way. They share one file with the goals, tasks, rules and knowledge of the project, and the **Project** view shows you what they do.

![The project view with progress, stages, parts, tasks in progress and connected agents](images/project.png)

The view only reads the file. Agents write it through the tools below, and you can edit it yourself, because it is plain JSON.

## Set up

The tools need Node 24 on your computer. The app does not have to run while agents work.

1. Open your map and press **Project** at the top.
2. Copy the MCP settings into the settings of each agent. They look like this:

   ```json
   {
     "mcpServers": {
       "codingflownode": {
         "command": "node",
         "args": ["/opt/CodingFlowNode/resources/bin/cfn-mcp", "/path/to/shop.project.json"]
       }
     }
   }
   ```

3. Copy the short instructions into `AGENTS.md` or `CLAUDE.md`, so that agents use the tools without being asked.
4. Tell an agent what you want to build. It writes the goals and tasks, and they appear in the view.

The settings above also let an agent [read the open map](Connect-an-agent.md) after you approve it. Later, **Connect agents** shows them again.

The project file belongs next to the map and shares its name: `shop.json` or `shop.cfn` goes with `shop.project.json`. The desktop app finds it there by itself. In the browser preview, choose both files together. A project can also start without a map: open the project file alone, and add the map when you have one.

If two agents use the same program, they get different names by themselves, such as `codex` and `codex-2`. To choose a name, add `"--as", "backend"` to the arguments.

## How agents work

| Tool | What it does |
|---|---|
| `project_start` | Announces the agent and returns the goals, rules, open problems, tasks that are ready and what the last sessions left |
| `task_claim` | Takes a task, so that no other agent works on it. With `node`, it takes the next one in that part of the code. |
| `project_context` | Returns what matters for one task or some symbols: rules, boundaries, decisions, memory, issues and who else works there |
| `task_report` | Reports finished steps, evidence and the new status |
| `project_save`, `project_remove` | Adds, changes or removes any other entry |
| `project_list` | Reads the entries of one part of the file |
| `project_check` | Lists blockers, abandoned tasks, failed checks and broken links |
| `project_end` | Closes the session with a summary and the next step |

A task is only **done** when all its steps and subtasks are finished and every gate has passed evidence. The tools refuse anything else and say what is missing. A stage only starts when the gates of the stage before it have passed.

An agent that stops in the middle of a task does not block it forever. The task appears under **Needs attention**, and another agent can take it over.

## What the file holds

| Part | Content |
|---|---|
| Goals | What the project should achieve, with sub-goals and criteria |
| Roadmap | Stages in order. Their state follows from their tasks and gates. |
| Tasks | Work with steps, subtasks, priorities and what has to be done first |
| Issues | Bugs, blockers, regressions and technical debt |
| Gates | Checks that need passed evidence, for tasks or whole stages |
| Evidence | Tests, commits, benchmarks and reviews that show what was done |
| Rules | Coding rules and limits, for the whole project or some symbols |
| Architecture | How the parts fit together, and which part must not use another |
| Project info | Stack, commands and links |
| Nodes | What a symbol of the map is responsible for |
| Decisions | What was decided and why |
| Memory | Knowledge that later sessions need |
| Agents, Sessions | Who is at work, and what each session did. The tools fill these in. |

Click an entry to see its details and everything connected to it. New and changed entries light up for a moment.

![The task board with a task in detail: what is missing before it is done, its gates, steps and symbols](images/project-tasks.png)

## The plan on the map

Entries can name symbols of the map by their ID. That connects both views:

- Boxes show who works on them. In the full map, blue rings mark the work in progress and red rings mark open issues.
- **In the project**, in the details of a symbol, lists its tasks, rules, decisions and issues. Those of the folder and file around it count as well.
- In the project view, a click on a symbol opens it on the map.
- An architecture entry with `from` and `to` says that the first part must not use the second. The app looks for direct links between them and shows **Kept** or **Broken**, with the links that break it.

![The full map with rings around the code that two agents work on and around an open issue](images/project-map.png)

## Several apps in one repository

Put all apps into one map and one project file. The overview then lists the parts that your entries name, such as `api` and `storefront`, with their progress, agents and issues. Choose one above any page to see only its entries. Rules and decisions that name no symbol show in every part.

An agent that is responsible for one app passes its folder to `task_claim`.

## Write the file yourself

Only `version` and `project` are required. Each entry needs an `id` and a `title`.

```json
{
  "version": 1,
  "project": "shop",
  "goals": [{ "id": "goal1", "title": "Customers pay without waiting in line" }],
  "roadmap": [{ "id": "stage1", "title": "Checkout", "goal": "goal1" }],
  "gates": [{ "id": "gate1", "title": "Tests pass", "check": "npm test" }],
  "tasks": [
    {
      "id": "task1",
      "title": "Charge a card only once",
      "stage": "stage1",
      "priority": "high",
      "steps": [{ "text": "Store a key for each payment", "done": true }, { "text": "Test with a lost connection" }],
      "nodes": ["api/payments.ts::charge"]
    }
  ],
  "architecture": [{ "id": "boundary1", "title": "The warehouse works without the storefront", "from": "warehouse", "to": "storefront" }]
}
```

The tool list of `project_save` names every field. Agents keep fields that they do not know, so you can add your own. A file holds up to 20,000 entries and 4 MiB.

**Do not write passwords or keys into the file.** Every agent that uses it can read all of it.

Next: [Troubleshooting](Troubleshooting.md)
