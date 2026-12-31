# Limits for agents

Every coding agent that works on a project knows what it may do, what it has to ask you about, and what it never does. Some of these rules are fixed. You can add your own for each project.

![The rules of a project: the fixed ones above, and those of this project below](images/rules.png)

## Fixed rules

They belong to CodingFlowNode and not to your project file, so no agent and no edit of the file can change them. They hold in every project. Open **Project**, then **Rules**, to see them.

| Allowed | Ask the owner first | Never |
|---|---|---|
| Read the code and everything in the plan | Change or remove rules, gates, limits or your own words | Write passwords, keys or other secrets into code, commits or the plan |
| Change the code, tests and documents that the claimed task needs | Start work that no request, goal or task asks for | Call something done or tested that nobody has checked |
| Add tasks, issues, notes, decisions, evidence and stricter rules | Delete data, or undo work of somebody else | Weaken a test, a check or a gate to make it pass |
| Run the tests and the commands of the gates | Publish, deploy or send anything to other people or services | Edit the project file by hand, or decide something in your place |
| Object, discuss, and give work back with a reason | Spend money, create accounts or use your logins | Change files outside the repository, such as the installed CodingFlowNode |
| | | Overwrite or take over what another agent still works on |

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
