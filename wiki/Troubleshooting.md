# Troubleshooting

## Messages

| Message | What to do |
|---|---|
| Browser preview expects a JSON map | Open `.cfn` files in the desktop app. |
| Use cfn-pack and the desktop reader for this map | The map is too large for the browser. [Convert it](Create-a-map.md#turn-it-into-a-desktop-map). |
| Choose a version 1 map with a project, nodes and edges | A required part is missing. Compare the file with [the example](Create-a-map.md#a-complete-example). |
| Invalid or duplicate symbol ID, name or type | Two nodes share an `id`, or one lacks `id`, `label` or `type`. |
| Entry 12 of nodes: Invalid label | `cfn-pack` stopped at the 12th item of `nodes`. Correct the field it names. |
| Duplicate symbol ID | Two nodes share the `id` that follows the message. |
| Invalid group path | A part of `group` is empty, as in `engine//cache`. |
| The folder hierarchy contains a cycle | A `parent` chain leads back to itself. |
| Reader requires Linux Landlock ABI 4 | Use kernel 6.7 or newer with Landlock enabled. |
| No path found within 3 steps | Choose a closer destination, press **Reverse** or allow more types under **Filters**. |
| Partial result | The answer was too large. Use fewer steps or filters, or read the lists in the details panel. |

## Questions

**A function has no callers, but I know it is used.** The map may be incomplete. Click the file name to see how many relationships were skipped, and check `coverage` in the map.

**The map still shows old code.** The app does not watch your project. Create the map again and press **Reload** under the file name.

**The map is too busy.** Fold the groups, choose 1 step or switch to **Table**. The map draws at most 40 boxes and 80 lines. The [full map](Read-the-map.md#full-map) shows up to 3,000 symbols at once.

**The lines do not move.** Press the play button next to the zoom controls. If there is no such button, your system asks apps for reduced motion.

**Opening a large map uses the whole processor for a moment.** The app checks the file and reads it with every core, so the map appears sooner. Your first view does not wait for the check.

**The app uses the processor while I only look at a map.** The moving beads need a little power all the time. Pause them next to the zoom controls.

**I do not see the Groups choice.** No symbol in the current view has a `group`. See [Name your own groups](Groups.md#name-your-own-groups).

## Shortcuts

| Keys | Action |
|---|---|
| **Ctrl+O** | Open a map |
| **Ctrl+K** | Search. Start with `>` for commands. |
| **Alt+←**, **Alt+→** | Previous and next view |
| **Esc** | Close a window |
| **↑ ↓ ← →**, **Home**, **End**, **Enter** | Move through the structure panel |

On the map or full map, after you reach it with **Tab**:

| Keys | Action |
|---|---|
| **↑ ↓ ← →** | Move to the next box in that direction |
| **Enter** | Open the box, or fold and unfold a group. On the full map, the first press selects and the second one opens. |
| **+**, **-**, **0** | Zoom in, zoom out, show everything |
| **Esc** | Clear the selection on the full map |

[Back to the guide](Home.md)
