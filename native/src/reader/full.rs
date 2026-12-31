use super::links::{Bundles, Clock, bundle, proof};
use super::query::{Answer, Query, get};
use super::tree::{self, NONE, Tree};
use anyhow::Result;
use rusqlite::Connection;
use serde_json::{Value, json};
use std::time::{Duration, Instant};

const SYMBOLS: usize = 3000;
const LINKS: usize = 8000;
// Together with the links this stays below the limit of one response.
const BYTES: usize = 280_000;
const BUDGET: Duration = Duration::from_millis(2800);

fn tile(item: &Value, parent: Option<&str>) -> Value {
    let mut slim = json!({"id":item["id"],"label":item["label"],"type":item["type"],"parent":parent});
    if !item["group"].is_null() {
        slim["group"] = item["group"].clone();
    }
    if item["planned"] == true {
        slim["planned"] = json!(true);
    }
    slim
}

// Choose the outermost symbols. Those that hold others come first, because they form the areas of the map.
fn choose(tree: &Tree, holds: bool, places: &[u32], most: usize) -> Vec<u32> {
    let key = |&at: &u32| (tree.depths[at as usize], tree.ids[at as usize]);
    let fits = |&at: &u32| {
        let parent = tree.parents[at as usize];
        tree.holds[at as usize] == holds && (holds || parent == NONE || places[parent as usize] != NONE)
    };
    let mut found: Vec<u32> = tree.order.iter().copied().filter(fits).collect();
    if found.len() > most {
        found.select_nth_unstable_by(most, |a, b| key(a).cmp(&key(b)));
        found.truncate(most);
    }
    found.sort_unstable_by(|a, b| key(a).cmp(&key(b)));
    found
}

// The whole project, or everything inside one symbol, with every link between the shown symbols. Symbols that
// do not fit are counted on the symbol around them, which also takes over their links.
pub fn full(db: &Connection, q: &Query) -> Result<Answer> {
    let clock = Clock(Instant::now() + BUDGET);
    if !q.id.is_empty() {
        get(db, &q.id, q.planned)?;
    }
    let symbols = tree::load(db, &q.id, q.planned)?;
    let tree = Tree::new(&symbols);
    let mut a = Answer { partial: symbols.missing > 0, ..Answer::default() };
    // Where each symbol appears: its own tile, or that of the shown symbol around it.
    let mut places = vec![NONE; tree.ids.len()];
    let mut bytes = 0;
    for holds in [true, false] {
        for at in choose(&tree, holds, &places, SYMBOLS - a.nodes.len()) {
            if bytes > BYTES {
                break;
            }
            let parent = tree.parents[at as usize];
            if parent != NONE && places[parent as usize] == NONE {
                continue;
            }
            let parent = (parent != NONE).then(|| tree.ids[parent as usize]);
            let item = tile(&get(db, tree.ids[at as usize], q.planned)?, parent);
            bytes += item.to_string().len();
            places[at as usize] = a.nodes.len() as u32;
            a.nodes.push(item);
        }
        if holds {
            a.holders = Some(a.nodes.len());
        }
    }
    for &at in &tree.order {
        if places[at as usize] != NONE {
            continue;
        }
        let parent = tree.parents[at as usize];
        let around = if parent == NONE { NONE } else { places[parent as usize] };
        let name = if around == NONE { String::new() } else { around.to_string() };
        *a.hidden.entry(name).or_default() += 1;
        places[at as usize] = around;
    }
    if symbols.missing > 0 {
        *a.hidden.entry(String::new()).or_default() += symbols.missing;
    }

    // One pass over all links is much faster than asking for the links of every symbol.
    let sources: Option<Vec<&str>> =
        (!q.id.is_empty()).then(|| tree.order.iter().map(|&at| tree.ids[at as usize]).collect());
    let Bundles { list, kinds, partial } =
        bundle(db, q, &clock, (&tree.known, &places), sources.as_deref(), LINKS)?;
    a.partial |= partial;
    // Numbers stand for the shown symbols and the kinds, because full IDs would not fit into one response.
    a.links = list
        .iter()
        .map(|b| [b.from as usize, b.to as usize, b.kind as usize, proof(&b.counts), b.count()])
        .collect();
    a.kinds = kinds;
    Ok(a)
}
