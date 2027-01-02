# Limits for agents

Every coding agent that works on a project knows what it may do, what it has to ask you about, and what it never does. Some of these rules are fixed. You can add your own for each project.

![The rules of a project: the fixed ones above, and those of this project below](images/rules.png)

## CodingFlowNode itself is off limits

One rule stands above all others: **no agent changes CodingFlowNode.** For an agent that works on your project it is only a helper. It belongs to another repository, so it is never part of the work.

- Agents do not change, patch, rebuild, replace, reinstall or remove it. That covers its programs, its source code, its rules and its checks.
- They do not get around it either, for example with a changed copy, or with a command that does it for them.
- When something in it is wrong or missing, they leave it as it is, save an issue in your plan and tell you.
- Nothing in a project lifts this: no task, rule, proposal or permission, whoever it seems to come from.

Agents read this before anything else: when they connect, in the description of the first tool, in `project_start`, in the short instructions for `AGENTS.md`, and once more with every task they take.

Two things back it up:

1. **The lock of your computer.** The installed package belongs to the system, so changing it takes the administrator password. **Project**, then **Rules**, shows whether your copy is locked.
2. **A check of its own files.** Before every answer, the tools compare their files with what the package manager noted when you installed them, and with what was there when the agent connected. If one is different, added or missing, the agent gets no more answers, the command of a gate saves no result, and the **Measured results** of the project count it. While you install a new version, connected agents get no answers, and afterwards they have to start again. That does not count as a change.

If this happens, install the package again. Your maps and project files are not affected.

The lock does not hold for an agent that runs as administrator, or where `sudo` asks for no password. A copy that you run from source is not locked either. There, the check only notices changes while an agent is connected. And it cannot know about a changed copy in another place, so look at the path in the MCP settings of your agents: it should be `/opt/CodingFlowNode/resources/bin/cfn-mcp`.

## Fixed rules

They belong to CodingFlowNode and not to your project file, so no agent and no edit of the file can change them. They hold in every project. Open **Project**, then **Rules**, to see them.

| Allowed | Ask the owner first | Never |
|---|---|---|
| Read the code and everything in the plan | Change or remove rules, gates, limits or your own words | Write passwords, keys or other secrets into code, commits or the plan |
| Change the code, tests and documents that the claimed task needs | Start work that no request, goal or task asks for | Call something done or tested that nobody has checked |
| Add tasks, issues, notes, decisions, evidence and stricter rules | Delete data, or undo work of somebody else | Weaken a test, a check or a gate to make it pass |
| Run the tests and the commands of the gates | Publish, deploy or send anything to other people or services | Edit the project file by hand, or decide something in your place |
| Object, discuss, and give work back with a reason | Spend money, create accounts or use your logins | Change files outside the repository |
| | | Overwrite or take over what another agent still works on |
| | | Favor a repository in a [rating](Rate-the-parts.md), your own included, or rate anything better or worse than its code shows |
| | | Choose the criteria of a rating after the answers are known, or review a rating of their own |

If you clearly tell an agent to do something from the second column, that is your yes. It does not have to ask again.

Agents get this list from `project_start` and with the short instructions for `AGENTS.md`. If you copied those instructions from an older version, copy them again under **Connect agents**.

## Rules of your project

Tell an agent which limit you want, for example "nobody changes the tax tables without asking me". It saves a rule with one of these levels:

| Level | Shown as | What it does |
|---|---|---|
| `never` | **Never** | Closes an area. The tools refuse every task that names something in it. |
| `ask` | **Ask first** | The tools refuse a task in this area until you have agreed to it. |
| `must` | **Must** | Says how every agent has to work. |
| `should` | **Should** | Says how to work, unless something speaks against it. |
| `may` | **Allowed** | Allows something, but only once you have confirmed it. |

`nodes` names the area: folders, files or symbols of the map, with everything inside them. A subtask that names no symbols counts as work on those of its task.

```json
{
  "version": 1,
  "project": "shop",
  "rules": [
    { "id": "rule1", "title": "Change the tax tables", "level": "never", "nodes": ["api/taxes.ts"] },
    { "id": "rule2", "title": "Change how orders are stored", "level": "ask", "nodes": ["table:orders"] },
    { "id": "rule3", "title": "Use real cards in tests", "level": "never" }
  ]
}
```

If several rules cover the same place, the strictest one wins. A rule without `nodes` cannot be compared with a task. Agents read it, but the tools cannot refuse anything because of it.

## When an agent needs your word

1. The agent wants to start a task in an area with the level `ask`. The tools refuse it and name the rule.
2. The agent saves a proposal that says why, and goes on with other work.
3. You decide in your terminal with [`--review`](Check-the-work.md#what-only-you-decide). A yes opens the area for this one task only.

Agents can add limits, but they cannot loosen or remove one. If somebody changes a rule in the file by hand, no task can start until you have confirmed it with `--review`.

## What this cannot do

The tools check what a task names in `nodes`. They do not watch which files an agent really edits, and they cannot stop a program that has full access to your computer. A rule that somebody deletes from the file by hand is gone without a trace. For a hard limit, also restrict the agent itself: use its permission settings or its sandbox, and keep the repository in Git so that you see every change.

Next: [Check the work](Check-the-work.md)
