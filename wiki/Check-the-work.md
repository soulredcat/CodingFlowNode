# Check the work

An agent can say that something is done. This page explains what makes it count, and what only you decide.

![The evidence of a project, with the source of every result](images/evidence.png)

## What counts as done

A task only becomes **done** when all of this is true, no matter how an agent writes it down:

- the tasks it needs are done, and the gates of the phases before it have passed,
- all its steps and subtasks are finished,
- something shows the result: a passed test, a commit, a benchmark or a review,
- every gate for the task has passed,
- the work added no link across a [boundary of the architecture](#keep-the-architecture).

A task that is opened again needs new evidence. If somebody edits the file by hand, or a later check fails, the task stays in the list but appears under **Needs attention** with the reason.

An issue is only **fixed** when evidence shows it. Settling a discussion is not enough.

## Where a result comes from

Every result shows its source. The tools find it out themselves, so an agent cannot choose it.

| Source | Meaning |
|---|---|
| **Confirmed by the owner** | You said so in a terminal. |
| **Command was run** | The tool ran the command of a gate itself and saved how it ended. |
| **Seen by another agent** | An agent that did not do the work checked it. |
| **Said by its own agent** | The agent says it about its own work. |
| **Unknown source** | It was written into the file by hand, or changed afterwards. It does not count as passed. |

A result that failed always counts, whoever reports it. Agents cannot change or remove results. The newest one decides.

## Which source a gate believes

A gate says with `proof` whose word is enough:

| `proof` | The gate passes with |
|---|---|
| `run` | its command, run by the tool |
| `other` | another agent, or you |
| `owner` | only you |
| `reported` | also the agent that did the work |

Without `proof`, a gate with a `check` command needs `run`, and any other gate needs `other`.

An agent that works alone sets a finished task to **In review** and goes on. Other agents see it as their next step.

### Run the command of a gate

Agents get the exact line together with their task. You can run it as well, in the folder of your code:

```bash
node /opt/CodingFlowNode/resources/bin/cfn-mcp /path/to/shop.project.json --check gate1 --task task4
```

If one run shows several tasks, claim them first and name them all: `--task task4,task5`. A result from before a task was claimed does not count for it. Use `--phase phase2` for a gate after a phase. The end of the output, the time and the commit are saved as evidence, and the command ends with the same code as the check. Do not print passwords or keys in a check, because every agent can read its output.

This runs whatever the gate names in `check`. If you allow agents to use `--check` without asking you, you allow every command that is written in a gate.

## Keep the architecture

An architecture entry with `from` and `to` says that the first part must not use the second. The tools look at the map beside the project file, `shop.cfn` or `shop.json`, and read nothing but the links between these two parts.

1. When an agent takes a task, the tools remember which links cross a boundary already.
2. When it reports the task as finished, a **new** link across a boundary refuses it and is named. Old ones are not held against it.
3. The agent removes the link, or proposes to you that the boundary should change.

This only works if the map is written again after the code has changed, for example by the same script that made it. If the map is older than the work, the task can be finished, but the answer says that nobody checked its boundaries.

To check all boundaries yourself, in a gate or on a build server:

```bash
node /opt/CodingFlowNode/resources/bin/cfn-mcp /path/to/shop.project.json --architecture
```

The command fails when a link crosses a boundary, or when it could not check one.

## What only you decide

Agents may add rules, gates, limits and boundaries. They cannot change or remove them, and a rule that [allows something](Limits-for-agents.md#rules-of-your-project) only counts after your yes. The same goes for the words of your requests, the criteria of your goals, and for moving work out of a gate that has not passed. Instead, they save a **proposal** and go on with other work.

Decide in your own terminal:

```bash
node /opt/CodingFlowNode/resources/bin/cfn-mcp /path/to/shop.project.json --review
```

It shows one thing after another: proposals with the old and the new words, tasks that ask to work in a limited area, permissions, entries that were changed by hand or come from a version before this check, and gates that wait for your word. Answer with `y` or `n`, or press Enter to decide later. **Connect agents** shows this line for your project.

## What this cannot do

The project file is a normal file. The tools refuse what is not allowed, and changes by hand are noticed and shown. But an agent with full access to your computer could still imitate the tools, or connect under a second name. If a result matters, look at it yourself, or let your build server run the same checks.

Next: [Troubleshooting](Troubleshooting.md)
