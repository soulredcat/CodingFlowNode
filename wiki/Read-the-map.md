# Read the map

![A function in focus](images/focus.png)

## The screen

| Area | Use it to |
|---|---|
| **Symbols**, left | Browse folders, files and symbols. **Start here** jumps to the entry point of the program. |
| **Map**, center | See the focus and everything connected to it. |
| **Symbol details**, right | Read the summary, signature and location, and list callers and calls. |

The tabs at the top switch between five views of the same project: **Nodes** is this map, [Structure](#structure-of-folders-and-files) shows folders and files, **Todo** and **Project** show [the work of your agents](Work-with-agents.md), and **Ratings** compares [each part with the best similar repositories](Rate-the-parts.md).

The two panel buttons next to **Map | Full map | Table** and **Filters** hide and show the side panels. The sun or moon at the top right switches between the dark and light theme.

![The same map in the light theme](images/light.png)

## Overview of a project, folder or file

Choose a folder, file or class to see what is inside it and how the parts depend on each other. The boxes button at the top of **Symbols** does the same for the whole project. A map without an entry point opens there.

![The parts of a folder and their links](images/overview.png)

- Violet boxes are the contents. Blue ones use them, green ones are used by them and cyan ones do both.
- Links between two parts are combined. `×9` means that nine recorded links run between them.
- Parts without any link are counted above the map and listed under **Contents**.

Click a box to look inside it. **Go to parent** in the details takes you one level up.

## Full map

**Full map** shows the whole project on one canvas. Folders, files and classes are areas, and the functions inside them are tiles.

![The full map of this project](images/full.png)

- Scroll to zoom and drag to move. Names of functions appear once there is room for them.
- From far away, links between two parts are combined into one thicker line. They split up as you zoom in.
- Hover over a tile to bring out its own links: blue for what uses it, green for what it uses.
- Click a tile to select it and see its details. Double-click it to open it on the normal map, or double-click an area to zoom to it.
- Pick a symbol in the search or under **Symbols** and the map flies there. **Alt+←** flies back.
- Click a name in the legend to highlight that part. **Group by** switches between groups and folders.

Very large projects show up to 3,000 symbols, starting from the outside. A `+25 more` tile counts what did not fit. Click it, or choose **Full map of this part** in the details of a folder, to open just that part.

## Structure of folders and files

The **Structure** tab shows how the project is organized: folders first, then files, then the symbols inside them. It grows to the right, as deep as your folders go.

![Folders and files as connected boxes, with counts, tasks and issues](images/structure.png)

- Each box counts everything inside it, at any depth.
- Click a box to open it and see its details. Click it again to close it. The arrow opens and closes it without changing the details.
- **Next level** opens every folder in view. Files stay closed until you click them.
- Drag the empty space or scroll to move around, and use **−** and **+** at the top to change the size.
- With a [project file](Work-with-agents.md), blue numbers count the tasks in progress and red ones the open issues.

The selected box is also the focus of the **Nodes** tab, so you can switch between both at any time.

## Boxes

The **focus** is the symbol you are looking at. Callers stand to its left and the symbols it calls stand to its right. Each column is one step further away. Choose 1, 2 or 3 steps above the map.

Click a box to make it the focus. In [Trace path and Potential impact](Follow-the-code.md), a click only shows its details, so the result stays on screen.

When a map is small on screen, the boxes only show names, in larger letters. Zoom in to see the role and location again, or hold the pointer over a box to read them in a tooltip.

A **Related** box is connected to something on the map but is not on a route through the focus.

## Lines

An arrow points from the caller to the symbol it calls.

| Mark | Meaning |
|---|---|
| `×3` | Three recorded links run between these two boxes. |
| `≈` | Inferred. A tool or a person concluded this link and it may be wrong. |
| `?` | The map does not say how certain the link is. |
| No mark | Recorded. The map maker confirmed the link. |
| Dashed line | A relationship other than a call, such as `imports` or `uses`. |
| Arrow pointing left | The call returns to an earlier column. |
| Small loop | The function calls itself. |

A line never runs behind a box it does not belong to. Hover over a box to bring out its own lines.

### Moving beads

Beads travel along each line from the caller to the symbol it calls. Lines with more recorded links carry more beads, and on a traced path they run from the start to the end. Hover over a box to see only the beads on its own lines.

The beads show direction. They are not live traffic, because the app never runs your code.

The pause button next to the zoom controls stops them, and the app remembers your choice. They stay off when your system asks for reduced motion.

## Colors

Choose what the colors of the boxes and lines mean with the palette menu above the map.

| Color by | Meaning |
|---|---|
| **Role** | Blue calls the focus, violet is the focus, green is called by it, amber is outside the project and rose is part of a cycle. |
| **File** | One color for each source file. |
| **Group** | One color for each [main group](Groups.md). |

A blue mark on a box shows that an agent works on it, and a red one shows an open issue. Both come from the [project file](Work-with-agents.md#the-plan-on-the-map).

Click an entry in the legend to highlight only those boxes. Click it again to show everything. Colors repeat when a map has more than nine files or main groups.

## When something is missing

**Coverage is partial or unknown** means the map may lack some links. A function without callers on such a map may still be used somewhere.

Next: [Groups](Groups.md)
