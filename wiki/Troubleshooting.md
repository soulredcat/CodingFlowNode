# Troubleshooting

## Messages

| Message | What to do |
|---|---|
| Browser preview expects a JSON map | Open `.cfn` files in the desktop app. |
| Use cfn-pack and the desktop reader for this map | The map is too large for the browser. [Open it in the desktop app](Install-and-open.md#desktop-app). |
| Choose a version 1 map with a project, nodes and edges | A required part is missing. Compare the file with [the example](Create-a-map.md#a-complete-example). |
| Invalid or duplicate symbol ID, name or type | Two nodes share an `id`, or one lacks `id`, `label` or `type`. |
| Entry 12 of nodes: Invalid label | The 12th item of `nodes` has a problem. Correct the field it names. |
| The file is not valid JSON | The file is damaged, half written or not a map. The message names the line. |
| The new version could not be read | The last good version is still open. Correct the file and save it again. |
| Duplicate symbol ID | Two nodes share the `id` that follows the message. |
| Invalid group path | A part of `group` is empty, as in `engine//cache`. |
| The folder hierarchy contains a cycle | A `parent` chain leads back to itself. |
| tasks "task4": status must be one of … | An entry of the project file has a wrong value. The message names the part, the entry and the field. |
| The last good version is shown | The project file cannot be read right now. Correct it, and the view continues. |
| Reader requires Linux Landlock ABI 4 | Use kernel 6.7 or newer with Landlock enabled. |
| This task cannot start yet | Another task or gate comes first. The message names it, and the **Todo** tab shows it under the task. |
| This comparison does not count yet | An agent rated a part without enough proof. The message says what is missing, and [Rate the parts](Rate-the-parts.md#how-a-comparison-is-made) explains the conditions. |
| A rate belongs to a commit | The part has changes that are in no commit, or the agent was not started in the Git repository of the project. Commit first, and start the agent in its folder. |
| No recorded route in this direction | Press **Reverse** or allow more types under **Filters**. |
| Partial result | The answer was too large. Use fewer steps or filters, or read the lists in the details panel. |
| This result is incomplete | The search for callers took too long. Choose a smaller distance or fewer relationship types. |

## Questions

**A function has no callers, but I know it is used.** The map may be incomplete. Click the file name to see how many relationships were skipped, and check `coverage` in the map.

**The map still shows old code.** The app watches the map file, not your project. Create the map again under the same name.

**The map is too busy.** Fold the groups, choose 1 step or switch to **Table**. The map draws at most 40 boxes and 80 lines. The [full map](Read-the-map.md#full-map) shows up to 3,000 symbols at once.

**The lines do not move.** Press the play button next to the zoom controls. If there is no such button, your system asks apps for reduced motion.

**Opening a large map uses the whole processor for a moment.** The app checks the file and reads it with every core, so the map appears sooner. Your first view does not wait for the check.

**The app uses the processor while I only look at a map.** The moving beads need a little power all the time. Pause them next to the zoom controls.

**The Todo, Ratings and Project tabs stay empty.** The project file has to lie next to the map, with the same name and the ending `.project.json`. See [Work with agents](Work-with-agents.md#set-up).

**A part has a rate, but it does not count.** Nobody else has checked it, or its code changed since. Its group in the **Ratings** tab says which, and [Rate the parts](Rate-the-parts.md#which-rates-count) what to do.

**A rated part still shows no newer commit.** The tools read Git when an agent starts, finishes a task or rates a part. Until then, the app shows what they read last.

**An agent says that CodingFlowNode stopped, because its own files were changed.** Somebody or something changed the installed tools. Install the package again, start the agent anew, and read [what agents must not touch](Limits-for-agents.md#codingflownode-itself-is-off-limits).

**An agent says that CodingFlowNode was updated.** You installed another version while the agent was connected. Start the agent again.

**An agent does not see the project tools.** Check that the second argument in its MCP settings is the full path of the project file and that `--map` is not there, and start the agent again.

**An agent says that there is no map.** Check the path in its MCP settings. With a project file, the map has to lie next to it and share its name.

**I do not see the Groups choice.** No symbol in the current view has a `group`. See [Name your own groups](Groups.md#name-your-own-groups).

## Shortcuts

| Keys | Action |
|---|---|
| **Ctrl+O** | Open a map |
| **Ctrl+K** | Search. Start with `>` for commands. |
| **Alt+←**, **Alt+→** | Previous and next view |
| **Esc** | Close a window |
| **↑ ↓ ← →**, **Home**, **End**, **Enter** | Move through the **Symbols** panel or the **Structure** tab |

On the map or full map, after you reach it with **Tab**:

| Keys | Action |
|---|---|
| **↑ ↓ ← →** | Move to the next box in that direction |
| **Enter** | Open the box, or fold and unfold a group. On the full map, the first press selects and the second one opens. |
| **+**, **-**, **0** | Zoom in, zoom out, show everything |
| **Esc** | Clear the selection on the full map |

[Back to the guide](Home.md)
