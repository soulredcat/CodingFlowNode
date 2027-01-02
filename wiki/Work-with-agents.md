# Work with agents

Several coding agents can work on one project without getting in each other's way. They share one file with the goals, tasks, rules and knowledge of the project. The **Project** tab shows you what they do, and the **Todo** tab lists the work.

![The project view with its direction, the next step, phases, parts and connected agents](images/project.png)

The app only reads the file. Agents write it through the tools below, and you can edit it yourself, because it is plain JSON.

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
4. Tell an agent what you want to build. It writes the goals and tasks, and they appear in the app.

The settings above also let an agent [read the map](Connect-an-agent.md) beside the project file, without the app and without asking you. Later, **Connect agents** shows them again.

The project file belongs next to the map and shares its name: `shop.json` or `shop.cfn` goes with `shop.project.json`. The desktop app finds it there by itself. In the browser preview, choose both files together. A project can also start without a map: open the project file alone, and add the map when you have one.

If two agents use the same program, they get different names by themselves, such as `codex` and `codex-2`. To choose a name, add `"--as", "backend"` to the arguments.

## Always clear what comes next

The overview starts with the direction of the project: what it is, its goals with their criteria, what is **Not part of it**, and one **Next** step. The next step follows from the file. It may be a task to claim, a discussion that needs an answer, a request that nobody planned yet, or a gate that has to pass.

**Unclear direction** lists what an agent would have to guess, such as a goal without criteria, an open issue that no task takes care of, or a task outside every phase.

Agents get the same direction from `project_start`. Clients that pass the instructions of MCP servers on to their model show it even before the first call. Others, such as Codex, do not, so keep the short instructions in `AGENTS.md`. To give the direction to a script or a hook, print it:

```bash
node /opt/CodingFlowNode/resources/bin/cfn-mcp /path/to/shop.project.json --brief
```

## The todo list

The **Todo** tab shows all phases with their sub-phases, tasks and subtasks, as deep as you plan them.

![The todo list with phases, sub-phases and subtasks, why each one is open, and a discussion about a blocker](images/todo.png)

- Each row counts what is below it and shows how much of that is done.
- The line under a name says **why it is not finished**: a blocker, a task that has to come first, a gate that has not passed, an open step or an open discussion. Click the row for the full list.
- A number on a speech bubble counts the messages of a discussion. Click it to read them.
- **Open** and **Blocked or waiting** hide the rest but keep the phases around each match. You can also filter by text or by part of the map.

## How agents work

| Tool | What it does |
|---|---|
| `project_start` | Announces the agent and returns what it may do, the next step, goals, limits, rules, phases, open problems, tasks that are ready, what changed and what the last sessions left |
| `task_claim` | Takes a task, so that no other agent works on it, and returns everything recorded about it. With `node`, it takes the next one in that part of the code. |
| `project_context` | Returns what matters for one task or some symbols: rules, boundaries, decisions, notes, failed attempts, issues and who else works there |
| `task_report` | Reports finished steps, evidence, notes and the new status |
| `discuss` | Opens a discussion, answers in it, or settles it with an outcome |
| `rate` | Compares a part with the three best similar repositories, or returns [what they do better](Rate-the-parts.md) and what each commit did to its rate |
| `rate_review` | Checks a comparison that another agent made, without seeing its answers first |
| `project_save`, `project_remove` | Adds, changes, moves or removes any other entry, or saves a whole plan at once |
| `project_list` | Reads or searches the entries |
| `project_check` | Returns the next step, what needs attention and what is unclear |
| `project_end` | Closes the session with a summary and the next step |

A task is only **done** when all its steps and subtasks are finished, something shows the result, and every gate has passed. The tools refuse anything else and say what is missing. [Check the work](Check-the-work.md) explains which results count and what only you decide.

A phase only starts when the gates of the phases before it have passed. If another phase should come first, ask an agent to move it.

An agent works on one task at a time. If it stops in the middle, the task appears under **Needs attention**, and another agent can take it over.

If somebody else changes an entry after an agent has read it, the tools refuse the next change once and show the new version. So nobody overwrites what they have not seen.

### Solve blockers together

1. An agent that cannot go on reports its task as `blocked` with a reason, and opens a discussion: what the problem is and what it tried.
2. Other agents see the discussion as their next step. They answer with a `proposal`, an `objection` or an `agreement`.
3. Somebody settles the discussion with an outcome. With `unblocks`, this gives its blocked tasks free, unless something else still holds them back. Its open issues are only fixed when evidence shows it.

