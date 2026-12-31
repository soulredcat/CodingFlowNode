# Follow the code

## Search

Press **Ctrl+K** and type part of a name, path or tag. Move with the arrow keys and press **Enter**. Results show the file and line, so you can tell functions with the same name apart.

Type `>` first to search for commands instead, for example `> table`.

## Read one branch: Call tree

Select a function and press **Call tree** in the details.

![The call tree of a function](images/call-tree.png)

The right side explains the current function and lists its calls. Click one to go a step deeper. The left side keeps the route you took, and clicking an earlier step lets you try another branch. There is no limit on the number of steps.

A branch ends for one of three reasons, and the window tells you which one:

- the call leaves the project, for example into a library
- the map records no further calls
- the function already appeared earlier on the route

**Focus on map** closes the window and shows the current function on the map.

## Find a route between two functions: Trace path

1. Make the first function the focus.
2. Press **Trace path** and choose the destination.

![A route of six steps through three files](images/trace.png)

The map shows the shortest recorded route, numbered from **Start** to **End**, however many steps it takes. A long route continues in the next row, like text. **←** and **→** walk along it, and the list on the right shows every step.

- **Reverse** searches in the other direction.
- `×7` means that the map records seven links for that step.
- A folder, file or class can be the start or the destination. It stands for everything inside it.
- Searches stop at 200 steps.

## See what a change may affect: Potential impact

Select the function you plan to change and press **Potential impact**.

![Callers grouped by distance](images/impact.png)

The table lists direct callers first, then the callers of those callers, until nothing else can reach the function. The line above the table says how many there are and how far away the last one is.

- Click a caller to see every step between it and your function.
- **Evidence** describes the whole way, not only the last step. If several ways are equally short, the most certain one counts.
- **Any distance** can be limited to one, two or three steps.
- **Show on map** draws the nearest 40 symbols.
- A long list loads 500 callers at a time. Press **Load more** below it.

For a folder, file or class, the list covers everything inside it. The list only contains what the map records, so check the code before you delete anything.

## Filter relationships

At first the map follows what happens while a program runs: `calls` and, if the map has them, types such as `requests`, `queries`, `reads` and `writes`. Press **Filters** to add or replace types such as `imports` and `uses`. **Recorded evidence only** hides inferred links.

## Other tools

- **Table** shows the current result as rows, with a box to filter them. Use it when the map is too busy.
- **Pin** keeps a symbol at the top of the **Symbols** panel until you close the map.
- **Include planned** adds symbols that the map marks as not written yet. The button only appears when there are any.
- **Alt+←** and **Alt+→** move through the views you opened.

Next: [Create a map](Create-a-map.md)
