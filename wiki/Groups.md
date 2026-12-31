# Groups

Groups show which part of the project each box belongs to. A group is a colored area around its boxes. Areas can contain more areas, with no limit on depth.

![Three folded groups with merged links](images/folded.png)

## Choose how to group

Use the first menu above the map.

| Group by | Areas come from |
|---|---|
| **Groups** | The names in the map, such as `engine` and `db`. Parts without a name use their folders. |
| **Folders** | Folders, files and classes. |
| **No groups** | Nothing. You only see boxes and lines. |

**Groups** appears when the symbols on screen have named groups. Otherwise the map starts with **Folders**.

## Fold and open

- Click the title of an area to fold it into one box. The box lists its symbols, and links to the same place are merged into one line with a count.
- Click a folded box to open it again.
- The two buttons next to the menu fold or open every group at once.

To get an overview of a busy map, fold everything and open one group at a time. When you search for a symbol inside a folded group, the groups around it open by themselves.

## Colors

Each main group has its own background color, and its subgroups use shades of that color. The color stays the same while you fold groups or move through the map. Set **Color by** to **Group** to give the boxes and lines the same colors.

## Name your own groups

Add `group` to a folder, file or symbol in the JSON map. Use `/` for a subgroup.

```json
{ "id": "src/engine", "type": "folder", "label": "engine", "group": "engine" }
{ "id": "src/engine/cache.rs", "type": "file", "label": "cache.rs", "parent": "src/engine", "group": "engine/cache" }
{ "id": "src/store", "type": "folder", "label": "store", "group": "db" }
```

- **Everything inside inherits the group.** Setting `db` on the `store` folder covers all its files and functions.
- **The nearest name wins.** Above, `cache.rs` belongs to `engine/cache` because its own group replaces the one on its folder.
- **A name can be used in several places.** Two folders with the group `db` share one area.
- **New groups need no change to the app.** Write the name in the map and open the map again.

Every part of the path needs a name, so `engine//cache` is refused.

A long chain of levels that each contain only one other level shares a single title, such as `db / storage / mod.rs`.

Next: [Follow the code](Follow-the-code.md)