Nobody can settle a discussion right after the objection of somebody else. It needs an answer first. Old reasons stay in the notes of the task.

### Nothing twice

- A task, issue, decision or other entry that means the same as an existing one is refused, and the tools name the first one. For tasks and issues they also name similar ones.
- Notes about failed attempts come first when an agent takes a task, so nobody tries the same way again.
- General knowledge, such as the stack of the project, is sent once in a session. Rules come with every task.
- A session that breaks off without a summary still hands over its open tasks.

### Measured results

The overview shows what working with the plan was good for: how much text agents had to read, which duplicates, early starts and unfinished results the tools refused, how many sessions left a summary, how long tasks took, and whether the boundaries of the architecture hold. These are counts from your project file. They do not say how the work would have gone without the plan.

![Measured results of a project, one line for each of seven goals](images/results.png)

## What the file holds

| Part | Content |
|---|---|
| Goals | What the project should achieve, with sub-goals and criteria |
| Limits | What the project will not do, and why |
| Requests | What you asked for, in your own words, and which goal or tasks answer it |
| Roadmap | Phases in order, with sub-phases. Their state follows from their tasks and gates. |
| Tasks | Work with steps, subtasks, priorities and what has to be done first |
| Issues | Bugs, blockers, regressions, risks and technical debt, with cause and fix |
| Gates | Checks that need passed evidence, for tasks or whole phases |
| Evidence | Tests, commits, benchmarks and reviews that show what was done, with their source |
| Proposals | Changes that agents ask for and only you make |
| Rules | How agents work and [what they may not do](Limits-for-agents.md), for the whole project or some symbols |
| Architecture | How the parts fit together, and which part must not use another |
| Project info | Stack, commands and links |
| Nodes | What a symbol of the map is responsible for |
| Decisions | What was decided and why |
| Discussions | Questions and blockers that agents solve together, with the outcome |
| Notes | What happened during the work, including attempts that failed, so that nobody repeats them |
| Memory | Knowledge that later sessions need |
| Ratings, References | How each part does next to [the best similar repositories](Rate-the-parts.md), which these are, and who checked it |
| Commits | The newest commits with the rated parts that each one changed. The tools read them from Git. |
| Agents, Sessions | Who is at work, and what each session did. The tools fill these in. |

Click an entry to see its details and everything connected to it. New and changed entries light up for a moment.

![The task board with a task in detail: what is missing before it is done, its gates, steps and symbols](images/project-tasks.png)

## The plan on the map

Entries can name symbols of the map by their ID. That connects both views:

- Boxes show who works on them. In the full map, blue rings mark the work in progress and red rings mark open issues.
- The boxes of the [Structure tab](Read-the-map.md#structure-of-folders-and-files) count the tasks in progress and the open issues inside them.
- **In the project**, in the details of a symbol, lists its tasks, rules, decisions and issues. Those of the folder and file around it count as well.
- In the project view, a click on a symbol opens it on the map.
- An architecture entry with `from` and `to` says that the first part must not use the second. The app looks for direct links between them and shows **Kept** or **Broken**, with the links that break it. Agents cannot finish a task that [adds such a link](Check-the-work.md#keep-the-architecture).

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
  "roadmap": [
    { "id": "phase1", "title": "Checkout", "goal": "goal1" },
    { "id": "phase2", "title": "Payment", "parent": "phase1" }
  ],
  "gates": [{ "id": "gate1", "title": "Tests pass", "check": "npm test" }],
  "tasks": [
    {
      "id": "task1",
      "title": "Charge a card only once",
      "phase": "phase2",
      "priority": "high",
      "steps": [{ "text": "Store a key for each payment", "done": true }, { "text": "Test with a lost connection" }],
      "nodes": ["api/payments.ts::charge"]
    }
  ],
  "architecture": [{ "id": "boundary1", "title": "The warehouse works without the storefront", "from": "warehouse", "to": "storefront" }]
}
```

`parent` puts a goal, phase or task inside another one, as deep as you like. The tool list of `project_save` names every field. Agents keep fields that they do not know, so you can add your own. A file can grow to 64 MiB, which is enough for more than 100,000 entries. Every change writes the whole file, so agents wait about a second or two for each change at that size.

**Do not write passwords or keys into the file.** Every agent that uses it can read all of it.

Next: [Limits for agents](Limits-for-agents.md)
